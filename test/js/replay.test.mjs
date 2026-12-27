import assert from "node:assert/strict";
import { readFileSync } from "node:fs";
import { test } from "node:test";
import { COINS, request, signatureOf, signedText } from "../../js/oneclick.js";
import { LATEST, replay, worth } from "../../js/replay.js";
import { sign, signer } from "../fixtures/own.mjs";

const real = JSON.parse(readFileSync(new URL("../fixtures/quotes.json", import.meta.url)));
const [account, keeper] = [`0x${"a1".repeat(20)}`, `0x${"b2".repeat(20)}`];
const units = (n, symbol = "USDT") => BigInt(Math.round(n * 1e6)) * 10n ** BigInt(COINS[symbol].decimals) / 1_000_000n;
const START = Date.parse("2027-01-10T12:00:00Z") / 1000;
let deposits = 0;

/** A page with an offer signed by our own key, made `at` seconds after the start and filed ten seconds later. */
function page(kind, from, gives, to, gets, { at = 60, filed = at + 10, who = { account, keeper }, usd = [gives, gets].map((n, i) => ([from, to][i] === "USDT" ? n : undefined)), quote = {}, ask = {} } = {}) {
  const known = usd[0] ?? usd[1] ?? 100, [amountIn, amountOut] = [units(gives, from), units(gets, to)].map(String);
  const quoteRequest = { ...request({ kind, ...who, from, to, amount: amountIn }), ...ask };
  const answer = sign({ quoteRequest, quote: {
    amountIn, amountInFormatted: String(gives), amountInUsd: String(usd[0] ?? known), minAmountIn: amountIn, amountOut, amountOutFormatted: String(gets),
    amountOutUsd: String(usd[1] ?? known), minAmountOut: amountOut, timeEstimate: 10, deadline: "x", timeWhenInactive: "x", depositAddress: `deposit ${deposits++}`, ...quote,
  } }, {}, new Date((START + at) * 1000).toISOString());
  return { time: START + filed, text: signedText(answer), signature: signatureOf(answer) };
}
const paid = (amount, time = START) => ({ time, amount: units(amount), deposit: `payment ${deposits++}` });
const run = (payments, pages, more) => replay({ account, keeper, payments, pages, signer, ...more });
const problems = ({ lines }) => lines.map(({ problem }) => problem);

test("a good week", () => {
  const r = run([paid(1000)], [
    page("trade", "USDT", 600, "BNB", 1.25, { at: 100 }), page("trade", "USDT", 400, "ZEC", 0.5, { at: 200 }),
    page("trade", "BNB", 1.25, "USDT", 750, { at: 300 }), page("trade", "ZEC", 0.5, "USDT", 380, { at: 400 }), page("cash", "USDT", 1130, "USDT", 1129.99, { at: 500 }),
  ]);
  assert.deepEqual(problems(r), Array(6).fill(undefined));
  assert.equal(r.paidIn, units(1000));
  assert.equal(r.cashedOut, units(1129.99));
  assert.equal(r.result, units(129.99));
  assert.equal(r.percent, 12.999);
  assert.deepEqual(r.left, {});
  assert.ok(Math.abs(r.lines[3].gain - 0.25) < 1e-9);
  assert.ok(Math.abs(r.lines[4].gain + 0.05) < 1e-9);
  assert.deepEqual(r.lines.map(({ kind }) => kind), ["fund", "trade", "trade", "trade", "trade", "cash"]);
});

test("a bad week, and what stays inside is lost", () => {
  const r = run([paid(1000)], [
    page("trade", "USDT", 1000, "SOL", 10, { at: 100 }), page("trade", "SOL", 6, "USDT", 480, { at: 200 }), page("cash", "USDT", 400, "USDT", 399.99, { at: 300 }),
  ]);
  assert.equal(r.result, units(399.99 - 1000));
  assert.deepEqual(r.left, { USDT: units(80), SOL: units(4, "SOL") });
  assert.ok(r.percent < -60 && r.percent > -61);
});

test("an empty book lost everything, and a book with no money made nothing", () => {
  assert.equal(run([paid(50)], []).percent, -100);
  assert.deepEqual(run([], []), { lines: [], paidIn: 0n, cashedOut: 0n, result: 0n, percent: 0, left: {} });
});

test("a sold part keeps the cost of the rest", () => {
  const r = run([paid(1000)], [
    page("trade", "USDT", 500, "ETH", 0.5, { at: 1 }), page("trade", "USDT", 500, "ETH", 0.25, { at: 2 }), // on average 1,333.33
    page("trade", "ETH", 0.25, "USDT", 400, { at: 3 }), page("trade", "ETH", 0.5, "BTC", 0.02, { at: 4, usd: [995, 1005] }), page("trade", "BTC", 0.02, "USDT", 1100, { at: 5 }),
  ]);
  const gains = r.lines.map(({ gain }) => gain && Number(gain.toFixed(6)));
  assert.deepEqual(gains, [undefined, undefined, undefined, 0.2, 0.5, 0.1]);
});

test("money from elsewhere is not a profit", () => {
  const r = run([paid(1000)], [page("trade", "USDT", 1000, "BNB", 2), page("trade", "BNB", 2, "USDT", 900, { at: 100 }), page("cash", "USDT", 1800, "USDT", 1800, { at: 200 })]);
  assert.equal(r.cashedOut, units(900));
  assert.equal(r.result, units(-100));
  assert.match(r.lines.at(-1).problem, /not from the trades/);
  // A second try finds nothing left.
  const again = run([paid(1000)], [page("cash", "USDT", 1000, "USDT", 1000), page("cash", "USDT", 500, "USDT", 500, { at: 200 })]);
  assert.equal(again.result, 0n);
  assert.match(again.lines.at(-1).problem, /not from the trades/);
});

test("a rounding error is no accusation", () => {
  const r = run([paid(1000)], [page("cash", "USDT", 1000.9, "USDT", 1000.9)]);
  assert.equal(r.lines[1].problem, undefined);
  assert.equal(r.cashedOut, units(1000));
  assert.match(run([paid(1000)], [page("cash", "USDT", 1001.1, "USDT", 1001.1)]).lines[1].problem, /not from the trades/);
});

test("what does not count", () => {
  const stranger = `0x${"c3".repeat(20)}`, good = page("trade", "USDT", 10, "BNB", 0.02), changed = { ...good, text: good.text.replace('"amountOut":"2', '"amountOut":"9') };
  assert.notEqual(changed.text, good.text);
  const cases = [
    [{ time: START + 70 }, /nobody can read/],
    [changed, /did not sign/],
    [page("trade", "USDT", 10, "BNB", 0.02, { who: { account: stranger, keeper } }), /another account/],
    [page("cash", "USDT", 10, "USDT", 10, { who: { account: stranger, keeper } }), /another account/],
    [page("cash", "USDT", 10, "USDT", 10, { who: { account, keeper: stranger } }), /another account/],
    [page("trade", "USDT", 10, "BNB", 0.02, { ask: { recipient: stranger } }), /another account/],
    [page("fund", "USDT", 10, "USDT", 10), /another account/],
    [page("trade", "USDT", 10, "BNB", 0.02, { ask: { depositType: "ORIGIN_CHAIN" } }), /another account/],
    [page("trade", "USDT", 10, "BNB", 0.02, { ask: { dry: true } }), /firm price/],
    [page("trade", "USDT", 10, "BNB", 0.02, { ask: { swapType: "FLEX_INPUT" } }), /firm price/],
    [page("trade", "USDT", 10, "BNB", 0.02, { quote: { minAmountOut: "1" } }), /firm price/],
    [page("trade", "USDT", 10, "BNB", 0.02, { ask: { destinationAsset: "nep141:someones.token" } }), /not a coin/],
    [page("trade", "USDT", 10, "BNB", 0.02, { ask: { originAsset: "nep141:someones.token" } }), /not a coin/],
    [page("cash", "USDT", 10, "USDT", 10, { ask: { destinationAsset: COINS.BNB.asset } }), /not a coin/],
    [page("cash", "USDT", 10, "USDT", 10, { ask: { originAsset: COINS.BNB.asset } }), /not a coin/],
    [page("trade", "USDT", 10, "BNB", 0.02, { at: 60, filed: 60 + LATEST + 1 }), /too late/],
    [page("trade", "USDT", 10, "BNB", 0.02, { usd: [10, 10.21] }), /this good/],
    [page("trade", "USDT", 1000.000001, "BNB", 2), /more than the book had/],
    [page("trade", "BNB", 0.1, "USDT", 50), /more than the book had/],
  ];
  for (const [each, problem] of cases) {
    const r = run([paid(1000)], [each]);
    assert.match(r.lines[1].problem ?? "nothing", problem);
    assert.deepEqual(r.left, { USDT: units(1000) }, String(problem));
  }
  for (const each of [good, page("trade", "USDT", 10, "BNB", 0.02, { at: 60, filed: 60 + LATEST }), page("trade", "USDT", 10, "BNB", 0.02, { usd: [10, 10.19] }), page("trade", "USDT", 1000, "BNB", 2)]) {
    assert.equal(run([paid(1000)], [each]).lines[1].problem, undefined);
  }
});

test("the same trade counts once", () => {
  const trade = page("trade", "USDT", 100, "BNB", 0.2), r = run([paid(1000)], [trade, { ...trade, time: trade.time + 5 }]);
  assert.deepEqual(r.left, { USDT: units(900), BNB: units(0.2, "BNB") });
  assert.match(r.lines[2].problem, /filed before/);
});

test("1Click's word on whether it was carried out", () => {
  const trade = page("trade", "USDT", 100, "BNB", 0.2), payment = paid(1000), deposit = JSON.parse(trade.text).depositAddress;
  const says = (word) => run([payment], [trade], { statusOf: (at) => (at === deposit ? word : "SUCCESS") });
  assert.equal(says("SUCCESS").lines[1].problem, undefined);
  assert.equal(says(undefined).lines[1].problem, undefined);
  for (const word of ["PENDING_DEPOSIT", "REFUNDED", "FAILED", "INCOMPLETE_DEPOSIT"]) {
    assert.match(says(word).lines[1].problem, /never carried out/);
    assert.deepEqual(says(word).left, { USDT: units(1000) });
  }
  const back = run([payment, paid(200)], [], { statusOf: (at) => (at === payment.deposit ? "REFUNDED" : undefined) });
  assert.equal(back.paidIn, units(200));
  assert.match(back.lines[0].problem, /went back/);
});

test("lines come in the order of their time", () => {
  const r = run([paid(1000, START + 50), paid(500, START + 90)], [page("trade", "USDT", 1000, "BNB", 2, { at: 60 }), page("trade", "USDT", 500, "BNB", 1, { at: 80, filed: 90 })]);
  assert.deepEqual(r.lines.map(({ kind, page: number }) => [kind, number]), [["fund", undefined], ["trade", 0], ["fund", undefined], ["trade", 1]]);
  assert.deepEqual(problems(r), Array(4).fill(undefined));
  assert.match(run([paid(1000, START + 71)], [page("trade", "USDT", 1000, "BNB", 2, { at: 60 })]).lines[0].problem, /more than the book had/);
});

test("offers that 1Click really signed", () => {
  const [bought, sold, zec, other] = real.trade, [home] = real.cash;
  const at = (answer) => ({ time: Math.floor(Date.parse(answer.timestamp) / 1000) + 20, text: signedText(answer), signature: signatureOf(answer) });
  const r = replay({ account: real.account, keeper: real.keeper, payments: [paid(1500, 0)], pages: [bought, sold, zec, other, home].map(at) });
  assert.deepEqual(problems(r).map((problem) => problem?.slice(0, 13)), [undefined, undefined, undefined, undefined, "it spends mor", undefined]);
  assert.equal(r.cashedOut, BigInt(home.quote.amountOut));
  assert.ok(r.lines[2].gain < 0 && r.lines[2].gain > -0.01, "there and back costs half a percent");
  assert.match(replay({ account: real.account, keeper: real.keeper, payments: [paid(1500, 0)], pages: [bought].map(at), signer }).lines[1].problem, /did not sign/);
});

test("what a book was worth along the way", () => {
  const { lines } = run([paid(1000)], [
    page("trade", "USDT", 600, "BNB", 1.25, { at: 100 }), page("trade", "USDT", 9999, "ZEC", 1, { at: 200 }), // the second one does not count
    page("trade", "BNB", 1.25, "USDT", 750, { at: 300 }), page("cash", "USDT", 1000, "USDT", 1000, { at: 400 }),
  ]);
  const priceOf = (symbol, time) => ({ USDT: 1, BNB: time < START + 250 ? 480 : 600 })[symbol], at = (seconds) => worth(lines, START + seconds, priceOf).value;
  assert.deepEqual([-1, 0, 110, 250, 310, 410].map(at), [0, 1000, 1000, 1150, 1150, 1150]);
  assert.deepEqual(worth(lines, START - 1, priceOf), { value: 0, paidIn: 0 });
  assert.equal(worth(lines, START + 5000, priceOf).paidIn, 1000);
});
