// The sign-in steps every desktop app must pass. `app` presses, closes and looks; the lab answers as the sign-in service.
const wait = ms => new Promise(r => setTimeout(r, ms))
export async function signInFlow(lab, app, say) {
  const results = []
  const until = async (test, ms = 20000) => { for (const end = Date.now() + ms; Date.now() < end;) { if (await test()) return true; await wait(300) } return false }
  const check = async (name, ok, note = "") => { results.push({ name, ok: !!ok, note }); say(`${ok ? "PASS" : "FAIL"} ${name}${note ? ` (${note})` : ""}`); await app.shot(`${String(results.length).padStart(2, "0")}-${name.replace(/[^a-z0-9]+/gi, "-").slice(0, 50)}`) }
  const exchanges = () => lab.log.filter(e => e.what === "exchange")
  const since = i => lab.log.slice(i)
  const press = async () => { const n = lab.logins.length; await app.press(); return until(() => lab.logins.length > n) }
  const asks = (i, who) => since(i).some(e => e.what === "request" && e.path === "/api/entitlement/token" && e.who === who)
  const others = (i, who) => since(i).filter(e => e.what === "request" && e.who && e.who !== who).map(e => `${e.who}:${e.path}`)

  await check("signed out at the start", !(await app.signedIn()))
  await check("Sign In opens the browser with a protected address", (await press()) && since(0).find(e => e.what === "sign-in page opened")?.s256)
  await app.closeBrowser(); await wait(3500)
  await check("closing the browser leaves the app signed out", !(await app.signedIn()) && exchanges().length === 0)
  await check("pressing Sign In again opens a new page", (await press()) && lab.logins.at(-1).state !== lab.logins[0].state)
  if (app.reply) {
    await app.reply(lab.reply(lab.logins[0], "B")); await wait(4000)
    await check("an answer from the closed page is ignored", exchanges().length === 0 && !(await app.signedIn()))
  }
  let mark = lab.log.length
  await app.finish("A")
  await check("signing in as A works", (await until(() => app.signedIn())) && exchanges().at(-1)?.ok && exchanges().at(-1)?.who === "A" && (await until(() => asks(mark, "A"))))

  if (app.openCheckout) {
    await app.openCheckout()
    await check("the payment page opens for A", await until(async () => (await app.checkout()) === "A", 30000))
  }
  mark = lab.log.length
  await press(); await app.finish("B")
  await check("switching to B signs B in", (await until(() => exchanges().at(-1)?.who === "B" && exchanges().at(-1).ok)) && (await until(() => asks(mark, "B"))) && (await app.signedIn()))
  if (app.openCheckout) await check("the payment page of A closes after the switch", await until(async () => !(await app.checkout())))
  mark = lab.log.length; await wait(6000)
  await check("nothing is asked for A any more", others(mark, "B").length === 0, others(mark, "B").join(" "))

  if (app.openCheckout) {
    await app.openCheckout()
    await check("the payment page opens for B", await until(async () => (await app.checkout()) === "B", 30000))
  }
  await app.signOut()
  await check("signing out signs the app out", await until(async () => !(await app.signedIn())))
  if (app.openCheckout) await check("the payment page of B closes after sign out", await until(async () => !(await app.checkout())))
  mark = lab.log.length; await wait(6000)
  await check("nothing is asked for A or B after sign out", since(mark).filter(e => e.who === "A" || e.who === "B").length === 0)

  // A slow answer that arrives after signing out must change nothing.
  lab.delay = 6000
  await press(); const before = exchanges().length; await app.finish("A"); await until(() => exchanges().length > before); await app.signOut(); await wait(9000)
  await check("a slow answer after sign out signs nobody in", !(await app.signedIn())); lab.delay = 0
  await check("signing in once more works", (await press()) && (await app.finish("A"), await until(() => app.signedIn())))
  // Someone with a plan signs out: the plan of the account must go from the top button at once.
  if (app.label) {
    await app.signOut(); await until(async () => !(await app.signedIn())); lab.plan = true
    await press(); await app.finish("A")
    await check("an account with a plan shows Account", await until(async () => (await app.label()) === "Account", 30000), await app.label())
    await app.signOut()
    await check("signing out of that account shows Sign in", await until(async () => (await app.label()) === "Sign in", 8000), await app.label())
    await wait(9000)
    await check("and stays that way", (await app.label()) === "Sign in" && !(await app.signedIn()), await app.label()); lab.plan = false
  }
  return results
}
