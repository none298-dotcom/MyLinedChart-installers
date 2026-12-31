// Stand-in for the sign-in service, for app tests only: two made-up accounts, no passwords, no real person, no payment.
// The PKCE check, single-use codes and answer shapes match the real service. /__lab/* is the test's own control.
import http from "node:http"
import https from "node:https"
import crypto from "node:crypto"
import { readFileSync } from "node:fs"

const b64 = o => Buffer.from(JSON.stringify(o)).toString("base64url")
const IDS = { A: "aaaaaaaa-0000-4000-8000-000000000001", B: "bbbbbbbb-0000-4000-8000-000000000002" }
const jwt = who => `${b64({ alg: "none" })}.${b64({ sub: IDS[who], email: `${who.toLowerCase()}@example.test`, exp: Math.floor(Date.now() / 1000) + 3600, lab: who, session_id: crypto.randomUUID() })}.lab`
const DAY = "2026-01-01T00:00:00.000000Z"
const user = who => ({ id: IDS[who], aud: "authenticated", role: "authenticated", email: `${who.toLowerCase()}@example.test`, phone: "", app_metadata: { provider: "email", providers: ["email"] }, user_metadata: {}, identities: [], created_at: DAY, updated_at: DAY, is_anonymous: false })
const whoOf = header => { try { return JSON.parse(Buffer.from(String(header).split(" ")[1].split(".")[1], "base64url")).lab || "other" } catch { return header ? "other" : "" } }

export function startLab({ port = 0, cert, key, answer = "hold" } = {}) {
  const lab = { log: [], logins: [], codes: new Map(), answer, delay: 0, queue: [], results: new Map(), go: new Map(), n: 0 }
  // The reply the browser brings back to the app for one opened sign-in page.
  lab.reply = (login, who) => {
    const code = crypto.randomUUID()
    lab.codes.set(code, { who, challenge: login.challenge })
    return `mylinedchart://auth/callback?state=${encodeURIComponent(login.state)}&code=${code}&source=native_supabase_pkce`
  }
  lab.note = (what, extra = {}) => lab.log.push({ i: lab.log.length, t: Date.now(), what, ...extra })
  const handler = (req, res) => {
    const url = new URL(req.url, `http://${req.headers.host || "localhost"}`), host = url.hostname, path = url.pathname
    const send = (status, body, type = "application/json") => res.writeHead(status, { "content-type": type, "cache-control": "no-store", "access-control-allow-origin": "*", "access-control-allow-headers": "*", "access-control-allow-methods": "*" }).end(typeof body === "string" ? body : JSON.stringify(body))
    const page = (title, body, head = "") => send(200, `<!doctype html><meta charset="utf-8"><meta name="viewport" content="width=device-width,initial-scale=1">${head}<title>${title}</title><body style="font:20px system-ui;text-align:center;padding:60px 20px"><h1>${title}</h1>${body}`, "text/html; charset=utf-8")
    if (req.method === "OPTIONS") return send(200, {})
    let text = ""
    req.on("data", d => (text += d)).on("end", async () => {
      let body = {}; try { body = JSON.parse(text || "{}") } catch { /* not JSON */ }
      const who = whoOf(req.headers.authorization)
      if (path.startsWith("/__lab/")) {
        if (path === "/__lab/next") lab.heard = Date.now()
        if (path === "/__lab/next") return send(200, lab.queue.shift() || {})
        if (path === "/__lab/result") { lab.results.set(body.id, body.value); return send(200, {}) }
        if (path === "/__lab/set") { for (const [k, v] of url.searchParams) lab[k] = k === "delay" ? Number(v) : v; return send(200, { answer: lab.answer, delay: lab.delay }) }
        if (path === "/__lab/go") { const state = url.searchParams.get("state"), to = lab.go.get(state) || ""; lab.go.delete(state); return send(200, { to }) }
        if (path === "/__lab/log") return send(200, { log: lab.log, logins: lab.logins })
        if (path === "/__lab/reply") { const l = lab.logins.at(Number(url.searchParams.get("login") ?? -1)); return send(200, { url: l ? lab.reply(l, url.searchParams.get("who") || "A") : "" }) }
        return send(404, {})
      }
      if (host === "checkout.stripe.com") { lab.note("payment page", { who: path.slice(-1) }); return page(`Test payment page, account ${path.slice(-1)}`, "<p>Nothing can be paid here.</p>") }
      if (path === "/login" || path === "/signup") {
        const next = new URLSearchParams((url.searchParams.get("next") || "").split("?")[1] || "")
        const login = { state: next.get("desktop_state") || "", challenge: next.get("code_challenge") || "", method: next.get("code_challenge_method") || "" }
        if (!lab.logins.some(l => l.state === login.state)) { lab.logins.push(login); lab.note("sign-in page opened", { path, s256: login.method === "S256" && /^[\w-]{43}$/.test(login.challenge) }) }
        const back = w => lab.reply(login, w)
        if (IDS[lab.answer]) { const to = back(lab.answer); return page("Returning to the app", `<p><a href="${to.replace(/&/g, "&amp;")}">Open the app</a></p><script>location.replace(${JSON.stringify(to)})</script>`) }
        return page("Test sign in", Object.keys(IDS).map(w => `<p><a style="display:block;padding:18px;border:1px solid #888;border-radius:30px;margin:20px auto;max-width:320px" href="${back(w).replace(/&/g, "&amp;")}">Sign in as ${w}</a></p>`).join("") + `<script>setInterval(async()=>{const r=await(await fetch("/__lab/go?state="+encodeURIComponent(${JSON.stringify(login.state).replace(/</g, "\\u003c")}))).json();if(r.to)location.href=r.to},400)</script>`)
      }
      if (path === "/api/desktop/auth/exchange") {
        const claim = lab.codes.get(body.code); lab.codes.delete(body.code)
        const ok = !!claim && crypto.createHash("sha256").update(String(body.code_verifier || "")).digest("base64url") === claim.challenge
        lab.note("exchange", { ok, who: claim?.who || "" })
        if (lab.delay) await new Promise(r => setTimeout(r, lab.delay))
        return ok ? send(200, { access_token: jwt(claim.who), refresh_token: `lab-refresh-${claim.who}-${crypto.randomUUID()}`, expires_at: Math.floor(Date.now() / 1000) + 3600, user_id: IDS[claim.who] }) : send(400, { error: "Invalid or expired sign-in code." })
      }
      lab.note("request", { path, method: req.method, who })
      // The Mac app also asks where the accounts live, and then who the new session belongs to.
      if (path === "/api/desktop/auth/native-config") return send(200, { supabaseUrl: `${cert ? "https" : "http"}://${req.headers.host}`, supabasePublishableKey: "lab-publishable-key" })
      if (path === "/auth/v1/user") return IDS[who] ? send(200, user(who)) : send(401, { msg: "invalid session" })
      if (path === "/auth/v1/logout") return res.writeHead(204).end()
      if (path === "/auth/v1/token") { const w = (/^lab-refresh-([AB])-/.exec(String(body.refresh_token)) || [])[1]; return w ? send(200, { access_token: jwt(w), token_type: "bearer", expires_in: 3600, expires_at: Math.floor(Date.now() / 1000) + 3600, refresh_token: `lab-refresh-${w}-${crypto.randomUUID()}`, user: user(w) }) : send(400, { msg: "no session" }) }
      if (path === "/api/entitlement/token") return who && who !== "other" ? send(200, { token: `${b64({ alg: "none" })}.${b64({ sub: IDS[who], lab: who })}.lab`, exp: Math.floor(Date.now() / 1000) + 3600, entitled: !!lab.plan, status: lab.plan ? "active" : "none" }) : send(401, {})
      if (path === "/api/billing/checkout") return who && who !== "other" ? send(200, { checkoutUrl: `https://checkout.stripe.com/c/pay/cs_test_lab_${who}`, attemptId: crypto.randomBytes(12).toString("hex") }) : send(401, {})
      if (path.startsWith("/api/")) return send(404, {})
      return page("Test page", `<p>${path}</p>`)
    })
  }
  const server = cert ? https.createServer({ cert: readFileSync(cert), key: readFileSync(key) }, handler) : http.createServer(handler)
  // Runs code in the chart through the page's own poller (apps without DevTools).
  lab.evalByPoll = async (code, ms = 20000) => { const id = ++lab.n; lab.queue.push({ id, code }); for (const end = Date.now() + ms; Date.now() < end;) { if (lab.results.has(id)) return lab.results.get(id); await new Promise(r => setTimeout(r, 100)) } throw new Error("the chart did not answer") }
  server.on("tlsClientError", e => { if (lab.log.length < 400) lab.note("tls error", { why: String(e.code || e.message).slice(0, 80) }) }); server.on("connection", () => { lab.connections = (lab.connections || 0) + 1 })
  return new Promise((ok, no) => server.once("error", no).listen(port, () => ok(Object.assign(lab, { port: server.address().port, close: () => server.close() }))))
}
export const POLLER = base => `;(()=>{if(window.__labOn)return;window.__labOn=1;const go=async()=>{try{const a=new AbortController(),q=setTimeout(()=>a.abort(),4000);const c=await(await fetch(${JSON.stringify(base)}+"/__lab/next",{signal:a.signal})).json();clearTimeout(q);if(c&&c.code){let v;try{v=await (0,eval)(c.code)}catch(e){v="error: "+(e&&e.message)}await fetch(${JSON.stringify(base)}+"/__lab/result",{method:"POST",body:JSON.stringify({id:c.id,value:v})})}}catch(e){}setTimeout(go,300)};go()})();`

if (process.argv[1] && import.meta.url.endsWith(process.argv[1].split(/[\\/]/).pop())) { const l = await startLab({ port: Number(process.argv[2] || 8799) }); console.log("lab on", l.port) }
