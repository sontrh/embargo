// The front page: the vault, and what is under embargo at the moment.
import { readBooks } from "../js/chain.js";
import { timeOf } from "../js/drand.js";
import { usd } from "./print.js";
import { clock, el, moment, plural, show } from "./ui.js";
import { startVault } from "./vault.js";
import { network, read } from "./wallet.js";

export function startFront(vault, news) {
  if (network.contract && !news.childNodes.length) {
    readBooks(read).then((books) => {
      const now = Date.now() / 1000, sealed = books.filter(({ round }) => timeOf(round) > now), [next] = sealed.map(({ round }) => timeOf(round)).sort((a, b) => a - b);
      if (!books.length) return;
      show(news, el("section.strip", el("p", el("b", "Under embargo now: "),
        sealed.length ? `${plural(sealed.length, "book")} with ${usd(sealed.reduce((sum, { paidIn }) => sum + paidIn, 0n))} paid in. The next one opens on ${moment(next)}, in ${clock(next - now)}. ` : "none. ",
        books.length > sealed.length && `${plural(books.length - sealed.length, "book has", "books have")} opened so far. `, el("a", { href: "#/books" }, "To the books"))));
    }).catch(() => {});
  }
  return startVault(vault);
}
