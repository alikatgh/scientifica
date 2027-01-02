// Copyright (c) 2026 Aulenor LLC. All rights reserved.
package com.aulenor.scientifica.ui

import android.content.Context
import android.content.Intent
import android.graphics.Bitmap
import android.graphics.Canvas
import android.graphics.Paint
import android.graphics.Path as AndroidPath
import android.graphics.pdf.PdfDocument
import android.graphics.pdf.PdfRenderer
import android.net.Uri
import android.os.ParcelFileDescriptor
import android.provider.OpenableColumns
import androidx.activity.compose.rememberLauncherForActivityResult
import androidx.activity.result.contract.ActivityResultContracts
import androidx.compose.animation.AnimatedVisibility
import androidx.compose.foundation.BorderStroke
import androidx.compose.foundation.Canvas as ComposeCanvas
import androidx.compose.foundation.Image
import androidx.compose.foundation.background
import androidx.compose.foundation.border
import androidx.compose.foundation.clickable
import androidx.compose.foundation.gestures.detectDragGestures
import androidx.compose.foundation.gestures.detectTapGestures
import androidx.compose.foundation.gestures.detectTransformGestures
import androidx.compose.foundation.horizontalScroll
import androidx.compose.foundation.layout.*
import androidx.compose.foundation.lazy.LazyColumn
import androidx.compose.foundation.lazy.items
import androidx.compose.foundation.rememberScrollState
import androidx.compose.foundation.verticalScroll
import androidx.compose.foundation.shape.CircleShape
import androidx.compose.foundation.shape.RoundedCornerShape
import androidx.compose.foundation.text.KeyboardActions
import androidx.compose.foundation.text.KeyboardOptions
import androidx.compose.material.icons.Icons
import androidx.compose.material.icons.filled.*
import androidx.compose.material.icons.outlined.PushPin
import androidx.compose.material3.*
import androidx.compose.runtime.*
import androidx.compose.ui.Alignment
import androidx.compose.ui.Modifier
import androidx.compose.ui.draw.clip
import androidx.compose.ui.draw.clipToBounds
import androidx.compose.ui.geometry.Offset
import androidx.compose.ui.geometry.Size
import androidx.compose.ui.graphics.Color
import androidx.compose.ui.graphics.ColorFilter
import androidx.compose.ui.graphics.ColorMatrix
import androidx.compose.ui.graphics.ImageBitmap
import androidx.compose.ui.graphics.Path
import androidx.compose.ui.graphics.StrokeCap
import androidx.compose.ui.graphics.StrokeJoin
import androidx.compose.ui.graphics.asImageBitmap
import androidx.compose.ui.graphics.drawscope.Stroke
import androidx.compose.ui.graphics.graphicsLayer
import androidx.compose.ui.input.pointer.pointerInput
import androidx.compose.ui.layout.ContentScale
import androidx.compose.ui.layout.onSizeChanged
import androidx.compose.ui.platform.LocalContext
import androidx.compose.ui.platform.LocalDensity
import androidx.compose.ui.unit.IntSize
import androidx.compose.ui.semantics.contentDescription
import androidx.compose.ui.semantics.semantics
import androidx.compose.ui.text.font.FontFamily
import androidx.compose.ui.text.font.FontStyle
import androidx.compose.ui.text.font.FontWeight
import androidx.compose.ui.text.input.ImeAction
import androidx.compose.ui.text.input.KeyboardType
import androidx.compose.ui.text.style.TextAlign
import androidx.compose.ui.text.style.TextOverflow
import androidx.compose.ui.unit.dp
import com.aulenor.scientifica.core.PdfAnnotationColor
import com.aulenor.scientifica.core.PdfAnnotationLedger
import com.aulenor.scientifica.core.PdfBinaryProEngine
import com.aulenor.scientifica.core.PdfDiffEngine
import com.aulenor.scientifica.core.PdfMarkupKind
import com.aulenor.scientifica.core.PdfNormPoint
import com.aulenor.scientifica.core.PdfNormRect
import com.aulenor.scientifica.core.PdfPageAnnotation
import com.aulenor.scientifica.core.PdfPageRemapOp
import com.aulenor.scientifica.core.PdfPageTextDiff
import com.aulenor.scientifica.core.PdfProExporters
import com.aulenor.scientifica.core.PdfProMarkup
import com.aulenor.scientifica.core.PdfReadingMode
import com.aulenor.scientifica.core.PdfViewportMath
import java.io.ByteArrayOutputStream
import java.util.UUID
import kotlinx.coroutines.CancellationException
import kotlinx.coroutines.CoroutineScope
import kotlinx.coroutines.Dispatchers
import kotlinx.coroutines.Job
import kotlinx.coroutines.SupervisorJob
import kotlinx.coroutines.launch
import kotlinx.coroutines.withContext
import kotlin.math.abs
import kotlin.math.roundToInt

private const val MAX_ANDROID_PDF_BYTES = 64 * 1024 * 1024

private fun readUriBytesBounded(context: Context, uri: Uri, maxBytes: Int = MAX_ANDROID_PDF_BYTES): ByteArray? {
    return context.contentResolver.openInputStream(uri)?.use { input ->
        val out = ByteArrayOutputStream()
        val buf = ByteArray(16 * 1024)
        var total = 0
        while (true) {
            val n = input.read(buf)
            if (n <= 0) break
            total += n
            if (total > maxBytes) {
                throw IllegalStateException("File exceeds ${maxBytes / (1024 * 1024)} MB safety limit.")
            }
            out.write(buf, 0, n)
        }
        out.toByteArray()
    }
}

private val ReaderTeal = Color(0xFF0265DC)

internal fun PdfAnnotationColor.toComposeColor(): Color = Color(argb)
internal fun PdfAnnotationColor.toContentColor(): Color = Color(contentArgb)

/**
 * Zero-latency GPU ColorMatrixColorFilter for scientific reading comfort modes.
 */
internal fun PdfReadingMode.toColorFilter(): ColorFilter? = when (this) {
    PdfReadingMode.CRISP_PAPER -> null
    PdfReadingMode.SEPIA_ARCHIVE -> ColorFilter.colorMatrix(
        ColorMatrix(
            floatArrayOf(
                0.96f, 0f, 0f, 0f, 0f,
                0f, 0.91f, 0f, 0f, 0f,
                0f, 0f, 0.80f, 0f, 0f,
                0f, 0f, 0f, 1f, 0f
            )
        )
    )
    PdfReadingMode.INVERTED_NIGHT -> ColorFilter.colorMatrix(
        ColorMatrix(
            floatArrayOf(
                -1f, 0f, 0f, 0f, 255f,
                0f, -1f, 0f, 0f, 255f,
                0f, 0f, -1f, 0f, 255f,
                0f, 0f, 0f, 1f, 0f
            )
        )
    )
}

internal fun PdfReadingMode.backdropColor(): Color = when (this) {
    PdfReadingMode.CRISP_PAPER -> Color(0xFFE1E1E1)
    PdfReadingMode.SEPIA_ARCHIVE -> Color(0xFFE5DBC6)
    PdfReadingMode.INVERTED_NIGHT -> Color(0xFF111111)
}

/**
 * Thread-safe owner for a single Android [PdfRenderer] + [ParcelFileDescriptor].
 * Android's PdfRenderer permits only one open page at a time; all render and close
 * operations synchronize on [renderLock] off the main thread to prevent races and FD leaks.
 */
class NativePdfSession private constructor(
    private val pfd: ParcelFileDescriptor,
    private val renderer: PdfRenderer,
    val documentTitle: String,
    val pageCount: Int,
    private val tempCacheFile: java.io.File? = null
) {
    private val renderLock = Any()

    @Volatile
    private var isClosed: Boolean = false

    suspend fun renderPage(
        pageIndex: Int,
        viewportWidthPx: Int,
        highDpiMultiplier: Float = PdfViewportMath.DEFAULT_HIGH_DPI_MULTIPLIER,
        maxDimensionPx: Int = PdfViewportMath.MAX_SAFE_BITMAP_DIMENSION_PX
    ): ImageBitmap? = withContext(Dispatchers.IO) {
        synchronized(renderLock) {
            if (isClosed || pageIndex !in 0 until pageCount) {
                return@withContext null
            }
            renderer.openPage(pageIndex).use { page ->
                val (widthPx, heightPx) = PdfViewportMath.computeRenderDimensions(
                    pageWidthPt = page.width,
                    pageHeightPt = page.height,
                    viewportWidthPx = viewportWidthPx,
                    highDpiMultiplier = highDpiMultiplier,
                    maxDimensionPx = maxDimensionPx
                )
                val bitmap = Bitmap.createBitmap(widthPx, heightPx, Bitmap.Config.ARGB_8888)
                Canvas(bitmap).drawColor(android.graphics.Color.WHITE)
                page.render(bitmap, null, null, PdfRenderer.Page.RENDER_MODE_FOR_DISPLAY)
                bitmap.asImageBitmap()
            }
        }
    }

    suspend fun exportBurnedPdfBytes(
        markups: List<PdfProMarkup>,
        signatureStrokesByPage: Map<Int, List<List<PdfNormPoint>>>
    ): ByteArray = withContext(Dispatchers.IO) {
        synchronized(renderLock) {
            check(!isClosed) { "PDF session closed." }
            val outPdf = PdfDocument()
            try {
                for (pageIdx in 0 until pageCount) {
                    val pageNum = pageIdx + 1
                    renderer.openPage(pageIdx).use { srcPage ->
                        val pageW = srcPage.width.coerceAtLeast(100)
                        val pageH = srcPage.height.coerceAtLeast(100)
                        val scale = 2.0f // ~144-200 DPI crisp rasterized burn + forensic redaction
                        val bmpW = (pageW * scale).roundToInt().coerceAtMost(2400)
                        val bmpH = (pageH * scale).roundToInt().coerceAtMost(3200)
                        val bmp = Bitmap.createBitmap(bmpW, bmpH, Bitmap.Config.ARGB_8888)
                        val c = Canvas(bmp)
                        c.drawColor(android.graphics.Color.WHITE)
                        srcPage.render(bmp, null, null, PdfRenderer.Page.RENDER_MODE_FOR_PRINT)

                        val pageMarks = markups.filter { it.page == pageNum }
                        for (m in pageMarks) {
                            val paint = Paint(Paint.ANTI_ALIAS_FLAG).apply {
                                color = m.color.argb.toInt()
                                strokeCap = Paint.Cap.ROUND
                                strokeJoin = Paint.Join.ROUND
                            }
                            when (m.kind) {
                                PdfMarkupKind.INK -> if (m.points.size >= 2) {
                                    paint.style = Paint.Style.STROKE
                                    paint.strokeWidth = (m.strokeWidth.toFloat() * scale).coerceAtLeast(2f)
                                    val path = AndroidPath()
                                    path.moveTo((m.points[0].x * bmpW).toFloat(), (m.points[0].y * bmpH).toFloat())
                                    for (pt in m.points.drop(1)) {
                                        path.lineTo((pt.x * bmpW).toFloat(), (pt.y * bmpH).toFloat())
                                    }
                                    c.drawPath(path, paint)
                                }
                                PdfMarkupKind.RECT, PdfMarkupKind.STAMP -> m.rect?.let { r ->
                                    paint.style = Paint.Style.STROKE
                                    paint.strokeWidth = 3f * scale
                                    val l = (r.x * bmpW).toFloat()
                                    val t = (r.y * bmpH).toFloat()
                                    val ri = ((r.x + r.w) * bmpW).toFloat()
                                    val b = ((r.y + r.h) * bmpH).toFloat()
                                    c.drawRect(l, t, ri, b, paint)
                                    if (m.label.isNotBlank()) {
                                        paint.style = Paint.Style.FILL
                                        paint.textSize = 14f * scale
                                        c.drawText(m.label, l + 6f * scale, (t + b) * 0.5f + 5f * scale, paint)
                                    }
                                }
                                PdfMarkupKind.REDACTION -> m.rect?.let { r ->
                                    // True forensic pixel overwrite: destroys underlying text irreversibly
                                    paint.style = Paint.Style.FILL
                                    paint.color = android.graphics.Color.rgb(8, 9, 11)
                                    val l = (r.x * bmpW).toFloat()
                                    val t = (r.y * bmpH).toFloat()
                                    val ri = ((r.x + r.w) * bmpW).toFloat()
                                    val b = ((r.y + r.h) * bmpH).toFloat()
                                    c.drawRect(l, t, ri, b, paint)
                                    paint.color = android.graphics.Color.WHITE
                                    paint.textSize = 11f * scale
                                    c.drawText("[REDACTED]", l + 4f * scale, (t + b) * 0.5f + 4f * scale, paint)
                                }
                                else -> {}
                            }
                        }

                        // Burn touch-drawn signatures placed on this page
                        signatureStrokesByPage[pageNum]?.forEach { stroke ->
                            if (stroke.size >= 2) {
                                val sp = Paint(Paint.ANTI_ALIAS_FLAG).apply {
                                    color = android.graphics.Color.rgb(20, 23, 28)
                                    style = Paint.Style.STROKE
                                    strokeWidth = 3f * scale
                                    strokeCap = Paint.Cap.ROUND
                                    strokeJoin = Paint.Join.ROUND
                                }
                                val path = AndroidPath()
                                path.moveTo((stroke[0].x * bmpW).toFloat(), (stroke[0].y * bmpH).toFloat())
                                for (pt in stroke.drop(1)) path.lineTo((pt.x * bmpW).toFloat(), (pt.y * bmpH).toFloat())
                                c.drawPath(path, sp)
                            }
                        }

                        val info = PdfDocument.PageInfo.Builder(pageW, pageH, pageNum).create()
                        val outPage = outPdf.startPage(info)
                        val destRect = android.graphics.Rect(0, 0, pageW, pageH)
                        outPage.canvas.drawBitmap(bmp, null, destRect, null)
                        outPdf.finishPage(outPage)
                        bmp.recycle()
                    }
                }
                val baos = ByteArrayOutputStream()
                outPdf.writeTo(baos)
                baos.toByteArray()
            } finally {
                outPdf.close()
            }
        }
    }

    suspend fun exportPagePngBytes(pageIndex: Int, targetWidthPx: Int = 2100): ByteArray = withContext(Dispatchers.IO) {
        synchronized(renderLock) {
            if (isClosed) error("PDF session closed.")
            val safeIdx = PdfViewportMath.clampPageIndex(pageIndex, pageCount)
            renderer.openPage(safeIdx).use { page ->
                val scale = (targetWidthPx.toFloat() / page.width.coerceAtLeast(1)).coerceIn(1f, 4f)
                val w = (page.width * scale).toInt().coerceIn(300, 3200)
                val h = (page.height * scale).toInt().coerceIn(300, 4200)
                val bmp = Bitmap.createBitmap(w, h, Bitmap.Config.ARGB_8888)
                bmp.eraseColor(android.graphics.Color.WHITE)
                page.render(bmp, null, null, PdfRenderer.Page.RENDER_MODE_FOR_PRINT)
                val out = ByteArrayOutputStream()
                bmp.compress(Bitmap.CompressFormat.PNG, 100, out)
                bmp.recycle()
                out.toByteArray()
            }
        }
    }

    fun closeAsync() {
        if (isClosed) return
        isClosed = true
        closeScope.launch {
            synchronized(renderLock) {
                runCatching { renderer.close() }
                runCatching { pfd.close() }
                runCatching { tempCacheFile?.delete() }
            }
        }
    }

    companion object {
        private val closeScope = CoroutineScope(SupervisorJob() + Dispatchers.IO)

        suspend fun open(context: Context, uri: Uri): NativePdfSession = withContext(Dispatchers.IO) {
            val title = resolveDisplayName(context, uri)
            // Try direct seekable PFD first; if non-seekable (e.g. Gmail/Drive/Slack content pipe), copy to cacheDir!
            val directPfd = runCatching { context.contentResolver.openFileDescriptor(uri, "r") }.getOrNull()
            if (directPfd != null) {
                var renderer: PdfRenderer? = null
                try {
                    renderer = PdfRenderer(directPfd)
                    val count = renderer.pageCount
                    if (count <= 0) throw IllegalStateException("This PDF contains zero readable pages.")
                    if (!kotlinx.coroutines.currentCoroutineContext()[kotlinx.coroutines.Job]!!.isActive) {
                        throw CancellationException("PDF open cancelled")
                    }
                    return@withContext NativePdfSession(
                        pfd = directPfd,
                        renderer = renderer,
                        documentTitle = title,
                        pageCount = count
                    )
                } catch (c: CancellationException) {
                    runCatching { renderer?.close() }
                    runCatching { directPfd.close() }
                    throw c
                } catch (_: Throwable) {
                    runCatching { renderer?.close() }
                    runCatching { directPfd.close() }
                }
            }

            // Fallback: copy bounded content stream into a seekable cache file
            val tmpFile = java.io.File.createTempFile("scientifica-pdf-", ".pdf", context.cacheDir)
            var filePfd: ParcelFileDescriptor? = null
            var renderer: PdfRenderer? = null
            try {
                context.contentResolver.openInputStream(uri)?.use { input ->
                    tmpFile.outputStream().use { out ->
                        val buf = ByteArray(32 * 1024)
                        var total = 0L
                        while (true) {
                            val n = input.read(buf)
                            if (n <= 0) break
                            total += n
                            if (total > 128L * 1024L * 1024L) {
                                throw IllegalStateException("PDF exceeds 128 MB mobile memory safety cap.")
                            }
                            out.write(buf, 0, n)
                        }
                    }
                } ?: throw IllegalStateException("Unable to read PDF content stream.")
                filePfd = ParcelFileDescriptor.open(tmpFile, ParcelFileDescriptor.MODE_READ_ONLY)
                renderer = PdfRenderer(filePfd)
                val count = renderer.pageCount
                if (count <= 0) throw IllegalStateException("This PDF contains zero readable pages.")
                NativePdfSession(
                    pfd = filePfd,
                    renderer = renderer,
                    documentTitle = title,
                    pageCount = count,
                    tempCacheFile = tmpFile
                )
            } catch (t: Throwable) {
                runCatching { renderer?.close() }
                runCatching { filePfd?.close() }
                runCatching { tmpFile.delete() }
                throw t
            }
        }

        private fun resolveDisplayName(context: Context, uri: Uri): String {
            runCatching {
                context.contentResolver.query(
                    uri,
                    arrayOf(OpenableColumns.DISPLAY_NAME),
                    null,
                    null,
                    null
                )?.use { cursor ->
                    val nameIndex = cursor.getColumnIndex(OpenableColumns.DISPLAY_NAME)
                    if (nameIndex >= 0 && cursor.moveToFirst()) {
                        val name = cursor.getString(nameIndex)
                        if (!name.isNullOrBlank()) return name
                    }
                }
            }
            return uri.lastPathSegment?.substringAfterLast('/')?.ifBlank { null } ?: "Scientific Paper.pdf"
        }
    }
}

/**
 * Hoisted state holder for the Native PDF Reader so switching top-level tabs preserves
 * the open document, page position, pinned reference figure, reading comfort mode, and notes ledger.
 */
@Stable
class PdfReaderStateHolder {
    var activeUri by mutableStateOf<Uri?>(null)
        private set
    var documentTitle by mutableStateOf("")
        private set
    var pageCount by mutableIntStateOf(0)
        private set
    var currentPageIndex by mutableIntStateOf(0)
        private set
    var pinnedPageIndex by mutableStateOf<Int?>(null)
        private set
    var isPinnedExpanded by mutableStateOf(false)
        private set
    var readingMode by mutableStateOf(PdfReadingMode.CRISP_PAPER)
        private set
    var zoomScale by mutableFloatStateOf(1.0f)
        private set
    var panOffset by mutableStateOf(Offset.Zero)
        private set
    var currentPageBitmap by mutableStateOf<ImageBitmap?>(null)
        private set
    var pinnedPageBitmap by mutableStateOf<ImageBitmap?>(null)
        private set
    var isOpeningDocument by mutableStateOf(false)
        private set
    var isRenderingPage by mutableStateOf(false)
        private set
    var errorMessage by mutableStateOf<String?>(null)
        private set
    var ledger by mutableStateOf(PdfAnnotationLedger(documentTitle = "", pageCount = 0))
        private set

    private var session: NativePdfSession? = null
    private var openJob: Job? = null
    private var pageRenderJob: Job? = null
    private var pinnedRenderJob: Job? = null
    private var lastViewportWidthPx: Int = 1080

    val hasOpenDocument: Boolean
        get() = session != null && pageCount > 0

    fun openDocument(context: Context, uri: Uri, scope: CoroutineScope) {
        openJob?.cancel()
        pageRenderJob?.cancel()
        pinnedRenderJob?.cancel()

        runCatching {
            context.contentResolver.takePersistableUriPermission(
                uri,
                Intent.FLAG_GRANT_READ_URI_PERMISSION
            )
        }

        val previousSession = session
        session = null
        previousSession?.closeAsync()

        isOpeningDocument = true
        errorMessage = null
        currentPageBitmap = null
        pinnedPageBitmap = null

        openJob = scope.launch {
            try {
                val opened = NativePdfSession.open(context.applicationContext, uri)
                session = opened
                activeUri = uri
                documentTitle = opened.documentTitle
                pageCount = opened.pageCount
                currentPageIndex = 0
                pinnedPageIndex = null
                isPinnedExpanded = false
                zoomScale = 1.0f
                panOffset = Offset.Zero
                ledger = PdfAnnotationLedger(
                    documentTitle = opened.documentTitle,
                    pageCount = opened.pageCount
                )
                isOpeningDocument = false
                renderCurrentPage(lastViewportWidthPx, scope)
            } catch (e: CancellationException) {
                throw e
            } catch (e: Exception) {
                isOpeningDocument = false
                pageCount = 0
                activeUri = null
                documentTitle = ""
                errorMessage = e.message ?: "Could not open the selected PDF file."
            }
        }
    }

    fun onViewportWidthChanged(viewportWidthPx: Int, scope: CoroutineScope) {
        val safeWidth = viewportWidthPx.coerceAtLeast(360)
        if (currentPageBitmap != null && abs(safeWidth - lastViewportWidthPx) <= 16) {
            return
        }
        renderCurrentPage(safeWidth, scope)
    }

    fun renderCurrentPage(viewportWidthPx: Int, scope: CoroutineScope) {
        val activeSession = session ?: return
        val safeWidth = viewportWidthPx.coerceAtLeast(360)
        lastViewportWidthPx = safeWidth
        val targetIndex = PdfViewportMath.clampPageIndex(currentPageIndex, activeSession.pageCount)

        pageRenderJob?.cancel()
        isRenderingPage = true
        pageRenderJob = scope.launch {
            try {
                val bmp = activeSession.renderPage(
                    pageIndex = targetIndex,
                    viewportWidthPx = safeWidth,
                    highDpiMultiplier = PdfViewportMath.DEFAULT_HIGH_DPI_MULTIPLIER
                )
                if (session === activeSession && currentPageIndex == targetIndex) {
                    currentPageBitmap = bmp
                    errorMessage = null
                }
            } catch (e: CancellationException) {
                throw e
            } catch (oom: OutOfMemoryError) {
                errorMessage = "Page ${targetIndex + 1} exceeded graphics memory budget; try lower zoom."
            } catch (t: Throwable) {
                errorMessage = t.message ?: "Unable to render page ${targetIndex + 1}."
            } finally {
                if (session === activeSession) {
                    isRenderingPage = false
                }
            }
        }
    }

    fun navigateToPage(targetIndex: Int, scope: CoroutineScope) {
        if (pageCount <= 0) return
        val clamped = PdfViewportMath.clampPageIndex(targetIndex, pageCount)
        if (clamped == currentPageIndex && currentPageBitmap != null) return
        currentPageIndex = clamped
        panOffset = Offset.Zero
        renderCurrentPage(lastViewportWidthPx, scope)
    }

    fun nextPage(scope: CoroutineScope) = navigateToPage(currentPageIndex + 1, scope)
    fun previousPage(scope: CoroutineScope) = navigateToPage(currentPageIndex - 1, scope)

    fun togglePinCurrentPage(scope: CoroutineScope) {
        val activeSession = session ?: return
        if (pinnedPageIndex == currentPageIndex) {
            unpinPage()
            return
        }
        val pinIdx = currentPageIndex
        pinnedPageIndex = pinIdx
        isPinnedExpanded = false
        pinnedRenderJob?.cancel()
        pinnedRenderJob = scope.launch {
            try {
                val bmp = activeSession.renderPage(
                    pageIndex = pinIdx,
                    viewportWidthPx = lastViewportWidthPx.coerceAtLeast(480),
                    highDpiMultiplier = 1.5f,
                    maxDimensionPx = 2048
                )
                if (session === activeSession && pinnedPageIndex == pinIdx) {
                    pinnedPageBitmap = bmp
                }
            } catch (e: CancellationException) {
                throw e
            }
        }
    }

    fun togglePinnedExpanded() {
        if (pinnedPageIndex != null) {
            isPinnedExpanded = !isPinnedExpanded
        }
    }

    fun unpinPage() {
        pinnedRenderJob?.cancel()
        pinnedPageIndex = null
        isPinnedExpanded = false
        pinnedPageBitmap = null
    }

    fun updateReadingMode(mode: PdfReadingMode) {
        readingMode = mode
    }

    fun setZoomPreset(scale: Float) {
        val clamped = PdfViewportMath.clampZoom(scale)
        zoomScale = clamped
        if (clamped <= 1.001f) {
            panOffset = Offset.Zero
        }
    }

    fun applyTransformGesture(
        panDelta: Offset,
        zoomFactor: Float,
        viewportWidth: Float,
        viewportHeight: Float
    ) {
        val nextScale = PdfViewportMath.clampZoom(zoomScale * zoomFactor)
        zoomScale = nextScale
        val (clampedX, clampedY) = PdfViewportMath.clampPanOffset(
            offsetX = panOffset.x + panDelta.x,
            offsetY = panOffset.y + panDelta.y,
            scale = nextScale,
            viewportWidth = viewportWidth,
            viewportHeight = viewportHeight
        )
        panOffset = Offset(clampedX, clampedY)
    }

    fun toggleDoubleTapZoom() {
        if (zoomScale > 1.15f) {
            setZoomPreset(1.0f)
        } else {
            setZoomPreset(1.75f)
        }
    }

    fun addNote(color: PdfAnnotationColor, note: String, excerpt: String) {
        val clean = note.trim()
        if (clean.isEmpty() || pageCount <= 0) return
        ledger = ledger.addAnnotation(
            pageNumber = currentPageIndex + 1,
            color = color,
            note = clean,
            excerpt = excerpt.trim()
        )
    }

    fun removeNote(id: String) {
        ledger = ledger.removeAnnotation(id)
    }

    suspend fun exportBurnedAndRedactedPdf(
        markups: List<PdfProMarkup>,
        signatureStrokesByPage: Map<Int, List<List<PdfNormPoint>>>
    ): ByteArray {
        val activeSession = session ?: error("No open PDF session.")
        return activeSession.exportBurnedPdfBytes(markups, signatureStrokesByPage)
    }

    suspend fun exportCurrentPagePng(targetWidthPx: Int = 2100): ByteArray {
        val activeSession = session ?: error("No open PDF session.")
        return activeSession.exportPagePngBytes(currentPageIndex, targetWidthPx)
    }

    fun closeSession() {
        openJob?.cancel()
        pageRenderJob?.cancel()
        pinnedRenderJob?.cancel()
        val toClose = session
        session = null
        currentPageBitmap = null
        pinnedPageBitmap = null
        toClose?.closeAsync()
    }
}

/**
 * Native Android Scientific PDF Reader built on [PdfRenderer] + Jetpack Compose Material 3.
 */
@OptIn(ExperimentalMaterial3Api::class)
@Composable
fun NativePdfReaderScreen(
    modifier: Modifier = Modifier,
    state: PdfReaderStateHolder = remember { PdfReaderStateHolder() },
    manageLifecycle: Boolean = true
) {
    val context = LocalContext.current
    val scope = rememberCoroutineScope()

    var showNotesSheet by remember { mutableStateOf(false) }
    var showProToolsSheet by remember { mutableStateOf(false) }
    var showMarkupStrip by remember { mutableStateOf(false) }
    var showSearchBar by remember { mutableStateOf(false) }
    var searchQuery by remember { mutableStateOf("") }
    var extractedPages by remember { mutableStateOf<List<Pair<Int, String>>>(emptyList()) }
    var auditReport by remember { mutableStateOf<PdfBinaryProEngine.PdfAuditReport?>(null) }
    var showAuditDialog by remember { mutableStateOf(false) }
    var showPreflightDialog by remember { mutableStateOf(false) }
    var preflightProfile by remember { mutableStateOf("ieee") }
    var preflightReport by remember { mutableStateOf<PdfBinaryProEngine.PdfPreflightReport?>(null) }
    var showFormsDialog by remember { mutableStateOf(false) }
    var acroFormFields by remember { mutableStateOf<List<PdfBinaryProEngine.PdfAcroFormField>>(emptyList()) }
    var showOrganizeDialog by remember { mutableStateOf(false) }
    var diffResults by remember { mutableStateOf<List<PdfPageTextDiff>>(emptyList()) }
    var diffComparedName by remember { mutableStateOf("") }
    var showDiffDialog by remember { mutableStateOf(false) }
    var showSignDialog by remember { mutableStateOf(false) }
    var showJumpDialog by remember { mutableStateOf(false) }
    var showReadingModeMenu by remember { mutableStateOf(false) }
    var notesFilterPageOnly by remember { mutableStateOf(false) }
    var pendingSaveBytes by remember { mutableStateOf<ByteArray?>(null) }
    var pendingPngBytes by remember { mutableStateOf<ByteArray?>(null) }
    var proBanner by remember { mutableStateOf<String?>(null) }

    LaunchedEffect(state.activeUri) {
        val uri = state.activeUri
        if (uri == null) {
            extractedPages = emptyList()
            auditReport = null
        } else {
            withContext(Dispatchers.IO) {
                runCatching {
                    val bytes = readUriBytesBounded(context, uri) ?: return@runCatching
                    val pages = PdfBinaryProEngine.extractPagesText(bytes)
                    val audit = PdfBinaryProEngine.auditPdfBytes(bytes)
                    withContext(Dispatchers.Main) {
                        extractedPages = pages
                        auditReport = audit
                    }
                }
            }
        }
    }

    // Interactive On-Page Markup & Configurable Document Tools state
    var activeTool by remember { mutableStateOf("pan") } // pan | ink | box | redact | stamp
    var activeMarkupColor by remember { mutableStateOf(PdfAnnotationColor.RED) }
    val pageMarkups = remember { mutableStateListOf<PdfProMarkup>() }
    val pageSignatures = remember { mutableStateMapOf<Int, MutableList<List<PdfNormPoint>>>() }

    // Clear on-page markups & signatures when switching to a different PDF document
    LaunchedEffect(state.activeUri) {
        pageMarkups.clear()
        pageSignatures.clear()
    }
    var customWatermarkText by remember { mutableStateOf("CONFIDENTIAL - DRAFT") }
    var customBatesPrefix by remember { mutableStateOf("STUDY-") }
    var customCropPct by remember { mutableFloatStateOf(6f) }

    DisposableEffect(state, manageLifecycle) {
        onDispose {
            if (manageLifecycle) {
                state.closeSession()
            }
        }
    }

    val openPdfLauncher = rememberLauncherForActivityResult(
        contract = ActivityResultContracts.OpenDocument()
    ) { uri: Uri? ->
        if (uri != null) {
            state.openDocument(context, uri, scope)
        }
    }

    val savePdfLauncher = rememberLauncherForActivityResult(
        contract = ActivityResultContracts.CreateDocument("application/pdf")
    ) { uri: Uri? ->
        val payload = pendingSaveBytes
        pendingSaveBytes = null
        if (uri != null && payload != null) {
            scope.launch(Dispatchers.IO) {
                runCatching {
                    context.contentResolver.openOutputStream(uri)?.use { it.write(payload) }
                }.onSuccess {
                    withContext(Dispatchers.Main) {
                        proBanner = "Saved PDF (${payload.size / 1024} KB) locally."
                    }
                }.onFailure { err ->
                    withContext(Dispatchers.Main) {
                        proBanner = "Save failed: ${err.message}"
                    }
                }
            }
        }
    }

    val mergePdfLauncher = rememberLauncherForActivityResult(
        contract = ActivityResultContracts.OpenDocument()
    ) { extraUri: Uri? ->
        val srcUri = state.activeUri
        if (extraUri != null && srcUri != null) {
            scope.launch(Dispatchers.IO) {
                runCatching {
                    val a = readUriBytesBounded(context, srcUri) ?: error("Read base PDF failed")
                    val b = readUriBytesBounded(context, extraUri) ?: error("Read second PDF failed")
                    PdfBinaryProEngine.mergePdfs(listOf(a, b))
                }.onSuccess { merged ->
                    withContext(Dispatchers.Main) {
                        val stem = state.documentTitle.removeSuffix(".pdf").ifBlank { "paper" }
                        pendingSaveBytes = merged
                        savePdfLauncher.launch("${stem}-merged.pdf")
                    }
                }.onFailure { err ->
                    withContext(Dispatchers.Main) { proBanner = "Merge failed: ${err.message}" }
                }
            }
        }
    }

    val savePngLauncher = rememberLauncherForActivityResult(
        contract = ActivityResultContracts.CreateDocument("image/png")
    ) { uri: Uri? ->
        val payload = pendingPngBytes
        pendingPngBytes = null
        if (uri != null && payload != null) {
            scope.launch(Dispatchers.IO) {
                runCatching { context.contentResolver.openOutputStream(uri)?.use { it.write(payload) } }
                    .onSuccess { withContext(Dispatchers.Main) { proBanner = "Saved 300-DPI PNG (${payload.size / 1024} KB)." } }
                    .onFailure { err -> withContext(Dispatchers.Main) { proBanner = "PNG save failed: ${err.message}" } }
            }
        }
    }

    val comparePdfLauncher = rememberLauncherForActivityResult(
        contract = ActivityResultContracts.OpenDocument()
    ) { v2Uri: Uri? ->
        val v1Uri = state.activeUri
        if (v2Uri != null && v1Uri != null) {
            scope.launch(Dispatchers.IO) {
                runCatching {
                    val b1 = readUriBytesBounded(context, v1Uri) ?: error("Read v1 failed")
                    val b2 = readUriBytesBounded(context, v2Uri) ?: error("Read v2 failed")
                    PdfBinaryProEngine.diffPdfBytes(b1, b2)
                }.onSuccess { diffs ->
                    withContext(Dispatchers.Main) {
                        diffResults = diffs
                        diffComparedName = v2Uri.lastPathSegment?.substringAfterLast('/') ?: "revised.pdf"
                        showDiffDialog = true
                    }
                }.onFailure { err ->
                    withContext(Dispatchers.Main) { proBanner = "PDF diff failed: ${err.message}" }
                }
            }
        }
    }

    val importXfdfLauncher = rememberLauncherForActivityResult(
        contract = ActivityResultContracts.OpenDocument()
    ) { xfdfUri: Uri? ->
        if (xfdfUri != null) {
            scope.launch(Dispatchers.IO) {
                runCatching {
                    val xml = context.contentResolver.openInputStream(xfdfUri)?.bufferedReader()?.use { it.readText() } ?: ""
                    PdfProExporters.importXfdf(xml)
                }.onSuccess { imported ->
                    withContext(Dispatchers.Main) {
                        pageMarkups.addAll(imported)
                        proBanner = "Imported ${imported.size} XFDF annotation(s)."
                    }
                }.onFailure { err ->
                    withContext(Dispatchers.Main) { proBanner = "XFDF import error: ${err.message}" }
                }
            }
        }
    }

    fun runAndroidPdfProAction(action: String) {
        val srcUri = state.activeUri ?: return
        val stem = state.documentTitle.removeSuffix(".pdf").ifBlank { "paper" }
        scope.launch(Dispatchers.IO) {
            runCatching {
                val srcBytes = readUriBytesBounded(context, srcUri)
                    ?: error("Could not read active PDF bytes.")
                when (action) {
                    "rotate" -> "${stem}-rotated.pdf" to PdfBinaryProEngine.rotatePages(srcBytes, "${state.currentPageIndex + 1}", 90)
                    "blankCover" -> {
                        val ops = listOf(PdfPageRemapOp(0, 0)) + (1..state.pageCount.coerceAtLeast(1)).map { PdfPageRemapOp(it, 0) }
                        "${stem}-with-cover.pdf" to PdfBinaryProEngine.organizePages(srcBytes, ops)
                    }
                    "watermark" -> "${stem}-watermarked.pdf" to PdfBinaryProEngine.applyWatermark(srcBytes, customWatermarkText.ifBlank { "DRAFT" })
                    "bates" -> "${stem}-bates.pdf" to PdfBinaryProEngine.applyBates(srcBytes, prefix = customBatesPrefix, start = 1, digits = 4)
                    "crop" -> "${stem}-cropped.pdf" to PdfBinaryProEngine.cropMargins(srcBytes, customCropPct.toDouble(), customCropPct.toDouble(), customCropPct.toDouble(), customCropPct.toDouble(), "all")
                    "blind" -> "${stem}-blinded.pdf" to PdfBinaryProEngine.stripMetadataDoubleBlind(srcBytes)
                    "optimize" -> {
                        val (optBytes, sum) = PdfBinaryProEngine.optimizePdf(srcBytes, stripMetadata = false)
                        withContext(Dispatchers.Main) {
                            proBanner = "Optimized: ${sum.originalBytes / 1024} KB → ${sum.optimizedBytes / 1024} KB (saved ${"%.1f".format(sum.savedPercent)}%, ${sum.compressedStreams} stream(s))."
                        }
                        "${stem}-optimized.pdf" to optBytes
                    }
                    "embedOutlines" -> {
                        val entries = state.ledger.sortedAnnotations().map { a ->
                            PdfBinaryProEngine.PdfOutlineEntry(a.note.ifBlank { a.excerpt }.take(48).ifBlank { "Page ${a.pageNumber}" }, a.pageNumber)
                        }.ifEmpty { listOf(PdfBinaryProEngine.PdfOutlineEntry("Page ${state.currentPageIndex + 1}", state.currentPageIndex + 1)) }
                        "${stem}-outlined.pdf" to PdfBinaryProEngine.embedOutlines(srcBytes, entries)
                    }
                    "autoToc" -> {
                        val (outBytes, headings) = PdfBinaryProEngine.autoTocPdf(srcBytes)
                        withContext(Dispatchers.Main) {
                            proBanner = "Auto-detected & embedded ${headings.size} heading(s) into PDF /Outlines TOC."
                        }
                        "${stem}-auto-toc.pdf" to outBytes
                    }
                    "burnExport" -> "${stem}-annotated-redacted.pdf" to state.exportBurnedAndRedactedPdf(pageMarkups.toList(), pageSignatures.mapValues { it.value.toList() })
                    else -> error("Unknown action")
                }
            }.onSuccess { (suggestedName, outBytes) ->
                withContext(Dispatchers.Main) {
                    showProToolsSheet = false
                    pendingSaveBytes = outBytes
                    savePdfLauncher.launch(suggestedName)
                }
            }.onFailure { err ->
                withContext(Dispatchers.Main) {
                    showProToolsSheet = false
                    proBanner = "PDF Pro error: ${err.message}"
                }
            }
        }
    }

    fun shareXfdfOrReferee(isXfdf: Boolean) {
        val marks = state.ledger.sortedAnnotations().map { a ->
            PdfProMarkup(
                id = a.id,
                kind = PdfMarkupKind.NOTE,
                page = a.pageNumber,
                color = a.color,
                quote = a.excerpt,
                text = a.note
            )
        }
        val content = if (isXfdf) {
            PdfProExporters.exportXfdf(marks, state.documentTitle.ifBlank { "paper.pdf" })
        } else {
            PdfProExporters.exportRefereeSummaryMarkdown(state.documentTitle, "scientifica", marks)
        }
        val sendIntent = Intent(Intent.ACTION_SEND).apply {
            type = if (isXfdf) "application/xml" else "text/markdown"
            putExtra(Intent.EXTRA_SUBJECT, if (isXfdf) "Scientifica XFDF — ${state.documentTitle}" else "Referee Summary — ${state.documentTitle}")
            putExtra(Intent.EXTRA_TEXT, content)
        }
        showProToolsSheet = false
        context.startActivity(Intent.createChooser(sendIntent, if (isXfdf) "Export Adobe XFDF" else "Export Referee Summary"))
    }

    fun launchPicker() {
        openPdfLauncher.launch(arrayOf("application/pdf"))
    }

    fun shareMarkdownNotes() {
        val markdown = state.ledger.exportMarkdown()
        val sendIntent = Intent(Intent.ACTION_SEND).apply {
            type = "text/markdown"
            putExtra(Intent.EXTRA_SUBJECT, "Scientifica Notes — ${state.documentTitle}")
            putExtra(Intent.EXTRA_TEXT, markdown)
        }
        val chooser = Intent.createChooser(sendIntent, "Export Scientific Notes (Markdown)")
        context.startActivity(chooser)
    }

    Column(modifier = modifier.fillMaxSize()) {
        if (!state.hasOpenDocument && !state.isOpeningDocument) {
            PdfEmptyState(
                errorMessage = state.errorMessage,
                onOpenPdf = ::launchPicker,
                modifier = Modifier.fillMaxSize()
            )
        } else if (state.isOpeningDocument) {
            Box(
                modifier = Modifier.fillMaxSize(),
                contentAlignment = Alignment.Center
            ) {
                Column(
                    horizontalAlignment = Alignment.CenterHorizontally,
                    verticalArrangement = Arrangement.spacedBy(12.dp)
                ) {
                    CircularProgressIndicator(color = ReaderTeal)
                    Text(
                        text = "Opening PDF with native PdfRenderer…",
                        style = MaterialTheme.typography.bodyMedium
                    )
                }
            }
        } else {
            // 1. Reader Utility Bar
            ReaderHeaderStrip(
                title = state.documentTitle,
                currentPageOneBased = state.currentPageIndex + 1,
                pageCount = state.pageCount,
                isCurrentPagePinned = state.pinnedPageIndex == state.currentPageIndex,
                hasPinnedPage = state.pinnedPageIndex != null,
                readingMode = state.readingMode,
                annotationCount = state.ledger.annotations.size,
                showReadingModeMenu = showReadingModeMenu,
                onToggleReadingModeMenu = { showReadingModeMenu = it },
                onSelectReadingMode = {
                    state.updateReadingMode(it)
                    showReadingModeMenu = false
                },
                onOpenAnotherPdf = ::launchPicker,
                onToggleSearch = { showSearchBar = !showSearchBar },
                isSearchOpen = showSearchBar,
                onOpenAudit = { showAuditDialog = true },
                auditAlertCount = (auditReport?.decisionErrors ?: 0) + (auditReport?.blindLeaks?.size ?: 0) + (auditReport?.metadataLeaks?.size ?: 0),
                onToggleMarkupStrip = { showMarkupStrip = !showMarkupStrip },
                isMarkupStripOpen = showMarkupStrip,
                onOpenProTools = { showProToolsSheet = true },
                onTogglePin = { state.togglePinCurrentPage(scope) },
                onOpenNotes = {
                    notesFilterPageOnly = false
                    showNotesSheet = true
                }
            )

            AnimatedVisibility(visible = showSearchBar) {
                val matchedPages = remember(searchQuery, extractedPages) {
                    val q = searchQuery.trim().lowercase()
                    if (q.length < 2) emptyList()
                    else extractedPages.filter { (_, txt) -> txt.lowercase().contains(q) }.map { it.first }
                }
                Surface(color = MaterialTheme.colorScheme.surfaceVariant.copy(alpha = 0.75f), modifier = Modifier.fillMaxWidth()) {
                    Column(modifier = Modifier.fillMaxWidth().padding(horizontal = 10.dp, vertical = 6.dp), verticalArrangement = Arrangement.spacedBy(6.dp)) {
                        OutlinedTextField(
                            value = searchQuery,
                            onValueChange = { searchQuery = it },
                            placeholder = { Text("Search full PDF text (${extractedPages.size} pp. indexed)…") },
                            singleLine = true,
                            trailingIcon = {
                                if (searchQuery.isNotEmpty()) {
                                    IconButton(onClick = { searchQuery = "" }) { Icon(Icons.Default.Close, contentDescription = "Clear search") }
                                }
                            },
                            modifier = Modifier.fillMaxWidth()
                        )
                        if (searchQuery.trim().length >= 2) {
                            Row(
                                modifier = Modifier.fillMaxWidth().horizontalScroll(rememberScrollState()),
                                horizontalArrangement = Arrangement.spacedBy(6.dp),
                                verticalAlignment = Alignment.CenterVertically
                            ) {
                                Text(
                                    if (matchedPages.isEmpty()) "0 matches" else "${matchedPages.size} page(s):",
                                    style = MaterialTheme.typography.labelSmall,
                                    color = MaterialTheme.colorScheme.onSurfaceVariant
                                )
                                matchedPages.forEach { pNum ->
                                    AssistChip(
                                        onClick = { state.navigateToPage(pNum - 1, scope) },
                                        label = { Text("p.$pNum", style = MaterialTheme.typography.labelSmall) }
                                    )
                                }
                            }
                        }
                    }
                }
            }

            AnimatedVisibility(visible = showMarkupStrip) {
                Surface(color = MaterialTheme.colorScheme.surfaceVariant.copy(alpha = 0.65f), modifier = Modifier.fillMaxWidth()) {
                    Row(
                        modifier = Modifier
                            .fillMaxWidth()
                            .horizontalScroll(rememberScrollState())
                            .padding(horizontal = 8.dp, vertical = 6.dp),
                        horizontalArrangement = Arrangement.spacedBy(6.dp),
                        verticalAlignment = Alignment.CenterVertically
                    ) {
                        listOf("pan" to "Pan", "ink" to "Ink", "box" to "Box", "redact" to "Redact", "stamp" to "Stamp").forEach { (id, lbl) ->
                            FilterChip(
                                selected = activeTool == id,
                                onClick = { activeTool = id },
                                label = { Text(lbl, style = MaterialTheme.typography.labelSmall) }
                            )
                        }
                        AssistChip(onClick = { showSignDialog = true }, label = { Text("Sign", style = MaterialTheme.typography.labelSmall) })
                        AssistChip(
                            onClick = { if (pageMarkups.isNotEmpty()) pageMarkups.removeAt(pageMarkups.lastIndex) },
                            enabled = pageMarkups.isNotEmpty(),
                            label = { Text("Undo (${pageMarkups.size})", style = MaterialTheme.typography.labelSmall) }
                        )
                        AssistChip(
                            onClick = { runAndroidPdfProAction("burnExport") },
                            label = { Text("Burn PDF", style = MaterialTheme.typography.labelSmall) }
                        )
                    }
                }
            }

            if (!proBanner.isNullOrBlank()) {
                Surface(color = ReaderTeal.copy(alpha = 0.12f), modifier = Modifier.fillMaxWidth()) {
                    Row(
                        modifier = Modifier.fillMaxWidth().padding(horizontal = 12.dp, vertical = 6.dp),
                        verticalAlignment = Alignment.CenterVertically,
                        horizontalArrangement = Arrangement.SpaceBetween
                    ) {
                        Text(proBanner ?: "", style = MaterialTheme.typography.labelMedium, modifier = Modifier.weight(1f))
                        IconButton(onClick = { proBanner = null }, modifier = Modifier.size(28.dp)) {
                            Icon(Icons.Default.Close, contentDescription = "Dismiss status", modifier = Modifier.size(16.dp))
                        }
                    }
                }
            }

            HorizontalDivider()

            // 2. Collapsible / Expandable Pin Page Peek Reference Strip
            AnimatedVisibility(visible = state.pinnedPageIndex != null) {
                val pinnedIdx = state.pinnedPageIndex
                if (pinnedIdx != null) {
                    PinnedReferencePeekStrip(
                        pinnedPageOneBased = pinnedIdx + 1,
                        currentPageOneBased = state.currentPageIndex + 1,
                        pinnedBitmap = state.pinnedPageBitmap,
                        isExpanded = state.isPinnedExpanded,
                        readingMode = state.readingMode,
                        onToggleExpand = { state.togglePinnedExpanded() },
                        onJumpToPinned = { state.navigateToPage(pinnedIdx, scope) },
                        onUnpin = { state.unpinPage() }
                    )
                }
            }

            // 3. High-DPI Pinch-to-Zoom & Pan PDF Page Viewport
            val currentPageNotes = remember(state.ledger, state.currentPageIndex) {
                state.ledger.annotationsForPage(state.currentPageIndex + 1)
            }
            PdfPageViewport(
                bitmap = state.currentPageBitmap,
                isRendering = state.isRenderingPage,
                readingMode = state.readingMode,
                zoomScale = state.zoomScale,
                panOffset = state.panOffset,
                currentPageOneBased = state.currentPageIndex + 1,
                pageAnnotations = currentPageNotes,
                activeTool = activeTool,
                activeMarkupColor = activeMarkupColor,
                pageMarkups = pageMarkups.filter { it.page == state.currentPageIndex + 1 },
                pageSignatures = pageSignatures[state.currentPageIndex + 1].orEmpty(),
                onAddMarkup = { pageMarkups.add(it) },
                onViewportWidthMeasured = { widthPx ->
                    state.onViewportWidthChanged(widthPx, scope)
                },
                onTransformGesture = { pan, zoom, vpW, vpH ->
                    state.applyTransformGesture(pan, zoom, vpW, vpH)
                },
                onDoubleTap = { state.toggleDoubleTapZoom() },
                onOpenCurrentPageNotes = {
                    notesFilterPageOnly = true
                    showNotesSheet = true
                },
                modifier = Modifier.weight(1f).fillMaxWidth()
            )

            HorizontalDivider()

            // 4. Thumb-Zone Page Navigation, Zoom Presets & Quick Note Dock
            ReaderBottomDock(
                currentPageIndex = state.currentPageIndex,
                pageCount = state.pageCount,
                zoomScale = state.zoomScale,
                onPreviousPage = { state.previousPage(scope) },
                onNextPage = { state.nextPage(scope) },
                onClickPageChip = { showJumpDialog = true },
                onSelectZoomPreset = { state.setZoomPreset(it) },
                onQuickAddNote = {
                    notesFilterPageOnly = true
                    showNotesSheet = true
                }
            )
        }
    }

    if (showJumpDialog && state.pageCount > 0) {
        JumpToPageDialog(
            currentPageOneBased = state.currentPageIndex + 1,
            pageCount = state.pageCount,
            onDismiss = { showJumpDialog = false },
            onJump = { pageOneBased ->
                showJumpDialog = false
                state.navigateToPage(pageOneBased - 1, scope)
            }
        )
    }

    if (showNotesSheet && state.hasOpenDocument) {
        ScientificNotesLedgerSheet(
            ledger = state.ledger,
            currentPageOneBased = state.currentPageIndex + 1,
            initialFilterCurrentPageOnly = notesFilterPageOnly,
            onDismiss = { showNotesSheet = false },
            onAddNote = { color, note, excerpt ->
                state.addNote(color = color, note = note, excerpt = excerpt)
            },
            onDeleteNote = { id -> state.removeNote(id) },
            onJumpToPage = { pageOneBased ->
                showNotesSheet = false
                state.navigateToPage(pageOneBased - 1, scope)
            },
            onExportMarkdown = ::shareMarkdownNotes
        )
    }

    if (showProToolsSheet && state.hasOpenDocument) {
        ModalBottomSheet(onDismissRequest = { showProToolsSheet = false }) {
            Column(
                modifier = Modifier
                    .fillMaxWidth()
                    .verticalScroll(rememberScrollState())
                    .padding(horizontal = 16.dp, vertical = 8.dp),
                verticalArrangement = Arrangement.spacedBy(8.dp)
            ) {
                Text("PDF Pro Document Engineering (100% Local)", style = MaterialTheme.typography.titleMedium, fontWeight = FontWeight.SemiBold)
                Text(
                    "Pure-Kotlin ISO 32000 PDF 1.5+ & Android PdfDocument forensic redaction — zero cloud uploads.",
                    style = MaterialTheme.typography.bodySmall,
                    color = MaterialTheme.colorScheme.onSurfaceVariant
                )
                HorizontalDivider()
                OutlinedTextField(
                    value = customWatermarkText,
                    onValueChange = { customWatermarkText = it },
                    label = { Text("Watermark text") },
                    singleLine = true,
                    modifier = Modifier.fillMaxWidth()
                )
                Row(modifier = Modifier.fillMaxWidth(), horizontalArrangement = Arrangement.spacedBy(8.dp)) {
                    OutlinedTextField(
                        value = customBatesPrefix,
                        onValueChange = { customBatesPrefix = it },
                        label = { Text("Bates prefix") },
                        singleLine = true,
                        modifier = Modifier.weight(1f)
                    )
                    Column(modifier = Modifier.weight(1f)) {
                        Text("Crop margin: ${customCropPct.toInt()}%", style = MaterialTheme.typography.labelSmall)
                        Slider(value = customCropPct, onValueChange = { customCropPct = it }, valueRange = 0f..20f)
                    }
                }
                Row(modifier = Modifier.fillMaxWidth(), horizontalArrangement = Arrangement.spacedBy(8.dp)) {
                    Button(
                        onClick = { showProToolsSheet = false; showOrganizeDialog = true },
                        modifier = Modifier.weight(1f)
                    ) { Text("Organize Pages…") }
                    Button(
                        onClick = { showProToolsSheet = false; showAuditDialog = true },
                        modifier = Modifier.weight(1f)
                    ) { Text("In-PDF Audit") }
                }
                Row(modifier = Modifier.fillMaxWidth(), horizontalArrangement = Arrangement.spacedBy(8.dp)) {
                    OutlinedButton(
                        onClick = {
                            showProToolsSheet = false
                            val srcUri = state.activeUri ?: return@OutlinedButton
                            scope.launch(Dispatchers.IO) {
                                runCatching {
                                    val b = readUriBytesBounded(context, srcUri) ?: error("Read failed")
                                    PdfBinaryProEngine.preflightPdf(b, preflightProfile)
                                }.onSuccess { rep ->
                                    withContext(Dispatchers.Main) { preflightReport = rep; showPreflightDialog = true }
                                }.onFailure { err -> withContext(Dispatchers.Main) { proBanner = "Preflight error: ${err.message}" } }
                            }
                        },
                        modifier = Modifier.weight(1f)
                    ) { Text("Journal Preflight") }
                    OutlinedButton(
                        onClick = {
                            showProToolsSheet = false
                            val srcUri = state.activeUri ?: return@OutlinedButton
                            scope.launch(Dispatchers.IO) {
                                runCatching {
                                    val b = readUriBytesBounded(context, srcUri) ?: error("Read failed")
                                    PdfBinaryProEngine.inspectAcroFormFields(b)
                                }.onSuccess { f ->
                                    withContext(Dispatchers.Main) { acroFormFields = f; showFormsDialog = true }
                                }.onFailure { err -> withContext(Dispatchers.Main) { proBanner = "Forms inspect error: ${err.message}" } }
                            }
                        },
                        modifier = Modifier.weight(1f)
                    ) { Text("Fill AcroForms") }
                }
                Button(
                    onClick = {
                        showProToolsSheet = false
                        val srcUri = state.activeUri ?: return@Button
                        scope.launch(Dispatchers.IO) {
                            runCatching {
                                val b = readUriBytesBounded(context, srcUri) ?: error("Read failed")
                                val refs = PdfBinaryProEngine.extractReferences(b)
                                val st = PdfBinaryProEngine.computeDocumentStats(b)
                                val obsidianMd = buildString {
                                    appendLine("# ${state.documentTitle} — Citation Graph")
                                    appendLine()
                                    refs.forEachIndexed { idx, r ->
                                        appendLine("- **[[${r.titleGuess.take(72)}]]** (${r.year ?: "n.d."})${r.doi?.let { " · DOI: `$it`" } ?: ""}")
                                    }
                                    appendLine()
                                    appendLine("## BibTeX")
                                    appendLine(PdfBinaryProEngine.exportReferencesBibTeX(refs))
                                }
                                Triple(refs, st, obsidianMd)
                            }.onSuccess { (refs, st, exportPayload) ->
                                withContext(Dispatchers.Main) {
                                    if (refs.isNotEmpty()) {
                                        val cm = context.getSystemService(android.content.Context.CLIPBOARD_SERVICE) as? android.content.ClipboardManager
                                        cm?.setPrimaryClip(android.content.ClipData.newPlainText("Scientifica Citation Graph & BibTeX", exportPayload))
                                    }
                                    proBanner = "Citation Graph: ${refs.size} mentioned articles extracted (${st.doiCount} DOIs · ${st.wordCount} words)${if (refs.isNotEmpty()) " — Obsidian [[wikilinks]] & .bib copied" else ""}"
                                }
                            }.onFailure { err -> withContext(Dispatchers.Main) { proBanner = "Refs/Graph error: ${err.message}" } }
                        }
                    },
                    modifier = Modifier.fillMaxWidth()
                ) { Text("Get Mentioned Articles & Obsidian Graph (.md + .bib)") }
                listOf(
                    "burnExport" to "Burn ${pageMarkups.size} Marks & Forensic Redactions (PdfDocument)",
                    "optimize" to "Optimize & Compress PDF (Flate + Purge Orphans)",
                    "autoToc" to "Auto-Detect Headings → Embed PDF /Outlines TOC",
                    "embedOutlines" to "Save Notes/Pages as PDF /Outlines TOC",
                    "rotate" to "Rotate Page ${state.currentPageIndex + 1} (90° CW)",
                    "blankCover" to "Insert Blank Cover Page",
                    "watermark" to "Apply Watermark (“$customWatermarkText”)",
                    "bates" to "Stamp Sequential Bates (“${customBatesPrefix}0001”)",
                    "crop" to "Crop Margins (${customCropPct.toInt()}% /CropBox Trim)",
                    "blind" to "Double-Blind Metadata Sanitizer (Strip Info & XMP)"
                ).forEach { (key, label) ->
                    OutlinedButton(
                        onClick = { runAndroidPdfProAction(key) },
                        modifier = Modifier.fillMaxWidth()
                    ) {
                        Text(label, modifier = Modifier.fillMaxWidth())
                    }
                }
                Row(modifier = Modifier.fillMaxWidth(), horizontalArrangement = Arrangement.spacedBy(8.dp)) {
                    OutlinedButton(
                        onClick = {
                            showProToolsSheet = false
                            comparePdfLauncher.launch(arrayOf("application/pdf"))
                        },
                        modifier = Modifier.weight(1f)
                    ) { Text("Compare v2 PDF…") }
                    OutlinedButton(
                        onClick = {
                            showProToolsSheet = false
                            val stem = state.documentTitle.removeSuffix(".pdf").ifBlank { "paper" }
                            scope.launch(Dispatchers.IO) {
                                runCatching { state.exportCurrentPagePng(2100) }
                                    .onSuccess { png ->
                                        withContext(Dispatchers.Main) {
                                            pendingPngBytes = png
                                            savePngLauncher.launch("${stem}-p${state.currentPageIndex + 1}-300dpi.png")
                                        }
                                    }
                                    .onFailure { err -> withContext(Dispatchers.Main) { proBanner = "PNG snip error: ${err.message}" } }
                            }
                        },
                        modifier = Modifier.weight(1f)
                    ) { Text("300-DPI PNG Snip") }
                }
                Row(modifier = Modifier.fillMaxWidth(), horizontalArrangement = Arrangement.spacedBy(8.dp)) {
                    OutlinedButton(onClick = { showProToolsSheet = false; mergePdfLauncher.launch(arrayOf("application/pdf")) }, modifier = Modifier.weight(1f)) {
                        Text("Merge PDF…")
                    }
                    OutlinedButton(onClick = { showProToolsSheet = false; importXfdfLauncher.launch(arrayOf("application/xml", "text/xml", "*/*")) }, modifier = Modifier.weight(1f)) {
                        Text("Import .xfdf")
                    }
                }
                Row(modifier = Modifier.fillMaxWidth(), horizontalArrangement = Arrangement.spacedBy(8.dp)) {
                    Button(onClick = { shareXfdfOrReferee(true) }, modifier = Modifier.weight(1f)) {
                        Text("Export .xfdf")
                    }
                    Button(onClick = { shareXfdfOrReferee(false) }, modifier = Modifier.weight(1f)) {
                        Text("Referee .md")
                    }
                }
                Spacer(Modifier.height(16.dp))
            }
        }
    }

    if (showAuditDialog && state.hasOpenDocument) {
        val rep = auditReport
        AlertDialog(
            onDismissRequest = { showAuditDialog = false },
            title = { Text("In-PDF Forensic Audit (${rep?.pageCount ?: state.pageCount} pp.)") },
            text = {
                Column(
                    modifier = Modifier.heightIn(max = 380.dp).verticalScroll(rememberScrollState()),
                    verticalArrangement = Arrangement.spacedBy(8.dp)
                ) {
                    if (rep == null) {
                        Text("Indexing PDF content streams…", style = MaterialTheme.typography.bodySmall)
                    } else {
                        Text("statcheck (${rep.statcheckFindings.size} tests · ${rep.decisionErrors} decision errors)", style = MaterialTheme.typography.labelLarge, fontWeight = FontWeight.SemiBold)
                        if (rep.statcheckFindings.isEmpty()) {
                            Text("No inline t/F/r/χ²/z statistics detected.", style = MaterialTheme.typography.bodySmall, color = MaterialTheme.colorScheme.onSurfaceVariant)
                        } else {
                            rep.statcheckFindings.take(15).forEach { sf ->
                                OutlinedButton(
                                    onClick = { showAuditDialog = false; state.navigateToPage(sf.page - 1, scope) },
                                    modifier = Modifier.fillMaxWidth()
                                ) {
                                    Text("p.${sf.page} [${sf.finding.status}] ${sf.finding.rawExcerpt}", style = MaterialTheme.typography.labelSmall, modifier = Modifier.fillMaxWidth())
                                }
                            }
                        }
                        HorizontalDivider()
                        Text("Double-Blind Leaks (${rep.blindLeaks.size} text · ${rep.metadataLeaks.size} metadata)", style = MaterialTheme.typography.labelLarge, fontWeight = FontWeight.SemiBold)
                        if (rep.blindLeaks.isEmpty() && rep.metadataLeaks.isEmpty()) {
                            Text("0 identity leaks detected in PDF text or Info metadata.", style = MaterialTheme.typography.bodySmall, color = ReaderTeal)
                        } else {
                            rep.metadataLeaks.forEach { ml ->
                                Text("• [METADATA] $ml", style = MaterialTheme.typography.bodySmall, color = MaterialTheme.colorScheme.error)
                            }
                            rep.blindLeaks.take(15).forEach { bl ->
                                Text(
                                    "• p.${bl.page} [${bl.leak.category}] ${bl.leak.matched}",
                                    style = MaterialTheme.typography.bodySmall,
                                    color = MaterialTheme.colorScheme.error,
                                    modifier = Modifier.clickable { showAuditDialog = false; state.navigateToPage(bl.page - 1, scope) }
                                )
                            }
                        }
                    }
                }
            },
            confirmButton = { TextButton(onClick = { showAuditDialog = false }) { Text("Done") } }
        )
    }

    if (showOrganizeDialog && state.hasOpenDocument) {
        val ops = remember(state.pageCount, showOrganizeDialog) {
            mutableStateListOf<PdfPageRemapOp>().apply {
                for (p in 1..state.pageCount.coerceAtLeast(1)) add(PdfPageRemapOp(p, 0))
            }
        }
        AlertDialog(
            onDismissRequest = { showOrganizeDialog = false },
            title = { Text("Organize Pages (${ops.size} pp.)") },
            text = {
                Column(verticalArrangement = Arrangement.spacedBy(6.dp)) {
                    Row(horizontalArrangement = Arrangement.spacedBy(6.dp)) {
                        OutlinedButton(onClick = { ops.add(0, PdfPageRemapOp(0, 0)) }) { Text("+ Blank Cover") }
                        OutlinedButton(onClick = { ops.reverse() }) { Text("Reverse") }
                    }
                    LazyColumn(modifier = Modifier.heightIn(max = 300.dp), verticalArrangement = Arrangement.spacedBy(4.dp)) {
                        items(ops.size) { idx ->
                            val op = ops[idx]
                            Surface(tonalElevation = 2.dp, shape = RoundedCornerShape(6.dp), modifier = Modifier.fillMaxWidth()) {
                                Row(
                                    modifier = Modifier.fillMaxWidth().padding(horizontal = 8.dp, vertical = 4.dp),
                                    verticalAlignment = Alignment.CenterVertically,
                                    horizontalArrangement = Arrangement.SpaceBetween
                                ) {
                                    Text(
                                        "#${idx + 1} · ${if (op.sourcePage == 0) "Blank" else "Orig p.${op.sourcePage}"}${if (op.rotateDelta != 0) " (${op.rotateDelta}°)" else ""}",
                                        style = MaterialTheme.typography.labelMedium
                                    )
                                    Row {
                                        IconButton(enabled = idx > 0, onClick = { val it = ops.removeAt(idx); ops.add(idx - 1, it) }, modifier = Modifier.size(28.dp)) {
                                            Icon(Icons.Default.ArrowUpward, contentDescription = "Move up", modifier = Modifier.size(16.dp))
                                        }
                                        IconButton(enabled = idx < ops.lastIndex, onClick = { val it = ops.removeAt(idx); ops.add(idx + 1, it) }, modifier = Modifier.size(28.dp)) {
                                            Icon(Icons.Default.ArrowDownward, contentDescription = "Move down", modifier = Modifier.size(16.dp))
                                        }
                                        IconButton(onClick = { ops[idx] = op.copy(rotateDelta = (op.rotateDelta + 90) % 360) }, modifier = Modifier.size(28.dp)) {
                                            Icon(Icons.Default.Rotate90DegreesCw, contentDescription = "Rotate 90 CW", modifier = Modifier.size(16.dp))
                                        }
                                        IconButton(onClick = { ops.add(idx + 1, op) }, modifier = Modifier.size(28.dp)) {
                                            Icon(Icons.Default.ContentCopy, contentDescription = "Duplicate", modifier = Modifier.size(16.dp))
                                        }
                                        IconButton(enabled = ops.size > 1, onClick = { ops.removeAt(idx) }, modifier = Modifier.size(28.dp)) {
                                            Icon(Icons.Default.Delete, contentDescription = "Delete", modifier = Modifier.size(16.dp))
                                        }
                                    }
                                }
                            }
                        }
                    }
                }
            },
            confirmButton = {
                Button(onClick = {
                    val srcUri = state.activeUri ?: return@Button
                    val stem = state.documentTitle.removeSuffix(".pdf").ifBlank { "paper" }
                    val snapshot = ops.toList()
                    showOrganizeDialog = false
                    scope.launch(Dispatchers.IO) {
                        runCatching {
                            val b = readUriBytesBounded(context, srcUri) ?: error("Read failed")
                            PdfBinaryProEngine.organizePages(b, snapshot)
                        }.onSuccess { out ->
                            withContext(Dispatchers.Main) {
                                pendingSaveBytes = out
                                savePdfLauncher.launch("${stem}-organized.pdf")
                            }
                        }.onFailure { err -> withContext(Dispatchers.Main) { proBanner = "Organize error: ${err.message}" } }
                    }
                }) { Text("Save Organized PDF") }
            },
            dismissButton = { TextButton(onClick = { showOrganizeDialog = false }) { Text("Cancel") } }
        )
    }

    if (showDiffDialog) {
        val changed = diffResults.filter { it.insertions > 0 || it.deletions > 0 }
        AlertDialog(
            onDismissRequest = { showDiffDialog = false },
            title = { Text("Manuscript Diff → $diffComparedName") },
            text = {
                Column(modifier = Modifier.heightIn(max = 360.dp).verticalScroll(rememberScrollState()), verticalArrangement = Arrangement.spacedBy(8.dp)) {
                    Text("${changed.size} changed page(s) across ${diffResults.size} compared.", style = MaterialTheme.typography.labelMedium)
                    if (changed.isEmpty()) {
                        Text("No textual differences detected.", style = MaterialTheme.typography.bodySmall, color = ReaderTeal)
                    } else {
                        changed.take(20).forEach { d ->
                            Text("Page ${d.page}: +${d.insertions} / -${d.deletions} words", style = MaterialTheme.typography.labelLarge, fontWeight = FontWeight.SemiBold)
                            d.changedNumbers.take(5).forEach { cn ->
                                Text("  Numeric edit: ${cn.before} → ${cn.after}", style = MaterialTheme.typography.bodySmall, fontFamily = FontFamily.Monospace, color = MaterialTheme.colorScheme.error)
                            }
                        }
                    }
                }
            },
            confirmButton = {
                Button(onClick = {
                    val md = buildString {
                        appendLine("# Manuscript Revision Diff: ${state.documentTitle} → $diffComparedName")
                        for (d in changed) {
                            appendLine("\n## Page ${d.page} (+${d.insertions} / -${d.deletions})")
                            for (cn in d.changedNumbers) appendLine("- Numeric edit: `${cn.before}` → `${cn.after}`")
                        }
                    }
                    val sendIntent = Intent(Intent.ACTION_SEND).apply {
                        type = "text/markdown"
                        putExtra(Intent.EXTRA_SUBJECT, "PDF Diff — ${state.documentTitle}")
                        putExtra(Intent.EXTRA_TEXT, md)
                    }
                    showDiffDialog = false
                    context.startActivity(Intent.createChooser(sendIntent, "Share Revision Diff"))
                }) { Text("Share Diff .md") }
            },
            dismissButton = { TextButton(onClick = { showDiffDialog = false }) { Text("Close") } }
        )
    }

    if (showPreflightDialog && state.hasOpenDocument) {
        val rep = preflightReport
        AlertDialog(
            onDismissRequest = { showPreflightDialog = false },
            title = { Text("Journal PDF Preflight") },
            text = {
                Column(
                    modifier = Modifier.heightIn(max = 380.dp).verticalScroll(rememberScrollState()),
                    verticalArrangement = Arrangement.spacedBy(8.dp)
                ) {
                    Row(modifier = Modifier.horizontalScroll(rememberScrollState()), horizontalArrangement = Arrangement.spacedBy(6.dp)) {
                        listOf("ieee" to "IEEE", "nih" to "NIH", "nature" to "Nature", "blind" to "Blind").forEach { (id, lbl) ->
                            FilterChip(
                                selected = preflightProfile == id,
                                onClick = {
                                    preflightProfile = id
                                    val srcUri = state.activeUri ?: return@FilterChip
                                    scope.launch(Dispatchers.IO) {
                                        runCatching {
                                            val b = readUriBytesBounded(context, srcUri) ?: error("Read failed")
                                            PdfBinaryProEngine.preflightPdf(b, id)
                                        }.onSuccess { r -> withContext(Dispatchers.Main) { preflightReport = r } }
                                    }
                                },
                                label = { Text(lbl, style = MaterialTheme.typography.labelSmall) }
                            )
                        }
                    }
                    if (rep != null) {
                        Text(
                            if (rep.passed) "PASSED (${rep.warnCount} warning(s))" else "FAILED: ${rep.failCount} blocker(s), ${rep.warnCount} warning(s)",
                            style = MaterialTheme.typography.labelLarge,
                            color = if (rep.passed) ReaderTeal else MaterialTheme.colorScheme.error,
                            fontWeight = FontWeight.SemiBold
                        )
                        rep.checks.forEach { c ->
                            Column(verticalArrangement = Arrangement.spacedBy(2.dp)) {
                                Text(
                                    "[${c.severity.uppercase()}] ${c.title}",
                                    style = MaterialTheme.typography.labelMedium,
                                    color = when (c.severity) {
                                        "fail" -> MaterialTheme.colorScheme.error
                                        "warn" -> Color(0xFFB45309)
                                        else -> ReaderTeal
                                    }
                                )
                                Text(c.detail, style = MaterialTheme.typography.bodySmall, color = MaterialTheme.colorScheme.onSurfaceVariant)
                            }
                        }
                    }
                }
            },
            confirmButton = { TextButton(onClick = { showPreflightDialog = false }) { Text("Done") } }
        )
    }

    if (showFormsDialog && state.hasOpenDocument) {
        val draftVals = remember(acroFormFields, showFormsDialog) {
            mutableStateMapOf<String, String>().apply { acroFormFields.forEach { put(it.name, it.value) } }
        }
        var flattenOnSave by remember { mutableStateOf(false) }
        AlertDialog(
            onDismissRequest = { showFormsDialog = false },
            title = { Text("Fill AcroForm Fields (${acroFormFields.size})") },
            text = {
                Column(modifier = Modifier.heightIn(max = 360.dp).verticalScroll(rememberScrollState()), verticalArrangement = Arrangement.spacedBy(8.dp)) {
                    if (acroFormFields.isEmpty()) {
                        Text("No embedded interactive AcroForm fields detected in this PDF.", style = MaterialTheme.typography.bodySmall)
                    } else {
                        acroFormFields.forEach { f ->
                            OutlinedTextField(
                                value = draftVals[f.name] ?: f.value,
                                onValueChange = { draftVals[f.name] = it },
                                label = { Text("${f.name} (${f.fieldType})") },
                                singleLine = true,
                                modifier = Modifier.fillMaxWidth()
                            )
                        }
                        Row(verticalAlignment = Alignment.CenterVertically) {
                            Checkbox(checked = flattenOnSave, onCheckedChange = { flattenOnSave = it })
                            Text("Flatten / Lock fields (ReadOnly)", style = MaterialTheme.typography.bodySmall)
                        }
                    }
                }
            },
            confirmButton = {
                Button(enabled = acroFormFields.isNotEmpty(), onClick = {
                    val srcUri = state.activeUri ?: return@Button
                    val stem = state.documentTitle.removeSuffix(".pdf").ifBlank { "paper" }
                    val vals = draftVals.toMap()
                    val flat = flattenOnSave
                    showFormsDialog = false
                    scope.launch(Dispatchers.IO) {
                        runCatching {
                            val b = readUriBytesBounded(context, srcUri) ?: error("Read failed")
                            PdfBinaryProEngine.fillAcroForm(b, vals, flat)
                        }.onSuccess { out ->
                            withContext(Dispatchers.Main) {
                                pendingSaveBytes = out
                                savePdfLauncher.launch("${stem}-filled.pdf")
                            }
                        }.onFailure { err -> withContext(Dispatchers.Main) { proBanner = "Form fill error: ${err.message}" } }
                    }
                }) { Text("Save Filled PDF") }
            },
            dismissButton = { TextButton(onClick = { showFormsDialog = false }) { Text("Cancel") } }
        )
    }

    if (showSignDialog && state.hasOpenDocument) {
        val draftStrokes = remember { mutableStateListOf<List<Offset>>() }
        val activePts = remember { mutableStateListOf<Offset>() }
        var signBoxSize by remember { mutableStateOf(IntSize(600, 320)) }
        AlertDialog(
            onDismissRequest = { showSignDialog = false },
            title = { Text("Fill & Sign · p.${state.currentPageIndex + 1}") },
            text = {
                Column(verticalArrangement = Arrangement.spacedBy(8.dp)) {
                    Text("Draw your signature below; it embeds at the bottom-right of p.${state.currentPageIndex + 1}.", style = MaterialTheme.typography.bodySmall)
                    Box(
                        modifier = Modifier
                            .fillMaxWidth()
                            .height(160.dp)
                            .clip(RoundedCornerShape(8.dp))
                            .background(Color.White)
                            .border(1.dp, MaterialTheme.colorScheme.outline, RoundedCornerShape(8.dp))
                            .onSizeChanged { if (it.width > 0 && it.height > 0) signBoxSize = it }
                            .pointerInput(Unit) {
                                detectDragGestures(
                                    onDragStart = { pos -> activePts.clear(); activePts.add(pos) },
                                    onDrag = { change, _ -> change.consume(); activePts.add(change.position) },
                                    onDragEnd = {
                                        if (activePts.size >= 2) draftStrokes.add(activePts.toList())
                                        activePts.clear()
                                    }
                                )
                            }
                    ) {
                        ComposeCanvas(modifier = Modifier.fillMaxSize()) {
                            for (st in draftStrokes + listOf(activePts.toList())) {
                                if (st.size < 2) continue
                                val p = Path().apply { moveTo(st[0].x, st[0].y); st.drop(1).forEach { lineTo(it.x, it.y) } }
                                drawPath(p, Color(0xFF14171C), style = Stroke(width = 6f, cap = StrokeCap.Round, join = StrokeJoin.Round))
                            }
                        }
                    }
                }
            },
            confirmButton = {
                Button(
                    enabled = draftStrokes.isNotEmpty(),
                    onClick = {
                        val pageNum = state.currentPageIndex + 1
                        val list = pageSignatures.getOrPut(pageNum) { mutableListOf() }
                        val boxW = signBoxSize.width.coerceAtLeast(1).toDouble()
                        val boxH = signBoxSize.height.coerceAtLeast(1).toDouble()
                        for (st in draftStrokes) {
                            list.add(
                                st.map { pt ->
                                    PdfNormPoint(
                                        0.56 + ((pt.x / boxW) * 0.36).coerceIn(0.0, 0.36),
                                        0.78 + ((pt.y / boxH) * 0.14).coerceIn(0.0, 0.14)
                                    )
                                }
                            )
                        }
                        showSignDialog = false
                        proBanner = "Placed signature on p.$pageNum. Tap 'Burn PDF' to export."
                    }
                ) { Text("Place Signature") }
            },
            dismissButton = {
                TextButton(onClick = { draftStrokes.clear(); activePts.clear(); showSignDialog = false }) { Text("Cancel") }
            }
        )
    }
}

@Composable
private fun PdfEmptyState(
    errorMessage: String?,
    onOpenPdf: () -> Unit,
    modifier: Modifier = Modifier
) {
    Box(
        modifier = modifier.padding(horizontal = 24.dp, vertical = 20.dp),
        contentAlignment = Alignment.Center
    ) {
        Column(
            modifier = Modifier.widthIn(max = 460.dp),
            horizontalAlignment = Alignment.CenterHorizontally,
            verticalArrangement = Arrangement.spacedBy(16.dp)
        ) {
            Surface(
                shape = RoundedCornerShape(20.dp),
                color = ReaderTeal.copy(alpha = 0.12f),
                modifier = Modifier.size(72.dp)
            ) {
                Box(contentAlignment = Alignment.Center) {
                    Icon(
                        imageVector = Icons.Default.PictureAsPdf,
                        contentDescription = null,
                        tint = ReaderTeal,
                        modifier = Modifier.size(36.dp)
                    )
                }
            }

            Text(
                text = "Scientific PDF Reader",
                style = MaterialTheme.typography.headlineSmall,
                fontWeight = FontWeight.SemiBold,
                textAlign = TextAlign.Center
            )

            Text(
                text = "Open any local journal paper or preprint from Android storage for crisp 2× native PdfRenderer viewing, figure pinning, and [p. N] Markdown research notes.",
                style = MaterialTheme.typography.bodyMedium,
                color = MaterialTheme.colorScheme.onSurfaceVariant,
                textAlign = TextAlign.Center
            )

            if (!errorMessage.isNullOrBlank()) {
                Surface(
                    color = MaterialTheme.colorScheme.errorContainer,
                    shape = RoundedCornerShape(12.dp),
                    modifier = Modifier.fillMaxWidth()
                ) {
                    Text(
                        text = errorMessage,
                        color = MaterialTheme.colorScheme.onErrorContainer,
                        style = MaterialTheme.typography.bodySmall,
                        modifier = Modifier.padding(12.dp)
                    )
                }
            }

            Button(
                onClick = onOpenPdf,
                modifier = Modifier
                    .fillMaxWidth()
                    .heightIn(min = 50.dp),
                shape = RoundedCornerShape(12.dp)
            ) {
                Icon(
                    imageVector = Icons.Default.FolderOpen,
                    contentDescription = null,
                    modifier = Modifier.size(20.dp)
                )
                Spacer(Modifier.width(10.dp))
                Text("Open Local PDF", fontWeight = FontWeight.SemiBold)
            }

            HorizontalDivider(modifier = Modifier.padding(top = 4.dp))

            Column(
                verticalArrangement = Arrangement.spacedBy(10.dp),
                modifier = Modifier.fillMaxWidth()
            ) {
                ReaderCapabilityRow(
                    icon = Icons.Outlined.PushPin,
                    title = "Pin Page Peek",
                    detail = "Pin Figure 2 or an equation sheet while reading Discussion pages ahead."
                )
                ReaderCapabilityRow(
                    icon = Icons.Default.EditNote,
                    title = "5-Color Scientific Ledger",
                    detail = "Anchor Key Findings, Methods, Equations, Limitations & Follow-ups to [p. N] and share Markdown."
                )
                ReaderCapabilityRow(
                    icon = Icons.Default.Contrast,
                    title = "GPU Reading Comfort",
                    detail = "Instant Crisp Paper, Sepia Archive, and Inverted Night Mode for OLED screens."
                )
            }
        }
    }
}

@Composable
private fun ReaderCapabilityRow(
    icon: androidx.compose.ui.graphics.vector.ImageVector,
    title: String,
    detail: String
) {
    Row(
        horizontalArrangement = Arrangement.spacedBy(12.dp),
        verticalAlignment = Alignment.Top,
        modifier = Modifier.fillMaxWidth()
    ) {
        Icon(
            imageVector = icon,
            contentDescription = null,
            tint = ReaderTeal,
            modifier = Modifier.padding(top = 2.dp).size(18.dp)
        )
        Column(verticalArrangement = Arrangement.spacedBy(2.dp)) {
            Text(text = title, style = MaterialTheme.typography.labelLarge, fontWeight = FontWeight.Medium)
            Text(
                text = detail,
                style = MaterialTheme.typography.bodySmall,
                color = MaterialTheme.colorScheme.onSurfaceVariant
            )
        }
    }
}

@Composable
private fun ReaderHeaderStrip(
    title: String,
    currentPageOneBased: Int,
    pageCount: Int,
    isCurrentPagePinned: Boolean,
    hasPinnedPage: Boolean,
    readingMode: PdfReadingMode,
    annotationCount: Int,
    showReadingModeMenu: Boolean,
    onToggleReadingModeMenu: (Boolean) -> Unit,
    onSelectReadingMode: (PdfReadingMode) -> Unit,
    onOpenAnotherPdf: () -> Unit,
    onToggleSearch: () -> Unit,
    isSearchOpen: Boolean,
    onOpenAudit: () -> Unit,
    auditAlertCount: Int,
    onToggleMarkupStrip: () -> Unit,
    isMarkupStripOpen: Boolean,
    onOpenProTools: () -> Unit,
    onTogglePin: () -> Unit,
    onOpenNotes: () -> Unit
) {
    Surface(
        color = MaterialTheme.colorScheme.surface,
        tonalElevation = 1.dp,
        modifier = Modifier.fillMaxWidth()
    ) {
        Row(
            modifier = Modifier
                .fillMaxWidth()
                .padding(horizontal = 8.dp, vertical = 4.dp),
            verticalAlignment = Alignment.CenterVertically
        ) {
            Column(
                modifier = Modifier
                    .weight(1f)
                    .padding(start = 6.dp, end = 4.dp)
            ) {
                Text(
                    text = title,
                    style = MaterialTheme.typography.titleSmall,
                    fontWeight = FontWeight.SemiBold,
                    maxLines = 1,
                    overflow = TextOverflow.Ellipsis
                )
                Text(
                    text = "p. $currentPageOneBased / $pageCount · ${readingMode.label}",
                    style = MaterialTheme.typography.labelSmall,
                    fontFamily = FontFamily.Monospace,
                    color = MaterialTheme.colorScheme.onSurfaceVariant,
                    maxLines = 1,
                    overflow = TextOverflow.Ellipsis
                )
            }

            IconButton(onClick = onOpenAnotherPdf) {
                Icon(
                    imageVector = Icons.Default.FolderOpen,
                    contentDescription = "Open another PDF"
                )
            }

            IconButton(onClick = onToggleSearch) {
                Icon(
                    imageVector = Icons.Default.Search,
                    contentDescription = "Search inside PDF text",
                    tint = if (isSearchOpen) ReaderTeal else LocalContentColor.current
                )
            }

            IconButton(onClick = onOpenAudit) {
                Icon(
                    imageVector = Icons.Default.VerifiedUser,
                    contentDescription = "In-PDF Forensic Audit",
                    tint = if (auditAlertCount > 0) MaterialTheme.colorScheme.error else LocalContentColor.current
                )
            }

            IconButton(onClick = onToggleMarkupStrip) {
                Icon(
                    imageVector = Icons.Default.Draw,
                    contentDescription = "Toggle on-page PDF markup tools",
                    tint = if (isMarkupStripOpen) ReaderTeal else LocalContentColor.current
                )
            }

            IconButton(onClick = onOpenProTools) {
                Icon(
                    imageVector = Icons.Default.AutoFixHigh,
                    contentDescription = "PDF Pro Document Tools",
                    tint = ReaderTeal
                )
            }

            IconButton(onClick = onTogglePin) {
                Icon(
                    imageVector = if (isCurrentPagePinned) Icons.Default.PushPin else Icons.Outlined.PushPin,
                    contentDescription = if (isCurrentPagePinned) "Unpin current page" else "Pin current page for peek",
                    tint = if (isCurrentPagePinned || hasPinnedPage) ReaderTeal else LocalContentColor.current
                )
            }

            Box {
                IconButton(onClick = { onToggleReadingModeMenu(true) }) {
                    Icon(
                        imageVector = Icons.Default.Contrast,
                        contentDescription = "Reading comfort mode (${readingMode.label})",
                        tint = if (readingMode != PdfReadingMode.CRISP_PAPER) ReaderTeal else LocalContentColor.current
                    )
                }
                DropdownMenu(
                    expanded = showReadingModeMenu,
                    onDismissRequest = { onToggleReadingModeMenu(false) }
                ) {
                    PdfReadingMode.entries.forEach { mode ->
                        DropdownMenuItem(
                            text = {
                                Column {
                                    Text(
                                        text = mode.label,
                                        fontWeight = if (mode == readingMode) FontWeight.SemiBold else FontWeight.Normal
                                    )
                                    Text(
                                        text = mode.description,
                                        style = MaterialTheme.typography.labelSmall,
                                        color = MaterialTheme.colorScheme.onSurfaceVariant
                                    )
                                }
                            },
                            trailingIcon = {
                                if (mode == readingMode) {
                                    Icon(
                                        imageVector = Icons.Default.Check,
                                        contentDescription = "Selected",
                                        tint = ReaderTeal
                                    )
                                }
                            },
                            onClick = { onSelectReadingMode(mode) }
                        )
                    }
                }
            }

            IconButton(onClick = onOpenNotes) {
                BadgedBox(
                    badge = {
                        if (annotationCount > 0) {
                            Badge(containerColor = ReaderTeal) {
                                Text(annotationCount.toString())
                            }
                        }
                    }
                ) {
                    Icon(
                        imageVector = Icons.Default.EditNote,
                        contentDescription = "Scientific notes ledger ($annotationCount notes)"
                    )
                }
            }
        }
    }
}

@Composable
private fun PinnedReferencePeekStrip(
    pinnedPageOneBased: Int,
    currentPageOneBased: Int,
    pinnedBitmap: ImageBitmap?,
    isExpanded: Boolean,
    readingMode: PdfReadingMode,
    onToggleExpand: () -> Unit,
    onJumpToPinned: () -> Unit,
    onUnpin: () -> Unit
) {
    Surface(
        color = ReaderTeal.copy(alpha = 0.08f),
        modifier = Modifier.fillMaxWidth()
    ) {
        Column(modifier = Modifier.fillMaxWidth()) {
            Row(
                modifier = Modifier
                    .fillMaxWidth()
                    .clickable(onClick = onToggleExpand)
                    .padding(horizontal = 12.dp, vertical = 6.dp),
                verticalAlignment = Alignment.CenterVertically,
                horizontalArrangement = Arrangement.spacedBy(10.dp)
            ) {
                Box(
                    modifier = Modifier
                        .size(width = 40.dp, height = 52.dp)
                        .clip(RoundedCornerShape(4.dp))
                        .background(Color.White)
                        .border(0.75.dp, MaterialTheme.colorScheme.outlineVariant, RoundedCornerShape(4.dp)),
                    contentAlignment = Alignment.Center
                ) {
                    if (pinnedBitmap != null) {
                        Image(
                            bitmap = pinnedBitmap,
                            contentDescription = "Pinned page $pinnedPageOneBased thumbnail",
                            contentScale = ContentScale.Fit,
                            colorFilter = readingMode.toColorFilter(),
                            modifier = Modifier.fillMaxSize()
                        )
                    } else {
                        CircularProgressIndicator(
                            strokeWidth = 2.dp,
                            modifier = Modifier.size(16.dp),
                            color = ReaderTeal
                        )
                    }
                }

                Column(modifier = Modifier.weight(1f)) {
                    Text(
                        text = "Pinned Reference · p. $pinnedPageOneBased",
                        style = MaterialTheme.typography.labelLarge,
                        fontWeight = FontWeight.SemiBold,
                        color = ReaderTeal
                    )
                    Text(
                        text = if (pinnedPageOneBased == currentPageOneBased) {
                            "Pinned for side-by-side figure/equation peek"
                        } else {
                            "Comparing p. $pinnedPageOneBased while reading p. $currentPageOneBased · Tap to ${if (isExpanded) "collapse" else "peek"}"
                        },
                        style = MaterialTheme.typography.bodySmall,
                        color = MaterialTheme.colorScheme.onSurfaceVariant,
                        maxLines = 2,
                        overflow = TextOverflow.Ellipsis
                    )
                }

                TextButton(
                    onClick = onJumpToPinned,
                    contentPadding = PaddingValues(horizontal = 10.dp, vertical = 4.dp)
                ) {
                    Text("Jump")
                }

                IconButton(onClick = onToggleExpand) {
                    Icon(
                        imageVector = if (isExpanded) Icons.Default.ExpandLess else Icons.Default.ExpandMore,
                        contentDescription = if (isExpanded) "Collapse pinned page peek" else "Expand pinned page peek"
                    )
                }

                IconButton(onClick = onUnpin) {
                    Icon(
                        imageVector = Icons.Default.Close,
                        contentDescription = "Unpin reference page"
                    )
                }
            }

            AnimatedVisibility(visible = isExpanded && pinnedBitmap != null) {
                if (pinnedBitmap != null) {
                    Box(
                        modifier = Modifier
                            .fillMaxWidth()
                            .heightIn(min = 180.dp, max = 280.dp)
                            .background(readingMode.backdropColor())
                            .padding(horizontal = 12.dp, vertical = 8.dp),
                        contentAlignment = Alignment.Center
                    ) {
                        Image(
                            bitmap = pinnedBitmap,
                            contentDescription = "Expanded pinned reference page $pinnedPageOneBased",
                            contentScale = ContentScale.Fit,
                            colorFilter = readingMode.toColorFilter(),
                            modifier = Modifier
                                .fillMaxSize()
                                .clip(RoundedCornerShape(6.dp))
                        )
                    }
                }
            }

            HorizontalDivider()
        }
    }
}

@Composable
private fun PdfPageViewport(
    bitmap: ImageBitmap?,
    isRendering: Boolean,
    readingMode: PdfReadingMode,
    zoomScale: Float,
    panOffset: Offset,
    currentPageOneBased: Int,
    pageAnnotations: List<PdfPageAnnotation>,
    activeTool: String,
    activeMarkupColor: PdfAnnotationColor,
    pageMarkups: List<PdfProMarkup>,
    pageSignatures: List<List<PdfNormPoint>>,
    onAddMarkup: (PdfProMarkup) -> Unit,
    onViewportWidthMeasured: (Int) -> Unit,
    onTransformGesture: (pan: Offset, zoom: Float, viewportWidth: Float, viewportHeight: Float) -> Unit,
    onDoubleTap: () -> Unit,
    onOpenCurrentPageNotes: () -> Unit,
    modifier: Modifier = Modifier
) {
    val liveInk = remember { mutableStateListOf<PdfNormPoint>() }
    var liveBoxStart by remember { mutableStateOf<PdfNormPoint?>(null) }
    var liveBoxEnd by remember { mutableStateOf<PdfNormPoint?>(null) }

    BoxWithConstraints(
        modifier = modifier
            .background(readingMode.backdropColor())
            .clipToBounds()
    ) {
        val viewportWidthPx = constraints.maxWidth
        val viewportHeightPx = constraints.maxHeight
        val padPx = with(LocalDensity.current) { 6.dp.toPx() }

        // Exact fitted + zoomed + panned page bitmap rect inside viewport (1:1 alignment with PdfDocument burn!)
        val innerW = (viewportWidthPx - padPx * 2f).coerceAtLeast(1f)
        val innerH = (viewportHeightPx - padPx * 2f).coerceAtLeast(1f)
        val bmpW = (bitmap?.width ?: 612).coerceAtLeast(1).toFloat()
        val bmpH = (bitmap?.height ?: 792).coerceAtLeast(1).toFloat()
        val fitScale = minOf(innerW / bmpW, innerH / bmpH)
        val baseW = bmpW * fitScale
        val baseH = bmpH * fitScale
        val pageLeft = viewportWidthPx / 2f + panOffset.x - (baseW * zoomScale) / 2f
        val pageTop = viewportHeightPx / 2f + panOffset.y - (baseH * zoomScale) / 2f
        val pageW = (baseW * zoomScale).coerceAtLeast(1f)
        val pageH = (baseH * zoomScale).coerceAtLeast(1f)

        fun viewportToPageNorm(pos: Offset): PdfNormPoint = PdfNormPoint(
            ((pos.x - pageLeft) / pageW).toDouble().coerceIn(0.0, 1.0),
            ((pos.y - pageTop) / pageH).toDouble().coerceIn(0.0, 1.0)
        )

        LaunchedEffect(viewportWidthPx) {
            if (viewportWidthPx > 0) {
                onViewportWidthMeasured(viewportWidthPx)
            }
        }

        val gestureMod = if (activeTool == "pan") {
            Modifier
                .pointerInput(currentPageOneBased) {
                    detectTapGestures(onDoubleTap = { onDoubleTap() })
                }
                .pointerInput(currentPageOneBased, viewportWidthPx, viewportHeightPx) {
                    detectTransformGestures { _, pan, zoom, _ ->
                        onTransformGesture(pan, zoom, viewportWidthPx.toFloat(), viewportHeightPx.toFloat())
                    }
                }
        } else if (activeTool == "stamp") {
            Modifier.pointerInput(currentPageOneBased, activeTool, pageLeft, pageTop, pageW, pageH) {
                detectTapGestures { tap ->
                    val pt = viewportToPageNorm(tap)
                    val nx = (pt.x - 0.13).coerceIn(0.02, 0.72)
                    val ny = (pt.y - 0.03).coerceIn(0.02, 0.90)
                    onAddMarkup(
                        PdfProMarkup(
                            id = UUID.randomUUID().toString(),
                            kind = PdfMarkupKind.STAMP,
                            page = currentPageOneBased,
                            color = PdfAnnotationColor.RED,
                            rect = PdfNormRect(nx, ny, 0.26, 0.06),
                            label = "PEER REVIEW"
                        )
                    )
                }
            }
        } else {
            Modifier.pointerInput(currentPageOneBased, activeTool, pageLeft, pageTop, pageW, pageH) {
                detectDragGestures(
                    onDragStart = { pos ->
                        val pt = viewportToPageNorm(pos)
                        if (activeTool == "ink") {
                            liveInk.clear(); liveInk.add(pt)
                        } else {
                            liveBoxStart = pt; liveBoxEnd = pt
                        }
                    },
                    onDrag = { change, _ ->
                        change.consume()
                        val pt = viewportToPageNorm(change.position)
                        if (activeTool == "ink") liveInk.add(pt) else liveBoxEnd = pt
                    },
                    onDragEnd = {
                        if (activeTool == "ink" && liveInk.size >= 2) {
                            onAddMarkup(
                                PdfProMarkup(
                                    id = UUID.randomUUID().toString(),
                                    kind = PdfMarkupKind.INK,
                                    page = currentPageOneBased,
                                    color = activeMarkupColor,
                                    points = liveInk.toList()
                                )
                            )
                        } else if (liveBoxStart != null && liveBoxEnd != null) {
                            val s = liveBoxStart!!; val e = liveBoxEnd!!
                            val rx = minOf(s.x, e.x); val ry = minOf(s.y, e.y)
                            val rw = kotlin.math.abs(e.x - s.x); val rh = kotlin.math.abs(e.y - s.y)
                            if (rw > 0.015 && rh > 0.015) {
                                onAddMarkup(
                                    PdfProMarkup(
                                        id = UUID.randomUUID().toString(),
                                        kind = if (activeTool == "redact") PdfMarkupKind.REDACTION else PdfMarkupKind.RECT,
                                        page = currentPageOneBased,
                                        color = if (activeTool == "redact") PdfAnnotationColor.RED else activeMarkupColor,
                                        rect = PdfNormRect(rx, ry, rw, rh),
                                        label = if (activeTool == "redact") "[REDACTED]" else ""
                                    )
                                )
                            }
                        }
                        liveInk.clear(); liveBoxStart = null; liveBoxEnd = null
                    }
                )
            }
        }

        Box(
            modifier = Modifier.fillMaxSize().then(gestureMod),
            contentAlignment = Alignment.Center
        ) {
            if (bitmap != null) {
                Image(
                    bitmap = bitmap,
                    contentDescription = "PDF Page $currentPageOneBased",
                    contentScale = ContentScale.Fit,
                    colorFilter = readingMode.toColorFilter(),
                    modifier = Modifier
                        .fillMaxSize()
                        .padding(horizontal = 6.dp, vertical = 6.dp)
                        .graphicsLayer {
                            scaleX = zoomScale
                            scaleY = zoomScale
                            translationX = panOffset.x
                            translationY = panOffset.y
                        }
                )

                // Interactive On-Page Vector Markup & Forensic Redaction Overlay (mapped into exact fitted+zoomed page rect!)
                if (pageMarkups.isNotEmpty() || pageSignatures.isNotEmpty() || liveInk.size >= 2 || (liveBoxStart != null && liveBoxEnd != null)) {
                    ComposeCanvas(modifier = Modifier.fillMaxSize()) {
                        fun px(nx: Double): Float = pageLeft + (nx * pageW).toFloat()
                        fun py(ny: Double): Float = pageTop + (ny * pageH).toFloat()
                        for (m in pageMarkups) {
                            val col = m.color.toComposeColor()
                            when (m.kind) {
                                PdfMarkupKind.INK -> if (m.points.size >= 2) {
                                    val p = Path().apply {
                                        moveTo(px(m.points[0].x), py(m.points[0].y))
                                        m.points.drop(1).forEach { lineTo(px(it.x), py(it.y)) }
                                    }
                                    drawPath(p, col, style = Stroke(width = 6f * zoomScale, cap = StrokeCap.Round, join = StrokeJoin.Round))
                                }
                                PdfMarkupKind.RECT, PdfMarkupKind.STAMP -> m.rect?.let { r ->
                                    drawRect(
                                        color = col,
                                        topLeft = Offset(px(r.x), py(r.y)),
                                        size = Size((r.w * pageW).toFloat(), (r.h * pageH).toFloat()),
                                        style = Stroke(width = 5f * zoomScale)
                                    )
                                }
                                PdfMarkupKind.REDACTION -> m.rect?.let { r ->
                                    drawRect(
                                        color = Color(0xE608090B),
                                        topLeft = Offset(px(r.x), py(r.y)),
                                        size = Size((r.w * pageW).toFloat(), (r.h * pageH).toFloat())
                                    )
                                }
                                else -> {}
                            }
                        }
                        for (sig in pageSignatures) {
                            if (sig.size < 2) continue
                            val p = Path().apply {
                                moveTo(px(sig[0].x), py(sig[0].y))
                                sig.drop(1).forEach { lineTo(px(it.x), py(it.y)) }
                            }
                            drawPath(p, Color(0xFF14171C), style = Stroke(width = 5f * zoomScale, cap = StrokeCap.Round, join = StrokeJoin.Round))
                        }
                        if (liveInk.size >= 2) {
                            val p = Path().apply {
                                moveTo(px(liveInk[0].x), py(liveInk[0].y))
                                liveInk.drop(1).forEach { lineTo(px(it.x), py(it.y)) }
                            }
                            drawPath(p, activeMarkupColor.toComposeColor(), style = Stroke(width = 6f * zoomScale, cap = StrokeCap.Round, join = StrokeJoin.Round))
                        }
                        if (liveBoxStart != null && liveBoxEnd != null) {
                            val s = liveBoxStart!!; val e = liveBoxEnd!!
                            drawRect(
                                color = if (activeTool == "redact") Color(0x88DC2626) else activeMarkupColor.toComposeColor(),
                                topLeft = Offset(px(minOf(s.x, e.x)), py(minOf(s.y, e.y))),
                                size = Size((kotlin.math.abs(e.x - s.x) * pageW).toFloat(), (kotlin.math.abs(e.y - s.y) * pageH).toFloat()),
                                style = Stroke(width = 4f * zoomScale)
                            )
                        }
                    }
                }
            }

            if (isRendering) {
                Surface(
                    shape = RoundedCornerShape(20.dp),
                    color = MaterialTheme.colorScheme.surface.copy(alpha = 0.90f),
                    tonalElevation = 4.dp,
                    modifier = Modifier.align(Alignment.Center)
                ) {
                    Row(
                        modifier = Modifier.padding(horizontal = 14.dp, vertical = 8.dp),
                        verticalAlignment = Alignment.CenterVertically,
                        horizontalArrangement = Arrangement.spacedBy(8.dp)
                    ) {
                        CircularProgressIndicator(
                            modifier = Modifier.size(16.dp),
                            strokeWidth = 2.dp,
                            color = ReaderTeal
                        )
                        Text(
                            text = "Rendering p. $currentPageOneBased…",
                            style = MaterialTheme.typography.labelMedium
                        )
                    }
                }
            }

            if (pageAnnotations.isNotEmpty()) {
                Surface(
                    onClick = onOpenCurrentPageNotes,
                    shape = RoundedCornerShape(16.dp),
                    color = MaterialTheme.colorScheme.surface.copy(alpha = 0.94f),
                    shadowElevation = 2.dp,
                    border = BorderStroke(0.75.dp, MaterialTheme.colorScheme.outlineVariant),
                    modifier = Modifier
                        .align(Alignment.TopEnd)
                        .padding(10.dp)
                ) {
                    Row(
                        modifier = Modifier.padding(horizontal = 10.dp, vertical = 6.dp),
                        verticalAlignment = Alignment.CenterVertically,
                        horizontalArrangement = Arrangement.spacedBy(6.dp)
                    ) {
                        pageAnnotations.map { it.color }.distinct().take(5).forEach { col ->
                            Box(
                                modifier = Modifier
                                    .size(8.dp)
                                    .clip(CircleShape)
                                    .background(col.toComposeColor())
                            )
                        }
                        Text(
                            text = "${pageAnnotations.size} note${if (pageAnnotations.size == 1) "" else "s"} [p. $currentPageOneBased]",
                            style = MaterialTheme.typography.labelSmall,
                            fontFamily = FontFamily.Monospace
                        )
                    }
                }
            }
        }
    }
}

@Composable
private fun ReaderBottomDock(
    currentPageIndex: Int,
    pageCount: Int,
    zoomScale: Float,
    onPreviousPage: () -> Unit,
    onNextPage: () -> Unit,
    onClickPageChip: () -> Unit,
    onSelectZoomPreset: (Float) -> Unit,
    onQuickAddNote: () -> Unit
) {
    Surface(
        color = MaterialTheme.colorScheme.surface,
        tonalElevation = 2.dp,
        modifier = Modifier.fillMaxWidth()
    ) {
        Column(
            modifier = Modifier
                .fillMaxWidth()
                .padding(horizontal = 8.dp, vertical = 6.dp),
            verticalArrangement = Arrangement.spacedBy(4.dp)
        ) {
            Row(
                modifier = Modifier.fillMaxWidth(),
                verticalAlignment = Alignment.CenterVertically,
                horizontalArrangement = Arrangement.SpaceBetween
            ) {
                Row(verticalAlignment = Alignment.CenterVertically) {
                    IconButton(
                        onClick = onPreviousPage,
                        enabled = currentPageIndex > 0
                    ) {
                        Icon(
                            imageVector = Icons.Default.ChevronLeft,
                            contentDescription = "Previous page"
                        )
                    }

                    OutlinedButton(
                        onClick = onClickPageChip,
                        contentPadding = PaddingValues(horizontal = 12.dp, vertical = 6.dp),
                        shape = RoundedCornerShape(10.dp)
                    ) {
                        Text(
                            text = "p. ${currentPageIndex + 1} / $pageCount",
                            fontFamily = FontFamily.Monospace,
                            style = MaterialTheme.typography.labelLarge
                        )
                    }

                    IconButton(
                        onClick = onNextPage,
                        enabled = currentPageIndex < pageCount - 1
                    ) {
                        Icon(
                            imageVector = Icons.Default.ChevronRight,
                            contentDescription = "Next page"
                        )
                    }
                }

                FilledTonalButton(
                    onClick = onQuickAddNote,
                    contentPadding = PaddingValues(horizontal = 12.dp, vertical = 6.dp),
                    shape = RoundedCornerShape(10.dp)
                ) {
                    Icon(
                        imageVector = Icons.Default.Add,
                        contentDescription = null,
                        modifier = Modifier.size(16.dp)
                    )
                    Spacer(Modifier.width(4.dp))
                    Text("Note [p. ${currentPageIndex + 1}]", style = MaterialTheme.typography.labelMedium)
                }
            }

            // Zoom presets row (100%, 150%, 200%) + live pinch readout
            Row(
                modifier = Modifier
                    .fillMaxWidth()
                    .horizontalScroll(rememberScrollState()),
                verticalAlignment = Alignment.CenterVertically,
                horizontalArrangement = Arrangement.spacedBy(6.dp)
            ) {
                Text(
                    text = "Zoom",
                    style = MaterialTheme.typography.labelSmall,
                    color = MaterialTheme.colorScheme.onSurfaceVariant,
                    modifier = Modifier.padding(start = 6.dp, end = 2.dp)
                )

                PdfViewportMath.ZOOM_PRESETS.forEach { preset ->
                    val isSelected = abs(zoomScale - preset) < 0.04f
                    FilterChip(
                        selected = isSelected,
                        onClick = { onSelectZoomPreset(preset) },
                        label = {
                            Text(
                                text = "${(preset * 100).roundToInt()}%",
                                fontFamily = FontFamily.Monospace,
                                style = MaterialTheme.typography.labelMedium
                            )
                        }
                    )
                }

                val isCustomZoom = PdfViewportMath.ZOOM_PRESETS.none { abs(zoomScale - it) < 0.04f }
                if (isCustomZoom) {
                    AssistChip(
                        onClick = { onSelectZoomPreset(1.0f) },
                        label = {
                            Text(
                                text = "${(zoomScale * 100).roundToInt()}% · Reset",
                                fontFamily = FontFamily.Monospace,
                                style = MaterialTheme.typography.labelMedium
                            )
                        }
                    )
                }
            }
        }
    }
}

@Composable
private fun JumpToPageDialog(
    currentPageOneBased: Int,
    pageCount: Int,
    onDismiss: () -> Unit,
    onJump: (Int) -> Unit
) {
    var input by remember { mutableStateOf(currentPageOneBased.toString()) }
    val parsed = input.trim().toIntOrNull()
    val isValid = parsed != null && parsed in 1..pageCount

    AlertDialog(
        onDismissRequest = onDismiss,
        title = { Text("Jump to Page") },
        text = {
            Column(verticalArrangement = Arrangement.spacedBy(8.dp)) {
                Text(
                    text = "Enter a page number between 1 and $pageCount.",
                    style = MaterialTheme.typography.bodySmall,
                    color = MaterialTheme.colorScheme.onSurfaceVariant
                )
                OutlinedTextField(
                    value = input,
                    onValueChange = { next -> input = next.filter { it.isDigit() } },
                    label = { Text("Page Number") },
                    singleLine = true,
                    isError = input.isNotEmpty() && !isValid,
                    keyboardOptions = KeyboardOptions(
                        keyboardType = KeyboardType.Number,
                        imeAction = ImeAction.Go
                    ),
                    keyboardActions = KeyboardActions(
                        onGo = { parsed?.takeIf { it in 1..pageCount }?.let(onJump) }
                    ),
                    modifier = Modifier.fillMaxWidth()
                )
            }
        },
        confirmButton = {
            Button(
                onClick = { parsed?.takeIf { it in 1..pageCount }?.let(onJump) },
                enabled = isValid
            ) {
                Text("Go")
            }
        },
        dismissButton = {
            TextButton(onClick = onDismiss) {
                Text("Cancel")
            }
        }
    )
}

@OptIn(ExperimentalMaterial3Api::class)
@Composable
private fun ScientificNotesLedgerSheet(
    ledger: PdfAnnotationLedger,
    currentPageOneBased: Int,
    initialFilterCurrentPageOnly: Boolean,
    onDismiss: () -> Unit,
    onAddNote: (PdfAnnotationColor, String, String) -> Unit,
    onDeleteNote: (String) -> Unit,
    onJumpToPage: (Int) -> Unit,
    onExportMarkdown: () -> Unit
) {
    val sheetState = rememberModalBottomSheetState(skipPartiallyExpanded = true)
    var selectedColor by remember { mutableStateOf(PdfAnnotationColor.YELLOW) }
    var noteDraft by remember { mutableStateOf("") }
    var excerptDraft by remember { mutableStateOf("") }
    var filterColor by remember { mutableStateOf<PdfAnnotationColor?>(null) }
    var filterCurrentPageOnly by remember { mutableStateOf(initialFilterCurrentPageOnly) }

    val visibleAnnotations = remember(ledger, filterColor, filterCurrentPageOnly, currentPageOneBased) {
        val base = ledger.filterByColor(filterColor)
        if (filterCurrentPageOnly) base.filter { it.pageNumber == currentPageOneBased } else base
    }

    ModalBottomSheet(
        onDismissRequest = onDismiss,
        sheetState = sheetState
    ) {
        Column(
            modifier = Modifier
                .fillMaxWidth()
                .navigationBarsPadding()
                .imePadding()
                .padding(horizontal = 16.dp),
            verticalArrangement = Arrangement.spacedBy(12.dp)
        ) {
            // Sheet Header + 1-Click Markdown Share Export
            Row(
                modifier = Modifier.fillMaxWidth(),
                verticalAlignment = Alignment.CenterVertically,
                horizontalArrangement = Arrangement.SpaceBetween
            ) {
                Column(modifier = Modifier.weight(1f).padding(end = 8.dp)) {
                    Text(
                        text = "Scientific Notes Ledger",
                        style = MaterialTheme.typography.titleMedium,
                        fontWeight = FontWeight.SemiBold
                    )
                    Text(
                        text = "${ledger.documentTitle} · ${ledger.annotations.size} total",
                        style = MaterialTheme.typography.bodySmall,
                        color = MaterialTheme.colorScheme.onSurfaceVariant,
                        maxLines = 1,
                        overflow = TextOverflow.Ellipsis
                    )
                }

                FilledTonalButton(
                    onClick = onExportMarkdown,
                    shape = RoundedCornerShape(10.dp)
                ) {
                    Icon(
                        imageVector = Icons.Default.Share,
                        contentDescription = null,
                        modifier = Modifier.size(16.dp)
                    )
                    Spacer(Modifier.width(6.dp))
                    Text("Export .md")
                }
            }

            // 5-Color Scientific Role Selector
            Row(
                modifier = Modifier
                    .fillMaxWidth()
                    .horizontalScroll(rememberScrollState()),
                horizontalArrangement = Arrangement.spacedBy(6.dp)
            ) {
                PdfAnnotationColor.entries.forEach { color ->
                    FilterChip(
                        selected = selectedColor == color,
                        onClick = { selectedColor = color },
                        leadingIcon = {
                            Box(
                                modifier = Modifier
                                    .size(10.dp)
                                    .clip(CircleShape)
                                    .background(color.toComposeColor())
                            )
                        },
                        label = {
                            Text(
                                text = "${color.roleLabel} (${color.colorName})",
                                style = MaterialTheme.typography.labelMedium
                            )
                        }
                    )
                }
            }

            // Add Note Composer anchored to exact [p. N]
            OutlinedTextField(
                value = excerptDraft,
                onValueChange = { excerptDraft = it },
                label = { Text("Figure / Equation / Quote anchor (optional)") },
                placeholder = { Text("e.g., Fig. 2B or Eq. (4)") },
                singleLine = true,
                modifier = Modifier.fillMaxWidth()
            )

            OutlinedTextField(
                value = noteDraft,
                onValueChange = { noteDraft = it },
                label = { Text("Note anchored to [p. $currentPageOneBased] · ${selectedColor.roleLabel}") },
                minLines = 2,
                maxLines = 4,
                modifier = Modifier.fillMaxWidth()
            )

            Button(
                onClick = {
                    if (noteDraft.isNotBlank()) {
                        onAddNote(selectedColor, noteDraft, excerptDraft)
                        noteDraft = ""
                        excerptDraft = ""
                    }
                },
                enabled = noteDraft.isNotBlank(),
                modifier = Modifier.fillMaxWidth(),
                shape = RoundedCornerShape(10.dp)
            ) {
                Icon(Icons.Default.Add, contentDescription = null, modifier = Modifier.size(18.dp))
                Spacer(Modifier.width(6.dp))
                Text("Anchor Note to [p. $currentPageOneBased]")
            }

            HorizontalDivider()

            // Ledger Filters
            Row(
                modifier = Modifier
                    .fillMaxWidth()
                    .horizontalScroll(rememberScrollState()),
                horizontalArrangement = Arrangement.spacedBy(6.dp)
            ) {
                FilterChip(
                    selected = !filterCurrentPageOnly && filterColor == null,
                    onClick = {
                        filterCurrentPageOnly = false
                        filterColor = null
                    },
                    label = { Text("All (${ledger.annotations.size})") }
                )
                FilterChip(
                    selected = filterCurrentPageOnly,
                    onClick = { filterCurrentPageOnly = !filterCurrentPageOnly },
                    label = {
                        val pageCountNotes = ledger.annotationsForPage(currentPageOneBased).size
                        Text("This Page [p. $currentPageOneBased] ($pageCountNotes)")
                    }
                )
                PdfAnnotationColor.entries.forEach { col ->
                    val count = ledger.annotations.count { it.color == col }
                    if (count > 0) {
                        FilterChip(
                            selected = filterColor == col,
                            onClick = { filterColor = if (filterColor == col) null else col },
                            leadingIcon = {
                                Box(
                                    modifier = Modifier
                                        .size(8.dp)
                                        .clip(CircleShape)
                                        .background(col.toComposeColor())
                                )
                            },
                            label = { Text("${col.roleLabel} ($count)") }
                        )
                    }
                }
            }

            if (visibleAnnotations.isEmpty()) {
                Text(
                    text = if (ledger.annotations.isEmpty()) {
                        "No notes recorded for this paper yet. Select a color role above to anchor your first [p. $currentPageOneBased] note."
                    } else {
                        "No notes match the active filter."
                    },
                    style = MaterialTheme.typography.bodySmall,
                    color = MaterialTheme.colorScheme.onSurfaceVariant,
                    modifier = Modifier.padding(vertical = 12.dp)
                )
            } else {
                LazyColumn(
                    modifier = Modifier
                        .fillMaxWidth()
                        .heightIn(max = 300.dp),
                    verticalArrangement = Arrangement.spacedBy(8.dp),
                    contentPadding = PaddingValues(bottom = 16.dp)
                ) {
                    items(visibleAnnotations, key = { it.id }) { item ->
                        AnnotationLedgerCard(
                            annotation = item,
                            onJumpToPage = { onJumpToPage(item.pageNumber) },
                            onDelete = { onDeleteNote(item.id) }
                        )
                    }
                }
            }

            Spacer(Modifier.height(8.dp))
        }
    }
}

@Composable
private fun AnnotationLedgerCard(
    annotation: PdfPageAnnotation,
    onJumpToPage: () -> Unit,
    onDelete: () -> Unit
) {
    val accent = annotation.color.toComposeColor()
    OutlinedCard(
        modifier = Modifier
            .fillMaxWidth()
            .semantics {
                contentDescription = "Page ${annotation.pageNumber}, ${annotation.color.roleLabel}: ${annotation.note}"
            },
        shape = RoundedCornerShape(12.dp)
    ) {
        Row(modifier = Modifier.fillMaxWidth().height(IntrinsicSize.Min)) {
            Box(
                modifier = Modifier
                    .width(5.dp)
                    .fillMaxHeight()
                    .background(accent)
            )
            Column(
                modifier = Modifier
                    .weight(1f)
                    .padding(horizontal = 12.dp, vertical = 10.dp),
                verticalArrangement = Arrangement.spacedBy(6.dp)
            ) {
                Row(
                    modifier = Modifier.fillMaxWidth(),
                    verticalAlignment = Alignment.CenterVertically,
                    horizontalArrangement = Arrangement.SpaceBetween
                ) {
                    Row(
                        verticalAlignment = Alignment.CenterVertically,
                        horizontalArrangement = Arrangement.spacedBy(6.dp)
                    ) {
                        Surface(
                            onClick = onJumpToPage,
                            shape = RoundedCornerShape(6.dp),
                            color = accent.copy(alpha = 0.18f)
                        ) {
                            Text(
                                text = "[p. ${annotation.pageNumber}]",
                                fontFamily = FontFamily.Monospace,
                                fontWeight = FontWeight.SemiBold,
                                style = MaterialTheme.typography.labelMedium,
                                modifier = Modifier.padding(horizontal = 7.dp, vertical = 3.dp)
                            )
                        }
                        Text(
                            text = "${annotation.color.roleLabel} · ${annotation.color.colorName}",
                            style = MaterialTheme.typography.labelMedium,
                            color = MaterialTheme.colorScheme.onSurfaceVariant
                        )
                    }

                    IconButton(
                        onClick = onDelete,
                        modifier = Modifier.size(32.dp)
                    ) {
                        Icon(
                            imageVector = Icons.Default.Delete,
                            contentDescription = "Delete note on page ${annotation.pageNumber}",
                            modifier = Modifier.size(18.dp)
                        )
                    }
                }

                Text(
                    text = annotation.note,
                    style = MaterialTheme.typography.bodyMedium
                )

                if (annotation.excerpt.isNotBlank()) {
                    Surface(
                        color = MaterialTheme.colorScheme.surfaceVariant.copy(alpha = 0.55f),
                        shape = RoundedCornerShape(6.dp),
                        modifier = Modifier.fillMaxWidth()
                    ) {
                        Text(
                            text = annotation.excerpt,
                            style = MaterialTheme.typography.bodySmall,
                            fontStyle = FontStyle.Italic,
                            color = MaterialTheme.colorScheme.onSurfaceVariant,
                            modifier = Modifier.padding(horizontal = 8.dp, vertical = 6.dp)
                        )
                    }
                }
            }
        }
    }
}
