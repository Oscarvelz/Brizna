/* Estudio <-> Asesor, one movement (Oscar: "debería haber como una olita… como un deje de abajo hacia arriba").
 * - The green thumb of the toggle travels with the finger, and so do both views, 1:1.
 * - The cards of the view coming in hang a little lower the further down they are, rise as the finger advances, and once it
 *   lets go settle one after another: the wave. It runs on the compositor, so the switch in the middle never stops it.
 * - A tap on the toggle plays the same ride.
 * - The other view waits laid out but unseen (content-visibility: hidden) while nobody touches, so a drag starts at once and a
 *   plain tap or scroll never pays for it. Any tap or key hides it for real first: whatever searches the page after a tap
 *   finds only the view on screen. */

import { quietMoment } from "@/lib/keep-tabs";

export type FlipPair = { cur: HTMLElement; inc: HTMLElement; cards: HTMLElement[]; toggle: HTMLElement | null };

const RIDE = "cubic-bezier(.25, .7, .3, 1)";
const SWELL = "cubic-bezier(.22, 1.3, .36, 1)"; // passes its place by a hair and comes back: soft, not a bounce
const MAX_CARDS = 7;
/** How far below its place card k hangs before the wave lifts it, px. */
const hang = (k: number) => Math.min(96, 24 + k * 16);

/** A section of either view: it always moves whole. */
const CARD = ".as-wrap > .as-card, .cif-sec";

let waiting: FlipPair | null = null;
let endRide: (() => void) | null = null;

function viewsOf(host: ParentNode): { cur: HTMLElement; inc: HTMLElement } | null {
  const [a, b, more] = host.querySelectorAll<HTMLElement>("[data-study-view]");
  if (!a || !b || more || a.hidden === b.hidden) return null;
  return a.hidden ? { cur: b, inc: a } : { cur: a, inc: b };
}

/** The first screenful of cards of a view, top to bottom, going inside the boxes taller than the screen. */
function cardsOf(view: HTMLElement): HTMLElement[] {
  const top = view.getBoundingClientRect().top;
  const screen = window.innerHeight;
  const out: { el: HTMLElement; y: number }[] = [];
  const walk = (box: Element, depth: number) => {
    for (const el of Array.from(box.children)) {
      if (!(el instanceof HTMLElement)) continue;
      const r = el.getBoundingClientRect();
      if (!r.height || r.top - top > screen) continue;
      if (depth < 4 && el.children.length && !el.matches(CARD) && (r.height > screen || el.querySelector(".fixed"))) walk(el, depth + 1);
      else if (!el.matches(".fixed")) out.push({ el, y: r.top });
    }
  };
  walk(view, 0);
  return out.sort((a, b) => a.y - b.y).slice(0, MAX_CARDS).map((c) => c.el);
}

/** The sections skip their own layout until they come near the screen (content-visibility: auto in asesor.css and cifras.css):
 *  on a drag that is the moment they show. What the browser counts as near (a screen and a half more) is laid out before. */
function wake(view: HTMLElement) {
  const top = view.getBoundingClientRect().top;
  const near = [...view.querySelectorAll<HTMLElement>(CARD)].filter((el) => el.getBoundingClientRect().top - top < window.innerHeight * 2.6);
  for (const el of near) el.style.contentVisibility = "visible";
}

/** Entrances that start by themselves when a view is shown: the wave is the entrance, and nothing may come in after it.
 *  After a tap the gauge still draws itself. */
function finishEntrances(view: HTMLElement, gauge = false) {
  for (const a of view.getAnimations({ subtree: true })) {
    const effect = a.effect as KeyframeEffect | null;
    if (effect?.getComputedTiming().endTime === Infinity || (gauge && /gauge/.test((a as CSSAnimation).animationName ?? ""))) continue;
    try { a.finish(); } catch { /* already over */ }
  }
}

/** Out of the flow, over the place of the view that stays in it. */
function float(el: HTMLElement, over: HTMLElement, dy: number) {
  const { offsetTop, offsetLeft, offsetWidth } = over;
  Object.assign(el.style, {
    position: "absolute", top: `${offsetTop + dy}px`, left: `${offsetLeft}px`, width: `${offsetWidth}px`, margin: "0", pointerEvents: "none",
  });
}
function land(el: HTMLElement) {
  for (const p of ["position", "top", "left", "width", "margin", "pointer-events", "content-visibility", "transition", "translate", "will-change"]) el.style.removeProperty(p);
}

function build(host: ParentNode): FlipPair | null {
  const views = viewsOf(host);
  if (!views) return null;
  const { cur, inc } = views;
  inc.style.translate = `${window.innerWidth}px 0`; // beside the page until the first frame places it
  inc.hidden = false;
  float(inc, cur, 0);
  wake(inc);
  void inc.offsetHeight; // styles and layout now
  return { cur, inc, cards: [], toggle: host.querySelector<HTMLElement>(".as-toggle") };
}

/** The view that waits goes back to plain hidden, and a ride still playing ends. */
export function parkFlip() {
  endRide?.();
  if (!waiting) return;
  const { inc } = waiting;
  waiting = null;
  land(inc);
  inc.hidden = true;
}

/** Keeps the other view ready while the person is still. Returns the stop. */
export function keepFlipReady(host: HTMLElement): () => void {
  let on = true;
  let busy = false;
  const prepare = async () => {
    if (busy) return;
    busy = true;
    // The other view is mounted in idle time too (routes/estadisticas.tsx): look again until it is there.
    for (let i = 0; on && !waiting && i < 40; i++) {
      await quietMoment();
      if (!on || waiting) break;
      if (!endRide && !document.querySelector('.pres-root, [role="dialog"], [role="alertdialog"]')) {
        const loading = viewsOf(host)?.inc.querySelector(".as-skel, .cif-skeleton");
        const pair = loading ? null : build(host);
        if (pair) {
          pair.inc.style.contentVisibility = "hidden";
          waiting = pair;
          break;
        }
      }
      await new Promise((r) => window.setTimeout(r, 700));
    }
    busy = false;
  };
  const onTap = () => { if (waiting) parkFlip(); void prepare(); };
  const onUp = () => { if (!waiting) void prepare(); };
  window.addEventListener("click", onTap, true);
  window.addEventListener("keydown", onTap, true);
  window.addEventListener("pointerup", onUp, true);
  void prepare();
  return () => {
    on = false;
    window.removeEventListener("click", onTap, true);
    window.removeEventListener("keydown", onTap, true);
    window.removeEventListener("pointerup", onUp, true);
    parkFlip();
  };
}

/** A sideways drag begins: the other view stands beside the one on screen. Null when it is not built yet. */
export function stageFlip(host: HTMLElement): FlipPair | null {
  endRide?.();
  let pair = waiting;
  waiting = null;
  if (pair && !(pair.cur.isConnected && pair.inc.isConnected && !pair.cur.hidden && host.contains(pair.cur))) {
    land(pair.inc);
    pair.inc.hidden = true;
    pair = null;
  }
  pair ??= build(host);
  if (!pair) return null;
  const { cur, inc } = pair;
  // The switch goes to the top of the page, so the view comes in showing its top.
  float(inc, cur, window.scrollY);
  inc.style.contentVisibility = "";
  const cards = (pair.cards = cardsOf(inc)); // read now: the panel may have finished loading while it waited
  finishEntrances(inc);
  for (const el of [cur, inc, ...cards]) { el.style.transition = "none"; el.style.willChange = "translate"; }
  const thumb = thumbOf(pair);
  if (thumb) thumb.style.transition = "none";
  return pair;
}

const thumbOf = (pair: FlipPair) => pair.toggle?.querySelector<HTMLElement>(".as-toggle-thumb") ?? null;
const goesRight = (pair: FlipPair) => pair.inc.dataset.studyView === "asesor";

/** p: 0 = on the view that leaves, 1 = on the one that comes. */
function thumbTo(pair: FlipPair, p: number) {
  const thumb = thumbOf(pair);
  const right = goesRight(pair) ? p : 1 - p;
  if (thumb) thumb.style.transform = `translateX(${(right * 100).toFixed(1)}%)`;
  // The label under the thumb is the lit one.
  pair.toggle?.querySelectorAll("button").forEach((b, i) => b.classList.toggle("is-on", (i === 1) === right > 0.5));
}

export function moveFlip(pair: FlipPair, off: number, width: number) {
  const p = Math.min(1, Math.abs(off) / width);
  pair.cur.style.translate = `${off.toFixed(1)}px 0`;
  pair.inc.style.translate = `${(off + (off < 0 ? width : -width)).toFixed(1)}px 0`;
  pair.cards.forEach((el, k) => { el.style.translate = `0 ${(hang(k) * (1 - p)).toFixed(1)}px`; });
  thumbTo(pair, p);
}

function ride(el: HTMLElement | null, prop: "translate" | "transform", ms: number) {
  if (el) el.style.transition = `${prop} ${ms}ms ${RIDE}`;
}

/** The wave: every card goes home from where it hangs, one after another. Ends by itself, whatever happens to the page. */
function swell(cards: HTMLElement[], from: (k: number) => number) {
  cards.forEach((el, k) => {
    el.style.translate = "";
    el.style.transition = "";
    el.style.willChange = "";
    el.animate([{ translate: `0 ${from(k).toFixed(1)}px` }, { translate: "0 0" }], { duration: 460, delay: 20 + k * 38, easing: SWELL, fill: "backwards" });
  });
}

/** The finger let go and the switch goes on. Returns how long the views ride, ms. */
export function releaseFlip(pair: FlipPair, off: number, width: number, dir: 1 | -1, speed: number): number {
  const ms = Math.round(Math.min(240, Math.max(170, ((width - Math.abs(off)) * 1.8) / Math.max(0.8, speed))));
  const p = Math.min(1, Math.abs(off) / width);
  ride(pair.cur, "translate", ms);
  ride(pair.inc, "translate", ms);
  ride(thumbOf(pair), "transform", ms);
  pair.cur.style.translate = `${-dir * width}px 0`;
  pair.inc.style.translate = "0 0";
  swell(pair.cards, (k) => hang(k) * (1 - p));
  thumbTo(pair, 1);
  return ms;
}

/** The finger let go and nothing changes: everything goes back. */
export function returnFlip(pair: FlipPair, off: number, width: number, ms: number) {
  ride(pair.cur, "translate", ms);
  ride(pair.inc, "translate", ms);
  ride(thumbOf(pair), "transform", ms);
  pair.cur.style.translate = "0 0";
  pair.inc.style.translate = `${off < 0 ? width : -width}px 0`;
  thumbTo(pair, 0);
}

/** Both views back to plain page. Committed: call it right after the switch, in the same frame. */
export function settleFlip(pair: FlipPair, committed: boolean) {
  const { cur, inc, cards } = pair;
  land(cur);
  land(inc);
  if (!committed) {
    inc.hidden = true;
    for (const el of cards) { el.style.translate = ""; el.style.transition = ""; el.style.willChange = ""; }
  }
  const thumb = thumbOf(pair);
  if (!thumb) return;
  // The class that says the same is on by the next frame: then the inline copy goes, with nothing left to animate.
  requestAnimationFrame(() => {
    thumb.style.transition = "none";
    thumb.style.transform = "";
    void thumb.offsetWidth;
    thumb.style.transition = "";
  });
}

/** After a tap on the toggle (the switch is already done, nothing painted yet): the same ride. `was` = scroll before it. */
export function rideFlip(host: ParentNode, was: number) {
  if (window.matchMedia("(prefers-reduced-motion: reduce)").matches) return;
  const views = viewsOf(host);
  if (!views) return;
  const { cur: inc, inc: out } = views;
  const width = inc.offsetParent?.clientWidth || window.innerWidth;
  const side = inc.dataset.studyView === "asesor" ? 1 : -1;
  out.hidden = false;
  float(out, inc, -was);
  wake(inc);
  const cards = cardsOf(inc);
  finishEntrances(out);
  finishEntrances(inc, true);
  const opts = { duration: 300, easing: RIDE, fill: "both" as const };
  const moves = [
    out.animate([{ translate: "0 0" }, { translate: `${-side * width}px 0` }], opts),
    inc.animate([{ translate: `${side * width}px 0` }, { translate: "0 0" }], opts),
  ];
  swell(cards, hang);
  let over = false;
  const done = () => {
    if (over) return;
    over = true;
    if (endRide === done) endRide = null;
    land(out);
    out.hidden = true;
    for (const m of moves) m.cancel();
  };
  endRide = done;
  moves[1]!.onfinish = done;
  window.setTimeout(done, 700);
}
