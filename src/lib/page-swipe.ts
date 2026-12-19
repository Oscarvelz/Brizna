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

export type SwipeDir = 1 | -1; // 1 = next (finger to the left), -1 = previous
export type SwipeKind = "route" | "flip";

const NO_SWIPE =
  "input, textarea, select, [contenteditable]:not([contenteditable='false']), [role='slider'], [data-no-swipe], [data-swipe-own], .bz-swipe, [data-drag-handle], .bz-float, .leaflet-container";
const FIXED = ".fixed, .bz-float, .wx, .wx-flies, [data-fixed]";
export const EDGE_PX = 24;
export const LOCK_PX = 10;
export const LOCK_RATIO = 1.3;
export const FLICK_V = 0.45; // px/ms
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
let pending: { dir: SwipeDir; at: number; off: number; bridge: boolean } | null = null;

/* 1.5.59 — the integrated sheet (Oscar, three rounds of screenshots of the same defect: the page
 * dragged aside, a black strip beside it, the next page arriving only later). The strip is empty
 * because the neighbor screen does not exist until the finger lets go and the router mounts it.
 * The bridge: every time a tab screen is LEFT by a committed swipe, a faithful clone of it is kept
 * in a small vault. On the next drag toward that tab, the clone is staged beside the live page and
 * follows the same offset, so the strip is the neighbor itself, moving as one sheet. At release
 * the clone glides the rest of the way on the compositor — it keeps moving even while the main
 * thread is busy mounting the real screen underneath — and once the real screen has painted, a
 * hard cut hands over to it (1.7.97: the handover was a 100 ms crossfade until Oscar's phone
 * showed it as two screens ghosting; there is no fade anywhere in the switch now). The follow,
 * the lock, the thresholds and the exit are exactly as they were; this only fills the strip and
 * covers the mount. A tab never visited in this session has no clone yet and enters the 1.5.58
 * way. */
const SNAP_MAX_AGE = 5 * 60_000;
const vault = new Map<string, { node: HTMLElement; at: number }>();
/* 1.7.97: when the current screen was mounted (stamped by playPendingSlide on every route
 * change). A snapshot taken while the screen is still mounting its second beat would keep a
 * PARTIAL clone in the vault, and the bridge would later stage that half-built screen over the
 * real one (Oscar's phone screenshots, 2026-12-18: a Hoy clone with only the first-beat cards).
 * snapshotPage refuses while the screen is younger than SNAP_MIN_AGE and keeps the older clone. */
const SNAP_MIN_AGE = 600;
let routeStamp = { key: "", at: 0 };
let bridge: { wrap: HTMLElement; mounted: boolean; glided: boolean; done: boolean; land?: () => void } | null = null;

function routeKey(): string {
  const h = window.location.hash.replace(/^#\/?/, "").split("/")[0];
  return h || "hoy";
}

/** Keep a faithful, inert clone of the screen being left. Ids are stripped (the real screen's code
 * must never find the clone) and the drag's inline transforms are stripped (it must stage at rest).
 * 1.7.97: called from the release handler BEFORE the exit styles are applied, so the clone is the
 * settled screen the user was reading, never the screen mid-exit; and refused while the screen is
 * still mounting (see SNAP_MIN_AGE), so a rushed pass-through cannot poison the vault. */
function snapshotPage(host: HTMLElement) {
  if (routeStamp.key === routeKey() && Date.now() - routeStamp.at < SNAP_MIN_AGE) return;
  const page = host.querySelector<HTMLElement>(".alive-page");
  if (!page) return;
  const clone = page.cloneNode(true) as HTMLElement;
  clone.removeAttribute("id");
  clone.querySelectorAll("[id]").forEach((n) => n.removeAttribute("id"));
  clone.querySelectorAll<HTMLElement>("[style]").forEach((n) => {
    n.style.removeProperty("translate");
    n.style.removeProperty("opacity");
    n.style.removeProperty("transition");
    n.style.removeProperty("will-change");
  });
  vault.set(routeKey(), { node: clone, at: Date.now() });
  while (vault.size > 4) {
    const oldest = vault.keys().next().value;
    if (oldest === undefined) break;
    vault.delete(oldest);
  }
}

/** Stage the neighbor's clone in a fixed slab clipped to the main column, ready to follow the drag. */
function stageSlab(host: HTMLElement, key: string): HTMLElement | null {
  const hit = vault.get(key);
  if (!hit || Date.now() - hit.at > SNAP_MAX_AGE) return null;
  const main = host.querySelector<HTMLElement>("main");
  if (!main) return null;
  const r = main.getBoundingClientRect();
  const wrap = document.createElement("div");
  wrap.setAttribute("aria-hidden", "true");
  // 1.7.97: the sheet is SOLID. The clone's own background is transparent (the app paints its
  // backdrop outside .alive-page), so a staged clone used to let the live screen show through its
  // translucent cards: two screens ghosting over each other whenever the handover ran long on a
  // slow phone. Painting the wrap with the body's background makes the clone read as the screen
  // itself, never as a veil over another one.
  const bg = getComputedStyle(document.body).backgroundColor;
  wrap.style.cssText = `position:fixed;left:${r.left.toFixed(1)}px;top:${r.top.toFixed(1)}px;width:${r.width.toFixed(1)}px;height:${r.height.toFixed(1)}px;overflow:hidden;pointer-events:none;z-index:20;background:${bg};`;
  wrap.appendChild(hit.node);
  document.body.appendChild(wrap);
  return wrap;
}

/* 1.7.97: the handover is a HARD CUT, not a crossfade. The clone is a faithful, solid sheet of
 * the screen beneath it (same background, taken at rest), and by the time it lifts the real
 * screen has painted complete under it, so cutting straight from one to the other shows nothing.
 * The old 100 ms crossfade was the ghost in Oscar's screenshots: two screens half-visible at
 * once, stretched over a slow phone's long mount. */
function removeSlab(wrap: HTMLElement) {
  wrap.remove();
}

function finishBridge() {
  if (!bridge || bridge.done || !bridge.mounted || !bridge.glided) return;
  bridge.done = true;
  const wrap = bridge.wrap;
  bridge = null;
  removeSlab(wrap);
}

function dropBridge() {
  if (!bridge) return;
  bridge.done = true;
  bridge.wrap.remove();
  bridge = null;
}

/** The clone rides the rest of the sweep on the compositor while the real screen mounts beneath it.
 * 1.5.61 (Oscar: "Estás muy cerca, pero aún le falta. Se pega un poquito… Quiero que se sienta como
 * que vuela"): the 1.5.60 landing slowed the glide with timers — but timers starve during the
 * mount's long task, so on his phone the glide still ended on schedule and the sheet stood frozen
 * until the thread freed. This landing depends on no timers: the glide is long (520 ms) with a
 * creeping ease-out tail, so the sheet is still moving whenever the mount lands; and the moment
 * the real screen signals, the landing measures the distance left — a short hop: it settles at
 * once and the hard cut hands over; a long way: it speeds up just enough to arrive in ~90 ms.
 * There is no state in which the sheet waits standing still. (The 100 ms crossfade from 1.5.60
 * was removed in 1.7.97: the handover is a cut now.) */
function glideSlab(wrap: HTMLElement) {
  bridge = { wrap, mounted: false, glided: false, done: false };
  const anim = wrap.animate(
    [{ translate: wrap.style.translate || "0px 0" }, { translate: "0px 0" }],
    { duration: 520, easing: EASE, fill: "forwards" },
  );
  const mark = () => { if (bridge && bridge.wrap === wrap) { bridge.glided = true; finishBridge(); } };
  if (anim.finished) anim.finished.then(mark, mark);
  else window.setTimeout(mark, 600);
  const startOff = parseFloat(wrap.style.translate) || 0;
  const baseX = wrap.getBoundingClientRect().x - startOff;
  bridge.land = () => {
    if (!bridge || bridge.wrap !== wrap || bridge.done) return;
    const dist = Math.abs(wrap.getBoundingClientRect().x - baseX);
    if (dist <= 34) {
      bridge.glided = true;
      anim.cancel();
      wrap.style.translate = "0px 0";
      finishBridge();
    } else {
      anim.playbackRate = Math.min(4, Math.max(1.6, dist / 90));
    }
  };
  window.setTimeout(() => {
    if (bridge && bridge.wrap === wrap && !bridge.done) {
      bridge.done = true;
      bridge = null;
      anim.cancel();
      wrap.style.translate = "0px 0";
      removeSlab(wrap);
    }
  }, 1200);
}

/** 1.7.96: run fn right after the next frame is painted (an animation started before it is then on the compositor). */
function afterNextPaint(fn: () => void) {
  if (document.visibilityState === "hidden") { fn(); return; } // a hidden page gets no frames: switch at once
  requestAnimationFrame(() => window.setTimeout(fn, 0));
}

function clear(els: HTMLElement[]) {
  for (const el of els) {
    el.getAnimations?.().forEach((a) => { if ((a as CSSAnimation).animationName === undefined) a.cancel(); });
    el.style.translate = "";
    el.style.opacity = "";
    el.style.transition = "";
    el.style.willChange = "";
  }
}

/** The new screen (or the other Estudio view) slides in from the side the finger went to.
 * 1.5.58 (Oscar, with screenshots): the entrance used to start almost in place — 44 px out, at
 * 0.35 opacity — so at release the motion stopped, the new page faded in where it stood, and the
 * strip the finger had vacated sat empty for a beat: the "gap" after letting go. The entrance now
 * CONTINUES the sweep the finger began: the new screen starts at the distance the strip still had
 * to travel (page width minus the release offset the drag had already covered) and rides it in
 * nearly solid, like the second half of one sheet. Only this start geometry changed — the follow,
 * the lock, the thresholds and the exit are exactly as they were. */
/* 1.7.98 (Oscar, on the 1.7.97 he liked): a page landed by DRAGGING arrives STILL. The entrance
 * breath — this function's old 240 ms ride-in plus the panels' staggered sprout/rise animations —
 * is held off for swipe-origin landings only: the flag below makes every animation inside the
 * page complete at once (see the html.bz-swipe-land rule in styles.css), so the page lands whole
 * and quiet. A dock tap never sets the flag: its entrances run exactly as before. */
let landTimer = 0;
function markSwipeLanding() {
  const rootEl = document.documentElement;
  rootEl.classList.add("bz-swipe-land");
  if (landTimer) window.clearTimeout(landTimer);
  landTimer = window.setTimeout(() => { rootEl.classList.remove("bz-swipe-land"); landTimer = 0; }, 1000);
}

export function playPendingSlide(host: HTMLElement | null) {
  // 1.7.97: stamp every route change, so snapshotPage can refuse a screen still mounting.
  const key = routeKey();
  if (routeStamp.key !== key) routeStamp = { key, at: Date.now() };
  const p = pending;
  if (!p || !host) {
    // 1.7.97: a route change with no swipe behind it (a tap on the dock) must not leave a bridge
    // clone standing over the new screen: land it now, the hard cut takes it away.
    if (bridge && !bridge.done) { bridge.mounted = true; bridge.glided = true; finishBridge(); }
    return;
  }
  pending = null;
  // 1.7.98: this landing came from a drag — hold the entrance breath (see markSwipeLanding).
  markSwipeLanding();
  if (p.bridge) {
    // The real screen has painted under the bridge clone. Signal once it is really in — the
    // screens' second beat (the folds and sections that mount ~200 ms in, and far later on a
    // slow phone) should be in before the clone hands over, or their pop lands after the reveal.
    // 1.7.97: the cover now lasts at least ~450 ms from the release (it was a flat 150 ms after
    // first paint, which on Oscar's phone revealed a half-built screen under the clone). Trigger
    // the landing (which measures the distance left and settles or hurries), and do not slide
    // the real screen too.
    const b = bridge;
    const wait = Math.max(150, 450 - (Date.now() - p.at));
    requestAnimationFrame(() => requestAnimationFrame(() => window.setTimeout(() => {
      if (bridge && bridge === b) { bridge.mounted = true; bridge.land?.(); finishBridge(); }
    }, wait)));
    return;
  }
  // 1.7.98: no ride-in. The new screen simply IS there, whole and still (until 1.7.97 this
  // animated the movers in over 240 ms from the distance the exit had left — the whole-page half
  // of the breath Oscar asked out of the drag path; markSwipeLanding above holds the panels'
  // own entrance animations for the same landing).
}

type Gesture = {
  id: number;
  mouse: boolean;
  x: number;
  y: number;
  t: number;
  axis: "x" | "y" | null;
  els: HTMLElement[];
  slab: { wrap: HTMLElement; dir: SwipeDir } | null;
  width: number;
  samples: { x: number; t: number }[];
  dx: number;
  frame: number;
};

/** Wires the swipe onto the shell column. commit() does the switch and says which kind it was (null = nothing to switch). */
export function installPageSwipe(
  host: HTMLElement,
  opts: { canStart: () => boolean; kind: () => SwipeKind | null; commit: (dir: SwipeDir) => void; neighbor?: (dir: SwipeDir) => string | null },
): () => void {
  let g: Gesture | null = null;
  let suppressUntil = 0;
  let deferredStep: (() => void) | null = null;

  const paint = () => {
    if (!g) return;
    g.frame = 0;
    const L = Math.max(160, g.width * 0.6);
    const off = Math.sign(g.dx) * L * Math.tanh(Math.abs(g.dx) / L);
    const tr = `${off.toFixed(1)}px 0`;
    // 1.7.97 (Oscar, watching Facebook's transitions): NO FADE anywhere in the switch. The page
    // used to fade a little as it followed the finger, out to invisible at release, and the new
    // screen faded in from 0.85 — on his phone those partial opacities read as screens ghosting
    // over each other. The switch is translate only now, solid the whole way, like Facebook's.
    for (const el of g.els) {
      el.style.translate = tr;
    }
    if (g.slab) g.slab.wrap.style.translate = `${(off + g.slab.dir * g.width).toFixed(1)}px 0`;
  };

  /** The staged clone leaves the way it came when the gesture does not commit. */
  const springSlab = (slab: { wrap: HTMLElement; dir: SwipeDir } | null, width: number) => {
    if (!slab) return;
    slab.wrap.style.transition = `translate .22s ${EASE}`;
    slab.wrap.style.translate = `${slab.dir * width}px 0`;
    window.setTimeout(() => slab.wrap.remove(), 260);
  };

  const springBack = (els: HTMLElement[]) => {
    for (const el of els) {
      el.style.transition = `translate .22s ${EASE}`;
      el.style.translate = "0px 0";
    }
    window.setTimeout(() => clear(els), 260);
  };

  const end = () => {
    window.removeEventListener("pointermove", onMove, true);
    window.removeEventListener("pointerup", onUp, true);
    window.removeEventListener("pointercancel", onCancel, true);
    host.removeEventListener("lostpointercapture", onCancel, true);
    window.removeEventListener("blur", onBlur);
    if (g?.mouse && g.axis === "x") {
      host.style.userSelect = "";
      host.style.cursor = "";
      try { if (host.hasPointerCapture(g.id)) host.releasePointerCapture(g.id); } catch { /* already gone */ }
    }
    if (g?.frame) cancelAnimationFrame(g.frame);
    g = null;
  };

  const onBlur = () => {
    if (!g) return;
    const els = g.els;
    const slab = g.slab;
    const width = g.width;
    const was = g.axis === "x";
    end();
    if (was) suppressUntil = performance.now() + 400;
    if (els.length) springBack(els);
    if (was) springSlab(slab, width);
    else slab?.wrap.remove();
  };

  // A mouse press on an image or a link would start the browser's own drag (a ghost) a few px in: never while ours may run.
  const onDragStart = (e: DragEvent) => {
    if (g?.mouse) e.preventDefault();
  };
  // Once the drag is sideways, no text gets selected (the class sets user-select: none; this catches what starts anyway).
  const onSelectStart = (e: Event) => {
    if (g?.mouse && g.axis === "x") e.preventDefault();
  };

  const onDown = (e: PointerEvent) => {
    // 1.7.97: a press inside the one-frame deferral window runs the pending switch first, so
    // the new gesture starts on the new screen and the switch never lands mid-gesture.
    if (deferredStep) deferredStep();
    const mouse = e.pointerType === "mouse";
    if (mouse && (e.button !== 0 || e.ctrlKey || e.metaKey || e.shiftKey || e.altKey)) return; // right/middle/modified: not a swipe
    if (g && (mouse || g.mouse)) { // a mouse has one pointer: a new press means the last release was missed; drop it, start fresh
      const els = g.axis === "x" ? g.els : [];
      const slab = g.axis === "x" ? g.slab : null;
      const width = g.width;
      end();
      if (els.length) springBack(els);
      springSlab(slab, width);
    }
    if (g) { // a second finger: pinch, never a swipe
      const els = g.axis === "x" ? g.els : [];
      const slab = g.axis === "x" ? g.slab : null;
      const width = g.width;
      end();
      if (els.length) springBack(els);
      springSlab(slab, width);
      return;
    }
    dropBridge(); // a fresh press supersedes a bridge still handing over
    if (!e.isPrimary || !opts.canStart()) return;
    if (!mouse && (e.clientX < EDGE_PX || e.clientX > window.innerWidth - EDGE_PX)) return;
    if (swipeBlocked(host, e.target as Element, mouse)) return;
    const main = host.querySelector<HTMLElement>("main");
    g = { id: e.pointerId, mouse, x: e.clientX, y: e.clientY, t: e.timeStamp, axis: null, els: [], slab: null, width: main?.clientWidth || window.innerWidth, samples: [{ x: e.clientX, t: e.timeStamp }], dx: 0, frame: 0 };
    window.addEventListener("pointermove", onMove, true);
    window.addEventListener("pointerup", onUp, true);
    window.addEventListener("pointercancel", onCancel, true);
    if (mouse) window.addEventListener("blur", onBlur);
  };

  const onMove = (e: PointerEvent) => {
    if (!g || e.pointerId !== g.id) return;
    if (g.mouse && (e.buttons & 1) === 0) { onCancel(e); return; } // the button was let go where we could not see it
    const dx = e.clientX - g.x;
    const dy = e.clientY - g.y;
    if (!g.axis) {
      if (Math.abs(dx) < LOCK_PX && Math.abs(dy) < LOCK_PX) return;
      // A long press first is text selection or a menu, not a swipe.
      if (e.timeStamp - g.t > LONG_PRESS_MS || Math.abs(dx) < Math.abs(dy) * LOCK_RATIO || !opts.kind()) { end(); return; }
      g.axis = "x";
      if (!reducedMotion()) {
        g.els = movers(host);
        for (const el of g.els) { el.style.transition = "none"; el.style.willChange = "translate"; }
        // 1.5.59: stage the neighbor's clone beside the page, if this drag is a tab switch and a
        // faithful clone of that tab is in the vault. From here it follows the same offset.
        if (opts.kind() === "route" && opts.neighbor) {
          const dir: SwipeDir = dx < 0 ? 1 : -1;
          const key = opts.neighbor(dir);
          if (key) {
            const wrap = stageSlab(host, key);
            if (wrap) g.slab = { wrap, dir };
          }
        }
      }
      if (g.mouse) {
        // After movers() read the layout: an inline style on the host only (a class on <html> re-matched every rule and cost
        // a 30-95 ms frame right at the lock, which also ate the flick).
        host.style.userSelect = "none";
        host.style.cursor = "grabbing";
        window.getSelection()?.removeAllRanges();
        try { host.setPointerCapture(g.id); host.addEventListener("lostpointercapture", onCancel, true); } catch { /* pointer gone */ }
      }
    }
    if (g.mouse) e.preventDefault();
    g.dx = dx;
    g.samples.push({ x: e.clientX, t: e.timeStamp });
    while (g.samples.length > 2 && e.timeStamp - g.samples[1]!.t > 90) g.samples.shift();
    if (g.els.length && !g.frame) g.frame = requestAnimationFrame(paint);
  };

  const onCancel = (e: PointerEvent) => {
    if (!g || e.pointerId !== g.id) return;
    const els = g.els;
    const slab = g.slab;
    const width = g.width;
    if (g.axis === "x") suppressUntil = performance.now() + 400;
    end();
    if (els.length) springBack(els);
    springSlab(slab, width);
  };

  const onUp = (e: PointerEvent) => {
    if (!g || e.pointerId !== g.id) return;
    const st = g;
    end();
    if (st.axis !== "x") return;
    suppressUntil = performance.now() + 400; // the release of a sideways drag is never a tap on what was under the finger
    const dx = e.clientX - st.x;
    // Speed over the last ~90 ms of movement; a finger that stopped before lifting (>80 ms still) is no flick.
    const first = st.samples[0]!;
    const last = st.samples[st.samples.length - 1]!;
    const v = e.timeStamp - last.t > 80 ? 0 : (last.x - first.x) / Math.max(8, last.t - first.t);
    const flick = Math.abs(v) >= FLICK_V && Math.abs(dx) >= FLICK_MIN && Math.sign(v) === Math.sign(dx);
    const far = Math.abs(dx) >= commitDistance(st.width) && !(Math.sign(v) === -Math.sign(dx) && Math.abs(v) > 0.3);
    if (!flick && !far) { if (st.els.length) springBack(st.els); springSlab(st.slab, st.width); return; }
    const dir: SwipeDir = dx < 0 ? 1 : -1;
    const kind = opts.kind();
    const els = st.els;
    if (!kind) { if (els.length) springBack(els); springSlab(st.slab, st.width); return; }
    if (!els.length) { // reduced motion: switch at once
      if (kind === "route") snapshotPage(host);
      opts.commit(dir);
      return;
    }
    // 1.5.59: keep the staged neighbor only if it matches the committed direction (a drag that
    // reversed past center staged the wrong side: drop that clone, the 1.5.58 entrance covers it).
    const slab = st.slab && st.slab.dir === dir ? st.slab : null;
    if (st.slab && !slab) st.slab.wrap.remove();
    // 1.7.97: the vault clone of the screen being left is taken NOW, at rest, before the exit
    // styles below are applied to it (1.7.96 took it inside the deferred step, after the exit
    // had started and possibly while the screen was still mounting: the bridge later staged
    // that state over the real screen).
    if (kind === "route") snapshotPage(host);
    // The page leaves the way the finger went; a new screen is switched to at once, the other Estudio view after the exit.
    const now = parseFloat(els[0]!.style.translate) || 0;
    const out = `${(now - dir * Math.max(60, st.width * 0.18)).toFixed(1)}px 0`;
    for (const el of els) {
      // 1.7.97: the exit is translate only — the page leaves SOLID (it used to also fade to
      // opacity 0, the veil in Oscar's screenshots).
      el.style.transition = "translate .12s cubic-bezier(.4, 0, 1, 1)";
      el.style.translate = out;
    }
    pending = { dir, at: Date.now(), off: now, bridge: !!slab };
    if (kind === "route") {
      if (slab) glideSlab(slab.wrap);
      // 1.7.96 (Oscar: "the transition stays moving and freezes like 1-2 seconds before showing me the
      // next page"). Measured: the switch used to run inside this release handler, and mounting the new
      // screen holds the main thread 0.5-1.5 s on a slow phone. A glide or an exit started in the same
      // task cannot reach the compositor until the task ends, so the sheet stood frozen where the finger
      // left it for the whole mount. Now one frame is painted first (the glide and the exit are handed to
      // the compositor), and the switch runs right after it, so they keep moving while the screen mounts.
      // 1.7.97: only the switch itself is deferred (the snapshot already happened above). The
      // step is kept in deferredStep so a new press landing inside the one-frame window flushes
      // it first (see onDown): a switch never fires in the middle of the next gesture.
      const step = () => {
        if (deferredStep !== step) return;
        deferredStep = null;
        opts.commit(dir);
        // The old screen is unmounted by the switch; if it stays (something kept it), it comes back.
        window.setTimeout(() => {
          const left = els.filter((el) => el.isConnected);
          if (left.length && host.isConnected) { pending = null; springBack(left); }
        }, 900);
      };
      deferredStep = step;
      afterNextPaint(step);
      return;
    }
    window.setTimeout(() => {
      opts.commit(dir);
      requestAnimationFrame(() => requestAnimationFrame(() => { clear(els); playPendingSlide(host); }));
    }, 120);
  };

  const onClick = (e: MouseEvent) => {
    if (performance.now() < suppressUntil) {
      suppressUntil = 0;
      e.preventDefault();
      e.stopPropagation();
    }
  };

  host.addEventListener("pointerdown", onDown, true);
  host.addEventListener("click", onClick, true);
  host.addEventListener("dragstart", onDragStart, true);
  document.addEventListener("selectstart", onSelectStart, true);
  return () => {
    const els = g?.els ?? [];
    const slabWrap = g?.slab?.wrap;
    end();
    if (slabWrap) slabWrap.remove();
    dropBridge();
    clear(els);
    host.removeEventListener("pointerdown", onDown, true);
    host.removeEventListener("click", onClick, true);
    host.removeEventListener("dragstart", onDragStart, true);
    document.removeEventListener("selectstart", onSelectStart, true);
  };
}
