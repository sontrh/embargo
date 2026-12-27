// Beginning a book: a name, a date, one signature for the keys, the seal, and one transaction.
import { bytesToHex, parseEther } from "viem";
import { readBooks } from "../js/chain.js";
import { roundAt, timeOf } from "../js/drand.js";
import { addressOf, keysFrom, message } from "../js/key.js";
import { noPress, reader } from "./books.js";
import { button, clock, day, el, moment, show } from "./ui.js";
import { testnet } from "./network.js";
import { connectWallet, network, place, read, send, signMessage } from "./wallet.js";

/** Enough for about fifty pages at the usual price of gas. What is left over goes home from the desk. */
export const GAS_MONEY = parseEther("0.001");
const WEEK = 7 * 86_400;
/** The keys of the books of this visit, by number. They are nowhere else: another visit needs another signature. */
export const seats = new Map();

/** Sundays at noon, so that books meet in the same edition. */
function editions() {
  const now = Date.now() / 1000, noon = new Date(now * 1000);
  noon.setUTCHours(12, 0, 0, 0);
  noon.setUTCDate(noon.getUTCDate() + ((7 - noon.getUTCDay()) % 7));
  let sunday = noon.getTime() / 1000;
  if (sunday - now < 86_400) sunday += WEEK;
  return [0, 1, 3, 12, 25, 50].map((weeks) => sunday + weeks * WEEK);
}

/** The same two keys that this wallet's `ordinal`th book had when it began. */
export async function keysOf(ordinal) {
  return keysFrom(await signMessage(message({ ...place, number: ordinal })));
}
export const ordinalOf = (books, keeper, number) => books.filter((book) => book.keeper === keeper && (number === undefined || book.number < number)).length + 1;

export function beginPage(root) {
  if (!network.contract || !network.server) return noPress(root, "Begin a book");
  const name = el("input", { id: "name", maxLength: 60, required: true, placeholder: "What it says on the front page", autocomplete: "off" });
  const date = el("select", { id: "date" }, testnet && el("option", { value: "+600" }, "In ten minutes, to try it out"), editions().map((time) => el("option", { value: time }, `${day(time)}, noon UTC`)),
    el("option", { value: "+3600" }, "In one hour, to try it out"), el("option", { value: "other" }, "Another date"));
  const other = el("input", { id: "other", type: "datetime-local", hidden: true, "aria-label": "Date and time" }), inUTC = el("p.small", { hidden: true });
  const told = () => { other.hidden = inUTC.hidden = date.value !== "other"; inUTC.textContent = `By your own clock.${other.value ? ` That is ${moment(Date.parse(other.value) / 1000)}.` : ""}`; };
  date.addEventListener("change", told);
  other.addEventListener("input", told);
  const chosen = () => {
    const time = date.value === "other" ? Date.parse(other.value) / 1000 : date.value.startsWith("+") ? Date.now() / 1000 + Number(date.value) : Number(date.value);
    if (!(time > Date.now() / 1000 + 60)) throw new Error("Choose a date that is still to come.");
    return time;
  };
  const wire = el("ol.wire", { hidden: true }), say = (text) => { wire.hidden = false; wire.append(el("li", text)); };

  const go = button("Begin the book", async () => {
    if (!name.value.trim()) throw new Error("Give the book a name.");
    if (new TextEncoder().encode(name.value.trim()).length > 64) throw new Error("That name is too long. Letters with accents count for two or three.");
    const time = chosen(), round = roundAt(time);
    wire.replaceChildren();
    const keeper = await connectWallet(), ordinal = ordinalOf(await readBooks(read, 10_000), keeper);
    say("Your wallet signs a sentence, twice. Two keys are made of the signature, so it has to come out the same each time.");
    const keys = await keysOf(ordinal), account = addressOf(keys.account);
    if ((await keysOf(ordinal)).account !== keys.account) throw new Error("This wallet signs the same sentence differently each time, so it could never bring your keys back. Use another one.");
    say("The key that reads the pages goes under seal. This takes a few seconds.");
    const lock = await reader().ask("seal", { reader: keys.reader, round, ...place, keeper, account });
    say(`Sealed until ${moment(timeOf(round))}. Your wallet sends it to the contract.`);
    const { logs } = await send({ functionName: "begin", args: [name.value.trim(), BigInt(round), account, bytesToHex(lock)], value: GAS_MONEY });
    // The contract's own event has the book's number as its first topic.
    const number = Number(BigInt(logs.find(({ address, topics }) => address.toLowerCase() === network.contract.toLowerCase() && topics.length === 4).topics[1]));
    seats.set(number, keys);
    location.hash = `#/desk/${number}`;
  });

  show(root, el("section.plain",
    el("h1", "Begin a book"),
    el("p.standfirst", "Once it has begun, the date cannot be moved. Not by you either."),
    el("div.two",
      el("form", { onsubmit: (event) => event.preventDefault() },
        el("label", { htmlFor: "name" }, "Name"), name,
        el("label", { htmlFor: "date" }, "Opens on"), date, other, inUTC,
        el("p.buttons", go), wire),
      el("div", el("h3", "What will happen"),
        el("ol.steps",
          el("li", el("b", "A signature. "), "Your wallet signs one sentence, and your browser makes two keys of it. Sign it again on any computer and they are back. To be sure that this works with your wallet, it is asked twice."),
          el("li", el("b", "A transaction. "), "The seal goes on BNB Chain, for about $0.15 of gas. 0.001 BNB goes with it to the book's own account, to pay for its pages."),
          el("li", el("b", "Your desk. "), "There you pay in USDT, trade, and bring the money home.")),
        el("p.small", `Books that open on the same Sunday are one edition and are ranked together. The next one is in ${clock(editions()[0] - Date.now() / 1000)}.`),
        el("p.small", "By beginning a book you accept the ", el("a", { href: "#/terms" }, "terms"), ".")))));
}
