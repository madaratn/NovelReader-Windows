// The engine's Android pictures on a PC (scripts/engine-patches/android-graphics), used as an
// extension's compiled code uses them: a scrambled page put back together, sizes, pixels, text.
// Run on the packaged engine by its build (.github/workflows/build-patched-miwayomi.yml):
//   java -Djava.awt.headless=true -cp miwayomi-all.jar GfxTest.java --webp
// (--webp: WebP must be read too, which needs the reader the engine is built with.)
import android.graphics.*;
import java.awt.image.BufferedImage;
import java.io.*;
import java.nio.ByteBuffer;
import javax.imageio.ImageIO;

public class GfxTest {
    static int fails = 0;
    static void check(boolean ok, String what) { if (!ok) { fails++; System.out.println("FAIL " + what); } else System.out.println("ok   " + what); }
    static boolean near(int a, int b, int tol) { for (int s = 0; s <= 16; s += 8) if (Math.abs(((a >> s) & 0xff) - ((b >> s) & 0xff)) > tol) return false; return true; }
    static byte[] encode(BufferedImage im, String fmt) throws IOException { ByteArrayOutputStream o = new ByteArrayOutputStream(); ImageIO.write(im, fmt, o); return o.toByteArray(); }

    public static void main(String[] a) throws Exception {
        int T = 100, RED = 0xffd02020, GREEN = 0xff20a040, BLUE = 0xff2040d0, YELLOW = 0xffe0d020;
        int[] colours = { RED, GREEN, BLUE, YELLOW };
        // The page as the site serves it: its four pieces out of place (piece i is at place perm[i]).
        int[] perm = { 3, 0, 1, 2 };
        BufferedImage scrambled = new BufferedImage(2 * T, 2 * T, BufferedImage.TYPE_INT_RGB);
        for (int i = 0; i < 4; i++) { int p = perm[i]; for (int y = 0; y < T; y++) for (int x = 0; x < T; x++) scrambled.setRGB((p % 2) * T + x, (p / 2) * T + y, colours[i]); }
        for (String fmt : new String[] { "png", "jpg" }) {
            Bitmap src = BitmapFactory.decodeStream(new ByteArrayInputStream(encode(scrambled, fmt)));
            check(src != null && src.getWidth() == 2 * T && src.getHeight() == 2 * T, fmt + ": decoded " + (src == null ? "null" : src.getWidth() + "x" + src.getHeight()));
            Bitmap out = Bitmap.createBitmap(src.getWidth(), src.getHeight(), Bitmap.Config.ARGB_8888);
            Canvas canvas = new Canvas(out);
            for (int i = 0; i < 4; i++) {
                int p = perm[i];
                Rect from = new Rect((p % 2) * T, (p / 2) * T, (p % 2 + 1) * T, (p / 2 + 1) * T);
                Rect to = new Rect((i % 2) * T, (i / 2) * T, (i % 2 + 1) * T, (i / 2 + 1) * T);
                canvas.drawBitmap(src, from, to, null);
            }
            src.recycle();
            for (Bitmap.CompressFormat f : new Bitmap.CompressFormat[] { Bitmap.CompressFormat.PNG, Bitmap.CompressFormat.JPEG, Bitmap.CompressFormat.WEBP }) {
                ByteArrayOutputStream o = new ByteArrayOutputStream();
                boolean ok = out.compress(f, 100, o);
                BufferedImage back = ImageIO.read(new ByteArrayInputStream(o.toByteArray()));
                boolean right = ok && back != null;
                for (int i = 0; i < 4 && right; i++) right = near(back.getRGB((i % 2) * T + T / 2, (i / 2) * T + T / 2), colours[i], fmt.equals("png") && f == Bitmap.CompressFormat.PNG ? 0 : 6);
                check(right, fmt + " -> pieces back in place, written as " + f + " (" + o.size() + " bytes, " + (o.size() > 2 && (o.toByteArray()[0] & 0xff) == 0xff ? "JPEG" : "PNG") + ")");
            }
        }
        // WebP, as most manga sites serve their pages (32x32, four colours; lossy then lossless).
        String[] webp = { "UklGRnoAAABXRUJQVlA4IG4AAACwBQCdASogACAAPi0SiEKhoSEYBgAYAsS0AE6ZQjgbyv8AP1m/s3OGas9gP1w/kGf9g/h2+eAA/vY/3/50xuGB/f/Wy/wVrb+gSAq+PIViRWbBu/7rUQpWuEOLRnBZO/+yv5tcSmqv7NGkCAAAAA==",
            "UklGRkQAAABXRUJQVlA4TDcAAAAvH8AHAB8gECBWpEuQIk9IQJhgkv/JJIFAMkrII89/sJlDBsJso0lOcpJHcP+I/gdA1e+2qf4CAA==" };
        boolean wantWebp = a.length > 0 && a[0].equals("--webp");
        for (int k = 0; k < webp.length; k++) {
            Bitmap w = BitmapFactory.decodeStream(new ByteArrayInputStream(java.util.Base64.getDecoder().decode(webp[k])));
            if (w == null && !wantWebp) { System.out.println("skip WebP (no reader here)"); continue; }
            boolean right = w != null && w.getWidth() == 32 && w.getHeight() == 32;
            for (int i = 0; i < 4 && right; i++) right = near(w.getPixel((i % 2) * 16 + 8, (i / 2) * 16 + 8), colours[i], k == 0 ? 14 : 0);
            check(right, "WebP " + (k == 0 ? "lossy" : "lossless") + " read");
        }
        // Only the size of a picture.
        BitmapFactory.Options opts = new BitmapFactory.Options();
        opts.inJustDecodeBounds = true;
        byte[] png = encode(scrambled, "png");
        check(BitmapFactory.decodeByteArray(png, 0, png.length, opts) == null && opts.outWidth == 2 * T && opts.outHeight == 2 * T && "image/png".equals(opts.outMimeType), "size only: " + opts.outWidth + "x" + opts.outHeight + " " + opts.outMimeType);
        check(BitmapFactory.decodeStream(new ByteArrayInputStream("not a picture".getBytes())) == null, "what is not a picture gives null");
        // Rectangles are plain fields.
        Rect r = new Rect(); r.set(1, 2, 11, 22); r.left += 1;
        check(r.left == 2 && r.top == 2 && r.width() == 9 && r.height() == 20 && !r.isEmpty() && new Rect().isEmpty(), "Rect fields and sizes");
        Point pt = new Point(3, 4); pt.x += 1; check(pt.x == 4 && pt.y == 4, "Point fields");
        // Pixels.
        Bitmap b = Bitmap.createBitmap(4, 2, Bitmap.Config.ARGB_8888);
        b.eraseColor(0xff102030);
        int[] px = new int[8]; b.getPixels(px, 0, 4, 0, 0, 4, 2);
        check(px[0] == 0xff102030 && px[7] == 0xff102030, "eraseColor and getPixels");
        px[5] = 0xffabcdef; b.setPixels(px, 0, 4, 0, 0, 4, 2);
        check(b.getPixel(1, 1) == 0xffabcdef, "setPixels");
        ByteBuffer raw = ByteBuffer.allocate(4 * 2 * 4);
        for (int i = 0; i < 8; i++) raw.put((byte) 0x11).put((byte) 0x22).put((byte) 0x33).put((byte) 0xff);
        raw.rewind(); b.copyPixelsFromBuffer(raw);
        check(b.getPixel(3, 1) == 0xff112233, "copyPixelsFromBuffer (red, green, blue, alpha)");
        Bitmap copy = b.copy(Bitmap.Config.ARGB_8888, true); copy.setPixel(0, 0, 0xff000000);
        check(b.getPixel(0, 0) == 0xff112233 && copy.getPixel(0, 0) == 0xff000000 && copy.getPixel(1, 0) == 0xff112233, "copy is its own picture");
        Bitmap part = Bitmap.createBitmap(b, 1, 0, 2, 2); check(part.getWidth() == 2 && part.getPixel(0, 0) == 0xff112233, "a part of a picture");
        // The sheet moved, saved and restored; a colour over everything; text.
        Bitmap sheet = Bitmap.createBitmap(40, 40, Bitmap.Config.ARGB_8888);
        Canvas c = new Canvas(sheet);
        c.drawColor(Color.parseColor("#FFFFFF"));
        int saved = c.save(); c.translate(10f, 20f);
        Bitmap dot = Bitmap.createBitmap(5, 5, Bitmap.Config.ARGB_8888); dot.eraseColor(Color.RED);
        c.drawBitmap(dot, 0f, 0f, null);
        c.restore();
        c.drawBitmap(dot, 0f, 0f, null);
        check(sheet.getPixel(12, 22) == Color.RED && sheet.getPixel(2, 2) == Color.RED && sheet.getPixel(30, 30) == Color.WHITE && saved == 0, "translate, save, restore, drawColor");
        Paint p = new Paint(Paint.ANTI_ALIAS_FLAG); p.setColor(Color.BLACK); p.setTextSize(14f); p.setStyle(Paint.Style.FILL);
        float w = p.measureText("Chapter 12");
        c.drawText("Hi", 2f, 30f, p);
        boolean ink = false; for (int y = 15; y < 35 && !ink; y++) for (int x = 0; x < 30; x++) if (near(sheet.getPixel(x, y), Color.BLACK, 80)) { ink = true; break; }
        check(w > 20 && ink, "text measured (" + w + ") and drawn");
        check(Color.parseColor("#80ff0000") == 0x80ff0000 && Color.rgb(1, 2, 3) == 0xff010203 && Color.parseColor("red") == Color.RED, "colours");
        System.out.println(fails == 0 ? "ALL OK" : fails + " FAILED");
        System.exit(fails == 0 ? 0 : 1);
    }
}
