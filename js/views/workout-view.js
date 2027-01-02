// The workout screen: one card per exercise with its sets, its alternatives and any proposed
// change, and below the cards an exercise for the muscle furthest behind this week.
//
// A set row shows its type (W, a number, D or M; tapping it opens a picker of the types), its
// weight and reps as fields to type in, its RIR (tapping it opens a picker of 0 to 4+), and a
// check mark that logs or undoes the set. Swiping a row to the left deletes it. Nothing in a
// card expands or collapses while you train, so rows stay where they are. Tapping the exercise's
// name drops down its alternatives; everything else about an exercise sits in its ⋯ menu.
//
// A workout of a built-in day is adaptive and shows proposed changes and the gap card. A workout
// of the user's own template shows neither (see adaptive in workout.js).

import { state, exercise, bodyweight, setWeight, saveActive, saveProgram } from "../state.js";
import { template, targetFor, alternativeSections, proposeChange, plainBodyweight, favorites, SET_TYPES, SET_TYPE_LABEL } from "../program.js";
import { beatsE1rm, backOnTop, muscleStats, muscleShares } from "../history.js";
import { MUSCLES } from "../library.js";
import { WEEKLY_SETS_GUIDE } from "./muscles.js";
import { logSet, undoSet, editSet, setEdited, setType, setWarmups, addSet, addDropSet, canDrop, removeSet, removeExercise, swapExercise, addExercise, toggleSuperset,
  moveExercise, saveAsTemplate, updateTemplate, finishWorkout, discardWorkout, remember, localIso, adaptive } from "../workout.js";
import { isUntouched } from "../carry.js";
import { actions, ask, cap, choose, dropdown, esc, fmtKg, ago, since, setsText, icon, toast, linkButton } from "../ui.js";
import { openSheet, closeSheet } from "./sheet.js";
import { confetti } from "../confetti.js";
import { explode } from "../explosion.js";
import { still } from "../motion.js";
import { starMark } from "./star.js";

const today = () => localIso(new Date()).slice(0, 10);

export function workoutView() {
  const a = state.active;
  if (!a) {
    location.hash = "#today";
    return { title: "", body: "" };
  }
  const list = a.exercises;
  const cards = list.map((entry, e) => card(entry, e) + (e < list.length - 1 ? supersetButton(e) : "")).join("");
  const weighed = state.weights[today()]?.kg;
  const body = `
    <label class="bw-row">
      <span class="grow small muted">Bodyweight today (optional)</span>
      <input class="num" inputmode="decimal" placeholder="${fmtKg(bodyweight())}" value="${weighed ?? ""}" data-change="bw-today">
      <span class="small muted">kg</span>
    </label>
    ${list.length ? cards : `<div class="empty">Add the exercises of this workout as you go.</div>`}
    ${adaptive() ? gapCard() : ""}
    <button class="btn block ${list.length ? "" : "primary"}" style="margin-top:12px" data-action="add-exercise">+ Add exercise</button>
    <div class="row text-actions">
      ${!list.length ? "" : template(a.template)?.custom
        ? `<button class="link" data-action="update-template">Update template</button>`
        : `<button class="link" data-action="save-template">Save as template</button>`}
      <span class="grow"></span>
      <button class="link danger" data-action="discard">Discard workout</button>
    </div>`;
  return {
    title: a.name, mainClass: "workout", body,
    left: `<a class="icon-btn minimize" href="#today" aria-label="Minimize workout">${icon.down}</a>`,
    right: `<span class="small muted num" id="elapsed"></span><button class="btn small primary" data-action="finish">Finish</button>`,
  };
}

actions["move-ex"] = ({ from, to }) => moveExercise(+from, +to);

const LABEL = { warmup: "W", drop: "D", myo: "M" };
const typeOf = (set) => (set.warmup ? "warmup" : set.type ?? "");

function card(entry, e) {
  const ex = exercise(entry.ex);
  const target = targetFor(entry.ex);
  const slot = template(state.active.template)?.slots.find((s) => s.id === entry.slot);
  const work = entry.sets.filter((s) => !s.warmup && !s.type).length;
  const last = state.index.get(entry.ex)?.at(-1);
  let n = 0;
  const rows = entry.sets.map((set, s) => {
    const type = typeOf(set);
    const next = state.active.focus?.e === e && state.active.focus?.s === s;
    const field = (name, value, label) => `<input class="cell num ${isUntouched(set, name) ? "fresh" : ""}" inputmode="decimal" enterkeyhint="done" value="${value ?? ""}"
      placeholder="${name === "kg" ? "kg" : "reps"}" aria-label="${label}" data-change="set-field" data-e="${e}" data-s="${s}" data-field="${name}">`;
    return `
      <div class="set ${type ? `t-${type}` : ""} ${set.done ? "done" : ""} ${next ? "next" : ""}" data-swipe>
        <button class="set-type" data-action="set-type" data-e="${e}" data-s="${s}" aria-label="Change set type">${LABEL[type] ?? ++n}</button>
        ${field("kg", set.kg == null ? null : fmtKg(set.kg), "Weight in kg")}<span class="times">×</span>${field("reps", set.reps, "Reps")}
        ${type ? "<span></span>" : `<button class="rir-btn" data-action="rir-step" data-e="${e}" data-s="${s}">RIR ${set.rir ?? "–"}${set.rir === 4 ? "+" : ""}</button>`}
        <label class="tick"><input type="checkbox" switch data-action="tick" data-e="${e}" data-s="${s}" aria-label="Set done" ${set.done ? "checked" : ""}>${icon.check}</label>
        <button class="swipe-del" data-action="remove-set" data-e="${e}" data-s="${s}">Delete</button>
      </div>`;
  }).join("");
  return `
    <section data-key="ex-${esc(entry.ex)}" class="ex-card ${entry.superset || state.active.exercises[e - 1]?.superset ? "superset" : ""}">
      <div class="ex-head">
        <div class="row" style="gap:8px">
          <button class="grip" data-drag=".ex-card" data-drag-action="move-ex" aria-label="Drag to reorder">${icon.grip}</button>
          <div class="eyebrow grow">${esc(slot?.name ?? ex.muscle)} · ${work} sets · ${target.reps.join("–")} reps @ RIR ${target.rir.join("–")}</div>
          <button class="icon-btn" data-action="ex-menu" data-e="${e}" aria-label="Exercise options">${icon.more}</button>
        </div>
        <div class="row name-row">${starMark(entry.ex)}<button class="name" data-action="alts" data-e="${e}">${esc(ex.name)} ${icon.down}</button></div>
        <div class="last">${last ? `${ago(last.date)}: ${esc(setsText(last.sets))}` : "No history yet"}</div>
        ${entry.plan.reason ? `<div class="reason mode-${entry.plan.mode}">${esc(entry.plan.reason)}</div>` : ""}
        ${changeHint(entry, e, slot)}
      </div>
      ${rows}
      <div class="add-sets"><button data-action="add-set" data-e="${e}">+ Set</button>
        ${canDrop(entry) ? `<button class="muted" data-action="add-drop" data-e="${e}">+ Drop set</button>` : ""}</div>
      ${entry.note ? `<div class="small muted" style="padding:0 16px 14px">${esc(entry.note)}</div>` : ""}
    </section>`;
}

const inWorkout = () => state.active.exercises.map((x) => x.ex);
const bodyweightOnly = () => state.active.exercises.length > 0 && state.active.exercises.every((x) => plainBodyweight(x.ex));

/** The exercise this one replaced in a rotation (see dayPlan), with Undo, or else a change of
 *  exercise that is due (see proposeChange) with Switch and Keep. A workout of plain bodyweight
 *  exercises counts as training at home. */
function changeHint(entry, e, slot) {
  if (entry.rotated) {
    const { from, why } = entry.rotated;
    return `
    <div class="proposal row">
      <div class="grow small">Replaces <b>${esc(exercise(from).name)}</b>: ${esc(why[0].toLowerCase() + why.slice(1))}.</div>
      <button class="btn small" data-action="unrotate" data-e="${e}">Undo</button>
    </div>`;
  }
  const change = adaptive() && proposeChange(entry.ex, slot, inWorkout(), { bodyweightOnly: bodyweightOnly() });
  if (!change) return "";
  return `
    <div class="proposal">
      <div class="small">${esc(change.why)}. Try <b>${esc(exercise(change.to).name)}</b>?</div>
      <div class="row"><button class="btn small primary" data-action="alt" data-e="${e}" data-id="${change.to}">Switch</button>
        <button class="btn small" data-action="keep" data-e="${e}">Keep</button></div>
    </div>`;
}

/**
 * The major muscles by their sets in the last 7 days and today's plan together, fewest first, as
 * {muscle, sets, id}, each with an exercise for it: the one you used most lately that is not in the
 * workout, and in a workout of bodyweight exercises only, a bodyweight exercise.
 */
function musclesBehind() {
  const stats = muscleStats(state.sessions, state.library, new Date());
  const planned = new Map();
  for (const x of state.active.exercises) {
    for (const [m, share] of muscleShares(x.ex, state.library)) planned.set(m, (planned.get(m) ?? 0) + share * x.sets.filter((s) => !s.warmup).length);
  }
  const use = (id) => state.usage.get(id) ?? { recent: 0, total: 0 };
  const options = [...state.library.exercises.values()].filter((x) => !inWorkout().includes(x.id) && (!bodyweightOnly() || plainBodyweight(x.id)))
    .sort((a, b) => use(b.id).recent - use(a.id).recent || use(b.id).total - use(a.id).total);
  return MUSCLES.map((muscle) => ({
    muscle, sets: (stats.get(muscle)?.sets7 ?? 0) + (planned.get(muscle) ?? 0), id: options.find((x) => x.muscle === muscle)?.id,
  })).sort((a, b) => a.sets - b.sets);
}

/** An exercise for the muscle furthest behind, when it is below half the weekly guide. */
function gapCard() {
  const [{ muscle, sets, id }] = musclesBehind();
  if (sets >= WEEKLY_SETS_GUIDE / 2 || !id) return "";
  return `
    <section class="card proposal row">
      <div class="grow small">Your <b>${esc(muscle)}</b> got ${fmtKg(sets)} sets in the last 7 days, counting today. Add ${esc(exercise(id).name)}?</div>
      <button class="btn small primary" data-action="add-gap" data-id="${id}">Add</button>
    </section>`;
}

/** Exercises to add to the workout, as {id, why}: for the three muscles furthest behind this week, and
 *  the one that was most often in a workout with today's exercises in the last half year. */
function additions() {
  const list = musclesBehind().filter((m) => m.id && m.sets < WEEKLY_SETS_GUIDE).slice(0, 3)
    .map(({ muscle, sets, id }) => ({ id, why: `${cap(muscle)}: ${fmtKg(sets)} of ${WEEKLY_SETS_GUIDE} sets this week, counting today` }));
  const here = inWorkout(), together = new Map();
  for (const s of state.sessions.filter((x) => Date.now() - new Date(x.start) < 182 * 86400000)) {
    const ids = s.exercises.map((e) => e.ex);
    if (!ids.some((id) => here.includes(id))) continue;
    for (const id of ids) if (!here.includes(id) && !list.some((x) => x.id === id) && exercise(id)) together.set(id, (together.get(id) ?? 0) + 1);
  }
  const [often] = [...together].sort((a, b) => b[1] - a[1]);
  if (often?.[1] > 1) list.push({ id: often[0], why: "Often in a workout with these exercises" });
  return list;
}

const supersetButton = (e) => linkButton(state.active.exercises[e].superset, `data-action="superset" data-e="${e}"`);

const setAt = ({ e, s }) => state.active.exercises[+e].sets[+s];
/** Save an edit of a set; an edit of a logged set also replans the open sets after it. */
const saved = (d) => (setAt(d).done ? setEdited(+d.e) : saveActive());
const input = (e, s, field) => document.querySelector(`[data-change="set-field"][data-e="${e}"][data-s="${s}"][data-field="${field}"]`);

/** Show the weights and reps of an exercise's sets in their fields without redrawing the screen,
 *  so the field being typed in keeps the keyboard. */
function showValues(e) {
  state.active.exercises[e].sets.forEach((set, s) => {
    for (const [field, value] of [["kg", set.kg == null ? "" : fmtKg(set.kg)], ["reps", set.reps]]) {
      const el = input(e, s, field);
      if (!el) continue;
      if (el !== document.activeElement) el.value = value;
      el.classList.toggle("fresh", isUntouched(set, field));
    }
  });
}

// The check mark is a switch, which makes an iPhone tick when it is tapped. It logs a set with the
// values shown, and a second tap undoes it. A set still without a weight puts the cursor in its weight
// field instead. A set with a new best estimated one-rep max explodes, and the first set back at the
// level from before a break brings some confetti.
actions.tick = (d, el) => {
  const set = setAt(d);
  if (set.done) return undoSet(+d.e, +d.s);
  if (set.kg == null) {
    el.checked = false;
    input(d.e, d.s, "kg")?.focus();
    return "keep";
  }
  const { ex, sets } = state.active.exercises[+d.e];
  const record = [set, sets.filter((s) => s.done), state.index.get(ex), exercise(ex), bodyweight()];
  if (beatsE1rm(...record)) explode(el);
  if (backOnTop(...record)) {
    const { left, top } = el.getBoundingClientRect();
    confetti({ count: 50, x: left, y: top, speed: 0.6 });
    toast(`Back on top: ${exercise(ex).name} is at its old level again`);
  }
  requestAnimationFrame(() => requestAnimationFrame(() => showNext(+d.e)));
  return logSet(+d.e, +d.s);
};

/** Scroll to the next set when it is out of view: to its row, or to its card when the workout moves on
 *  from exercise e to another one. */
function showNext(e) {
  const row = document.querySelector(".set.next");
  if (!row) return;
  const head = document.querySelector("header.top").offsetHeight, { focus } = state.active;
  const bottom = document.getElementById("timer")?.getBoundingClientRect().top ?? innerHeight;
  const box = row.getBoundingClientRect();
  if (box.top >= head && box.bottom <= bottom) return;
  const top = focus.e === e ? box.top - (head + bottom) / 2 : row.closest(".ex-card").getBoundingClientRect().top - head - 8;
  window.scrollBy({ top, behavior: still() ? "auto" : "smooth" });
}
actions["set-type"] = async (d) => {
  const entry = state.active.exercises[+d.e];
  const current = typeOf(setAt(d)) || "work";
  const options = SET_TYPES.map((t) => ({ key: t || "work", label: SET_TYPE_LABEL[t || "work"], on: (t || "work") === current }));
  const pick = await choose(`Set ${+d.s + 1} of ${exercise(entry.ex).name}`, options);
  if (pick && pick !== current) return setType(+d.e, +d.s, pick === "work" ? "" : pick);
  return "keep";
};
actions["set-field"] = async (d, el) => {
  const value = parseFloat(el.value.replace(",", "."));
  if (d.field === "kg") await editSet(+d.e, +d.s, "kg", Number.isFinite(value) ? Math.max(0, value) : null);
  else if (Number.isFinite(value)) await editSet(+d.e, +d.s, "reps", Math.max(0, Math.round(value)));
  showValues(+d.e);
  return "keep";
};
const RIR_LABEL = ["0 · to failure", "1 · one rep left", "2 · two reps left", "3 · three reps left", "4+ · four or more left"];

actions["rir-step"] = async (d) => {
  const set = setAt(d);
  const pick = await choose("Reps in reserve", RIR_LABEL.map((label, i) => ({ key: String(i), label, on: set.rir === i })));
  if (pick == null) return "keep";
  set.rir = +pick;
  return saved(d);
};
actions["remove-set"] = async ({ e, s }) => {
  const undo = remember();
  await removeSet(+e, +s);
  toast("Set deleted", undo);
};
actions["add-set"] = ({ e }) => addSet(+e);
actions["add-drop"] = ({ e }) => addDropSet(+e);
actions.superset = ({ e }) => toggleSuperset(+e);
actions["bw-today"] = (_, el) => {
  const kg = parseFloat(el.value.replace(",", "."));
  return setWeight(today(), Number.isFinite(kg) && kg > 0 ? kg : null);
};

/** Swap entry e to another exercise, after asking when it has logged working sets. */
async function swapTo(e, id) {
  const entry = state.active.exercises[e];
  if (entry.sets.some((s) => s.done && !s.warmup)
    && !(await ask("Logged sets of this exercise will be discarded. Swap anyway?", { ok: "Swap", danger: true }))) return;
  return swapExercise(e, id);
}

/** The alternatives of an exercise, dropped down from its name: a proposed change first, then
 *  the sections of alternativeSections, and a search of the whole library. */
actions.alts = async ({ e }, el) => {
  const entry = state.active.exercises[+e];
  const slot = template(state.active.template)?.slots.find((s) => s.id === entry.slot);
  const change = adaptive() && proposeChange(entry.ex, slot, inWorkout(), { bodyweightOnly: bodyweightOnly() });
  const item = (id) => {
    const last = state.index.get(id)?.at(-1)?.date;
    return { key: id, label: `${favorites().includes(id) ? "★ " : ""}${exercise(id).name}`, sub: `${cap(exercise(id).equipment)}${last ? ` · last ${since(last)} ago` : " · new to you"}` };
  };
  const sections = [
    ...(change ? [["Suggested", [{ ...item(change.to), sub: change.why, accent: true }]]] : []),
    ...alternativeSections(entry.ex, slot, inWorkout(), { home: bodyweightOnly() })
      .map(([title, ids]) => [title, ids.filter((id) => id !== change?.to).slice(0, 6).map(item)]),
    ["", [{ key: "search", label: "Search all exercises…" }]],
  ];
  const pick = await dropdown(el, sections.filter(([, items]) => items.length));
  if (pick === "search") return actions.swap({ e });
  if (pick) return swapTo(+e, pick);
};

/** The ⋯ menu of an exercise: its page, search for a swap, warm-up sets, note and remove. */
actions["ex-menu"] = async ({ e }) => {
  const entry = state.active.exercises[+e];
  const options = [
    { key: "details", label: "Exercise details" },
    { key: "swap", label: "Search all exercises" },
    { key: "warmup", label: entry.warmup === false ? "Warm-up sets: off" : "Warm-up sets: on", on: entry.warmup !== false },
    { key: "note", label: entry.note ? "Edit note" : "Add note" },
    { key: "remove", label: "Remove exercise", danger: true },
  ];
  const pick = await choose(exercise(entry.ex).name, options);
  if (pick === "details") {
    location.hash = `#exercise-${entry.ex}`;
    return "keep";
  }
  if (pick === "swap") return actions.swap({ e });
  if (pick === "warmup") return setWarmups(+e, entry.warmup === false);
  if (pick === "note") {
    const note = await ask("Note for this exercise", { ok: "Save", text: entry.note });
    if (note == null) return;
    entry.note = note.trim();
    return saveActive();
  }
  if (pick === "remove") {
    const undo = remember();
    await removeExercise(+e);
    toast(`${exercise(entry.ex).name} removed`, undo);
  }
};
actions.alt = ({ e, id }) => swapTo(+e, id);
/** Back to the exercise a rotation replaced, which then stays for the weeks that Keep gives. */
actions.unrotate = async ({ e }) => {
  const { from } = state.active.exercises[+e].rotated;
  await swapTo(+e, from);
  if (state.active.exercises[+e].ex !== from) return;
  state.program.keep = { ...state.program.keep, [from]: Date.now() };
  return saveProgram();
};
actions.keep = ({ e }) => {
  state.program.keep ??= {};
  state.program.keep[state.active.exercises[+e].ex] = Date.now();
  return saveProgram();
};
actions["add-gap"] = ({ id }) => addExercise(id);
actions.swap = ({ e }) => {
  const entry = state.active.exercises[+e];
  openSheet({
    title: "Swap exercise", exclude: [entry.ex],
    pick: async (id) => {
      await swapTo(+e, id);
      closeSheet();
    },
  });
};
actions["add-exercise"] = () => openSheet({
  title: "Add exercise", exclude: inWorkout(), suggest: additions(),
  pick: async (id) => { await addExercise(id); closeSheet(); },
});
actions["save-template"] = async () => {
  const name = await ask("Name of the new template", { ok: "Save", text: state.active.template ? `${state.active.name} (copy)` : "My workout" });
  if (!name?.trim()) return;
  await saveAsTemplate(name.trim());
  toast(`Saved as template "${name.trim()}"`);
};
actions["update-template"] = async () => {
  if (!(await ask(`Make the template "${state.active.name}" match this workout's exercises and sets?`, { ok: "Update" }))) return;
  await updateTemplate();
  toast("Template updated");
};
actions.finish = async () => {
  if (!(await ask("Finish and save this workout?", { ok: "Finish" }))) return;
  const session = await finishWorkout();
  if (!session) {
    toast("Nothing logged, workout closed");
    location.hash = "#today";
    return;
  }
  location.hash = `#done-${session.id}`;
  setTimeout(confetti, 350);   // once the page has come in
};
actions.discard = async () => {
  if (!(await ask("Discard this workout? Logged sets are lost.", { ok: "Discard", danger: true }))) return;
  await discardWorkout();
  location.hash = "#today";
};
