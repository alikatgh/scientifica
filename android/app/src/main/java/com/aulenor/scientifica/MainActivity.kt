// Copyright (c) 2026 Aulenor LLC. All rights reserved.
package com.aulenor.scientifica

import android.content.ClipData
import android.content.ClipboardManager
import android.content.Context
import android.content.Intent
import android.net.Uri
import android.os.Build
import android.os.Bundle
import android.provider.OpenableColumns
import androidx.activity.ComponentActivity
import androidx.activity.compose.BackHandler
import androidx.activity.compose.rememberLauncherForActivityResult
import androidx.activity.compose.setContent
import androidx.activity.enableEdgeToEdge
import androidx.activity.result.contract.ActivityResultContracts
import androidx.compose.foundation.Canvas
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
import androidx.compose.ui.geometry.Offset
import androidx.compose.ui.graphics.Color
import androidx.compose.ui.graphics.Path
import androidx.compose.ui.graphics.drawscope.Stroke
import androidx.compose.ui.hapticfeedback.HapticFeedbackType
import androidx.compose.ui.platform.LocalConfiguration
import androidx.compose.ui.platform.LocalContext
import androidx.compose.ui.platform.LocalHapticFeedback
import androidx.compose.ui.text.font.FontFamily
import androidx.compose.ui.text.font.FontWeight
import androidx.compose.ui.text.style.TextOverflow
import androidx.compose.ui.unit.dp
import com.aulenor.scientifica.core.CollabClient
import com.aulenor.scientifica.core.JoinedLabRoom
import com.aulenor.scientifica.core.LabNoteRecord
import com.aulenor.scientifica.core.LegacyParityEngine
import com.aulenor.scientifica.core.PdfBinaryProEngine
import com.aulenor.scientifica.core.PersistedAndroidState
import com.aulenor.scientifica.core.ScientificaEngine
import com.aulenor.scientifica.core.ScientificaVault
import com.aulenor.scientifica.core.ScientificFileInspector
import com.aulenor.scientifica.core.ScientificFileKind
import com.aulenor.scientifica.core.ScientificFileReport
import com.aulenor.scientifica.core.SyncVaultConfig
import com.aulenor.scientifica.core.SyncedPaperItem
import com.aulenor.scientifica.core.WorkspaceSyncClient
import com.aulenor.scientifica.ui.NativePdfReaderScreen
import com.aulenor.scientifica.ui.PdfReaderStateHolder
import kotlinx.coroutines.Dispatchers
import kotlinx.coroutines.launch
import kotlinx.coroutines.withContext
import java.util.Locale
import java.util.UUID

// Canonical Adobe Spectrum 2 + Acrobat Pro Color System (Light & Dark)
private val ArchivalLightColors = lightColorScheme(
    primary = Color(0xFF0265DC),
    onPrimary = Color(0xFFFFFFFF),
    primaryContainer = Color(0xFFE5F0FE),
    onPrimaryContainer = Color(0xFF003B82),
    secondary = Color(0xFFEB1000),
    onSecondary = Color(0xFFFFFFFF),
    tertiary = Color(0xFF007A4D),
    onTertiary = Color(0xFFFFFFFF),
    background = Color(0xFFF8F8F8),
    surface = Color(0xFFFFFFFF),
    surfaceVariant = Color(0xFFF3F3F3),
    onBackground = Color(0xFF222222),
    onSurface = Color(0xFF222222),
    onSurfaceVariant = Color(0xFF6E6E6E),
    outline = Color(0xFFD5D5D5),
    error = Color(0xFFD7373F),
    onError = Color(0xFFFFFFFF)
)

private val ArchivalDarkColors = darkColorScheme(
    primary = Color(0xFF4B9CF5),
    onPrimary = Color(0xFF111111),
    primaryContainer = Color(0xFF1473E6),
    onPrimaryContainer = Color(0xFFFFFFFF),
    secondary = Color(0xFFFF4B42),
    onSecondary = Color(0xFF111111),
    tertiary = Color(0xFF33AB84),
    onTertiary = Color(0xFF111111),
    background = Color(0xFF1B1B1B),
    surface = Color(0xFF222222),
    surfaceVariant = Color(0xFF2C2C2C),
    onBackground = Color(0xFFEFEFEF),
    onSurface = Color(0xFFEFEFEF),
    onSurfaceVariant = Color(0xFF999999),
    outline = Color(0xFF3E3E3E),
    error = Color(0xFFF76D74),
    onError = Color(0xFF111111)
)

class MainActivity : ComponentActivity() {
    private val incomingIntentUri = mutableStateOf<Uri?>(null)
    private val incomingProcessText = mutableStateOf<String?>(null)
    private val incomingSharedText = mutableStateOf<String?>(null)

    private fun handleIntentExtras(intent: Intent?) {
        if (intent == null) return
        when (intent.action) {
            Intent.ACTION_VIEW -> {
                intent.data?.let { incomingIntentUri.value = it }
            }
            Intent.ACTION_PROCESS_TEXT -> {
                val selected = intent.getCharSequenceExtra(Intent.EXTRA_PROCESS_TEXT)?.toString()?.trim()
                if (!selected.isNullOrEmpty()) {
                    incomingProcessText.value = selected
                }
            }
            Intent.ACTION_SEND -> {
                val streamUri = if (Build.VERSION.SDK_INT >= Build.VERSION_CODES.TIRAMISU) {
                    intent.getParcelableExtra(Intent.EXTRA_STREAM, Uri::class.java)
                } else {
                    @Suppress("DEPRECATION")
                    intent.getParcelableExtra(Intent.EXTRA_STREAM)
                }
                if (streamUri != null) {
                    incomingIntentUri.value = streamUri
                } else {
                    val shared = intent.getStringExtra(Intent.EXTRA_TEXT)?.trim()
                    if (!shared.isNullOrEmpty()) {
                        incomingSharedText.value = shared
                    }
                }
            }
        }
    }

    override fun onCreate(savedInstanceState: Bundle?) {
        super.onCreate(savedInstanceState)
        if (savedInstanceState == null) {
            handleIntentExtras(intent)
        }
        enableEdgeToEdge()
        setContent {
            val systemDark = isSystemInDarkTheme()
            var darkTheme by remember { mutableStateOf(systemDark) }
            var dynamicColor by remember { mutableStateOf(false) }
            val ctx = LocalContext.current
            val colorScheme = when {
                dynamicColor && Build.VERSION.SDK_INT >= Build.VERSION_CODES.S -> {
                    if (darkTheme) dynamicDarkColorScheme(ctx) else dynamicLightColorScheme(ctx)
                }
                darkTheme -> ArchivalDarkColors
                else -> ArchivalLightColors
            }
            MaterialTheme(colorScheme = colorScheme) {
                ScientificaAndroidApp(
                    darkTheme = darkTheme,
                    onToggleTheme = { darkTheme = !darkTheme },
                    dynamicColor = dynamicColor,
                    onToggleDynamicColor = { dynamicColor = !dynamicColor },
                    incomingUri = incomingIntentUri.value,
                    onConsumeIncomingUri = { incomingIntentUri.value = null },
                    incomingProcessText = incomingProcessText.value,
                    onConsumeProcessText = { incomingProcessText.value = null },
                    incomingSharedText = incomingSharedText.value,
                    onConsumeSharedText = { incomingSharedText.value = null }
                )
            }
        }
    }

    override fun onNewIntent(intent: Intent) {
        super.onNewIntent(intent)
        setIntent(intent)
        handleIntentExtras(intent)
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
    onToggleTheme: () -> Unit,
    dynamicColor: Boolean = false,
    onToggleDynamicColor: () -> Unit = {},
    incomingUri: Uri? = null,
    onConsumeIncomingUri: () -> Unit = {},
    incomingProcessText: String? = null,
    onConsumeProcessText: () -> Unit = {},
    incomingSharedText: String? = null,
    onConsumeSharedText: () -> Unit = {}
) {
    val context = LocalContext.current
    val haptic = LocalHapticFeedback.current
    val isExpandedWidth = LocalConfiguration.current.screenWidthDp >= 600
    val initialVault = remember(context) { ScientificaVault.load(context) }

    var selectedTab by remember { mutableStateOf(AndroidTab.PDF_READER) }
    val pdfReaderState = remember { PdfReaderStateHolder() }
    var inspectedSciReport by remember { mutableStateOf<ScientificFileReport?>(null) }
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
    var syncConfig by remember(context) { mutableStateOf(WorkspaceSyncClient.loadConfig(context)) }
    var syncVaultName by remember { mutableStateOf("Personal Research Vault") }
    var syncPairingInput by remember { mutableStateOf("") }
    var syncBusy by remember { mutableStateOf(false) }
    var syncStatus by remember {
        mutableStateOf(
            syncConfig?.let { "Connected to '${it.vaultName}' · rev ${it.lastRevision} (${maxOf(1, it.devices.size)} devices)" }
                ?: "Sync your library, PRISMA votes & ELN across Android, macOS, iOS, Windows, Linux & Web."
        )
    }
    var pendingElnPdfBytes by remember { mutableStateOf<ByteArray?>(null) }
    var elnExportNotice by remember { mutableStateOf<String?>(null) }
    val scope = rememberCoroutineScope()

    // Restore last opened PDF URI when launching cold without an incoming file intent
    LaunchedEffect(Unit) {
        if (incomingUri == null && !pdfReaderState.hasOpenDocument) {
            initialVault.lastPdfUri?.takeIf { it.isNotBlank() }?.let { raw ->
                runCatching { Uri.parse(raw) }.getOrNull()?.let { savedUri ->
                    pdfReaderState.openDocument(context, savedUri, scope)
                }
            }
        }
    }

    // Persist lastPdfUri whenever activeUri updates
    LaunchedEffect(pdfReaderState.activeUri) {
        if (pdfReaderState.activeUri != null) {
            val snapshot = PersistedAndroidState(
                labNotes = labNotes.toList(),
                prismaDecisions = papers.associate { it.key to it.decision },
                researcherName = memberName,
                lastPdfUri = pdfReaderState.activeUri?.toString()
            )
            withContext(Dispatchers.IO) {
                ScientificaVault.save(context, snapshot)
            }
        }
    }

    // Handle Android system text-selection toolbar (ACTION_PROCESS_TEXT): evaluate formula/unit/stats immediately
    LaunchedEffect(incomingProcessText) {
        val text = incomingProcessText ?: return@LaunchedEffect
        onConsumeProcessText()
        omniQuery = text
        selectedTab = AndroidTab.TOOLKIT
        haptic.performHapticFeedback(HapticFeedbackType.TextHandleMove)
    }

    // Handle Android Share Sheet text/plain URLs/DOIs (ACTION_SEND EXTRA_TEXT)
    LaunchedEffect(incomingSharedText) {
        val shared = incomingSharedText ?: return@LaunchedEffect
        onConsumeSharedText()
        val key = "clip-${UUID.randomUUID().toString().take(8)}"
        val firstLine = shared.lineSequence().firstOrNull { it.isNotBlank() }?.trim()?.take(120) ?: "Shared Reference"
        papers.add(
            0,
            LibraryPaper(
                key = key,
                title = firstLine,
                authors = "Shared via Android",
                year = 2027,
                decision = "Pending"
            )
        )
        selectedTab = AndroidTab.LIBRARY
        haptic.performHapticFeedback(HapticFeedbackType.LongPress)
    }

    // Native Android ACTION_VIEW / ACTION_SEND handler: open PDFs directly in NativePdfReaderScreen
    // and inspect scientific extensions (.ipynb, .csv, .tsv, .fasta, .pdb, .sdf, .tex, .bib, .ris, .xfdf)
    LaunchedEffect(incomingUri) {
        val uri = incomingUri ?: return@LaunchedEffect
        onConsumeIncomingUri()
        if (uri.scheme?.equals("scientifica", ignoreCase = true) == true &&
            uri.host?.equals("shortcut", ignoreCase = true) == true) {
            selectedTab = when (uri.path?.trim('/')) {
                "prisma" -> AndroidTab.PRISMA
                "toolkit" -> AndroidTab.TOOLKIT
                "sync" -> AndroidTab.COLLAB
                else -> AndroidTab.PDF_READER
            }
            return@LaunchedEffect
        }
        if (uri.scheme?.equals("scientifica", ignoreCase = true) == true) {
            selectedTab = AndroidTab.COLLAB
            syncBusy = true
            syncStatus = "Connecting & syncing via scientifica://sync…"
            try {
                val cfg = withContext(Dispatchers.IO) {
                    WorkspaceSyncClient.connectFromPairing(uri.toString(), "Scientifica Android (${Build.MODEL})")
                }
                val localSyncedPapers = papers.map {
                    SyncedPaperItem(id = it.key, citekey = it.key, title = it.title, authors = it.authors, year = it.year, decision = it.decision)
                }
                val (updatedCfg, merged) = withContext(Dispatchers.IO) {
                    WorkspaceSyncClient.syncNow(cfg, localSyncedPapers, labNotes.toList(), memberName)
                }
                syncConfig = updatedCfg
                papers.clear()
                papers.addAll(merged.papers.map { LibraryPaper(it.citekey, it.title, it.authors, it.year, it.decision) })
                labNotes.clear()
                labNotes.addAll(merged.labNotes)
                withContext(Dispatchers.IO) {
                    WorkspaceSyncClient.saveConfig(context, updatedCfg)
                    ScientificaVault.save(
                        context,
                        PersistedAndroidState(
                            labNotes = labNotes.toList(),
                            prismaDecisions = papers.associate { it.key to it.decision },
                            researcherName = memberName,
                            lastPdfUri = pdfReaderState.activeUri?.toString()
                        )
                    )
                }
                syncStatus = "Synced '${updatedCfg.vaultName}' · rev ${updatedCfg.lastRevision} (${merged.papers.size} papers, ${maxOf(1, updatedCfg.devices.size)} devices)"
            } catch (e: Exception) {
                syncStatus = "Pairing sync error: ${e.message}"
            } finally {
                syncBusy = false
            }
            return@LaunchedEffect
        }
        val mime = context.contentResolver.getType(uri).orEmpty()
        val displayName = withContext(Dispatchers.IO) {
            runCatching {
                context.contentResolver.query(uri, arrayOf(OpenableColumns.DISPLAY_NAME), null, null, null)?.use { c ->
                    if (c.moveToFirst()) c.getString(0) else null
                }
            }.getOrNull() ?: uri.lastPathSegment ?: "document"
        }

        val (_, kind) = ScientificFileInspector.detectKind(displayName)
        if (mime == "application/pdf" || kind == ScientificFileKind.PDF) {
            selectedTab = AndroidTab.PDF_READER
            pdfReaderState.openDocument(context, uri, scope)
        } else {
            val report = withContext(Dispatchers.IO) {
                runCatching {
                    val maxBytes = 8 * 1024 * 1024
                    val out = java.io.ByteArrayOutputStream()
                    context.contentResolver.openInputStream(uri)?.use { input ->
                        val buf = ByteArray(16 * 1024)
                        var total = 0
                        while (total < maxBytes) {
                            val n = input.read(buf, 0, minOf(buf.size, maxBytes - total))
                            if (n <= 0) break
                            out.write(buf, 0, n)
                            total += n
                        }
                    }
                    val bytes = out.toByteArray()
                    ScientificFileInspector.inspect(displayName, bytes.toString(Charsets.UTF_8), bytes.size)
                }.getOrNull()
            }
            if (report != null) {
                inspectedSciReport = report
            }
        }
    }

    inspectedSciReport?.let { rep ->
        AlertDialog(
            onDismissRequest = { inspectedSciReport = null },
            title = { Text(rep.filename, maxLines = 1, overflow = TextOverflow.Ellipsis) },
            text = {
                Column(verticalArrangement = Arrangement.spacedBy(8.dp)) {
                    Text(rep.headline, style = MaterialTheme.typography.titleSmall, fontWeight = FontWeight.SemiBold)
                    rep.metrics.forEach { m ->
                        Text("• $m", style = MaterialTheme.typography.bodySmall, fontFamily = FontFamily.Monospace)
                    }
                    Surface(
                        color = MaterialTheme.colorScheme.surfaceVariant,
                        shape = MaterialTheme.shapes.small
                    ) {
                        Text(
                            rep.preview.take(700),
                            modifier = Modifier.padding(8.dp),
                            style = MaterialTheme.typography.bodySmall,
                            fontFamily = FontFamily.Monospace
                        )
                    }
                }
            },
            confirmButton = {
                TextButton(onClick = { inspectedSciReport = null }) { Text("Close") }
            }
        )
    }

    val saveElnPdfLauncher = rememberLauncherForActivityResult(
        contract = ActivityResultContracts.CreateDocument("application/pdf")
    ) { uri: Uri? ->
        val payload = pendingElnPdfBytes
        pendingElnPdfBytes = null
        if (uri != null && payload != null) {
            scope.launch(Dispatchers.IO) {
                runCatching {
                    context.contentResolver.openOutputStream(uri)?.use { it.write(payload) }
                }.onSuccess {
                    withContext(Dispatchers.Main) { elnExportNotice = "Saved Witnessed ELN PDF (${payload.size / 1024} KB)." }
                }.onFailure { err ->
                    withContext(Dispatchers.Main) { elnExportNotice = "PDF save failed: ${err.message}" }
                }
            }
        }
    }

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
                    if (Build.VERSION.SDK_INT >= Build.VERSION_CODES.S) {
                        IconButton(onClick = onToggleDynamicColor) {
                            Icon(
                                imageVector = Icons.Default.Palette,
                                contentDescription = if (dynamicColor) "Switch to Archival Palette" else "Enable Material You Dynamic Color",
                                tint = if (dynamicColor) MaterialTheme.colorScheme.primary else LocalContentColor.current
                            )
                        }
                    }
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
            if (!isExpandedWidth) {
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
        }
    ) { padding ->
        Row(modifier = Modifier.padding(padding).fillMaxSize()) {
            if (isExpandedWidth) {
                // Native Android Tablet / Foldable / ChromeOS NavigationRail
                NavigationRail {
                    AndroidTab.entries.filter { it.inBottomNav }.forEach { tab ->
                        NavigationRailItem(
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
                            label = { Text(tab.label, maxLines = 1, overflow = TextOverflow.Ellipsis) }
                        )
                    }
                }
            }
            Box(modifier = Modifier.weight(1f).fillMaxHeight()) {
                if (selectedTab == AndroidTab.PDF_READER) {
                    NativePdfReaderScreen(
                        state = pdfReaderState,
                        manageLifecycle = false,
                        modifier = Modifier.fillMaxSize()
                    )
                } else {
                    Box(
                        modifier = Modifier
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
                                    Column(modifier = Modifier.padding(14.dp), verticalArrangement = Arrangement.spacedBy(4.dp)) {
                                        Text(p.title, fontWeight = FontWeight.SemiBold)
                                        Text(
                                            "${p.authors} (${p.year}) · PRISMA: ${p.decision}",
                                            style = MaterialTheme.typography.bodySmall
                                        )
                                        Text(
                                            "LaTeX: \\cite{${p.key}} · Quarto: [@${p.key}] · Typst: @${p.key}",
                                            style = MaterialTheme.typography.bodySmall,
                                            fontFamily = FontFamily.Monospace,
                                            color = MaterialTheme.colorScheme.primary
                                        )
                                        val prov = LegacyParityEngine.buildSourceProvenance(title = p.title, hasLocalPdf = true)
                                        Text(
                                            "Provenance: ${prov.origin} · ${prov.method}",
                                            style = MaterialTheme.typography.labelSmall,
                                            color = MaterialTheme.colorScheme.onSurfaceVariant
                                        )
                                        OutlinedButton(
                                            onClick = {
                                                val ctxPrompt = LegacyParityEngine.buildMultiSourceAiPrompt(
                                                    title = p.title,
                                                    authors = p.authors,
                                                    year = p.year
                                                )
                                                val cm = context.getSystemService(android.content.Context.CLIPBOARD_SERVICE) as android.content.ClipboardManager
                                                cm.setPrimaryClip(android.content.ClipData.newPlainText("Scientifica AI Context", ctxPrompt))
                                            }
                                        ) {
                                            Text("Copy Grounded AI Context [S1]")
                                        }
                                    }
                                }
                            }
                        }
                    }
                    AndroidTab.PRISMA -> {
                        val incCount = papers.count { it.decision == "Include" }
                        val excCount = papers.count { it.decision == "Exclude" }
                        val pendCount = papers.count { it.decision != "Include" && it.decision != "Exclude" }
                        LazyColumn(verticalArrangement = Arrangement.spacedBy(10.dp)) {
                            item(key = "prisma-summary") {
                                OutlinedCard(modifier = Modifier.fillMaxWidth()) {
                                    Column(modifier = Modifier.padding(14.dp)) {
                                        Text(
                                            "PRISMA 2020 Queue · Included: $incCount · Excluded: $excCount · Pending: $pendCount",
                                            fontWeight = FontWeight.SemiBold,
                                            color = MaterialTheme.colorScheme.primary
                                        )
                                        Text(
                                            if (activeRoom != null) {
                                                "Connected to Lab Room '${activeRoom!!.name}' — votes sync for dual-reviewer blind Cohen's κ."
                                            } else {
                                                "Single-reviewer local triage (saved offline). Join a Lab Room to compute inter-rater Cohen's κ."
                                            },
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
                                        Row(horizontalArrangement = Arrangement.spacedBy(8.dp)) {
                                            OutlinedButton(onClick = {
                                                val pdf = PdfBinaryProEngine.renderFormattedReportPdf(
                                                    title = "${entry.code}: ${entry.title}",
                                                    subtitle = "Witnessed Electronic Lab Notebook · Android",
                                                    footer = "SHA-256 Witness: ${entry.witnessSha256?.take(40) ?: "Unsealed"}",
                                                    sections = listOf(
                                                        "1. Hypothesis" to entry.hypothesis.ifBlank { "Not recorded." },
                                                        "2. Observations & Results" to entry.observations.ifBlank { "Not recorded." }
                                                    )
                                                )
                                                pendingElnPdfBytes = pdf
                                                saveElnPdfLauncher.launch("${entry.code.lowercase(Locale.US)}-witnessed.pdf")
                                            }) {
                                                Text("Export Witnessed PDF")
                                            }
                                        }
                                        if (!elnExportNotice.isNullOrBlank()) {
                                            Text(elnExportNotice!!, style = MaterialTheme.typography.labelSmall, color = MaterialTheme.colorScheme.primary)
                                        }
                                    }
                                }
                            }
                        }
                    }
                    AndroidTab.TOOLKIT -> {
                        val welchDemo = remember {
                            ScientificaEngine.welchTTest(listOf(12.4, 13.1, 12.8, 14.0), listOf(9.8, 10.4, 10.1, 10.5))
                        }
                        val rocDemo = remember {
                            ScientificaEngine.computeRocAuc(listOf(
                                0.96 to true, 0.91 to true, 0.84 to true, 0.77 to true,
                                0.68 to false, 0.62 to true, 0.51 to false, 0.44 to false, 0.33 to false, 0.19 to false
                            ))
                        }
                        val kmDemo = remember {
                            ScientificaEngine.kaplanMeierLogRank(listOf(
                                ScientificaEngine.SurvivalObs(2.0, true, 0),
                                ScientificaEngine.SurvivalObs(3.0, true, 0),
                                ScientificaEngine.SurvivalObs(5.0, true, 0),
                                ScientificaEngine.SurvivalObs(6.0, false, 0),
                                ScientificaEngine.SurvivalObs(7.0, true, 0),
                                ScientificaEngine.SurvivalObs(12.0, true, 1),
                                ScientificaEngine.SurvivalObs(15.0, false, 1),
                                ScientificaEngine.SurvivalObs(18.0, true, 1),
                                ScientificaEngine.SurvivalObs(22.0, false, 1),
                                ScientificaEngine.SurvivalObs(25.0, true, 1)
                            ))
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
                            if (rocDemo != null) {
                                item(key = "tk-roc") {
                                    val accentColor = MaterialTheme.colorScheme.primary
                                    val outlineColor = MaterialTheme.colorScheme.outline
                                    OutlinedCard(modifier = Modifier.fillMaxWidth()) {
                                        Column(modifier = Modifier.padding(14.dp), verticalArrangement = Arrangement.spacedBy(6.dp)) {
                                            Text("ROC-AUC Classifier Evaluation", style = MaterialTheme.typography.labelSmall, color = accentColor)
                                            Text(
                                                String.format(Locale.US, "AUC = %.3f (95%% CI [%.2f, %.2f]) · Youden J = %.2f @ %.2f", rocDemo.auc, rocDemo.ci95Low, rocDemo.ci95High, rocDemo.optimalYoudenJ, rocDemo.optimalThreshold),
                                                fontFamily = FontFamily.Monospace,
                                                style = MaterialTheme.typography.bodySmall
                                            )
                                            Canvas(modifier = Modifier.fillMaxWidth().height(120.dp)) {
                                                val w = size.width; val h = size.height
                                                drawLine(outlineColor, Offset(0f, h), Offset(w, 0f), strokeWidth = 1.5f)
                                                val path = Path()
                                                rocDemo.curve.forEachIndexed { idx, pt ->
                                                    val x = (pt.fpr * w).toFloat()
                                                    val y = ((1.0 - pt.tpr) * h).toFloat()
                                                    if (idx == 0) path.moveTo(x, y) else path.lineTo(x, y)
                                                }
                                                drawPath(path, accentColor, style = Stroke(width = 4f))
                                            }
                                        }
                                    }
                                }
                            }
                            if (kmDemo != null) {
                                item(key = "tk-km") {
                                    val armAColor = Color(0xFF2563EB)
                                    val armBColor = Color(0xFF16A34A)
                                    OutlinedCard(modifier = Modifier.fillMaxWidth()) {
                                        Column(modifier = Modifier.padding(14.dp), verticalArrangement = Arrangement.spacedBy(6.dp)) {
                                            Text("Kaplan–Meier Survival & Log-Rank", style = MaterialTheme.typography.labelSmall, color = MaterialTheme.colorScheme.primary)
                                            Text(
                                                String.format(Locale.US, "Medians: A = %.1f · B = %.1f | Log-Rank χ² = %.2f (p = %.4f) · HR = %.2f", kmDemo.groupA.medianSurvival ?: 0.0, kmDemo.groupB?.medianSurvival ?: 0.0, kmDemo.logRankChi2 ?: 0.0, kmDemo.logRankP ?: 1.0, kmDemo.hazardRatioApprox ?: 1.0),
                                                fontFamily = FontFamily.Monospace,
                                                style = MaterialTheme.typography.bodySmall
                                            )
                                            Canvas(modifier = Modifier.fillMaxWidth().height(120.dp)) {
                                                val w = size.width; val h = size.height
                                                val maxT = (kmDemo.groupA.points + (kmDemo.groupB?.points ?: emptyList())).maxOfOrNull { it.time }?.coerceAtLeast(1.0) ?: 1.0
                                                fun drawStep(pts: List<ScientificaEngine.KmPoint>, col: Color) {
                                                    if (pts.isEmpty()) return
                                                    val path = Path()
                                                    path.moveTo((pts[0].time / maxT * w).toFloat(), ((1.0 - pts[0].survival) * h).toFloat())
                                                    for (i in 1 until pts.size) {
                                                        val cx = (pts[i].time / maxT * w).toFloat()
                                                        path.lineTo(cx, ((1.0 - pts[i - 1].survival) * h).toFloat())
                                                        path.lineTo(cx, ((1.0 - pts[i].survival) * h).toFloat())
                                                    }
                                                    drawPath(path, col, style = Stroke(width = 4f))
                                                }
                                                drawStep(kmDemo.groupA.points, armAColor)
                                                kmDemo.groupB?.let { drawStep(it.points, armBColor) }
                                            }
                                        }
                                    }
                                }
                            }
                            item(key = "tk-advanced-stats") {
                                val mwDemo = remember {
                                    ScientificaEngine.mannWhitneyU(
                                        listOf(12.4, 13.1, 12.8, 14.2, 13.7),
                                        listOf(9.8, 10.4, 10.1, 11.0, 9.6)
                                    )
                                }
                                val regDemo = remember {
                                    ScientificaEngine.correlationAndRegression(
                                        listOf(1.0, 2.0, 3.0, 4.0, 5.0, 6.0),
                                        listOf(2.1, 3.9, 6.2, 8.1, 9.8, 12.2)
                                    )
                                }
                                val anovaDemo = remember {
                                    ScientificaEngine.oneWayAnovaTukey(
                                        listOf(
                                            "Control" to listOf(10.0, 10.4, 9.8, 10.2),
                                            "Low" to listOf(12.1, 12.5, 11.9, 12.3),
                                            "High" to listOf(16.2, 15.8, 16.5, 16.0)
                                        )
                                    )
                                }
                                val eggerDemo = remember {
                                    ScientificaEngine.eggerBiasTest(
                                        listOf(
                                            ScientificaEngine.MetaStudy("Chen 2022", 0.42, 0.14),
                                            ScientificaEngine.MetaStudy("Patel 2023", 0.58, 0.18),
                                            ScientificaEngine.MetaStudy("Lindqvist 2024", 0.25, 0.12),
                                            ScientificaEngine.MetaStudy("Okonkwo 2025", 0.61, 0.16)
                                        )
                                    )
                                }
                                OutlinedCard(modifier = Modifier.fillMaxWidth()) {
                                    Column(modifier = Modifier.padding(14.dp), verticalArrangement = Arrangement.spacedBy(4.dp)) {
                                        Text("Regression, ANOVA, Mann–Whitney & Egger Bias", style = MaterialTheme.typography.labelSmall, color = MaterialTheme.colorScheme.primary)
                                        regDemo?.let {
                                            Text(
                                                String.format(Locale.US, "OLS: y = %.2fx %+.2f (95%% CI [%.2f, %.2f]) · R² = %.3f · r = %.3f", it.slope, it.intercept, it.slopeCi95Low, it.slopeCi95High, it.rSquared, it.pearsonR),
                                                fontFamily = FontFamily.Monospace,
                                                style = MaterialTheme.typography.bodySmall
                                            )
                                        }
                                        anovaDemo?.let {
                                            Text(
                                                String.format(Locale.US, "ANOVA: F(%.0f,%.0f) = %.2f (p = %.2e) · η² = %.3f · %d Tukey pairs", it.dfBetween, it.dfWithin, it.fStat, it.pValue, it.etaSquared, it.pairwise.size),
                                                fontFamily = FontFamily.Monospace,
                                                style = MaterialTheme.typography.bodySmall
                                            )
                                        }
                                        mwDemo?.let {
                                            Text(
                                                String.format(Locale.US, "Mann–Whitney U = %.1f (Z = %+.2f, p = %.4f, r_rb = %+.2f)", it.uStat, it.zScore, it.pTwoTailed, it.rankBiserialR),
                                                fontFamily = FontFamily.Monospace,
                                                style = MaterialTheme.typography.bodySmall
                                            )
                                        }
                                        eggerDemo?.let {
                                            Text(
                                                String.format(Locale.US, "Egger Funnel Bias: intercept = %+.2f (t = %+.2f, p = %.4f)", it.intercept, it.tStat, it.pTwoTailed),
                                                fontFamily = FontFamily.Monospace,
                                                style = MaterialTheme.typography.bodySmall
                                            )
                                        }
                                        val c2x2Demo = remember { ScientificaEngine.contingency2x2Exact(18, 7, 6, 19) }
                                        val pairedDemo = remember {
                                            ScientificaEngine.pairedTWilcoxonBlandAltman(
                                                listOf(100.0, 110.0, 120.0, 130.0, 140.0, 150.0, 160.0, 170.0),
                                                listOf(104.0, 115.0, 126.0, 134.0, 146.0, 155.0, 166.0, 174.0)
                                            )
                                        }
                                        c2x2Demo?.let {
                                            Text(
                                                String.format(Locale.US, "2×2 Fisher p = %.4f · χ² = %.2f · OR = %.2f [%.2f, %.2f] · RR = %.2f", it.fisherExactP, it.chi2Pearson, it.oddsRatio, it.orCi95Low, it.orCi95High, it.riskRatio),
                                                fontFamily = FontFamily.Monospace,
                                                style = MaterialTheme.typography.bodySmall
                                            )
                                        }
                                        pairedDemo?.let {
                                            Text(
                                                String.format(Locale.US, "Paired t = %.2f (p = %.2e) · Wilcoxon W+ = %.0f (p = %.4f) · B–A LoA [%+.2f, %+.2f]", it.tStat, it.tPTwoTailed, it.wilcoxonWPlus, it.wilcoxonP, it.baLoaLow, it.baLoaHigh),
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
                            item(key = "personal-sync-card") {
                                OutlinedCard(modifier = Modifier.fillMaxWidth()) {
                                    Column(modifier = Modifier.padding(14.dp), verticalArrangement = Arrangement.spacedBy(8.dp)) {
                                        Text(
                                            "Cross-Device Personal Sync (All 6 OSes)",
                                            style = MaterialTheme.typography.titleSmall,
                                            fontWeight = FontWeight.SemiBold,
                                            color = MaterialTheme.colorScheme.primary
                                        )
                                        val activeSync = syncConfig
                                        if (activeSync != null) {
                                            Text(
                                                "${activeSync.vaultName} · rev ${activeSync.lastRevision} · ${maxOf(1, activeSync.devices.size)} device(s)",
                                                style = MaterialTheme.typography.bodySmall,
                                                fontFamily = FontFamily.Monospace
                                            )
                                            Row(horizontalArrangement = Arrangement.spacedBy(8.dp)) {
                                                Button(
                                                    enabled = !syncBusy,
                                                    onClick = {
                                                        scope.launch {
                                                            syncBusy = true
                                                            syncStatus = "Syncing across devices…"
                                                            try {
                                                                val localSynced = papers.map {
                                                                    SyncedPaperItem(id = it.key, citekey = it.key, title = it.title, authors = it.authors, year = it.year, decision = it.decision)
                                                                }
                                                                val (updatedCfg, merged) = withContext(Dispatchers.IO) {
                                                                    WorkspaceSyncClient.syncNow(activeSync, localSynced, labNotes.toList(), memberName)
                                                                }
                                                                syncConfig = updatedCfg
                                                                papers.clear()
                                                                papers.addAll(merged.papers.map { LibraryPaper(it.citekey, it.title, it.authors, it.year, it.decision) })
                                                                labNotes.clear()
                                                                labNotes.addAll(merged.labNotes)
                                                                withContext(Dispatchers.IO) { WorkspaceSyncClient.saveConfig(context, updatedCfg) }
                                                                persistVault()
                                                                syncStatus = "Synced rev ${updatedCfg.lastRevision} · ${merged.papers.size} papers · ${merged.labNotes.size} lab notes · ${maxOf(1, updatedCfg.devices.size)} devices"
                                                            } catch (e: Exception) {
                                                                syncStatus = "Sync error: ${e.message}"
                                                            } finally {
                                                                syncBusy = false
                                                            }
                                                        }
                                                    }
                                                ) { Text(if (syncBusy) "Syncing…" else "Sync Now") }

                                                OutlinedButton(
                                                    onClick = {
                                                        val uri = WorkspaceSyncClient.buildPairingUri(activeSync)
                                                        val cm = context.getSystemService(Context.CLIPBOARD_SERVICE) as? ClipboardManager
                                                        cm?.setPrimaryClip(ClipData.newPlainText("Scientifica Sync URI", uri))
                                                        syncStatus = "Copied scientifica://sync pairing URI to clipboard."
                                                    }
                                                ) { Text("Copy URI") }

                                                TextButton(
                                                    onClick = {
                                                        syncConfig = null
                                                        scope.launch(Dispatchers.IO) { WorkspaceSyncClient.saveConfig(context, null) }
                                                        syncStatus = "Disconnected sync on this Android device."
                                                    }
                                                ) { Text("Disconnect") }
                                            }
                                        } else {
                                            OutlinedTextField(
                                                value = syncVaultName,
                                                onValueChange = { syncVaultName = it },
                                                label = { Text("New Personal Sync Vault Name") },
                                                modifier = Modifier.fillMaxWidth()
                                            )
                                            Button(
                                                enabled = !syncBusy,
                                                onClick = {
                                                    scope.launch {
                                                        syncBusy = true
                                                        syncStatus = "Creating Personal Sync Vault…"
                                                        try {
                                                            val created = withContext(Dispatchers.IO) {
                                                                WorkspaceSyncClient.createVault(vaultName = syncVaultName, deviceName = "Scientifica Android (${Build.MODEL})")
                                                            }
                                                            val localSynced = papers.map {
                                                                SyncedPaperItem(id = it.key, citekey = it.key, title = it.title, authors = it.authors, year = it.year, decision = it.decision)
                                                            }
                                                            val (updatedCfg, merged) = withContext(Dispatchers.IO) {
                                                                WorkspaceSyncClient.syncNow(created, localSynced, labNotes.toList(), memberName)
                                                            }
                                                            syncConfig = updatedCfg
                                                            withContext(Dispatchers.IO) { WorkspaceSyncClient.saveConfig(context, updatedCfg) }
                                                            syncStatus = "Created '${updatedCfg.vaultName}' · rev ${updatedCfg.lastRevision} (${merged.papers.size} papers). Tap Copy URI to pair other devices."
                                                        } catch (e: Exception) {
                                                            syncStatus = "Sync setup error: ${e.message}"
                                                        } finally {
                                                            syncBusy = false
                                                        }
                                                    }
                                                }
                                            ) { Text("Create Sync Vault") }

                                            OutlinedTextField(
                                                value = syncPairingInput,
                                                onValueChange = { syncPairingInput = it },
                                                label = { Text("Or Paste scientifica://sync Pairing URI") },
                                                modifier = Modifier.fillMaxWidth()
                                            )
                                            OutlinedButton(
                                                enabled = !syncBusy && syncPairingInput.isNotBlank(),
                                                onClick = {
                                                    val raw = syncPairingInput
                                                    syncPairingInput = ""
                                                    scope.launch {
                                                        syncBusy = true
                                                        syncStatus = "Connecting & merging…"
                                                        try {
                                                            val cfg = withContext(Dispatchers.IO) {
                                                                WorkspaceSyncClient.connectFromPairing(raw, "Scientifica Android (${Build.MODEL})")
                                                            }
                                                            val localSynced = papers.map {
                                                                SyncedPaperItem(id = it.key, citekey = it.key, title = it.title, authors = it.authors, year = it.year, decision = it.decision)
                                                            }
                                                            val (updatedCfg, merged) = withContext(Dispatchers.IO) {
                                                                WorkspaceSyncClient.syncNow(cfg, localSynced, labNotes.toList(), memberName)
                                                            }
                                                            syncConfig = updatedCfg
                                                            papers.clear()
                                                            papers.addAll(merged.papers.map { LibraryPaper(it.citekey, it.title, it.authors, it.year, it.decision) })
                                                            labNotes.clear()
                                                            labNotes.addAll(merged.labNotes)
                                                            withContext(Dispatchers.IO) { WorkspaceSyncClient.saveConfig(context, updatedCfg) }
                                                            persistVault()
                                                            syncStatus = "Connected & synced '${updatedCfg.vaultName}' · rev ${updatedCfg.lastRevision} (${merged.papers.size} papers, ${maxOf(1, updatedCfg.devices.size)} devices)"
                                                        } catch (e: Exception) {
                                                            syncStatus = "Connect error: ${e.message}"
                                                        } finally {
                                                            syncBusy = false
                                                        }
                                                    }
                                                }
                                            ) { Text("Connect & Sync Device") }
                                        }
                                        Text(syncStatus, style = MaterialTheme.typography.bodySmall)
                                    }
                                }
                            }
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
    }
}
