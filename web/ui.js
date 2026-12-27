// Small helpers for building pages. Text always goes in as text, because names come from a chain that anyone can write to.
export const $ = (selector, root = document) => root.querySelector(selector);

const SVG = "http://www.w3.org/2000/svg";
const put = (node, rest) => {
  const props = rest[0]?.constructor === Object ? rest.shift() : {};
  for (const [key, value] of Object.entries(props)) {
    if (value === undefined || value === false) continue;
    if (key === "style") for (const [name, v] of Object.entries(value)) node.style.setProperty(name, v);
    else if (key in node && node.namespaceURI !== SVG) node[key] = value;
    else node.setAttribute(key, value);
  }
  node.append(...rest.flat(9).filter((child) => child !== null && child !== undefined && child !== false));
  return node;
};

/** el("p.small", {onclick}, "text", child, ...) */
export function el(name, ...rest) {
  const [tag, ...classes] = name.split("."), node = document.createElement(tag || "div");
  if (classes.length) node.className = classes.join(" ");
  return put(node, rest);
}
/** The same for drawings. */
export function svg(name, ...rest) {
  const [tag, ...classes] = name.split("."), node = document.createElementNS(SVG, tag);
  if (classes.length) node.setAttribute("class", classes.join(" "));
  return put(node, rest);
}

export const show = (node, ...children) => node.replaceChildren(...children.flat(9).filter(Boolean));
export const short = (address) => `${address.slice(0, 6)}…${address.slice(-4)}`;
export const wait = (ms) => new Promise((resolve) => setTimeout(resolve, ms));
export const busy = (text) => el("p", el("span.wait"), text);
export const plural = (n, one, many = `${one}s`) => `${n.toLocaleString("en")} ${n === 1 ? one : many}`;

export function clock(seconds) {
  const d = Math.floor(seconds / 86400), h = Math.floor((seconds % 86400) / 3600), m = Math.floor((seconds % 3600) / 60), s = Math.floor(seconds % 60);
  const parts = d ? [plural(d, "day"), h && `${h} h`] : h ? [`${h} h`, m && `${m} min`] : m ? [`${m} min`, s && `${s} s`] : [`${Math.max(0, s)} s`];
  return parts.filter(Boolean).join(" ");
}

const inUTC = (options) => { const format = new Intl.DateTimeFormat("en-GB", { timeZone: "UTC", ...options }); return (time) => format.format(new Date(time * 1000)); };
export const day = inUTC({ weekday: "long", day: "numeric", month: "long", year: "numeric" });
export const shortDay = inUTC({ weekday: "short", day: "numeric", month: "short" });
const hours = inUTC({ hour: "2-digit", minute: "2-digit" });
export const moment = (time) => `${day(time)}, ${hours(time)} UTC`;
export const stamp = (time) => `${shortDay(time).replace(",", "")}, ${hours(time)}`;

let hide;
export function toast(message) {
  const node = $("#toast");
  node.textContent = message;
  node.classList.add("show");
  clearTimeout(hide);
  hide = setTimeout(() => node.classList.remove("show"), 7000);
}

/** A button that is busy while its action runs, and says what went wrong. */
export function button(text, action, kind = "button") {
  const node = el(kind, { type: "button", onclick: async () => {
    node.disabled = true;
    try { await action(node); } catch (error) { toast(reason(error)); }
    node.disabled = false;
  } }, text);
  return node;
}

/** A worker as a set of functions. `on` gets what it says without being asked. */
export function helper(file, on = {}) {
  const worker = new Worker(file, { type: "module" }), waiting = new Map();
  let last = 0;
  worker.onmessage = ({ data }) => {
    if (data.event) return on[data.event]?.(data.detail);
    const { resolve, reject } = waiting.get(data.id);
    waiting.delete(data.id);
    if (data.error === undefined) resolve(data.result);
    else reject(new Error(data.error));
  };
  worker.onerror = (event) => { for (const { reject } of waiting.values()) reject(new Error(event.message || "This browser cannot run that part of the page.")); waiting.clear(); };
  return {
    ask: (name, ...args) => new Promise((resolve, reject) => { waiting.set(++last, { resolve, reject }); worker.postMessage({ id: last, name, args }); }),
    stop: () => worker.terminate(),
  };
}

/** What the contract's refusals mean. */
const REASONS = {
  BadAccount: "That private account cannot be used for a book.",
  BadDate: "A book has to open in the future, and within a year.",
  BadLock: "The lock has the wrong length.",
  BadName: "A name has 1 to 64 letters.",
  BadOffer: "This offer is too old, or less would arrive than was paid in. Ask for a new one.",
  BadPage: "A page has the wrong length.",
  BadText: "1Click's offer has something in it that does not belong there.",
  CannotStore: "There was not enough gas to store this.",
  NotSigned: "1Click has not signed this offer for this account.",
  NotYours: "This is somebody else's book.",
  TooLate: "The date has come. Nothing can be added any more.",
  TooSoon: "Too soon. Nobody can open a book before its date.",
  UsedOffer: "This offer has been paid already.",
  WrongKey: "That is not the key of this book.",
};
export const reason = (error) => {
  const name = error?.walk?.((e) => e?.data?.errorName)?.data?.errorName ?? Object.keys(REASONS).find((key) => error?.message?.includes(key));
  return REASONS[name] ?? error?.shortMessage ?? error?.message ?? String(error);
};
