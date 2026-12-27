// What a book looks like in print: its result, its trades and its curve.
import { COINS } from "../js/oneclick.js";
import { el, shortDay, stamp, svg } from "./ui.js";

const number = (n, digits) => Math.abs(n).toLocaleString("en", { minimumFractionDigits: digits, maximumFractionDigits: digits });
const sign = (n, digits) => (Number(n.toFixed(digits)) === 0 ? "" : n < 0 ? "−" : "+");
export const percent = (n, digits = 1) => `${sign(n, digits)}${number(n, digits)}%`;
const about = (n) => `${number(n, 1).replace(".0", "")}%`;
export const dollars = (n) => `${n < 0 ? "−" : ""}$${number(n, Math.abs(n) < 100 ? 2 : 0)}`;
export const usd = (amount) => dollars(Number(amount) / 1e18);
export const nameOf = (symbol) => COINS[symbol].name;

/** An amount of a coin, short enough to read. */
export function coins(amount, symbol) {
  const n = Number(amount) / 10 ** COINS[symbol].decimals;
  if (symbol === "USDT") return dollars(n);
  return `${n.toLocaleString("en", { maximumSignificantDigits: n >= 1000 ? Math.floor(Math.log10(n)) + 1 : 4 })} ${symbol}`;
}

const WHAT = {
  fund: ({ amountIn }) => `Paid in ${usd(amountIn)}`,
  cash: ({ amountIn }) => `Took ${usd(amountIn)} home`,
  trade: ({ from, to, amountIn, amountOut }) => (from === "USDT" ? `Bought ${coins(amountOut, to)} for ${usd(amountIn)}` : to === "USDT" ? `Sold ${coins(amountIn, from)} for ${usd(amountOut)}` : `Swapped ${coins(amountIn, from)} for ${coins(amountOut, to)}`),
};

/** The trades, one line each. What does not count is struck out, with the reason. `shift` moves the dates, for the practice. */
export const trades = (lines, shift = 0) => el("div.scroll", el("table.trades",
  el("thead", el("tr", ["When", "What", "Result"].map((name) => el("th", { scope: "col" }, name)))),
  el("tbody", lines.map((line) => el(`tr${line.problem && line.counts === undefined ? ".void" : ""}`,
    el("td", stamp(line.time + shift)),
    el("td", line.kind ? el("span", WHAT[line.kind](line)) : el("span", "A page"), line.problem && el("em", ` ${line.problem[0].toUpperCase()}${line.problem.slice(1)}.`)),
    el("td", !line.problem && line.gain !== undefined ? percent(line.gain * 100) : ""))))));

/** What the head of the page says about a book. */
export function headline({ name, percent: made, paidIn }) {
  const s = name === "You" ? "" : "s";
  if (!paidIn) return `${name} never paid anything in`;
  if (Math.abs(made) < 0.05) return `${name} end${s} where it began`;
  return `${name} ${made > 0 ? "make" : "lose"}${s} ${about(made)}`;
}

const nice = (span) => [1, 2, 5, 10, 20, 25, 50, 100, 200, 500, 1000, 2000, 5000].find((step) => span / step <= 5) ?? 10_000;

/**
 * Lines over time, in percent. Every line is named at its end; the pointer or the arrow keys read off all of them.
 * @param {{name: string, values: number[], tone: string}[]} series  tone: a class of the style sheet
 * @param {number[]} times  unix seconds, one for each value
 */
export function chart(series, times, { shift = 0, label }) {
  const root = el("figure.chart"), low = Math.min(0, ...series.flatMap(({ values }) => values)), high = Math.max(0, ...series.flatMap(({ values }) => values));
  const step = nice(high - low), [from, to] = [Math.floor(low / step) * step, Math.ceil(high / step) * step || step];
  const pen = document.createElement("canvas").getContext("2d");
  const draw = () => {
    const width = Math.max(300, root.clientWidth || 640), narrow = width < 560, height = narrow ? 260 : 320;
    pen.font = `700 ${getComputedStyle(document.documentElement).fontSize} "Old Standard", serif`;
    const names = Math.ceil(Math.max(...series.map(({ name }) => pen.measureText(name).width)));
    const pad = { top: 14, right: Math.max(names + 22, narrow ? 0 : 150), bottom: 30, left: 58 }, last = times.length - 1;
    const x = (i) => pad.left + (i / last) * (width - pad.left - pad.right), y = (v) => pad.top + ((to - v) / (to - from)) * (height - pad.top - pad.bottom);
    const picture = svg("svg", { viewBox: `0 0 ${width} ${height}`, width, height, role: "img", tabindex: 0, "aria-label": `${label}: ${series.map(({ name, values }) => `${name} ${percent(values.at(-1))}`).join(", ")}` });
    for (let v = from; v <= to + 1e-9; v += step) {
      picture.append(svg(`line.grid${Math.abs(v) < 1e-9 ? ".zero" : ""}`, { x1: pad.left, x2: width - pad.right, y1: y(v), y2: y(v) }), svg("text.axis", { x: pad.left - 8, y: y(v) + 4, "text-anchor": "end" }, percent(v, 0)));
    }
    // A tick at each midnight, or fewer if there is no room for them.
    const midnights = times.map((time, i) => [i, time + shift]).filter(([i, time]) => i && Math.floor(time / 86400) !== Math.floor((times[i - 1] + shift) / 86400));
    const every = Math.ceil(midnights.length / (narrow ? 3 : 7));
    midnights.filter((_, i) => i % every === 0).forEach(([i, time]) => {
      if (x(i) < width - pad.right - 20) picture.append(svg("line.tick", { x1: x(i), x2: x(i), y1: height - pad.bottom, y2: height - pad.bottom + 5 }), svg("text.axis", { x: x(i), y: height - pad.bottom + 20, "text-anchor": "middle" }, shortDay(time).replace(/^\w+,? /, "")));
    });
    for (const { values, tone } of series) picture.append(svg(`path.line.${tone}`, { d: values.map((v, i) => `${i ? "L" : "M"}${x(i).toFixed(1)} ${y(v).toFixed(1)}`).join("") }));

    // The names at the ends, pushed apart where they would touch, each joined to its line.
    const ends = series.map(({ name, values, tone }) => ({ name, tone, value: values.at(-1), y: y(values.at(-1)) })).sort((a, b) => a.y - b.y);
    ends.forEach((end, i) => { end.at = Math.max(end.y, i ? ends[i - 1].at + 38 : pad.top + 8); });
    const over = Math.max(0, ends.at(-1).at + 20 - (height - pad.bottom + 14));
    for (const end of ends) {
      const at = end.at - over, edge = width - pad.right;
      picture.append(
        svg("path.leader", { d: `M${edge + 6} ${end.y} L${edge + 14} ${at}` }), svg(`circle.end.${end.tone}`, { cx: edge, cy: end.y, r: 4.5 }),
        svg("text.name", { x: edge + 18, y: at }, end.name), svg("text.value", { x: edge + 18, y: at + 15 }, percent(end.value)),
      );
    }

    const hair = svg("line.hair", { y1: pad.top, y2: height - pad.bottom }), tip = el("div.tip", { hidden: true });
    let at = last;
    const point = (i) => {
      at = Math.min(last, Math.max(0, i));
      for (const end of ["x1", "x2"]) hair.setAttribute(end, x(at));
      hair.classList.add("on");
      tip.hidden = false;
      tip.replaceChildren(el("b", stamp(times[at] + shift)), ...series.map(({ name, values, tone }) => el("span", el(`i.key.${tone}`), el("strong", percent(values[at])), ` ${name}`)));
      tip.style.left = `${Math.min(width - 190, Math.max(0, x(at) + (x(at) > width / 2 ? -190 : 14)))}px`;
    };
    const leave = () => { hair.classList.remove("on"); tip.hidden = true; };
    picture.append(hair);
    picture.addEventListener("pointermove", ({ clientX }) => point(Math.round(((clientX - picture.getBoundingClientRect().left - pad.left) / (width - pad.left - pad.right)) * last)));
    picture.addEventListener("pointerleave", leave);
    picture.addEventListener("focus", () => point(at));
    picture.addEventListener("blur", leave);
    picture.addEventListener("keydown", (event) => {
      const move = { ArrowLeft: -Math.ceil(last / 56), ArrowRight: Math.ceil(last / 56), Home: -last, End: last }[event.key];
      if (move) { event.preventDefault(); point(at + move); }
    });
    root.replaceChildren(picture, tip);
  };
  let seen = 0;
  // Drawn in the next frame: an observer that changes the size of what it observes is told off for it.
  new ResizeObserver(() => requestAnimationFrame(() => { if (root.clientWidth && Math.abs(root.clientWidth - seen) > 2) { seen = root.clientWidth; draw(); } })).observe(root);
  return root;
}

/** The same numbers as in the chart, once a day. */
export function daily(series, times, shift = 0) {
  const rows = times.map((time, i) => [time + shift, i]).filter(([time], i) => i === times.length - 1 || Math.floor(time / 86400) !== Math.floor((times[i + 1] + shift) / 86400));
  return el("details", el("summary", "The curve in numbers"), el("div.scroll", el("table",
    el("thead", el("tr", el("th", { scope: "col" }, "End of"), series.map(({ name }) => el("th", { scope: "col" }, name)))),
    el("tbody", rows.map(([time, i]) => el("tr", el("td", shortDay(time)), series.map(({ values }) => el("td", percent(values[i])))))))));
}
