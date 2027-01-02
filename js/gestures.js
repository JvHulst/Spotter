// Gestures that follow the finger: pulling a sheet down closes it, swiping a row to the left deletes
// it, and swiping the mini bar up opens the workout. Each can also be done with a tap.

import { FLICK, follow, glide, rubber, still } from "./motion.js";

// --- Sheets ---------------------------------------------------------------------------------

/** Pull a sheet down by any part of it that is not scrolled; a flick or a third of its height closes it. */
function pullSheet(event, sheet) {
  const bg = sheet.parentElement;
  const list = event.target.closest(".sheet-scroll") ?? sheet;
  const dim = (share) => { bg.style.backgroundColor = `rgb(0 0 0 / ${0.45 * share})`; };
  follow(event, "y", {
    start: (d) => {
      if (d < 0 || list.scrollTop > 0) return false;
      if (sheet.contains(document.activeElement)) document.activeElement.blur();
    },
    move: (d) => {
      const y = d > 0 ? d : -rubber(-d, 16);
      sheet.style.transform = `translateY(${y}px)`;
      dim(1 - Math.max(0, y) / sheet.offsetHeight);
    },
    end: (d, speed) => {
      if (speed > FLICK || (d > sheet.offsetHeight / 3 && speed > -FLICK)) return bg.click();
      dim(1);
      glide(sheet, "none");
    },
  });
}

// --- Rows with data-swipe -------------------------------------------------------------------

const OPEN = 96;   // px a row lies open, the width of its delete button

export const closeSwipes = (except) => document.querySelectorAll(".swiped").forEach((row) => row !== except && row.classList.remove("swiped"));

/** Slide a row to the left with the finger. Past a short way it stays open on its delete button, and past
 *  half of its width, or with a flick of an open row, it is deleted. */
function swipeRow(event, row) {
  if (event.target === document.activeElement) return;
  const from = row.classList.contains("swiped") ? -OPEN : 0;
  const far = -row.offsetWidth / 2;
  const at = (d) => (from + d > 0 ? rubber(from + d, 16) : from + d);
  follow(event, "x", {
    start: (d) => {
      if (d > 0 && !from) return false;
      row.classList.add("swiping");
    },
    move: (d) => {
      row.style.setProperty("--x", `${at(d)}px`);
      row.classList.toggle("armed", at(d) < far);
    },
    end: (d, speed) => {
      const x = at(d);
      row.classList.remove("swiping", "armed");
      row.style.removeProperty("--x");
      const gone = x < far || (from && speed < -FLICK);
      row.classList.toggle("swiped", Boolean(gone) || (speed < FLICK && (x < -OPEN / 2 || speed < -FLICK)));
      if (gone) row.querySelector(".swipe-del").click();
    },
  });
}

/** Slide a row out to the left and close the space it took. Its key keeps the next redraw from using it
 *  for the row that moves into its place. */
export async function collapse(row) {
  const height = row.offsetHeight;
  row.classList.remove("swiped");
  row.style.setProperty("--x", `${-row.offsetWidth}px`);
  row.style.pointerEvents = "none";
  await glide(row, "none", 110);
  const closing = { duration: 130, easing: "ease-out", fill: "forwards" };
  const hidden = { height: "0px", minHeight: "0px", paddingTop: "0px", paddingBottom: "0px", borderTopWidth: "0px" };
  if (!still()) await row.animate([{ height: `${height}px`, minHeight: "0px" }, hidden], closing).finished.catch(() => {});
  row.dataset.key = "gone";
}

// --- The mini bar ---------------------------------------------------------------------------

function pullMini(event, mini) {
  follow(event, "y", {
    start: () => {},
    move: (d) => { mini.style.transform = `translateY(${d < 0 ? -rubber(-d) : rubber(d, 10)}px)`; },
    end: (d, speed) => {
      if (d < -30 || speed < -FLICK) location.hash = "#workout";
      else glide(mini, "none");
    },
  });
}

document.addEventListener("touchstart", (event) => {
  const on = (selector) => event.target.closest(selector);
  const row = on("[data-swipe]");
  closeSwipes(row);
  if (row) swipeRow(event, row);
  else if (on(".sheet")) pullSheet(event, on(".sheet"));
  else if (on(".mini")) pullMini(event, on(".mini"));
}, { passive: true });
