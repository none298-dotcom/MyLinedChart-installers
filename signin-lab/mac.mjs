// Mac app built from the release code, on a throwaway Mac where mylinedchart.com points at the stand-in service.
import { spawn, execFileSync } from "node:child_process"
import { mkdirSync, writeFileSync, openSync } from "node:fs"
import { startLab, POLLER } from "./server.mjs"
import { signInFlow } from "./flow.mjs"
const [, , appPath, cert, key] = process.argv
const wait = ms => new Promise(r => setTimeout(r, ms)), out = "shots"; mkdirSync(out, { recursive: true })
const sh = (c, a) => { try { return execFileSync(c, a, { encoding: "utf8", timeout: 20000 }) } catch (e) { return `error ${e.stderr || e.message}` } }
const lines = []; const say = t => { lines.push(t); console.log(t); writeFileSync(`${out}/results.txt`, lines.join("\n")) }
const lab = await startLab({ port: 443, cert, key })
writeFileSync("lab-user-script.js", POLLER("https://mylinedchart.com"))
const log = openSync(`${out}/app.log`, "a")
const child = spawn(`${appPath}/Contents/MacOS/MyLinedChart`, [], { env: { ...process.env, MLC_TEST_RUN: "1", MLC_TEST_SKIP_GUIDE: "1", MLC_TEST_USER_SCRIPT_FILE: `${process.cwd()}/lab-user-script.js` }, stdio: ["ignore", log, log] })
const run = code => lab.evalByPoll(code)
const post = o => run(`window.webkit.messageHandlers.app.postMessage(${JSON.stringify(o)}),1`)
const windows = () => sh("osascript", ["-e", `tell application "System Events" to get name of windows of (first process whose unix id is ${child.pid})`]).trim()
let seen = 0
const app = {
  press: async () => { lab.answer = "hold"; await post({ action: "desktopAuthFlow", mode: "start_reauth", message: "" }) },
  signedIn: async () => (await run(`!document.getElementById("userMenuSignOutButton")?.classList.contains("hidden")`)) === true,
  signOut: () => post({ action: "desktopSignOut" }),
  // The Mac shows sign-in in a browser window tied to the app; closing that window is how a person backs out.
  closeBrowser: async () => { say(`browser windows: ${sh("osascript", ["-e", 'tell application "Safari" to get name of windows']).trim()}`); sh("osascript", ["-e", 'tell application "Safari" to close every window']); await wait(1500); sh("osascript", ["-e", 'tell application "System Events" to tell process "Safari" to click (first button of window 1 whose subrole is "AXCloseButton")']) },
  // The open page moves on to the chosen account, like a person finishing there.
  finish: async who => { const url = lab.reply(lab.logins.at(-1), who); const r = sh("osascript", ["-e", `tell application "Safari" to set URL of document 1 to "${url}"`]); if (/error/.test(r)) say(`finish: ${r.slice(0, 160)}`); await wait(2500) },
  openCheckout: async () => { seen = lab.log.length; await post({ action: "showPaywall", plan: "annual_now", offer: "" }) },
  checkout: async () => { const page = lab.log.slice(seen).filter(e => e.what === "payment page").at(-1); const w = windows(); return page && w.split(",").length > 1 ? page.who : "" },
  shot: name => sh("screencapture", ["-x", `${out}/${name}.png`])
}
let bad = 1
try {
  await wait(25000); say(`windows: ${windows()}`)
  const results = await signInFlow(lab, app, say); bad = results.filter(r => !r.ok).length
} catch (e) { say(`STOPPED ${e.stack}`); app.shot("stopped") }
writeFileSync(`${out}/service-log.json`, JSON.stringify(lab.log, null, 1)); child.kill(); lab.close(); say(bad ? `RESULT: FIX (${bad})` : "RESULT: PASS"); process.exit(bad ? 1 : 0)
