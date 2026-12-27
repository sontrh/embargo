import assert from "node:assert/strict";
import { test } from "node:test";
import { setTimeout as pause } from "node:timers/promises";
import { privateKeyToAccount } from "viem/accounts";
import { genuine, request, signatureOf, signedText, signIntent } from "../../js/oneclick.js";
import { standIn } from "../../server/stand-in.js";
import { SIGNER } from "../../web/stand-in.js";

const key = `0x${"51".repeat(32)}`, account = privateKeyToAccount(key).address.toLowerCase(), keeper = `0x${"b2".repeat(20)}`, DOLLAR = 10n ** 18n;

/** A stand-in with `there` of play money at every address, and the questions that a desk would pass on to it. */
function open({ state, there = 0n, pay = async () => {} } = {}) {
  const kept = [], answer = standIn({ balanceOf: async () => there, pay, state, keep: (each) => kept.push(JSON.stringify(each)), prices: async () => ({ USDT: 1, BNB: 500 }), takes: 5 });
  const ask = async (path, body) => {
    const reply = await answer(`https://1click/v0/${path}`, body ? { body: JSON.stringify(body) } : {});
    return { status: reply.status, ...await reply.json() };
  };
  const quote = (kind, amount, from, to) => ask("quote", request({ kind, account, keeper, from, to, amount: String(amount) }));
  const statusOf = async ({ quote: { depositAddress } }) => (await ask(`status?depositAddress=${depositAddress}`)).status;
  /** Signs the way the site does, and hands it in. */
  const accept = async (offer, by = key) => {
    const { intent } = await ask("generate-intent", { signerId: account, depositAddress: offer.quote.depositAddress });
    const { payload, signature } = by === key ? await signIntent(intent.payload, by, offer) : { payload: intent.payload, signature: (await signIntent(intent.payload.replace(account, privateKeyToAccount(by).address.toLowerCase()), by, offer)).signature };
    return ask("submit-intent", { type: "swap_transfer", signedData: { standard: "erc191", payload, signature } });
  };
  return { ask, quote, statusOf, accept, kept };
}
const settled = () => pause(40);

test("signs as 1Click does, with a key of its own", async () => {
  const offer = await open().quote("trade", 100n * DOLLAR, "USDT", "BNB");
  assert.ok(genuine(signedText(offer), signatureOf(offer), SIGNER));
  assert.ok(!genuine(signedText(offer), signatureOf(offer)));
});

test("takes money in when it is there, trades it, and pays it out", async () => {
  const paid = [], poor = open(), offer = await poor.quote("fund", 100n * DOLLAR);
  assert.equal(await poor.statusOf(offer), "PENDING_DEPOSIT");

  // Switched off and on again in between: the offer is still good.
  const rich = open({ state: JSON.parse(poor.kept.at(-1)), there: 100n * DOLLAR, pay: async (...all) => paid.push(all) });
  assert.equal(await rich.statusOf(offer), "SUCCESS");
  assert.equal(await rich.statusOf(offer), "SUCCESS");
  const there = await rich.quote("trade", 100n * DOLLAR, "USDT", "BNB");
  assert.equal((await rich.accept(there)).status, 201);
  await settled();
  assert.equal(await rich.statusOf(there), "SUCCESS");
  const back = await rich.quote("trade", there.quote.amountOut, "BNB", "USDT");
  await rich.accept(back);
  await settled();
  const home = await rich.quote("cash", back.quote.amountOut);
  await rich.accept(home);
  await settled();
  assert.equal(await rich.statusOf(home), "SUCCESS");
  assert.deepEqual(paid, [[keeper, BigInt(back.quote.amountOut)]]);
  assert.ok(BigInt(back.quote.amountOut) > 99n * DOLLAR && BigInt(back.quote.amountOut) < 100n * DOLLAR);
});

test("pays out a coin in dollars, too", async () => {
  const paid = [], { quote, accept, statusOf } = open({ there: 100n * DOLLAR, pay: async (...all) => paid.push(all) });
  await statusOf(await quote("fund", 100n * DOLLAR));
  const coin = await quote("trade", 100n * DOLLAR, "USDT", "BNB");
  await accept(coin);
  await settled();
  const home = await quote("cash", coin.quote.amountOut, "BNB");
  await accept(home);
  await settled();
  assert.deepEqual(paid, [[keeper, BigInt(home.quote.amountOut)]]);
  assert.ok(paid[0][1] > 99n * DOLLAR && paid[0][1] < 100n * DOLLAR);
});

test("carries nothing out twice, without the money, or for somebody else", async () => {
  const { quote, accept, statusOf } = open({ there: 100n * DOLLAR }), offer = await quote("trade", 60n * DOLLAR, "USDT", "BNB");
  assert.match((await accept(offer)).message, /does not have that much/);
  await statusOf(await quote("fund", 100n * DOLLAR));
  assert.match((await accept(offer, `0x${"52".repeat(32)}`)).message, /not signed by the private account/);
  assert.equal((await accept(offer)).status, 201);
  assert.match((await accept(offer)).message, /carried out already/);
  await settled();
  assert.match((await accept(await quote("trade", 60n * DOLLAR, "USDT", "BNB"))).message, /does not have that much/);
});

test("gives the money back when it cannot pay it out", async () => {
  const { quote, accept, statusOf } = open({ there: 100n * DOLLAR, pay: async () => { throw new Error("no gas"); } });
  await statusOf(await quote("fund", 100n * DOLLAR));
  const home = await quote("cash", 100n * DOLLAR);
  await accept(home);
  await settled();
  assert.equal(await statusOf(home), "REFUNDED");
  assert.equal((await accept(await quote("trade", 100n * DOLLAR, "USDT", "BNB"))).status, 201);
});

test("does not know what it has not offered", async () => {
  const { ask } = open();
  assert.equal((await ask(`status?depositAddress=${"0f".repeat(32)}`)).status, 404);
  assert.equal((await ask("generate-intent", { signerId: account, depositAddress: "0f" })).status, 400);
});
