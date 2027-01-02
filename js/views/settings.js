// Settings: sync, import and backup, bodyweight, rest timer defaults and theme.

import { state, saveSettings, saveProgram, saveSessions, addCustomExercises, reindex, cleanSettings, storedSettings, cleanDeleted,
  cleanWeights, storeWeights, bodyweight, hooks, exercise, DEFAULT_SETTINGS } from "../state.js";
import { kv, backup, clearAll } from "../db.js";
import { defaultProgram, cleanProgram, CATEGORY_LABEL, favorites } from "../program.js";
import { cleanSession } from "../history.js";
import { parseCsv, csvKind, weighIns, strongSessions } from "../strong.js";
import { connect, disconnect, sync, syncStatus } from "../sync.js";
import { actions, ask, esc, fmtClock, fmtKg, plural, toast, ago } from "../ui.js";
import { SOUNDS, DEFAULT_SOUND, playSound, unlock } from "../sounds.js";
import { trainingRows } from "./training.js";
import { alertMode, setAlertMode, pushSupported } from "../push.js";
import { transition } from "../motion.js";

/** Accent colors; orange is the default of the stylesheet (--accent in css/app.css). */
const ACCENTS = { orange: "#cc420b", red: "#d93d42", blue: "#2f6fe4", green: "#26883f" };
const SOUND_CHOICES = { ...Object.fromEntries(Object.entries(SOUNDS).filter(([, s]) => s.label).map(([id, s]) => [id, s.label])), off: "Off" };

/** The sync status of this device: undefined until read, null when sync is off, "unreadable" when
 *  the stored settings could not be read, else as syncStatus gives it. */
let status;

export function settingsView() {
  syncStatus().catch(() => "unreadable").then((s) => {
    if (JSON.stringify(s) !== JSON.stringify(status)) {
      status = s;
      const el = document.getElementById("sync-card");
      if (el) el.innerHTML = syncCard();
    }
  });
  const s = state.settings;
  const rest = (key, label) => `
    <div class="row" style="padding:6px 0">
      <div class="grow">${label}${s[key] !== DEFAULT_SETTINGS[key] ? `<button class="tv-reset" data-action="rest-reset" data-key="${key}">Custom · Reset</button>` : ""}</div>
      <button class="btn small" data-action="rest-step" data-key="${key}" data-d="-1">−15 s</button>
      <b class="num" style="min-width:48px;text-align:center">${fmtClock(s[key])}</b>
      <button class="btn small" data-action="rest-step" data-key="${key}" data-d="1">+15 s</button>
    </div>`;
  const first = state.sessions[0]?.start.slice(0, 10), last = state.sessions.at(-1)?.start.slice(0, 10);
  const standalone = navigator.standalone || matchMedia("(display-mode: standalone)").matches;
  const theme = s.theme ?? "system";
  const body = `
    ${standalone ? "" : `<section class="card"><b>Install on iPhone</b><p class="small muted" style="margin:4px 0 0">In Safari, tap Share, then Add to Home Screen. The app then opens full screen and works offline.</p></section>`}
    <section class="card" id="sync-card">${syncCard()}</section>
    <section class="card">
      <div class="eyebrow">Data</div>
      <p class="small muted">${plural(state.sessions.length, "workout")}${first ? ` from ${first} to ${last}` : ""} on this device.</p>
      <label class="btn primary block">Import
        <input type="file" accept=".csv,text/csv,.json,application/json" multiple hidden data-change="import"></label>
      <p class="small muted">Spotter backups, Strong exports, and weigh-ins as CSV with the columns <code>date</code> and <code>kg</code>.</p>
      <button class="btn block" data-action="export">Export backup</button>
    </section>
    <a class="card row" href="#body" style="text-decoration:none;color:inherit">
      <div class="grow"><div class="eyebrow">Bodyweight</div>
        <div class="small muted">${state.latestWeight ? `${fmtKg(bodyweight())} kg, weighed ${state.latestWeight.date}` : "No weigh-ins yet"}</div></div>
      <span class="small link-text">Weigh-ins ›</span>
    </a>
    <section class="card">
      <div class="eyebrow">Favorites</div>
      <p class="small muted" style="margin:6px 0 10px">Favorites are prioritized in training days. They are never swapped out, and a day starts with one.</p>
      <div class="chips" style="flex-wrap:wrap">${favorites().filter((id) => exercise(id)).map((id) =>
        `<a class="chip" href="#exercise-${id}">★ ${esc(exercise(id).name)}</a>`).join("") || `<span class="small muted">No favorites</span>`}</div>
    </section>
    <section class="card">
      <div class="eyebrow">Weight and reps</div>
      <div class="chips" style="flex-wrap:wrap;margin-top:8px">${[["on", "Suggest progress"], ["off", "Repeat last time"]].map(([v, label]) =>
        `<button class="chip ${s.suggest === (v === "on") ? "on" : ""}" data-action="suggest" data-v="${v}">${label}</button>`).join("")}</div>
    </section>
    <section class="card">
      <div class="eyebrow">Training per category</div>
      <p class="small muted" style="margin:6px 0 2px">An exercise's page in the Library can set its own values.</p>
      ${Object.keys(s.categories).map((c) => `<div class="tv-group"><b>${CATEGORY_LABEL[c]}</b>${trainingRows("category", c)}</div>`).join("")}
      <div class="tv-group"><b>Squats, deadlifts and leg press</b>
        <div class="tv-row">
          <div class="grow">Rest${s.restSquatHinge !== DEFAULT_SETTINGS.restSquatHinge ? `<button class="tv-reset" data-action="rest-reset" data-key="restSquatHinge">Custom · Reset</button>` : ""}</div>
          <div class="mini-stepper"><button data-action="rest-step" data-key="restSquatHinge" data-d="-1" aria-label="Lower">−</button><span class="num">${fmtClock(s.restSquatHinge)}</span><button data-action="rest-step" data-key="restSquatHinge" data-d="1" aria-label="Raise">+</button></div>
        </div>
        <p class="small muted" style="margin:2px 0 0">This rest replaces the category's rest for these lifts, unless an exercise sets its own.</p>
      </div>
    </section>
    <section class="card">
      <div class="eyebrow">Rest timer</div>
      ${rest("restSuperset", "Superset")}${rest("restWarmup", "Between warm-up sets")}
      <div class="small muted" style="margin:10px 0 6px">Sound when the rest ends</div>
      <div class="chips" style="flex-wrap:wrap">${Object.entries(SOUND_CHOICES).map(([id, label]) =>
        `<button class="chip ${(s.sound ?? DEFAULT_SOUND) === id ? "on" : ""}" data-action="sound" data-id="${id}">${label}</button>`).join("")}</div>
      <p class="small muted" style="margin:8px 0 0">Your iPhone mutes this sound in silent mode.</p>
      ${alertCard()}
    </section>
    <section class="card">
      <div class="eyebrow">Appearance</div>
      <div class="chips" style="margin-top:8px">${["system", "dark", "light"].map((t) =>
        `<button class="chip ${theme === t ? "on" : ""}" data-action="theme" data-t="${t}" style="text-transform:capitalize">${t}</button>`).join("")}</div>
      <div class="chips" style="margin-top:8px">${Object.entries(ACCENTS).map(([name, color]) =>
        `<button class="chip swatch ${s.accent === name ? "on" : ""}" data-action="accent" data-a="${name}" style="--swatch:${color};text-transform:capitalize">${name}</button>`).join("")}</div>
    </section>
    <button class="btn block danger" data-action="wipe">Delete all data on this device</button>`;
  return { title: "Settings", back: "#today", body };
}

/** How a rest ends while Spotter is in the background, chosen per device. */
function alertCard() {
  const mode = alertMode();
  const modes = { off: "Off", push: "Notification" };
  const help = {
    off: "The sound plays only while Spotter is open.",
    push: pushSupported() ? "A notification tells you when the rest is over." : "Notifications need Spotter on the home screen.",
  };
  return `
    <div class="small muted" style="margin:14px 0 6px">When Spotter is in the background (this device)</div>
    <div class="chips" style="flex-wrap:wrap">${Object.entries(modes).map(([m, label]) =>
      `<button class="chip ${mode === m ? "on" : ""}" data-action="alert-mode" data-m="${m}" ${m === "push" && !pushSupported() ? "disabled" : ""}>${label}</button>`).join("")}</div>
    <p class="small muted" style="margin:8px 0 0">${help[mode]}</p>`;
}

function syncCard() {
  if (status === undefined) return `<div class="eyebrow">Sync</div><p class="small muted" style="margin:6px 0 0">Checking…</p>`;
  if (status === "unreadable") {
    return `
      <div class="eyebrow">Sync</div>
      <p class="small" style="margin:6px 0 0"><span class="mode-down">Spotter could not read its storage.</span> Close Spotter
        completely (swipe it away in the app switcher) and open it again before you change anything here.</p>`;
  }
  if (status) {
    const line = status.error ? `<span class="mode-down">Not synced: ${esc(status.error)}</span>`
      : status.last ? `Synced ${ago(new Date(status.last)) === "today" ? "today" : ago(new Date(status.last))}, ${new Date(status.last).toLocaleTimeString([], { hour: "2-digit", minute: "2-digit" })}` : "Not synced yet";
    return `
      <div class="eyebrow">Sync</div>
      <p class="small" style="margin:6px 0 2px"><b>${esc(status.repo)}</b></p>
      <p class="small muted" style="margin:0 0 10px">${line}. Encrypted on this device with your passphrase.</p>
      <div class="row"><button class="btn small primary grow" data-action="sync-now">Sync now</button>
        <button class="btn small" data-action="sync-off">Disconnect</button></div>`;
  }
  return `
    <div class="eyebrow">Sync</div>
    <p class="small muted" style="margin:6px 0 10px">Keeps an encrypted copy of your data in a private GitHub repository, and keeps
      devices in step. Only your passphrase can read it: GitHub sees ciphertext.</p>
    <details class="small muted"><summary>How to set it up</summary><ol style="padding-left:18px;margin:6px 0">
      <li>On github.com, create a new <b>private</b> repository, for example <code>spotter-data</code>.</li>
      <li>Under Settings, Developer settings, Personal access tokens, Fine-grained tokens, generate a token with access to
        only that repository and the permission Contents: Read and write.</li>
      <li>Enter both below with a passphrase of at least 12 characters that you will not forget, such as four random
        words. Use the same passphrase on every device; without it the synced data cannot be read.</li>
      <li>Connect the device that holds your data first. A device that connects later takes over its program and settings.</li></ol></details>
    <input class="search" style="margin-top:8px" id="sync-repo" placeholder="owner/repository" autocapitalize="off" autocorrect="off" spellcheck="false">
    <input class="search" style="margin-top:8px" id="sync-token" placeholder="Token (github_pat_…)" autocapitalize="off" autocorrect="off" spellcheck="false">
    <input class="search" style="margin-top:8px" id="sync-pass" type="password" placeholder="Passphrase" autocomplete="current-password">
    <button class="btn primary block" style="margin-top:10px" data-action="sync-connect">Connect</button>`;
}

actions["sync-connect"] = async (_, button) => {
  const [repo, token, passphrase] = ["sync-repo", "sync-token", "sync-pass"].map((id) => document.getElementById(id).value);
  if (!repo.includes("/") || !token || passphrase.length < 12) {
    toast("Fill in owner/repository, the token, and a passphrase of at least 12 characters");
    return "keep";
  }
  Object.assign(button, { disabled: true, textContent: "Connecting…" });
  try {
    await connect({ repo, token, passphrase });
    status = await syncStatus();
    toast(status?.error ? `Connected, but sync failed: ${status.error}` : "Connected and synced");
  } catch (err) {
    toast(err.message);
    Object.assign(button, { disabled: false, textContent: "Connect" });
    return "keep";
  }
};
actions["sync-now"] = async (_, button) => {
  Object.assign(button, { disabled: true, textContent: "Syncing…" });
  await sync();
  status = await syncStatus();
  toast(status?.error ? `Sync failed: ${status.error}` : "Synced");
};
actions["sync-off"] = async () => {
  if (!(await ask("Stop syncing on this device? The data on GitHub and on this device stays.", { ok: "Disconnect" }))) return;
  await disconnect();
  status = null;
};

/** Read Strong exports and weigh-ins (CSV) and Spotter backups (JSON). Imported weigh-ins only
 *  fill dates that have none yet, so importing a file twice changes nothing. */
actions.import = async (_, input) => {
  const parts = [];
  try {
    for (const file of input.files) {
      const text = await file.text();
      const rows = /\.csv$/i.test(file.name) || !text.trimStart().startsWith("{") ? parseCsv(text) : null;
      const kind = rows && csvKind(rows);
      if (rows && !kind) throw new Error(`${file.name} is neither a Strong export nor a weigh-in file with date and kg columns`);
      if (kind === "weights") {
        const weights = weighIns(rows);
        if (!Object.keys(weights).length) throw new Error(`${file.name} holds no weigh-ins (dates must read as 2025-12-21)`);
        await storeWeights({ ...weights, ...state.weights });
        reindex();
        hooks.changed();
        parts.push(plural(Object.keys(weights).length, "weigh-in"));
      } else if (kind === "strong") {
        const { sessions: all, extra } = strongSessions(rows, state.library);
        if (!all.length) throw new Error(`${file.name} holds no Strong workouts`);
        const sessions = all.filter((s) => !state.deleted[s.id]);
        if (extra.length) await addExtra(extra);
        await saveSessions(sessions);
        parts.push(`${plural(sessions.length, "workout")} from Strong${extra.length ? ` (${plural(extra.length, "new exercise")})` : ""}`);
      } else {
        parts.push(await restore(JSON.parse(text)));
      }
    }
    toast(`Imported ${parts.join(", ")}`);
  } catch (err) {
    toast(`Import failed: ${err.message}`);
  }
  input.value = "";
};

async function addExtra(list) {
  const known = new Set(state.program.extra.map((e) => e.id));
  state.program.extra.push(...list.filter((e) => !known.has(e.id)));
  addCustomExercises(list);
  await saveProgram();
}

/** Load a backup: its sessions are added, and its program and settings replace the current ones.
 *  Every part passes a check of its fields, since a backup file may come from anyone. */
async function restore(doc) {
  if (doc?.format !== "spotter-backup") throw new Error("Not a Strong export or Spotter backup");
  const parts = [];
  if (doc.program && await ask("Replace the program on this device with the one in the backup?", { ok: "Replace" })) {
    state.program = cleanProgram(doc.program);
    addCustomExercises(state.program.extra);
    await saveProgram();
    parts.push("program");
  }
  if (doc.settings) {
    state.settings = cleanSettings(doc.settings);
    await saveSettings();
  }
  const weights = { ...cleanWeights(doc.weights) };
  for (const d of Array.isArray(doc.body) ? doc.body : []) {
    if (/^\d{4}-\d\d-\d\d$/.test(d?.date) && Number.isFinite(d.weightKg)) weights[d.date] ??= { kg: d.weightKg, at: 0 };
  }
  if (Object.keys(weights).length) {
    await storeWeights({ ...weights, ...state.weights });
    parts.push(plural(Object.keys(weights).length, "weigh-in"));
  }
  if (doc.deleted) {
    Object.assign(state.deleted, cleanDeleted(doc.deleted));
    await kv.set("deleted", state.deleted);
  }
  const sessions = (Array.isArray(doc.sessions) ? doc.sessions : []).map(cleanSession).filter((s) => s && !state.deleted[s.id]);
  if (sessions.length) await saveSessions(sessions);
  if (sessions.length) parts.push(plural(sessions.length, "workout"));
  return parts.join(" and ") || "nothing new";
}

actions.export = async () => {
  const data = JSON.stringify(backup({ ...state, settings: storedSettings(state.settings) }));
  const name = `spotter-backup-${new Date().toISOString().slice(0, 10)}.json`;
  const file = new File([data], name, { type: "application/json" });
  if (navigator.canShare?.({ files: [file] })) {
    await navigator.share({ files: [file] }).catch(() => {});
  } else {
    const a = Object.assign(document.createElement("a"), { href: URL.createObjectURL(file), download: name });
    a.click();
    setTimeout(() => URL.revokeObjectURL(a.href), 1000);
  }
};

actions.suggest = ({ v }) => {
  state.settings.suggest = v === "on";
  return saveSettings();
};

actions["rest-step"] = ({ key, d }) => {
  state.settings[key] = Math.min(600, Math.max(15, state.settings[key] + 15 * +d));
  return saveSettings();
};
actions["rest-reset"] = ({ key }) => {
  state.settings[key] = DEFAULT_SETTINGS[key];
  return saveSettings();
};

actions["alert-mode"] = async ({ m }) => {
  try {
    await setAlertMode(m);
  } catch (error) {
    toast(error.message);
  }
};

actions.theme = ({ t }) => {
  state.settings.theme = t;
  transition("fade", applyAppearance);
  return saveSettings();
};

actions.accent = ({ a }) => {
  state.settings.accent = a;
  transition("fade", applyAppearance);
  return saveSettings();
};

// Choosing a sound plays it, as a preview.
actions.sound = ({ id }) => {
  state.settings.sound = id;
  if (id !== "off") unlock();
  playSound(id);
  return saveSettings();
};

/** Set the theme and accent color on the root element; the default orange needs no override. */
export function applyAppearance() {
  const { theme, accent } = state.settings;
  const root = document.documentElement;
  if (theme === "dark" || theme === "light") root.dataset.theme = theme;
  else delete root.dataset.theme;
  if (accent !== DEFAULT_SETTINGS.accent && Object.hasOwn(ACCENTS, accent)) {
    root.dataset.accent = accent;
    root.style.setProperty("--accent", ACCENTS[accent]);
  } else {
    delete root.dataset.accent;
    root.style.removeProperty("--accent");
  }
}

actions.wipe = async () => {
  if (!(await ask("Delete all workouts, the program and the settings from this device? Data synced to GitHub stays there.", { ok: "Delete", danger: true }))) return;
  await clearAll();
  Object.assign(state, { program: defaultProgram(), sessions: [], deleted: {}, weights: {}, latestWeight: null, active: null, settings: cleanSettings() });
  reindex();
  applyAppearance();
  status = null;
  toast("All data deleted");
};
