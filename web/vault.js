// The picture on the front page: the time lock of a vault, engraved. Its red hand moves with drand, once in three seconds.
import { roundAt, timeOf } from "../js/drand.js";
import { el, svg } from "./ui.js";

const at = (radius, degrees) => { const a = ((degrees - 90) * Math.PI) / 180; return [200 + radius * Math.cos(a), 200 + radius * Math.sin(a)].map((n) => n.toFixed(2)); };
const ray = (inner, outer, degrees) => `M${at(inner, degrees)}L${at(outer, degrees)}`;

/** Short lines side by side, thick in the shade and thin in the light, which comes from the upper left. */
function ring(inner, outer, { step, light = 315, least = 0.25, most = 1.5 }) {
  const strokes = [];
  for (let a = 0; a < 360; a += step) strokes.push(svg("path", { d: ray(inner, outer, a), "stroke-width": (least + (most - least) * (0.5 - 0.5 * Math.cos(((a - light) * Math.PI) / 180))).toFixed(2) }));
  return svg("g", {}, strokes);
}

export function startVault(root) {
  const circle = (r, width, fill = "none") => svg("circle", { cx: 200, cy: 200, r, fill, "stroke-width": width });
  const bolts = Array.from({ length: 16 }, (_, i) => svg("g", { transform: `rotate(${i * 22.5 + 11.25} 200 200)` },
    svg("path", { d: "M190 14h20v24h-20z", fill: "var(--sheet)", "stroke-width": 1.4 }), svg("path", { d: "M203 15v22M205.500 15v22M208 15v22", "stroke-width": 0.9 })));
  const rivets = Array.from({ length: 24 }, (_, i) => { const [x, y] = at(151, i * 15); return svg("g", {}, svg("circle", { cx: x, cy: y, r: 4.6, fill: "var(--sheet)", "stroke-width": 1 }), svg("path", { d: `M${x - -1} ${y - -3.6}a4 4 0 0 0 2.600 -5`, "stroke-width": 1.7 })); });
  const minutes = Array.from({ length: 60 }, (_, i) => svg("path", { d: ray(i % 5 ? 103 : 99, 108, i * 6), "stroke-width": i % 5 ? 0.8 : 2.4 }));
  const hours = ["XII", "I", "II", "III", "IIII", "V", "VI", "VII", "VIII", "IX", "X", "XI"].map((text, i) => svg("text", { transform: `rotate(${i * 30} 200 200)`, x: 200, y: 121 }, text));
  const hand = (name, d) => svg(`path.${name}`, { d, stroke: "none" });
  const hour = hand("hand", "M196.500 200V146l3.500-9 3.500 9v54z"), minute = hand("hand", "M197.600 200V112l2.400-8 2.400 8v88z"), red = hand("red", "M199.200 226V104h1.600v122z");
  const picture = svg("svg", { viewBox: "0 0 400 400", role: "img", "aria-label": "The time lock of a vault, engraved" },
    svg("path", { d: "M14 118h34v44H14zM14 238h34v44H14z", fill: "var(--sheet)", "stroke-width": 1.6 }), svg("path", { d: "M14 124h34M14 128h34M14 156h34M14 244h34M14 248h34M14 276h34M14 152h34M14 272h34", "stroke-width": 0.9 }),
    bolts, circle(168, 2.4, "var(--sheet)"), ring(158, 167, { step: 1.5, light: 135 }), circle(158, 1.2), ring(145, 157, { step: 2.4, least: 0.15, most: 0.8 }), rivets, circle(144, 1.6),
    ring(118, 143, { step: 1.2, least: 0.2, most: 1.7 }), circle(118, 3, "var(--sheet)"), circle(112, 0.8), circle(108, 1), minutes, svg("g.hours", { stroke: "none" }, hours), circle(66, 0.6),
    hour, minute, red, svg("circle", { cx: 200, cy: 200, r: 6, stroke: "none", fill: "var(--ink)" }), svg("circle", { cx: 200, cy: 200, r: 2.4, stroke: "none", fill: "var(--red)" }));
  const stamp = el("p.stamp", el("b", "Under embargo"), el("span"));
  root.prepend(el("div.picture", picture, stamp));

  const turn = (node, degrees) => node.setAttribute("transform", `rotate(${degrees} 200 200)`);
  const tick = () => {
    const now = Date.now() / 1000, round = roundAt(now) - 1, time = new Date(timeOf(round) * 1000), [h, m, s] = [time.getUTCHours(), time.getUTCMinutes(), time.getUTCSeconds()];
    turn(hour, (h % 12) * 30 + m / 2);
    turn(minute, m * 6 + s / 10);
    turn(red, s * 6);
    stamp.lastChild.textContent = `Beacon ${round.toLocaleString("en")}`;
    timer = setTimeout(tick, Math.max(200, (timeOf(round + 1) - now) * 1000 + 50));
  };
  let timer;
  tick();
  return () => { clearTimeout(timer); root.querySelector(".picture")?.remove(); };
}
