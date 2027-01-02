// A sheet for picking an exercise, used for swaps and for adding exercises. It fills the screen from
// the top, so that the search field and its first results stay above the keyboard.

import { state, pattern } from "../state.js";
import { actions, esc, ago, cap, searchField } from "../ui.js";
import { starMark } from "./star.js";

let current = null;

/** opts: {title, suggest: [{id, why}] listed first, movement: whose exercises come next, exclude: ids, pick(id)} */
export function openSheet(opts) {
  current = { query: "", y: scrollY, ...opts };
}
/** Open the sheet to replace exercise `id`; exercises for the same movement are listed first. */
export function openSwap(id, exclude, pick) {
  openSheet({
    title: "Replace exercise", movement: pattern(id), exclude,
    pick: async (next) => { await pick(next); closeSheet(); },
  });
}
export function closeSheet() {
  if (!current) return;
  // iOS scrolls the page behind the sheet when the search field gets the keyboard.
  const { y } = current;
  requestAnimationFrame(() => window.scrollTo(0, y));
  current = null;
}

export function sheetHtml() {
  if (!current) return "";
  return `
    <div class="sheet-bg" data-action="sheet-close" data-self="1" data-leave>
      <div class="sheet picker">
        <div class="sheet-head">
          <div class="grabber"></div>
          <div class="row"><h2 class="grow" style="margin:0">${esc(current.title)}</h2>
            <button class="btn small" data-action="sheet-close">Cancel</button></div>
        </div>
        ${searchField("sheet-search", "Search all exercises", current.query)}
        <div class="sheet-scroll"><div id="sheet-list">${listHtml()}</div></div>
      </div>
    </div>`;
}

function listHtml() {
  const q = current.query.trim().toLowerCase();
  const all = [...state.library.exercises.values()]
    .filter((e) => !current.exclude.includes(e.id) && e.muscle !== "other")
    .sort((a, b) => a.name.localeCompare(b.name));
  const sections = [], why = new Map();
  if (q) {
    sections.push(["Results", all.filter((e) => e.name.toLowerCase().includes(q) || e.muscle.includes(q))]);
  } else {
    const { movement, suggest = [] } = current;
    for (const x of suggest) why.set(x.id, x.why);
    sections.push(["Suggested", suggest.map((x) => state.library.exercises.get(x.id))]);
    const same = all.filter((e) => e.pattern === movement?.pattern);
    if (same.length) sections.push([`Other ${movement.label.toLowerCase()} exercises`, same]);
    for (const muscle of [...new Set(all.map((e) => e.muscle))].sort()) {
      sections.push([muscle, all.filter((e) => e.muscle === muscle && !same.includes(e))]);
    }
  }
  return sections.filter(([, list]) => list.length).map(([title, list]) => `
    <div class="eyebrow section-title">${esc(title)}</div>
    <div class="list">${list.map((e) => row(e, title === "Suggested" ? why.get(e.id) : "")).join("")}</div>`).join("") || `<div class="empty">No exercises found</div>`;
}

function row(e, why) {
  const last = state.index.get(e.id)?.at(-1)?.date;
  return `
    <button data-action="sheet-pick" data-id="${e.id}">
      <div class="grow"><div class="title ellipsis">${starMark(e.id)} ${esc(e.name)}</div>
        <div class="small muted">${why ? esc(why) : `${esc(cap(e.muscle))} · ${esc(e.equipment)}${last ? ` · ${ago(last)}` : ""}`}</div></div>
    </button>`;
}

actions["sheet-close"] = () => closeSheet();
actions["sheet-pick"] = ({ id }) => current.pick(id);
actions["sheet-search"] = (_, el) => {
  current.query = el.value;
  const list = document.getElementById("sheet-list");
  list.innerHTML = listHtml();
  list.parentElement.scrollTop = 0;
  return "keep";
};
