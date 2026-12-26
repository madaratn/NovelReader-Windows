package android.graphics

// (NovelReader) Android's rectangles and points: plain fields, read as such by compiled code.
class Rect(
    @JvmField var left: Int = 0,
    @JvmField var top: Int = 0,
    @JvmField var right: Int = 0,
    @JvmField var bottom: Int = 0,
) {
    constructor(r: Rect?) : this(r?.left ?: 0, r?.top ?: 0, r?.right ?: 0, r?.bottom ?: 0)

    fun width(): Int = right - left
    fun height(): Int = bottom - top
    fun isEmpty(): Boolean = left >= right || top >= bottom
    fun centerX(): Int = (left + right) shr 1
    fun centerY(): Int = (top + bottom) shr 1
    fun set(left: Int, top: Int, right: Int, bottom: Int) { this.left = left; this.top = top; this.right = right; this.bottom = bottom }
    fun set(src: Rect) = set(src.left, src.top, src.right, src.bottom)
    fun setEmpty() = set(0, 0, 0, 0)
    fun offset(dx: Int, dy: Int) { left += dx; top += dy; right += dx; bottom += dy }
    fun offsetTo(newLeft: Int, newTop: Int) { right += newLeft - left; bottom += newTop - top; left = newLeft; top = newTop }
    fun inset(dx: Int, dy: Int) { left += dx; top += dy; right -= dx; bottom -= dy }
    fun contains(x: Int, y: Int): Boolean = left < right && top < bottom && x >= left && x < right && y >= top && y < bottom
    override fun equals(other: Any?): Boolean = other is Rect && left == other.left && top == other.top && right == other.right && bottom == other.bottom
    override fun hashCode(): Int = 31 * (31 * (31 * left + top) + right) + bottom
    override fun toString(): String = "Rect($left, $top - $right, $bottom)"
}

class RectF(
    @JvmField var left: Float = 0f,
    @JvmField var top: Float = 0f,
    @JvmField var right: Float = 0f,
    @JvmField var bottom: Float = 0f,
) {
    constructor(r: RectF?) : this(r?.left ?: 0f, r?.top ?: 0f, r?.right ?: 0f, r?.bottom ?: 0f)
    constructor(r: Rect?) : this((r?.left ?: 0).toFloat(), (r?.top ?: 0).toFloat(), (r?.right ?: 0).toFloat(), (r?.bottom ?: 0).toFloat())

    fun width(): Float = right - left
    fun height(): Float = bottom - top
    fun isEmpty(): Boolean = left >= right || top >= bottom
    fun centerX(): Float = (left + right) * 0.5f
    fun centerY(): Float = (top + bottom) * 0.5f
    fun set(left: Float, top: Float, right: Float, bottom: Float) { this.left = left; this.top = top; this.right = right; this.bottom = bottom }
    fun set(src: RectF) = set(src.left, src.top, src.right, src.bottom)
    fun set(src: Rect) = set(src.left.toFloat(), src.top.toFloat(), src.right.toFloat(), src.bottom.toFloat())
    fun offset(dx: Float, dy: Float) { left += dx; top += dy; right += dx; bottom += dy }
    fun inset(dx: Float, dy: Float) { left += dx; top += dy; right -= dx; bottom -= dy }
    override fun toString(): String = "RectF($left, $top, $right, $bottom)"
}

class Point(@JvmField var x: Int = 0, @JvmField var y: Int = 0) {
    constructor(src: Point) : this(src.x, src.y)

    fun set(x: Int, y: Int) { this.x = x; this.y = y }
    fun offset(dx: Int, dy: Int) { x += dx; y += dy }
    override fun equals(other: Any?): Boolean = other is Point && x == other.x && y == other.y
    override fun hashCode(): Int = 31 * x + y
    override fun toString(): String = "Point($x, $y)"
}
