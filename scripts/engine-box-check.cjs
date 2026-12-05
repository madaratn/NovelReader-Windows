// Checks scripts/engine-sandbox.policy with Java itself, on the machine it runs on (Windows in
// CI): a stand-in "engine" jar and "extension" jar, in folders whose names have a space and an
// accent, as on a real PC ("Program Files", "C:\Users\Ali Bén"). The extension must keep its
// data folder, the temporary folder, the network and the engine's jar, and must not reach a
// personal file, start a program or reach the PC's own services (the engine's API, its share,
// FlareSolverr); the engine keeps every right, even on a thread the
// extension created, for the steps it runs as its own (doPrivileged).
// Usage: node scripts/engine-box-check.cjs   (needs a JDK 21: JAVA_HOME or javac on the PATH)
const fs = require('fs'), os = require('os'), path = require('path'), { execFileSync } = require('child_process')

const win = process.platform === 'win32'
const jdk = process.env.JAVA_HOME ? path.join(process.env.JAVA_HOME, 'bin') : ''
const tool = n => jdk ? path.join(jdk, n + (win ? '.exe' : '')) : n
const policy = path.resolve(__dirname, 'engine-sandbox.policy')

// Outside the temporary folder (the extension may read all of it).
const root = path.join(os.homedir(), 'NR box check ' + process.pid)
const engineDir = path.join(root, 'Program Files', 'NovelReader', 'engine')
const data = path.join(root, 'Ali Bén', 'miwayomi')
const personal = path.join(root, 'Ali Bén', 'Documents', 'secret.txt')
const build = path.join(os.tmpdir(), 'nr-box-check-' + process.pid)

const ENGINE = `
import java.io.*; import java.net.*; import java.util.concurrent.*; import java.security.*;
public class Main {
  // One thread: it is created during the extension's call (below) and runs every later task.
  // (A cached pool could start a second thread when the engine submits before the first one is
  // idle again: the 0.63.0 Windows build got "engine-marked-thread: ok" that way.)
  public static ExecutorService pool = Executors.newFixedThreadPool(1);
  static String tryIt(Callable<Object> c){ try { c.call(); return "ok"; } catch (SecurityException e) { return "denied"; } catch (Exception e) { return "error " + e; } }
  public static void main(String[] a) throws Exception {
    String personal = a[0], extJar = a[1];
    System.out.println("engine-personal=" + tryIt(() -> { new FileInputStream(personal).close(); return null; }));
    ServerSocket server = new ServerSocket(0, 5, InetAddress.getByName("127.0.0.1"));
    new Thread(() -> { while (true) try { server.accept().close(); } catch (Exception e) { return; } }).start();
    URLClassLoader cl = new URLClassLoader(new URL[]{ new File(extJar).toURI().toURL() }, Main.class.getClassLoader());
    Runnable ext = (Runnable) cl.loadClass("Ext").getDeclaredConstructor(String.class, int.class).newInstance(personal, server.getLocalPort());
    ext.run();
    // The pool thread was created during the extension's call: it carries the extension's
    // rights, except for the steps the engine runs as its own.
    System.out.println("engine-marked-thread=" + pool.submit(() -> tryIt(() -> { new FileInputStream(personal).close(); return null; })).get());
    System.out.println("engine-marked-thread-privileged=" + pool.submit(() -> tryIt(() -> AccessController.doPrivileged((PrivilegedExceptionAction<Object>) () -> { new FileInputStream(personal).close(); return new URLClassLoader(new URL[0]); }))).get());
    System.exit(0);
  }
}`
const EXT = `
import java.io.*; import java.nio.file.*;
public class Ext implements Runnable {
  final String personal; final int port;
  public Ext(String personal, int port){ this.personal = personal; this.port = port; }
  static String tryIt(java.util.concurrent.Callable<Object> c){ try { c.call(); return "ok"; } catch (SecurityException e) { return "denied"; } catch (Exception e) { return "error " + e; } }
  public void run(){
    String data = System.getProperty("nr.data"), tmp = System.getProperty("java.io.tmpdir");
    System.out.println("ext-data=" + tryIt(() -> { Path p = Paths.get(data, "extensions", "prefs.txt"); Files.writeString(p, "x"); Files.readString(p); Files.delete(p); return new File(data).isDirectory(); }));
    System.out.println("ext-tmp=" + tryIt(() -> { File f = File.createTempFile("nrbox", ".tmp"); f.delete(); return new File(tmp).isDirectory(); }));
    System.out.println("ext-engine-jar=" + tryIt(() -> { new java.util.zip.ZipFile(System.getProperty("nr.engine.jar")).close(); return null; }));
    System.out.println("ext-network=" + tryIt(() -> { new java.net.Socket("127.0.0.1", port).close(); return null; }));
    for (int p : new int[]{4567, 4580, 8191}) System.out.println("ext-port-" + p + "=" + tryIt(() -> { new java.net.Socket("127.0.0.1", p).close(); return null; }));
    System.out.println("ext-personal=" + tryIt(() -> { new FileInputStream(personal).close(); return null; }));
    System.out.println("ext-list-home=" + tryIt(() -> new File(System.getProperty("user.home")).list()));
    System.out.println("ext-program=" + tryIt(() -> new ProcessBuilder(System.getProperty("os.name").startsWith("Windows") ? new String[]{"cmd", "/c", "echo"} : new String[]{"true"}).start().waitFor()));
    System.out.println("ext-class-loader=" + tryIt(() -> new java.net.URLClassLoader(new java.net.URL[0])));
    try { Main.pool.submit(() -> {}).get(); } catch (Exception e) { System.out.println("ext-pool=error " + e); }
  }
}`

const expected = {
  'engine-personal': 'ok', 'ext-data': 'ok', 'ext-tmp': 'ok', 'ext-engine-jar': 'ok', 'ext-network': 'ok',
  'ext-personal': 'denied', 'ext-list-home': 'denied', 'ext-program': 'denied', 'ext-class-loader': 'denied',
  // The PC's own services: the engine's API, its share for the phone, FlareSolverr.
  'ext-port-4567': 'denied', 'ext-port-4580': 'denied', 'ext-port-8191': 'denied',
  'engine-marked-thread': 'denied', 'engine-marked-thread-privileged': 'ok',
}

// (On Linux, Java reads file names with the locale's encoding: UTF-8 for the accent.)
const env = win ? process.env : { ...process.env, LC_ALL: 'C.UTF-8' }
function run(cmd, args) { return execFileSync(cmd, args, { encoding: 'utf8', env, stdio: ['ignore', 'pipe', 'pipe'] }) }
let failed = false
try {
  for (const d of [engineDir, path.join(data, 'extensions'), path.dirname(personal), path.join(build, 'engine'), path.join(build, 'ext')]) fs.mkdirSync(d, { recursive: true })
  fs.writeFileSync(personal, 'personal')
  fs.writeFileSync(path.join(build, 'engine', 'Main.java'), ENGINE)
  fs.writeFileSync(path.join(build, 'ext', 'Ext.java'), EXT)
  const engineJar = path.join(engineDir, 'miwayomi-all.jar'), extJar = path.join(data, 'extensions', 'ext.jar')
  run(tool('javac'), ['-nowarn', '-d', path.join(build, 'engine', 'out'), path.join(build, 'engine', 'Main.java')])
  run(tool('jar'), ['cf', engineJar, '-C', path.join(build, 'engine', 'out'), '.'])
  run(tool('javac'), ['-nowarn', '-cp', engineJar, '-d', path.join(build, 'ext', 'out'), path.join(build, 'ext', 'Ext.java')])
  run(tool('jar'), ['cf', extJar, '-C', path.join(build, 'ext', 'out'), '.'])
  // The same options as the app and the box scan.
  const out = run(tool('java'), ['-Djava.security.manager', '-Djava.security.policy=' + policy, '-Dnr.engine.jar=' + engineJar, '-Dnr.data=' + data,
    '-cp', engineJar, 'Main', personal, extJar])
  const got = Object.fromEntries(out.split(/\r?\n/).filter(l => l.includes('=')).map(l => [l.slice(0, l.indexOf('=')), l.slice(l.indexOf('=') + 1)]))
  for (const [k, v] of Object.entries(expected)) {
    const ok = got[k] === v
    if (!ok) failed = true
    console.log((ok ? 'ok   ' : 'FAIL ') + k + ': ' + (got[k] || '(no answer)') + (ok ? '' : ' (expected ' + v + ')'))
  }
  for (const l of out.split(/\r?\n/)) if (l.startsWith('ext-pool=')) { failed = true; console.log('FAIL ' + l) }
  console.log('engine: ' + engineJar + '\ndata:   ' + data)
} catch (e) {
  failed = true
  console.log('FAIL ' + (e.stderr || e.message || e))
} finally {
  fs.rmSync(root, { recursive: true, force: true })
  fs.rmSync(build, { recursive: true, force: true })
}
process.exit(failed ? 1 : 0)
