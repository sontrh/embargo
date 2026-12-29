// Which part of the paper to show. Each part loads its code when it is first needed.
import { both, testnet } from "./network.js";
import { $, day, el, reason, show, toast } from "./ui.js";

/** What each part does when it is opened. It gives back how to stop it. */
const parts = {
  front: async () => (await import("./front.js")).startFront($("#vault"), $("#news")),
  practice: async () => (await import("./practice.js")).startPractice($("#play")),
  books: async () => (await import("./books.js")).booksPage($("#book-list")),
  book: async (number) => (await import("./book.js")).bookPage($("#book-page"), number),
  begin: async () => (await import("./begin.js")).beginPage($("#begin-page")),
  desk: async (number) => (await import("./desk.js")).deskPage($("#desk-page"), number),
};
const views = [...document.querySelectorAll("[data-view]")];
let leave, visit = 0;

/** If the site was updated while this page was open, the parts that it has not loaded yet have other names by now. */
function renewed({ message }) {
  if (!/dynamically imported module|Importing a module script failed/i.test(message) || Date.now() - sessionStorage.getItem("renewed") < 60_000) return false;
  sessionStorage.setItem("renewed", Date.now());
  location.reload();
  return true;
}

async function route() {
  const mine = ++visit;
  leave?.();
  leave = undefined;
  const [, name = "", argument] = location.hash.split("/"), view = name || "front";
  if (!views.some(({ id }) => id === view)) return location.replace("#/");
  views.forEach((node) => { node.hidden = node.id !== view; });
  document.body.classList.toggle("inside", view !== "front");
  document.querySelectorAll("nav a").forEach((link) => link.toggleAttribute("aria-current", link.hash === `#/${name}`));
  scrollTo(0, 0);
  try {
    const stop = await parts[view]?.(argument);
    if (mine === visit) leave = stop;
    else stop?.();
  } catch (error) {
    if (!renewed(error)) toast(reason(error));
  }
}

$("#today").textContent = day(Date.now() / 1000);
if (testnet || both) {
  $("#where").hidden = false;
  show($("#where"), testnet
    ? [el("b", "Printed on BNB Testnet. "), "The dollars are play money, and 1Click is a stand-in of ours. For gas you need a little ", el("a", { href: "https://docs.bnbchain.org/bnb-smart-chain/developers/faucet/" }, "test BNB"), ". ", both && el("a", { href: "?mainnet#/books" }, "See the books on BNB Chain")]
    : [el("b", "Printed on BNB Chain. "), "The money is real. ", el("a", { href: "?testnet#/begin" }, "Try it with play money first")]);
}
window.addEventListener("hashchange", route);
route();
