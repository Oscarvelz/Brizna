/* 1.5.06 (Oscar: "Añade esta misma fluidez de desplazamiento… sin dañar nada"): the screen-to-screen swipe, same feel as Faro 1.3.124.
 * - Starts anywhere on the screen: cards, charts (svg/canvas), lists, (?) buttons, the header.
 * - Keeps away from what has its own sideways drag: fields, sliders, the reorder handle, Cobros/Clientes swipe rows, Fichero
 *   cards, anything touch-action: none or [data-no-swipe]/[data-swipe-own], a sideways scroller that really overflows, the
 *   float window, and sheets/dialogs portaled out of the shell (native DOM containment, not React's portal bubbling).
 * - The two edge strips are Android's back gesture: a touch that starts there is left to the system.
 * - The page follows the finger live (translate only, one compositor layer per section, no React state while dragging);
 *   it switches past a distance or on a short quick flick (velocity of the last ~90 ms), else springs back.
 * - Vertical scroll is untouched: the host is touch-action: pan-y pinch-zoom, the axis locks after 10 px
 *   (sideways only when |dx| >= 1.3 |dy|, about 37°), and a vertical lock, a scroll (pointercancel) or a second finger ends it.
 * - Reduced motion: no following and no slides; the release switches at once.
 * 1.5.07 (Oscar: "haz que funcione con el ratón"): a mouse drag (primary button only) swipes the same way: same follow,
 *   thresholds, flick and exceptions, plus: no edge strips (no back gesture on a mouse), text that is selectable on purpose
 *   (user-select: text, the Bloc editor) keeps selecting, the native image/link drag ghost never starts, nothing is selected
 *   once the drag locks sideways (any selection made by those first px is cleared, user-select off until release), the
 *   pointer is captured so releasing outside the window still ends it (lost capture / blur = spring back), and the click of
 *   the release is swallowed (0.4 s) like a touch. A vertical lock ends it and leaves the normal mouse text selection alone.
 * Sections holding position: fixed elements (FABs, scrims) are not moved
 * themselves (a moved parent would drag them along); their other children are. */

import { holdReads, setDragging } from "@/lib/calm";
import { arriveTab, onTabSwap, stageTab, unstageTab } from "@/lib/keep-tabs";

export type SwipeDir = 1 | -1; // 1 = next (finger to the left), -1 = previous
export type SwipeKind = "route" | "flip";

const NO_SWIPE =
  "input, textarea, select, [contenteditable]:not([contenteditable='false']), [role='slider'], [data-no-swipe], [data-swipe-own], .bz-swipe, [data-drag-handle], .bz-float, .leaflet-container";
const FIXED = ".fixed, .bz-float, .wx, .wx-flies, [data-fixed]";
export const EDGE_PX = 24;
export const LOCK_PX = 10;
export const LOCK_RATIO = 1.3;
export const FLICK_V = 0.3; // px/ms
export const FLICK_MIN = 18; // px
export const LONG_PRESS_MS = 450;
export function commitDistance(width: number) {
  return Math.round(Math.min(140, Math.max(64, width * 0.2)));
}

export function reducedMotion() {
  return typeof window !== "undefined" && window.matchMedia?.("(prefers-reduced-motion: reduce)").matches === true;
}

export function swipeBlocked(host: HTMLElement, target: Element | null, mouse = false): boolean {
  if (target instanceof Text) target = target.parentElement;
  if (!target || !host.contains(target)) return true;
  if (target.closest(NO_SWIPE)) return true;
  if (mouse && target.closest("[data-note-editor], [data-selectable], option, label[for]")) return true;
  for (let el: Element | null = target; el && el !== host; el = el.parentElement) {
    const cs = getComputedStyle(el);
    if (mouse && (cs.userSelect === "text" || cs.getPropertyValue("-webkit-user-select") === "text")) return true;
    if (cs.touchAction === "none") return true;
    if ((cs.overflowX === "auto" || cs.overflowX === "scroll") && el.scrollWidth > el.clientWidth + 1) return true;
  }
  return false;
}

/** The parts of the page that move: each section of .alive-page, going one level deeper around fixed elements. */
function movers(host: HTMLElement): HTMLElement[] {
  const page = host.querySelector<HTMLElement>(".alive-page");
  if (!page) return [];
  const out: HTMLElement[] = [];
  const walk = (box: Element, depth: number) => {
    for (const child of Array.from(box.children)) {
      if (!(child instanceof HTMLElement) || child.matches(FIXED)) continue;
      if (child.querySelector(FIXED)) {
        if (depth < 4) walk(child, depth + 1);
        continue;
      }
      if (child.hidden || child.offsetParent === null) continue;
      out.push(child);
    }
  };
  walk(page, 0);
  return out;
}

const EASE = "cubic-bezier(.22, 1, .36, 1)";

/* The neighbor beside the page is the REAL screen, not a picture of it (until 1.7.98 it was a clone, and the real one was
 * built after the finger let go: 0.5-1.5 s on a slow phone). lib/keep-tabs.tsx keeps the five tabs built and hands over the
 * one this drag leads to; both follow the finger 1:1, ride out together, and the switch itself only swaps them. */

/** 1.7.96: run fn right after the next frame is painted (an animation started before it is then on the compositor). */
function afterNextPaint(fn: () => void) {
  if (document.visibilityState === "hidden") { fn(); return; } // a hidden page gets no frames: switch at once
  requestAnimationFrame(() => window.setTimeout(fn, 0));
}

function clear(els: HTMLElement[]) {
  for (const el of els) {
    el.style.translate = "";
    el.style.opacity = "";
    el.style.transition = "";
    el.style.willChange = "";
  }
}

/* 1.7.98 (Oscar, on the 1.7.97 he liked): a page landed by DRAGGING arrives STILL. The entrance
 * breath — this function's old 240 ms ride-in plus the panels' staggered sprout/rise animations —
 * is held off for swipe-origin landings only (a kept tab carries its own .is-still class instead): the flag below makes every animation inside the
 * page complete at once (see the html.bz-swipe-land rule in styles.css), so the page lands whole
 * and quiet. A dock tap never sets the flag: its entrances run exactly as before. */
let landTimer = 0;
function markSwipeLanding() {
  const rootEl = document.documentElement;
  rootEl.classList.add("bz-swipe-land");
  if (landTimer) window.clearTimeout(landTimer);
  landTimer = window.setTimeout(() => { rootEl.classList.remove("bz-swipe-land"); landTimer = 0; }, 1000);
}

type Gesture = {
  host: HTMLElement;
  id: number;
  mouse: boolean;
  x: number;
  y: number;
  t: number;
  axis: "x" | "y" | null;
  els: HTMLElement[];
  /** The neighbor on this side of the page, or null when it is not built yet (or this drag flips Estudio). */
  next: { tab: string; dir: SwipeDir; els: HTMLElement[] } | null;
  /** 1.8.01: on a flip drag, the other Estudio/Asesor view staged beside the current one (both ride 1:1). */
  flip: { cur: HTMLElement; inc: HTMLElement } | null;
  /** Finger travel spent on recognising the drag: left out, so the page starts from rest instead of jumping. */
  slop: number;
  width: number;
  samples: { x: number; t: number }[];
  dx: number;
  /** Where the page is now, px from rest. */
  off: number;
  frame: number;
};

type SwipeOpts = {
  canStart: () => boolean;
  kind: () => SwipeKind | null;
  commit: (dir: SwipeDir) => void;
  /** The tab a drag in this direction lands on. */
  neighbor?: (dir: SwipeDir) => string | null;
};

/* One gesture for the whole app, whichever tab's shell is on screen: a finger that lands while a switch is finishing keeps
 * its drag when the next shell takes over, so quick swipes in a row are never lost. */
let live: { host: HTMLElement; opts: SwipeOpts } | null = null;
let g: Gesture | null = null;
let suppressUntil = 0;
/** The switch on its way (riding out, or waiting one frame): runs at once if a new touch arrives. */
let landing: (() => void) | null = null;

function shift(els: HTMLElement[], x: number) {
  const tr = `${x.toFixed(1)}px 0`;
  for (const el of els) el.style.translate = tr;
}

function glide(els: HTMLElement[], x: number, ms: number, ease = EASE) {
  for (const el of els) {
    el.style.transition = `translate ${ms}ms ${ease}`;
    el.style.translate = `${x.toFixed(1)}px 0`;
  }
}

/** Shows the neighbor on the side the page is uncovering (also when the drag turns around past its start). */
function stage(dir: SwipeDir) {
  if (!g || !live || g.next?.dir === dir) return;
  if (g.next) { clear(g.next.els); unstageTab(g.next.tab); g.next = null; }
  if (!live.opts.neighbor || live.opts.kind() !== "route") return;
  const tab = live.opts.neighbor(dir);
  if (!tab) return;
  const header = live.host.querySelector<HTMLElement>(".pod-header");
  const els = stageTab(tab, Boolean(header?.style.transform));
  if (!els) return;
  for (const el of els) { el.style.transition = "none"; el.style.willChange = "translate"; }
  shift(els, dir * g.width);
  g.next = { tab, dir, els };
}

/* 1.8.01 (Oscar: the Estudio <-> Asesor swipe stays, and more fluid): until now the flip dragged the
 * current view into empty space and cut to the other one standing still — the other view is display:none
 * until the switch. Here it is staged beside the current one for the length of the drag (taken out of
 * flow over the current view's exact place, one page wide), both sheets ride the finger 1:1, and the
 * switch at the end only swaps which one is hidden. If the other view is not built yet, the drag keeps
 * the old behaviour (the current view's parts glide out, then the switch). */
function stageFlip(host: HTMLElement) {
  if (!g) return;
  const views = host.querySelectorAll<HTMLElement>("[data-study-view]");
  if (views.length !== 2) return;
  const cur = views[0]!.hidden ? views[1]! : views[0]!;
  const inc = views[0]!.hidden ? views[0]! : views[1]!;
  if (cur.hidden || !inc.hidden) return;
  inc.hidden = false;
  inc.style.position = "absolute";
  inc.style.top = `${cur.offsetTop}px`;
  inc.style.left = `${cur.offsetLeft}px`;
  inc.style.width = `${cur.offsetWidth}px`;
  inc.style.margin = "0";
  inc.style.transition = "none";
  inc.style.willChange = "translate";
  // Parked one page to the right until the first drag frame places it on the side the finger uncovers:
  // an unstaged sheet sitting over the current view would flash the other view on every touch.
  inc.style.translate = `${cur.offsetWidth}px 0px`;
  g.flip = { cur, inc };
  g.els = [cur];
}

/** Puts a staged flip view back: into the flow at rest when the switch landed, hidden again when it did not. */
function settleFlip(pair: { cur: HTMLElement; inc: HTMLElement }, committed: boolean) {
  const { inc } = pair;
  clear([inc]);
  inc.style.position = "";
  inc.style.top = "";
  inc.style.left = "";
  inc.style.width = "";
  inc.style.margin = "";
  if (!committed) inc.hidden = true;
}

function paint() {
  if (!g) return;
  g.frame = 0;
  const off = Math.max(-g.width, Math.min(g.width, g.dx - g.slop));
  if (off) stage(off < 0 ? 1 : -1);
  g.off = off;
  // 1.7.97 (Oscar, watching Facebook's transitions): NO FADE anywhere in the switch: translate only, solid the whole way.
  shift(g.els, off);
  if (g.next) shift(g.next.els, off + g.next.dir * g.width);
  if (g.flip) shift([g.flip.inc], off + (off < 0 ? g.width : -g.width));
}

function springBack(els: HTMLElement[], next: Gesture["next"], width: number, flip?: Gesture["flip"], flipSide = 1) {
  glide(els, 0, 200);
  if (next) glide(next.els, next.dir * width, 200);
  if (flip) glide([flip.inc], flipSide * width, 200);
  let done = false;
  const settle = () => {
    if (done) return;
    done = true;
    if (landing === settle) landing = null;
    clear(els);
    if (next) { clear(next.els); unstageTab(next.tab); }
    if (flip) settleFlip(flip, false);
  };
  landing = settle;
  window.setTimeout(settle, 220);
}

function end() {
  if (!g) return;
  window.removeEventListener("pointermove", onMove, true);
  window.removeEventListener("pointerup", onUp, true);
  window.removeEventListener("pointercancel", onCancel, true);
  g.host.removeEventListener("lostpointercapture", onCancel, true);
  window.removeEventListener("blur", onBlur);
  if (g.mouse && g.axis === "x") {
    g.host.style.userSelect = "";
    g.host.style.cursor = "";
    try { if (g.host.hasPointerCapture(g.id)) g.host.releasePointerCapture(g.id); } catch { /* already gone */ }
  }
  if (g.frame) cancelAnimationFrame(g.frame);
  if (g.axis === "x") { setDragging(false); holdReads(300); } // the ride home or to the next tab
  g = null;
}

/** The drag ends without a switch: everything goes back where it was. */
function giveUp() {
  if (!g) return;
  const { els, next, width, axis, flip, off } = g;
  end();
  if (axis !== "x") {
    // A flip staged at finger-down must never be left standing by a tap or a vertical scroll.
    if (flip) settleFlip(flip, false);
    return;
  }
  suppressUntil = performance.now() + 400;
  if (els.length) springBack(els, next, width, flip, off < 0 ? 1 : -1);
  else if (flip) settleFlip(flip, false);
}

const onBlur = () => giveUp();

function onDown(e: PointerEvent) {
  // A switch still riding out lands now, so this press starts on a settled screen.
  landing?.();
  if (!live) return;
  const { host, opts } = live;
  const mouse = e.pointerType === "mouse";
  if (mouse && (e.button !== 0 || e.ctrlKey || e.metaKey || e.shiftKey || e.altKey)) return; // right/middle/modified: not a swipe
  if (g) {
    const second = !mouse && !g.mouse;
    giveUp();
    if (second) return; // a second finger: pinch, never a swipe. A mouse has one pointer: its last release was missed, start fresh
    landing?.();
  }
  if (!e.isPrimary || !opts.canStart()) return;
  if (!mouse && (e.clientX < EDGE_PX || e.clientX > window.innerWidth - EDGE_PX)) return;
  if (swipeBlocked(host, e.target as Element, mouse)) return;
  g = { id: e.pointerId, host, mouse, x: e.clientX, y: e.clientY, t: e.timeStamp, axis: null, els: [], next: null, flip: null, slop: 0, off: 0, width: host.clientWidth || window.innerWidth, samples: [{ x: e.clientX, t: e.timeStamp }], dx: 0, frame: 0 };
  // 1.8.02: on Estudio, stage the other view NOW, at finger-down: its layout and first paint are paid
  // in the dead time before the drag locks, not in the drag's first frames. Paid at lock time (1.8.01),
  // that cost made the sheet arrive late and catch up in steps — the rigidity Oscar reported.
  if (live?.opts.kind() === "flip" && !reducedMotion()) stageFlip(host);
  window.addEventListener("pointermove", onMove, true);
  window.addEventListener("pointerup", onUp, true);
  window.addEventListener("pointercancel", onCancel, true);
  if (mouse) window.addEventListener("blur", onBlur);
}

function onMove(e: PointerEvent) {
  if (!g || e.pointerId !== g.id) return;
  if (g.mouse && (e.buttons & 1) === 0) { giveUp(); return; } // the button was let go where we could not see it
  const dx = e.clientX - g.x;
  const dy = e.clientY - g.y;
  if (!g.axis) {
    if (Math.abs(dx) < LOCK_PX && Math.abs(dy) < LOCK_PX) return;
    // A long press first is text selection or a menu, not a swipe.
    if (!live || e.timeStamp - g.t > LONG_PRESS_MS || Math.abs(dx) < Math.abs(dy) * LOCK_RATIO || !live.opts.kind()) { if (g.flip) settleFlip(g.flip, false); end(); return; }
    g.axis = "x";
    setDragging(true);
    g.host = live.host; // the shell may have changed under a finger that landed during a switch
    g.slop = Math.sign(dx) * Math.min(Math.abs(dx), LOCK_PX);
    if (!reducedMotion()) {
      if (live?.opts.kind() === "flip") stageFlip(g.host);
      if (!g.flip) g.els = movers(g.host);
      for (const el of g.els) { el.style.transition = "none"; el.style.willChange = "translate"; }
      stage(dx < 0 ? 1 : -1);
    }
    if (g.mouse) {
      // After movers() read the layout: an inline style on the host only (a class on <html> re-matched every rule and cost
      // a 30-95 ms frame right at the lock, which also ate the flick).
      g.host.style.userSelect = "none";
      g.host.style.cursor = "grabbing";
      window.getSelection()?.removeAllRanges();
      try { g.host.setPointerCapture(g.id); g.host.addEventListener("lostpointercapture", onCancel, true); } catch { /* pointer gone */ }
    }
  }
  if (g.mouse) e.preventDefault();
  g.dx = dx;
  g.samples.push({ x: e.clientX, t: e.timeStamp });
  while (g.samples.length > 2 && e.timeStamp - g.samples[1]!.t > 90) g.samples.shift();
  if (g.els.length && !g.frame) g.frame = requestAnimationFrame(paint);
}

function onCancel(e: PointerEvent) {
  if (g && e.pointerId === g.id) giveUp();
}

function onUp(e: PointerEvent) {
  if (!g || e.pointerId !== g.id) return;
  if (g.axis !== "x" || !live) { if (g.flip) settleFlip(g.flip, false); end(); return; }
  const st = g;
  const { opts } = live;
  const dx = e.clientX - st.x;
  // Speed over the last ~90 ms of movement; a finger that stopped before lifting (>80 ms still) is no flick.
  const first = st.samples[0]!;
  const last = st.samples[st.samples.length - 1]!;
  const v = e.timeStamp - last.t > 80 ? 0 : (last.x - first.x) / Math.max(8, last.t - first.t);
  const flick = Math.abs(v) >= FLICK_V && Math.abs(dx) >= FLICK_MIN && Math.sign(v) === Math.sign(dx);
  const far = Math.abs(dx) >= commitDistance(st.width) && !(Math.sign(v) === -Math.sign(dx) && Math.abs(v) > 0.3);
  const kind = opts.kind();
  if ((!flick && !far) || !kind) { giveUp(); return; }
  const dir: SwipeDir = dx < 0 ? 1 : -1;
  if (st.frame) { cancelAnimationFrame(st.frame); paint(); } // the last move is on screen before the page rides out from it
  end();
  suppressUntil = performance.now() + 400; // the release of a sideways drag is never a tap on what was under the finger
  const { els, next, width } = st;
  if (!els.length) { opts.commit(dir); return; } // reduced motion (or an empty page): switch at once

  if (kind === "flip") {
    const flip = st.flip;
    if (flip) {
      // 1.8.01: both sheets ride the rest of the way together at the finger's speed, and the switch
      // lands when the incoming view is already at rest — it only swaps which view is hidden.
      // 1.8.02: the swap waits for the glide's own end (transitionend), not a fixed timer — under load
      // the timer fired while the sheets were still travelling, so the page changed first and the
      // sheets snapped after it. The timer remains as a fallback, never as the trigger.
      const left = width - Math.abs(st.off);
      const ms = Math.round(Math.min(170, Math.max(80, left / Math.max(1.8, Math.abs(v)))));
      glide(els, -dir * width, ms);
      glide([flip.inc], 0, ms);
      let landed = false;
      const land = () => {
        if (landed) return;
        landed = true;
        flip.cur.removeEventListener("transitionend", onEnd);
        opts.commit(dir);
        clear(els);
        settleFlip(flip, true);
        markSwipeLanding();
      };
      const onEnd = (ev: TransitionEvent) => { if (ev.propertyName === "translate") land(); };
      flip.cur.addEventListener("transitionend", onEnd);
      window.setTimeout(land, ms + 90);
      return;
    }
    glide(els, st.off - dir * Math.max(60, width * 0.18), 120, "cubic-bezier(.4, 0, 1, 1)");
    window.setTimeout(() => {
      opts.commit(dir);
      requestAnimationFrame(() => requestAnimationFrame(() => { clear(els); markSwipeLanding(); }));
    }, 120);
    return;
  }

  const beside = next && next.dir === dir ? next : null;
  if (next && !beside) { clear(next.els); unstageTab(next.tab); }
  // Both sheets ride the rest of the way together, at the finger's own speed: a quick flick lands quickly.
  const left = beside ? width - Math.abs(st.off) : Math.max(60, width * 0.18);
  const ms = beside ? Math.round(Math.min(170, Math.max(80, left / Math.max(1.8, Math.abs(v))))) : 110;
  glide(els, beside ? -dir * width : st.off - dir * left, ms);
  if (beside) { glide(beside.els, 0, ms); arriveTab(beside.tab); }
  else markSwipeLanding();

  // In the frame the next tab takes the screen, both lose the drag's styles.
  const cancelSwap = onTabSwap(() => { clear(els); if (beside) clear(beside.els); });
  let gone = false;
  const land = () => {
    if (gone) return;
    gone = true;
    if (landing === land) landing = null;
    opts.commit(dir);
    // If something kept the old screen (a note being written asks first), it comes back.
    window.setTimeout(() => {
      if (!els[0]!.isConnected || !els[0]!.style.translate) return;
      cancelSwap();
      springBack(els, beside, width);
    }, 900);
  };
  landing = land;
  // With the neighbor in place the switch waits for the ride: it then only swaps two identical pictures. Without it, the
  // switch runs right after one painted frame (the exit keeps moving on the compositor while the screen is built).
  if (beside) window.setTimeout(land, ms + 10);
  else afterNextPaint(land);
}

// A mouse press on an image or a link would start the browser's own drag (a ghost) a few px in: never while ours may run.
const onDragStart = (e: DragEvent) => {
  if (g?.mouse) e.preventDefault();
};
// Once the drag is sideways, no text gets selected (the class sets user-select: none; this catches what starts anyway).
const onSelectStart = (e: Event) => {
  if (g?.mouse && g.axis === "x") e.preventDefault();
};
const onClick = (e: MouseEvent) => {
  if (performance.now() < suppressUntil) {
    suppressUntil = 0;
    e.preventDefault();
    e.stopPropagation();
  }
};

/** Wires the swipe onto the shell column on screen. commit() does the switch. */
export function installPageSwipe(host: HTMLElement, opts: SwipeOpts): () => void {
  const mine = { host, opts };
  live = mine;
  host.addEventListener("pointerdown", onDown, true);
  host.addEventListener("click", onClick, true);
  host.addEventListener("dragstart", onDragStart, true);
  document.addEventListener("selectstart", onSelectStart, true);
  return () => {
    if (g?.host === host && g.axis === "x") {
      const { els, next, flip } = g;
      end();
      clear(els);
      if (next) { clear(next.els); unstageTab(next.tab); }
      if (flip) settleFlip(flip, false);
    }
    if (live === mine) live = null;
    host.removeEventListener("pointerdown", onDown, true);
    host.removeEventListener("click", onClick, true);
    host.removeEventListener("dragstart", onDragStart, true);
    document.removeEventListener("selectstart", onSelectStart, true);
  };
}
