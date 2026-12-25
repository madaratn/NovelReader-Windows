package android.graphics

import java.awt.Font
import java.awt.image.BufferedImage

// (NovelReader) What is drawn with, on a PC (see Canvas): a colour, a line width, a font.
open class Paint() {

    enum class Style { FILL, STROKE, FILL_AND_STROKE }
    enum class Align { LEFT, CENTER, RIGHT }
    enum class Join { MITER, ROUND, BEVEL }
    enum class Cap { BUTT, ROUND, SQUARE }

    class FontMetrics {
        @JvmField var top: Float = 0f
        @JvmField var ascent: Float = 0f
        @JvmField var descent: Float = 0f
        @JvmField var bottom: Float = 0f
        @JvmField var leading: Float = 0f
    }

    class FontMetricsInt {
        @JvmField var top: Int = 0
        @JvmField var ascent: Int = 0
        @JvmField var descent: Int = 0
        @JvmField var bottom: Int = 0
        @JvmField var leading: Int = 0
    }

    private var flags = 0
    private var color = 0xff000000.toInt()
    private var style = Style.FILL
    private var strokeWidth = 0f
    private var strokeMiter = 4f
    private var join = Join.MITER
    private var cap = Cap.BUTT
    private var textSize = 12f
    private var textScaleX = 1f
    private var align = Align.LEFT
    private var typeface: Typeface? = null

    constructor(flags: Int) : this() {
        this.flags = flags
    }

    constructor(paint: Paint?) : this() {
        if (paint != null) set(paint)
    }

    open fun set(src: Paint) {
        flags = src.flags; color = src.color; style = src.style; strokeWidth = src.strokeWidth; strokeMiter = src.strokeMiter
        join = src.join; cap = src.cap; textSize = src.textSize; textScaleX = src.textScaleX; align = src.align; typeface = src.typeface
    }

    open fun getFlags(): Int = flags
    open fun setFlags(flags: Int) { this.flags = flags }
    open fun isAntiAlias(): Boolean = flags and ANTI_ALIAS_FLAG != 0
    open fun setAntiAlias(aa: Boolean) { flags = if (aa) flags or ANTI_ALIAS_FLAG else flags and ANTI_ALIAS_FLAG.inv() }
    open fun isFilterBitmap(): Boolean = flags and FILTER_BITMAP_FLAG != 0
    open fun setFilterBitmap(filter: Boolean) { flags = if (filter) flags or FILTER_BITMAP_FLAG else flags and FILTER_BITMAP_FLAG.inv() }
    open fun setDither(dither: Boolean) {}
    open fun getColor(): Int = color
    open fun setColor(color: Int) { this.color = color }
    open fun getAlpha(): Int = color ushr 24
    open fun setAlpha(a: Int) { color = (color and 0x00ffffff) or ((a and 0xff) shl 24) }
    open fun setARGB(a: Int, r: Int, g: Int, b: Int) { color = Color.argb(a, r, g, b) }
    open fun getStyle(): Style = style
    open fun setStyle(style: Style) { this.style = style }
    open fun getStrokeWidth(): Float = strokeWidth
    open fun setStrokeWidth(width: Float) { strokeWidth = width }
    open fun getStrokeMiter(): Float = strokeMiter
    open fun setStrokeMiter(miter: Float) { strokeMiter = miter }
    open fun getStrokeJoin(): Join = join
    open fun setStrokeJoin(join: Join) { this.join = join }
    open fun getStrokeCap(): Cap = cap
    open fun setStrokeCap(cap: Cap) { this.cap = cap }
    open fun getTextSize(): Float = textSize
    open fun setTextSize(textSize: Float) { this.textSize = textSize }
    open fun getTextScaleX(): Float = textScaleX
    open fun setTextScaleX(scaleX: Float) { textScaleX = scaleX }
    open fun getTextAlign(): Align = align
    open fun setTextAlign(align: Align) { this.align = align }
    open fun getTypeface(): Typeface? = typeface
    open fun setTypeface(typeface: Typeface?): Typeface? { this.typeface = typeface; return typeface }

    internal fun font(): Font = (typeface ?: Typeface.DEFAULT).font.deriveFont(textSize)

    private fun metrics(): java.awt.FontMetrics = scratch.getFontMetrics(font())

    open fun measureText(text: String): Float = metrics().stringWidth(text) * textScaleX
    open fun measureText(text: CharSequence, start: Int, end: Int): Float = measureText(text.subSequence(start, end).toString())

    open fun getFontMetrics(): FontMetrics = FontMetrics().also { getFontMetrics(it) }

    open fun getFontMetrics(m: FontMetrics?): Float {
        val fm = metrics()
        if (m != null) {
            m.ascent = -fm.ascent.toFloat(); m.descent = fm.descent.toFloat(); m.leading = fm.leading.toFloat()
            m.top = -fm.maxAscent.toFloat(); m.bottom = fm.maxDescent.toFloat()
        }
        return (fm.ascent + fm.descent + fm.leading).toFloat()
    }

    open fun getFontSpacing(): Float = getFontMetrics(null)
    open fun descent(): Float = metrics().descent.toFloat()
    open fun ascent(): Float = -metrics().ascent.toFloat()

    companion object {
        const val ANTI_ALIAS_FLAG = 1
        const val FILTER_BITMAP_FLAG = 2
        const val DITHER_FLAG = 4
        const val LINEAR_TEXT_FLAG = 64
        const val SUBPIXEL_TEXT_FLAG = 128

        // (A sheet only to measure text on.)
        private val scratch by lazy { BufferedImage(1, 1, BufferedImage.TYPE_INT_ARGB).createGraphics() }
    }
}

open class Typeface internal constructor(internal val font: Font) {

    open fun getStyle(): Int = font.style
    open fun isBold(): Boolean = font.isBold
    open fun isItalic(): Boolean = font.isItalic

    companion object {
        const val NORMAL = 0
        const val BOLD = 1
        const val ITALIC = 2
        const val BOLD_ITALIC = 3

        @JvmField val DEFAULT = Typeface(Font(Font.SANS_SERIF, Font.PLAIN, 12))
        @JvmField val DEFAULT_BOLD = Typeface(Font(Font.SANS_SERIF, Font.BOLD, 12))
        @JvmField val SANS_SERIF = Typeface(Font(Font.SANS_SERIF, Font.PLAIN, 12))
        @JvmField val SERIF = Typeface(Font(Font.SERIF, Font.PLAIN, 12))
        @JvmField val MONOSPACE = Typeface(Font(Font.MONOSPACED, Font.PLAIN, 12))

        @JvmStatic
        fun create(family: Typeface?, style: Int): Typeface = Typeface((family ?: DEFAULT).font.deriveFont(style and 3))

        @JvmStatic
        fun create(familyName: String?, style: Int): Typeface = Typeface(Font(familyName ?: Font.SANS_SERIF, style and 3, 12))

        @JvmStatic
        fun defaultFromStyle(style: Int): Typeface = create(DEFAULT, style)

        @JvmStatic
        fun createFromFile(file: java.io.File?): Typeface = try {
            Typeface(Font.createFont(Font.TRUETYPE_FONT, file))
        } catch (_: Throwable) {
            DEFAULT
        }

        @JvmStatic
        fun createFromFile(path: String?): Typeface = createFromFile(path?.let { java.io.File(it) })
    }
}

object Color {
    const val BLACK = 0xff000000.toInt()
    const val DKGRAY = 0xff444444.toInt()
    const val GRAY = 0xff888888.toInt()
    const val LTGRAY = 0xffcccccc.toInt()
    const val WHITE = 0xffffffff.toInt()
    const val RED = 0xffff0000.toInt()
    const val GREEN = 0xff00ff00.toInt()
    const val BLUE = 0xff0000ff.toInt()
    const val YELLOW = 0xffffff00.toInt()
    const val CYAN = 0xff00ffff.toInt()
    const val MAGENTA = 0xffff00ff.toInt()
    const val TRANSPARENT = 0

    private val names = mapOf(
        "black" to BLACK, "darkgray" to DKGRAY, "gray" to GRAY, "lightgray" to LTGRAY, "white" to WHITE, "red" to RED, "green" to GREEN,
        "blue" to BLUE, "yellow" to YELLOW, "cyan" to CYAN, "magenta" to MAGENTA, "aqua" to CYAN, "fuchsia" to MAGENTA, "darkgrey" to DKGRAY,
        "grey" to GRAY, "lightgrey" to LTGRAY, "lime" to GREEN, "maroon" to 0xff800000.toInt(), "navy" to 0xff000080.toInt(),
        "olive" to 0xff808000.toInt(), "purple" to 0xff800080.toInt(), "silver" to 0xffc0c0c0.toInt(), "teal" to 0xff008080.toInt(),
    )

    @JvmStatic fun alpha(color: Int): Int = color ushr 24
    @JvmStatic fun red(color: Int): Int = (color shr 16) and 0xff
    @JvmStatic fun green(color: Int): Int = (color shr 8) and 0xff
    @JvmStatic fun blue(color: Int): Int = color and 0xff
    @JvmStatic fun rgb(red: Int, green: Int, blue: Int): Int = 0xff000000.toInt() or ((red and 0xff) shl 16) or ((green and 0xff) shl 8) or (blue and 0xff)
    @JvmStatic fun argb(alpha: Int, red: Int, green: Int, blue: Int): Int = ((alpha and 0xff) shl 24) or ((red and 0xff) shl 16) or ((green and 0xff) shl 8) or (blue and 0xff)

    /** "#RRGGBB", "#AARRGGBB" or a colour's name, as on Android (anything else is refused). */
    @JvmStatic
    fun parseColor(colorString: String): Int {
        if (colorString.startsWith("#")) {
            val v = colorString.substring(1).toLong(16)
            return when (colorString.length) {
                7 -> (v or 0xff000000L).toInt()
                9 -> v.toInt()
                else -> throw IllegalArgumentException("Unknown color")
            }
        }
        return names[colorString.lowercase()] ?: throw IllegalArgumentException("Unknown color")
    }
}
