// Android app on an emulator, built with its service address pointed at the stand-in (adb reverse). Chrome does the browser part.
import { execFileSync } from "node:child_process"
import { mkdirSync, writeFileSync } from "node:fs"
import { startLab } from "./server.mjs"
import { signInFlow } from "./flow.mjs"
const [, , adbPath, serial, out] = process.argv, PKG = "com.littlebirdtrading.mylinedchart"
mkdirSync(out, { recursive: true })
const wait = ms => new Promise(r => setTimeout(r, ms)), adb = (...a) => execFileSync(adbPath, ["-s", serial, ...a], { encoding: "utf8", maxBuffer: 1e8 })
const lines = []; const say = t => { lines.push(t); console.log(t); writeFileSync(`${out}/results.txt`, lines.join("\n")) }
const lab = await startLab({ port: 8800 })
adb("reverse", "tcp:8799", "tcp:8800")
async function run(code) {
  const pid = adb("shell", "pidof", PKG).trim(); adb("forward", "tcp:9390", `localabstract:webview_devtools_remote_${pid}`)
  const t = (await (await fetch("http://localhost:9390/json")).json()).find(x => /chart/.test(x.url)), ws = new WebSocket(t.webSocketDebuggerUrl); await new Promise((ok, no) => { ws.onopen = ok; ws.onerror = no })
  try { return await new Promise((ok, no) => { setTimeout(() => no(new Error("no answer from the chart")), 15000); ws.onmessage = m => { const d = JSON.parse(m.data); if (d.id === 1) ok(d.result?.result?.value) }; ws.send(JSON.stringify({ id: 1, method: "Runtime.evaluate", params: { expression: code, returnByValue: true, awaitPromise: true } })) }) } finally { ws.close() }
}
const post = o => run(`window.webkit.messageHandlers.app.postMessage(${JSON.stringify(o)})`)
const front = () => (adb("shell", "dumpsys", "activity", "activities").match(/topResumedActivity=.*? (\S+\/\S+)/) || [])[1] || ""
async function tapText(text) {
  for (let i = 0; i < 12; i++) {
    try { adb("shell", "uiautomator", "dump", "/sdcard/lab.xml"); const m = adb("shell", "cat", "/sdcard/lab.xml").match(new RegExp(`(?:text|content-desc)="${text}"[^>]*bounds="\\[(\\d+),(\\d+)\\]\\[(\\d+),(\\d+)\\]"`)); if (m) { adb("shell", "input", "tap", String((+m[1] + +m[3]) >> 1), String((+m[2] + +m[4]) >> 1)); return true } } catch { /* the page is still moving */ }
    await wait(1000)
  }
  return false
}
const app = {
  press: () => post({ action: "desktopAuthFlow", mode: "start_reauth", message: "" }),
  signedIn: async () => (await run(`!document.getElementById("userMenuSignOutButton")?.classList.contains("hidden")`)) === true,
  signOut: () => post({ action: "desktopSignOut" }),
  closeBrowser: async () => { say(`in front: ${front()}`); for (let i = 0; i < 3 && !front().startsWith(PKG); i++) { adb("shell", "input", "keyevent", "BACK"); await wait(1500) } say(`after back: ${front()}`) },
  reply: async url => { adb("shell", `am start -a android.intent.action.VIEW -c android.intent.category.BROWSABLE -d '${url}'`) },
  finish: async who => { const ok = !front().startsWith(PKG) && await tapText(`Sign in as ${who}`); if (!ok) { say(`page is behind the app: its answer for ${who} arrives directly`); await app.reply(lab.reply(lab.logins.at(-1), who)) } await wait(2500) },
  shot: name => writeFileSync(`${out}/${name}.png`, execFileSync(adbPath, ["-s", serial, "exec-out", "screencap", "-p"], { maxBuffer: 1e8 }))
}
let bad = 1
try { const results = await signInFlow(lab, app, say); bad = results.filter(r => !r.ok).length } catch (e) { say(`STOPPED ${e.stack}`); app.shot("stopped") }
writeFileSync(`${out}/service-log.json`, JSON.stringify(lab.log, null, 1)); lab.close(); say(bad ? `RESULT: FIX (${bad})` : "RESULT: PASS"); process.exit(bad ? 1 : 0)
