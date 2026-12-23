/* 1.7.96 (Oscar: "I slide to the next page, and the transition stays moving and freezes like 1-2 seconds before
 * showing me the next page"). Measured cause: when a screen mounts, every card that fits its own text (FitLine on
 * job cards, MeshNameUniform on names) measured itself in its own layout effect, alternating DOM writes (a hidden
 * twin, a cleared font size) with reads (getBoundingClientRect, getComputedStyle). Each read after a write forces
 * a full layout of the page, so a screen with N cards paid about 5·N page layouts before its first paint — the
 * frozen sheet. Here every card's measurement runs in shared phases instead: all cards read, then all cards write,
 * then all cards read again, so the whole screen pays a handful of layouts, whatever the number of cards.
 * The numbers each card reads are the same numbers it read before (same elements, same twins, same state of the
 * page at each read); only the order across cards changes. Results are applied together, before the next paint.
 *
 * A job is a list of steps that alternate read, write, read, write… (step 0 is a read). Each step may return
 * false to stop that job early; its apply still runs (it must cope with a half-done job). Jobs queued while a layout effect runs are flushed in one microtask (still before
 * paint); jobs queued from a ResizeObserver are flushed in one shared animation frame (same frame as before). */
import { flushSync } from "react-dom";

export type MeasureStep = () => void | boolean;
type Job = { steps: MeasureStep[]; apply?: () => void };
/** A job handed to measureTogether. */
export type MeasureJob = Job;

/** A card the browser has not laid out yet (below the first screen of a tab that just opened, see .is-lazy): reading it would
 *  force that layout now. The observer calls again when the card is really drawn. */
export function offscreen(el: Element): boolean {
  return typeof el.checkVisibility === "function" && !el.checkVisibility({ contentVisibilityAuto: true });
}

let micro: Job[] = [];
let microQueued = false;
let frame: Job[] = [];
let frameId = 0;

function run(jobs: Job[], sync: boolean) {
  const live = jobs.map((j) => ({ j, on: true }));
  const depth = Math.max(0, ...jobs.map((j) => j.steps.length));
  for (let s = 0; s < depth; s += 1) {
    for (const x of live) {
      if (!x.on) continue;
      const step = x.j.steps[s];
      if (!step) continue;
      try {
        if (step() === false) x.on = false;
      } catch {
        x.on = false;
      }
    }
  }
  const applies = jobs.map((j) => j.apply).filter((a): a is () => void => !!a);
  if (!applies.length) return;
  const all = () => { for (const a of applies) { try { a(); } catch { /* one card never blocks the others */ } } };
  // From a layout effect the old code's setState rendered before paint, so the batch does too (flushSync).
  // From an observer or a frame it was an ordinary update, so it stays one.
  if (!sync) return all();
  try { flushSync(all); } catch { all(); }
}

/** Jobs gathered by the caller (e.g. one shared ResizeObserver callback): run now, in shared phases. */
export function measureTogether(jobs: Job[]) {
  if (jobs.length) run(jobs, false);
}

/** From a layout effect: runs with every other card of the same commit, before paint. Returns a cancel. */
export function measureSoon(steps: MeasureStep[], apply?: () => void): () => void {
  const job: Job = { steps, apply };
  micro.push(job);
  if (!microQueued) {
    microQueued = true;
    queueMicrotask(() => {
      microQueued = false;
      const jobs = micro;
      micro = [];
      run(jobs, true);
    });
  }
  return () => {
    const i = micro.indexOf(job);
    if (i >= 0) micro.splice(i, 1);
  };
}

/** From a ResizeObserver: runs with every other card in one shared animation frame. Returns a cancel. */
export function measureNextFrame(steps: MeasureStep[], apply?: () => void): () => void {
  const job: Job = { steps, apply };
  frame.push(job);
  if (!frameId) {
    frameId = requestAnimationFrame(() => {
      frameId = 0;
      const jobs = frame;
      frame = [];
      run(jobs, false);
    });
  }
  return () => {
    const i = frame.indexOf(job);
    if (i >= 0) frame.splice(i, 1);
  };
}
