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
const events = what => sh("osascript", ["-e", `tell application "System Events" to ${what}`]).trim()
const CONTINUE = [
  ["button", `tell application "System Events"
repeat with p in (every process whose name is in {"UserNotificationCenter", "Safari", "SafariLaunchAgent", "AuthenticationServicesAgent", "CoreServicesUIAgent", "MyLinedChart"})
repeat with w in windows of p
if exists button "Continue" of w then
click button "Continue" of w
return "clicked in " & name of p
end if
end repeat
end repeat
return "no button found"
end tell`],
  ["Return key", 'tell application "System Events" to key code 36'],
  ["position", 'tell application "System Events" to click at {571, 323}']
]
let seen = 0, prompts = 0
const app = {
  // macOS asks "MyLinedChart wants to use mylinedchart.com to sign in" first; a person presses Continue.
  press: async () => {
    lab.answer = "hold"; const n = lab.logins.length
    await post({ action: "desktopAuthFlow", mode: "start_reauth", message: "" })
    for (const [how, script] of CONTINUE) { await wait(2500); if (lab.logins.length > n) return; sh("screencapture", ["-x", `${out}/prompt-${++prompts}.png`]); const r = sh("osascript", ["-e", script]).trim(); say(`Continue by ${how}: ${r.slice(0, 160) || "sent"}`); await wait(4000); if (lab.logins.length > n) return }
  },
  signedIn: async () => (await run(`!document.getElementById("userMenuSignOutButton")?.classList.contains("hidden")`)) === true,
  signOut: () => post({ action: "desktopSignOut" }),
  // The Mac shows sign-in in a browser window tied to the app; closing that window is how a person backs out.
  closeBrowser: async () => { say(`browser windows: ${events('get name of windows of process "Safari"')}`); events('tell process "Safari" to click (first button of window 1 whose subrole is "AXCloseButton")'); await wait(1500); say(`browser windows after closing: ${events('get name of windows of process "Safari"')}`) },
  // The open page moves on to the chosen account, like a person finishing there.
  finish: async who => { const login = lab.logins.at(-1); lab.go.set(login.state, lab.reply(login, who)); await wait(3000); if (lab.go.has(login.state)) say("finish: the page did not pick up its answer") },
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
