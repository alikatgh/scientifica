// Copyright (c) 2026 Aulenor LLC. All rights reserved.
package com.aulenor.scientifica.core

import org.json.JSONObject
import java.io.BufferedReader
import java.io.InputStreamReader
import java.io.OutputStreamWriter
import java.net.HttpURLConnection
import java.net.URL

data class JoinedLabRoom(val roomId: String, val name: String, val inviteCode: String, val blindScreening: Boolean)

/**
 * Lightweight zero-dependency HTTPS client connecting Scientifica Android directly to
 * live Cloudflare Lab Rooms (`https://collab.scientifica.aulenor.com` or self-hosted Worker).
 */
object CollabClient {
    const val DEFAULT_SERVER = "https://collab.scientifica.aulenor.com"

    fun joinRoom(serverBaseUrl: String = DEFAULT_SERVER, inviteCode: String, memberName: String): JoinedLabRoom {
        val url = URL("${serverBaseUrl.trimEnd('/')}/api/rooms/join")
        val conn = (url.openConnection() as HttpURLConnection).apply {
            requestMethod = "POST"
            connectTimeout = 15_000
            readTimeout = 15_000
            doOutput = true
            setRequestProperty("Content-Type", "application/json")
        }
        val payload = JSONObject()
            .put("inviteCode", inviteCode.trim().uppercase())
            .put("memberName", memberName.trim())
            .put("role", "Co-Author")
        OutputStreamWriter(conn.outputStream, Charsets.UTF_8).use { it.write(payload.toString()) }
        val status = conn.responseCode
        val stream = if (status in 200..299) conn.inputStream else conn.errorStream
        val body = BufferedReader(InputStreamReader(stream)).use { it.readText() }
        if (status !in 200..299) throw IllegalStateException("HTTP $status: $body")
        val json = JSONObject(body)
        return JoinedLabRoom(
            roomId = json.getString("roomId"),
            name = json.getString("name"),
            inviteCode = json.getString("inviteCode"),
            blindScreening = json.optBoolean("blindScreening", true)
        )
    }
}
