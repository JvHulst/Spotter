// The active workout: planning its exercises, logging sets, rest periods and finishing.
//
// An active workout holds one entry per exercise, each with its planned sets. Warm-up sets
// come first and are excluded from progression. `focus` is the set being logged next.

import { planExercise, nextSetWeight, warmupSets, finisherSets, nextTemplateId } from "./progression.js";
import { state, exercise, bodyweight, saveActive, saveProgram, saveSessions } from "./state.js";
import { splitWeighted } from "./strong.js";
import { template, rotation, dayPlan, targetFor, restFor, warmupFor, setTrainingValue, ownTemplate, createTemplate, setTemplateSlots,
  setSlotOption } from "./program.js";
import { afterSet, firstOpen as firstOpenIn } from "./rest.js";
import { carryDown, isUntouched } from "./carry.js";
import { toggleLink, moveLinked, removeLinked } from "./reorder.js";
import { restChanged } from "./push.js";

export const suggestedTemplateId = () => nextTemplateId(rotation(), state.sessions);

/** Today's plan for an exercise, with nSets working sets. */
export function planFor(id, nSets) {
  return planExercise({
    ex: exercise(id), target: targetFor(id), history: state.index.get(id) ?? [],
    nSets, today: new Date(), bodyweight: bodyweight(), suggest: state.settings.suggest,
  });
}

function entryFor(id, slot, nSets = slot?.sets ?? 3) {
  const plan = planFor(id, nSets);
  const warmup = warmupFor(id);
  const warmups = warmup ? warmupSets(plan.sets[0].kg, exercise(id)) : [];
  const last = plan.sets.at(-1);
  const finisher = slot?.finisher ?? "";
  return {
    ex: id, slot: slot?.id ?? null, superset: Boolean(slot?.superset), finisher, warmup, note: "",
    plan: { mode: plan.mode, reason: plan.reason },
    sets: [
      ...warmups.map((w) => ({ warmup: true, kg: w.kg, reps: w.reps, rir: null, done: false })),
      ...plan.sets.map((s) => ({ kg: s.kg, planKg: s.kg, reps: s.reps, planReps: s.reps, rir: plan.rir, done: false })),
      ...finisherSets(finisher, last.kg, last.reps, exercise(id), bodyweight()).map((s) => ({ ...s, done: false })),
    ],
  };
}

/** Start a training day or template, or an empty workout when templateId is null. */
export async function startWorkout(templateId) {
  const t = templateId ? template(templateId) : null;
  state.active = {
    id: `app-${Date.now().toString(36)}`, start: localIso(new Date()), template: t?.id ?? null, name: t?.name ?? "Workout",
    exercises: t ? dayPlan(t).map(({ slot, id, rotated }) => ({ ...entryFor(id, slot), ...(rotated ? { rotated } : {}) })) : [],
    rest: null,
  };
  state.active.focus = firstOpen();
  await saveActive();
}

const firstOpen = (from = 0) => firstOpenIn(state.active.exercises, from);

/** Whether the workout follows a built-in day (or none), whose choices are adaptive and whose
 *  changes are stored as per-slot overrides. A template of the user's own is stored only by
 *  Save as template and Update template. */
export const adaptive = () => !template(state.active.template)?.custom;

/**
 * Set the weights of an entry's open working sets from its plan and its logged sets. Each logged
 * set with RIR adjusts the open sets after it (see nextSetWeight), in order, so logging and
 * undoing sets give the same weights. With suggestions turned off the open sets keep their plan.
 * Open finisher sets follow (see planFinisher). Sets whose weight was edited keep it.
 */
function replan(entry) {
  const ex = exercise(entry.ex);
  const target = targetFor(entry.ex);
  const work = entry.sets.filter(isWorking);
  for (const s of work) if (!s.done && !s.edited) s.kg = s.planKg ?? s.kg;
  if (state.settings.suggest) work.forEach((done, i) => {
    if (!done.done) return;
    for (const later of work.slice(i + 1)) {
      if (later.done || later.edited) continue;
      later.kg = nextSetWeight({ ex, target, done, plannedReps: done.planReps ?? done.reps, next: later, bodyweight: bodyweight() });
    }
  });
  planFinisher(entry);
}

/** The weight and reps of the next drop set or myo-reps mini-set after `set`. */
const finisherAfter = (type, set, id) =>
  finisherSets(type, set.kg, (set.done ? null : set.planReps) ?? set.reps, exercise(id), bodyweight())[0];

/** Give the open finisher sets of an entry the weight and reps that follow from its last working
 *  set, or from the drop set before them. A field that was typed in keeps its value. */
function planFinisher(entry) {
  let from = entry.sets.findLast(isWorking);
  if (!from) return;
  for (const set of entry.sets.filter((x) => x.type)) {
    const plan = finisherAfter(set.type, from, entry.ex);
    for (const field of ["kg", "reps"]) if (isUntouched(set, field)) set[field] = plan[field];
    if (set.type === "drop") from = set;
  }
}

/** Whether a drop set can follow the sets of an entry: its weight is known and can go down. */
export function canDrop(entry) {
  const from = entry.sets.findLast((x) => x.type === "drop") ?? entry.sets.findLast(isWorking);
  return from?.kg != null && finisherAfter("drop", from, entry.ex).kg !== from.kg;
}

/** Turn the warm-up sets of entry e on or off, and store the choice as the exercise's own value (see setTrainingValue). */
export async function setWarmups(e, on) {
  const entry = state.active.exercises[e];
  const first = entry.sets.find(isWorking);
  entry.warmup = on;
  entry.sets = entry.sets.filter((x) => !x.warmup || x.done);
  if (on && !entry.sets.some((x) => x.warmup)) {
    const warmups = warmupSets(first?.kg, exercise(entry.ex));
    entry.sets.unshift(...warmups.map((w) => ({ warmup: true, kg: w.kg, reps: w.reps, rir: null, done: false })));
  }
  state.active.focus = firstOpen(e);
  await setTrainingValue("exercise", entry.ex, "warmup", on);
  await saveActive();
}

/** Plan the open sets of an entry after a change of its finisher sets. The exercise keeps the type of
 *  its first such set, and a built-in day's slot stores it, so that the next workout plans the same
 *  finisher. */
async function finisherChanged(entry) {
  entry.finisher = entry.sets.find((x) => x.type)?.type ?? "";
  replan(entry);
  setSlotOption(state.active.template, entry.slot, "finisher", entry.finisher);
  await saveProgram();
  await saveActive();
}

/** Make set s of entry e a working set (""), a warm-up, a drop set or a myo-reps mini-set. An open set
 *  gets the weight and reps of its new type: a finisher set those of planFinisher, and a former
 *  finisher set those of the last working set. */
export async function setType(e, s, type) {
  const entry = state.active.exercises[e];
  const set = entry.sets[s];
  const like = set.type && entry.sets.findLast(isWorking);
  delete set.warmup;
  delete set.type;
  if (type === "warmup") Object.assign(set, { warmup: true, rir: null });
  else if (type) Object.assign(set, { type, rir: 0 });
  else {
    set.rir = set.rir || targetFor(entry.ex).rir[0];
    if (like && isUntouched(set, "kg")) set.kg = set.planKg = like.planKg ?? like.kg;
    if (like && isUntouched(set, "reps")) set.reps = set.planReps = like.planReps ?? like.reps;
  }
  await finisherChanged(entry);
}

/** Add a drop set at the end of entry e. It follows the set before it directly, so a rest that is
 *  running before it ends. */
export async function addDropSet(e) {
  const entry = state.active.exercises[e];
  entry.sets.push({ type: "drop", kg: null, reps: null, rir: 0, done: false });
  if (entry.sets.slice(0, -1).every((x) => x.done)) {
    state.active.rest = null;
    restChanged();
  }
  state.active.focus = firstOpen(e);
  await finisherChanged(entry);
}

/**
 * Log set s of entry e with the shown values, adjust the remaining sets, choose the next set
 * and start the rest period (see afterSet for the rules).
 */
export async function logSet(e, s) {
  const entry = state.active.exercises[e];
  entry.sets[s].done = true;
  replan(entry);
  const { settings } = state;
  const next = afterSet(state.active.exercises, e, s, { warmup: settings.restWarmup, superset: settings.restSuperset, of: restFor });
  state.active.focus = next?.focus ?? null;
  state.active.rest = next ? { endsAt: Date.now() + next.rest * 1000, total: next.rest } : null;
  restChanged();
  await saveActive();
}

/** Mark a logged set as not done again; the open sets after it return to their plan. */
export function undoSet(e, s) {
  const entry = state.active.exercises[e];
  entry.sets[s].done = false;
  replan(entry);
  Object.assign(state.active, { focus: { e, s }, rest: null });
  return saveActive();
}

/** Type a weight or reps value into set s of entry e (see carryDown) and recompute the open sets. */
export function editSet(e, s, field, value) {
  carryDown(state.active.exercises[e].sets, s, field, value);
  return setEdited(e);
}

/** Recompute the open sets after an edit of a logged set. */
export function setEdited(e) {
  replan(state.active.exercises[e]);
  return saveActive();
}

/** Whether a set is a working set: not a warm-up and not part of a finisher. */
export const isWorking = (set) => !set.warmup && !set.type;
/** Number of working sets of an entry. */
export const workingSets = (entry) => entry.sets.filter(isWorking).length;

/** Add a working set to an entry, after its last one and before the finisher sets. `make` returns
 *  the set, given the one to copy the weight and reps from. */
export function addWorkingSet({ sets }, make) {
  const last = sets.findLast(isWorking) ?? sets.at(-1);
  sets.splice(sets.findLastIndex((x) => !x.type) + 1, 0, make({ kg: last?.kg, reps: last?.reps ?? 8, rir: last?.rir }));
}

/** The layout of an entry as a slot: its working sets (three when it has none), its finisher and
 *  its superset link. */
export const entryLayout = (entry) => ({ id: entry.slot, sets: workingSets(entry) || 3, finisher: entry.finisher ?? "", superset: entry.superset });

/** Replace entry e by exercise id in the same layout (see entryLayout). Its warm-ups, weights and
 *  reps are planned for the new exercise. */
export function swapExercise(e, id) {
  state.active.exercises[e] = entryFor(id, entryLayout(state.active.exercises[e]));
  state.active.focus = firstOpen(e);
  return saveActive();
}

/** Move the exercise at position `from` to position `to`. Superset links that the move would split or tangle are cleared. */
export async function moveExercise(from, to) {
  if (from === to) return;
  const list = state.active.exercises;
  const focused = list[state.active.focus?.e];
  moveLinked(list, from, to);
  if (focused) state.active.focus.e = list.indexOf(focused);
  await storeSupersets();
  await saveActive();
}

/** A function that brings the exercises and the next set back to how they are now. */
export function remember() {
  const workout = state.active;
  const then = structuredClone({ exercises: workout.exercises, focus: workout.focus });
  return () => {
    if (state.active !== workout) return;
    Object.assign(workout, then);
    return saveActive();
  };
}

export function addExercise(id) {
  state.active.exercises.push(entryFor(id, null));
  state.active.focus ??= firstOpen(state.active.exercises.length - 1);
  return saveActive();
}

export function removeExercise(e) {
  const list = state.active.exercises;
  removeLinked(list, e);
  state.active.focus = list.length ? firstOpen(Math.min(e, list.length - 1)) : null;
  return saveActive();
}

export function addSet(e) {
  addWorkingSet(state.active.exercises[e], ({ kg = null, reps, rir }) => (
    { kg, planKg: kg, reps, planReps: reps, rir: rir ?? 1, done: false }));
  state.active.focus = firstOpen(e);
  return saveActive();
}

export function removeSet(e, s) {
  const entry = state.active.exercises[e];
  entry.sets.splice(s, 1);
  replan(entry);
  state.active.focus = firstOpen(e);
  return saveActive();
}

/** Link entry e with the next entry as a superset, or unlink it (see toggleLink). The link is
 *  stored in the training day too. */
export async function toggleSuperset(e) {
  toggleLink(state.active.exercises, e);
  await storeSupersets();
  await saveActive();
}

/** Store the supersets of the workout in the slots of a built-in day, so the next workout of
 *  that day pairs the same exercises. */
async function storeSupersets() {
  const list = state.active.exercises;
  const t = state.active.template && template(state.active.template);
  if (!t || t.custom) return;
  for (const slot of t.slots) setSlotOption(t.id, slot.id, "superset", list.some((x) => x.slot === slot.id && x.superset));
  await saveProgram();
}

const templateItems = () => state.active.exercises.map((x) => ({
  ex: x.ex, sets: workingSets(x), superset: x.superset, finisher: x.finisher ?? "", slot: x.slot }));

/** Save the current exercises as a new template and continue the workout as that template. */
export async function saveAsTemplate(name) {
  const a = state.active;
  const id = createTemplate(name, templateItems());
  ownTemplate(id).slots.forEach((slot, i) => { a.exercises[i].slot = slot.id; });
  Object.assign(a, { template: id, name });
  await saveProgram();
  await saveActive();
}

/** Make the user's template of this workout match its current exercises and sets. */
export async function updateTemplate() {
  const own = ownTemplate(state.active.template);
  setTemplateSlots(own, templateItems());
  own.slots.forEach((slot, i) => { state.active.exercises[i].slot = slot.id; });
  await saveProgram();
  await saveActive();
}

/** Store the logged sets as a session. */
export async function finishWorkout() {
  const a = state.active;
  const exercises = a.exercises
    .map((x) => ({ ex: x.ex, slot: x.slot, ...(x.note ? { note: x.note } : {}),
      sets: x.sets.filter((s) => s.done).map(({ kg, reps, rir, warmup, type }) => ({
        kg: kg ?? 0, reps, ...(rir != null && !warmup ? { rir } : {}), ...(warmup ? { warmup } : {}), ...(type ? { type } : {}) })) }))
    .filter((x) => x.sets.length);
  const session = { id: a.id, start: a.start, name: a.name, template: a.template,
    durationMin: Math.round((Date.now() - new Date(a.start)) / 60000), source: "app", exercises };

  splitWeighted([session]);
  if (exercises.length) await saveSessions([session]);
  state.active = null;
  await saveActive();
  return exercises.length ? session : null;
}

export async function discardWorkout() {
  state.active = null;
  await saveActive();
}

/** Local time as an ISO string without zone, matching the imported sessions. */
export const localIso = (d) => new Date(d - d.getTimezoneOffset() * 60000).toISOString().slice(0, 19);
