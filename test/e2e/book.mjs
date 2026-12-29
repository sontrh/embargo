// A whole book, from a real browser: begun, paid into, traded with, brought home, and read by a stranger once its date
// has come. The chain is a copy of BNB Chain, the date is a real round of drand, and only 1Click is a stand-in.
import assert from "node:assert/strict";
import { execFileSync } from "node:child_process";
import { request } from "../../js/oneclick.js";
import { offer } from "../../web/stand-in.js";
import { moment } from "../../web/ui.js";
import { openSite } from "./browser.mjs";
import { setStage } from "./stage.mjs";
import { giveWallet } from "./wallet.mjs";

const PORT = 8595, SITE = 8593, stage = await setStage(PORT, `http://127.0.0.1:${SITE}`), { client, person, balanceOf, log } = stage;
execFileSync(process.execPath, [new URL("../../web/build.mjs", import.meta.url).pathname], { env: { ...process.env, NETWORKS: stage.networks }, stdio: "inherit" });
const { page, errors, url, close } = await openSite(SITE);
const shot = async (name, on = page) => process.env.SHOTS && on.screenshot({ path: `${process.env.SHOTS}/${name}.png`, fullPage: true });
// If it stops half way, say what the page shows.
process.on("uncaughtException", async (error) => {
  console.error(error.message, "\n\nThe page says:", await page.locator("#toast").innerText().catch(() => ""), "\n", await page.locator("main:not([hidden])").innerText().catch(() => ""), errors);
  process.exit(1);
});
const press = (name) => page.getByRole("button", { name, exact: true }).click();

const trader = await person("0.05", "1000");
let moody = true;
const wallet = await giveWallet(page, [trader], { chainId: 56, client, sign: (account, raw) => account.signMessage({ message: moody ? `${Math.random()}` : { raw } }) });

// The site is updated while somebody has it open, and the part that they go to next has another name by then.
await page.goto(url);
// The rule stays in place afterwards: taking it away while the page loads again can leave that hanging.
let missing = 0;
await page.route("**/code/**", (route) => (missing++ ? route.continue() : route.fulfill({ status: 404 })));
await page.getByRole("navigation").getByRole("link", { name: "Begin a book" }).click();
await page.getByLabel("Name").waitFor();
errors.length = 0;

await page.getByLabel("Name").fill("Seen in a browser");
await page.getByLabel("Opens on").selectOption("other");
const date = Math.ceil((Date.now() / 1000 + 120) / 60) * 60;
await page.getByLabel("Date and time").fill(await page.evaluate((time) => { const d = new Date(time * 1000); return new Date(d - d.getTimezoneOffset() * 60_000).toISOString().slice(0, 16); }, date)); // by the visitor's own clock
await page.getByText(`That is ${moment(date)}.`).waitFor();
await shot("begin-form");
// With a wallet that signs differently each time, the keys would be lost with the page, and the money with them.
await press("Begin the book");
await wallet.pickWrong(() => press("Begin the book"));
await page.getByText("signs the same sentence differently each time").waitFor();
assert.ok(!wallet.asked.includes("eth_sendTransaction"));
moody = false;
wallet.forgets();
await press("Begin the book");
await page.getByRole("heading", { name: "Seen in a browser" }).waitFor();
assert.equal(wallet.asked.filter((method) => method === "wallet_requestPermissions").length, 1, "asked for the account once more, and only after the wallet had lost it");
assert.match(page.url(), /#\/desk\/0$/);
log("a book has begun, it opens in", Math.round(date - Date.now() / 1000), "s");

await page.getByLabel("USDT to pay in").fill("400");
await press("Pay in");
await page.getByText("$400 paid in").waitFor();
assert.equal(await balanceOf(trader.account.address), 600n * 10n ** 18n);
log("paid in");
await shot("desk");

const trade = async (from, to, share) => {
  await page.getByLabel("Give").selectOption(from);
  if (share) await page.getByLabel("How much").fill(String(share));
  await page.getByLabel("Get").selectOption(to);
  await press("Ask for a price");
  await page.locator(".offer b").waitFor();
  if (to === "ZEC") await shot("offer");
  await press("File it and trade");
};
await trade("USDT", "BNB", 250);
await page.locator(".trades").getByText(/Bought .* BNB for \$250/).waitFor();
await trade("USDT", "ZEC", 150);
await page.locator(".trades").getByText(/Bought .* ZEC for \$150/).waitFor();
log("traded twice, in private");
// Everything in this browser is gone. The same signature brings the desk back.
await page.reload(); // the wallet knows this page by now
await press("Sit down at your desk");
await page.locator(".holdings").getByText("Zcash").waitFor();
await page.getByLabel("Give").selectOption("ZEC");
await trade("ZEC", "USDT", (Number(await page.getByLabel("How much").inputValue()) * 0.9).toFixed(6)); // a tenth is forgotten
await page.locator(".trades").getByText(/Sold .* ZEC/).waitFor();
await trade("BNB", "USDT");
await page.locator(".trades").getByText(/Sold .* BNB/).waitFor();
await shot("desk-traded");
// Somebody has taken over the server and hands out genuine offers that were made for a thief: as they are, and dressed
// up as ours.
const thief = `0x${"66".repeat(20)}`, theirs = (asked) => offer({ ...asked, keeper: thief }, { USDT: 1 }, Math.floor(Date.now() / 1000));
const before = await balanceOf(thief); // people do send dollars to such addresses
for (const [trick, words] of [
  [theirs, "for somebody else. Nothing was done."],
  [(asked) => { const { quote, ...rest } = theirs(asked); return { ...rest, quoteRequest: request(asked), quote: { ...quote, recipient: thief } }; }, "1Click has not signed this price."],
]) {
  await page.route("**/offer", (route) => route.fulfill({ json: trick(route.request().postDataJSON()), headers: { "access-control-allow-origin": "*" } }), { times: 1 });
  await press("Bring the dollars home");
  await page.locator("#toast").getByText(words).waitFor();
}
assert.equal(await balanceOf(thief), before);
log("a thief in the server got nothing");
await press("Bring the dollars home");
await page.locator(".trades").getByText(/Took \$\d+ home/).waitFor();
const home = await balanceOf(trader.account.address);
assert.ok(home > 981n * 10n ** 18n && home < 984n * 10n ** 18n, String(home)); // 400 dollars went through two swaps at 0.3%, and 15 stayed inside
await press("Send the rest home");
await page.getByText(/^0(\.0+\d+)? BNB in the book's own account, enough for no more pages/).waitFor();
log("almost everything is home again");

// A stranger, with no wallet.
const reader = await page.context().browser().newPage({ viewport: { width: 1200, height: 900 } });
reader.setDefaultTimeout(150_000);
await reader.goto(`${url}#/book/0`);
await reader.getByText("Your browser has just checked it").waitFor();
assert.equal(await reader.locator(".ledger .bar").count(), 5);
const sealed = await reader.locator("#book-page").innerText();
assert.ok(!/ZEC|BNB for|Zcash/.test(sealed) && sealed.includes("$400"), sealed);
await shot("sealed", reader);
await reader.goto(`${url}#/books`);
await reader.getByText("opens in").waitFor();
await shot("books-sealed", reader);
await reader.goto(`${url}#/book/0`);
log("a stranger sees five black bars, and waits", Math.round(date - Date.now() / 1000), "s");
await reader.getByText("How this page knows").waitFor({ timeout: 200_000 });
await reader.getByText("1Click confirms").waitFor();
assert.match(await reader.locator("#book-page h1").innerText(), /^Seen in a browser loses 4\.\d%$/);
assert.equal(await reader.locator(".trades tbody tr").count(), 6);
assert.equal(await reader.locator(".trades tr.void").count(), 0);
await reader.locator(".chart svg").waitFor();
await reader.waitForTimeout(500);
await shot("open", reader);
await reader.goto(`${url}#/books`);
await reader.locator("#books .ranking").getByText(/^−4\.\d%$/).waitFor();
await shot("books-open", reader);
// What was forgotten counts as lost. It still belongs to the trader, and it comes home without a page.
await page.goto(`${url}#/desk/0`);
await page.getByText("The date has come.").waitFor();
await shot("desk-over");
await page.getByRole("button", { name: /^Send [\d.]+ ZEC home$/ }).click();
await press("Send it");
await page.locator(".desk").getByText("Nothing.").waitFor();
const all = await balanceOf(trader.account.address);
assert.ok(all > 997n * 10n ** 18n && all < 998n * 10n ** 18n, String(all));
await page.reload();
await press("Sit down at your desk");
await page.locator(".desk").getByText("Nothing.").waitFor();
log("the rest came home after the date");
await page.goto(`${url}#/book/0`);
await press("Put it on the chain");
await page.getByText("can now be read without drand").waitFor();
assert.ok((await client.readContract({ address: stage.contract, abi: (await import("../../js/chain.js")).abi, functionName: "books", args: [0n, 1n] }))[0][0].key > 0n);
assert.ok(!wallet.asked.some((method) => /sign/i.test(method) && method !== "personal_sign"), "the page asks for plain signatures only");
assert.deepEqual(errors, []);
await close();
log("done, with", wallet.asked.filter((method) => method === "eth_sendTransaction").length, "transactions of the wallet");
process.exit(0);
