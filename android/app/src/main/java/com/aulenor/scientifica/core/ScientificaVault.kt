// Copyright (c) 2026 Aulenor LLC. All rights reserved.
package com.aulenor.scientifica.core

import android.content.Context
import java.io.File

data class PersistedAndroidState(
    val labNotes: List<LabNoteRecord> = emptyList(),
    val prismaDecisions: Map<String, String> = emptyMap(),
    val researcherName: String = "Android Researcher",
    val lastPdfUri: String? = null
)

/**
 * Thread-safe, atomic local JSON vault in app-private `filesDir` so ELN SHA-256 notes,
 * PRISMA votes, researcher identity, and last PDF URI survive rotation and Android process death.
 * Uses pure-Kotlin RFC-8259 JSON serialization/parsing so it works identically on Android ART and JVM tests.
 */
object ScientificaVault {
    private const val FILE_NAME = "scientifica_vault_v1.json"

    fun load(context: Context): PersistedAndroidState = loadFromDir(context.filesDir)

    fun save(context: Context, state: PersistedAndroidState) = saveToDir(context.filesDir, state)

    @Synchronized
    fun loadFromDir(dir: File): PersistedAndroidState {
        return try {
            val file = File(dir, FILE_NAME)
            if (!file.exists()) return PersistedAndroidState()
            val raw = file.readText(Charsets.UTF_8)
            if (raw.isBlank()) return PersistedAndroidState()
            val parsed = MiniJsonParser(raw).parseValue() as? Map<*, *> ?: return PersistedAndroidState()

            val notes = mutableListOf<LabNoteRecord>()
            val notesList = parsed["labNotes"] as? List<*> ?: emptyList<Any>()
            for (item in notesList) {
                val o = item as? Map<*, *> ?: continue
                val id = (o["id"] as? String)?.trim().orEmpty()
                if (id.isEmpty()) continue
                val code = (o["code"] as? String)?.trim().orEmpty().ifEmpty { "EXP" }
                val title = (o["title"] as? String)?.trim().orEmpty().ifEmpty { "Untitled" }
                val sha = (o["witnessSha256"] as? String)?.trim().orEmpty().ifEmpty { null }
                notes.add(
                    LabNoteRecord(
                        id = id,
                        code = code,
                        title = title,
                        hypothesis = (o["hypothesis"] as? String).orEmpty(),
                        observations = (o["observations"] as? String).orEmpty(),
                        witnessSha256 = sha
                    )
                )
            }

            val prismaMap = mutableMapOf<String, String>()
            val prismaObj = parsed["prismaDecisions"] as? Map<*, *>
            if (prismaObj != null) {
                for ((k, v) in prismaObj) {
                    if (k is String && v is String) {
                        prismaMap[k] = v
                    }
                }
            }

            val name = (parsed["researcherName"] as? String)?.trim().orEmpty().ifEmpty { "Android Researcher" }
            val pdf = (parsed["lastPdfUri"] as? String)?.trim().orEmpty().ifEmpty { null }
            PersistedAndroidState(
                labNotes = notes,
                prismaDecisions = prismaMap,
                researcherName = name,
                lastPdfUri = pdf
            )
        } catch (_: Throwable) {
            PersistedAndroidState()
        }
    }

    @Synchronized
    fun saveToDir(dir: File, state: PersistedAndroidState) {
        try {
            if (!dir.exists()) dir.mkdirs()
            val payload = encodeState(state)
            val tmp = File.createTempFile("scientifica_vault_", ".tmp", dir)
            val target = File(dir, FILE_NAME)
            tmp.writeText(payload, Charsets.UTF_8)
            if (!tmp.renameTo(target)) {
                target.writeText(payload, Charsets.UTF_8)
                tmp.delete()
            }
        } catch (_: Throwable) {
            // Non-fatal fallback
        }
    }

    private fun jsonQuote(s: String): String {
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
                else -> if (ch.code < 0x20) {
                    sb.append(String.format(java.util.Locale.US, "\\u%04x", ch.code))
                } else {
                    sb.append(ch)
                }
            }
        }
        sb.append('"')
        return sb.toString()
    }

    private fun encodeState(state: PersistedAndroidState): String {
        val sb = StringBuilder()
        sb.append("{\"labNotes\":[")
        state.labNotes.forEachIndexed { idx, n ->
            if (idx > 0) sb.append(',')
            sb.append('{')
            sb.append("\"id\":").append(jsonQuote(n.id)).append(',')
            sb.append("\"code\":").append(jsonQuote(n.code)).append(',')
            sb.append("\"title\":").append(jsonQuote(n.title)).append(',')
            sb.append("\"hypothesis\":").append(jsonQuote(n.hypothesis)).append(',')
            sb.append("\"observations\":").append(jsonQuote(n.observations)).append(',')
            sb.append("\"witnessSha256\":").append(jsonQuote(n.witnessSha256 ?: ""))
            sb.append('}')
        }
        sb.append("],\"prismaDecisions\":{")
        var first = true
        for ((k, v) in state.prismaDecisions) {
            if (!first) sb.append(',')
            first = false
            sb.append(jsonQuote(k)).append(':').append(jsonQuote(v))
        }
        sb.append("},\"researcherName\":").append(jsonQuote(state.researcherName))
        sb.append(",\"lastPdfUri\":").append(jsonQuote(state.lastPdfUri ?: ""))
        sb.append('}')
        return sb.toString()
    }

    private class MiniJsonParser(private val src: String) {
        private var pos = 0

        private fun skipWs() {
            while (pos < src.length && src[pos].isWhitespace()) pos++
        }

        fun parseValue(depth: Int = 0): Any? {
            if (depth > 32) throw IllegalArgumentException("JSON nesting too deep")
            skipWs()
            if (pos >= src.length) throw IllegalArgumentException("Unexpected EOF")
            return when (src[pos]) {
                '{' -> parseObject(depth + 1)
                '[' -> parseArray(depth + 1)
                '"' -> parseString()
                't' -> expectLiteral("true", true)
                'f' -> expectLiteral("false", false)
                'n' -> expectLiteral("null", null)
                else -> parseNumber()
            }
        }

        private fun expectLiteral(lit: String, value: Any?): Any? {
            if (!src.startsWith(lit, pos)) throw IllegalArgumentException("Expected $lit")
            pos += lit.length
            return value
        }

        private fun parseNumber(): Double {
            val start = pos
            while (pos < src.length && src[pos] in "0123456789+-.eE") pos++
            return src.substring(start, pos).toDouble()
        }

        private fun parseString(): String {
            if (src[pos] != '"') throw IllegalArgumentException("Expected quote")
            pos++
            val sb = StringBuilder()
            while (pos < src.length) {
                val ch = src[pos++]
                if (ch == '"') return sb.toString()
                if (ch == '\\') {
                    if (pos >= src.length) throw IllegalArgumentException("Unterminated escape")
                    when (val esc = src[pos++]) {
                        '"', '\\', '/' -> sb.append(esc)
                        'b' -> sb.append('\b')
                        'f' -> sb.append('\u000C')
                        'n' -> sb.append('\n')
                        'r' -> sb.append('\r')
                        't' -> sb.append('\t')
                        'u' -> {
                            if (pos + 4 > src.length) throw IllegalArgumentException("Bad unicode escape")
                            val hex = src.substring(pos, pos + 4)
                            pos += 4
                            sb.append(hex.toInt(16).toChar())
                        }
                        else -> throw IllegalArgumentException("Unknown escape $esc")
                    }
                } else {
                    sb.append(ch)
                }
            }
            throw IllegalArgumentException("Unterminated string")
        }

        private fun parseObject(depth: Int): Map<String, Any?> {
            pos++ // '{'
            val map = LinkedHashMap<String, Any?>()
            skipWs()
            if (pos < src.length && src[pos] == '}') {
                pos++
                return map
            }
            while (pos < src.length) {
                skipWs()
                val key = parseString()
                skipWs()
                if (pos >= src.length || src[pos++] != ':') throw IllegalArgumentException("Expected ':'")
                map[key] = parseValue(depth)
                skipWs()
                if (pos >= src.length) throw IllegalArgumentException("Unterminated object")
                when (src[pos++]) {
                    '}' -> return map
                    ',' -> continue
                    else -> throw IllegalArgumentException("Expected ',' or '}'")
                }
            }
            throw IllegalArgumentException("Unterminated object")
        }

        private fun parseArray(depth: Int): List<Any?> {
            pos++ // '['
            val list = ArrayList<Any?>()
            skipWs()
            if (pos < src.length && src[pos] == ']') {
                pos++
                return list
            }
            while (pos < src.length) {
                list.add(parseValue(depth))
                skipWs()
                if (pos >= src.length) throw IllegalArgumentException("Unterminated array")
                when (src[pos++]) {
                    ']' -> return list
                    ',' -> continue
                    else -> throw IllegalArgumentException("Expected ',' or ']'")
                }
            }
            throw IllegalArgumentException("Unterminated array")
        }
    }
}
