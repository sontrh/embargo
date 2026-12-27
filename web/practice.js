// The practice: a real week of October 2025, in a minute and a half, against two simple rules.
import week from "./week.json" with { type: "json" };
import { $, button, clock, day, el, helper, plural, show, stamp, svg, toast, wait } from "./ui.js";
import { chart, coins, daily, dollars, headline, percent, trades, usd } from "./print.js";
import { COINS } from "../js/oneclick.js";

const MONDAY = Date.UTC(2025, 9, 6, 12) / 1000, STEPS = 672, QUARTER = 900, HOME = STEPS - 4;
const RULES = { "The Follower": "buys whatever rose most the day before", "The Contrarian": "buys whatever fell most in the last twelve hours" };
const ORDER = ["USDT", "BNB", "BTC", "ETH", "SOL", "ZEC", "DOGE", "NEAR"];
const priceOf = (coin, step) => (coin === "USDT" ? 1 : week[coin][step]);

/** A folder that everybody can see and nobody can read: one black bar for each page. */
export function folder({ name, note }) {
  const bars = el("span.bars"), foot = el("span.small", note);
  const node = el("li.folder", el("b", name), bars, foot);
  return Object.assign(node, { say: (text) => { foot.textContent = text; }, add: (onclick) => {
    const bar = el(onclick ? "button.bar" : "i.bar", { style: { "--w": 26 + Math.floor(Math.random() * 40) + "px" }, ...(onclick && { type: "button", title: "What is on this page?", onclick }) });
    bars.append(bar);
  } });
}

export function startPractice(root) {
  let worker, alive = true, frame;
  const stop = () => { alive = false; worker?.stop(); clearInterval(frame); };

  show(root, el("section.advert",
    el("p.kicker", "Situations vacant"),
    el("h2", "Wanted: a trader, for one week"),
    el("p", "Bring $1,000 of play money. The week is a real one, 6 to 13 October 2025, and it goes by in a minute and a half. Two others trade it too. None of you sees what the others do."),
    el("p", "On the date all three books open, the good ones and the bad ones. The date is a real one as well: the seals wait for the next number of ", el("a", { href: "https://drand.love" }, "drand"), ", a public beacon, and nothing on this page can open them sooner."),
    el("p.buttons", button("Take the job", begin)),
    el("p.small", "Runs in this page, on the contract's own code. No wallet, no money, nothing to install.")));

  async function begin() {
    const said = el("ol.wire"), type = (text) => said.append(el("li", text));
    show(root, el("section.telegraph", el("h2", "Going under seal"), said, el("p.small", "Each key is torn in two a hundred times, and half of every pair is put on show, so that anybody can check today that the seal will open. That is the slow part.")));
    let count = 0, view;
    const folders = new Map();
    worker = helper("practice-worker.js", {
      begun: ({ number, name }) => { folders.set(number, folder({ name, note: "$1,000 paid in" })); type(["Your key is under seal. You will need no luck to open it, only patience.", "The Follower's key is under seal.", "The Contrarian's key is under seal."][count++]); },
      filed: ({ number, pages, page, claimed }) => { folders.get(number).add(() => peek(page, number)); folders.get(number).say(`$1,000 paid in, ${plural(pages, "page")}`); if (claimed) view.claimed = true; },
      home: (standing) => view.home(standing),
      date: () => view.date(),
      waiting: () => view.waiting(),
      opened: (result) => alive && print(root, result, begin),
      trouble: (message) => toast(message),
    });
    const { date, opened } = await worker.ask("open");
    if (alive) view = play(date, opened, [...folders.values()]);
  }

  const peek = (page, number) => {
    const box = $("#peek");
    show(box, el("p", el("b", number ? "What you can see of it: " : "What the others can see of it: "), "1,280 bytes, like every other page. It says neither which coin nor how much."), el("code", `${page.slice(2, 260)}…`));
    box.className = "peek";
  };

  /** The week. The page works out the time and the prices itself; the worker does the same, with the same numbers. */
  function play(date, opened, folders) {
    const step = () => Math.min(STEPS, Math.max(0, Math.floor(((Date.now() / 1000 - opened) / (date - opened)) * STEPS)));
    let has = { holds: "USDT", amount: 1000, home: false };
    const when = el("b.when"), left = el("span.left"), done = el("i"), money = el("p.money"), note = el("p.small");
    const tiles = ORDER.map((coin) => {
      const price = el("span.price"), change = el("span.change"), line = svg("path.spark"), dot = svg("circle.dot", { r: 3 });
      const tile = el("button.tile", { type: "button", onclick: async () => {
        if (coin === has.holds || has.home) return;
        tiles.forEach(({ tile }) => { tile.disabled = true; });
        try { has = await worker.ask("move", coin); } catch (error) { toast(error.message); }
        tiles.forEach(({ tile }) => { tile.disabled = has.home; });
        update();
      } }, el("b", COINS[coin].name), price, coin === "USDT" ? el("span.change", "Sit it out") : [change, svg("svg", { viewBox: "0 0 120 34", "aria-hidden": "true" }, line, dot)]);
      return { coin, tile, price, change, line, dot };
    });
    const tempt = (text, act) => el("li", button(text, act, "button.link"));
    const answer = el("p.answer", { role: "status" });
    show(root, el("section.week",
      el("header.time", when, left, el("span.track", done, ["Tue", "Wed", "Thu", "Fri", "Sat", "Sun", "Mon"].map((name, i) => el("em", { style: { left: `${((i + 0.5) / 7) * 100}%` } }, name)))),
      el("div.two",
        el("div.desk", el("h3", "Only you see this"), money, el("div.tiles", tiles.map(({ tile }) => tile)), note,
          el("h3", "Tempted?"), el("ul.tempt",
            tempt("Open my book now, while it looks good", async () => { try { await worker.ask("stop"); } catch (error) { show(answer, el("b", "The contract refuses: too soon. "), "Nobody can open a book before its date, not even with its key in hand. A good day is no reason to stop early."); } }),
            tempt("Say that I bought the best coin yesterday", async () => { const best = await worker.ask("late"); show(answer, el("b", "Filed. "), `The page says that you put $1,000 into ${COINS[best].name} a day ago, at the price of a day ago. The contract cannot read it, so it took it. See what becomes of it on Monday.`); }),
          ), answer),
        el("div", el("h3", "Everybody sees this"), el("ul.folders", folders), el("div", { id: "peek" }, el("p.small", "Click on a black bar to see what there is to see of it."))))));

    let drawn = -1;
    function update() {
      const at = step(), time = MONDAY + at * QUARTER, worth = has.amount * priceOf(has.holds, at);
      when.textContent = `${day(time).replace(/ \d{4}$/, "")}, ${stamp(time).slice(-5)}`;
      left.textContent = at < STEPS ? `The books open in ${clock(Math.max(0, date - Date.now() / 1000))}` : "The date has come";
      done.style.width = `${(at / STEPS) * 100}%`;
      show(money, el("b", dollars(worth)), ` ${percent(worth / 10 - 100)}`, el("span", has.home ? " home and counted" : ` in ${COINS[has.holds].name}`));
      note.textContent = has.home ? "The money is home. What had not come home by the date would count as lost." : "Click on a coin to move everything into it. Each move costs 0.3%, about what it costs at 1Click, and files one page. The money comes home by itself in the last hour.";
      for (const { coin, tile } of tiles) tile.toggleAttribute("aria-current", coin === has.holds);
      if (at === drawn) return;
      drawn = at;
      for (const { coin, price, change, line, dot } of tiles) {
        const now = priceOf(coin, at);
        price.textContent = coin === "USDT" ? "$1" : `$${now.toLocaleString("en", { maximumSignificantDigits: now >= 1000 ? 6 : 4 })}`;
        if (coin === "USDT") continue;
        change.textContent = percent((now / week[coin][0] - 1) * 100);
        // The scale is that of the whole week so far, at least 4% high, so that a quiet coin looks quiet.
        const so = week[coin].slice(0, at + 1), low = Math.min(...so), high = Math.max(...so, low * 1.04), x = (i) => 2 + (i / STEPS) * 114, y = (v) => 31 - ((v - low) / (high - low)) * 28;
        line.setAttribute("d", so.map((v, i) => `${i ? "L" : "M"}${x(i).toFixed(1)} ${y(v).toFixed(1)}`).join(""));
        dot.setAttribute("cx", x(at));
        dot.setAttribute("cy", y(now));
      }
    }
    update();
    clearInterval(frame);
    frame = setInterval(update, 125);
    return {
      claimed: false,
      home: (standing) => { has = standing; tiles.forEach(({ tile }) => { tile.disabled = true; }); update(); },
      date: () => { clearInterval(frame); update(); show(answer, el("span.wait"), "The presses are waiting for drand's number."); answer.scrollIntoView({ block: "nearest", behavior: "smooth" }); },
      waiting: () => show(answer, el("span.wait"), "drand has not answered yet. Asking again."),
    };
  }
  return stop;
}

/** Monday, noon: the special edition. */
async function print(root, { books, times, start, holding, signature }, again) {
  const shift = MONDAY - start, ranked = [...books].sort((a, b) => b.percent - a.percent), tone = { 0: "red", 1: "blue", 2: "ochre" }, you = books[0];
  const place = ranked.indexOf(you), [first, , last] = ranked, count = books.reduce((n, { lines }) => n + lines.filter(({ kind, problem }) => kind !== "fund" || problem).length, 0), void_ = books.flatMap(({ lines }) => lines.filter(({ problem }) => problem));
  const title = place === 0 ? `${headline(you)}, and beat them both` : `${headline(first)}, ${headline(last).replace(/^(The|You) /, (word) => word.toLowerCase())}`;
  const curve = [...books.map(({ name, values, number }) => ({ name, tone: tone[number], values: values.map((v) => v / 10 - 100) })), { name: "Holding BNB", tone: "context", values: holding.map((v) => v / 10 - 100) }];
  const table = el("div"), pick = (book) => {
    show(table, el("h3", book === you ? "Your book" : `The book of ${book.name.replace("The ", "the ")}`), trades(book.lines, shift));
    tabs.forEach((tab, i) => tab.setAttribute("aria-pressed", String(books[i] === book)));
  };
  const tabs = books.map((book) => el("button.tab", { type: "button", onclick: () => pick(book) }, book.name));
  const sheet = el("article.edition",
    el("header.masthead", el("span.title", "The Embargo"), el("p.dateline", el("span", "Practice edition"), el("span", "Monday 13 October 2025"), el("span", "Price: nothing"))),
    el("h2.headline", title),
    el("p.standfirst", last === you || last.percent > -5 ? "Three books were sealed a week ago. All three opened at noon, whether their owners liked it or not." : `Three books were sealed a week ago, and all three opened at noon. ${last.name} would have kept quiet about a week like that. There was no way to.`),
    el("div.print",
      el("div",
        el("ol.ranking", ranked.map((book) => el("li", { className: book === you ? "you" : "" }, el("b", book.name), el("strong", percent(book.percent)), el("span.small", `$1,000 became ${usd(book.cashedOut)}${RULES[book.name] ? `. It ${RULES[book.name]}, and looks at nothing else.` : ". No rule, only you."}`)))),
        el("div.proof", el("h3", "How this page knows"), el("p", `Drand's number came out at the date: ${signature.slice(2, 14)}… It broke the three seals, and gave three keys. With them ${plural(count, "page")} could be read, each with 1Click's signature under the price. `,
          void_.length ? `${plural(void_.length, "page does", "pages do")} not count, and the book says why.` : "All of them count.", " Every page is there, because nobody can take one out."))),
      el("div", chart(curve, times, { shift, label: "What $1,000 became over the week" }), daily(curve, times, shift))),
    el("div.books", el("p.tabs", { role: "group", "aria-label": "Whose book" }, tabs), table),
    el("p.buttons", button("Trade the week again", again), el("a.button.quiet", { href: "#/begin" }, "Begin a real book")),
    el("p.small", "The prices are Binance's of that week. 1Click is a stand-in here, with a key of its own. The contract, the seals, the date, and the code that reads the books are those of the real thing."));
  pick(you);
  show(root, sheet);
  await wait(30);
  sheet.classList.add("landed");
  scrollTo({ top: Math.max(0, root.getBoundingClientRect().top + scrollY - 20), behavior: "smooth" });
}
