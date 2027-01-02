// Rendering helpers shared by the views. Views return HTML strings; user input reaches the
// handlers registered in `actions` through data-action (clicks), data-change and data-input.

import { leave } from "./motion.js";

export const actions = {};

export const esc = (s) => String(s ?? "").replace(/[&<>"']/g, (c) => `&#${c.charCodeAt(0)};`);
export const fmtKg = (kg) => (kg == null ? "–" : String(Math.round(kg * 100) / 100));
export const plural = (n, word) => `${n} ${word}${n === 1 ? "" : "s"}`;
/** 1 as "1st", 12 as "12th", 23 as "23rd". */
export const ordinal = (n) => `${n}${n % 100 >= 11 && n % 100 <= 13 ? "th" : ["th", "st", "nd", "rd"][n % 10] ?? "th"}`;

export function ago(date, now = new Date()) {
  const days = Math.round((now - date) / 86400000);
  if (days <= 0) return "today";
  if (days === 1) return "yesterday";
  if (days < 14) return `${days} days ago`;
  if (days < 60) return `${Math.round(days / 7)} weeks ago`;
  if (days < 730) return `${Math.round(days / 30.4)} months ago`;
  return `${Math.round(days / 365.25)} years ago`;
}

/** Short form of the time since a date, such as "3 d", "5 wk", "10 mo" or "2 yr". */
export function since(date, now = new Date()) {
  const days = Math.round((now - date) / 86400000);
  if (days < 14) return `${Math.max(0, days)} d`;
  if (days < 60) return `${Math.round(days / 7)} wk`;
  if (days < 730) return `${Math.round(days / 30.4)} mo`;
  return `${Math.round(days / 365.25)} yr`;
}

/** The text with its first letter capitalized, for lines that start with a lowercase name. */
export const cap = (text) => text.charAt(0).toUpperCase() + text.slice(1);

export const fmtDate = (d, opts = { weekday: "short", day: "numeric", month: "short" }) => d.toLocaleDateString(undefined, opts);
export const fmtClock = (s) => `${s < 0 ? "+" : ""}${Math.floor(Math.abs(s) / 60)}:${String(Math.floor(Math.abs(s) % 60)).padStart(2, "0")}`;

/** "68 kg × 8, 8, 7" when all sets share a weight, "12, 10 reps" when they have none, else "68×8, 64×9". */
export function setsText(sets) {
  if (!sets.length) return "";
  const same = sets.every((s) => s.kg === sets[0].kg);
  const reps = sets.map((s) => s.reps).join(", ");
  const body = same ? (sets[0].kg ? `${fmtKg(sets[0].kg)} kg × ${reps}` : `${reps} reps`) : sets.map((s) => `${fmtKg(s.kg)}×${s.reps}`).join(", ");
  const rirs = sets.map((s) => s.rir).filter((r) => r != null);
  return rirs.length ? `${body} @ RIR ${rirs.join("/")}` : body;
}

export const RECORD_LABEL = { e1rm: "Est. 1RM", weight: "Heaviest weight", volume: "Set volume" };

const MODE_LABEL = { up: "▲ Heavier", reps: "+ Reps", down: "▼ Lighter", return: "↺ After break", new: "New" };
/** The badge of a plan's mode (see planExercise). A repeat of last time has none. */
export const modeBadge = (mode) => (mode === "same" ? "" : `<span class="badge mode-${mode}">${MODE_LABEL[mode]}</span>`);

const svg = (d) => `<svg viewBox="0 0 24 24" fill="none" stroke="currentColor" stroke-width="2" stroke-linecap="round" stroke-linejoin="round" aria-hidden="true"><path d="${d}"/></svg>`;
export const icon = {
  today: svg("M6 7v10M3 9v6M18 7v10M21 9v6M6 12h12"),
  log: svg("M8 6h13M8 12h13M8 18h13M3 6h.01M3 12h.01M3 18h.01"),
  library: svg("M4 19.5A2.5 2.5 0 0 1 6.5 17H20V3H6.5A2.5 2.5 0 0 0 4 5.5v14zM6.5 17A2.5 2.5 0 0 0 4 19.5 2.5 2.5 0 0 0 6.5 22H20v-5"),
  muscles: svg("M22 12h-4l-3 9L9 3l-3 9H2"),
  progress: svg("M3 3v18h18M7 14l4-4 3 3 6-7"),
  settings: svg("M4 21v-7M4 10V3M12 21v-9M12 8V3M20 21v-5M20 12V3M1 14h6M9 8h6M17 16h6"),
  check: svg("M20 6 9 17l-5-5"),
  swap: svg("m16 3 4 4-4 4M20 7H4M8 21l-4-4 4-4M4 17h16"),
  down: svg("m6 9 6 6 6-6"),
  grip: svg("M9 6h.01M15 6h.01M9 12h.01M15 12h.01M9 18h.01M15 18h.01").replace('stroke-width="2"', 'stroke-width="3.5"'),
  more: svg("M5 12h.01M12 12h.01M19 12h.01").replace('stroke-width="2"', 'stroke-width="3"'),
  link: svg("M10 13a5 5 0 0 0 7.5.5l3-3a5 5 0 0 0-7-7l-1.7 1.7M14 11a5 5 0 0 0-7.5-.5l-3 3a5 5 0 0 0 7 7l1.7-1.7"),
  clear: `<svg viewBox="0 0 24 24" aria-hidden="true"><circle cx="12" cy="12" r="10" fill="currentColor"/><path d="M8.5 8.5l7 7M15.5 8.5l-7 7" stroke="var(--surface-2)" stroke-width="2" stroke-linecap="round"/></svg>`,
};

/** A search field with a button that clears it. `action` is its data-input action. */
export const searchField = (action, placeholder, value) => `
  <div class="search-box">
    <input class="search" type="search" enterkeyhint="search" autocomplete="off" autocapitalize="off" autocorrect="off" spellcheck="false"
      placeholder="${placeholder}" value="${esc(value)}" data-input="${action}">
    <button class="clear" data-action="search-clear" aria-label="Clear search">${icon.clear}</button>
  </div>`;
actions["search-clear"] = (_, el) => {
  const field = el.previousElementSibling;
  field.value = "";
  field.dispatchEvent(new Event("input", { bubbles: true }));
  field.focus();
  return "keep";
};

/** Show an element over the page, with the keyboard closed so that it does not cover the element. */
function overlay(el) {
  document.activeElement?.blur();
  document.body.append(el);
}

/** The button between two exercises that links them as a superset or unlinks them. `data` holds
 *  the button's data attributes, among them its action. */
export const linkButton = (on, data) => `<div class="link-btn"><button class="${on ? "on" : ""}" ${data}>${icon.link.replace("<svg", '<svg width="14" height="14" style="vertical-align:-2px"')} ${on ? "Superset" : "Make superset"}</button></div>`;

/**
 * An in-app dialog in place of confirm() and prompt(), which some embedded pages block.
 * Resolves to true or false, or with `text` given, to the entered text or null.
 */
export function ask(message, { ok = "OK", danger = false, text = null } = {}) {
  return new Promise((resolve) => {
    const bg = document.createElement("div");
    bg.className = "sheet-bg center";
    bg.innerHTML = `
      <div class="dialog" role="dialog" aria-modal="true">
        <p>${esc(message)}</p>
        ${text == null ? "" : `<textarea class="note" rows="3">${esc(text)}</textarea>`}
        <div class="row" style="justify-content:flex-end;margin-top:14px">
          <button class="btn small" data-answer="0">Cancel</button>
          <button class="btn small ${danger ? "danger" : "primary"}" data-answer="1">${esc(ok)}</button>
        </div>
      </div>`;
    bg.addEventListener("click", (event) => {
      const button = event.target.closest("[data-answer]");
      if (!button && event.target !== bg) return;
      event.stopPropagation();
      const yes = button?.dataset.answer === "1";
      leave(bg);
      resolve(text == null ? yes : yes ? bg.querySelector("textarea").value : null);
    });
    overlay(bg);
    bg.querySelector("textarea")?.focus();
  });
}

const SVG_NS = "http://www.w3.org/2000/svg";

/**
 * Mark a value of a chart: a vertical line through it, a dot on it for a point (not for a
 * column), and its value and date in the chart's readout. A heatmap cell gets an outline and
 * its data-tip instead. One value is marked at a time.
 */
export function markPoint(el) {
  const svg = el.ownerSVGElement;
  document.querySelectorAll(".marked").forEach((m) => m.classList.remove("marked"));
  document.querySelector(".tip")?.remove();
  el.classList.add("marked");
  if (!svg) return showTip(el);
  const readout = svg.closest(".chart-box")?.querySelector(".readout");
  if (readout) {
    readout.querySelector("b").textContent = el.dataset.v;
    readout.querySelector("span").textContent = el.dataset.l;
  }
  const point = el.tagName === "circle";
  const x = point ? +el.getAttribute("cx") : +el.getAttribute("x") + +el.getAttribute("width") / 2;
  const height = svg.viewBox.baseVal.height;
  const make = (cls, tag) => svg.querySelector(`.${cls}`) ?? svg.insertBefore(Object.assign(document.createElementNS(SVG_NS, tag), {}), svg.querySelector(".hit"));
  const cross = make("cross", "line");
  cross.setAttribute("class", "cross");
  Object.entries({ x1: x, x2: x, y1: 6, y2: height - 20 }).forEach(([k, v]) => cross.setAttribute(k, v));
  const dot = make("mark", "circle");
  dot.setAttribute("class", "mark");
  Object.entries({ cx: x, cy: point ? el.getAttribute("cy") : -20, r: 5 }).forEach(([k, v]) => dot.setAttribute(k, v));
}

/** Show an element's data-tip above it until the next tap. */
export function showTip(el) {
  const r = el.getBoundingClientRect();
  const tip = Object.assign(document.createElement("div"), { className: "tip", textContent: el.dataset.tip });
  document.body.append(tip);
  tip.style.left = `${Math.min(innerWidth - tip.offsetWidth - 8, Math.max(8, r.left + r.width / 2 - tip.offsetWidth / 2))}px`;
  tip.style.top = `${r.top + scrollY - tip.offsetHeight - 6}px`;
}

/**
 * A menu of options in a bottom sheet. options: [{key, label, on, danger}], where `on` marks the
 * current choice. Resolves to the chosen key, or null when the sheet is closed.
 */
export function choose(title, options) {
  return new Promise((resolve) => {
    const bg = document.createElement("div");
    bg.className = "sheet-bg";
    bg.innerHTML = `
      <div class="sheet menu" role="dialog" aria-modal="true">
        <div class="sheet-head">
          <div class="grabber"></div>
          <div class="eyebrow" style="padding:0 4px 8px">${esc(title)}</div>
        </div>
        <div class="list">${options.map((o) => `
          <button data-key="${esc(o.key)}" class="${o.danger ? "danger" : ""}">
            <span class="grow">${esc(o.label)}</span>${o.on ? icon.check : ""}</button>`).join("")}</div>
        <button class="btn block" data-key="">Cancel</button>
      </div>`;
    bg.addEventListener("click", (event) => {
      const button = event.target.closest("[data-key]");
      if (!button && event.target !== bg) return;
      event.stopPropagation();
      leave(bg);
      resolve(button?.dataset.key || null);
    });
    overlay(bg);
  });
}

/**
 * A dropdown under an element, as wide as the card that holds it. sections: [[title, [{key,
 * label, sub, accent}]]]. Resolves to the chosen key, or null when closed. It floats above the
 * page, so nothing on the page moves.
 */
export function dropdown(anchor, sections) {
  return new Promise((resolve) => {
    const box = (anchor.closest(".ex-card, .card") ?? anchor).getBoundingClientRect();
    const top = anchor.getBoundingClientRect().bottom + 6;
    const below = innerHeight - top - 16;
    const up = below < 260;
    const place = !up ? `top:${top}px;max-height:${below}px` : `bottom:${innerHeight - anchor.getBoundingClientRect().top + 6}px;max-height:${anchor.getBoundingClientRect().top - 70}px`;
    const bg = document.createElement("div");
    bg.className = "dropdown-bg";
    bg.innerHTML = `
      <div class="dropdown ${up ? "up" : ""}" role="listbox" style="left:${box.left}px;width:${box.width}px;${place}">
        ${sections.map(([title, items]) => `
          <div class="eyebrow">${esc(title)}</div>
          ${items.map((o) => `<button data-key="${esc(o.key)}" class="${o.accent ? "accent" : ""}">
            <span class="title">${esc(o.label)}</span>${o.sub ? `<span class="small muted">${esc(o.sub)}</span>` : ""}</button>`).join("")}`).join("")}
      </div>`;
    bg.addEventListener("click", (event) => {
      const button = event.target.closest("[data-key]");
      if (!button && event.target !== bg) return;
      event.stopPropagation();
      leave(bg);
      resolve(button?.dataset.key || null);
    });
    overlay(bg);
  });
}

let undo = null;       // what the Undo button of the message on the screen does
let toastTimer = 0;

/** Show a short message. With onUndo it has an Undo button, which works until the next change. */
export function toast(message, onUndo = null) {
  dropUndo();
  document.querySelectorAll(".toast:not(.leaving)").forEach(leave);
  const el = Object.assign(document.createElement("div"), { className: "toast", role: "status", textContent: message });
  if (onUndo) el.insertAdjacentHTML("beforeend", `<button data-action="undo">Undo</button>`);
  undo = onUndo && { run: onUndo, el };
  overlay(el);
  clearTimeout(toastTimer);
  toastTimer = setTimeout(() => (undo?.el === el ? dropUndo() : leave(el)), onUndo ? 6000 : 2600);
}

/** Take the message with an Undo button away. */
export function dropUndo() {
  if (undo) leave(undo.el);
  undo = null;
}
actions.undo = () => {
  const run = undo?.run;
  dropUndo();
  return run?.();
};
