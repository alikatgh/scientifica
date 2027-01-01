// Copyright (c) 2026 Aulenor LLC. All rights reserved.
package com.aulenor.scientifica.core

import org.json.JSONArray
import org.json.JSONObject
import java.io.BufferedReader
import java.io.InputStreamReader
import java.io.OutputStreamWriter
import java.net.HttpURLConnection
import java.net.URL
import java.net.URLEncoder

data class JoinedLabRoom(
    val roomId: String,
    val name: String,
    val inviteCode: String,
    val blindScreening: Boolean,
    val memberToken: String = ""
)
data class RoomSnapshotSummary(
    val roomId: String,
    val roomName: String,
    val memberCount: Int,
    val publicationCount: Int,
    val commentCount: Int,
    val prismaVoteCount: Int
)

/**
 * Hardened zero-dependency HTTPS client connecting Scientifica Android directly to
 * live Cloudflare Lab Rooms (`https://collab.scientifica.aulenor.com` or self-hosted Worker).
 * Handles null error streams, UTF-8 decoding, connection cleanup, and X-Scientifica-Invite auth header.
 */
object CollabClient {
    const val DEFAULT_SERVER = "https://collab.scientifica.aulenor.com"

    private fun readResponse(conn: HttpURLConnection): Pair<Int, String> {
        val status = conn.responseCode
        val stream = if (status in 200..299) conn.inputStream else (conn.errorStream ?: conn.inputStream)
        val body = if (stream != null) {
            BufferedReader(InputStreamReader(stream, Charsets.UTF_8)).use { it.readText() }
        } else {
            ""
        }
        return status to body
    }

    fun createRoom(
        serverBaseUrl: String = DEFAULT_SERVER,
        name: String,
        memberName: String,
        memberOrcid: String = "",
        blindScreening: Boolean = true
    ): JoinedLabRoom {
        val cleanName = name.trim()
        val cleanMember = memberName.trim()
        require(cleanName.isNotEmpty() && cleanMember.isNotEmpty()) { "Room name and researcher name are required." }
        val url = URL("${serverBaseUrl.trimEnd('/')}/api/rooms")
        val conn = (url.openConnection() as HttpURLConnection).apply {
            requestMethod = "POST"
            connectTimeout = 15_000
            readTimeout = 15_000
            doOutput = true
            setRequestProperty("Content-Type", "application/json; charset=utf-8")
        }
        try {
            val payload = JSONObject()
                .put("name", cleanName)
                .put("memberName", cleanMember)
                .put("memberORCID", memberOrcid.trim())
                .put("blindScreening", blindScreening)
            OutputStreamWriter(conn.outputStream, Charsets.UTF_8).use { it.write(payload.toString()) }
            val (status, body) = readResponse(conn)
            if (status !in 200..299) throw IllegalStateException("HTTP $status: ${body.ifBlank { "Server error" }}")
            val json = JSONObject(body)
            return JoinedLabRoom(
                roomId = json.getString("roomId"),
                name = json.getString("name"),
                inviteCode = json.getString("inviteCode"),
                blindScreening = json.optBoolean("blindScreening", true),
                memberToken = json.optString("memberToken", "")
            )
        } finally {
            conn.disconnect()
        }
    }

    fun joinRoom(
        serverBaseUrl: String = DEFAULT_SERVER,
        inviteCode: String,
        memberName: String,
        memberOrcid: String = ""
    ): JoinedLabRoom {
        val cleanCode = inviteCode.trim().uppercase()
        val cleanMember = memberName.trim()
        require(cleanCode.isNotEmpty() && cleanMember.isNotEmpty()) { "Invite code and researcher name are required." }
        val url = URL("${serverBaseUrl.trimEnd('/')}/api/rooms/join")
        val conn = (url.openConnection() as HttpURLConnection).apply {
            requestMethod = "POST"
            connectTimeout = 15_000
            readTimeout = 15_000
            doOutput = true
            setRequestProperty("Content-Type", "application/json; charset=utf-8")
        }
        try {
            val payload = JSONObject()
                .put("inviteCode", cleanCode)
                .put("memberName", cleanMember)
                .put("memberORCID", memberOrcid.trim())
                .put("role", "Co-Author")
            OutputStreamWriter(conn.outputStream, Charsets.UTF_8).use { it.write(payload.toString()) }
            val (status, body) = readResponse(conn)
            if (status !in 200..299) throw IllegalStateException("HTTP $status: ${body.ifBlank { "Server error" }}")
            val json = JSONObject(body)
            return JoinedLabRoom(
                roomId = json.getString("roomId"),
                name = json.getString("name"),
                inviteCode = json.getString("inviteCode"),
                blindScreening = json.optBoolean("blindScreening", true),
                memberToken = json.optString("memberToken", "")
            )
        } finally {
            conn.disconnect()
        }
    }

    fun fetchSnapshot(
        serverBaseUrl: String = DEFAULT_SERVER,
        room: JoinedLabRoom,
        reviewerName: String
    ): RoomSnapshotSummary {
        val encodedReviewer = URLEncoder.encode(reviewerName.trim(), "UTF-8")
        val url = URL("${serverBaseUrl.trimEnd('/')}/api/rooms/${room.roomId}/snapshot?reviewer=$encodedReviewer")
        val conn = (url.openConnection() as HttpURLConnection).apply {
            requestMethod = "GET"
            connectTimeout = 15_000
            readTimeout = 15_000
            setRequestProperty("X-Scientifica-Invite", room.inviteCode)
            if (room.memberToken.isNotBlank()) {
                setRequestProperty("X-Scientifica-Member-Token", room.memberToken)
            }
        }
        try {
            val (status, body) = readResponse(conn)
            if (status !in 200..299) throw IllegalStateException("HTTP $status: ${body.ifBlank { "Server error" }}")
            val json = JSONObject(body)
            return RoomSnapshotSummary(
                roomId = json.optString("roomId", room.roomId),
                roomName = json.optString("roomName", room.name),
                memberCount = (json.optJSONArray("members") ?: JSONArray()).length(),
                publicationCount = (json.optJSONArray("publications") ?: JSONArray()).length(),
                commentCount = (json.optJSONArray("comments") ?: JSONArray()).length(),
                prismaVoteCount = (json.optJSONArray("prismaVotes") ?: JSONArray()).length()
            )
        } finally {
            conn.disconnect()
        }
    }

    fun submitPrismaVote(
        serverBaseUrl: String = DEFAULT_SERVER,
        room: JoinedLabRoom,
        publicationKey: String,
        reviewerName: String,
        decision: String,
        rationale: String = ""
    ) {
        val url = URL("${serverBaseUrl.trimEnd('/')}/api/rooms/${room.roomId}/prisma-vote")
        val conn = (url.openConnection() as HttpURLConnection).apply {
            requestMethod = "POST"
            connectTimeout = 15_000
            readTimeout = 15_000
            doOutput = true
            setRequestProperty("Content-Type", "application/json; charset=utf-8")
            setRequestProperty("X-Scientifica-Invite", room.inviteCode)
            if (room.memberToken.isNotBlank()) {
                setRequestProperty("X-Scientifica-Member-Token", room.memberToken)
            }
        }
        try {
            val payload = JSONObject()
                .put("inviteCode", room.inviteCode)
                .put("publicationKey", publicationKey)
                .put("reviewerName", reviewerName.trim())
                .put("decision", decision)
                .put("rationale", rationale)
            OutputStreamWriter(conn.outputStream, Charsets.UTF_8).use { it.write(payload.toString()) }
            val (status, body) = readResponse(conn)
            if (status !in 200..299) throw IllegalStateException("HTTP $status: ${body.ifBlank { "Server error" }}")
        } finally {
            conn.disconnect()
        }
    }
}
