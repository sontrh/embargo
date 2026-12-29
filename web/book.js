// One book: sealed, with everything that can be known before its date, or open, in print.
import { readBook, readBooks } from "../js/chain.js";
import { timeOf } from "../js/drand.js";
import { pricesBetween } from "../js/prices.js";
import { worth } from "../js/replay.js";
import { noPress, reader, resultOf } from "./books.js";
import { chart, daily, headline, percent, trades, usd } from "./print.js";
import { busy, button, clock, day, el, moment, plural, shortDay, show, stamp, toast } from "./ui.js";
import { address, connectWallet, greeted, link, network, place, read, send } from "./wallet.js";

const now = () => Date.now() / 1000;

export async function bookPage(root, argument) {
  if (!network.contract) return noPress(root, "The books");
  const number = Number(argument);
  show(root, busy("Reading the chain…"));
  const [all] = await Promise.all([readBooks(read), greeted()]), found = all.find((book) => book.number === number);
  if (!found) return show(root, el("section.plain", el("h1", "No such book"), el("p", el("a", { href: "#/books" }, "All the books"))));
  const others = all.filter(({ keeper, number: n }) => keeper === found.keeper && n !== number);
  let timer, alive = true;
  if (timeOf(found.round) > now()) timer = await sealed(root, await readBook(read, number), others, () => alive && bookPage(root, argument));
  else await open(root, found, others);
  return () => { alive = false; clearInterval(timer); };
}

const sameKeeper = (others) => el("p", others.length ? ["The same wallet has begun ", plural(others.length, "other book"), ": ", others.map(({ name, number }, i) => [i ? ", " : "", el("a", { href: `#/book/${number}` }, name)]), "."] : "The same wallet has begun no other book. Whether somebody has other wallets, nobody can see.");
const facts = (list) => el("dl.facts", list.filter(Boolean).map(([name, ...value]) => el("div", el("dt", name), el("dd", value))));

async function sealed(root, book, others, again) {
  const date = timeOf(book.round), left = el("b.countdown"), check = el("p", el("span.wait"), "Your browser is checking the seal…");
  const tick = () => {
    left.textContent = clock(Math.max(0, date - now()));
    if (now() > date + 2) { clearInterval(timer); again(); }
  };
  show(root, el("article.book",
    el("header.masthead", el("p.stamp", el("b", "Under embargo"), el("span", `until ${moment(date)}`))),
    el("h1", book.name),
    el("p.standfirst", "Opens by itself in ", left, "."),
    el("div.two",
      el("div", el("h3", "What there is to see"),
        facts([["Trader", link("address", book.keeper)], ["Began", stamp(book.begun)], ["Paid in", usd(book.paidIn)], ["Pages", String(book.filed)]]),
        book.pages.length > 0 && el("ol.ledger", book.pages.map(({ time }, i) => el("li", el("span", stamp(time)), el("i.bar", { style: { "--w": `${60 + ((i * 53) % 120)}px` } })))),
        el("p.small", "Every page has the same length. The bars are only drawn differently."), sameKeeper(others)),
      el("div", el("h3", "Will it open?"), check,
        el("p", "The key to the pages lies under a seal in ", link("address", network.contract, "the contract"), ", locked until ", el("a", { href: `https://api.drand.sh/v2/beacons/quicknet/rounds/${book.round}` }, `round ${book.round.toLocaleString("en")}`), " of drand. That round comes out on the date. From then on everybody has the key, and nobody needs the trader for it."),
        el("p", "The money is not in the contract, and the key under the seal cannot move it."),
        book.keeper === address() && el("p.buttons", el("a.button", { href: `#/desk/${book.number}` }, "To your desk"))))));
  tick();
  const timer = setInterval(tick, 1000);
  reader().ask("check", book, place).then((good) => show(check, good
    ? [el("b", "Yes. "), "Your browser has just checked it: a hundred torn halves of the key fit the other hundred, which are locked. A seal that would not open gets through this once in 2¹⁰⁰ tries."]
    : [el("b.bad", "No. "), "This seal does not hold the key to this book. Nobody will be able to read it, whatever its trader says. Take it as a bad sign."]), (error) => show(check, `The seal could not be checked: ${error.message}`));
  return timer;
}

async function open(root, book, others) {
  show(root, busy("The date has come. Your browser fetches drand's number, breaks the seal and reads the book…"));
  let read_;
  try { read_ = await resultOf(book.number); } catch (error) {
    return show(root, el("article.book", el("h1", book.name), el("p.standfirst", /does not open/.test(error.message) ? "This book cannot be opened. Its seal was made wrong, and anybody could see that from the first day." : `The book could not be read just now: ${error.message}`), sameKeeper(others)));
  }
  const { report } = read_, date = timeOf(book.round), void_ = report.lines.filter(({ problem }) => problem), taken = report.lines.filter(({ kind, problem }) => kind === "trade" && !problem).length;
  const inside = Object.keys(report.left).length > 0, graph = el("div");
  show(root, el("article.book",
    el("header.masthead", el("span.kicker", `Opened on ${moment(date)}`)),
    el("h1.headline", headline({ ...report, name: book.name })),
    el("p.standfirst", `${usd(report.paidIn)} went in, ${usd(report.cashedOut)} came home. ${taken ? `In between lie ${plural(taken, "trade")}, each filed before anybody could know how it would end.` : "There was not a single trade in between."}`),
    el("div.print",
      el("div",
        facts([["Trader", link("address", book.keeper)], ["Began", shortDay(book.begun)], ["Result", percent(report.percent)], inside && ["Left inside", "counts as lost"]]),
        el("div.proof", el("h3", "How this page knows"),
          el("p", `Your browser broke the seal with drand's round ${book.round.toLocaleString("en")}, read ${plural(report.pages, "page")}, and checked 1Click's signature under each. `, void_.length ? `${plural(void_.length, "line does", "lines do")} not count, and it says why.` : "All of them count."),
          el("p", report.asked ? "1Click confirms that the trades that count were carried out."
            : report.told ? ["1Click tells only its partners what became of a trade. We asked it on ", day(Date.parse(report.told) / 1000), ", and ", el("a", { href: "https://github.com/sontrh/embargo/blob/main/js/answers.json" }, "its answer"), " is that the trades that count were carried out."]
              : "1Click could not be asked whether the trades were carried out. This page takes them as filed."), sameKeeper(others))),
      graph),
    el("div.books", el("h3", "All its pages"), report.lines.length ? trades(report.lines) : el("p", "There are none.")),
    !book.key && el("p.small", "The key is still only in the seal. ", button("Put it on the chain", async () => { await connectWallet(); await send({ functionName: "open", args: [BigInt(book.number), BigInt(report.key)] }); toast("Done. This book can now be read without drand, too."); }, "button.link"), " and the book can be read without drand, too.")));
  if (report.paidIn) curve(graph, report, date).catch(() => show(graph, el("p.small", "The curve needs market prices, and there are none to be had just now.")));
}

/** What the book was worth on its way, and what the same money would have been in BNB. */
async function curve(root, { lines, ...report }, date) {
  const payments = lines.filter(({ kind, problem }) => kind === "fund" && !problem), from = payments[0].time, symbols = [...new Set(["BNB", ...lines.flatMap(({ has }) => Object.keys(has).filter((symbol) => has[symbol]))])], priceOf = await pricesBetween(symbols, from, date);
  const times = Array.from({ length: 201 }, (_, i) => from + ((date - from) * i) / 200), made = (value, paid) => (paid ? (value / paid - 1) * 100 : 0);
  const bnb = (time) => payments.filter((payment) => payment.time <= time).reduce((sum, payment) => sum + (Number(payment.amountIn) / 1e18 / priceOf("BNB", payment.time)) * priceOf("BNB", time), 0);
  const points = times.map((time) => ({ ...worth(lines, time, priceOf), time }));
  const series = [
    { name: "This book", tone: "red", values: points.map(({ value, paidIn }, i) => (i === 200 ? report.percent : made(value, paidIn))) },
    { name: "Holding BNB", tone: "context", values: points.map(({ time, paidIn }) => made(bnb(time), paidIn)) },
  ];
  show(root, chart(series, times, { label: "What the book was worth, against what was paid in" }), daily(series, times));
}
