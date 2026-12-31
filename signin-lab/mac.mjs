// Mac app built from the release code, on a throwaway Mac where mylinedchart.com points at the stand-in service.
import { spawn, execFileSync } from "node:child_process"
import { mkdirSync, writeFileSync, openSync } from "node:fs"
import { startLab, POLLER } from "./server.mjs"
import { signInFlow } from "./flow.mjs"
import { startDns } from "./dns.mjs"
const [, , appPath, cert, key] = process.argv
const wait = ms => new Promise(r => setTimeout(r, ms)), out = "shots"; mkdirSync(out, { recursive: true })
const sh = (c, a) => { try { return execFileSync(c, a, { encoding: "utf8", timeout: 20000 }) } catch (e) { return `error ${e.stderr || e.message}` } }
const lines = []; const say = t => { lines.push(t); console.log(t); writeFileSync(`${out}/results.txt`, lines.join("\n")) }
const lab = await startLab({ port: 443, cert, key }), dns = await startDns()
writeFileSync("lab-user-script.js", POLLER("https://mylinedchart.com"))
const log = openSync(`${out}/app.log`, "a")
const child = spawn(`${appPath}/Contents/MacOS/MyLinedChart`, [], { env: { ...process.env, MLC_TEST_RUN: "1", MLC_TEST_SKIP_GUIDE: "1", MLC_TEST_USER_SCRIPT_FILE: `${process.cwd()}/lab-user-script.js` }, stdio: ["ignore", log, log] })
const run = code => lab.evalByPoll(code)
const post = o => run(`window.webkit.messageHandlers.app.postMessage(${JSON.stringify(o)}),1`)
const windows = () => sh("osascript", ["-e", `tell application "System Events" to get name of windows of (first process whose unix id is ${child.pid})`]).trim()
const events = what => sh("osascript", ["-e", `tell application "System Events" to ${what}`]).trim()
const mwin = (...a) => sh("./mac-window", a).trim()
let seen = 0, prompts = 0
const app = {
  // macOS asks "MyLinedChart wants to use mylinedchart.com to sign in" first; a person presses Continue.
  press: async () => {
    lab.answer = "hold"; const n = lab.logins.length
    await post({ action: "desktopAuthFlow", mode: "start_reauth", message: "" })
    const opened = async ms => { for (const end = Date.now() + ms; Date.now() < end;) { if (lab.logins.length > n) return true; await wait(300) } return false }
    for (const how of ["mouse", "Return key", "mouse", "Return key"]) {
      if (await opened(5000)) return
      sh("screencapture", ["-x", `${out}/prompt-${++prompts}.png`])
      const r = how === "mouse" ? mwin("click", "Safari,Authentication,UserNotification,CoreServices,MyLinedChart", "200", "330", "0.73", "0.87") : sh("osascript", ["-e", 'tell application "System Events" to key code 36'])
      say(`Continue by ${how}: ${r.trim().replace(/\n/g, ", ").slice(0, 200) || "sent"}`); if (await opened(25000)) return
    }
    say(`on screen: ${mwin("list").replace(/\n/g, " ; ").slice(0, 900)}`)
  },
  signedIn: async () => (await run(`!document.getElementById("userMenuSignOutButton")?.classList.contains("hidden")`)) === true,
  label: () => run(`document.querySelector("#trialCtaChipLabel .ls")?.textContent || ""`),
  signOut: () => post({ action: "desktopSignOut" }),
  // The Mac shows sign-in in a browser window tied to the app; closing that window is how a person backs out.
  closeBrowser: async () => { await wait(2500); sh("screencapture", ["-x", `${out}/browser-open.png`]); say(`closing the browser: ${mwin("close", "Safari").replace(/\n/g, ", ")}`); await wait(2000); sh("screencapture", ["-x", `${out}/browser-closed.png`]); say(`on screen: ${mwin("list").replace(/\n/g, " ; ").slice(0, 600)}`) },
  // The open page moves on to the chosen account, like a person finishing there.
  finish: async who => { const login = lab.logins.at(-1); lab.go.set(login.state, lab.reply(login, who)); await wait(3000); if (lab.go.has(login.state)) say("finish: the page did not pick up its answer") },
  // The direct Mac app pays on the web: the same link the chart opens when a plan is picked.
  openCheckout: async () => { seen = lab.log.length; await run(`window.open("https://mylinedchart.com/checkout/start?billingCycle=annual&startOption=start_now&src=app_demo_gate&appPlatform=mac","_blank","noopener"),1`) },
  checkout: async () => { const page = lab.log.slice(seen).filter(e => e.what === "payment page").at(-1); const w = windows(); return page && w.split(",").length > 1 ? page.who : "" },
  shot: name => sh("screencapture", ["-x", `${out}/${name}.png`])
}
let bad = 1
try {
  const heard = async ms => { for (const end = Date.now() + ms; Date.now() < end;) { if (lab.heard) return true; await wait(500) } return false }
  say(`the chart answers: ${await heard(90000)}, connections ${lab.connections || 0}`)
  // Safari's own first start is slow on a new computer: open and close a page before the test.
  sh("open", ["-g", "-a", "Safari", "https://mylinedchart.com/lab-warm-up"])
  for (let i = 0; i < 90 && !lab.log.some(e => e.path === "/lab-warm-up"); i++) await wait(1000)
  say(`Safari ready: ${lab.log.some(e => e.path === "/lab-warm-up")}`); await wait(5000); say(`closing the first Safari window: ${mwin("list").replace(/\n/g, " ; ").slice(0, 400)}`)
  events('set frontmost of process "Safari" to true'); await wait(1200); say(mwin("close", "Safari").replace(/\n/g, ", ")); await wait(1500)
  events(`set frontmost of (first process whose unix id is ${child.pid}) to true`); await wait(2000); lab.heard = 0; say(`the chart still answers: ${await heard(30000)}`)
  say(`names asked: ${[...new Set(dns.seen)].join(", ").slice(0, 300)}`)
  if (!lab.log.some(e => e.path === "/lab-warm-up")) throw new Error("Safari does not reach the stand-in")
  say(`windows: ${windows()}`); sh("screencapture", ["-x", `${out}/ready.png`])
  const results = await signInFlow(lab, app, say); bad = results.filter(r => !r.ok).length
} catch (e) { say(`STOPPED ${e.stack}`); app.shot("stopped") }
writeFileSync(`${out}/service-log.json`, JSON.stringify(lab.log, null, 1)); child.kill(); lab.close(); say(bad ? `RESULT: FIX (${bad})` : "RESULT: PASS"); process.exit(bad ? 1 : 0)
