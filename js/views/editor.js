// The exercise editor, used for training days (views/today.js) and finished workouts (views/log.js).
// A page draws it with editor(doc), in which doc says what is edited and how:
//   name, list             the name and the exercises, each with the id of its exercise in `ex`
//   edit(change)           runs change(item, list) on the stored version and saves it
//   sets(x)                the number of working sets of an exercise
//   step(x, d)             gives an exercise one working set more (d = 1) or fewer (d = -1)
//   add(item, ex)          puts exercise `ex` at the end
//   replace(item, i, ex)   puts exercise `ex` in place i
// A page can add its own parts as HTML: `fields` below the name, option(x, i) next to the number of
// sets, rows(x, i) below an exercise, and between(x, i) after every exercise but the last. With a
// `question`, removing an exercise asks for confirmation first.

import { exercise } from "../state.js";
import { actions, ask, esc, icon, plural, toast } from "../ui.js";
import { moveLinked, removeLinked } from "../reorder.js";
import { openSheet, openSwap, closeSheet } from "./sheet.js";
import { starMark } from "./star.js";

/** What the editor on the screen edits. */
let doc = null;

export function editor(d) {
  doc = d;
  const cards = d.list.map((x, i) => card(x, i) + (d.between && i < d.list.length - 1 ? d.between(x, i) : "")).join("");
  return `
    <div class="field-label">Name</div>
    <input class="search" value="${esc(d.name)}" data-change="ed-name">
    ${d.fields ?? ""}
    <div class="field-label" style="margin-top:16px">Exercises and working sets</div>
    ${cards || `<div class="empty">No exercises yet</div>`}
    <button class="btn block ${cards ? "" : "primary"}" data-action="ed-add">+ Add exercise</button>`;
}

const card = (x, i) => `
  <section data-key="ex-${esc(x.ex)}" class="ex-card ${x.superset || doc.list[i - 1]?.superset ? "superset" : ""}">
    <div class="ex-head ed-head">
      <div class="row">
        <button class="grip" data-drag=".ex-card" data-drag-action="ed-move" aria-label="Drag to reorder">${icon.grip}</button>
        <button class="name grow" data-action="ed-swap" data-i="${i}">${starMark(x.ex)}${esc(exercise(x.ex)?.name ?? x.ex)}</button>
        <button class="icon-btn" data-action="ed-remove" data-i="${i}" aria-label="Remove">✕</button>
      </div>
      <div class="row">
        <div class="mini-stepper">
          <button data-action="ed-sets" data-i="${i}" data-d="-1" aria-label="Fewer sets">−</button>
          <span class="num">${plural(doc.sets(x), "set")}</span>
          <button data-action="ed-sets" data-i="${i}" data-d="1" aria-label="More sets">+</button>
        </div>
        ${doc.option?.(x, i) ?? ""}
        <button class="chip small ed-swap" data-action="ed-swap" data-i="${i}">Swap</button>
      </div>
    </div>
    ${doc.rows?.(x, i) ?? ""}
  </section>`;

const inList = () => doc.list.map((x) => x.ex);

actions["ed-name"] = (_, el) => doc.edit((item) => { item.name = el.value.trim() || item.name; });
actions["ed-sets"] = ({ i, d }) => doc.edit((item, list) => doc.step(list[+i], +d));
actions["ed-move"] = ({ from, to }) => doc.edit((item, list) => moveLinked(list, +from, +to));
actions["ed-remove"] = async ({ i }) => {
  if (doc.question && !(await ask(doc.question, { ok: "Remove", danger: true }))) return;
  const { edit } = doc, before = structuredClone(doc.list);
  await edit((item, list) => removeLinked(list, +i));
  toast(`${exercise(before[+i].ex)?.name ?? "Exercise"} removed`, () => edit((item, list) => { list.splice(0, list.length, ...before); }));
};
actions["ed-swap"] = ({ i }) => openSwap(doc.list[+i].ex, inList(), (ex) => doc.edit((item) => doc.replace(item, +i, ex)));
actions["ed-add"] = () => openSheet({
  title: "Add exercise", exclude: inList(),
  pick: async (ex) => { await doc.edit((item) => doc.add(item, ex)); closeSheet(); },
});
