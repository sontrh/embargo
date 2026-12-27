// The trader's desk: pay in, trade, bring the money home. Every trade goes the same way: a firm price that 1Click has
// signed, the page with that price on the chain, and only then the trade itself.
import { bytesToHex, formatUnits, parseUnits } from "viem";
import { ask, statusesOf } from "../js/ask.js";
import { moneyAbi, pagesWith, readBook, readBooks } from "../js/chain.js";
import { timeOf } from "../js/drand.js";
import { addressOf, toHex } from "../js/key.js";
import { COINS, genuine, signatureOf, signedText, signIntent, toOffer } from "../js/oneclick.js";
import { write } from "../js/pages.js";
import { pricesNow } from "../js/prices.js";
import { replay, worth } from "../js/replay.js";
import { GAS_MONEY, keysOf, ordinalOf, seats } from "./begin.js";
import { noPress } from "./books.js";
import { testnet } from "./network.js";
import { coins, dollars, percent, trades, usd } from "./print.js";
import { busy, button, clock, el, moment, plural, show, toast, wait } from "./ui.js";
import { accountWallet, address, client, connectWallet, gasPrice, link, network, onWallet, place, read, send, sendMoney, signer } from "./wallet.js";

const now = () => Date.now() / 1000;
const PAGE_GAS = 500_000n; // a little more than a page needs
const FRESH = 75; // seconds. A page has to be on the chain two minutes after its price was signed
const WAY = ["PENDING_DEPOSIT", "KNOWN_DEPOSIT_TX", "PROCESSING"];

export function deskPage(root, argument) {
  if (!network.contract || !network.server) { noPress(root, "Your desk"); return () => {}; }
  const number = Number(argument), base = { ...place, book: number };
  let alive = true, book, keys, state, market, timer;
  const stopWatching = onWallet(() => alive && open().catch((error) => toast(error.message)));

  async function open() {
    show(root, busy("Reading the chain…"));
    const books = await readBooks(read, 10_000), found = books.find((each) => each.number === number);
    if (!found) return show(root, el("section.plain", el("h1", "No such book")));
    const plain = (...rest) => show(root, el("section.plain", el("h1", found.name), rest));
    if (!address()) return plain(el("p", "Your desk opens with the wallet that began this book."), el("p.buttons", button("Connect wallet", connectWallet)));
    if (address() !== found.keeper) return plain(el("p", "This book was begun by another wallet, ", link("address", found.keeper), "."), el("p.buttons", el("a.button.quiet", { href: `#/book/${number}` }, "See the book")));
    keys = seats.get(number);
    if (!keys) {
      return plain(el("p", "Sign the same sentence as at the beginning, and your browser has the keys of this book again. They are kept nowhere."), el("p.buttons", button("Sit down at your desk", async () => {
        const made = await keysOf(ordinalOf(books, found.keeper, number));
        if (addressOf(made.account) !== found.account) throw new Error("This signature gives other keys. The wallet does not sign the same way each time, or it is another one.");
        seats.set(number, made);
        await open();
      })));
    }
    await refresh();
  }

  /** Read the book as its readers will, and see what 1Click says about it. */
  async function look() {
    book = await readBook(read, number);
    const pages = pagesWith(keys.reader, book, place), deposits = [...book.payments.map(({ deposit }) => deposit), ...pages.map(({ text }) => { try { return JSON.parse(text).depositAddress; } catch { return ""; } })].filter(Boolean);
    const [statuses, prices, gas, price] = await Promise.all([statusesOf(network.server, deposits), pricesNow().catch(() => market), client.getBalance({ address: book.account }), gasPrice()]);
    market = prices;
    state = { ...replay({ ...book, pages, signer, statusOf: (deposit) => statuses.get(deposit) }), gas, room: Number(gas / (PAGE_GAS * price)) };
    // What is still on its way does not count yet.
    // A trade is handed in seconds after its page. If 1Click still waits for it a minute later, it never got there.
    state.coming = state.lines.filter(({ kind, time, status }) => WAY.includes(status) && now() - time < (kind === "fund" || status !== WAY[0] ? 900 : 90));
    for (const line of state.coming) line.problem = "still on its way";
  }
  async function refresh() {
    await look();
    if (alive) draw();
  }

  function draw() {
    const date = timeOf(book.round), over = now() > date, has = Object.entries(state.left), left = el("b");
    const total = market && worth(state.lines, now(), (symbol) => market[symbol]), log = el("ol.wire", { hidden: true, "aria-live": "polite" });
    const say = (...text) => { log.hidden = false; const line = el("li", text); log.append(line); return line; };
    clearInterval(timer);
    const tick = () => {
      left.textContent = over ? "The date has come." : `Opens in ${clock(Math.max(0, date - now()))}`;
      if (!over && now() > date) draw();
    };
    if (!over) timer = setInterval(tick, 1000);
    tick();
    show(root, el("section.plain",
      el("h1", book.name, " ", el("span.small", el("a", { href: `#/book/${number}` }, "as everybody sees it"))),
      el("p", left, over ? "" : `, on ${moment(date)}. What has not come home by then counts as lost.`),
      el("div.two",
        el("div.desk", el("h3", "Only you see this"),
          el("p.money", el("b", total ? dollars(total.value) : "…"), state.paidIn > 0n && total ? ` ${percent((total.value / total.paidIn - 1) * 100)}` : "", el("span", state.paidIn ? ` of ${usd(state.paidIn)} paid in` : " Nothing has been paid in yet")),
          has.length > 0 && el("table.holdings", el("tbody", has.map(([symbol, amount]) => el("tr", el("th", { scope: "row" }, COINS[symbol].name), el("td", coins(amount, symbol)), el("td", market ? dollars((Number(amount) / 10 ** COINS[symbol].decimals) * market[symbol]) : ""))))),
          state.coming.length > 0 && el("p", el("span.wait"), `${plural(state.coming.length, "payment is", "payments are")} on the way. `, button("Look again", refresh, "button.link")),
          !over && has.length > 0 && tradeForm(say), log),
        el("div", !over && payIn(say), !over && state.left.USDT > 0n && bringHome(say), gasMoney(over)))),
      el("section.rule", el("h2", "Your book so far"), state.lines.length ? trades(state.lines) : el("p", "Empty.")));
  }

  /** The whole way of a trade, or of money home. */
  async function carryOut(question, answer, say) {
    if (now() - Date.parse(answer.timestamp) / 1000 > FRESH) throw new Error("This price is too old by now. Ask for a new one.");
    if (!state.room) throw new Error("The book's own account has too little BNB left for a page. Send it some first.");
    const text = signedText(answer), signature = signatureOf(answer);
    say("The page with this price goes on the chain.");
    const receipt = await accountWallet(toHex(keys.account)).file(number, bytesToHex(write({ text, signature }, keys.reader, base)));
    const filed = Number((await client.getBlock({ blockNumber: receipt.blockNumber })).timestamp);
    if (filed - Date.parse(answer.timestamp) / 1000 > 120) throw new Error("The chain was slow, and the page came too late to count. Nothing was traded. Ask for a new price.");
    say("Filed. Now the trade itself.");
    try {
      const { intent } = await ask(network.server, "/intent", { account: book.account, deposit: answer.quote.depositAddress });
      const { payload, signature: signed } = await signIntent(intent.payload, toHex(keys.account), answer);
      await ask(network.server, "/submit", { payload, signature: signed });
    } catch (error) {
      await refresh().catch(() => {});
      throw new Error(`${error.message} The page is in the book already, but a trade that never happened does not count.`);
    }
    await arrive(answer.quote.depositAddress, say, question.kind === "cash" ? "The money is in your wallet." : "Done.");
  }

  async function arrive(deposit, say, words) {
    const line = say(el("span.wait"), "1Click is carrying it out…");
    for (let i = 0; i < 100 && alive; i++) {
      const status = (await statusesOf(network.server, [deposit]).catch(() => new Map())).get(deposit);
      if (status === "SUCCESS") { show(line, words); await wait(1000); await refresh(); return toast(words); }
      if (status === "REFUNDED" || status === "FAILED") { await refresh(); throw new Error("1Click could not carry it out, and gave the money back. The page stays in the book, and will not count."); }
      await wait(3000);
    }
    if (alive) throw new Error("This takes longer than usual. Look again in a few minutes.");
  }

  /** A firm price, and what it would do. Only what 1Click has signed gets past this. */
  async function price(question) {
    const answer = await ask(network.server, "/offer", { account: book.account, keeper: book.keeper, ...question, amount: String(question.amount) });
    if (!genuine(signedText(answer), signatureOf(answer), signer)) throw new Error("1Click has not signed this price. Nothing was done.");
    return answer;
  }

  function tradeForm(say) {
    const option = (symbol) => el("option", { value: symbol }, COINS[symbol].name), held = Object.keys(state.left);
    const from = el("select", { "aria-label": "Give" }, held.map(option)), to = el("select", { "aria-label": "Get" }, Object.keys(COINS).map(option)), amount = el("input", { "aria-label": "How much", inputMode: "decimal", autocomplete: "off" }), offer = el("div.offer", { hidden: true });
    const all = () => { amount.value = formatUnits(state.left[from.value], COINS[from.value].decimals); };
    const other = () => { if (to.value === from.value) to.value = from.value === "USDT" ? "BNB" : "USDT"; };
    from.addEventListener("change", () => { all(); other(); offer.hidden = true; });
    to.addEventListener("change", () => { offer.hidden = true; });
    all();
    other();
    return el("form.trade", { onsubmit: (event) => event.preventDefault() }, el("h3", "Trade"),
      el("div.pair", el("label", "Give", from), el("label", "How much ", amount, button("all", async () => all(), "button.link")), el("label", "Get", to)),
      el("p.buttons", button("Ask for a price", async () => {
        if (from.value === to.value) throw new Error("Choose two different coins.");
        const units = parseUnits(amount.value.trim(), COINS[from.value].decimals);
        if (units <= 0n || units > state.left[from.value]) throw new Error("You do not have that much.");
        const question = { kind: "trade", from: from.value, to: to.value, amount: units }, answer = await price(question), { quote } = answer;
        const cost = (1 - quote.amountOutUsd / quote.amountInUsd) * 100, until = Date.parse(answer.timestamp) / 1000 + FRESH, clockLeft = el("span.small");
        const beat = setInterval(() => { const s = until - now(); clockLeft.textContent = s > 0 ? `Good for ${Math.ceil(s)} s` : "Too old"; if (s <= 0 || !alive) { clearInterval(beat); accept.disabled = true; } }, 500);
        const accept = button("File it and trade", async () => { clearInterval(beat); offer.hidden = true; await carryOut(question, answer, say); });
        show(offer, el("p", el("b", `${coins(quote.amountIn, question.from)} for ${coins(quote.amountOut, question.to)}`), `. That is ${cost > 0 ? `${cost.toFixed(2)}% under` : `${(-cost).toFixed(2)}% over`} the market by 1Click's own prices.`), el("p.buttons", accept, clockLeft));
        offer.hidden = false;
      })), offer);
  }

  function payIn(say) {
    const amount = el("input", { "aria-label": "USDT to pay in", inputMode: "decimal", placeholder: "100", autocomplete: "off" });
    return el("form.trade", { onsubmit: (event) => event.preventDefault() }, el("h3", "Pay in"),
      el("p", `USDT on ${network.name}, from this wallet. Everybody will see how much.`),
      testnet && el("p.buttons", button("Get 1,000 play dollars", async () => {
        await send({ address: network.usdt, abi: moneyAbi, functionName: "mint", args: [book.keeper, parseUnits("1000", 18)] });
        toast("They are in your wallet.");
      }, "button.quiet")),
      el("div.pair", el("label", "USDT ", amount)),
      el("p.buttons", button("Pay in", async () => {
        const units = parseUnits(amount.value.trim() || "0", 18), money = (functionName, ...args) => client.readContract({ address: network.usdt, abi: moneyAbi, functionName, args });
        if (units < 10n ** 18n) throw new Error("At least one dollar.");
        if (await money("balanceOf", book.keeper) < units) throw new Error(`This wallet does not have that much USDT on ${network.name}.`);
        if (await money("allowance", book.keeper, network.contract) < units) {
          say("Your wallet allows the contract to pass this much USDT on, and no more.");
          await send({ address: network.usdt, abi: moneyAbi, functionName: "approve", args: [network.contract, units] });
        }
        const answer = await price({ kind: "fund", amount: units });
        say("Your wallet pays it in. The contract checks where it goes.");
        await send({ functionName: "fund", args: [BigInt(number), toOffer(answer)] });
        await arrive(answer.quote.depositAddress, say, "It has arrived in the private account.");
      })));
  }

  function bringHome(say) {
    return el("div.trade", el("h3", "Bring it home"),
      el("p", `${usd(state.left.USDT)} in dollars can go back to your wallet. Coins have to be sold first.`),
      el("p.buttons", button("Bring the dollars home", async () => {
        const question = { kind: "cash", amount: state.left.USDT };
        say("1Click is asked for a way home.");
        await carryOut(question, await price(question), say);
      })));
  }

  function gasMoney(over) {
    const bnb = Number(formatUnits(state.gas, 18)).toLocaleString("en", { maximumSignificantDigits: 3 });
    return el("div.trade", el("h3", "Gas for the pages"), el("p", `${bnb} BNB in the book's own account, enough for ${state.room > 999 ? "a thousand pages and more" : state.room ? plural(state.room, "more page") : "no more pages"}.`),
      el("p.buttons", !over && button("Send 0.001 BNB more", async () => { await sendMoney(book.account, GAS_MONEY); await refresh(); }, state.room > 5 ? "button.quiet" : "button"),
        state.gas > 0n && button("Send the rest home", async () => { await accountWallet(toHex(keys.account)).empty(book.keeper); await refresh(); }, "button.quiet")));
  }

  open().catch((error) => { show(root, el("section.plain", el("h1", "Your desk"), el("p", error.message))); });
  return () => { alive = false; clearInterval(timer); stopWatching(); };
}
