package android.graphics

import java.awt.image.BufferedImage
import java.io.ByteArrayInputStream
import java.io.File
import java.io.InputStream
import javax.imageio.ImageIO
import javax.imageio.spi.IIORegistry
import javax.imageio.spi.ImageReaderSpi

// (NovelReader) Pictures read on a PC (see Bitmap): JPEG, PNG, GIF and BMP by Java itself, WebP
// by the TwelveMonkeys reader the engine is built with. What cannot be read gives null, as on
// Android.
object BitmapFactory {

    init {
        // A fat JAR keeps one list of picture readers among those of its libraries: the WebP reader
        // is named here so that it is there whichever list won.
        try {
            val spi = Class.forName("com.twelvemonkeys.imageio.plugins.webp.WebPImageReaderSpi").getDeclaredConstructor().newInstance() as ImageReaderSpi
            IIORegistry.getDefaultInstance().registerServiceProvider(spi, ImageReaderSpi::class.java)
        } catch (_: Throwable) {
        }
        ImageIO.setUseCache(false)
    }

    private fun decode(input: InputStream?, opts: Options?): Bitmap? {
        if (input == null) return null
        return try {
            val stream = ImageIO.createImageInputStream(input) ?: return null
            stream.use {
                val readers = ImageIO.getImageReaders(it)
                if (!readers.hasNext()) return null
                val reader = readers.next()
                try {
                    reader.input = it
                    val w = reader.getWidth(0)
                    val h = reader.getHeight(0)
                    opts?.outWidth = w
                    opts?.outHeight = h
                    opts?.outMimeType = "image/" + reader.formatName.lowercase().replace("jpg", "jpeg")
                    if (opts?.inJustDecodeBounds == true) return null
                    val read = reader.read(0) ?: return null
                    val argb = if (read.type == BufferedImage.TYPE_INT_ARGB) read else BufferedImage(read.width, read.height, BufferedImage.TYPE_INT_ARGB).also { out ->
                        val g = out.createGraphics()
                        g.composite = java.awt.AlphaComposite.Src
                        g.drawImage(read, 0, 0, null)
                        g.dispose()
                    }
                    Bitmap(argb, opts?.inPreferredConfig ?: Bitmap.Config.ARGB_8888)
                } finally {
                    reader.dispose()
                }
            }
        } catch (e: Throwable) {
            System.err.println("[novelreader] BitmapFactory: " + e)
            null
        }
    }

    @JvmStatic
    fun decodeStream(inputStream: InputStream?): Bitmap? = decode(inputStream, null)

    @JvmStatic
    fun decodeStream(inputStream: InputStream?, outPadding: Rect?, opts: Options?): Bitmap? = decode(inputStream, opts)

    @JvmStatic
    fun decodeFile(pathName: String?): Bitmap? = decodeFile(pathName, null)

    @JvmStatic
    fun decodeFile(pathName: String?, opts: Options?): Bitmap? =
        if (pathName == null) null else try { File(pathName).inputStream().use { decode(it, opts) } } catch (_: Throwable) { null }

    @JvmStatic
    fun decodeByteArray(data: ByteArray?, offset: Int, length: Int): Bitmap? = decodeByteArray(data, offset, length, null)

    @JvmStatic
    fun decodeByteArray(data: ByteArray?, offset: Int, length: Int, opts: Options?): Bitmap? =
        if (data == null) null else decode(ByteArrayInputStream(data, offset, length), opts)

    class Options {
        @JvmField var inPreferredConfig: Bitmap.Config? = null
        @JvmField var inSampleSize: Int = 1
        @JvmField var inJustDecodeBounds: Boolean = false
        @JvmField var inMutable: Boolean = false
        @JvmField var inScaled: Boolean = false
        @JvmField var inDensity: Int = 0
        @JvmField var inTargetDensity: Int = 0
        @JvmField var outWidth: Int = 0
        @JvmField var outHeight: Int = 0
        @JvmField var outMimeType: String? = null
    }
}
