// Redraw an element from new HTML by changing only what differs. Elements that stay keep their
// scroll position, their focus and their running animations, and a changed class or style plays the
// transition that the stylesheet gives it.
//
// Children with a data-key or an id are matched by it. Other children are matched in order, by their
// tag and first class. An element with data-leave animates out before it goes (see leave in motion.js).

import { leave } from "./motion.js";

const keyOf = (node) => (node.nodeType === Node.ELEMENT_NODE ? node.dataset.key || node.id || null : null);
const alike = (a, b) => a.nodeName === b.nodeName && !keyOf(a) && a.classList[0] === b.classList[0];

export function morph(root, html) {
  const next = document.createElement("template");
  next.innerHTML = html;
  morphChildren(root, next.content);
}

function remove(node) {
  if (node.dataset?.leave != null) leave(node);
  else node.remove();
}

function morphChildren(el, next) {
  const wanted = [...next.childNodes];
  const keys = new Set(wanted.map(keyOf).filter(Boolean));
  const keyed = new Map([...el.children].filter(keyOf).map((node) => [keyOf(node), node]));
  let at = el.firstChild;
  for (const want of wanted) {
    if (want.nodeType !== Node.ELEMENT_NODE) {
      if (at?.nodeType === want.nodeType) {
        if (at.data !== want.data) at.data = want.data;
        at = at.nextSibling;
      } else el.insertBefore(want, at);
      continue;
    }
    const key = keyOf(want);
    let have = key ? keyed.get(key) : at;
    if (key) keyed.delete(key);
    else while (have && !(have.nodeType === Node.ELEMENT_NODE && alike(have, want))) have = have.nextSibling;
    if (!have || have.nodeName !== want.nodeName) {
      el.insertBefore(want, at);
      continue;
    }
    // Whatever lies before the match goes, except keyed children that get a place further on.
    for (let node = at; node && node !== have;) {
      const after = node.nextSibling;
      if (!keys.has(keyOf(node))) {
        if (node === at) at = after;
        remove(node);
      }
      node = after;
    }
    if (have === at) at = at.nextSibling;
    else el.insertBefore(have, at);
    morphElement(have, want);
  }
  while (at) {
    const after = at.nextSibling;
    remove(at);
    at = after;
  }
}

function morphElement(el, want) {
  // A chart is drawn anew when its data changes, which plays its animation.
  if (el.matches(".chart-box, .spark")) {
    if (!el.isEqualNode(want)) el.replaceWith(want);
    return;
  }
  for (const { name } of [...el.attributes]) {
    // Whether a <details> is open is up to the user.
    if (!want.hasAttribute(name) && name !== "open") el.removeAttribute(name);
  }
  for (const { name, value } of want.attributes) if (el.getAttribute(name) !== value) el.setAttribute(name, value);
  if (el.nodeName === "INPUT") {
    if (el.type === "checkbox") el.checked = want.checked;
    // A field without a value of its own keeps what is typed in it.
    else if (el.type !== "file" && want.hasAttribute("value") && el !== document.activeElement && el.value !== want.value) el.value = want.value;
  }
  morphChildren(el, want);
}
