// Goes through an open book and works out what its trader made. Everything here can be checked by whoever reads the
// book: the payments are in the contract, each trade has 1Click's signature under it, and the rules are these.
//
//   A trade counts if 1Click signed it, for this account, and its page was filed at most two minutes later. In that
//   time a price as a rule moves by 0.06% (BNB) to 0.13% (ZEC), and a trade costs more, so there is next to nothing in
//   waiting to see how one turns out before filing it.
//   A trade can only spend what the trades before it have earned. Money from elsewhere does not become a profit, and a
//   price far better than the market is a gift from a friend.
//   What counts in the end is the money that came home before the date. What did not is as good as lost.
import { COINS, genuine, SIGNER, symbolOf } from "./oneclick.js";

export const LATEST = 120; // seconds
const GIFT = 1.02;
const PRIVATE = "CONFIDENTIAL_INTENTS";
const dollars = (amount) => Number(amount) / 1e18;

/** What a page says, or why it does not count. */
function look(page, { account, keeper, signer }) {
  if (!page.text) return { problem: "nobody can read this page" };
  if (!genuine(page.text, page.signature, signer)) return { problem: "1Click did not sign this" };
  const o = JSON.parse(page.text), from = symbolOf(o.originAsset), to = symbolOf(o.destinationAsset);
  const kind = { [PRIVATE]: "trade", DESTINATION_CHAIN: "cash" }[o.recipientType];
  const said = { kind, from, to, amountIn: BigInt(o.amountIn), amountOut: BigInt(o.amountOut), usdIn: Number(o.amountInUsd), usdOut: Number(o.amountOutUsd), made: Date.parse(o.timestamp) / 1000, deposit: o.depositAddress };
  if (o.depositType !== PRIVATE || o.refundTo !== account || o.recipient !== (kind === "trade" ? account : keeper)) return { problem: "this is about another account" };
  if (o.dry || o.swapType !== "EXACT_INPUT" || o.minAmountOut !== o.amountOut) return { ...said, problem: "this is not a firm price" };
  if (!from || !to || (kind === "cash" && (from !== "USDT" || to !== "USDT"))) return { ...said, problem: "this is not a coin we know" };
  if (page.time - said.made > LATEST) return { ...said, problem: "filed too late" };
  if (said.usdOut > said.usdIn * GIFT) return { ...said, problem: "nobody gets a price this good" };
  return said;
}

/**
 * @param {object} book
 * @param book.payments  what the contract says was paid in: [{time, amount, deposit}]
 * @param book.pages     in the order they were filed: [{time, text, signature}], or only {time} if a page cannot be read
 * @param book.statusOf  what 1Click says became of the payment to a deposit address: "SUCCESS", or something else
 * @returns the lines of the book, what is left in the account, and the result. Amounts are in the coin's smallest unit
 */
export function replay({ account, keeper, payments, pages, statusOf = () => undefined, signer = SIGNER }) {
  const has = Object.fromEntries(Object.keys(COINS).map((symbol) => [symbol, 0n]));
  const cost = Object.fromEntries(Object.keys(COINS).map((symbol) => [symbol, 0])); // of what it has, in dollars
  const seen = new Set();
  let paidIn = 0n, cashedOut = 0n;

  const pay = ({ time, amount, deposit }) => {
    const status = statusOf(deposit), line = { kind: "fund", time, amountIn: amount, amountOut: amount, from: "USDT", to: "USDT", deposit, status };
    if (status === "REFUNDED") return { ...line, problem: "it never arrived, and went back" };
    [paidIn, has.USDT] = [paidIn + amount, has.USDT + amount];
    return line;
  };

  const turn = (page) => {
    const line = { page: page.number, time: page.time, ...look(page, { account, keeper, signer }) };
    if (line.problem) return line;
    const { kind, from, to, amountIn, amountOut, usdIn, usdOut, deposit } = line;
    if (seen.has(deposit)) return { ...line, problem: "filed before" };
    seen.add(deposit);
    line.status = statusOf(deposit);
    if (line.status && line.status !== "SUCCESS") return { ...line, problem: "priced and filed, but never carried out" };

    if (kind === "cash") {
      const own = amountIn < has.USDT ? amountIn : has.USDT;
      line.counts = (amountOut * own) / amountIn;
      cashedOut += line.counts;
      has.USDT -= own;
      // A thousandth is rounding. More than that came from somewhere else.
      if ((amountIn - own) * 1000n > amountIn) line.problem = "some of this money is not from the trades in this book";
      return line;
    }
    if (amountIn > has[from]) return { ...line, problem: "it spends more than the book had" };
    const worth = to === "USDT" ? dollars(amountOut) : from === "USDT" ? dollars(amountIn) : (usdIn + usdOut) / 2;
    if (from !== "USDT") {
      const paid = cost[from] * (Number(amountIn) / Number(has[from]));
      line.gain = worth / paid - 1;
      cost[from] -= paid;
    }
    if (to !== "USDT") cost[to] += worth;
    [has[from], has[to]] = [has[from] - amountIn, has[to] + amountOut];
    return line;
  };

  const events = [...payments.map((payment) => ({ time: payment.time, do: () => pay(payment) })), ...pages.map((page, number) => ({ time: page.time, do: () => turn({ number, ...page }) }))];
  const lines = events.sort((a, b) => a.time - b.time).map((event) => ({ ...event.do(), has: { ...has }, paidIn, home: cashedOut }));
  const result = cashedOut - paidIn;
  return {
    lines, paidIn, cashedOut, result, percent: paidIn ? Number((result * 1_000_000n) / paidIn) / 10_000 : 0,
    left: Object.fromEntries(Object.entries(has).filter(([, amount]) => amount)),
  };
}

/**
 * How the book stood at some moment, in dollars: what it held, at that moment's prices, and what had come home.
 * @param priceOf  (symbol, time) => dollars for one coin
 */
export function worth(lines, time, priceOf) {
  const { has = {}, home = 0n, paidIn = 0n } = lines.findLast((line) => line.time <= time) ?? {};
  const held = Object.entries(has).reduce((sum, [symbol, amount]) => (amount ? sum + (Number(amount) / 10 ** COINS[symbol].decimals) * priceOf(symbol, time) : sum), 0);
  return { value: held + dollars(home), paidIn: dollars(paidIn) };
}
