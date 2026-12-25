package android.graphics

import java.awt.AlphaComposite
import java.awt.BasicStroke
import java.awt.Graphics2D
import java.awt.RenderingHints
import java.awt.Shape
import java.awt.geom.AffineTransform
import java.awt.geom.RoundRectangle2D

// (NovelReader) Drawing on a Bitmap on a PC (see Bitmap): what the manga extensions do to put a
// page back together (pieces of a picture copied to their place) or to write a note as a page.
open class Canvas() {
    private var bitmap: Bitmap? = null
    private var g: Graphics2D? = null
    private val saved = ArrayList<Pair<AffineTransform, Shape?>>()

    constructor(bitmap: Bitmap) : this() {
        setBitmap(bitmap)
    }

    fun setBitmap(bitmap: Bitmap?) {
        g?.dispose()
        this.bitmap = bitmap
        g = bitmap?.image?.createGraphics()
        saved.clear()
    }

    private fun pen(paint: Paint?, pictures: Boolean = false): Graphics2D {
        val g2 = g ?: throw IllegalStateException("Canvas without a Bitmap")
        g2.composite = AlphaComposite.SrcOver
        g2.setRenderingHint(RenderingHints.KEY_INTERPOLATION, if (paint != null && paint.isFilterBitmap()) RenderingHints.VALUE_INTERPOLATION_BILINEAR else RenderingHints.VALUE_INTERPOLATION_NEAREST_NEIGHBOR)
        g2.setRenderingHint(RenderingHints.KEY_ANTIALIASING, if (paint != null && paint.isAntiAlias()) RenderingHints.VALUE_ANTIALIAS_ON else RenderingHints.VALUE_ANTIALIAS_OFF)
        g2.setRenderingHint(RenderingHints.KEY_TEXT_ANTIALIASING, if (paint != null && paint.isAntiAlias()) RenderingHints.VALUE_TEXT_ANTIALIAS_ON else RenderingHints.VALUE_TEXT_ANTIALIAS_DEFAULT)
        if (paint != null && !pictures) {
            g2.color = java.awt.Color(paint.getColor(), true)
            g2.stroke = BasicStroke(maxOf(paint.getStrokeWidth(), 1f))
        }
        return g2
    }

    open fun getWidth(): Int = bitmap?.width ?: 0
    open fun getHeight(): Int = bitmap?.height ?: 0

    // ---- Pictures
    open fun drawBitmap(bitmap: Bitmap, left: Float, top: Float, paint: Paint?) {
        pen(paint, true).drawImage(bitmap.image, Math.round(left), Math.round(top), null)
    }

    open fun drawBitmap(bitmap: Bitmap, src: Rect?, dst: Rect, paint: Paint?) {
        val s = src ?: Rect(0, 0, bitmap.width, bitmap.height)
        pen(paint, true).drawImage(bitmap.image, dst.left, dst.top, dst.right, dst.bottom, s.left, s.top, s.right, s.bottom, null)
    }

    open fun drawBitmap(bitmap: Bitmap, src: Rect?, dst: RectF, paint: Paint?) {
        val s = src ?: Rect(0, 0, bitmap.width, bitmap.height)
        pen(paint, true).drawImage(bitmap.image, Math.round(dst.left), Math.round(dst.top), Math.round(dst.right), Math.round(dst.bottom), s.left, s.top, s.right, s.bottom, null)
    }

    // ---- Colours and shapes
    open fun drawColor(color: Int) {
        val g2 = g ?: return
        val t = g2.transform
        val clip = g2.clip
        g2.transform = AffineTransform()
        g2.clip = null
        g2.composite = AlphaComposite.SrcOver
        g2.color = java.awt.Color(color, true)
        g2.fillRect(0, 0, getWidth(), getHeight())
        g2.transform = t
        g2.clip = clip
    }

    open fun drawRect(left: Float, top: Float, right: Float, bottom: Float, paint: Paint) {
        val g2 = pen(paint)
        val x = Math.round(left)
        val y = Math.round(top)
        val w = Math.round(right - left)
        val h = Math.round(bottom - top)
        if (paint.getStyle() != Paint.Style.STROKE) g2.fillRect(x, y, w, h)
        if (paint.getStyle() != Paint.Style.FILL) g2.drawRect(x, y, w, h)
    }

    open fun drawRect(r: Rect, paint: Paint) = drawRect(r.left.toFloat(), r.top.toFloat(), r.right.toFloat(), r.bottom.toFloat(), paint)
    open fun drawRect(r: RectF, paint: Paint) = drawRect(r.left, r.top, r.right, r.bottom, paint)

    open fun drawRoundRect(rect: RectF, rx: Float, ry: Float, paint: Paint) {
        val g2 = pen(paint)
        val shape = RoundRectangle2D.Float(rect.left, rect.top, rect.width(), rect.height(), rx * 2, ry * 2)
        if (paint.getStyle() != Paint.Style.STROKE) g2.fill(shape)
        if (paint.getStyle() != Paint.Style.FILL) g2.draw(shape)
    }

    open fun drawLine(startX: Float, startY: Float, stopX: Float, stopY: Float, paint: Paint) {
        pen(paint).drawLine(Math.round(startX), Math.round(startY), Math.round(stopX), Math.round(stopY))
    }

    // ---- Text (x: where the line starts, or its middle or end as the paint says; y: its baseline)
    open fun drawText(text: String, x: Float, y: Float, paint: Paint) {
        val g2 = pen(paint)
        g2.font = paint.font()
        val w = g2.fontMetrics.stringWidth(text)
        val at = when (paint.getTextAlign()) { Paint.Align.CENTER -> x - w / 2f; Paint.Align.RIGHT -> x - w; else -> x }
        g2.drawString(text, at, y)
    }

    open fun drawText(text: CharSequence, start: Int, end: Int, x: Float, y: Float, paint: Paint) = drawText(text.subSequence(start, end).toString(), x, y, paint)

    // ---- Moving the sheet
    open fun translate(dx: Float, dy: Float) { g?.translate(dx.toDouble(), dy.toDouble()) }
    open fun scale(sx: Float, sy: Float) { g?.scale(sx.toDouble(), sy.toDouble()) }
    open fun rotate(degrees: Float) { g?.rotate(Math.toRadians(degrees.toDouble())) }
    open fun rotate(degrees: Float, px: Float, py: Float) { g?.rotate(Math.toRadians(degrees.toDouble()), px.toDouble(), py.toDouble()) }

    open fun save(): Int {
        val g2 = g ?: return 0
        saved.add(g2.transform to g2.clip)
        return saved.size - 1
    }

    open fun restore() {
        val g2 = g ?: return
        val (t, clip) = saved.removeLastOrNull() ?: return
        g2.transform = t
        g2.clip = clip
    }

    open fun restoreToCount(saveCount: Int) {
        while (saved.size > maxOf(saveCount, 0)) restore()
    }

    open fun getSaveCount(): Int = saved.size

    open fun clipRect(left: Float, top: Float, right: Float, bottom: Float): Boolean {
        val g2 = g ?: return false
        g2.clip(java.awt.geom.Rectangle2D.Float(left, top, right - left, bottom - top))
        return g2.clipBounds?.isEmpty == false
    }

    open fun clipRect(left: Int, top: Int, right: Int, bottom: Int): Boolean = clipRect(left.toFloat(), top.toFloat(), right.toFloat(), bottom.toFloat())
    open fun clipRect(rect: Rect): Boolean = clipRect(rect.left, rect.top, rect.right, rect.bottom)
    open fun clipRect(rect: RectF): Boolean = clipRect(rect.left, rect.top, rect.right, rect.bottom)
}
