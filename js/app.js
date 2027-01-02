// Start-up, routing, event dispatch, the rest timer and screen wake lock.

import { state, loadState, saveActive } from "./state.js";
import { persist } from "./db.js";
import { actions, esc, icon, fmtClock, markPoint, dropUndo } from "./ui.js";
import { today, templateView, settingsLink } from "./views/today.js";
import { workoutView } from "./views/workout-view.js";
import { historyView, sessionView, summaryView } from "./views/log.js";
import { libraryView, exerciseView } from "./views/library-view.js";
import { musclesView } from "./views/muscles.js";
import { progressView, bodyView, trackedView } from "./views/progress.js";
import { settingsView, applyAppearance } from "./views/settings.js";
import { startSync } from "./sync.js";
import { sheetHtml } from "./views/sheet.js";
import { needsTap, playSound, startSound } from "./sounds.js";
import { beginReorder } from "./reorder.js";
import { morph } from "./morph.js";
import { transition, glide, follow, countUp, rubber, still, EASE, FLICK } from "./motion.js";
import { closeSwipes, collapse } from "./gestures.js";
import { loadDevice, restChanged } from "./push.js";

const root = document.getElementById("app");
const TABS = [["today", "#today", "Today"], ["log", "#history", "History"], ["progress", "#progress", "Progress"],
  ["muscles", "#muscles", "Muscles"], ["library", "#library", "Library"]];

// Where each page was left on the way here, so that Back returns to that page at the same height.
const trail = [];

// Routes are plain names such as #history, or a name and an id such as #session-<id>.
function route() {
  const [, page, id] = location.hash.match(/^#([a-z]+)(?:-(.+))?$/) ?? [];
  switch (page) {
    case "workout": return workoutView();
    case "history": return historyView();
    case "session": return sessionView(decodeURIComponent(id));
    case "done": return summaryView(decodeURIComponent(id));
    case "library": return libraryView();
    case "exercise": return exerciseView(id);
    case "muscles": return musclesView();
    case "progress": return progressView();
    case "body": return bodyView();
    case "tracked": return trackedView();
    case "template": return templateView(id);
    case "setup": return settingsView();
    default: return today();
  }
}

// The tab that was open last. It stays marked on the pages that open from it.
let lastTab = "";

/** The HTML of a page with the tabs, or for the workout its rest timer. */
function layout(view, hash) {
  const workout = hash === "#workout";
  lastTab = view.tab ?? lastTab;
  const tab = TABS.findIndex(([name]) => name === lastTab);
  const nav = workout ? "" : `<nav class="tabs ${tab < 0 ? "none" : ""}" style="--tab:${Math.max(0, tab)}">${TABS.map(([name, href, label]) =>
    `<a href="${href}" ${name === lastTab ? `class="on" aria-current="${view.tab ? "page" : "true"}"` : ""}>${icon[name]}${label}</a>`).join("")}</nav>`;
  return `
    <header class="top ${view.tab ? "tab" : ""} ${workout ? "swipe-down" : ""}" data-key="head-${esc(hash)}" ${workout ? `style="--done:${doneShare()}"` : ""}>
      ${workout ? `<div class="grabber" aria-hidden="true"></div>` : ""}
      ${view.back ? `<a class="back" href="${esc(trail.at(-1)?.hash ?? view.back)}">‹ Back</a>` : ""}${view.left ?? ""}
      <h1 class="ellipsis">${esc(view.title)}</h1>${view.right ?? (view.tab ? settingsLink() : "")}
    </header>
    <main class="${view.mainClass ?? ""}" data-key="main-${esc(hash)}">${view.body}</main>
    ${state.active && !workout ? miniBar() : ""}
    ${nav}
    ${workout ? timerHtml() : ""}`;
}

/** The share of the sets of the workout that are logged. */
function doneShare() {
  const sets = state.active?.exercises.flatMap((x) => x.sets) ?? [];
  return sets.length ? sets.filter((x) => x.done).length / sets.length : 0;
}

const here = () => location.hash || "#today";
let shown = here();   // the address of the page that is drawn
let held = false;     // whether the workout is being pulled down
let workoutY = 0;     // how far the workout was scrolled when it was left

/** Draw the page again after a change. A new address draws its page itself (see changePage). */
export function render() {
  if (!held && here() === shown) draw();
}

function draw() {
  const view = route();
  if (view.tab) trail.length = 0;
  document.querySelector(".tip")?.remove();
  root.classList.toggle("has-mini", Boolean(state.active) && shown !== "#workout");
  morph(root, layout(view, shown) + sheetHtml());
  markScrolled();
  tick();
  watchEnd();
}

/** The header is smaller and has a line under it once the page is scrolled. */
const markScrolled = () => root.classList.toggle("scrolled", scrollY > 6);
window.addEventListener("scroll", markScrolled, { passive: true });

// A button with data-auto at the end of a list acts by itself when the user comes near it.
const nearEnd = new IntersectionObserver((seen) => {
  if (seen.some((x) => x.isIntersecting)) dispatch(seen[0].target.dataset.action, seen[0].target);
}, { rootMargin: "800px" });
function watchEnd() {
  nearEnd.disconnect();
  const end = root.querySelector("[data-auto]");
  if (end) nearEnd.observe(end);
}

/** The bar above the tabs that stands in for a workout in progress while the user browses. */
const miniBar = () => `
  <a class="mini" href="#workout" draggable="false" style="--done:${doneShare()}">
    <div class="grow">
      <b class="ellipsis">${esc(state.active.name)}</b>
      <div class="small muted num"><span id="mini-elapsed"></span><span id="mini-rest"></span></div>
    </div>
    <span class="btn small primary">Resume</span>
  </a>`;

// --- Events -----------------------------------------------------------------------------

async function dispatch(name, el, event) {
  const handler = actions[name];
  if (!handler) return;
  if (name !== "undo") dropUndo();
  const result = await handler({ ...el.dataset }, el, event);
  if (result !== "keep") render();
}

// A grip (data-drag) starts a drag; its data-drag-action receives the old and new position and
// runs only when the item moved.
document.addEventListener("pointerdown", (event) => {
  const grip = event.target.closest("[data-drag]");
  if (!grip || (event.pointerType === "mouse" && event.button !== 0)) return;
  beginReorder(event, grip, (from, to) => {
    if (from === to) return;
    Object.assign(grip.dataset, { from, to });
    return dispatch(grip.dataset.dragAction, grip, event);
  });
});

// The workout lies over the other pages like a sheet. Pulled down by its header, it moves with the finger
// as a layer over Today. A flick or a quarter of the screen minimizes it; otherwise it goes back up.
document.addEventListener("touchstart", (event) => {
  if (!event.target.closest("#app > header.swipe-down")) return;
  const y = scrollY, back = trail.at(-1)?.hash === "#today" ? trail.at(-1).y : 0;
  let parts, layer;
  follow(event, "y", {
    start: (d) => {
      if (d < 0) return false;
      document.activeElement?.blur();
      held = true;
      parts = [...root.children];
      layer = Object.assign(document.createElement("div"), { className: "lifted" });
      const page = Object.assign(document.createElement("div"), { className: "lifted-page" });
      for (const el of parts) (el.matches("header, main") ? page : layer).append(el);
      layer.prepend(page);
      document.body.append(layer);
      page.scrollTop = y;
      root.classList.add("has-mini");
      root.innerHTML = layout(today(), "#today");
      window.scrollTo(0, back);
      tick();
    },
    move: (d) => { layer.style.transform = `translateY(${d > 0 ? d : -rubber(-d, 10)}px)`; },
    end: async (d, speed) => {
      const down = speed > FLICK || (d > innerHeight / 4 && speed > -FLICK);
      if (down) {
        held = false;
        instant = true;
        workoutY = y;
        location.hash = "#today";
      }
      await glide(layer, down ? `translateY(${innerHeight}px)` : "translateY(0px)");
      if (!down) {
        root.classList.remove("has-mini");
        root.replaceChildren(...parts);
        window.scrollTo(0, y);
        held = false;
        render();
      }
      layer.remove();
    },
  });
}, { passive: true });

document.addEventListener("click", (event) => {
  document.querySelector(".tip")?.remove();
  // A tap on a row that lies open closes it, except on its delete button, which folds it away first.
  const row = event.target.closest("[data-swipe]");
  const onDelete = event.target.closest(".swipe-del");
  if (onDelete) {
    collapse(row).then(() => dispatch(onDelete.dataset.action, onDelete, event));
    return;
  }
  if (row?.classList.contains("swiped")) {
    row.classList.remove("swiped");
    return event.preventDefault();
  }
  closeSwipes();
  // A tap on the tab whose page is shown scrolls it to the top.
  if (event.target.closest("nav.tabs a")?.hash === shown) {
    event.preventDefault();
    return window.scrollTo({ top: 0, behavior: still() ? "auto" : "smooth" });
  }
  const tip = event.target.closest("[data-tip], svg.chart [data-v]");
  if (tip) return markPoint(tip);
  const el = event.target.closest("[data-action]");
  if (!el || (el.dataset.self && event.target !== el)) return;
  // A field that is being typed in saves its value first, and the keyboard closes.
  const field = document.activeElement;
  if (field?.matches("input, textarea") && field !== el && !el.matches(".clear")) field.blur();
  // The switch in a check mark flips by itself, which gives the haptic tick.
  if (!el.matches("input")) event.preventDefault();
  dispatch(el.dataset.action, el, event);
});
document.addEventListener("change", (event) => {
  const el = event.target.closest("[data-change]");
  if (el) dispatch(el.dataset.change, el, event);
});
document.addEventListener("input", (event) => {
  const el = event.target.closest("[data-input]");
  if (el) dispatch(el.dataset.input, el, event);
});
// Tapping a number field selects its whole value, so typing replaces it. The delay lets iOS
// finish placing the cursor first.
document.addEventListener("focusin", (event) => {
  const el = event.target;
  if (el.matches?.("input[inputmode]")) setTimeout(() => el.setSelectionRange(0, el.value.length), 0);
});
// The keyboard closes on its Enter key and when the user scrolls through search results.
document.addEventListener("keydown", (event) => {
  if (event.key === "Enter" && event.target.matches("input")) event.target.blur();
});
document.addEventListener("touchmove", (event) => {
  const field = document.activeElement;
  if (field?.matches(".search-box .search") && event.target.closest?.("#sheet-list, #lib-list")) field.blur();
}, { passive: true });
// While a dialog, sheet or dropdown is open, its backdrop does not scroll the page behind it.
document.addEventListener("touchmove", (event) => {
  if (event.target.matches?.(".sheet-bg, .dropdown-bg")) event.preventDefault();
}, { passive: false });
// Data from another device arrived; redraw unless the user is typing, dragging, choosing from a sheet
// or in a workout.
window.addEventListener("spotter-synced", () => {
  applyAppearance();
  if (location.hash !== "#workout" && !document.activeElement?.matches("input, textarea") && !document.querySelector(".reordering, .sheet-bg:not(.leaving)")) render();
});
history.scrollRestoration = "manual";

// A swipe from the edge of the screen, for which the phone has shown a slide of its own, and a workout
// that was pulled down change the page without an animation.
let instant = false;
window.addEventListener("popstate", (event) => { instant ||= Boolean(event.hasUAVisualTransition); });
window.addEventListener("hashchange", changePage);

/** The animation between two pages (see transition in motion.js). The workout rises over the page before it
 *  and falls back, a page that opens from another slides in from the right, and Back slides it out again.
 *  A page of the tabs fades in from the side of its tab: 1 for the right and -1 for the left. */
function moveOf(from, to, back) {
  const tab = (hash) => TABS.findIndex(([, href]) => href === hash);
  if (to === "#workout") return back ? "back" : "rise";
  if (from === "#workout" && tab(to) >= 0) return "fall";
  if (back) return "back";
  return tab(to) < 0 ? "push" : tab(from) < 0 || tab(to) < tab(from) ? -1 : 1;
}

/** Fade the page in from a side. It answers to taps from the start. */
function fadeIn(side) {
  if (still()) return;
  const from = { opacity: 0, transform: `translateX(${side * 16}px)` };
  for (const el of root.querySelectorAll("main, header.top > h1")) el.animate([from, {}], { duration: 240, easing: EASE });
}

function changePage() {
  // Leaving a page cancels the sheet, dialog or dropdown that is open on it.
  const open = document.querySelectorAll(".sheet-bg:not(.leaving), .dropdown-bg:not(.leaving)");
  open.forEach((bg) => bg.click());
  const from = shown, to = here();
  const skip = instant;
  instant = false;
  if (from === to) return;
  const back = trail.at(-1)?.hash === to ? trail.pop() : null;
  if (!back) trail.push({ hash: from, y: scrollY });
  if (from === "#workout" && !skip) workoutY = scrollY;
  if (!state.active) workoutY = 0;
  shown = to;
  const place = () => window.scrollTo(0, to === "#workout" ? workoutY : back?.y ?? 0);
  const show = () => {
    draw();
    place();
    root.querySelectorAll("[data-count]").forEach((el) => countUp(el));
  };
  const move = skip ? 0 : moveOf(from, to, back);
  if (typeof move === "string") return transition(move, show);
  show();
  if (move) fadeIn(move);
  // Once more after a closing sheet has restored the scroll position.
  if (open.length) requestAnimationFrame(place);
}
// --- Charts: touching a chart and moving sideways marks the value nearest to the finger ------

function scrub(event) {
  const chart = event.target.closest?.("svg.chart");
  if (!chart || (event.pointerType === "mouse" && !event.buttons)) return;
  let nearest = null, best = Infinity;
  for (const el of chart.querySelectorAll("[data-v]")) {
    const r = el.getBoundingClientRect();
    const d = Math.abs(r.left + r.width / 2 - event.clientX);
    if (d < best) [nearest, best] = [el, d];
  }
  if (nearest && !nearest.classList.contains("marked")) markPoint(nearest);
}
document.addEventListener("pointerdown", scrub);
document.addEventListener("pointermove", scrub);

// --- Rest timer ---------------------------------------------------------------------------

function timerHtml() {
  if (!state.active?.rest) return "";
  return `
    <div class="timer" id="timer" data-leave>
      <div class="bar"><div id="timer-bar"></div></div>
      <div class="inner">
        <div class="clock num" id="timer-clock"></div>
        <div class="grow small muted" id="timer-label">Rest</div>
        <button class="btn small" data-action="rest-add" data-s="-15">−15</button>
        <button class="btn small" data-action="rest-add" data-s="15">+15</button>
        <button class="btn small primary" data-action="rest-skip">Skip</button>
      </div>
    </div>`;
}

let alerted = null;
function tick() {
  const a = state.active;
  if (!a) return;
  const clock = fmtClock((Date.now() - new Date(a.start)) / 1000);
  for (const id of ["elapsed", "mini-elapsed"]) {
    const el = document.getElementById(id);
    if (el) el.textContent = clock;
  }
  const rest = a.rest;
  if (!rest) return;
  const left = (rest.endsAt - Date.now()) / 1000;
  const miniRest = document.getElementById("mini-rest");
  if (miniRest) miniRest.textContent = left > 0 ? ` · Rest ${fmtClock(Math.ceil(left))}` : "";
  const timer = document.getElementById("timer");
  if (timer) {
    document.getElementById("timer-clock").textContent = fmtClock(Math.ceil(left));
    document.getElementById("timer-bar").style.transform = `scaleX(${Math.max(0, Math.min(1, left / rest.total))})`;
    timer.classList.toggle("over", left <= 0);
    const muted = needsTap() && state.settings.sound !== "off";
    document.getElementById("timer-label").textContent = left <= 0 ? "Rest done" : muted ? "Tap for sound" : "Rest";
  }
  if (left <= 0 && alerted !== rest.endsAt) {
    alerted = rest.endsAt;
    if (left > -1) {
      playSound(state.settings.sound);
      timer?.classList.add("flash");
    }
  }
}
setInterval(tick, 250);

actions["rest-add"] = ({ s }) => {
  state.active.rest.endsAt += +s * 1000;
  state.active.rest.total = Math.max(1, state.active.rest.total + +s);
  restChanged();
  return saveActive();
};
actions["rest-skip"] = () => {
  state.active.rest = null;
  return saveActive();
};

// --- Wake lock: keep the screen on during a workout so the timer stays visible ----------

let wakeLock = null;
async function updateWakeLock() {
  const want = Boolean(state.active) && document.visibilityState === "visible";
  if (want && !wakeLock && navigator.wakeLock) {
    wakeLock = await navigator.wakeLock.request("screen").catch(() => null);
    wakeLock?.addEventListener("release", () => { wakeLock = null; });
  } else if (!want && wakeLock) {
    await wakeLock.release().catch(() => {});
  }
}
document.addEventListener("visibilitychange", () => {
  updateWakeLock();
  if (document.visibilityState === "visible") render();
});
window.addEventListener("hashchange", updateWakeLock);

// --- Start --------------------------------------------------------------------------------

await Promise.all([loadState(), loadDevice()]);
applyAppearance();
draw();
updateWakeLock();
startSound(() => state.active && state.settings.sound !== "off");
persist();
startSync();
if ("serviceWorker" in navigator) navigator.serviceWorker.register("sw.js").catch(() => {});
