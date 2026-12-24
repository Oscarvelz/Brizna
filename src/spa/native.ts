/**
 * Brizna for Android (1.4.97): the WebView app (package com.oscarvelz.brizna, source in android/) puts
 * `window.BriznaNative` on the page. Everything in this file is feature-detected: in a browser or the installed PWA
 * there is no BriznaNative, startNative() returns at once and nothing here runs, so the web app behaves exactly as before.
 *
 * What the bridge does inside the app:
 * - Back: the phone's Back asks BriznaBack(); Brizna's own history (useBackClose sheets, jump-back glides, screens)
 *   handles it exactly as in Chrome. When nothing moves (first screen) the app hears atRoot() and shows
 *   "Pulsa atrás otra vez para salir".
 * - Status/navigation bar colours follow the theme (meta theme-color at the top, the dock colour at the bottom).
 * - Downloads (PDF, hoja, copia JSON): a blob link is handed to the app and saved in Downloads/Brizna.
 * - Share: navigator.share with files goes to the Android share sheet. Printing goes to Android's print dialog.
 * - Fingerprint: WebAuthn does not work in a plain WebView, so device-lock.ts asks the phone's BiometricPrompt.
 * - "A inglés" (android-3): lib/translate.ts asks translate(); ML Kit translates on the phone (model downloaded once).
 * - "Dictar" (android-4): lib/dictate.ts asks dictate(); the phone's speech recognizer listens (on-device first) and
 *   streams partial text; Android's microphone permission is asked the first time.
 * - "Del teléfono" (android-11): lib/contacts.ts asks pickContacts(); the shell opens the system's contact picker
 *   and reads only the entry the user picks (no contacts permission, the rest of the address book is never seen).
 * - Reminders and the "Hoy" widget: lib/native-plan.ts works out the schedule and hands it over (setSchedule/setWidget).
 */

export type BriznaNativeBridge = {
  version(): string;
  versionCode?(): number;
  setBars(top: string, bottom: string, darkTop: boolean, darkBottom: boolean): void;
  atRoot(msg: string): void;
  takeRoute?(): string;
  canAuth(): string;
  authenticate(id: string, title: string, subtitle: string): void;
  /** android-12 (Ola 5, BZ-8): cancela el prompt de huella/PIN de ese id
   *  (CancellationSignal); la cáscara contesta por el evento de siempre. */
  authenticateCancel?(id: string): void;
  saveBegin(name: string, mime: string): string;
  saveChunk(id: string, b64: string): string;
  saveEnd(id: string, msgTemplate: string): string;
  shareBegin?(): string;
  shareFile?(id: string, name: string, mime: string): string;
  shareChunk?(id: string, b64: string): string;
  shareEnd?(id: string, title: string, text: string): string;
  print?(title: string): void;
  setSchedule?(json: string): string;
  notifyStatus?(): string;
  requestNotify?(): void;
  requestBattery?(): void;
  requestExact?(): void;
  openAppSettings?(): void;
  /** android-22: "granted" / "denied". Its presence means the shell answers the page's camera request; before it, never. */
  cameraState?(): string;
  testNotify?(delayMs: number, title: string, body: string): void;
  setWidget?(json: string): string;
  /** android-3: Spanish → English with ML Kit on the phone; replies with CustomEvent "briznanative-translate". */
  translate?(id: string, text: string): void;
  translateState?(): string;
  /** android-4: "Dictar" with the phone's speech recognizer; replies with CustomEvent "briznanative-dictate". */
  dictate?(id: string, lang: string): void;
  dictateStop?(id: string): void;
  dictateCancel?(): void;
  dictateState?(): string;
  /** android-11: "Del teléfono" — the shell opens the system's contact picker (the WebView's own
   *  navigator.contacts picker fails on real phones); replies with CustomEvent "briznanative-contacts". */
  pickContacts?(id: string, multiple: boolean): void;
  pickContactsCancel?(): void;
};

type W = Window & { BriznaNative?: BriznaNativeBridge; BriznaBack?: () => string; __bzNativeOn?: boolean };

export function native(): BriznaNativeBridge | null {
  if (typeof window === "undefined") return null;
  const n = (window as W).BriznaNative;
  return n && typeof n.version === "function" ? n : null;
}

export const inAndroidApp = (): boolean => native() !== null;

const en = () => typeof document !== "undefined" && document.documentElement.lang === "en";

/* ---------- fingerprint ---------- */

export function nativeCanAuth(): boolean {
  const n = native();
  try { return !!n && n.canAuth() === "yes"; } catch { return false; }
}

/** Asks the phone's own biometric prompt (fingerprint/face, with the phone's PIN as fallback). Resolves false on cancel. */
export function nativeAuth(): Promise<boolean> {
  const n = native();
  if (!n) return Promise.resolve(false);
  const id = Math.random().toString(36).slice(2);
  return new Promise((resolve) => {
    /* Ola 5 (BZ-8): el plazo ya no mata un prompt vivo. A los 30 s la web
     * pide a la cáscara CANCELAR el prompt (authenticateCancel) y sigue
     * esperando su contestación — la cáscara contesta también cuando el
     * prompt se cierra por cualquier causa. Un acierto tardío dentro del
     * margen cuenta: antes, teclear el PIN con calma (>30 s) autenticaba
     * bien y la app lo tiraba a la basura porque la promesa ya había
     * resuelto false. La red de 90 s solo cubre una cáscara que muera sin
     * contestar nada (la lección C4 sigue: nunca colgar para siempre). */
    let settled = false;
    const done = (ok: boolean) => {
      if (settled) return;
      settled = true;
      clearTimeout(askCancel);
      clearTimeout(net);
      window.removeEventListener("briznanative-auth", on);
      resolve(ok);
    };
    const on = (e: Event) => {
      const d = (e as CustomEvent<{ id: string; ok: boolean }>).detail;
      if (!d || d.id !== id) return;
      done(!!d.ok);
    };
    const askCancel = setTimeout(() => {
      try { n.authenticateCancel?.(id); } catch { /* cáscara vieja: queda la red */ }
    }, 30_000);
    const net = setTimeout(() => done(false), 90_000);
    window.addEventListener("briznanative-auth", on);
    try {
      n.authenticate(id, en() ? "Unlock Brizna" : "Desbloquear Brizna", en() ? "Use your fingerprint or your screen lock" : "Usa tu huella o el bloqueo de pantalla");
    } catch {
      done(false);
    }
  });
}

/* ---------- contacts (android-11) ---------- */

export type NativePickedContact = {
  name?: string[];
  tel?: string[];
  address?: { addressLine?: string[]; city?: string; region?: string; postalCode?: string; country?: string }[];
};

/**
 * "Del teléfono" inside the app: the shell opens the phone's own contact picker and hands back only
 * the picked entries, in the Web Contacts API shape. Returns null when the shell has no picker
 * (browser, PWA, or an older shell), so the caller falls back to navigator.contacts.
 * Rejects with Error("contacts-cancelled") when the user backs out, Error("contacts-failed") otherwise.
 */
/* Ola 5 (BZ-7): una elección que llega cuando su promesa ya no vive (la red
 * de seguridad venció, o la cáscara la entrega tras recrearse) no se tira:
 * se reenvía por «briznanative-contacts-late» y el formulario que la pidió
 * la aplica igual que una elección a tiempo. */
const livePickIds = new Set<string>();
let lastPickId: string | null = null;
let pickLateArmed = false;
function armPickLate() {
  if (pickLateArmed || typeof window === "undefined") return;
  pickLateArmed = true;
  window.addEventListener("briznanative-contacts", (e) => {
    const d = (e as CustomEvent<{ id: string; ok: boolean; contacts?: NativePickedContact[] }>).detail;
    if (!d || !d.ok || !d.contacts?.length) return;
    if (d.id !== lastPickId || livePickIds.has(d.id)) return;
    window.dispatchEvent(new CustomEvent("briznanative-contacts-late", { detail: { contacts: d.contacts } }));
  });
}

export function nativePickContacts(multiple: boolean): Promise<NativePickedContact[]> | null {
  const n = native();
  if (!n?.pickContacts) return null;
  const pick = n.pickContacts.bind(n);
  const id = Math.random().toString(36).slice(2);
  armPickLate();
  lastPickId = id;
  livePickIds.add(id);
  return new Promise((resolve, reject) => {
    /* Ola 5 (BZ-7): la web ya no rechaza mientras el selector viva. Antes,
     * a los 120 s la promesa rechazaba con el selector AÚN ABIERTO y la
     * elección que llegaba después se descartaba en silencio. Ahora la
     * cáscara contesta siempre: la elección, la cancelación, o su evento
     * propio de «selector cerrado sin elección» (error "closed", que el
     * formulario trata como cancelación: silencio). La red de 10 minutos
     * solo cubre una cáscara que muera sin contestar nada. */
    const timer = setTimeout(() => {
      cleanup();
      try { n.pickContactsCancel?.(); } catch { /* the shell is gone anyway */ }
      reject(new Error("contacts-failed"));
    }, 600_000);
    const on = (e: Event) => {
      const d = (e as CustomEvent<{ id: string; ok: boolean; error?: string; contacts?: NativePickedContact[] }>).detail;
      if (!d || d.id !== id) return;
      cleanup();
      if (d.ok) resolve(d.contacts ?? []);
      else reject(new Error(d.error === "cancelled" || d.error === "closed" ? "contacts-cancelled" : "contacts-failed"));
    };
    const cleanup = () => {
      clearTimeout(timer);
      livePickIds.delete(id);
      window.removeEventListener("briznanative-contacts", on);
    };
    window.addEventListener("briznanative-contacts", on);
    try {
      pick(id, multiple);
    } catch {
      cleanup();
      reject(new Error("contacts-failed"));
    }
  });
}

/* ---------- reminders status (Ajustes, Notificaciones) ---------- */

export type NativeNotifyStatus = {
  permission: "granted" | "denied" | "ask";
  exact: boolean;
  battery: boolean;
  samsung: boolean;
  widget: boolean;
  next: number;
  count: number;
};

export function nativeNotifyStatus(): NativeNotifyStatus | null {
  const n = native();
  if (!n?.notifyStatus) return null;
  try { return JSON.parse(n.notifyStatus()) as NativeNotifyStatus; } catch { return null; }
}

/* Ola 4 (BZ-48): la última entrega del plan a la cáscara (avisos/widget)
 * que falló dos veces seguidas queda anotada aquí; Ajustes › Notificaciones
 * la enseña, porque notifyStatus() solo puede contar lo viejo que la
 * cáscara sí guardó. */
export const NATIVE_DELIVERY_FAIL_KEY = "bz.native.lastfail";
export type NativeDeliveryFail = { at: number; what: "schedule" | "widget" };
export function nativeDeliveryFail(): NativeDeliveryFail | null {
  try {
    const raw = localStorage.getItem(NATIVE_DELIVERY_FAIL_KEY);
    if (!raw) return null;
    const parsed = JSON.parse(raw) as NativeDeliveryFail;
    return parsed && (parsed.what === "schedule" || parsed.what === "widget") ? parsed : null;
  } catch { return null; }
}

/* ---------- back ---------- */

function installBack(n: BriznaNativeBridge) {
  const w = window as W;
  const root = () => {
    try { n.atRoot(en() ? "Press back again to close Brizna" : "Pulsa atrás otra vez para salir"); } catch { /* ignore */ }
  };
  /* Ola 5 (BZ-28): «raíz» ya no se decide por reloj. Antes, Back esperaba
   * 400 ms a que algo se moviera y, si el teléfono era lento, declaraba
   * raíz con la navegación en marcha — y la segunda pulsación, la natural
   * de «esto no se movió», cerraba la app. Ahora el router conoce su
   * índice: cada entrada lleva `__TSR_index` en history.state, y los pasos
   * propios (hojas bzSheet, saltos bzJump) viajan marcados en el mismo
   * estado. Raíz es exactamente: índice 0 y ningún paso propio encima.
   * Todo lo demás es navegación, tarde lo que tarde. */
  w.BriznaBack = () => {
    const st = (window.history.state ?? {}) as { __TSR_index?: number; bzSheet?: number; bzJump?: boolean };
    const idx = typeof st.__TSR_index === "number" ? st.__TSR_index : 0;
    if (idx > 0 || st.bzSheet != null || st.bzJump) {
      history.back();
    } else {
      root();
    }
    return "ok";
  };
}

/* ---------- system bar colours ---------- */

function rgb(c: string): [number, number, number] | null {
  const m = c.match(/rgba?\(([^)]+)\)/);
  if (m) { const p = m[1].split(/[ ,/]+/).filter(Boolean).map(Number); return [p[0] | 0, p[1] | 0, p[2] | 0]; }
  const h = c.trim().match(/^#([0-9a-f]{6})$/i);
  return h ? [parseInt(h[1].slice(0, 2), 16), parseInt(h[1].slice(2, 4), 16), parseInt(h[1].slice(4, 6), 16)] : null;
}
const isDark = (v: [number, number, number]) => 0.2126 * v[0] + 0.7152 * v[1] + 0.0722 * v[2] < 140;

/** The opaque colour of the widest thing at the bottom edge (the dock), else the page background. */
function bottomColor(): string | null {
  let el = document.elementFromPoint(Math.round(innerWidth / 2), innerHeight - 2) as HTMLElement | null;
  while (el) {
    if (el.getBoundingClientRect().width >= innerWidth * 0.92) {
      const cs = getComputedStyle(el);
      const m = cs.backgroundColor.match(/rgba?\(([^)]+)\)/);
      if (m) { const p = m[1].split(/[ ,/]+/).filter(Boolean).map(Number); if ((p.length > 3 ? p[3] : 1) >= 0.5) return `rgb(${p[0] | 0}, ${p[1] | 0}, ${p[2] | 0})`; }
    }
    el = el.parentElement;
  }
  return null;
}

function installBars(n: BriznaNativeBridge) {
  let last = "";
  let queued = 0;
  const apply = () => {
    queued = 0;
    const meta = document.querySelector('meta[name="theme-color"]') as HTMLMetaElement | null;
    const top = meta?.content || "#000000";
    // AMOLED night: both bars pure black (the dock is black too; never the day linen behind the page).
    const amoled = document.documentElement.classList.contains("theme-amoled");
    const bottom = amoled ? "#000000" : bottomColor() || top;
    const t = rgb(top), b = rgb(bottom);
    if (!t || !b) return;
    const key = `${top}|${bottom}`;
    if (key === last) return;
    last = key;
    try { n.setBars(`rgb(${t.join(",")})`, `rgb(${b.join(",")})`, isDark(t), isDark(b)); } catch { /* ignore */ }
  };
  const soon = () => { if (!queued) queued = window.setTimeout(apply, 160); };
  new MutationObserver(soon).observe(document.documentElement, { attributes: true, childList: true, subtree: true, attributeFilter: ["content", "data-theme", "data-palette", "class", "style"] });
  addEventListener("scroll", soon, { passive: true });
  addEventListener("resize", soon);
  document.addEventListener("visibilitychange", soon);
  soon();
}

/* ---------- downloads, share, print ---------- */

function b64(bytes: Uint8Array): string {
  let s = "";
  for (let i = 0; i < bytes.length; i += 0x8000) s += String.fromCharCode(...bytes.subarray(i, i + 0x8000));
  return btoa(s);
}
const CH = 384 * 1024;

/* Ola 4 (BZ-9): un guardado por el puente ya no es fire-and-forget. saveBlob
 * devuelve una promesa que SOLO resuelve cuando saveEnd contesta "ok" y
 * rechaza (NativeSaveError) ante cualquier "error" del camino; y cada
 * guardado deja su veredicto en un registro por nombre de archivo para que
 * quien lo pidió (save-file.ts) lo espere antes de cantar «guardado». */
const saveOutcomes = new Map<string, Promise<boolean>>();
/* Quién pidió el guardado y espera el veredicto (save-file.ts): si reclama,
 * él anuncia el fallo con su propio mensaje; si nadie reclama (un clic de
 * descarga suelto), el fallo lo anuncia NativeHost por el evento de abajo. */
const saveClaimed = new Set<string>();

export function nativeSaveOutcome(name: string): Promise<boolean> | null {
  const outcome = saveOutcomes.get(name) ?? null;
  if (outcome) saveClaimed.add(name);
  return outcome;
}

function saveFailed(): Error {
  const err = new Error("native save failed");
  err.name = "NativeSaveError";
  return err;
}

async function saveBlob(n: BriznaNativeBridge, name: string, blob: Blob): Promise<void> {
  let settle: (ok: boolean) => void = () => undefined;
  const outcome = new Promise<boolean>((resolve) => { settle = resolve; });
  saveOutcomes.set(name, outcome);
  const finish = (ok: boolean) => {
    settle(ok);
    window.setTimeout(() => { if (saveOutcomes.get(name) === outcome) { saveOutcomes.delete(name); saveClaimed.delete(name); } }, 60_000);
  };
  try {
    const id = n.saveBegin(name || "Brizna", blob.type && blob.type !== "application/octet-stream" ? blob.type : guessMime(name));
    if (!id || id.startsWith("error")) throw saveFailed();
    const bytes = new Uint8Array(await blob.arrayBuffer());
    for (let i = 0; i < bytes.length; i += CH) {
      if (n.saveChunk(id, b64(bytes.subarray(i, i + CH))) !== "ok") throw saveFailed();
    }
    if (n.saveEnd(id, en() ? "Saved in Downloads › Brizna: %s" : "Guardado en Descargas › Brizna: %s") !== "ok") throw saveFailed();
    finish(true);
  } catch (err) {
    finish(false);
    throw err;
  }
}

function guessMime(name: string): string {
  const ext = name.toLowerCase().split(".").pop() || "";
  return ({ pdf: "application/pdf", json: "application/json", csv: "text/csv", xlsx: "application/vnd.openxmlformats-officedocument.spreadsheetml.sheet", xls: "application/vnd.ms-excel", zip: "application/zip", png: "image/png", jpg: "image/jpeg", jpeg: "image/jpeg", txt: "text/plain" } as Record<string, string>)[ext] || "application/octet-stream";
}

function installDownloads(n: BriznaNativeBridge) {
  // Brizna revokes its blob URL a few seconds after a.click(); keep the Blob itself so the app can still read it.
  const blobs = new Map<string, Blob>();
  const make = URL.createObjectURL.bind(URL);
  const revoke = URL.revokeObjectURL.bind(URL);
  URL.createObjectURL = (obj: Blob | MediaSource) => {
    const u = make(obj);
    if (obj instanceof Blob) blobs.set(u, obj);
    return u;
  };
  URL.revokeObjectURL = (u: string) => {
    window.setTimeout(() => { blobs.delete(u); revoke(u); }, 60_000);
  };
  /* Arranca un guardado y vigila su veredicto: si falla y nadie lo reclamó
   * (el clic venía suelto, sin un llamador esperando), el fallo se anuncia
   * por evento para que NativeHost lo enseñe — nunca muere en silencio —
   * y se ofrece la descarga normal del navegador dejando pasar el clic
   * original una vez (cura recetada para BZ-9). Quien reclamó el veredicto
   * avisa por su cuenta y no recibe ni el evento ni el segundo clic. */
  const startWatchedSave = (name: string, saving: Promise<void>, refire?: () => void) => {
    void saving.catch(() => undefined);
    void (async () => {
      for (let i = 0; i < 50 && !saveOutcomes.has(name); i++) await new Promise((r) => window.setTimeout(r, 100));
      const outcome = saveOutcomes.get(name);
      if (!outcome) return;
      const ok = await outcome;
      if (ok) return;
      // Un macrociclo basta: quien espera el veredicto lo reclama en la
      // misma tarea del clic (save-file.ts llama nativeSaveOutcome al
      // momento); pasado ese respiro, un no-reclamado es un clic suelto.
      await new Promise((r) => window.setTimeout(r, 0));
      if (!saveClaimed.has(name)) {
        window.dispatchEvent(new CustomEvent("brizna-save-failed", { detail: { name } }));
        refire?.();
      }
    })();
  };
  const rawClick = HTMLAnchorElement.prototype.click;
  const bypass = new WeakSet<HTMLAnchorElement>();
  const take = (a: HTMLAnchorElement): boolean => {
    if (bypass.has(a)) return false;
    if (!a.hasAttribute("download")) return false;
    const href = a.href || "";
    const name = a.getAttribute("download") || "Brizna";
    const refire = () => { bypass.add(a); rawClick.call(a); };
    if (href.startsWith("blob:")) {
      const blob = blobs.get(href);
      if (blob) { startWatchedSave(name, saveBlob(n, name, blob), refire); return true; }
      startWatchedSave(name, fetch(href).then((r) => r.blob()).then((b) => saveBlob(n, name, b)), refire);
      return true;
    }
    if (href.startsWith("data:")) {
      startWatchedSave(name, fetch(href).then((r) => r.blob()).then((b) => saveBlob(n, name, b)), refire);
      return true;
    }
    return false;
  };
  HTMLAnchorElement.prototype.click = function (this: HTMLAnchorElement) {
    if (take(this)) return;
    rawClick.call(this);
  };
  document.addEventListener("click", (e) => {
    const a = (e.target as Element | null)?.closest?.("a[download]") as HTMLAnchorElement | null;
    if (a && take(a)) e.preventDefault();
  }, true);
}

function installShare(n: BriznaNativeBridge) {
  if (!n.shareBegin || !n.shareFile || !n.shareChunk || !n.shareEnd) return;
  const nav = navigator as Navigator & { share?: (d: ShareData) => Promise<void>; canShare?: (d?: ShareData) => boolean };
  // Ola 4 (BZ-54): un fallo del puente NO es una cancelación del usuario.
  // Lleva nombre propio (ShareError) para que quien comparte lo distinga
  // del AbortError verdadero y pueda avisar y ofrecer guardar el archivo.
  const shareFail = (): Error => {
    const err = new Error("share bridge failed");
    err.name = "ShareError";
    return err;
  };
  const share = async (d: ShareData = {}) => {
    const id = n.shareBegin!();
    if (!id || id === "error") throw shareFail();
    for (const f of d.files ?? []) {
      if (n.shareFile!(id, f.name || "Brizna", f.type || guessMime(f.name)) !== "ok") throw shareFail();
      const bytes = new Uint8Array(await f.arrayBuffer());
      for (let i = 0; i < bytes.length; i += CH) {
        if (n.shareChunk!(id, b64(bytes.subarray(i, i + CH))) !== "ok") throw shareFail();
      }
    }
    const text = [d.text, d.url].filter(Boolean).join("\n");
    if (n.shareEnd!(id, d.title ?? "", text) !== "ok") throw shareFail();
  };
  try {
    Object.defineProperty(nav, "share", { configurable: true, value: share });
    Object.defineProperty(nav, "canShare", { configurable: true, value: (d?: ShareData) => Boolean(d && (d.files?.length || d.text || d.url || d.title)) });
  } catch { /* ignore */ }
}

function installPrint(n: BriznaNativeBridge) {
  if (!n.print) return;
  // WebView has no print dialog of its own: Android's print dialog takes the page (print CSS applies); the app sends
  // "afterprint" when the dialog is done so Brizna puts its print pages away.
  window.print = () => { try { n.print!(document.title || "Brizna"); } catch { dispatchEvent(new Event("afterprint")); } };
}

/* ---------- start ---------- */

export function startNative() {
  const n = native();
  const w = typeof window !== "undefined" ? (window as W) : null;
  if (!n || !w || w.__bzNativeOn) return;
  w.__bzNativeOn = true;
  document.documentElement.dataset.android = "";
  installBack(n);
  installBars(n);
  installDownloads(n);
  installShare(n);
  installPrint(n);
}
