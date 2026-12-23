/* Reads give way to motion. The database runs in this same thread (PGlite), so a screen's quiet refresh right as a tab
 * lands (75-300 ms on a slow phone) froze the last frames of the switch and the start of the next one. A tab that is
 * already painted (lib/keep-tabs) can wait: its reads hold until it has settled. Never writes, never a first load, and a
 * tap lets everything through at once. */
let until = 0;
let dragging = false;
/** A painted tab just landed: until its first quiet moment, a finger moving or a scroll also holds its refresh. */
let landed = false;
let lastMotion = -1e9;
const STILL_MS = 250;
const MAX_WAIT = 2500;

export function holdReads(ms: number) {
  until = Math.max(until, performance.now() + ms);
}
export function holdForLanding() {
  landed = true;
  holdReads(450);
}
/** A sideways drag is on (true) or over (false). */
export function setDragging(on: boolean) {
  dragging = on;
}
/** The person tapped something: whatever it needs, it needs now. */
export function releaseReads() {
  until = 0;
  dragging = false;
  landed = false;
}
if (typeof window !== "undefined") {
  const moved = () => { lastMotion = performance.now(); };
  window.addEventListener("scroll", moved, { capture: true, passive: true });
  window.addEventListener("pointermove", moved, { capture: true, passive: true });
  window.addEventListener("click", releaseReads, { capture: true, passive: true });
  window.addEventListener("keydown", releaseReads, { capture: true, passive: true });
}

export async function readsMayRun(): Promise<void> {
  const from = performance.now();
  const busy = () => {
    const now = performance.now();
    return dragging || now < until || (landed && now - lastMotion < STILL_MS);
  };
  while (busy() && performance.now() - from < MAX_WAIT) await new Promise((r) => window.setTimeout(r, 40));
  landed = false;
}
