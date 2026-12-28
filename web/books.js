// The list of all books: those under embargo, and those that have opened. Books with the same date are one edition.
import { readBook, readBooks } from "../js/chain.js";
import { timeOf } from "../js/drand.js";
import { percent, usd } from "./print.js";
import { busy, clock, el, helper, moment, plural, short, show } from "./ui.js";
import { address, greeted, network, place, read, signer } from "./wallet.js";

let worker;
const results = new Map(); // of the books that have opened. They do not change any more.
export const reader = () => (worker ??= helper("book-worker.js"));
/** What a book made. Its date must have come. */
export function resultOf(number) {
  if (!results.has(number)) {
    results.set(number, (async () => {
      const book = await readBook(read, number);
      return { book, report: await reader().ask("read", book, place, { server: network.server, signer, key: book.key || undefined }) };
    })());
    results.get(number).catch(() => results.delete(number));
  }
  return results.get(number);
}

export const noPress = (root, title) => show(root, el("section.plain", el("h1", title),
  el("p.standfirst", network.contract ? "The desk is closed: a book needs a small server for its trades, and none is running for this page right now." : `The presses are not running yet: the contract is not on ${network.name} so far.`),
  el("p", "The practice week runs the same contract, the same seals and the same rules in your browser."),
  el("p.buttons", el("a.button", { href: "#/practice" }, "Trade the practice week"))));

const bars = (n) => el("span.bars", Array.from({ length: Math.min(n, 24) }, (_, i) => el("i.bar", { style: { "--w": `${26 + ((i * 37 + n * 11) % 41)}px` } })), n > 24 && el("span.small", `and ${n - 24} more`));

export async function booksPage(root) {
  if (!network.contract) return noPress(root, "The books");
  show(root, busy("Reading the chain…"));
  const [all] = await Promise.all([readBooks(read), greeted()]), books = all.map((book) => ({ ...book, date: timeOf(book.round) })), now = Date.now() / 1000;
  if (!books.length) return show(root, el("section.plain", el("h1", "The books"), el("p.standfirst", "No book has begun yet."), el("p.buttons", el("a.button", { href: "#/begin" }, "Begin the first one"))));

  const editions = [...Map.groupBy(books, ({ date }) => date)].map(([date, list]) => ({ date, list }));
  const sealed = editions.filter(({ date }) => date > now).sort((a, b) => a.date - b.date), open = editions.filter(({ date }) => date <= now).sort((a, b) => b.date - a.date);
  const mine = (book) => book.keeper === address();
  const name = (book) => el("a", { href: `#/book/${book.number}` }, book.name);
  const by = (book) => el("span.small", mine(book) ? "yours" : `by ${short(book.keeper)}`);

  const sealedEdition = ({ date, list }) => el("section.notice",
    el("header", el("h3", moment(date)), el("span.left", `opens in ${clock(date - now)}`)),
    el("ul.folders", list.map((book) => el("li.folder", el("b", name(book)), bars(book.filed), el("span.small", `${usd(book.paidIn)} paid in, ${plural(book.filed, "page")}, `, by(book))))));
  const opened = [];
  const openEdition = ({ date, list }) => {
    const rows = el("ol.ranking"), lines = list.map((book) => ({ book, text: "Being read…" }));
    const draw = () => rows.replaceChildren(...[...lines].sort((a, b) => (b.made ?? -1e9) - (a.made ?? -1e9)).map(({ book, made, text }) => el("li", el("b", name(book)), el("strong", made === undefined ? "" : percent(made)), el("span.small", mine(book) ? "Yours. " : `By ${short(book.keeper)}. `, text))));
    draw();
    opened.push(...lines.map((line) => async () => {
      try {
        const { report } = await resultOf(line.book.number);
        Object.assign(line, { made: report.percent, text: `${usd(report.paidIn)} became ${usd(report.cashedOut)}.` });
      } catch (error) { line.text = `Could not be read: ${error.message}.`; }
      draw();
    }));
    return el("section.notice", el("header", el("h3", moment(date)), el("span.small", list.length > 1 ? `an edition of ${list.length} books` : "")), rows);
  };
  show(root, el("section.plain", el("h1", "The books"), el("div.two",
    el("div", el("h2", "Under embargo"), sealed.length ? sealed.map(sealedEdition) : el("p", "None at the moment.")),
    el("div", el("h2", "Opened"), open.length ? open.map(openEdition) : el("p", "No date has come yet.")))));
  let alive = true;
  (async () => { for (const act of opened) if (alive) await act(); })();
  return () => { alive = false; };
}
