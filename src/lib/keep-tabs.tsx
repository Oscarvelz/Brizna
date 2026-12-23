import { CatchBoundary, useRouterState } from "@tanstack/react-router";
import { useQueryClient, type Query, type QueryClient } from "@tanstack/react-query";
import {
  Activity,
  createContext,
  memo,
  startTransition,
  useContext,
  useEffect,
  useInsertionEffect,
  useMemo,
  useRef,
  useState,
  type ComponentType,
  type ReactNode,
} from "react";
import { createPortal } from "react-dom";
import { AppErrorComponent } from "@/lib/error-component";
import { holdForLanding } from "@/lib/calm";
import { todayISO } from "@/lib/dates";
import { PaneContext } from "@/lib/pane-context";
import { readTabletEnabled, readTabletLayout, TABLET_TABS, type TabletTab } from "@/lib/tablet-mode";

/* The five tabs stay alive (Oscar: "tan rápida como la velocidad de la luz").
 * A tab switch used to unmount one whole screen and build the next from nothing: 0.5-1.5 s with the main thread held on a
 * slow phone, whatever the animation did on top. Now each tab is built once, in idle time, inside a hidden <Activity>
 * (React runs none of its effects while hidden), and a switch only swaps which one is in the document.
 *
 * - A hidden tab's DOM is NOT in the document: every tab has its own detached element. So nothing that searches the page
 *   (Presentaciones, "Ver en la app", ids, anchors) can find a hidden copy. The two neighbors do wait in it on a phone while
 *   nobody taps (see "prepped"), always after the live one.
 * - Each visit still starts fresh, as before: a tab the person touched (a click or typing), one opened with search
 *   params, one left with a dialog open, or one from another day is rebuilt after leaving, also in idle time.
 * - Not used inside split panes or the floating window (they have their own routers), nor while the screen is split. */

const PATHS = TABLET_TABS as readonly TabletTab[];
const LEAF: Record<string, TabletTab> = {
  "/": "/",
  "/agenda": "/agenda",
  "/clientes/": "/clientes",
  "/cobros": "/cobros",
  "/estadisticas": "/estadisticas",
};
const OPEN_LAYER = '[role="dialog"], [role="alertdialog"], .bz-hint';

type KeptInfo = { tab: TabletTab; warm: boolean };
const KeptContext = createContext<KeptInfo | null>(null);
const KeepOn = createContext(false);

const pages = new Map<TabletTab, ComponentType>();
/** The elements of the running instance (a new instance, e.g. entering a Presentación, brings its own). */
let hosts = new Map<TabletTab, HTMLElement>();
/** Tabs whose hidden copy is complete and current: only these can be shown beside the finger. */
const ready = new Set<TabletTab>();
let shownTab: TabletTab | null = null;
let touched = false;
let swapJobs: (() => void)[] = [];

/** Route component of a tab: the kept copy draws it; in a pane or a split it draws itself, as always. */
export function keepable(tab: TabletTab, Page: ComponentType): () => ReactNode {
  pages.set(tab, Page);
  return function TabRoute() {
    const on = useContext(KeepOn);
    const pane = useContext(PaneContext);
    return on && !pane ? null : <Page />;
  };
}

/** The path this shell stands for: its own tab when kept (even while hidden), else the router's. */
export function useShellPath(): string {
  const kept = useContext(KeptContext);
  const pane = useContext(PaneContext);
  const own = kept && !pane ? kept.tab : null;
  // A kept tab does not listen to the path at all, so coming back to it redraws nothing.
  return matchesOf({ select: (s) => own ?? s.location.pathname });
}

/** True when this page was built hidden, ahead of time: it can mount whole, nobody is waiting for it. */
export function useBuiltAhead(): boolean {
  return useContext(KeptContext)?.warm === true;
}

/** A tab's search params; empty while its route is not the one open (a hidden copy). */
export function useTabSearch<T extends object>(from: "/agenda" | "/clientes" | "/cobros"): Partial<T> {
  // As text: "no params" is the same value whether the route is open or not, so opening a plain tab redraws nothing.
  const text = matchesOf({
    select: (s) => {
      const search = s.matches.find((m) => m.routeId === from)?.search ?? {};
      return Object.values(search).some((v) => v !== undefined) ? JSON.stringify(search) : "";
    },
  });
  return useMemo(() => (text ? JSON.parse(text) : {}) as Partial<T>, [text]);
}
/* Plain types on purpose: the router's own ones resolve through every route, and each tab route uses this file (a loop
 * that keeps the type checker busy for minutes). */
type AnyMatch = { routeId: string; search?: Record<string, unknown> };
const matchesOf = useRouterState as unknown as <R>(o: { select: (s: { matches: AnyMatch[]; location: { pathname: string } }) => R }) => R;

function hostOf(own: Map<TabletTab, HTMLElement>, tab: TabletTab): HTMLElement {
  let el = own.get(tab);
  if (!el) {
    el = document.createElement("div");
    el.className = "bz-tab-host";
    const mark = (e: Event) => {
      if (tab !== shownTab || (e.target as Element | null)?.closest?.(".pod-dock, .bz-rail > nav")) return;
      touched = true;
    };
    el.addEventListener("click", mark);
    el.addEventListener("input", mark, true);
    own.set(tab, el);
  }
  return el;
}

/* ------------------------------------------------------------------ staging */

/** Puts a ready tab in the document beside the live one, laid out and at its top. Returns what has to move, or null. */
export function stageTab(tab: string, withHeader: boolean): HTMLElement[] | null {
  const key = tab as TabletTab;
  const el = hosts.get(key);
  const root = el?.firstElementChild as HTMLElement | null | undefined;
  const slot = shownTab ? hosts.get(shownTab)?.parentElement : null;
  if (!el || !root || !slot || key === shownTab || !ready.has(key)) return null;
  const main = root.querySelector<HTMLElement>(".bz-main");
  if (!main) return null;
  if (prepped.delete(key)) {
    // Already laid out in idle time: it only has to be shown.
    el.classList.toggle("with-header", withHeader);
    el.style.contentVisibility = "";
  } else {
    el.className = cnStage(withHeader);
    lazy(el);
    if (el.parentElement !== slot) slot.appendChild(el);
  }
  root.style.removeProperty("display"); // React hides it again each time it updates it
  const header = withHeader ? root.querySelector<HTMLElement>(".pod-header") : null;
  return header ? [main, header] : [main];
}
function cnStage(withHeader: boolean) {
  return `bz-tab-host is-staged is-still is-lazy${withHeader ? " with-header" : ""}`;
}

/** The finger let go and this tab stays: its own title, dock and buttons take over now, while the page rides in. The real
 *  switch, a moment later, then changes nothing on screen. */
export function arriveTab(tab: string) {
  hosts.get(tab as TabletTab)?.classList.add("is-arriving");
  if (shownTab) hosts.get(shownTab)?.classList.add("is-leaving");
}

export function unstageTab(tab: string) {
  const key = tab as TabletTab;
  const el = hosts.get(key);
  if (!el || key === shownTab) return;
  el.classList.remove("is-arriving");
  if (shownTab) hosts.get(shownTab)?.classList.remove("is-leaving");
  if (ready.has(key) && el.isConnected) {
    // The person may well try again: it stays laid out, unseen.
    el.style.contentVisibility = "hidden";
    prepped.add(key);
    return;
  }
  putAway(key, el);
}

/* The two neighbors wait IN the document, laid out but skipped by the browser (content-visibility: hidden: not painted, not
 * focusable, not in the accessibility tree), so the first frame of a drag has nothing left to calculate. They leave it on
 * any tap or key, before its handler runs: whatever searches the page after a tap finds only the live screen. */
const prepped = new Set<TabletTab>();

function putAway(key: TabletTab, el: HTMLElement) {
  prepped.delete(key);
  el.remove();
  el.className = "bz-tab-host";
  el.style.contentVisibility = "";
  (el.firstElementChild as HTMLElement | null)?.style.setProperty("display", "none", "important");
}
function putAllAway() {
  for (const key of [...prepped]) {
    const el = hosts.get(key);
    if (el) putAway(key, el);
    else prepped.delete(key);
  }
}
const isHidden = (el: HTMLElement) => (el.firstElementChild as HTMLElement | null)?.style.display === "none";
/** Lays out one waiting neighbor of the live tab. False when there is nothing (more) to prepare. */
function prepNext(): boolean {
  if (!shownTab || focusPending() || window.innerWidth >= 768 || document.querySelector(".pres-root, " + OPEN_LAYER)) return false;
  const from = PATHS.indexOf(shownTab);
  for (const d of [1, -1]) {
    const key = PATHS[(from + d + PATHS.length) % PATHS.length]!;
    const el = hosts.get(key);
    if (!el || !ready.has(key)) continue;
    if (el.isConnected && !(prepped.has(key) && isHidden(el))) continue;
    if (!stageTab(key, false)) continue;
    void el.offsetHeight; // styles and layout now, while nobody is touching
    el.style.contentVisibility = "hidden";
    prepped.add(key);
    return true;
  }
  return false;
}

/** Runs once, in the same frame the next tab takes the screen. Returns a cancel. */
export function onTabSwap(job: () => void): () => void {
  swapJobs.push(job);
  return () => {
    swapJobs = swapJobs.filter((j) => j !== job);
  };
}

/* The first screen first: while .is-lazy is on, the cards below the first ones are skipped by the browser until they come
 * near (content-visibility: auto, styles.css). Laying out 56 full cards took longer than the whole swipe. Once the person
 * is still, they are laid out for real a few at a time, so the rest of the visit is the plain page it always was. */
const FAR = ".bz-vg > *, .bz-far";
function lazy(el: HTMLElement) {
  for (const n of el.querySelectorAll<HTMLElement>(FAR)) if (n.style.contentVisibility) n.style.contentVisibility = "";
}
async function fill(el: HTMLElement, current: () => boolean) {
  await new Promise((r) => window.setTimeout(r, 900));
  await quietMoment();
  if (!current()) return;
  if (el.classList.contains("is-lazy")) {
    const cards = [...el.querySelectorAll<HTMLElement>(FAR)];
    for (let i = 0; i < cards.length; i += 6) {
      if (i) await quietMoment();
      if (!current()) return;
      for (const n of cards.slice(i, i + 6)) n.style.contentVisibility = "visible";
    }
    el.classList.remove("is-lazy");
  }
  el.classList.remove("is-still");
}
function focusPending(): boolean {
  try { return sessionStorage.getItem("bz-focus") !== null; } catch { return false; }
}

/* ------------------------------------------------------------- quiet moments */

let lastTouch = 0;
if (typeof window !== "undefined") {
  const stamp = () => { lastTouch = performance.now(); };
  for (const type of ["pointerdown", "pointermove", "pointerup", "scroll", "keydown"]) {
    window.addEventListener(type, stamp, { capture: true, passive: true });
  }
}
const QUIET_MS = 700;

/** Resolves when the person has let go for a moment and the thread is idle: background work never meets a finger. */
export async function quietMoment(): Promise<void> {
  for (;;) {
    const left = QUIET_MS - (performance.now() - lastTouch);
    if (left <= 0 && document.visibilityState !== "hidden") {
      await new Promise<void>((done) => {
        if (window.requestIdleCallback) window.requestIdleCallback(() => done(), { timeout: 1500 });
        else window.setTimeout(done, 30);
      });
      if (performance.now() - lastTouch >= QUIET_MS) return;
    }
    await new Promise((r) => window.setTimeout(r, Math.max(120, left)));
  }
}

/* --------------------------------------------------------------------- host */

type State = {
  active: TabletTab | null;
  params: boolean;
  day: string;
  mounted: TabletTab[];
  gen: Record<string, number>;
  warm: Record<string, boolean>;
  tick: Record<string, number>;
  /** Left dirty: rebuilt in idle time, or at once if it is opened first. */
  stale: TabletTab[];
};

function splitOn(): boolean {
  if (!readTabletEnabled()) return false;
  const board = readTabletLayout();
  return window.matchMedia("(min-width: 768px)").matches ? board.count > 1 : board.phone === true;
}

function useKeepOn(): boolean {
  const [on, setOn] = useState(() => !splitOn());
  useEffect(() => {
    const read = () => setOn(!splitOn());
    read();
    const media = window.matchMedia("(min-width: 768px)");
    window.addEventListener("ols-tablet", read);
    media.addEventListener("change", read);
    return () => {
      window.removeEventListener("ols-tablet", read);
      media.removeEventListener("change", read);
    };
  }, []);
  return on;
}

export function KeepTabs({ children }: { children: ReactNode }) {
  const on = useKeepOn();
  return (
    <KeepOn.Provider value={on}>
      {on ? <Tabs /> : null}
      {children}
    </KeepOn.Provider>
  );
}

function Tabs() {
  const qc = useQueryClient();
  const slot = useRef<HTMLDivElement | null>(null);
  const first = useRef<() => void>(() => {});
  const [own] = useState(() => new Map<TabletTab, HTMLElement>());
  const leaf = matchesOf({ select: (s) => s.matches[s.matches.length - 1]?.routeId });
  const params = matchesOf({
    select: (s) => Object.values(s.matches[s.matches.length - 1]?.search ?? {}).some((v) => v !== undefined),
  });
  const active = (leaf && LEAF[leaf]) || null;
  const day = todayISO();

  const [kept, setSt] = useState<State>(() => ({
    active, params, day, mounted: active ? [active] : [], gen: {}, warm: {}, tick: {}, stale: [],
  }));
  let st = kept;
  if (st.active !== active || st.params !== params || st.day !== day) {
    st = step(st, active, params, day);
    setSt(st);
  }

  // Before any layout effect of the page runs (they measure), its element is already in the document: on a switch, from the
  // insertion effect; on the first mount, from the slot's own ref (it comes before the pages, so it is set before theirs run).
  const swap = () => {
    const box = slot.current;
    if (!box || (hosts === own && shownTab === active)) return;
    hosts = own;
    const jobs = swapJobs;
    swapJobs = [];
    putAllAway(); // one that was only waiting enters like any other
    const el = active ? hostOf(own, active) : null;
    // React has already shown this page; putting it away hid it again (a jump with no tap: the phone's back button).
    (el?.firstElementChild as HTMLElement | null | undefined)?.style.removeProperty("display");
    const still = el?.classList.contains("is-staged") ?? false;
    if (el) {
      // What sits below the first screen waits (see "fill" below), unless something is about to scroll to it.
      const wait = still || (ready.has(active!) && !focusPending() && !location.hash.includes("#", 1));
      if (wait && !still) lazy(el);
      el.className = `bz-tab-host${still ? " is-still" : ""}${wait ? " is-lazy" : ""}`;
      if (el.parentElement !== box) box.appendChild(el);
    }
    for (const other of hosts.values()) if (other !== el) { other.remove(); other.className = "bz-tab-host"; }
    shownTab = active;
    touched = false;
    for (const job of jobs) job();
    if (el) window.scrollTo(0, 0);
    if (active && ready.has(active)) holdForLanding();
    if (el) void fill(el, () => shownTab === active && hosts.get(active!) === el);
  };
  useInsertionEffect(swap, [active, own]);
  const [slotRef] = useState(() => (el: HTMLDivElement | null) => {
    slot.current = el;
    if (el) first.current();
  });
  first.current = swap;
  useInsertionEffect(() => () => {
    for (const el of own.values()) el.remove();
    if (hosts !== own) return;
    ready.clear();
    prepped.clear();
    shownTab = null;
  }, [own]);

  useEffect(() => {
    ready.clear();
    for (const tab of st.mounted) if (tab !== active && !st.stale.includes(tab)) ready.add(tab);
  }, [st, active]);

  useWarmTabs(qc, st, setSt, slot);

  return (
    <>
      <div ref={slotRef} className="bz-tabs" />
      {st.mounted.map((tab) =>
        createPortal(
          <Activity key={st.gen[tab] ?? 0} mode={tab === active ? "visible" : "hidden"}>
            <TabBody tab={tab} warm={st.warm[tab] === true} tick={st.tick[tab] ?? 0} />
          </Activity>,
          hostOf(own, tab),
          tab,
        ),
      )}
    </>
  );
}

function step(st: State, active: TabletTab | null, params: boolean, day: string): State {
  const next: State = { ...st, active, params, day };
  if (st.day !== day) next.stale = st.mounted.filter((t) => t !== active);
  if (st.active === active) return next;
  const left = st.active;
  if (left && (touched || st.params || document.querySelector(OPEN_LAYER))) next.stale = [...new Set([...next.stale, left])];
  if (!active) return next;
  const had = next.mounted.includes(active);
  if (!had || params || next.stale.includes(active)) {
    // Opened for the first time, with params, or before its rebuild: it mounts now, fresh, as it always did.
    next.gen = { ...next.gen, [active]: (next.gen[active] ?? 0) + 1 };
    next.warm = { ...next.warm, [active]: false };
    next.stale = next.stale.filter((t) => t !== active);
    if (!had) next.mounted = [...next.mounted, active];
  }
  return next;
}

const TabBody = memo(function TabBody({ tab, warm, tick }: { tab: TabletTab; warm: boolean; tick: number }) {
  const [builtAhead] = useState(warm);
  const info = useMemo<KeptInfo>(() => ({ tab, warm: builtAhead }), [tab, builtAhead]);
  const Page = pages.get(tab) as ComponentType<{ tick: number }> | undefined;
  if (!Page) return null;
  return (
    <KeptContext.Provider value={info}>
      <CatchBoundary getResetKey={() => tab} errorComponent={AppErrorComponent}>
        {/* a new tick re-renders the page, which reads the freshest answers from the cache */}
        <Page tick={tick} />
      </CatchBoundary>
    </KeptContext.Provider>
  );
});

/* ------------------------------------------------------------- idle building */

/** What the five tabs read. After a change (a cut marked done, a payment) these are read again while their tab is hidden, so
 *  the next swipe already shows the new figures. */
const TAB_READS = new Set(["dashboard", "settings", "pad-pins", "jobs", "week-off", "clients", "inventory", "balances", "reconcile-sweep"]);

/** Queries nobody on screen is watching that a hidden page still needs: asked for while rendering and never fetched (its
 *  effects do not run), or changed since. */
function unanswered(qc: QueryClient, seen: Set<string>): Query[] {
  return qc.getQueryCache().getAll().filter((q) => {
    if (q.state.fetchStatus !== "idle" || q.getObserversCount() > 0 || typeof q.options.queryFn !== "function") return false;
    if ((q.options as { enabled?: unknown }).enabled === false) return false;
    if (q.state.data === undefined) return !seen.has(q.queryHash);
    return q.state.isInvalidated && q.state.status === "success" && TAB_READS.has(String(q.queryKey[0])) && Date.now() - q.state.dataUpdatedAt < 30 * 60_000;
  });
}

function useWarmTabs(qc: QueryClient, st: State, setSt: (fn: (s: State) => State) => void, box: { current: HTMLElement | null }) {
  const live = useRef(st);
  live.current = st;
  const wake = useRef<() => void>(() => {});
  useEffect(() => wake.current(), [st.active, st.mounted, st.stale]);
  useEffect(() => {
    let on = true;
    let dirty = false;
    const seen = new Set<string>();
    const last = new Map<string, unknown>();
    // Only an answer that really changed asks for a redraw (a refetch with the same rows keeps the same object).
    const unsub = qc.getQueryCache().subscribe((e) => {
      if (e.type === "removed") { last.delete(e.query.queryHash); seen.delete(e.query.queryHash); return; }
      if (e.type === "updated" && e.action.type === "invalidate") wake.current();
      if (e.type !== "updated" || e.action.type !== "success") return;
      if (last.get(e.query.queryHash) === e.query.state.data) return;
      last.set(e.query.queryHash, e.query.state.data);
      dirty = true;
      wake.current();
    });
    const onTap = () => {
      if (!prepped.size) return;
      putAllAway();
      wake.current();
    };
    const rehidden = new MutationObserver(() => {
      if ([...prepped].some((key) => { const el = hosts.get(key); return el && isHidden(el); })) wake.current();
    });
    if (box.current) rehidden.observe(box.current, { subtree: true, attributes: true, attributeFilter: ["style"] });
    window.addEventListener("click", onTap, true);
    window.addEventListener("keydown", onTap, true);
    const refresh = () => {
      dirty = false;
      startTransition(() => setSt((s) => {
        const tick = { ...s.tick };
        for (const t of s.mounted) if (t !== s.active) tick[t] = (tick[t] ?? 0) + 1;
        return { ...s, tick };
      }));
    };
    const run = async () => {
      await new Promise((r) => window.setTimeout(r, 1200)); // the first screen comes first
      while (on) {
        await quietMoment();
        if (!on) return;
        const s = live.current;
        const from = s.active ? PATHS.indexOf(s.active) : 0;
        // Nearest first: the two a swipe can reach, then the rest.
        const order = [1, -1, 2, -2].map((d) => PATHS[(from + d + PATHS.length) % PATHS.length]!);
        const next = order.find((t) => !s.mounted.includes(t) || s.stale.includes(t));
        const asks = unanswered(qc, seen);
        if (asks.length) {
          const q = asks[0]!;
          seen.add(q.queryHash);
          await q.fetch().catch(() => undefined);
        } else if (next && s.active !== next) {
          const old = hosts.get(next);
          if (old && prepped.has(next)) putAway(next, old);
          startTransition(() => setSt((c) => (c.active === next ? c : {
            ...c,
            mounted: c.mounted.includes(next) ? c.mounted : [...c.mounted, next],
            gen: { ...c.gen, [next]: (c.gen[next] ?? 0) + 1 },
            warm: { ...c.warm, [next]: true },
            stale: c.stale.filter((t) => t !== next),
          })));
          await new Promise((r) => window.setTimeout(r, 250));
        } else if (dirty) {
          refresh();
          await new Promise((r) => window.setTimeout(r, 400));
        } else if (prepNext()) {
          await new Promise((r) => window.setTimeout(r, 60));
        } else {
          await new Promise<void>((r) => { wake.current = r; }); // nothing to do: sleep until something changes
        }
      }
    };
    void run();
    return () => {
      on = false;
      unsub();
      rehidden.disconnect();
      window.removeEventListener("click", onTap, true);
      window.removeEventListener("keydown", onTap, true);
    };
  }, [qc, setSt, box]);
}
