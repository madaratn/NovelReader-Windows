package com.madaratn.novelreader;

import android.os.Handler;
import android.os.Looper;
import android.util.Base64;
import ai.onnxruntime.OnnxTensor;
import ai.onnxruntime.OrtEnvironment;
import ai.onnxruntime.OrtSession;
import com.getcapacitor.JSArray;
import com.getcapacitor.JSObject;
import com.getcapacitor.Plugin;
import com.getcapacitor.PluginCall;
import com.getcapacitor.PluginMethod;
import com.getcapacitor.annotation.CapacitorPlugin;
import java.io.File;
import java.io.FileOutputStream;
import java.io.InputStream;
import java.net.HttpURLConnection;
import java.net.URL;
import java.nio.ByteBuffer;
import java.nio.ByteOrder;
import java.nio.FloatBuffer;
import java.nio.LongBuffer;
import java.nio.charset.StandardCharsets;
import java.security.MessageDigest;
import java.util.HashMap;
import java.util.Map;
import java.util.concurrent.ExecutorService;
import java.util.concurrent.Executors;
import org.json.JSONObject;

/**
 * The literature voices on the phone (src/lib/voices/): the model file is downloaded once into the
 * app's files (checked against its SHA-256 while it comes), and ONNX Runtime runs it natively on a
 * thread of its own, with the processor's big cores: token ids, a style and a speed in, the sound
 * out (16-bit, 24 000 samples a second, in base64). The page plays it (Web Audio) and keeps the app
 * going meanwhile (TtsPlugin.hold). The model is let go after a few minutes without reading (it
 * takes about 300 MB of memory).
 */
@CapacitorPlugin(name = "Voices")
public class VoicesPlugin extends Plugin {
    static final String BASE = "https://github.com/madaratn/NovelReader-Windows/releases/download/voices-model/";
    static final long IDLE = 3 * 60 * 1000L;
    private final ExecutorService runner = Executors.newSingleThreadExecutor();
    private final ExecutorService downloads = Executors.newSingleThreadExecutor();
    private final Handler main = new Handler(Looper.getMainLooper());
    private final Runnable idle = () -> runner.execute(this::close);
    private OrtEnvironment env;
    private OrtSession session;
    private Boolean engine;
    private volatile boolean installing = false;

    private File dir() { return new File(getContext().getFilesDir(), "voices"); }

    private JSONObject meta() {
        try {
            File f = new File(dir(), "model.json");
            if (!f.exists()) return null;
            byte[] b = java.nio.file.Files.readAllBytes(f.toPath());
            return new JSONObject(new String(b, StandardCharsets.UTF_8));
        } catch (Exception e) { return null; }
    }

    private File modelFile() {
        JSONObject m = meta();
        if (m == null) return null;
        String name = m.optString("name", "");
        if (!name.matches("[\\w.-]+")) return null;
        File f = new File(dir(), name);
        return f.exists() && f.length() == m.optLong("size", -1) ? f : null;
    }

    /** ONNX Runtime's native library is in the app for this phone's processor (not on 32-bit ones). */
    private synchronized boolean engineLoads() {
        if (engine == null) {
            try { OrtEnvironment.getEnvironment(); engine = true; }
            catch (Throwable t) { engine = false; android.util.Log.w("NovelReader", "voices engine: " + t); }
        }
        return engine;
    }

    /** The engine's library came with the app for this phone's processor: seen without loading it
     *  (the reading panel asks each time it opens). (Libraries are unpacked: app/build.gradle.) */
    private boolean libPresent() {
        String d = getContext().getApplicationInfo().nativeLibraryDir;
        return d != null && new File(d, "libonnxruntime.so").exists();
    }

    @PluginMethod
    public void model(PluginCall call) {
        JSObject r = new JSObject();
        Boolean known;
        synchronized (this) { known = engine; }
        boolean ok = known != null ? known : (libPresent() || engineLoads());
        r.put("ready", ok && modelFile() != null);
        r.put("engine", ok);
        call.resolve(r);
    }

    @PluginMethod
    public void install(PluginCall call) {
        String url = call.getString("url", ""), sha = call.getString("sha256", "");
        // (A number from the page may come as an Integer: optLong takes any.)
        long size = call.getData().optLong("size", 0L);
        String name = url.startsWith(BASE) ? url.substring(BASE.length()) : "";
        if (!name.matches("[\\w.-]+") || !sha.matches("[0-9a-f]{64}") || size <= 0) { fail(call, "not a voices file"); return; }
        if (!engineLoads()) { fail(call, "engine"); return; }
        if (installing) { fail(call, "already downloading"); return; }
        installing = true;
        downloads.execute(() -> {
            File part = new File(dir(), name + ".part");
            try {
                JSONObject m = meta();
                if (modelFile() != null && m != null && sha.equals(m.optString("sha256"))) { ok(call); return; }
                dir().mkdirs();
                HttpURLConnection c = (HttpURLConnection) new URL(url).openConnection();
                c.setInstanceFollowRedirects(true);
                c.setConnectTimeout(30000);
                c.setReadTimeout(60000);
                if (c.getResponseCode() != 200) throw new Exception("HTTP " + c.getResponseCode());
                MessageDigest md = MessageDigest.getInstance("SHA-256");
                long done = 0, said = 0;
                try (InputStream in = c.getInputStream(); FileOutputStream out = new FileOutputStream(part)) {
                    byte[] buf = new byte[1 << 16];
                    int n;
                    while ((n = in.read(buf)) > 0) {
                        done += n;
                        if (done > size) throw new Exception("larger than announced");
                        md.update(buf, 0, n);
                        out.write(buf, 0, n);
                        long now = System.currentTimeMillis();
                        if (now - said > 200) { said = now; progress(done); }
                    }
                } finally { c.disconnect(); }
                StringBuilder hex = new StringBuilder();
                for (byte b : md.digest()) hex.append(String.format("%02x", b));
                if (done != size || !hex.toString().equals(sha)) throw new Exception("the file is not the expected one");
                runner.execute(this::close);
                File dest = new File(dir(), name);
                if (!part.renameTo(dest)) throw new Exception("could not keep the file");
                JSONObject meta = new JSONObject();
                meta.put("name", name); meta.put("sha256", sha); meta.put("size", size);
                try (FileOutputStream out = new FileOutputStream(new File(dir(), "model.json"))) { out.write(meta.toString().getBytes(StandardCharsets.UTF_8)); }
                progress(done);
                ok(call);
            } catch (Exception e) {
                part.delete();
                fail(call, String.valueOf(e.getMessage()));
            } finally { installing = false; }
        });
    }

    private void progress(long done) {
        JSObject p = new JSObject();
        p.put("done", done);
        notifyListeners("progress", p);
    }
    private static void ok(PluginCall call) { JSObject r = new JSObject(); r.put("ok", true); call.resolve(r); }
    private static void fail(PluginCall call, String error) { JSObject r = new JSObject(); r.put("ok", false); r.put("error", error); call.resolve(r); }

    @PluginMethod
    public void synth(PluginCall call) {
        JSArray ids = call.getArray("ids"), style = call.getArray("style");
        double speed = call.getDouble("speed", 1.0);
        main.removeCallbacks(idle);
        main.postDelayed(idle, IDLE);
        runner.execute(() -> {
            try {
                if (ids == null || style == null || ids.length() < 1 || ids.length() > 510 || style.length() != 256) throw new Exception("bad input");
                File model = modelFile();
                if (model == null) throw new Exception("the voices are not downloaded");
                if (session == null) {
                    env = OrtEnvironment.getEnvironment();
                    OrtSession.SessionOptions o = new OrtSession.SessionOptions();
                    o.setIntraOpNumThreads(Math.max(1, Math.min(4, Runtime.getRuntime().availableProcessors() - 1)));
                    o.setOptimizationLevel(OrtSession.SessionOptions.OptLevel.ALL_OPT);
                    session = env.createSession(model.getAbsolutePath(), o);
                }
                long[] tokens = new long[ids.length() + 2];
                for (int i = 0; i < ids.length(); i++) tokens[i + 1] = ids.getLong(i);
                float[] st = new float[256];
                for (int i = 0; i < 256; i++) st[i] = (float) style.getDouble(i);
                float sp = (float) Math.max(0.5, Math.min(2.0, speed));
                Map<String, OnnxTensor> in = new HashMap<>();
                in.put("tokens", OnnxTensor.createTensor(env, LongBuffer.wrap(tokens), new long[] {1, tokens.length}));
                in.put("style", OnnxTensor.createTensor(env, FloatBuffer.wrap(st), new long[] {1, 256}));
                in.put("speed", OnnxTensor.createTensor(env, FloatBuffer.wrap(new float[] {sp}), new long[] {1}));
                byte[] pcm;
                try (OrtSession.Result r = session.run(in)) {
                    FloatBuffer a = ((OnnxTensor) r.get(0)).getFloatBuffer();
                    ByteBuffer out = ByteBuffer.allocate(a.remaining() * 2).order(ByteOrder.LITTLE_ENDIAN);
                    while (a.hasRemaining()) out.putShort((short) Math.max(-32768, Math.min(32767, Math.round(a.get() * 32767f))));
                    pcm = out.array();
                } finally { for (OnnxTensor t : in.values()) t.close(); }
                JSObject res = new JSObject();
                res.put("pcm", Base64.encodeToString(pcm, Base64.NO_WRAP));
                res.put("rate", 24000);
                call.resolve(res);
            } catch (Throwable e) {
                call.reject(String.valueOf(e.getMessage()));
            }
        });
    }

    private void close() {
        try { if (session != null) session.close(); } catch (Exception ignored) {}
        session = null;
    }

    @PluginMethod
    public void release(PluginCall call) { main.removeCallbacks(idle); runner.execute(this::close); call.resolve(); }

    @PluginMethod
    public void remove(PluginCall call) {
        main.removeCallbacks(idle);
        runner.execute(() -> {
            close();
            File[] fs = dir().listFiles();
            if (fs != null) for (File f : fs) f.delete();
            call.resolve();
        });
    }

    @Override
    protected void handleOnDestroy() { main.removeCallbacks(idle); runner.execute(this::close); }
}
