// The practice's other thread: the chain in the page, the prices of the week, the stand-in for 1Click and the two rivals.
//
// The seals are real, and so is the date: a round of drand that comes a minute and a half after the start. The chain's
// clock runs through the seven days before that date, a quarter of an hour every eighth of a second, so that the rules
// about time mean what they mean in a real book.
import { bytesToHex, parseEther } from "viem";
import { breakSeal, contextOf, lockWith, pagesWith, readBook } from "../js/chain.js";
import { fetchSignature, roundAt, timeOf } from "../js/drand.js";
import { addressOf, pointOf, toHex } from "../js/key.js";
import { COINS, signatureOf, signedText, toOffer } from "../js/oneclick.js";
import { write } from "../js/pages.js";
import { replay, worth } from "../js/replay.js";
import { seal } from "../js/seal.js";
import code from "./contracts.json" with { type: "json" };
import { CHAIN, Town } from "./engine.js";
import { offer, SIGNER } from "./stand-in.js";
import week from "./week.json" with { type: "json" };

const QUARTER = 900, STEPS = 672, DAY = 96, HOME = STEPS - 4; // the last hour is for bringing the money home
const PLAY = 100; // seconds, sealing included
const STAKE = parseEther("1000"), SIGN = `0x${SIGNER}`;
const TRADED = Object.keys(week);

const pricesAt = (step) => ({ USDT: 1, ...Object.fromEntries(TRADED.map((coin) => [coin, week[coin][step]])) });
/** The coin that changed most since `back` quarters ago: upwards for 1, downwards for -1. */
const extreme = (step, back, sign) => {
  const change = (coin) => sign * (week[coin][step] / week[coin][step - back]);
  return TRADED.reduce((best, coin) => (change(coin) > change(best) ? coin : best));
};
const RIVALS = [
  { name: "The Follower", every: DAY, pick: (step) => extreme(step, DAY, 1) },
  { name: "The Contrarian", every: DAY / 2, pick: (step) => extreme(step, DAY / 2, -1) },
];

const random = () => 1n + (BigInt(bytesToHex(crypto.getRandomValues(new Uint8Array(48)))) % (2n ** 252n));
const tell = (event, detail) => postMessage({ event, detail });
const pause = (ms) => new Promise((resolve) => setTimeout(resolve, ms));

let town, round, date, opened, done = 0, traders = [];
const place = (number) => ({ chainId: CHAIN, contract: town.embargo, book: number });
const timeAt = (step) => date - (STEPS - step) * QUARTER;
const stepNow = () => Math.min(STEPS, Math.max(0, Math.floor(((Date.now() / 1000 - opened) / (date - opened)) * STEPS)));

async function begin({ name, every, pick }) {
  const keeper = addressOf(random()), keys = { account: random(), reader: random() }, account = addressOf(keys.account);
  const sealed = seal({ base: pointOf(1n), secret: keys.reader, round, context: contextOf({ chainId: CHAIN, contract: town.embargo, keeper, account }) });
  const { result } = await town.write(keeper, "begin", name, BigInt(round), account, bytesToHex(lockWith(pointOf(keys.reader), sealed)));
  const trader = { name, keeper, account, keys, every, pick, number: Number(result), holds: "USDT", amount: STAKE, pages: 0, home: false };
  await town.money(keeper, "mint", keeper, STAKE);
  await town.money(keeper, "approve", town.embargo, STAKE);
  await town.write(keeper, "fund", result, toOffer(offer({ kind: "fund", account, keeper, amount: String(STAKE) }, pricesAt(0), town.time)));
  traders.push(trader);
  tell("begun", { number: trader.number, name });
}

/** Whatever is on the page, the contract takes it. It cannot read it. */
async function file(trader, { text, signature }, claimed) {
  const page = bytesToHex(write({ text, signature }, trader.keys.reader, place(trader.number)));
  await town.write(trader.account, "file", BigInt(trader.number), page);
  trader.pages++;
  tell("filed", { number: trader.number, pages: trader.pages, page, claimed });
}
const words = (answer) => ({ text: signedText(answer), signature: signatureOf(answer) });
const ask = ({ account, keeper, holds, amount }, to, step, kind = "trade") =>
  offer({ kind, account, keeper, from: holds, to, amount: String(amount) }, pricesAt(step), timeAt(step));

async function move(trader, to, step) {
  if (trader.home || trader.holds === to) return;
  town.time = timeAt(step);
  const answer = ask(trader, to, step);
  await file(trader, words(answer));
  [trader.holds, trader.amount] = [to, BigInt(answer.quote.amountOut)];
}

async function bringHome(trader, step) {
  if (trader.home) return;
  await move(trader, "USDT", step);
  await file(trader, words(ask(trader, "USDT", step, "cash")));
  trader.home = true;
}

const standing = ({ holds, amount, home }) => ({ holds, home, amount: Number(amount) / 10 ** COINS[holds].decimals });

const acts = {
  /** Three books begin, all for the same date. */
  async open() {
    round = roundAt(Date.now() / 1000 + PLAY);
    date = timeOf(round);
    town = await Town.open(code, SIGN, timeAt(0));
    for (const trader of [{ name: "You" }, ...RIVALS]) {
      await begin(trader);
      await pause(0);
    }
    opened = Date.now() / 1000;
    setTimeout(() => queue(tick));
    return { date, opened, round };
  },

  async move(to) {
    await move(traders[0], to, stepNow());
    return standing(traders[0]);
  },

  /** The visitor writes in the best thing that they could have bought a day ago, at the price it had then. */
  async late() {
    const step = Math.min(stepNow(), HOME), before = Math.max(0, step - DAY), best = TRADED.reduce((a, b) => (week[a][step] / week[a][before] > week[b][step] / week[b][before] ? a : b));
    const answer = offer({ kind: "trade", account: traders[0].account, keeper: traders[0].keeper, from: "USDT", to: best, amount: String(STAKE) }, pricesAt(before), timeAt(before));
    town.time = timeAt(step);
    await file(traders[0], words(answer), true);
    return best;
  },

  /** The visitor tries to stop while they are ahead. */
  async stop() {
    town.time = Math.min(timeAt(stepNow()), date - 1);
    await town.write(traders[0].keeper, "open", 0n, traders[0].keys.reader);
  },
};

async function tick() {
  const step = stepNow();
  while (done < step) {
    done++;
    if (done < HOME) for (const rival of traders) if (rival.every && done % rival.every === 0) await move(rival, rival.pick(done), done);
    if (done === HOME) {
      for (const trader of traders) await bringHome(trader, HOME);
      tell("home", standing(traders[0]));
    }
  }
  if (step === STEPS) return finish();
  setTimeout(() => queue(tick), 80);
}

/** The date has come. From here on nothing is used that is not on the chain, or drand's. */
async function finish() {
  tell("date");
  let signature;
  while (!signature) {
    await pause(700);
    try { signature = await fetchSignature(round); } catch (error) { tell("waiting", error.message); }
  }
  town.time = date;
  const times = Array.from({ length: STEPS / 4 + 1 }, (_, i) => timeAt(i * 4)), priceOf = (coin, time) => (coin === "USDT" ? 1 : week[coin][Math.round((time - timeAt(0)) / QUARTER)]);
  const books = [];
  for (const { number } of traders) {
    const book = await readBook(town.read, number), key = breakSeal(book, signature);
    await town.write(undefined, "open", BigInt(number), key);
    const report = replay({ ...book, pages: pagesWith(key, book, { chainId: CHAIN, contract: town.embargo }), signer: SIGNER });
    books.push({ ...report, name: book.name, number, key: toHex(key), values: times.map((time) => worth(report.lines, time, priceOf).value) });
  }
  tell("opened", { books, times, start: timeAt(0), holding: times.map((time) => (1000 * priceOf("BNB", time)) / priceOf("BNB", timeAt(0))), signature: bytesToHex(signature) });
}

// One thing at a time, in the order it was asked.
let line = Promise.resolve();
const queue = (act) => (line = line.then(act).catch((error) => tell("trouble", error.message)));
onmessage = ({ data: { id, name, args } }) => queue(() => acts[name](...args).then((result) => postMessage({ id, result }), (error) => postMessage({ id, error: error.message })));
