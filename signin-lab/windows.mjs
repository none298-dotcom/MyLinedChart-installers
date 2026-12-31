// Installed Windows app, unchanged, on a throwaway computer where mylinedchart.com points at the stand-in service.
import { spawn, execFileSync } from "node:child_process"
import { mkdirSync, writeFileSync, openSync, existsSync } from "node:fs"
import { startLab } from "./server.mjs"
import { signInFlow } from "./flow.mjs"
const [, , exe, cert, key] = process.argv
const wait = ms => new Promise(r => setTimeout(r, ms)), out = "shots"; mkdirSync(out, { recursive: true })
const ps = script => { try { return execFileSync("powershell", ["-NoProfile", "-Command", script], { encoding: "utf8" }) } catch (e) { return String(e.stdout || "") } }
const lines = []; const say = t => { lines.push(t); console.log(t); writeFileSync(`${out}/results.txt`, lines.join("\n")) }
const lab = await startLab({ port: 443, cert, key })
const log = openSync(`${out}/app.log`, "a")
const child = spawn(exe, ["--remote-debugging-port=9222"], { env: { ...process.env, NODE_EXTRA_CA_CERTS: cert, ELECTRON_ENABLE_LOGGING: "1", MLC_TEST_RUN: "1" }, stdio: ["ignore", log, log] })
const targets = async () => { try { return (await (await fetch("http://127.0.0.1:9222/json")).json()).filter(t => t.type === "page") } catch { return [] } }
async function run(code) {
  const t = (await targets()).find(x => /chart/.test(x.url) && !/checkout\.stripe/.test(x.url)); if (!t) return undefined
  const ws = new WebSocket(t.webSocketDebuggerUrl); await new Promise((ok, no) => { ws.onopen = ok; ws.onerror = no })
  try { return await new Promise((ok, no) => { setTimeout(() => no(new Error("no answer from the chart")), 15000); ws.onmessage = m => { const d = JSON.parse(m.data); if (d.id === 1) ok(d.result?.result?.value) }; ws.send(JSON.stringify({ id: 1, method: "Runtime.evaluate", params: { expression: code, returnByValue: true, awaitPromise: true } })) }) } finally { ws.close() }
}
const post = o => run(`window.webkit.messageHandlers.app.postMessage(${JSON.stringify(o)})`)
const app = {
  press: () => run("requestDesktopReauthFlow('')").then(v => v),
  signedIn: async () => (await run(`!document.getElementById("userMenuSignOutButton")?.classList.contains("hidden")`)) === true,
  label: () => run(`document.querySelector("#trialCtaChipLabel .ls")?.textContent || ""`),
  signOut: () => post({ action: "desktopSignOut" }),
  closeBrowser: () => ps("Get-Process msedge,chrome,firefox -ErrorAction SilentlyContinue | Stop-Process -Force"),
  reply: url => ps(`Start-Process '${url}'`),
  finish: async who => { app.reply(lab.reply(lab.logins.at(-1), who)); await wait(1500) },
  openCheckout: () => post({ action: "showPaywall", plan: "annual_now", offer: "" }),
  checkout: async () => (await targets()).find(t => /checkout\.stripe\.com/.test(t.url))?.url.slice(-1) || "",
  shot: name => ps(`Add-Type -AssemblyName System.Windows.Forms,System.Drawing; $b=[System.Windows.Forms.Screen]::PrimaryScreen.Bounds; $m=New-Object System.Drawing.Bitmap $b.Width,$b.Height; $g=[System.Drawing.Graphics]::FromImage($m); $g.CopyFromScreen($b.Location,[System.Drawing.Point]::Empty,$b.Size); $m.Save((Join-Path $PWD 'shots/${name}.png'))`)
}
let bad = 1
try {
  for (let i = 0; i < 60 && !(await run("typeof requestDesktopReauthFlow").catch(() => "")); i++) await wait(2000)
  await run(`localStorage.setItem("mlc-walkthrough-done-1","1");localStorage.setItem("mlc-wt-done-1","1");location.reload()`); await wait(15000)
  const kind = await run("typeof requestDesktopReauthFlow"); if (kind !== "function") app.press = () => post({ action: "desktopAuthFlow", mode: "start_reauth", message: "" })
  const results = await signInFlow(lab, app, say); bad = results.filter(r => !r.ok).length
  say(`browser that opened: ${ps("(Get-Process msedge,chrome,firefox -ErrorAction SilentlyContinue | Select-Object -First 1).ProcessName").trim() || "none"}`)
} catch (e) { say(`STOPPED ${e.stack}`) }
writeFileSync(`${out}/service-log.json`, JSON.stringify(lab.log, null, 1)); child.kill(); lab.close(); say(bad ? `RESULT: FIX (${bad})` : "RESULT: PASS"); process.exit(bad ? 1 : 0)
