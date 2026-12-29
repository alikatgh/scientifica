// Copyright (c) 2026 Aulenor LLC. All rights reserved.
package com.aulenor.scientifica.core

import android.content.Context
import org.json.JSONArray
import org.json.JSONObject
import java.io.File

data class PersistedAndroidState(
    val labNotes: List<LabNoteRecord> = emptyList(),
    val prismaDecisions: Map<String, String> = emptyMap(),
    val researcherName: String = "Android Researcher",
    val lastPdfUri: String? = null
)

/**
 * Atomic JSON local vault in app-private `filesDir` so ELN SHA-256 notes, PRISMA votes,
 * researcher identity, and last PDF URI survive rotation and Android process death.
 */
object ScientificaVault {
    private const val FILE_NAME = "scientifica_vault_v1.json"

    fun load(context: Context): PersistedAndroidState {
        return try {
            val file = File(context.filesDir, FILE_NAME)
            if (!file.exists()) return PersistedAndroidState()
            val root = JSONObject(file.readText(Charsets.UTF_8))
            val notes = mutableListOf<LabNoteRecord>()
            val notesArr = root.optJSONArray("labNotes") ?: JSONArray()
            for (i in 0 until notesArr.length()) {
                val o = notesArr.getJSONObject(i)
                val sha = o.optString("witnessSha256", "").ifBlank { null }
                notes.add(
                    LabNoteRecord(
                        id = o.getString("id"),
                        code = o.getString("code"),
                        title = o.getString("title"),
                        hypothesis = o.optString("hypothesis", ""),
                        observations = o.optString("observations", ""),
                        witnessSha256 = sha
                    )
                )
            }
            val prismaMap = mutableMapOf<String, String>()
            val prismaObj = root.optJSONObject("prismaDecisions")
            if (prismaObj != null) {
                val keys = prismaObj.keys()
                while (keys.hasNext()) {
                    val k = keys.next()
                    prismaMap[k] = prismaObj.optString(k, "Pending")
                }
            }
            PersistedAndroidState(
                labNotes = notes,
                prismaDecisions = prismaMap,
                researcherName = root.optString("researcherName", "Android Researcher").ifBlank { "Android Researcher" },
                lastPdfUri = root.optString("lastPdfUri", "").ifBlank { null }
            )
        } catch (_: Throwable) {
            PersistedAndroidState()
        }
    }

    fun save(context: Context, state: PersistedAndroidState) {
        try {
            val root = JSONObject()
            val notesArr = JSONArray()
            for (n in state.labNotes) {
                notesArr.put(
                    JSONObject()
                        .put("id", n.id)
                        .put("code", n.code)
                        .put("title", n.title)
                        .put("hypothesis", n.hypothesis)
                        .put("observations", n.observations)
                        .put("witnessSha256", n.witnessSha256 ?: "")
                )
            }
            root.put("labNotes", notesArr)
            val prismaObj = JSONObject()
            for ((k, v) in state.prismaDecisions) {
                prismaObj.put(k, v)
            }
            root.put("prismaDecisions", prismaObj)
            root.put("researcherName", state.researcherName)
            root.put("lastPdfUri", state.lastPdfUri ?: "")

            val tmp = File(context.filesDir, "$FILE_NAME.tmp")
            val target = File(context.filesDir, FILE_NAME)
            tmp.writeText(root.toString(), Charsets.UTF_8)
            if (!tmp.renameTo(target)) {
                target.writeText(root.toString(), Charsets.UTF_8)
                tmp.delete()
            }
        } catch (_: Throwable) {
            // Non-fatal fallback
        }
    }
}
