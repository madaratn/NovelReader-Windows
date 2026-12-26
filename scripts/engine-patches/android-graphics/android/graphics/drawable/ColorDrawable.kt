package android.graphics.drawable

// (NovelReader) A plain colour as a drawable (asked by the extensions' own settings and check screens).
open class ColorDrawable() : Drawable() {
    private var color: Int = 0

    constructor(color: Int) : this() {
        this.color = color
    }

    open fun getColor(): Int = color
    open fun setColor(color: Int) { this.color = color }
    override fun draw(canvas: Any?) {
        (canvas as? android.graphics.Canvas)?.drawColor(color)
    }
}
