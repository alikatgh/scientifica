// Copyright (c) 2026 Aulenor LLC. All rights reserved.
package com.aulenor.scientifica

import android.os.Bundle
import androidx.activity.ComponentActivity
import androidx.activity.compose.BackHandler
import androidx.activity.compose.setContent
import androidx.activity.enableEdgeToEdge
import androidx.compose.foundation.isSystemInDarkTheme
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
import androidx.compose.ui.platform.LocalContext
import androidx.compose.ui.text.font.FontFamily
import androidx.compose.ui.text.font.FontWeight
import androidx.compose.ui.text.style.TextOverflow
import androidx.compose.ui.unit.dp
import com.aulenor.scientifica.core.CollabClient
import com.aulenor.scientifica.core.JoinedLabRoom
import com.aulenor.scientifica.core.LabNoteRecord
import com.aulenor.scientifica.core.PersistedAndroidState
import com.aulenor.scientifica.core.ScientificaEngine
import com.aulenor.scientifica.core.ScientificaVault
import com.aulenor.scientifica.ui.NativePdfReaderScreen
import com.aulenor.scientifica.ui.PdfReaderStateHolder
import kotlinx.coroutines.Dispatchers
import kotlinx.coroutines.launch
import kotlinx.coroutines.withContext
import java.util.Locale
import java.util.UUID

// Canonical Aulenor Archival Reading Room Palette (Light & Dark)
private val ArchivalLightColors = lightColorScheme(
    primary = Color(0xFF284B7A),
    onPrimary = Color(0xFFF6F5F0),
    secondary = Color(0xFF44594D),
    background = Color(0xFFF6F5F0),
    surface = Color(0xFFFFFFFF),
    surfaceVariant = Color(0xFFEEECE5),
    onBackground = Color(0xFF12161D),
    onSurface = Color(0xFF12161D),
    outline = Color(0xFFD4D0C5)
)

private val ArchivalDarkColors = darkColorScheme(
    primary = Color(0xFF7EA8E0),
    onPrimary = Color(0xFF12151B),
    secondary = Color(0xFF78A68E),
    background = Color(0xFF12151B),
    surface = Color(0xFF181C24),
    surfaceVariant = Color(0xFF1D222B),
    onBackground = Color(0xFFF2F5F8),
    onSurface = Color(0xFFF2F5F8),
    outline = Color(0xFF333B49)
)

class MainActivity : ComponentActivity() {
    override fun onCreate(savedInstanceState: Bundle?) {
        super.onCreate(savedInstanceState)
        enableEdgeToEdge()
        setContent {
            val systemDark = isSystemInDarkTheme()
            var darkTheme by remember { mutableStateOf(systemDark) }
            MaterialTheme(colorScheme = if (darkTheme) ArchivalDarkColors else ArchivalLightColors) {
                ScientificaAndroidApp(
                    darkTheme = darkTheme,
                    onToggleTheme = { darkTheme = !darkTheme }
                )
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

private data class LibraryPaper(
    val key: String,
    val title: String,
    val authors: String,
    val year: Int,
    val decision: String = "Pending"
)

@OptIn(ExperimentalMaterial3Api::class)
@Composable
fun ScientificaAndroidApp(
    darkTheme: Boolean,
    onToggleTheme: () -> Unit
) {
    val context = LocalContext.current
    val initialVault = remember(context) { ScientificaVault.load(context) }

    var selectedTab by remember { mutableStateOf(AndroidTab.PDF_READER) }
    val pdfReaderState = remember { PdfReaderStateHolder() }
    DisposableEffect(pdfReaderState) {
        onDispose { pdfReaderState.closeSession() }
    }

    val papers = remember {
        mutableStateListOf(
            LibraryPaper(
                "jumper2021",
                "Highly accurate protein structure prediction with AlphaFold",
                "Jumper et al.",
                2021,
                initialVault.prismaDecisions["jumper2021"] ?: "Include"
            ),
            LibraryPaper(
                "vaswani2017",
                "Attention Is All You Need",
                "Vaswani et al.",
                2017,
                initialVault.prismaDecisions["vaswani2017"] ?: "Exclude"
            ),
            LibraryPaper(
                "brown2017grim",
                "The GRIM Test: A Simple Technique Detects Numerous Anomalies in the Reporting of Results",
                "Brown & Heathers",
                2017,
                initialVault.prismaDecisions["brown2017grim"] ?: "Pending"
            )
        )
    }
    val labNotes = remember { mutableStateListOf<LabNoteRecord>().apply { addAll(initialVault.labNotes) } }
    var noteTitle by remember { mutableStateOf("") }
    var noteHypothesis by remember { mutableStateOf("") }
    var noteObs by remember { mutableStateOf("") }

    var omniQuery by remember { mutableStateOf("MW CuSO4·5H2O") }
    var inviteCode by remember { mutableStateOf("") }
    var newRoomName by remember { mutableStateOf("") }
    var memberName by remember { mutableStateOf(initialVault.researcherName) }
    var activeRoom by remember { mutableStateOf<JoinedLabRoom?>(null) }
    var roomBusy by remember { mutableStateOf(false) }
    var roomStatus by remember { mutableStateOf("Create or join a live Cloudflare Lab Room (blind PRISMA supported).") }
    val scope = rememberCoroutineScope()

    fun persistVault() {
        val state = PersistedAndroidState(
            labNotes = labNotes.toList(),
            prismaDecisions = papers.associate { it.key to it.decision },
            researcherName = memberName,
            lastPdfUri = pdfReaderState.activeUri?.toString()
        )
        scope.launch(Dispatchers.IO) {
            ScientificaVault.save(context, state)
        }
    }

    BackHandler(enabled = selectedTab == AndroidTab.LIBRARY) {
        selectedTab = AndroidTab.PDF_READER
    }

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
                    IconButton(onClick = onToggleTheme) {
                        Icon(
                            imageVector = if (darkTheme) Icons.Default.LightMode else Icons.Default.DarkMode,
                            contentDescription = if (darkTheme) "Switch to Light Archival Theme" else "Switch to Dark Archival Theme"
                        )
                    }
                    if (selectedTab == AndroidTab.LIBRARY) {
                        TextButton(onClick = { selectedTab = AndroidTab.PDF_READER }) {
                            Icon(Icons.Default.PictureAsPdf, contentDescription = null, modifier = Modifier.size(18.dp))
                            Spacer(Modifier.width(4.dp))
                            Text("PDF")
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
            Box(
                modifier = Modifier
                    .padding(padding)
                    .imePadding()
                    .fillMaxSize()
                    .padding(16.dp)
            ) {
                when (selectedTab) {
                    AndroidTab.PDF_READER -> Unit
                    AndroidTab.LIBRARY -> {
                        LazyColumn(verticalArrangement = Arrangement.spacedBy(10.dp)) {
                            items(papers, key = { it.key }) { p ->
                                OutlinedCard(modifier = Modifier.fillMaxWidth()) {
                                    Column(modifier = Modifier.padding(14.dp)) {
                                        Text(p.title, fontWeight = FontWeight.SemiBold)
                                        Spacer(Modifier.height(4.dp))
                                        Text(
                                            "${p.authors} (${p.year}) · \\cite{${p.key}} · PRISMA: ${p.decision}",
                                            style = MaterialTheme.typography.bodySmall
                                        )
                                    }
                                }
                            }
                        }
                    }
                    AndroidTab.PRISMA -> {
                        val incCount = papers.count { it.decision == "Include" }
                        val excCount = papers.count { it.decision == "Exclude" }
                        val kappa = ScientificaEngine.cohensKappa(incCount, 0, 0, excCount)
                        LazyColumn(verticalArrangement = Arrangement.spacedBy(10.dp)) {
                            item(key = "prisma-summary") {
                                OutlinedCard(modifier = Modifier.fillMaxWidth()) {
                                    Column(modifier = Modifier.padding(14.dp)) {
                                        Text(
                                            "PRISMA 2020 Queue · Included: $incCount · Excluded: $excCount",
                                            fontWeight = FontWeight.SemiBold,
                                            color = MaterialTheme.colorScheme.primary
                                        )
                                        Text(
                                            kappa?.let { String.format(Locale.US, "Paired Cohen's κ = %.2f (saved locally)", it) }
                                                ?: "Cast Include/Exclude/Maybe votes to compute agreement.",
                                            style = MaterialTheme.typography.bodySmall
                                        )
                                    }
                                }
                            }
                            items(papers, key = { it.key }) { p ->
                                OutlinedCard(modifier = Modifier.fillMaxWidth()) {
                                    Column(modifier = Modifier.padding(14.dp)) {
                                        Text(p.title, fontWeight = FontWeight.SemiBold)
                                        Text(
                                            "Decision: ${p.decision}",
                                            style = MaterialTheme.typography.labelMedium,
                                            color = MaterialTheme.colorScheme.primary
                                        )
                                        Spacer(Modifier.height(8.dp))
                                        Row(horizontalArrangement = Arrangement.spacedBy(8.dp)) {
                                            val setDecision: (String) -> Unit = { dec ->
                                                val idx = papers.indexOfFirst { it.key == p.key }
                                                if (idx >= 0) {
                                                    papers[idx] = p.copy(decision = dec)
                                                    persistVault()
                                                    activeRoom?.let { room ->
                                                        scope.launch(Dispatchers.IO) {
                                                            runCatching {
                                                                CollabClient.submitPrismaVote(
                                                                    room = room,
                                                                    publicationKey = p.key,
                                                                    reviewerName = memberName,
                                                                    decision = dec
                                                                )
                                                            }
                                                        }
                                                    }
                                                }
                                            }
                                            if (p.decision == "Include") {
                                                Button(onClick = { setDecision("Include") }) { Text("Include") }
                                            } else {
                                                FilledTonalButton(onClick = { setDecision("Include") }) { Text("Include") }
                                            }
                                            if (p.decision == "Maybe") {
                                                Button(onClick = { setDecision("Maybe") }) { Text("Maybe") }
                                            } else {
                                                OutlinedButton(onClick = { setDecision("Maybe") }) { Text("Maybe") }
                                            }
                                            if (p.decision == "Exclude") {
                                                Button(onClick = { setDecision("Exclude") }) { Text("Exclude") }
                                            } else {
                                                OutlinedButton(onClick = { setDecision("Exclude") }) { Text("Exclude") }
                                            }
                                        }
                                    }
                                }
                            }
                        }
                    }
                    AndroidTab.NOTEBOOK -> {
                        LazyColumn(verticalArrangement = Arrangement.spacedBy(10.dp)) {
                            item(key = "eln-composer") {
                                Column(verticalArrangement = Arrangement.spacedBy(8.dp)) {
                                    OutlinedTextField(
                                        value = noteTitle,
                                        onValueChange = { noteTitle = it },
                                        label = { Text("Experiment Title") },
                                        modifier = Modifier.fillMaxWidth()
                                    )
                                    OutlinedTextField(
                                        value = noteHypothesis,
                                        onValueChange = { noteHypothesis = it },
                                        label = { Text("Hypothesis") },
                                        modifier = Modifier.fillMaxWidth()
                                    )
                                    OutlinedTextField(
                                        value = noteObs,
                                        onValueChange = { noteObs = it },
                                        label = { Text("Bench Observations") },
                                        modifier = Modifier.fillMaxWidth()
                                    )
                                    Button(onClick = {
                                        if (noteTitle.isNotBlank()) {
                                            val rec = LabNoteRecord(
                                                id = UUID.randomUUID().toString(),
                                                code = String.format(Locale.US, "AND-%03d", labNotes.size + 1),
                                                title = noteTitle.trim(),
                                                hypothesis = noteHypothesis.trim(),
                                                observations = noteObs.trim()
                                            ).sealed()
                                            labNotes.add(0, rec)
                                            noteTitle = ""
                                            noteHypothesis = ""
                                            noteObs = ""
                                            persistVault()
                                        }
                                    }) { Text("Save & Seal SHA-256 Witness") }
                                }
                            }
                            items(labNotes, key = { it.id }) { entry ->
                                OutlinedCard(modifier = Modifier.fillMaxWidth()) {
                                    Column(modifier = Modifier.padding(12.dp), verticalArrangement = Arrangement.spacedBy(4.dp)) {
                                        Row(modifier = Modifier.fillMaxWidth(), horizontalArrangement = Arrangement.SpaceBetween) {
                                            Text("${entry.code}: ${entry.title}", fontWeight = FontWeight.SemiBold, modifier = Modifier.weight(1f))
                                            IconButton(onClick = {
                                                labNotes.removeAll { it.id == entry.id }
                                                persistVault()
                                            }) {
                                                Icon(Icons.Default.Delete, contentDescription = "Delete lab note")
                                            }
                                        }
                                        if (entry.hypothesis.isNotBlank()) {
                                            Text("Hypothesis: ${entry.hypothesis}", style = MaterialTheme.typography.bodySmall)
                                        }
                                        if (entry.observations.isNotBlank()) {
                                            Text("Observations: ${entry.observations}", style = MaterialTheme.typography.bodySmall)
                                        }
                                        Text(
                                            "SHA-256: ${entry.witnessSha256?.take(24)}… (${if (entry.verifySeal()) "Seal Intact" else "Tampered"})",
                                            fontFamily = FontFamily.Monospace,
                                            style = MaterialTheme.typography.bodySmall,
                                            color = MaterialTheme.colorScheme.secondary
                                        )
                                    }
                                }
                            }
                        }
                    }
                    AndroidTab.TOOLKIT -> {
                        val welchDemo = remember {
                            ScientificaEngine.welchTTest(listOf(12.4, 13.1, 12.8, 14.0), listOf(9.8, 10.4, 10.1, 10.5))
                        }
                        LazyColumn(verticalArrangement = Arrangement.spacedBy(12.dp)) {
                            item(key = "tk-query") {
                                OutlinedTextField(
                                    value = omniQuery,
                                    onValueChange = { omniQuery = it },
                                    label = { Text("Scientific Omni-Search (118 Elements · Offline)") },
                                    modifier = Modifier.fillMaxWidth()
                                )
                            }
                            item(key = "tk-answer") {
                                OutlinedCard(modifier = Modifier.fillMaxWidth()) {
                                    Column(modifier = Modifier.padding(14.dp)) {
                                        Text("Instant Result", style = MaterialTheme.typography.labelSmall, color = MaterialTheme.colorScheme.primary)
                                        Spacer(Modifier.height(4.dp))
                                        Text(ScientificaEngine.evaluateOmni(omniQuery), fontFamily = FontFamily.Monospace)
                                    }
                                }
                            }
                            if (welchDemo != null) {
                                item(key = "tk-welch") {
                                    OutlinedCard(modifier = Modifier.fillMaxWidth()) {
                                        Column(modifier = Modifier.padding(14.dp)) {
                                            Text("Welch's t-Test Benchmark", style = MaterialTheme.typography.labelSmall, color = MaterialTheme.colorScheme.primary)
                                            Text(
                                                String.format(Locale.US, "t = %.3f (df = %.2f) · Cohen's d = %.2f", welchDemo.tStat, welchDemo.df, welchDemo.cohensD),
                                                fontFamily = FontFamily.Monospace,
                                                style = MaterialTheme.typography.bodySmall
                                            )
                                        }
                                    }
                                }
                            }
                            item(key = "tk-codata-hdr") {
                                Text("CODATA 2022 Quick Reference", style = MaterialTheme.typography.titleSmall)
                            }
                            items(ScientificaEngine.codataConstants, key = { it.first }) { (sym, name, value) ->
                                Text("$sym — $name: $value", style = MaterialTheme.typography.bodySmall, fontFamily = FontFamily.Monospace)
                            }
                        }
                    }
                    AndroidTab.COLLAB -> {
                        LazyColumn(verticalArrangement = Arrangement.spacedBy(10.dp)) {
                            item(key = "collab-form") {
                                Column(verticalArrangement = Arrangement.spacedBy(10.dp)) {
                                    OutlinedTextField(
                                        value = memberName,
                                        onValueChange = {
                                            memberName = it
                                            persistVault()
                                        },
                                        label = { Text("Researcher Name") },
                                        modifier = Modifier.fillMaxWidth()
                                    )
                                    OutlinedTextField(
                                        value = inviteCode,
                                        onValueChange = { inviteCode = it },
                                        label = { Text("Join Invite Code (SCI-XXXX-XXXX)") },
                                        modifier = Modifier.fillMaxWidth()
                                    )
                                    Row(horizontalArrangement = Arrangement.spacedBy(8.dp)) {
                                        Button(
                                            enabled = !roomBusy && inviteCode.isNotBlank() && memberName.isNotBlank(),
                                            onClick = {
                                                scope.launch {
                                                    roomBusy = true
                                                    roomStatus = "Joining live room…"
                                                    roomStatus = try {
                                                        val joined = withContext(Dispatchers.IO) {
                                                            CollabClient.joinRoom(inviteCode = inviteCode, memberName = memberName)
                                                        }
                                                        activeRoom = joined
                                                        val snap = withContext(Dispatchers.IO) {
                                                            CollabClient.fetchSnapshot(room = joined, reviewerName = memberName)
                                                        }
                                                        "Connected to '${snap.roomName}' (${joined.inviteCode}) · ${snap.memberCount} members · ${snap.publicationCount} papers · ${snap.prismaVoteCount} blind PRISMA votes"
                                                    } catch (e: Exception) {
                                                        "Sync error: ${e.message}"
                                                    } finally {
                                                        roomBusy = false
                                                    }
                                                }
                                            }
                                        ) { Text("Join Room") }

                                        OutlinedButton(
                                            enabled = !roomBusy && activeRoom != null,
                                            onClick = {
                                                val room = activeRoom ?: return@OutlinedButton
                                                scope.launch {
                                                    roomBusy = true
                                                    roomStatus = try {
                                                        val snap = withContext(Dispatchers.IO) {
                                                            CollabClient.fetchSnapshot(room = room, reviewerName = memberName)
                                                        }
                                                        "Refreshed '${snap.roomName}' · ${snap.memberCount} members · ${snap.publicationCount} papers · ${snap.commentCount} comments · ${snap.prismaVoteCount} PRISMA votes"
                                                    } catch (e: Exception) {
                                                        "Refresh error: ${e.message}"
                                                    } finally {
                                                        roomBusy = false
                                                    }
                                                }
                                            }
                                        ) { Text("Refresh") }
                                    }

                                    HorizontalDivider()

                                    OutlinedTextField(
                                        value = newRoomName,
                                        onValueChange = { newRoomName = it },
                                        label = { Text("Or Create New Lab Room Name") },
                                        modifier = Modifier.fillMaxWidth()
                                    )
                                    FilledTonalButton(
                                        enabled = !roomBusy && newRoomName.isNotBlank() && memberName.isNotBlank(),
                                        onClick = {
                                            scope.launch {
                                                roomBusy = true
                                                roomStatus = "Creating live room…"
                                                roomStatus = try {
                                                    val created = withContext(Dispatchers.IO) {
                                                        CollabClient.createRoom(name = newRoomName, memberName = memberName)
                                                    }
                                                    activeRoom = created
                                                    inviteCode = created.inviteCode
                                                    newRoomName = ""
                                                    "Created '${created.name}' · Share Invite Code: ${created.inviteCode} (Blind PRISMA enabled)"
                                                } catch (e: Exception) {
                                                    "Create error: ${e.message}"
                                                } finally {
                                                    roomBusy = false
                                                }
                                            }
                                        }
                                    ) { Text("Create Live Lab Room") }

                                    Text(roomStatus, style = MaterialTheme.typography.bodySmall)
                                }
                            }
                        }
                    }
                }
            }
        }
    }
}
