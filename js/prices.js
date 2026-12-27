// What the coins cost on the open market, from Binance's public data. The curve in print is drawn with it, and the desk
// shows what a book is worth now. A book's result never depends on it.
const PAIRS = { BNB: "BNBUSDT", BTC: "BTCUSDT", ETH: "ETHUSDT", SOL: "SOLUSDT", ZEC: "ZECUSDT", DOGE: "DOGEUSDT", NEAR: "NEARUSDT" };
const API = "https://data-api.binance.vision/api/v3";
const STEPS = [["1m", 60], ["5m", 300], ["15m", 900], ["1h", 3600], ["4h", 14_400], ["1d", 86_400]];

const ask = async (path) => {
  const reply = await fetch(API + path, { signal: AbortSignal.timeout(10_000) });
  if (!reply.ok) throw new Error("no market prices at the moment");
  return reply.json();
};

/** @returns {Promise<(symbol: string, time: number) => number>} the price of a coin at any moment between two others */
export async function pricesBetween(symbols, from, to) {
  const [interval, step] = STEPS.find(([, seconds]) => (to - from) / seconds <= 900) ?? STEPS.at(-1);
  const curves = Object.fromEntries(await Promise.all(symbols.filter((symbol) => symbol !== "USDT").map(async (symbol) => {
    const rows = await ask(`/klines?symbol=${PAIRS[symbol]}&interval=${interval}&startTime=${(from - step) * 1000}&endTime=${to * 1000}&limit=1000`);
    return [symbol, rows.map(([opened, open]) => [opened / 1000, Number(open)])];
  })));
  return (symbol, time) => {
    if (symbol === "USDT") return 1;
    const curve = curves[symbol];
    return (curve.findLast(([opened]) => opened <= time) ?? curve[0])[1];
  };
}

/** What every coin costs now. */
export async function pricesNow() {
  const list = await ask(`/ticker/price?symbols=${encodeURIComponent(JSON.stringify(Object.values(PAIRS)))}`), of = Object.fromEntries(list.map(({ symbol, price }) => [symbol, Number(price)]));
  return { USDT: 1, ...Object.fromEntries(Object.entries(PAIRS).map(([symbol, pair]) => [symbol, of[pair]])) };
}
