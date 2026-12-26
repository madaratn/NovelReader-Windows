package android.graphics

import java.awt.image.BufferedImage
import java.io.OutputStream
import java.nio.Buffer
import java.nio.ByteBuffer
import java.nio.IntBuffer
import javax.imageio.IIOImage
import javax.imageio.ImageIO
import javax.imageio.ImageWriteParam

// (NovelReader) Android's pictures on a PC, for the manga extensions that put a site's scrambled
// pages back together: decode, copy pieces from one picture to another, encode again. Backed by
// java.awt's BufferedImage (always 8 bits a channel with alpha, whatever the Config asked).
// A picture asked as WebP comes out as JPEG (Java writes no WebP; a page of manga loses nothing
// one can see, and the reader goes by what the bytes are, not by the name of the format).
class Bitmap internal constructor(@JvmField internal var image: BufferedImage, private var cfg: Config?) {

    enum class Config { ALPHA_8, RGB_565, ARGB_4444, ARGB_8888, RGBA_F16, HARDWARE, RGBA_1010102 }

    enum class CompressFormat { JPEG, PNG, WEBP, WEBP_LOSSY, WEBP_LOSSLESS }

    private var recycled = false
    private var mutable = true

    val width: Int get() = image.width
    val height: Int get() = image.height
    val config: Config? get() = cfg
    val byteCount: Int get() = image.width * image.height * 4
    val allocationByteCount: Int get() = byteCount
    val rowBytes: Int get() = image.width * 4

    fun isRecycled(): Boolean = recycled
    fun isMutable(): Boolean = mutable
    fun hasAlpha(): Boolean = image.colorModel.hasAlpha()
    fun setHasAlpha(hasAlpha: Boolean) {}
    fun recycle() { recycled = true }

    fun getPixel(x: Int, y: Int): Int = image.getRGB(x, y)
    fun setPixel(x: Int, y: Int, color: Int) = image.setRGB(x, y, color)

    fun getPixels(pixels: IntArray, offset: Int, stride: Int, x: Int, y: Int, width: Int, height: Int) {
        image.getRGB(x, y, width, height, pixels, offset, stride)
    }

    fun setPixels(pixels: IntArray, offset: Int, stride: Int, x: Int, y: Int, width: Int, height: Int) {
        image.setRGB(x, y, width, height, pixels, offset, stride)
    }

    fun eraseColor(color: Int) {
        val row = IntArray(image.width) { color }
        for (y in 0 until image.height) image.setRGB(0, y, image.width, 1, row, 0, image.width)
    }

    fun copy(config: Config?, isMutable: Boolean): Bitmap {
        val out = BufferedImage(image.width, image.height, BufferedImage.TYPE_INT_ARGB)
        val g = out.createGraphics()
        g.composite = java.awt.AlphaComposite.Src
        g.drawImage(image, 0, 0, null)
        g.dispose()
        return Bitmap(out, config ?: cfg).also { it.mutable = isMutable }
    }

    /** Pixels as Android keeps them in memory: red, green, blue, alpha, one byte each (ARGB_8888). */
    fun copyPixelsFromBuffer(src: Buffer) {
        val w = image.width
        val h = image.height
        val row = IntArray(w)
        when (src) {
            is ByteBuffer -> for (y in 0 until h) {
                for (x in 0 until w) {
                    val r = src.get().toInt() and 0xff
                    val g = src.get().toInt() and 0xff
                    val b = src.get().toInt() and 0xff
                    val a = src.get().toInt() and 0xff
                    row[x] = (a shl 24) or (r shl 16) or (g shl 8) or b
                }
                image.setRGB(0, y, w, 1, row, 0, w)
            }
            is IntBuffer -> for (y in 0 until h) {
                for (x in 0 until w) {
                    val v = src.get() // little-endian RGBA: 0xAABBGGRR
                    row[x] = (v and 0xff00ff00.toInt()) or ((v and 0xff) shl 16) or ((v shr 16) and 0xff)
                }
                image.setRGB(0, y, w, 1, row, 0, w)
            }
            else -> throw UnsupportedOperationException("copyPixelsFromBuffer: " + src.javaClass.name)
        }
    }

    fun copyPixelsToBuffer(dst: Buffer) {
        val w = image.width
        val h = image.height
        val row = IntArray(w)
        when (dst) {
            is ByteBuffer -> for (y in 0 until h) {
                image.getRGB(0, y, w, 1, row, 0, w)
                for (x in 0 until w) {
                    val v = row[x]
                    dst.put((v shr 16).toByte()); dst.put((v shr 8).toByte()); dst.put(v.toByte()); dst.put((v ushr 24).toByte())
                }
            }
            is IntBuffer -> for (y in 0 until h) {
                image.getRGB(0, y, w, 1, row, 0, w)
                for (x in 0 until w) {
                    val v = row[x]
                    dst.put((v and 0xff00ff00.toInt()) or ((v and 0xff) shl 16) or ((v shr 16) and 0xff))
                }
            }
            else -> throw UnsupportedOperationException("copyPixelsToBuffer: " + dst.javaClass.name)
        }
    }

    fun compress(format: CompressFormat, quality: Int, stream: OutputStream): Boolean = try {
        if (format == CompressFormat.PNG) {
            ImageIO.write(image, "png", stream)
        } else {
            // JPEG has no transparency: what is see-through goes on white, like a page.
            val flat = BufferedImage(image.width, image.height, BufferedImage.TYPE_INT_RGB)
            val g = flat.createGraphics()
            g.color = java.awt.Color.WHITE
            g.fillRect(0, 0, flat.width, flat.height)
            g.drawImage(image, 0, 0, null)
            g.dispose()
            val q = (if (format == CompressFormat.JPEG) quality else maxOf(quality, 90)).coerceIn(1, 100)
            val writer = ImageIO.getImageWritersByFormatName("jpeg").next()
            val param = writer.defaultWriteParam
            param.compressionMode = ImageWriteParam.MODE_EXPLICIT
            param.compressionQuality = q / 100f
            val out = ImageIO.createImageOutputStream(stream)
            try {
                writer.output = out
                writer.write(null, IIOImage(flat, null, null), param)
            } finally {
                writer.dispose()
                out.flush()
            }
            true
        }
    } catch (e: Throwable) {
        System.err.println("[novelreader] Bitmap.compress(" + format + "): " + e)
        false
    }

    companion object {
        @JvmStatic
        fun createBitmap(width: Int, height: Int, config: Config?): Bitmap =
            Bitmap(BufferedImage(width, height, BufferedImage.TYPE_INT_ARGB), config ?: Config.ARGB_8888)

        @JvmStatic
        fun createBitmap(source: Bitmap): Bitmap = source.copy(source.config, false)

        @JvmStatic
        fun createBitmap(source: Bitmap, x: Int, y: Int, width: Int, height: Int): Bitmap {
            val out = BufferedImage(width, height, BufferedImage.TYPE_INT_ARGB)
            val g = out.createGraphics()
            g.composite = java.awt.AlphaComposite.Src
            g.drawImage(source.image, 0, 0, width, height, x, y, x + width, y + height, null)
            g.dispose()
            return Bitmap(out, source.config)
        }

        @JvmStatic
        fun createBitmap(colors: IntArray, width: Int, height: Int, config: Config?): Bitmap =
            createBitmap(width, height, config).also { it.image.setRGB(0, 0, width, height, colors, 0, width) }

        @JvmStatic
        fun createScaledBitmap(src: Bitmap, dstWidth: Int, dstHeight: Int, filter: Boolean): Bitmap {
            val out = BufferedImage(dstWidth, dstHeight, BufferedImage.TYPE_INT_ARGB)
            val g = out.createGraphics()
            g.composite = java.awt.AlphaComposite.Src
            g.setRenderingHint(java.awt.RenderingHints.KEY_INTERPOLATION, if (filter) java.awt.RenderingHints.VALUE_INTERPOLATION_BILINEAR else java.awt.RenderingHints.VALUE_INTERPOLATION_NEAREST_NEIGHBOR)
            g.drawImage(src.image, 0, 0, dstWidth, dstHeight, null)
            g.dispose()
            return Bitmap(out, src.config)
        }
    }
}
