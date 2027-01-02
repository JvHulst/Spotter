// History: logged sessions by month with their exercises and best sets, and the page of one
// session, which can also be edited (see editor.js).

import { state, exercise, bodyweight, saveSessions, deleteSession } from "../state.js";
import { working, volumeOf, bestSet, setCount, backOnTop } from "../history.js";
import { actions, ask, choose, esc, fmtDate, fmtKg, plural, ordinal, setsText, toast, RECORD_LABEL } from "../ui.js";
import { SET_TYPES, SET_TYPE_LABEL } from "../program.js";
import { isWorking, workingSets, addWorkingSet } from "../workout.js";
import { editor } from "./editor.js";
import { starMark } from "./star.js";

const PAGE = 30;
/** "W", "D" or "M" for warm-ups, drop sets and myo-reps mini-sets; working sets are numbered. */
const setLabel = (x) => (x.warmup ? "W" : x.type === "drop" ? "D" : x.type === "myo" ? "M" : null);
const time = (d) => d.toLocaleTimeString([], { hour: "2-digit", minute: "2-digit" });

/** A set in words: "100 kg × 5", "+10 kg × 8" for added weight, "12 reps" without weight. */
function setText(s, ex) {
  if (!s) return "";
  if (!s.kg) return `${s.reps} reps`;
  return `${ex?.load === "add" ? "+" : ex?.load === "subtract" ? "−" : ""}${fmtKg(s.kg)} kg × ${s.reps}`;
}

export function historyView() {
  const shown = state.sessions.slice().reverse().slice(0, state.ui.historyLimit ?? PAGE);
  if (!shown.length) return { title: "History", tab: "log", body: `<div class="empty">No workouts yet</div>` };
  let month = "";
  const parts = [];
  for (const s of shown) {
    const date = new Date(s.start);
    const m = fmtDate(date, { month: "long", year: "numeric" });
    if (m !== month) {
      parts.push(`<div class="eyebrow section-title month">${esc(m)}</div>`);
      month = m;
    }
    const sets = s.exercises.flatMap((e) => working(e.sets));
    const prs = state.records.get(s.id)?.length ?? 0;
    const lines = s.exercises.map((e) => {
      const ex = exercise(e.ex);
      const work = working(e.sets);
      const extra = work.some((x) => x.type === "drop") ? " + drop" : work.some((x) => x.type === "myo") ? " + myo" : "";
      return `<div class="hist-line"><span class="ellipsis">${work.filter((x) => !x.type).length} × ${starMark(e.ex)} ${esc(ex?.name ?? e.ex)}${extra}</span>
        <span class="num muted">${esc(setText(ex && bestSet(work, ex, bodyweight()), ex))}</span></div>`;
    }).join("");
    parts.push(`
      <a class="card hist" href="#session-${encodeURIComponent(s.id)}">
        <div class="row">
          <div class="grow"><b>${esc(s.name)}</b>
            <div class="small muted">${fmtDate(date)} · ${time(date)}${s.durationMin ? ` · ${s.durationMin} min` : ""}</div></div>
          ${prs ? `<span class="pr-badge">${plural(prs, "PR")}</span>` : ""}
        </div>
        <div class="small muted hist-meta">${plural(setCount(sets), "working set")} · ${Math.round(volumeOf(sets)).toLocaleString()} kg</div>
        ${lines}
      </a>`);
  }
  const more = state.sessions.length > shown.length ? `<button class="btn block" data-action="more-history" data-auto>Show more</button>` : "";
  return { title: "History", tab: "log", body: parts.join("") + more };
}

/** The page of a workout. Right after finishing it, the page says so and leads to Today. */
export function sessionView(id, { finished = false } = {}) {
  const s = state.sessions.find((x) => x.id === id);
  if (!s) return { title: "Workout", back: "#history", body: `<div class="empty">Workout not found</div>` };
  const editing = state.ui.editing === id;
  const edit = `<button class="btn small ${editing ? "primary" : ""}" data-action="s-edit" data-id="${esc(id)}">${editing ? "Done" : "Edit"}</button>`;
  return {
    title: finished ? "Workout done" : s.name, back: finished ? "" : "#history", body: editing ? editBody(s) : viewBody(s, finished),
    right: `${edit}${finished && !editing ? `<a class="btn small primary" href="#today">Done</a>` : ""}`,
  };
}

function viewBody(s, finished) {
  const date = new Date(s.start);
  const work = s.exercises.flatMap((e) => working(e.sets));
  return `
    ${finished ? `
    <div class="well-done">
      <h2>Well done!</h2>
      <p>You completed your ${ordinal(state.sessions.indexOf(s) + 1)} workout.</p>
    </div>` : `<div class="eyebrow" style="margin-top:8px">${fmtDate(date, { weekday: "long", day: "numeric", month: "long", year: "numeric" })} · ${time(date)}</div>`}
    <div class="stats">
      <div class="stat"><b class="num">${s.durationMin ?? "–"}</b><span>minutes</span></div>
      <div class="stat"><b class="num">${setCount(work)}</b><span>working sets</span></div>
      <div class="stat"><b class="num">${Math.round(volumeOf(work)).toLocaleString()}</b><span>kg volume</span></div>
    </div>
    <div class="list">${s.exercises.map((e) => exerciseRow(s, e)).join("")}</div>`;
}

/** An exercise of a workout: its sets on one line, and a label for each record it set and for a level
 *  from before a break that it reached again. */
function exerciseRow(s, e) {
  const ex = exercise(e.ex);
  const earlier = (state.index.get(e.ex) ?? []).filter((x) => x.date < new Date(s.start));
  const labels = (state.records.get(s.id) ?? []).filter((r) => r.ex === e.ex)
    .map((r) => `${RECORD_LABEL[r.kind]} ${r.kind === "weight" ? fmtKg(r.value) : Math.round(r.value).toLocaleString()} kg`);
  if (ex && working(e.sets).some((x) => backOnTop(x, [], earlier, ex, bodyweight()))) labels.push("Back on top");
  return `
    <a href="#exercise-${esc(e.ex)}"><div class="grow">
      <div class="title">${starMark(e.ex)} ${esc(ex?.name ?? e.ex)}</div>
      <div class="small muted num">${esc(setsLine(e.sets))}</div>
      ${e.note ? `<div class="small muted">${esc(e.note)}</div>` : ""}
      ${labels.length ? `<div class="pr-tags">${labels.map((label) => `<span class="pr-badge">${label}</span>`).join("")}</div>` : ""}
    </div></a>`;
}

/** The sets of an exercise on one line: the working sets, then the drop sets or myo-reps mini-sets. */
function setsLine(sets) {
  const of = (type) => sets.filter((x) => !x.warmup && x.type === type);
  const drops = of("drop"), minis = of("myo");
  return [
    setsText(of(undefined)),
    drops.length ? `drop ${drops.map((x) => `${fmtKg(x.kg)}×${x.reps}`).join(", ")}` : "",
    minis.length ? `myo ${minis.map((x) => x.reps).join(", ")}` : "",
  ].filter(Boolean).join(" + ") || "Warm-up only";
}

/** The exercise editor with the start, the duration and every logged set. */
const editBody = (s) => `
  ${editor({
    name: s.name,
    list: s.exercises,
    edit,
    sets: workingSets,
    step: stepSets,
    add: (x, ex) => { x.exercises.push({ ex, sets: [{ kg: 0, reps: 8 }] }); },
    replace: (x, i, ex) => { x.exercises[i].ex = ex; },
    question: "Remove this exercise and its sets from the workout?",
    fields: `
      <div class="fields" style="margin-top:4px">
        <div><div class="field-label">Start</div><input class="search" type="datetime-local" value="${s.start.slice(0, 16)}" data-change="s-field" data-f="start"></div>
        <div><div class="field-label">Minutes</div><input class="search num" inputmode="numeric" value="${s.durationMin ?? ""}" data-change="s-field" data-f="durationMin"></div>
      </div>`,
    rows: setRows,
  })}
  <button class="btn block danger" style="margin-top:8px" data-action="delete-session" data-id="${esc(s.id)}">Delete workout</button>`;

/** The sets of exercise i, each with its type, weight, reps and RIR. */
function setRows(e, i) {
  const field = (s, f, value) => `<input class="cell num" inputmode="decimal" value="${value ?? ""}" placeholder="–" data-change="s-set" data-e="${i}" data-s="${s}" data-f="${f}">`;
  let n = 0;
  return e.sets.map((x, s) => `
    <div class="edit-set">
      <button class="idx-btn ${x.warmup ? "warm" : ""} ${x.type ? "fin" : ""}" data-action="s-type" data-e="${i}" data-s="${s}" aria-label="Change set type">${setLabel(x) ?? ++n}</button>
      ${field(s, "kg", x.kg)}<span class="muted">kg ×</span>${field(s, "reps", x.reps)}<span class="muted">RIR</span>${field(s, "rir", x.rir)}
      <button class="icon-btn" data-action="s-del-set" data-e="${i}" data-s="${s}" aria-label="Remove set">✕</button>
    </div>`).join("");
}

/** Add a working set like the last one (d = 1), or remove the last one (d = -1) unless it is the
 *  only one. */
function stepSets(e, d) {
  if (d > 0) addWorkingSet(e, ({ kg, reps }) => ({ kg: kg ?? 0, reps }));
  else if (workingSets(e) > 1) e.sets.splice(e.sets.findLastIndex(isWorking), 1);
}

const editedSession = () => state.sessions.find((x) => x.id === state.ui.editing);

/** Apply a change to the open session and save it, marking it as edited for sync. */
async function edit(change) {
  const s = structuredClone(editedSession());
  change(s, s.exercises);
  s.exercises = s.exercises.filter((e) => e.sets.length);
  s.editedAt = Date.now();
  await saveSessions([s]);
}

actions["more-history"] = () => { state.ui.historyLimit = (state.ui.historyLimit ?? PAGE) + PAGE; };
actions["s-edit"] = ({ id }) => { state.ui.editing = state.ui.editing === id ? null : id; };
actions["s-field"] = ({ f }, el) => edit((s) => {
  if (f === "start" && el.value) s.start = `${el.value}:00`.slice(0, 19);
  if (f === "durationMin") s.durationMin = Number.parseInt(el.value, 10) || null;
});
actions["s-set"] = ({ e, s: i, f }, el) => edit((s) => {
  const set = s.exercises[+e].sets[+i];
  const v = parseFloat(el.value.replace(",", "."));
  if (f === "rir") {
    if (Number.isFinite(v)) set.rir = Math.max(0, Math.round(v));
    else delete set.rir;
  } else if (Number.isFinite(v)) set[f] = f === "reps" ? Math.round(v) : v;
});
// A tap on the set number opens a picker of the set types.
actions["s-type"] = async ({ e, s: i }) => {
  const entry = editedSession().exercises[+e];
  const current = entry.sets[+i].warmup ? "warmup" : entry.sets[+i].type ?? "work";
  const pick = await choose("Set type", SET_TYPES.map((t) => ({ key: t || "work", label: SET_TYPE_LABEL[t || "work"], on: (t || "work") === current })));
  if (!pick || pick === current) return "keep";
  return edit((s) => {
    const target = s.exercises[+e].sets[+i];
    delete target.warmup;
    delete target.type;
    if (pick === "warmup") target.warmup = true;
    else if (pick !== "work") target.type = pick;
  });
};
actions["s-del-set"] = async ({ e, s: i }) => {
  const before = structuredClone(editedSession().exercises);
  await edit((s) => { s.exercises[+e].sets.splice(+i, 1); });
  toast("Set deleted", () => edit((s) => { s.exercises = before; }));
};
actions["delete-session"] = async ({ id }) => {
  if (!(await ask("Delete this workout?", { ok: "Delete", danger: true }))) return;
  await deleteSession(id);
  state.ui.editing = null;
  toast(`Deleted, ${plural(state.sessions.length, "workout")} left`);
  location.hash = "#history";
};
