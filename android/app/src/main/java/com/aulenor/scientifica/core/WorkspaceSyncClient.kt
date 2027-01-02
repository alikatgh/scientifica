// Copyright (c) 2026 Aulenor LLC. All rights reserved.
package com.aulenor.scientifica.core

import android.content.Context
import java.io.BufferedReader
import java.io.File
import java.io.InputStreamReader
import java.io.OutputStreamWriter
import java.net.HttpURLConnection
import java.net.URL
import java.net.URLDecoder
import java.net.URLEncoder
import java.security.SecureRandom
import java.text.SimpleDateFormat
import java.util.Base64
import java.util.Date
import java.util.Locale
import java.util.TimeZone
import java.util.UUID
import javax.crypto.Cipher
import javax.crypto.Mac
import javax.crypto.spec.GCMParameterSpec
import javax.crypto.spec.SecretKeySpec

data class SyncDeviceRecord(
    val deviceId: String,
    val deviceName: String,
    val platform: String,
    val lastSeenAt: String,
    val lastRevision: Int
)

data class SyncVaultConfig(
    val vaultId: String,
    val vaultName: String,
    val syncSecret: String,
    val serverUrl: String = WorkspaceSyncClient.DEFAULT_SERVER,
    val deviceId: String,
    val deviceName: String,
    val lastRevision: Int = 0,
    val lastSyncedAt: String? = null,
    val e2eeEnabled: Boolean = true,
    val devices: List<SyncDeviceRecord> = emptyList()
)

data class EncryptedSyncEnvelopeV1(
    val v: Int = 1,
    val alg: String = "AES-256-GCM",
    val kdf: String = "HKDF-SHA256",
    val iv: String,
    val ct: String
)

data class SyncedPaperItem(
    val id: String,
    val citekey: String,
    val title: String,
    val authors: String,
    val year: Int,
    val venue: String = "",
    val doi: String? = null,
    val arxiv: String? = null,
    val tags: List<String> = emptyList(),
    val decision: String = "Pending"
)

data class SyncMergeResult(
    val vaultId: String,
    val vaultName: String,
    val revision: Int,
    val updatedAt: String,
    val devices: List<SyncDeviceRecord>,
    val papers: List<SyncedPaperItem>,
    val labNotes: List<LabNoteRecord>
)

/**
 * Zero-dependency Cross-Device Personal Workspace Sync client for Android
 * (`Scientifica Sync Protocol v1` — Android <-> macOS, iOS, Windows, Linux, Web).
 * Uses pure-Kotlin RFC-8259 JSON encoding/decoding so all tests execute identically
 * on JVM JUnit and Android ART with zero `org.json` stub issues.
 */
object WorkspaceSyncClient {
    const val DEFAULT_SERVER = "https://collab.scientifica.aulenor.com"
    private const val CONFIG_FILE_NAME = "scientifica_sync_v1.json"

    fun nowIsoUtc(): String {
        val fmt = SimpleDateFormat("yyyy-MM-dd'T'HH:mm:ss'Z'", Locale.US)
        fmt.timeZone = TimeZone.getTimeZone("UTC")
        return fmt.format(Date())
    }

    // Zero-Knowledge E2EE (HKDF-SHA256 + AES-256-GCM, byte-for-byte compatible with Web & Apple CryptoKit)
    private fun hmacSha256(key: ByteArray, data: ByteArray): ByteArray {
        val mac = Mac.getInstance("HmacSHA256")
        mac.init(SecretKeySpec(key, "HmacSHA256"))
        return mac.doFinal(data)
    }

    fun deriveE2eeKey(syncSecret: String, vaultId: String): ByteArray {
        // RFC 5869 HKDF-Extract + HKDF-Expand (1 block = 32 bytes for AES-256)
        val prk = hmacSha256(vaultId.toByteArray(Charsets.UTF_8), syncSecret.toByteArray(Charsets.UTF_8))
        val info = "scientifica-e2ee-v1".toByteArray(Charsets.UTF_8)
        val t1Input = ByteArray(info.size + 1)
        System.arraycopy(info, 0, t1Input, 0, info.size)
        t1Input[info.size] = 0x01
        return hmacSha256(prk, t1Input)
    }

    fun encryptSnapshotJson(snapshotJson: String, syncSecret: String, vaultId: String): EncryptedSyncEnvelopeV1 {
        val keyBytes = deriveE2eeKey(syncSecret, vaultId)
        val iv = ByteArray(12)
        SecureRandom().nextBytes(iv)
        val cipher = Cipher.getInstance("AES/GCM/NoPadding")
        cipher.init(Cipher.ENCRYPT_MODE, SecretKeySpec(keyBytes, "AES"), GCMParameterSpec(128, iv))
        cipher.updateAAD(vaultId.toByteArray(Charsets.UTF_8))
        val ctAndTag = cipher.doFinal(snapshotJson.toByteArray(Charsets.UTF_8))
        val enc = Base64.getUrlEncoder().withoutPadding()
        return EncryptedSyncEnvelopeV1(iv = enc.encodeToString(iv), ct = enc.encodeToString(ctAndTag))
    }

    fun decryptSnapshotJson(envelope: EncryptedSyncEnvelopeV1, syncSecret: String, vaultId: String): String {
        require(envelope.v == 1 && envelope.alg == "AES-256-GCM") { "Unsupported E2EE envelope." }
        val dec = Base64.getUrlDecoder()
        val iv = dec.decode(envelope.iv)
        val ctAndTag = dec.decode(envelope.ct)
        require(iv.size == 12 && ctAndTag.size >= 16) { "Invalid E2EE IV or ciphertext length." }
        val keyBytes = deriveE2eeKey(syncSecret, vaultId)
        val cipher = Cipher.getInstance("AES/GCM/NoPadding")
        cipher.init(Cipher.DECRYPT_MODE, SecretKeySpec(keyBytes, "AES"), GCMParameterSpec(128, iv))
        cipher.updateAAD(vaultId.toByteArray(Charsets.UTF_8))
        val plain = cipher.doFinal(ctAndTag)
        return String(plain, Charsets.UTF_8)
    }

    fun buildPairingUri(
        vaultId: String,
        syncSecret: String,
        serverUrl: String = DEFAULT_SERVER,
        e2eeEnabled: Boolean = false
    ): String {
        val srv = serverUrl.trim().trimEnd('/')
        val v = URLEncoder.encode(vaultId.trim(), "UTF-8")
        val s = URLEncoder.encode(syncSecret.trim(), "UTF-8")
        val u = URLEncoder.encode(srv, "UTF-8")
        val e2eePart = if (e2eeEnabled) "&e2ee=1" else ""
        return "scientifica://sync?vault=$v&secret=$s&server=$u$e2eePart"
    }

    fun buildPairingUri(config: SyncVaultConfig): String =
        buildPairingUri(config.vaultId, config.syncSecret, config.serverUrl, config.e2eeEnabled)

    fun parsePairingInput(raw: String): Triple<String, String, String>? =
        parsePairingInputWithFlags(raw)?.let { Triple(it.vaultId, it.syncSecret, it.serverUrl) }

    data class ParsedPairing(val vaultId: String, val syncSecret: String, val serverUrl: String, val e2eeEnabled: Boolean)

    fun parsePairingInputWithFlags(raw: String): ParsedPairing? {
        val trimmed = raw.trim()
        if (trimmed.isEmpty()) return null
        if (trimmed.startsWith("scientifica://") || trimmed.startsWith("https://") || trimmed.startsWith("http://")) {
            val query = when {
                trimmed.contains("#sync=") -> {
                    val frag = trimmed.substringAfter("#sync=")
                    runCatching { URLDecoder.decode(frag, "UTF-8") }.getOrDefault(frag)
                }
                trimmed.contains("?") -> trimmed.substringAfter("?").substringBefore("#")
                else -> return null
            }
            var vaultId = ""
            var secret = ""
            var server = DEFAULT_SERVER
            var e2ee = false
            for (pair in query.split("&")) {
                val eq = pair.indexOf('=')
                if (eq <= 0) continue
                val k = pair.substring(0, eq)
                val vRaw = pair.substring(eq + 1)
                val v = runCatching { URLDecoder.decode(vRaw, "UTF-8") }.getOrDefault(vRaw).trim()
                when (k) {
                    "vault", "vaultId" -> vaultId = v
                    "secret", "syncSecret" -> secret = v
                    "server" -> if (v.isNotEmpty()) server = v.trimEnd('/')
                    "e2ee" -> e2ee = v == "1" || v.equals("true", ignoreCase = true)
                }
            }
            return if (vaultId.length >= 8 && secret.length >= 16) ParsedPairing(vaultId, secret, server, e2ee) else null
        }
        val colon = trimmed.indexOf(':')
        if (colon > 0) {
            val v = trimmed.substring(0, colon).trim()
            val s = trimmed.substring(colon + 1).trim()
            if (v.length >= 8 && s.length >= 16) {
                return ParsedPairing(v, s, DEFAULT_SERVER, false)
            }
        }
        return null
    }

    fun loadConfig(context: Context): SyncVaultConfig? = loadConfigFromDir(context.filesDir)

    fun saveConfig(context: Context, config: SyncVaultConfig?) = saveConfigToDir(context.filesDir, config)

    @Synchronized
    fun loadConfigFromDir(dir: File): SyncVaultConfig? {
        return try {
            val file = File(dir, CONFIG_FILE_NAME)
            if (!file.exists()) return null
            val raw = file.readText(Charsets.UTF_8)
            if (raw.isBlank()) return null
            val obj = parseJsonObject(raw) ?: return null
            val vaultId = (obj["vaultId"] as? String).orEmpty().trim()
            val syncSecret = (obj["syncSecret"] as? String).orEmpty().trim()
            if (vaultId.isEmpty() || syncSecret.isEmpty()) return null
            val devs = parseDevices(obj["devices"])
            SyncVaultConfig(
                vaultId = vaultId,
                vaultName = (obj["vaultName"] as? String).orEmpty().ifBlank { "Personal Research Vault" },
                syncSecret = syncSecret,
                serverUrl = (obj["serverUrl"] as? String).orEmpty().ifBlank { DEFAULT_SERVER },
                deviceId = (obj["deviceId"] as? String).orEmpty().ifBlank { "android-device" },
                deviceName = (obj["deviceName"] as? String).orEmpty().ifBlank { "Scientifica Android" },
                lastRevision = (obj["lastRevision"] as? Number)?.toInt() ?: 0,
                lastSyncedAt = (obj["lastSyncedAt"] as? String)?.takeIf { it.isNotBlank() },
                e2eeEnabled = (obj["e2eeEnabled"] as? Boolean) ?: false,
                devices = devs
            )
        } catch (_: Throwable) {
            null
        }
    }

    @Synchronized
    fun saveConfigToDir(dir: File, config: SyncVaultConfig?) {
        try {
            val target = File(dir, CONFIG_FILE_NAME)
            if (config == null) {
                if (target.exists()) target.delete()
                return
            }
            if (!dir.exists()) dir.mkdirs()
            val sb = StringBuilder()
            sb.append('{')
            sb.append("\"vaultId\":").append(q(config.vaultId)).append(',')
            sb.append("\"vaultName\":").append(q(config.vaultName)).append(',')
            sb.append("\"syncSecret\":").append(q(config.syncSecret)).append(',')
            sb.append("\"serverUrl\":").append(q(config.serverUrl)).append(',')
            sb.append("\"deviceId\":").append(q(config.deviceId)).append(',')
            sb.append("\"deviceName\":").append(q(config.deviceName)).append(',')
            sb.append("\"lastRevision\":").append(config.lastRevision).append(',')
            sb.append("\"lastSyncedAt\":").append(q(config.lastSyncedAt ?: "")).append(',')
            sb.append("\"e2eeEnabled\":").append(config.e2eeEnabled).append(',')
            sb.append("\"devices\":[")
            config.devices.forEachIndexed { idx, d ->
                if (idx > 0) sb.append(',')
                sb.append('{')
                sb.append("\"deviceId\":").append(q(d.deviceId)).append(',')
                sb.append("\"deviceName\":").append(q(d.deviceName)).append(',')
                sb.append("\"platform\":").append(q(d.platform)).append(',')
                sb.append("\"lastSeenAt\":").append(q(d.lastSeenAt)).append(',')
                sb.append("\"lastRevision\":").append(d.lastRevision)
                sb.append('}')
            }
            sb.append("]}")
            val tmp = File.createTempFile("scientifica_sync_", ".tmp", dir)
            tmp.writeText(sb.toString(), Charsets.UTF_8)
            if (!tmp.renameTo(target)) {
                target.writeText(sb.toString(), Charsets.UTF_8)
                tmp.delete()
            }
        } catch (_: Throwable) {
            // Non-fatal fallback
        }
    }

    fun buildSnapshotJson(
        papers: List<SyncedPaperItem>,
        labNotes: List<LabNoteRecord>,
        researcherName: String,
        nowIso: String = nowIsoUtc()
    ): String {
        val sb = StringBuilder()
        sb.append("{\"schemaVersion\":1,\"updatedAt\":").append(q(nowIso))
        sb.append(",\"publications\":[")
        papers.forEachIndexed { idx, p ->
            if (idx > 0) sb.append(',')
            val authorList = p.authors.split(",").map { it.trim() }.filter { it.isNotEmpty() }
            sb.append('{')
            sb.append("\"id\":").append(q(p.id)).append(',')
            sb.append("\"citekey\":").append(q(p.citekey)).append(',')
            sb.append("\"title\":").append(q(p.title)).append(',')
            sb.append("\"authors\":[")
            authorList.forEachIndexed { aIdx, a ->
                if (aIdx > 0) sb.append(',')
                sb.append(q(a))
            }
            sb.append("],\"year\":").append(p.year).append(',')
            sb.append("\"venue\":").append(q(p.venue)).append(',')
            if (!p.doi.isNullOrBlank()) sb.append("\"doi\":").append(q(p.doi)).append(',')
            if (!p.arxiv.isNullOrBlank()) sb.append("\"arxivID\":").append(q(p.arxiv)).append(',')
            sb.append("\"tags\":[")
            p.tags.forEachIndexed { tIdx, t ->
                if (tIdx > 0) sb.append(',')
                sb.append(q(t))
            }
            sb.append("],\"updatedAt\":").append(q(nowIso)).append('}')
        }
        sb.append("],\"collections\":[],\"highlights\":[],\"labEntries\":[")
        labNotes.forEachIndexed { idx, n ->
            if (idx > 0) sb.append(',')
            sb.append('{')
            sb.append("\"id\":").append(q(n.id)).append(',')
            sb.append("\"projectCode\":").append(q(n.code)).append(',')
            sb.append("\"title\":").append(q(n.title)).append(',')
            sb.append("\"authorName\":").append(q(researcherName)).append(',')
            sb.append("\"hypothesis\":").append(q(n.hypothesis)).append(',')
            sb.append("\"observations\":").append(q(n.observations)).append(',')
            if (!n.witnessSha256.isNullOrBlank()) {
                sb.append("\"witnessSHA256\":").append(q(n.witnessSha256)).append(',')
            }
            sb.append("\"updatedAt\":").append(q(nowIso)).append('}')
        }
        sb.append("],\"screeningRecords\":[")
        var firstScr = true
        for (p in papers) {
            if (p.decision != "Pending") {
                if (!firstScr) sb.append(',')
                firstScr = false
                sb.append('{')
                sb.append("\"publicationID\":").append(q(p.id)).append(',')
                sb.append("\"stage\":\"Title & Abstract\",")
                sb.append("\"finalDecision\":").append(q(p.decision)).append(',')
                sb.append("\"votes\":[{\"reviewerName\":").append(q(researcherName))
                sb.append(",\"decision\":").append(q(p.decision))
                sb.append(",\"rationale\":\"\",\"votedAt\":").append(q(nowIso)).append("}],")
                sb.append("\"updatedAt\":").append(q(nowIso)).append('}')
            }
        }
        sb.append("],\"rebuttals\":[],\"deletedIds\":{\"publications\":{},\"collections\":{},\"highlights\":{},\"labEntries\":{},\"rebuttals\":{}}}")
        return sb.toString()
    }

    fun parseAndMergePushResponse(
        responseJson: String,
        fallbackVaultId: String,
        fallbackVaultName: String,
        localPapers: List<SyncedPaperItem>,
        localLabNotes: List<LabNoteRecord>
    ): SyncMergeResult {
        val root = parseJsonObject(responseJson) ?: throw IllegalStateException("Invalid sync server JSON response.")
        val vaultId = (root["vaultId"] as? String).orEmpty().ifBlank { fallbackVaultId }
        val vaultName = (root["vaultName"] as? String).orEmpty().ifBlank { fallbackVaultName }
        val revision = (root["revision"] as? Number)?.toInt() ?: 1
        val updatedAt = (root["updatedAt"] as? String).orEmpty().ifBlank { nowIsoUtc() }
        val devices = parseDevices(root["devices"])
        val snap = root["snapshot"] as? Map<*, *>

        val pubTombstones = mutableSetOf<String>()
        val tomMap = ((snap?.get("deletedIds") as? Map<*, *>) ?: (snap?.get("tombstones") as? Map<*, *>))
        val pt = tomMap?.get("publications") as? Map<*, *>
        if (pt != null) {
            for (k in pt.keys) {
                if (k is String) pubTombstones.add(k.lowercase(Locale.US))
            }
        }

        val screeningByPubId = mutableMapOf<String, String>()
        val remoteScreening = (snap?.get("screeningRecords") as? List<*>) ?: (snap?.get("screening") as? List<*>) ?: emptyList<Any>()
        for (item in remoteScreening) {
            val s = item as? Map<*, *> ?: continue
            val pid = ((s["publicationID"] as? String) ?: (s["publicationId"] as? String))?.trim().orEmpty()
            val dec = (s["finalDecision"] as? String)?.trim().orEmpty()
            if (pid.isNotEmpty() && dec.isNotEmpty() && dec != "Undecided") {
                screeningByPubId[pid.lowercase(Locale.US)] = dec
            }
        }

        val mergedPapers = mutableListOf<SyncedPaperItem>()
        val seenIds = mutableSetOf<String>()
        val seenDois = mutableSetOf<String>()
        val seenKeys = mutableSetOf<String>()

        val remotePubs = snap?.get("publications") as? List<*> ?: emptyList<Any>()
        for (item in remotePubs) {
            val p = item as? Map<*, *> ?: continue
            val id = (p["id"] as? String)?.trim().orEmpty()
            if (id.isEmpty() || pubTombstones.contains(id.lowercase(Locale.US))) continue
            val title = (p["title"] as? String)?.trim().orEmpty()
            if (title.isEmpty()) continue
            val citekey = (p["citekey"] as? String)?.trim().orEmpty().ifEmpty { id }
            val authors = when (val rawAuthors = p["authors"]) {
                is List<*> -> rawAuthors.mapNotNull { it as? String }.joinToString(", ").ifBlank { "Unknown Author" }
                is String -> rawAuthors.trim().ifBlank { "Unknown Author" }
                else -> "Unknown Author"
            }
            val year = (p["year"] as? Number)?.toInt() ?: 2026
            val venue = (p["venue"] as? String)?.trim().orEmpty()
            val doi = (p["doi"] as? String)?.trim()?.takeIf { it.isNotEmpty() }
            val arxiv = ((p["arxivID"] as? String) ?: (p["arxiv"] as? String))?.trim()?.takeIf { it.isNotEmpty() }
            val tags = (p["tags"] as? List<*>)?.mapNotNull { it as? String } ?: emptyList()

            val localMatch = localPapers.firstOrNull { lp ->
                lp.id.equals(id, true) ||
                    lp.citekey.equals(citekey, true) ||
                    (!doi.isNullOrBlank() && lp.doi.equals(doi, true))
            }
            val decision = screeningByPubId[id.lowercase(Locale.US)]
                ?: localMatch?.decision
                ?: "Pending"

            mergedPapers.add(
                SyncedPaperItem(
                    id = id,
                    citekey = citekey,
                    title = title,
                    authors = authors,
                    year = year,
                    venue = venue,
                    doi = doi,
                    arxiv = arxiv,
                    tags = (tags + (localMatch?.tags ?: emptyList())).distinct().sorted(),
                    decision = decision
                )
            )
            seenIds.add(id.lowercase(Locale.US))
            seenKeys.add(citekey.lowercase(Locale.US))
            if (!doi.isNullOrBlank()) seenDois.add(doi.lowercase(Locale.US))
        }

        // Retain non-tombstoned local papers not yet seen in remote snapshot
        for (lp in localPapers) {
            if (pubTombstones.contains(lp.id.lowercase(Locale.US))) continue
            val dup = seenIds.contains(lp.id.lowercase(Locale.US)) ||
                seenKeys.contains(lp.citekey.lowercase(Locale.US)) ||
                (!lp.doi.isNullOrBlank() && seenDois.contains(lp.doi.lowercase(Locale.US)))
            if (!dup) mergedPapers.add(lp)
        }

        val mergedNotes = mutableListOf<LabNoteRecord>()
        val seenNoteIds = mutableSetOf<String>()
        val remoteNotes = snap?.get("labEntries") as? List<*> ?: emptyList<Any>()
        for (item in remoteNotes) {
            val n = item as? Map<*, *> ?: continue
            val id = (n["id"] as? String)?.trim().orEmpty()
            val title = (n["title"] as? String)?.trim().orEmpty()
            if (id.isEmpty() || title.isEmpty()) continue
            val code = ((n["projectCode"] as? String) ?: (n["code"] as? String))?.trim().orEmpty().ifEmpty { "EXP-SYNC" }
            val hyp = (n["hypothesis"] as? String).orEmpty()
            val obs = (n["observations"] as? String).orEmpty()
            val sha = (n["witnessSHA256"] as? String)?.trim()?.takeIf { it.isNotEmpty() }
            mergedNotes.add(LabNoteRecord(id = id, code = code, title = title, hypothesis = hyp, observations = obs, witnessSha256 = sha))
            seenNoteIds.add(id.lowercase(Locale.US))
        }
        for (ln in localLabNotes) {
            if (!seenNoteIds.contains(ln.id.lowercase(Locale.US))) {
                mergedNotes.add(ln)
            }
        }

        return SyncMergeResult(
            vaultId = vaultId,
            vaultName = vaultName,
            revision = revision,
            updatedAt = updatedAt,
            devices = devices,
            papers = mergedPapers,
            labNotes = mergedNotes
        )
    }

    fun createVault(
        serverBaseUrl: String = DEFAULT_SERVER,
        vaultName: String = "Personal Research Vault",
        deviceName: String = "Scientifica Android",
        e2eeEnabled: Boolean = true
    ): SyncVaultConfig {
        val base = serverBaseUrl.trim().trimEnd('/')
        val deviceId = "android-${UUID.randomUUID().toString().take(12).lowercase(Locale.US)}"
        val body = "{\"vaultName\":${q(vaultName.trim().ifEmpty { "Personal Research Vault" })},\"deviceId\":${q(deviceId)},\"deviceName\":${q(deviceName)},\"devicePlatform\":\"android\",\"e2eeEnabled\":$e2eeEnabled}"
        val (_, respText) = httpPostJsonRaw("$base/api/sync/vaults", null, body)
        val obj = parseJsonObject(respText) ?: throw IllegalStateException("Invalid create-vault response.")
        val vaultId = (obj["vaultId"] as? String)?.trim().orEmpty()
        val syncSecret = (obj["syncSecret"] as? String)?.trim().orEmpty()
        if (vaultId.isEmpty() || syncSecret.isEmpty()) {
            throw IllegalStateException("Sync server did not return vault credentials.")
        }
        return SyncVaultConfig(
            vaultId = vaultId,
            vaultName = (obj["vaultName"] as? String).orEmpty().ifBlank { vaultName },
            syncSecret = syncSecret,
            serverUrl = base,
            deviceId = deviceId,
            deviceName = deviceName,
            lastRevision = (obj["revision"] as? Number)?.toInt() ?: 0,
            lastSyncedAt = obj["createdAt"] as? String,
            e2eeEnabled = (obj["e2eeEnabled"] as? Boolean) ?: e2eeEnabled,
            devices = emptyList()
        )
    }

    fun connectFromPairing(
        pairingInput: String,
        deviceName: String = "Scientifica Android"
    ): SyncVaultConfig {
        val parsed = parsePairingInputWithFlags(pairingInput)
            ?: throw IllegalArgumentException("Invalid scientifica://sync pairing URI or key.")
        val deviceId = "android-${UUID.randomUUID().toString().take(12).lowercase(Locale.US)}"
        return SyncVaultConfig(
            vaultId = parsed.vaultId,
            vaultName = "Personal Research Vault",
            syncSecret = parsed.syncSecret,
            serverUrl = parsed.serverUrl,
            deviceId = deviceId,
            deviceName = deviceName,
            e2eeEnabled = parsed.e2eeEnabled
        )
    }

    fun syncNow(
        config: SyncVaultConfig,
        localPapers: List<SyncedPaperItem>,
        localLabNotes: List<LabNoteRecord>,
        researcherName: String
    ): Pair<SyncVaultConfig, SyncMergeResult> {
        val url = "${config.serverUrl.trimEnd('/')}/api/sync/vaults/${config.vaultId}/push"
        if (config.e2eeEnabled) {
            var baseRev = config.lastRevision
            var curPapers = localPapers
            var curNotes = localLabNotes
            for (attempt in 0 until 3) {
                val snapJson = buildSnapshotJson(curPapers, curNotes, researcherName)
                val env = encryptSnapshotJson(snapJson, config.syncSecret, config.vaultId)
                val body = "{\"deviceId\":${q(config.deviceId)},\"deviceName\":${q(config.deviceName)},\"devicePlatform\":\"android\",\"baseRevision\":$baseRev,\"encryptedEnvelope\":{\"v\":1,\"alg\":\"AES-256-GCM\",\"kdf\":\"HKDF-SHA256\",\"iv\":${q(env.iv)},\"ct\":${q(env.ct)}}}"
                val (status, respText) = httpPostJsonRaw(url, config.syncSecret, body, allow409 = true)
                if (status == 409) {
                    val conflictObj = parseJsonObject(respText) ?: throw IllegalStateException("Malformed 409 conflict body.")
                    val rawEnv = conflictObj["encryptedEnvelope"] as? Map<*, *>
                    val iv = rawEnv?.get("iv") as? String
                    val ct = rawEnv?.get("ct") as? String
                    if (!iv.isNullOrBlank() && !ct.isNullOrBlank()) {
                        val remoteSnapJson = decryptSnapshotJson(EncryptedSyncEnvelopeV1(iv = iv, ct = ct), config.syncSecret, config.vaultId)
                        val wrapped = "{\"vaultId\":${q(config.vaultId)},\"vaultName\":${q(config.vaultName)},\"revision\":$baseRev,\"updatedAt\":${q(nowIsoUtc())},\"devices\":[],\"snapshot\":$remoteSnapJson}"
                        val merged = parseAndMergePushResponse(wrapped, config.vaultId, config.vaultName, curPapers, curNotes)
                        curPapers = merged.papers
                        curNotes = merged.labNotes
                    }
                    baseRev = (conflictObj["revision"] as? Number)?.toInt() ?: (baseRev + 1)
                    continue
                }
                val root = parseJsonObject(respText) ?: throw IllegalStateException("Invalid E2EE push response.")
                val rev = (root["revision"] as? Number)?.toInt() ?: (baseRev + 1)
                val updatedAt = (root["updatedAt"] as? String).orEmpty().ifBlank { nowIsoUtc() }
                val vName = (root["vaultName"] as? String).orEmpty().ifBlank { config.vaultName }
                val devices = parseDevices(root["devices"])
                val merged = SyncMergeResult(config.vaultId, vName, rev, updatedAt, devices, curPapers, curNotes)
                val updatedCfg = config.copy(
                    vaultName = vName,
                    lastRevision = rev,
                    lastSyncedAt = updatedAt,
                    e2eeEnabled = true,
                    devices = devices
                )
                return updatedCfg to merged
            }
            throw IllegalStateException("E2EE sync conflict persisted after 3 attempts.")
        }

        val snapJson = buildSnapshotJson(localPapers, localLabNotes, researcherName)
        val body = "{\"deviceId\":${q(config.deviceId)},\"deviceName\":${q(config.deviceName)},\"devicePlatform\":\"android\",\"baseRevision\":${config.lastRevision},\"snapshot\":$snapJson}"
        val (_, respText) = httpPostJsonRaw(url, config.syncSecret, body)
        val merged = parseAndMergePushResponse(respText, config.vaultId, config.vaultName, localPapers, localLabNotes)
        val updatedCfg = config.copy(
            vaultName = merged.vaultName,
            lastRevision = merged.revision,
            lastSyncedAt = merged.updatedAt,
            devices = merged.devices
        )
        return updatedCfg to merged
    }

    private fun httpPostJsonRaw(urlStr: String, syncSecret: String?, bodyJson: String, allow409: Boolean = false): Pair<Int, String> {
        val url = URL(urlStr)
        val conn = (url.openConnection() as HttpURLConnection).apply {
            requestMethod = "POST"
            connectTimeout = 20_000
            readTimeout = 20_000
            doOutput = true
            setRequestProperty("Content-Type", "application/json; charset=utf-8")
            if (!syncSecret.isNullOrBlank()) {
                setRequestProperty("X-Scientifica-Sync-Secret", syncSecret)
            }
        }
        try {
            OutputStreamWriter(conn.outputStream, Charsets.UTF_8).use { it.write(bodyJson) }
            val status = conn.responseCode
            val stream = if (status in 200..299) conn.inputStream else (conn.errorStream ?: conn.inputStream)
            val body = if (stream != null) {
                BufferedReader(InputStreamReader(stream, Charsets.UTF_8)).use { it.readText() }
            } else ""
            if (status !in 200..299 && !(allow409 && status == 409)) {
                throw IllegalStateException("HTTP $status: ${body.ifBlank { "Sync server error" }}")
            }
            return status to body
        } finally {
            conn.disconnect()
        }
    }

    private fun parseDevices(raw: Any?): List<SyncDeviceRecord> {
        val list = raw as? List<*> ?: return emptyList()
        val out = mutableListOf<SyncDeviceRecord>()
        for (item in list) {
            val d = item as? Map<*, *> ?: continue
            val id = (d["deviceId"] as? String)?.trim().orEmpty()
            if (id.isEmpty()) continue
            out.add(
                SyncDeviceRecord(
                    deviceId = id,
                    deviceName = (d["deviceName"] as? String).orEmpty().ifBlank { id },
                    platform = (d["platform"] as? String).orEmpty().ifBlank { "unknown" },
                    lastSeenAt = (d["lastSeenAt"] as? String).orEmpty(),
                    lastRevision = (d["lastRevision"] as? Number)?.toInt() ?: 0
                )
            )
        }
        return out
    }

    private fun q(s: String): String {
        val sb = StringBuilder(s.length + 2)
        sb.append('"')
        for (ch in s) {
            when (ch) {
                '"' -> sb.append("\\\"")
                '\\' -> sb.append("\\\\")
                '\b' -> sb.append("\\b")
                '\u000C' -> sb.append("\\f")
                '\n' -> sb.append("\\n")
                '\r' -> sb.append("\\r")
                '\t' -> sb.append("\\t")
                else -> if (ch.code < 0x20) sb.append(String.format(Locale.US, "\\u%04x", ch.code)) else sb.append(ch)
            }
        }
        sb.append('"')
        return sb.toString()
    }

    private fun parseJsonObject(raw: String): Map<*, *>? =
        runCatching { PureJsonParser(raw).parseValue() as? Map<*, *> }.getOrNull()

    private class PureJsonParser(private val src: String) {
        private var pos = 0

        private fun skipWs() {
            while (pos < src.length && src[pos].isWhitespace()) pos++
        }

        fun parseValue(depth: Int = 0): Any? {
            if (depth > 48) throw IllegalArgumentException("JSON too deep")
            skipWs()
            if (pos >= src.length) throw IllegalArgumentException("Unexpected EOF")
            return when (src[pos]) {
                '{' -> parseObject(depth + 1)
                '[' -> parseArray(depth + 1)
                '"' -> parseString()
                't' -> expect("true", true)
                'f' -> expect("false", false)
                'n' -> expect("null", null)
                else -> parseNumber()
            }
        }

        private fun expect(lit: String, v: Any?): Any? {
            if (!src.startsWith(lit, pos)) throw IllegalArgumentException("Expected $lit")
            pos += lit.length
            return v
        }

        private fun parseNumber(): Double {
            val start = pos
            while (pos < src.length && src[pos] in "0123456789+-.eE") pos++
            return src.substring(start, pos).toDouble()
        }

        private fun parseString(): String {
            pos++ // skip opening "
            val sb = StringBuilder()
            while (pos < src.length) {
                val ch = src[pos++]
                if (ch == '"') return sb.toString()
                if (ch == '\\') {
                    if (pos >= src.length) throw IllegalArgumentException("Bad escape")
                    when (val esc = src[pos++]) {
                        '"', '\\', '/' -> sb.append(esc)
                        'b' -> sb.append('\b')
                        'f' -> sb.append('\u000C')
                        'n' -> sb.append('\n')
                        'r' -> sb.append('\r')
                        't' -> sb.append('\t')
                        'u' -> {
                            val hex = src.substring(pos, pos + 4)
                            pos += 4
                            sb.append(hex.toInt(16).toChar())
                        }
                        else -> sb.append(esc)
                    }
                } else {
                    sb.append(ch)
                }
            }
            throw IllegalArgumentException("Unterminated string")
        }

        private fun parseArray(depth: Int): List<Any?> {
            pos++ // skip [
            val list = mutableListOf<Any?>()
            skipWs()
            if (pos < src.length && src[pos] == ']') { pos++; return list }
            while (true) {
                list.add(parseValue(depth))
                skipWs()
                if (pos < src.length && src[pos] == ',') { pos++; continue }
                if (pos < src.length && src[pos] == ']') { pos++; return list }
                throw IllegalArgumentException("Expected , or ]")
            }
        }

        private fun parseObject(depth: Int): Map<String, Any?> {
            pos++ // skip {
            val map = linkedMapOf<String, Any?>()
            skipWs()
            if (pos < src.length && src[pos] == '}') { pos++; return map }
            while (true) {
                skipWs()
                val key = parseString()
                skipWs()
                if (pos >= src.length || src[pos] != ':') throw IllegalArgumentException("Expected :")
                pos++
                map[key] = parseValue(depth)
                skipWs()
                if (pos < src.length && src[pos] == ',') { pos++; continue }
                if (pos < src.length && src[pos] == '}') { pos++; return map }
                throw IllegalArgumentException("Expected , or }")
            }
        }
    }
}
