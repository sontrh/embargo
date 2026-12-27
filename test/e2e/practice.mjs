// Plays the practice week in a real browser, against a real round of drand, and reads the paper that comes out of it.
import assert from "node:assert/strict";
import { readFileSync } from "node:fs";
import { openSite } from "./browser.mjs";

// What the two rules make of that week, worked out apart from the page: every move costs 0.3%, and an hour before the end
// everything is sold.
const week = JSON.parse(readFileSync(new URL("../../web/week.json", import.meta.url)));
function rule(every, sign) {
  let dollars = 1000, coin, n = 0;
  for (let at = every; at < 668; at += every) {
    const by = (each) => sign * (week[each][at] / week[each][at - every] - 1), best = Object.keys(week).sort((a, b) => by(b) - by(a))[0];
    if (best === coin) continue;
    if (coin) dollars = n * week[coin][at];
    [coin, n] = [best, (dollars * 0.997) / week[best][at]];
  }
  return (n * week[coin][668] * 0.997) / 10 - 100;
}
const written = (n) => `${n < 0 ? "−" : "+"}${Math.abs(n).toFixed(1)}%`, expected = { "The Follower": written(rule(96, 1)), "The Contrarian": written(rule(48, -1)) };

const started = Date.now(), log = (...words) => console.log(`${((Date.now() - started) / 1000).toFixed(0).padStart(4)}s`, ...words);
const { page, errors, url, close } = await openSite(8591);
const shot = async (name) => process.env.SHOTS && page.screenshot({ path: `${process.env.SHOTS}/${name}.png`, fullPage: true });
const press = (name) => page.getByRole("button", { name }).click();
const wait = (ms) => page.waitForTimeout(ms);

await page.goto(`${url}#/practice`);
await shot("advert");
await press("Take the job");
await page.getByText("Your key is under seal").waitFor();
await shot("sealing");
await page.getByRole("heading", { name: "Only you see this" }).waitFor();
log("three books are sealed");
assert.equal(await page.locator(".folder").count(), 3);

await press("Zcash");
await page.locator(".folder").first().getByText("1 page").waitFor();
assert.equal(await page.locator(".tile[aria-current]").innerText().then((text) => /Zcash/.test(text)), true);
await press("Open my book now");
await page.getByText("The contract refuses: too soon").waitFor();
log("cannot be opened early");
await page.locator(".folder").nth(1).locator("button.bar").first().click({ timeout: 40_000 });
assert.match(await page.locator("#peek").innerText(), /1,280 bytes[\s\S]*[0-9a-f]{200}/);
await press("Say that I bought the best coin yesterday");
await page.getByText("Filed.").waitFor();
await wait(12_000);
await press("BNB");
await shot("week");
log("traded, and claimed a trade that never was");

await page.getByText("How this page knows").waitFor({ timeout: 120_000 });
await wait(1500);
await shot("edition");
log("the books are open");
const ranking = await page.locator(".ranking li").allInnerTexts();
console.log(ranking.join("\n---\n"));
assert.equal(ranking.length, 3);
for (const [name, made] of Object.entries(expected)) assert.ok(ranking.some((text) => text.includes(name) && text.includes(made)), `${name} should have made ${made}`);
const rows = await page.locator(".trades tbody tr").allInnerTexts();
console.log(rows.join("\n"));
assert.equal(rows.length, 6); // paid in, Zcash, the claim, BNB, sold, taken home
assert.equal(await page.locator(".trades tr.void").count(), 1);
assert.match(await page.locator(".trades tr.void").innerText(), /Filed too late/);
assert.match(await page.locator(".proof").innerText(), /1 page does not count/);
await press("The Contrarian");
await page.getByText("The book of the Contrarian").waitFor();
assert.ok(await page.locator(".trades tbody tr").count() > 8);
await page.locator(".chart svg").hover({ position: { x: 300, y: 120 } });
await page.locator(".tip").getByText("Holding BNB").waitFor();
await shot("chart");
assert.deepEqual(errors, []);
await close();
log("done");
