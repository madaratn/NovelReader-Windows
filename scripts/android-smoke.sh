#!/usr/bin/env bash
# CI (emulator): install the APK, open it, then drive the real app through the
# WebView debugger (scripts/android-smoke.cjs). Screens go to ./shots.
set -u
mkdir -p shots
adb install -r NovelReader-*.apk || exit 1
touch host-memory.log.start
# What the machine that runs the emulator has left, noted every 20 s: when the emulator itself
# goes away in the middle (it has: the app's page then closes without a word from Android), the
# last notes and the kernel's log say whether the machine ran out of memory or the emulator
# crashed.
( while :; do echo "$(date -u +%H:%M:%S) $(free -m | awk 'NR==2{print "used " $3 " MB, free " $4 ", available " $7}') | $(ps -eo rss,comm --sort=-rss | awk 'NR>1&&NR<5{printf "%s %d MB; ", $2, $1/1024}')"; sleep 20; done > host-memory.log 2>&1 ) &
HOSTLOG=$!
# Android's own log, kept on this machine as it is written: when the emulator goes away, what it
# said last is still here.
( adb logcat -b all -v time > host-logcat.log 2>&1 ) &
host_report() {
  echo "--- the machine under the emulator (last notes)"; tail -8 host-memory.log 2>/dev/null
  echo "--- emulator process: $(pgrep -f 'qemu-system' >/dev/null && echo still there || echo GONE)"
  echo "--- kernel log"; (sudo -n dmesg 2>/dev/null || dmesg 2>/dev/null) | grep -iE 'out of memory|oom-kill|oom_reaper|killed process|segfault|general protection|qemu' | tail -8
  # (The emulator catches its own crashes and leaves without a word: its reports are files here.)
  echo "--- the emulator's own crash reports: $(find /tmp/android-runner -type f \( -name '*.dmp' -o -name '*.meta' \) -newer host-memory.log.start 2>/dev/null | wc -l) since this check began"; find /tmp/android-runner -type f -newer host-memory.log.start 2>/dev/null | head -6
  echo "--- Android's log: what mattered in its last 4000 lines"; tail -4000 host-logcat.log 2>/dev/null | grep -E 'Fatal signal|FATAL EXCEPTION|E/AndroidRuntime|has died|lowmemorykiller|lmkd.*[Kk]ill|Killing [0-9]+:|RenderProcessGone|page process gone|[Kk]ernel panic|Rebooting|SysRq|tombstone|SIGSEGV|SIGABRT|am_crash|WIN DEATH|ANR in|OutOfMemory' | tail -40 | cut -c1-300
  echo "--- Android's log: its last 40 lines"; tail -40 host-logcat.log 2>/dev/null | cut -c1-300
}
adb logcat -c
# The person allows it once in Android's settings; here it is set directly.
adb shell appops set com.madaratn.novelreader REQUEST_INSTALL_PACKAGES allow
adb shell am start -n com.madaratn.novelreader/.MainActivity
for i in $(seq 1 30); do sock=$(adb shell cat /proc/net/unix | grep -o 'webview_devtools_remote_[0-9]*' | head -1); [ -n "$sock" ] && break; sleep 2; done
echo "devtools socket: ${sock:-none}"
sleep 10
adb exec-out screencap -p > shots/android-start.png
code=1
if [ -n "${sock:-}" ]; then
  adb forward tcp:9222 localabstract:$sock
  node scripts/android-smoke.cjs; code=$?
fi
# The app went away in the middle: say why (killed for memory, a crash in native code,
# the page's own process gone), so that the cause can be fixed instead of guessed.
if [ "$code" != 0 ]; then host_report; fi
if [ "$code" = 3 ]; then
  echo "--- why the app went away"
  timeout 40 adb logcat -d 2>/dev/null | grep -iE 'lowmemorykiller|lmkd|Fatal signal|FATAL EXCEPTION|am_proc_died|has died|Killing [0-9]+:com\.madaratn|RenderProcessGone|Render process|crashed|OutOfMemory|WIN DEATH|ANR in' | grep -vE 'Handling local request|Rescheduling restart|Scheduling restart' | tail -40
  echo "--- memory"; timeout 20 adb shell cat /proc/meminfo 2>/dev/null | head -5
fi
# Restart with the extensions installed above: they are opened several at a time at
# start (ExtensionManager.loadAll) and must all come back.
count() { curl -s -m 5 http://127.0.0.1:14567/api/v1/sources | node -e "let s='';process.stdin.on('data',d=>s+=d).on('end',()=>{try{const j=JSON.parse(s);console.log((j.anime||[]).length)}catch{console.log(-1)}})"; }
# The emulator sometimes goes offline after the video checks (out of memory on the CI
# machine). adb then waits for the device for ever and the job was cancelled after an
# hour, so nothing got published. From here every adb call has a time limit, and a
# dead emulator only skips the restart check (the checks above have already passed).
A() { timeout 40 adb "$@"; }
alive() { [ "$(timeout 15 adb get-state 2>/dev/null)" = device ]; }
if [ "$code" = 0 ] && ! alive; then
  echo "::warning::The emulator went offline after the checks: restart check skipped"
elif [ "$code" = 0 ]; then
  A forward tcp:14567 tcp:4567 >/dev/null
  before=$(count)
  if [ "${before:-0}" -ge 2 ]; then
    A shell am force-stop com.madaratn.novelreader; A logcat -c || true
    A shell am start -n com.madaratn.novelreader/.MainActivity >/dev/null
    after=-1; for i in $(seq 1 40); do after=$(count); [ "$after" = "$before" ] && break; alive || break; sleep 2; done
    echo "restart: $before video sources before, $after after"
    A logcat -d | grep -E 'extension\(s\) opened in|engine running' | tail -3
    if alive; then [ "$after" = "$before" ] || { echo "Sources lost at restart"; code=1; }
    else echo "::warning::The emulator went offline during the restart check: skipped"; fi
  fi
fi
if alive; then
  sleep 2; A exec-out screencap -p > shots/android-after.png
  echo "--- app log"; A logcat -d | grep -E 'miwayomi|AndroidRuntime|FATAL|Capacitor/Console' | grep -v 'Handling local request' | tail -150
fi
kill $HOSTLOG 2>/dev/null
echo "--- the machine under the emulator: least memory available $(awk -F'available ' '{split($2,a," ");if(min==""||a[1]+0<min+0)min=a[1]}END{print min}' host-memory.log 2>/dev/null) MB; biggest programs at the end:$(tail -1 host-memory.log 2>/dev/null | cut -d'|' -f2)"
exit $code
