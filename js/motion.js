// Motion shared by the app: changes of page, elements that animate out, numbers that count up, and
// gestures that follow a finger. The animations themselves are in the stylesheet, which turns them off
// for people who prefer reduced motion.

/** The curve of iOS sheets: fast at first, with a long soft landing. */
export const EASE = "cubic-bezier(0.32, 0.72, 0, 1)";

export const still = () => matchMedia("(prefers-reduced-motion: reduce)").matches;

let running = null;

/** Run change(), which redraws the page, with the animation that the stylesheet has for `kind` (data-nav
 *  on the root element). */
export function transition(kind, change) {
  if (!document.startViewTransition || still() || document.hidden) return change();
  const page = document.documentElement;
  page.dataset.nav = kind;
  const mine = running = document.startViewTransition(change);
  // A transition that is cut short by the next one rejects `ready`; the page is drawn all the same.
  mine.ready.catch(() => {});
  mine.finished.catch(() => {}).then(() => {
    if (running !== mine) return;
    running = null;
    delete page.dataset.nav;
  });
}

// The browser finds no elements under the finger while it animates a page. So a touch ends the animation,
// and a tap that began during it goes to what is under the finger by then.
let cut = false;
document.addEventListener("touchstart", () => {
  cut = Boolean(running);
  running?.skipTransition();
}, { capture: true, passive: true });
document.addEventListener("click", (event) => {
  if (!cut || event.target !== document.documentElement) return;
  cut = false;
  event.stopImmediatePropagation();
  document.elementFromPoint(event.clientX, event.clientY)?.click();
}, { capture: true });

/** Take an element off the page after the animation that the stylesheet gives it as `.leaving`. */
export function leave(el) {
  el.classList.add("leaving");
  el.inert = true;
  document.body.append(el);
  Promise.allSettled(el.getAnimations({ subtree: true }).map((a) => a.finished)).then(() => el.remove());
}

/** Animate an element from where it is to a transform, and keep it there. */
export function glide(el, transform, duration = 320) {
  const from = getComputedStyle(el).transform;
  el.style.transform = transform;
  return el.animate([{ transform: from }, { transform }], { duration: still() ? 0 : duration, easing: EASE }).finished.catch(() => {});
}

/** Count a number up from zero to the value it shows. */
export function countUp(el, duration = 900) {
  const text = el.textContent, value = Number(el.dataset.count);
  if (still() || !(value > 0)) return;
  const start = performance.now();
  const frame = (now) => {
    const t = Math.min(1, Math.max(0, (now - start) / duration));
    el.textContent = t < 1 ? Math.round(value * (1 - (1 - t) ** 4)).toLocaleString() : text;
    if (t < 1 && el.isConnected) requestAnimationFrame(frame);
  };
  requestAnimationFrame(frame);
}

const SLOP = 4;       // px that a finger moves before the direction of the gesture is clear
const RECENT = 100;   // ms before letting go that count for the speed, so that a pause gives none

/** The speed in px per ms from which letting go counts as a flick. */
export const FLICK = 0.4;

/** A distance past the end of what can move, which gives way less and less. */
export const rubber = (d, limit = 60) => limit * (1 - 1 / (d / limit + 1));

/**
 * Follow the finger of a touchstart event along one axis, "x" or "y". start(d) runs once the finger has
 * moved along it, and returns false to leave the touch to the browser. After that, move(d) gets the
 * distance from where the finger came down, and end(d, speed) the distance and the speed in px per ms when
 * it lets go. A cancelled touch ends at distance 0. A followed touch neither scrolls nor clicks.
 */
export function follow(event, axis, { start, move, end }) {
  if (event.touches.length > 1) return;
  const el = event.target;
  const { clientX, clientY } = event.touches[0];
  let followed = false, d = 0, trace = [];
  const onMove = (e) => {
    const dx = e.touches[0].clientX - clientX, dy = e.touches[0].clientY - clientY;
    const [along, across] = axis === "x" ? [dx, dy] : [dy, dx];
    if (!followed) {
      if (Math.hypot(dx, dy) < SLOP) return;
      if (Math.abs(across) > Math.abs(along) || !e.cancelable || start(along) === false) return stop();
      followed = true;
    }
    e.preventDefault();
    d = along;
    trace = [...trace.filter((p) => e.timeStamp - p.t < RECENT), { d, t: e.timeStamp }];
    move(d);
  };
  const onEnd = (e) => {
    stop();
    if (!followed) return;
    if (e.cancelable) e.preventDefault();
    if (e.type === "touchcancel") return end(0, 0);
    const recent = trace.filter((p) => e.timeStamp - p.t < RECENT);
    const first = recent[0], last = recent.at(-1);
    end(d, last?.t > first?.t ? (last.d - first.d) / (last.t - first.t) : 0);
  };
  // The events of a touch go to the element it began on, also when that element moves in the page.
  const stop = () => {
    el.removeEventListener("touchmove", onMove);
    el.removeEventListener("touchend", onEnd);
    el.removeEventListener("touchcancel", onEnd);
  };
  el.addEventListener("touchmove", onMove, { passive: false });
  el.addEventListener("touchend", onEnd, { passive: false });
  el.addEventListener("touchcancel", onEnd);
}
