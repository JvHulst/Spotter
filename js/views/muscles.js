// The Muscles page: a body from the front and from the back, with each muscle lit by its sets of the
// last 7 days, a line to a small meter for each, and the numbers of the muscle that was tapped.

import { state } from "../state.js";
import { muscleStats } from "../history.js";
import { MUSCLES } from "../library.js";
import { actions, cap, fmtKg, since } from "../ui.js";
import { figure } from "./body.js";

/** Weekly working sets at which the meter is full. Growth rises with weekly sets per muscle,
 *  and 10 or more sets outperform fewer (Schoenfeld, Ogborn & Krieger 2017). */
export const WEEKLY_SETS_GUIDE = 10;

// The map has a figure for each side of the body, scaled to fit, and a column of meters next to each.
const WIDTH = 377, HEIGHT = 350, SCALE = 0.77, METER = 60;
/** Per side: the middle of its figure, and its muscles from top to bottom with the y of the meter and the
 *  point of the figure that its line leads to. */
const SIDES = {
  front: { x: 126, muscles: {
    shoulders: [20, [-52, 88]], chest: [74, [-26, 96]], biceps: [128, [-57, 138]], abs: [182, [-10, 162]], quads: [236, [-34, 250]] } },
  back: { x: 251, muscles: {
    traps: [4, [12, 76]], back: [58, [32, 122]], triceps: [112, [62, 142]], glutes: [166, [24, 212]], hamstrings: [220, [29, 268]], calves: [274, [30, 340]] } },
};

export function musclesView() {
  const stats = muscleStats(state.sessions, state.library, new Date());
  const sets = (m) => stats.get(m)?.sets7 ?? 0;
  const share = (m) => Math.min(1, sets(m) / WEEKLY_SETS_GUIDE);
  const chosen = state.ui.bodyMuscle ?? MUSCLES.reduce((a, b) => (sets(b) < sets(a) ? b : a));
  const tap = (m, label = "") => `data-action="muscle" data-m="${m}" class="${m === chosen ? "on" : ""}" ${label}`;

  const side = ([name, { x, muscles }]) => {
    const left = name === "front";
    const from = left ? 0 : WIDTH - METER, text = left ? 0 : WIDTH;
    const meters = Object.entries(muscles).map(([m, [y, [px, py]]]) => {
      const edge = left ? METER + 3 : from - 3, bar = y + 18;
      const end = [x + SCALE * px, 6 + SCALE * py];
      return `
        <g ${tap(m, `role="button" aria-label="${cap(m)}, ${fmtKg(sets(m))} sets this week"`)}>
          <polyline points="${edge},${bar} ${edge + (left ? 5 : -5)},${bar} ${end}"/><circle cx="${end[0]}" cy="${end[1]}" r="2"/>
          <rect class="area" x="${left ? 0 : from - 4}" y="${y - 4}" width="${METER + 4}" height="44"/>
          <text class="name" x="${text}" y="${y + 9}">${cap(m)}</text>
          <rect class="meter" x="${from}" y="${bar - 2}" width="${METER}" height="4" rx="2"/>
          ${sets(m) ? `<rect class="fill" x="${from}" y="${bar - 2}" width="${Math.max(4, share(m) * METER)}" height="4" rx="2"/>` : ""}
          <text x="${text}" y="${y + 32}">${fmtKg(sets(m))} ${sets(m) === 1 ? "set" : "sets"}</text>
        </g>`;
    }).join("");
    return `
      <g transform="translate(${x} 6) scale(${SCALE})">${figure(name, (m) => `${tap(m)} style="--lit:${Math.round(100 * (sets(m) ? 0.25 + 0.75 * share(m) : 0))}%"`)}</g>
      <g class="${name}">${meters}</g>`;
  };

  return {
    title: "Muscles", tab: "muscles",
    body: `
      <svg class="body-map" viewBox="0 0 ${WIDTH} ${HEIGHT}">${Object.entries(SIDES).map(side).join("")}</svg>
      ${details(chosen, stats.get(chosen))}
      <p class="small muted" style="margin:0 4px">Secondary muscles count half. A muscle is fully lit at ${WEEKLY_SETS_GUIDE} sets in 7 days.</p>`,
  };
}

/** The numbers of one muscle, and whether it has recovered. */
function details(muscle, s) {
  const [kind, text] = !s ? ["", "Not trained"] : s.daysSince <= 1 ? ["fresh", "Recovering"] : s.daysSince <= 6 ? ["ready", "Ready"] : ["due", "Due"];
  return `
    <section class="card">
      <div class="row"><b class="grow">${cap(muscle)}</b><span class="status ${kind}">${text}</span></div>
      <div class="stats plain">
        <div class="stat"><b class="num">${fmtKg(s?.sets7 ?? 0)}</b><span>sets this week</span></div>
        <div class="stat"><b class="num">${((s?.sets28 ?? 0) / 4).toFixed(1)}</b><span>avg per week</span></div>
        <div class="stat"><b class="num">${!s ? "–" : s.daysSince === 0 ? "Today" : since(s.last)}</b><span>${s?.daysSince ? "since last time" : "last time"}</span></div>
      </div>
    </section>`;
}

actions.muscle = ({ m }) => { state.ui.bodyMuscle = m; };
