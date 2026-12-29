// Copyright (c) 2026 Aulenor LLC. All rights reserved.
package com.aulenor.scientifica

import android.os.Bundle
import androidx.activity.ComponentActivity
import androidx.activity.compose.setContent
import androidx.compose.foundation.layout.*
import androidx.compose.foundation.lazy.LazyColumn
import androidx.compose.foundation.lazy.items
import androidx.compose.material.icons.Icons
import androidx.compose.material.icons.automirrored.filled.MenuBook
import androidx.compose.material.icons.filled.*
import androidx.compose.material3.*
import androidx.compose.runtime.*
import androidx.compose.ui.Modifier
import androidx.compose.ui.graphics.Color
import androidx.compose.ui.text.font.FontFamily
import androidx.compose.ui.text.font.FontWeight
import androidx.compose.ui.text.style.TextOverflow
import androidx.compose.ui.unit.dp
import com.aulenor.scientifica.core.CollabClient
import com.aulenor.scientifica.core.LabNoteRecord
import com.aulenor.scientifica.core.ScientificaEngine
import com.aulenor.scientifica.ui.NativePdfReaderScreen
import com.aulenor.scientifica.ui.PdfReaderStateHolder
import kotlinx.coroutines.Dispatchers
import kotlinx.coroutines.launch
import kotlinx.coroutines.withContext
import java.util.UUID

private val TealPrimary = Color(0xFF0F766E)

class MainActivity : ComponentActivity() {
    override fun onCreate(savedInstanceState: Bundle?) {
        super.onCreate(savedInstanceState)
        setContent {
            MaterialTheme(
                colorScheme = lightColorScheme(
                    primary = TealPrimary,
                    surface = Color(0xFFFAF9F6),
                    background = Color(0xFFFAF9F6)
                )
            ) {
                ScientificaAndroidApp()
            }
        }
    }
}

private enum class AndroidTab(val label: String, val inBottomNav: Boolean = true) {
    PDF_READER("PDF Reader", inBottomNav = true),
    PRISMA("PRISMA", inBottomNav = true),
    NOTEBOOK("Notebook", inBottomNav = true),
    TOOLKIT("Toolkit", inBottomNav = true),
    COLLAB("Lab Rooms", inBottomNav = true),
    LIBRARY("Library", inBottomNav = false)
}

private data class SamplePaper(val key: String, val title: String, val authors: String, val year: Int, var decision: String = "Undecided")

@OptIn(ExperimentalMaterial3Api::class)
@Composable
fun ScientificaAndroidApp() {
    var selectedTab by remember { mutableStateOf(AndroidTab.PDF_READER) }
    val pdfReaderState = remember { PdfReaderStateHolder() }
    DisposableEffect(pdfReaderState) {
        onDispose { pdfReaderState.closeSession() }
    }

    val papers = remember {
        mutableStateListOf(
            SamplePaper("jumper2021", "Highly accurate protein structure prediction with AlphaFold", "Jumper et al.", 2021),
            SamplePaper("vaswani2017", "Attention Is All You Need", "Vaswani et al.", 2017),
            SamplePaper("brown2017grim", "The GRIM Test: A Simple Technique Detects Numerous Anomalies in the Reporting of Results", "Brown & Heathers", 2017)
        )
    }
    val labNotes = remember { mutableStateListOf<LabNoteRecord>() }
    var omniQuery by remember { mutableStateOf("MW C6H12O6") }
    var inviteCode by remember { mutableStateOf("") }
    var memberName by remember { mutableStateOf("Android Researcher") }
    var roomStatus by remember { mutableStateOf("Connect to any live Cloudflare Lab Room created on your Mac Brain.") }
    val scope = rememberCoroutineScope()

    Scaffold(
        topBar = {
            TopAppBar(
                title = {
                    Text(
                        text = "Scientifica · ${selectedTab.label}",
                        fontWeight = FontWeight.SemiBold,
                        maxLines = 1,
                        overflow = TextOverflow.Ellipsis
                    )
                },
                actions = {
                    if (selectedTab == AndroidTab.LIBRARY) {
                        TextButton(onClick = { selectedTab = AndroidTab.PDF_READER }) {
                            Icon(Icons.Default.PictureAsPdf, contentDescription = null, modifier = Modifier.size(18.dp))
                            Spacer(Modifier.width(4.dp))
                            Text("PDF Reader")
                        }
                    } else {
                        IconButton(onClick = { selectedTab = AndroidTab.LIBRARY }) {
                            Icon(
                                imageVector = Icons.AutoMirrored.Filled.MenuBook,
                                contentDescription = "Open Reference Library"
                            )
                        }
                    }
                }
            )
        },
        bottomBar = {
            NavigationBar {
                AndroidTab.entries.filter { it.inBottomNav }.forEach { tab ->
                    NavigationBarItem(
                        selected = selectedTab == tab,
                        onClick = { selectedTab = tab },
                        icon = {
                            Icon(
                                when (tab) {
                                    AndroidTab.PDF_READER -> Icons.Default.PictureAsPdf
                                    AndroidTab.PRISMA -> Icons.Default.Checklist
                                    AndroidTab.NOTEBOOK -> Icons.Default.Science
                                    AndroidTab.TOOLKIT -> Icons.Default.Build
                                    AndroidTab.COLLAB -> Icons.Default.Groups
                                    AndroidTab.LIBRARY -> Icons.AutoMirrored.Filled.MenuBook
                                },
                                contentDescription = tab.label
                            )
                        },
                        label = {
                            Text(
                                text = tab.label,
                                maxLines = 1,
                                overflow = TextOverflow.Ellipsis
                            )
                        }
                    )
                }
            }
        }
    ) { padding ->
        if (selectedTab == AndroidTab.PDF_READER) {
            NativePdfReaderScreen(
                state = pdfReaderState,
                manageLifecycle = false,
                modifier = Modifier.padding(padding).fillMaxSize()
            )
        } else {
            Box(modifier = Modifier.padding(padding).fillMaxSize().padding(16.dp)) {
                when (selectedTab) {
                    AndroidTab.PDF_READER -> Unit
                    AndroidTab.LIBRARY -> {
                        LazyColumn(verticalArrangement = Arrangement.spacedBy(10.dp)) {
                            items(papers) { p ->
                                OutlinedCard(modifier = Modifier.fillMaxWidth()) {
                                    Column(modifier = Modifier.padding(14.dp)) {
                                        Text(p.title, fontWeight = FontWeight.SemiBold)
                                        Spacer(Modifier.height(4.dp))
                                        Text("${p.authors} (${p.year}) · \\cite{${p.key}}", style = MaterialTheme.typography.bodySmall)
                                    }
                                }
                            }
                        }
                    }
                    AndroidTab.PRISMA -> {
                        LazyColumn(verticalArrangement = Arrangement.spacedBy(10.dp)) {
                            items(papers.indices.toList()) { idx ->
                                val p = papers[idx]
                                OutlinedCard(modifier = Modifier.fillMaxWidth()) {
                                    Column(modifier = Modifier.padding(14.dp)) {
                                        Text(p.title, fontWeight = FontWeight.SemiBold)
                                        Text("Decision: ${p.decision}", style = MaterialTheme.typography.labelMedium, color = TealPrimary)
                                        Spacer(Modifier.height(8.dp))
                                        Row(horizontalArrangement = Arrangement.spacedBy(8.dp)) {
                                            FilledTonalButton(onClick = { papers[idx] = p.copy(decision = "Include") }) { Text("Include") }
                                            OutlinedButton(onClick = { papers[idx] = p.copy(decision = "Exclude") }) { Text("Exclude") }
                                        }
                                    }
                                }
                            }
                        }
                    }
                    AndroidTab.NOTEBOOK -> {
                        var noteTitle by remember { mutableStateOf("") }
                        var noteObs by remember { mutableStateOf("") }
                        Column(verticalArrangement = Arrangement.spacedBy(10.dp)) {
                            OutlinedTextField(value = noteTitle, onValueChange = { noteTitle = it }, label = { Text("Experiment Title") }, modifier = Modifier.fillMaxWidth())
                            OutlinedTextField(value = noteObs, onValueChange = { noteObs = it }, label = { Text("Bench Observations") }, modifier = Modifier.fillMaxWidth())
                            Button(onClick = {
                                if (noteTitle.isNotBlank()) {
                                    val rec = LabNoteRecord(
                                        id = UUID.randomUUID().toString(),
                                        code = "AND-%03d".format(labNotes.size + 1),
                                        title = noteTitle.trim(),
                                        hypothesis = "",
                                        observations = noteObs.trim()
                                    ).sealed()
                                    labNotes.add(0, rec)
                                    noteTitle = ""
                                    noteObs = ""
                                }
                            }) { Text("Save & Seal SHA-256 Witness") }
                            LazyColumn(verticalArrangement = Arrangement.spacedBy(8.dp)) {
                                items(labNotes) { entry ->
                                    OutlinedCard(modifier = Modifier.fillMaxWidth()) {
                                        Column(modifier = Modifier.padding(12.dp)) {
                                            Text("${entry.code}: ${entry.title}", fontWeight = FontWeight.SemiBold)
                                            Text("SHA-256: ${entry.witnessSha256?.take(20)}… (${if (entry.verifySeal()) "Verified" else "Modified"})", fontFamily = FontFamily.Monospace, style = MaterialTheme.typography.bodySmall)
                                        }
                                    }
                                }
                            }
                        }
                    }
                    AndroidTab.TOOLKIT -> {
                        Column(verticalArrangement = Arrangement.spacedBy(12.dp)) {
                            OutlinedTextField(
                                value = omniQuery,
                                onValueChange = { omniQuery = it },
                                label = { Text("Scientific Omni-Search (100% Offline)") },
                                modifier = Modifier.fillMaxWidth()
                            )
                            OutlinedCard(modifier = Modifier.fillMaxWidth()) {
                                Column(modifier = Modifier.padding(14.dp)) {
                                    Text("Instant Result", style = MaterialTheme.typography.labelSmall, color = TealPrimary)
                                    Spacer(Modifier.height(4.dp))
                                    Text(ScientificaEngine.evaluateOmni(omniQuery), fontFamily = FontFamily.Monospace)
                                }
                            }
                            Text("CODATA 2022 Quick Reference", style = MaterialTheme.typography.titleSmall)
                            LazyColumn(verticalArrangement = Arrangement.spacedBy(6.dp)) {
                                items(ScientificaEngine.codataConstants) { (sym, name, value) ->
                                    Text("$sym — $name: $value", style = MaterialTheme.typography.bodySmall, fontFamily = FontFamily.Monospace)
                                }
                            }
                        }
                    }
                    AndroidTab.COLLAB -> {
                        Column(verticalArrangement = Arrangement.spacedBy(10.dp)) {
                            OutlinedTextField(value = memberName, onValueChange = { memberName = it }, label = { Text("Researcher Name") }, modifier = Modifier.fillMaxWidth())
                            OutlinedTextField(value = inviteCode, onValueChange = { inviteCode = it }, label = { Text("Lab Room Invite Code (SCI-XXXX-XXXX)") }, modifier = Modifier.fillMaxWidth())
                            Button(onClick = {
                                scope.launch {
                                    roomStatus = "Connecting to collab.scientifica.aulenor.com…"
                                    roomStatus = try {
                                        val joined = withContext(Dispatchers.IO) {
                                            CollabClient.joinRoom(inviteCode = inviteCode, memberName = memberName)
                                        }
                                        "Joined '${joined.name}' (${joined.inviteCode}) · Blind PRISMA: ${joined.blindScreening}"
                                    } catch (e: Exception) {
                                        "Sync error: ${e.message}"
                                    }
                                }
                            }) { Text("Join Live Lab Room") }
                            Text(roomStatus, style = MaterialTheme.typography.bodySmall)
                        }
                    }
                }
            }
        }
    }
}
