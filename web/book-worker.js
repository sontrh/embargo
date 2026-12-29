// The slow parts of a real book, away from the page: making a seal, checking one, and reading a book whose date has come.
import { statusesOf, toldUs } from "../js/ask.js";
import { breakSeal, contextOf, lockWith, pagesWith, willOpen } from "../js/chain.js";
import { fetchSignature } from "../js/drand.js";
import { pointOf, toHex } from "../js/key.js";
import { replay } from "../js/replay.js";
import { seal } from "../js/seal.js";

const depositOf = ({ text }) => { try { return JSON.parse(text).depositAddress; } catch { return undefined; } };

const acts = {
  /** @returns the lock for `begin` */
  seal: ({ reader, round, ...who }) => lockWith(pointOf(reader), seal({ base: pointOf(1n), secret: reader, round, context: contextOf(who) })),

  check: (book, place) => willOpen(book, place),

  /** Reads a book with its key, or with drand's signature if there is no key yet. */
  async read(book, place, { server, signer, key }) {
    const signature = key ? undefined : await fetchSignature(book.round);
    key ??= breakSeal(book, signature);
    const pages = pagesWith(key, book, place), deposits = [...book.payments.map(({ deposit }) => deposit), ...pages.map(depositOf)].filter((each) => typeof each === "string");
    const now = server ? await statusesOf(server, deposits).catch(() => undefined) : undefined, before = now ? undefined : toldUs(deposits), statuses = now ?? before?.statuses;
    return { ...replay({ ...book, pages, signer, statusOf: (deposit) => statuses?.get(deposit) }), key: toHex(key), asked: Boolean(now), told: before?.date, pages: pages.length };
  },
};

onmessage = async ({ data: { id, name, args } }) => {
  try { postMessage({ id, result: await acts[name](...args) }); } catch (error) { postMessage({ id, error: error.message }); }
};
