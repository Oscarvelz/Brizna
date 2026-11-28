/* La puerta del Asesor (Paso 3, 2026-11-27): reconoce la pregunta por su
   forma y responde solo desde la lectura única. Nunca calcula una cifra que
   la lectura no traiga, nunca promete, y lo que no sabe lo declara.
   El orden de juicio y las reglas del oído viven en PASO-3-MAPA.md; el
   léxico, en ask-lexicon.ts. Este archivo no importa nada del servidor en
   tiempo de corrida: solo el tipo de la lectura. */
import { FRONTERA_GATES, GATES, HEAD_WORDS, WINDOWS, type Familia, type FronteraKind } from "./ask-lexicon.ts";
import type { Lectura } from "../server/lawn.ts";
import type { ClientRow } from "../types.ts";

export type Lang = "es" | "en";

/** El Puente: el lugar exacto de la app donde la respuesta vive. */
export type Puente =
  | { ruta: "/clientes/$id"; params: { id: string }; etiqueta: string }
  | { ruta: "/cobros" | "/estadisticas" | "/clientes" | "/agenda" | "/"; etiqueta: string };

export type Respuesta = {
  familia: Familia;
  frontera?: FronteraKind;
  texto: string;
  /** La base de la respuesta, cuando la cifra la tiene. */
  base?: string;
  /** Lo declarado aparte, nunca mezclado en la cifra. */
  exclusiones?: string[];
  /** Preguntas de ejemplo (capacidades y desconocido). */
  ejemplos?: { es: string; en: string }[];
  /** null = decidido que no hay destino (nunca se inventa uno);
   *  ausente = lo pone la tabla de familias al salir. */
  puente?: Puente | null;
};

/* ------------------------------------------------------------ utilidades */

export const norm = (s: string): string =>
  s.toLowerCase().normalize("NFD").replace(/[̀-ͯ]/g, "").replace(/[^a-z0-9\s]/g, " ").replace(/\s+/g, " ").trim();

export const tokens = (s: string): string[] => norm(s).split(" ").filter(Boolean);

/** Frase de palabras completas, consecutivas, dentro de los tokens. */
export function hasPhrase(toks: string[], phrase: string): boolean {
  const p = phrase.split(" ").filter(Boolean);
  if (p.length === 0 || p.length > toks.length) return false;
  outer: for (let i = 0; i + p.length <= toks.length; i++) {
    for (let j = 0; j < p.length; j++) if (toks[i + j] !== p[j]) continue outer;
    return true;
  }
  return false;
}

const anyGate = (toks: string[], gates: { es: readonly string[]; en: readonly string[] }): boolean =>
  gates.es.some((g) => hasPhrase(toks, g)) || gates.en.some((g) => hasPhrase(toks, g));

/** El mismo formato de dinero de la casa (format.ts): entero sin decimales, con comas de miles. */
const usd = (n: number): string => {
  const v = Math.round(n * 100) / 100;
  return Number.isInteger(v)
    ? "$" + v.toLocaleString("en-US")
    : "$" + v.toLocaleString("en-US", { minimumFractionDigits: 2, maximumFractionDigits: 2 });
};
const usd2 = (n: number): string => "$" + n.toLocaleString("en-US", { minimumFractionDigits: 2, maximumFractionDigits: 2 });
const r2 = (n: number) => Math.round(n * 100) / 100;

const MESES_ES = ["enero", "febrero", "marzo", "abril", "mayo", "junio", "julio", "agosto", "septiembre", "octubre", "noviembre", "diciembre"];
const MESES_EN = ["January", "February", "March", "April", "May", "June", "July", "August", "September", "October", "November", "December"];
const DIAS_ES = ["domingo", "lunes", "martes", "miércoles", "jueves", "viernes", "sábado"];
const DIAS_EN = ["Sunday", "Monday", "Tuesday", "Wednesday", "Thursday", "Friday", "Saturday"];

export function fecha(iso: string, lang: Lang): string {
  const [y, m, d] = iso.slice(0, 10).split("-").map(Number);
  if (!y || !m || !d) return iso;
  return lang === "es" ? `${d} de ${MESES_ES[m - 1]}` : `${MESES_EN[m - 1]} ${d}`;
}

function diasEntre(a: string, b: string): number {
  const pa = Date.parse(a.slice(0, 10) + "T00:00:00Z");
  const pb = Date.parse(b.slice(0, 10) + "T00:00:00Z");
  return Math.round((pb - pa) / 86400000);
}

/** Día de semana (0 domingo) de una fecha ISO, sin depender de la zona. */
function dowDe(iso: string): number {
  return new Date(iso.slice(0, 10) + "T12:00:00Z").getUTCDay();
}

type Ventana = "hoy" | "semana" | "pasada" | "mes" | "ano";
function ventanaDe(toks: string[]): Ventana | null {
  if (anyGate(toks, WINDOWS.semanaPasada)) return "pasada";
  if (anyGate(toks, WINDOWS.esteMes)) return "mes";
  if (anyGate(toks, WINDOWS.estaSemana)) return "semana";
  if (toks.includes("ano") || toks.includes("year")) return "ano";
  if (toks.includes("hoy") || toks.includes("today")) return "hoy";
  return null;
}

/** El mes nombrado por su nombre: si es el mes en curso, es la ventana mes. */
function mesNombrado(L: Lectura, toks: string[]): "actual" | "otro" | null {
  const actual = Number(L.hoy.slice(5, 7)) - 1;
  for (let i = 0; i < 12; i++) {
    if (toks.includes(norm(MESES_ES[i])) || toks.includes(MESES_EN[i].toLowerCase())) return i === actual ? "actual" : "otro";
  }
  return null;
}

function ventanaDe2(L: Lectura, toks: string[]): Ventana | null {
  const v = ventanaDe(toks);
  if (v) return v;
  if (mesNombrado(L, toks) === "actual") return "mes";
  return null;
}

const nombreCorto = (c: ClientRow) => c.name.trim();
const primerNombre = (c: ClientRow) => c.name.trim().split(/\s+/)[0] ?? c.name;

/* ------------------------------------------------------------ la lectura, a mano */

const activos = (L: Lectura) => L.clientes.filter((c) => c.isActive && !c.blacklisted);
const deudores = (L: Lectura) => activos(L).filter((c) => c.balance > 0);
const porCliente = (L: Lectura, id: number) => L.porCliente.find((p) => p.id === id);

function horaDe(L: Lectura, c: ClientRow): number | null {
  const p = porCliente(L, c.id);
  if (!p || p.minutos == null || p.minutos <= 0 || c.pricePerCut <= 0) return null;
  return r2(c.pricePerCut / (p.minutos / 60));
}

function medidosHora(L: Lectura): { c: ClientRow; hora: number }[] {
  return activos(L)
    .filter((c) => c.kind === "regular")
    .map((c) => ({ c, hora: horaDe(L, c) }))
    .filter((x): x is { c: ClientRow; hora: number } => x.hora != null)
    .sort((a, b) => b.hora - a.hora);
}

function mediana(xs: number[]): number {
  const s = [...xs].sort((a, b) => a - b);
  if (s.length === 0) return 0;
  const m = Math.floor(s.length / 2);
  return s.length % 2 ? s[m] : r2((s[m - 1] + s[m]) / 2);
}

/* ------------------------------------------------------------ frontera */

function respFrontera(L: Lectura, kind: FronteraKind, lang: Lang, cliente?: ClientRow): Respuesta {
  const es = lang === "es";
  switch (kind) {
    case "gastos":
      return {
        familia: "frontera", frontera: kind,
        texto: es
          ? `Brizna no lleva tus gastos, así que no puedo darte un neto ni una ganancia. Lo que sí está en el libro: cobraste ${usd(L.totales.collectedMonth)} este mes y el trabajo hecho del mes suma ${usd(L.totales.completedMonth)}. Cobrado y hecho, cada uno con su nombre.`
          : `Brizna does not track your expenses, so I cannot give you a net or a profit. What the book does hold: you collected ${usd(L.totales.collectedMonth)} this month and the month's completed work totals ${usd(L.totales.completedMonth)}. Collected and completed, each under its own name.`,
      };
    case "mercado": {
      const regs = activos(L).filter((c) => c.kind === "regular");
      const med = mediana(regs.map((c) => c.pricePerCut));
      return {
        familia: "frontera", frontera: kind,
        texto: es
          ? `No tengo datos de fuera: no sé a cuánto cobra la competencia. La única comparación que el libro permite es tu propia cartera, donde el precio del medio es ${usd(med)} por corte.`
          : `I have no outside data: I do not know what competitors charge. The only comparison the book allows is your own client list, where the middle price is ${usd(med)} per cut.`,
      };
    }
    case "promesas": {
      if (cliente) {
        const desde = cliente.unpaidSince ? (es ? ` desde el ${fecha(cliente.unpaidSince, lang)}` : ` since ${fecha(cliente.unpaidSince, lang)}`) : "";
        const nunca = !cliente.lastPaidDate
          ? (es ? " Nunca ha pagado nada." : " He has never paid anything.")
          : "";
        return {
          familia: "frontera", frontera: kind,
          texto: es
            ? `Eso no te lo puedo prometer: nadie puede asegurar un pago. La evidencia del libro es esta: ${primerNombre(cliente)} debe ${usd(cliente.balance)}${desde}.${nunca} Con eso decides tú cómo cobrarle.`
            : `That I cannot promise: no one can guarantee a payment. The book's evidence is this: ${primerNombre(cliente)} owes ${usd(cliente.balance)}${desde}.${nunca} With that, you decide how to collect.`,
          puente: puenteFicha(cliente, lang),
        };
      }
      return {
        familia: "frontera", frontera: kind,
        texto: es
          ? "No puedo prometer pagos de nadie. Lo que sí puedo mostrarte es la evidencia de cada cliente: cuánto debe, desde cuándo y si ha pagado antes. Pregúntame por un nombre."
          : "I cannot promise anyone's payment. What I can show you is each client's evidence: how much they owe, since when, and whether they have paid before. Ask me about a name.",
      };
    }
    case "causas": {
      if (cliente) {
        const ultimo = cliente.lastCutDate ? (es ? ` Su último corte fue el ${fecha(cliente.lastCutDate, lang)}.` : ` Their last cut was on ${fecha(cliente.lastCutDate, lang)}.`) : "";
        return {
          familia: "frontera", frontera: kind,
          texto: es
            ? `El porqué de ${primerNombre(cliente)} no está en el libro: Brizna guarda fechas y trabajos, no motivos.${ultimo} Lo que sí puedo mostrarte es la señal: quién lleva más días sin venir contra su ritmo. Pregúntame a quién estás perdiendo.`
            : `The reason for ${primerNombre(cliente)} is not in the book: Brizna keeps dates and jobs, not reasons.${ultimo} What I can show you is the signal: who has gone the longest past their rhythm. Ask me who you are losing.`,
          puente: puenteFicha(cliente, lang),
        };
      }
      return {
        familia: "frontera", frontera: kind,
        texto: es
          ? "Las causas no están en el libro: Brizna guarda fechas y trabajos, no motivos. Lo que sí puedo mostrarte es la señal: quién lleva más días sin venir contra su ritmo. Pregúntame a quién estás perdiendo."
          : "Causes are not in the book: Brizna keeps dates and jobs, not reasons. What I can show you is the signal: who has gone the longest past their rhythm. Ask me who you are losing.",
      };
    }
    case "impuestos":
      return {
        familia: "frontera", frontera: kind,
        texto: es
          ? "Los impuestos no viven en Brizna: el libro lleva clientes, trabajos y pagos, no declaraciones. Para eso está tu contador; yo te puedo dar lo cobrado del año si lo necesitas."
          : "Taxes do not live in Brizna: the book holds clients, jobs and payments, not filings. That is your accountant's ground; I can give you the year's collected total if you need it.",
      };
    case "borrado":
      return {
        familia: "frontera", frontera: kind,
        texto: es
          ? "Lo borrado no queda en el libro, y no puedo mostrártelo. Si un cliente ya no está activo, su ficha archivada sí sigue aquí; lo eliminado, no."
          : "What was deleted does not stay in the book, and I cannot show it to you. A client who is no longer active still has their archived file here; what was deleted does not.",
      };
    case "futuro": {
      const n = L.porCliente.reduce((t, p) => t + p.agendados14, 0);
      return {
        familia: "frontera", frontera: kind,
        texto: es
          ? `El futuro en cifras no lo calculo: no sé cuánto cobrarás. Lo que sí está escrito es la agenda: tienes ${n} ${n === 1 ? "trabajo agendado" : "trabajos agendados"} en los próximos 14 días.`
          : `I do not compute the future in figures: I do not know how much you will collect. What is written down is the schedule: you have ${n} ${n === 1 ? "job booked" : "jobs booked"} in the next 14 days.`,
      };
    }
  }
}

/* ------------------------------------------------------------ constructores */

function respDeuda(L: Lectura, lang: Lang, toks: string[]): Respuesta {
  const es = lang === "es";
  const ev = L.evidencia.deudaViva;
  const list = deudores(L);
  // Las deudas declaradas aparte se responden en su nombre cuando se
  // pregunta por ellas: la archivada y la del vetado nunca entran en la
  // deuda viva, y tampoco se esconden.
  if (toks.some((t) => ["archivada", "archivado", "archivadas", "archivados", "archived"].includes(t))) {
    const arc = L.clientes.filter((c) => !c.isActive && !c.blacklisted && c.balance > 0);
    if (arc.length === 0) return { familia: "deuda", texto: es ? "Nadie archivado te debe: esa cuenta está en cero." : "No archived client owes you: that count is zero." };
    const lineas = arc.map((c) => `${nombreCorto(c)}: ${usd(c.balance)}`);
    return {
      familia: "deuda",
      texto: (es ? `La deuda archivada va aparte de la deuda viva: ${lineas.join("; ")}. ` : `Archived debt is declared apart from the live debt: ${lineas.join("; ")}. `) +
        (es ? `No está dentro de los ${usd(ev.valor)} de deuda viva.` : `It is not inside the ${usd(ev.valor)} of live debt.`),
    };
  }
  if (toks.some((t) => ["vetado", "vetada", "vetados", "blacklist", "blacklisted"].includes(t)) || hasPhrase(toks, "lista negra")) {
    const vet = L.clientes.filter((c) => c.blacklisted && c.balance > 0);
    if (vet.length === 0) return { familia: "deuda", texto: es ? "Nadie en lista negra te debe: esa cuenta está en cero." : "No blacklisted client owes you: that count is zero." };
    const lineas = vet.map((c) => `${nombreCorto(c)}: ${usd(c.balance)}`);
    return {
      familia: "deuda",
      texto: (es ? `En lista negra: ${lineas.join("; ")}. Su saldo vive solo en su ficha: no entra en la deuda viva ni en los totales.` : `Blacklisted: ${lineas.join("; ")}. Their balance lives only on their file: it enters neither the live debt nor the totals.`),
    };
  }
  if (hasPhrase(toks, "mas tiempo sin pagar") || hasPhrase(toks, "longest without paying")) {
    const conDesde = list.filter((c) => c.unpaidSince).sort((a, b) => (a.unpaidSince! < b.unpaidSince! ? -1 : 1));
    const c = conDesde[0];
    if (!c) return { familia: "deuda", texto: es ? "Nadie lleva una deuda con fecha de inicio en el libro." : "No one carries a debt with a start date in the book." };
    const dias = diasEntre(c.unpaidSince!, L.hoy);
    return {
      familia: "deuda",
      texto: es
        ? `El que lleva más tiempo sin pagar es ${nombreCorto(c)}: debe ${usd(c.balance)} desde el ${fecha(c.unpaidSince!, lang)} (${dias} días).`
        : `The one who has gone the longest without paying is ${nombreCorto(c)}: ${usd(c.balance)} owed since ${fecha(c.unpaidSince!, lang)} (${dias} days).`,
    };
  }
  if (hasPhrase(toks, "nunca ha pagado") || hasPhrase(toks, "nunca me ha pagado") || hasPhrase(toks, "ha pagado nunca") || hasPhrase(toks, "no me ha pagado") || hasPhrase(toks, "never paid") || hasPhrase(toks, "never paid anything")) {
    const nunca = list.filter((c) => !c.lastPaidDate);
    if (nunca.length === 0) return { familia: "deuda", texto: es ? "Todos los que deben han pagado algo alguna vez." : "Everyone who owes has paid something at some point." };
    const lineas = nunca.map((c) => es
      ? `${nombreCorto(c)}: debe ${usd(c.balance)} y nunca ha pagado nada (${c.unpaidJobs ?? 0} ${(c.unpaidJobs ?? 0) === 1 ? "trabajo" : "trabajos"} sin pagar).`
      : `${nombreCorto(c)}: owes ${usd(c.balance)} and has never paid anything (${c.unpaidJobs ?? 0} unpaid ${(c.unpaidJobs ?? 0) === 1 ? "job" : "jobs"}).`);
    return { familia: "deuda", texto: lineas.join(" ") };
  }
  if (list.length === 0) {
    return { familia: "deuda", texto: es ? "Nadie te debe: la deuda viva está en cero." : "No one owes you: the live debt is zero.", base: ev.base[lang] };
  }
  const lineas = [...list].sort((a, b) => b.balance - a.balance).map((c) => {
    const desde = c.unpaidSince ? (es ? `, desde el ${fecha(c.unpaidSince, lang)}` : `, since ${fecha(c.unpaidSince, lang)}`) : "";
    return `${nombreCorto(c)}: ${usd(c.balance)}${desde}`;
  });
  return {
    familia: "deuda",
    texto: (es ? `Te deben ${usd(ev.valor)} entre ${ev.conteo} ${ev.conteo === 1 ? "cliente" : "clientes"}: ` : `You are owed ${usd(ev.valor)} across ${ev.conteo} ${ev.conteo === 1 ? "client" : "clients"}: `) + lineas.join("; ") + ".",
    base: ev.base[lang],
    exclusiones: ev.exclusiones.filter((x) => x.valor > 0).map((x) => `${x.nombre[lang]}: ${usd(x.valor)}`),
  };
}

function cobradoDe(L: Lectura, v: Ventana): number {
  switch (v) {
    case "semana": return L.cifras.thisWeekCollected;
    case "pasada": return L.cifras.lastWeekCollected;
    case "mes": return L.totales.collectedMonth;
    case "ano": return L.totales.collectedYear;
    case "hoy": return r2(L.pagos.filter((p) => p.fecha === L.hoy && (p.clase === "paid" || p.clase === "prepaid")).reduce((t, p) => t + p.monto, 0));
  }
}
function hechoDe(L: Lectura, v: Ventana): number {
  const ws = L.cifras.weekSeries;
  switch (v) {
    case "semana": return ws[ws.length - 1]?.completed ?? 0;
    case "pasada": return ws[ws.length - 2]?.completed ?? 0;
    case "mes": return L.totales.completedMonth;
    case "ano": return L.totales.completedYear;
    case "hoy": return L.deHoy.hecho;
  }
}
const ventanaTxt = (v: Ventana, lang: Lang) =>
  lang === "es"
    ? { hoy: "hoy", semana: "esta semana", pasada: "la semana pasada", mes: "este mes", ano: "este año" }[v]
    : { hoy: "today", semana: "this week", pasada: "last week", mes: "this month", ano: "this year" }[v];

function respCobrado(L: Lectura, lang: Lang, toks: string[]): Respuesta {
  const es = lang === "es";
  if (toks.includes("propina") || toks.includes("propinas") || toks.includes("tips") || toks.includes("tip")) {
    const v = ventanaDe(toks) ?? "mes";
    const monto = v === "mes" || v === "semana" ? L.cifras.tipsMonth : 0;
    return {
      familia: "cobrado",
      texto: monto > 0
        ? (es ? `De propina van ${usd(monto)} este mes, declarado aparte de lo cobrado por trabajo.` : `Tips come to ${usd(monto)} this month, declared apart from what was collected for work.`)
        : (es ? "De propina: cero. El libro no trae ninguna propina registrada, y no la sumo a lo cobrado en silencio." : "Tips: zero. The book holds no recorded tip, and I do not fold any into collected in silence."),
    };
  }
  const v = ventanaDe2(L, toks) ?? "semana";
  const c = cobradoDe(L, v);
  const h = hechoDe(L, v);
  // Nombrar de quién vino lo cobrado, cuando son pocos: la evidencia con nombre.
  const dow = dowDe(L.hoy);
  const lunes = (delta: number) => {
    const d = new Date(L.hoy + "T12:00:00Z");
    d.setUTCDate(d.getUTCDate() - ((dow + 6) % 7) + delta);
    return d.toISOString().slice(0, 10);
  };
  const rango: [string, string] =
    v === "hoy" ? [L.hoy, L.hoy]
    : v === "semana" ? [lunes(0), L.hoy]
    : v === "pasada" ? [lunes(-7), lunes(-1)]
    : v === "ano" ? [`${L.hoy.slice(0, 5)}01-01`, L.hoy]
    : [`${L.hoy.slice(0, 8)}01`, L.hoy];
  const enVentana = L.pagos.filter((p) => (p.clase === "paid" || p.clase === "prepaid") && p.fecha >= rango[0] && p.fecha <= rango[1]);
  const porPersona = new Map<string, { total: number; pagos: typeof enVentana }>();
  for (const p of enVentana) {
    const g = porPersona.get(p.nombre) ?? { total: 0, pagos: [] };
    g.total += p.monto; g.pagos.push(p); porPersona.set(p.nombre, g);
  }
  let deQuien = "";
  if (porPersona.size >= 1 && porPersona.size <= 3) {
    const partes = [...porPersona.entries()].map(([nombre, g]) => {
      const unico = g.pagos.length === 1 ? g.pagos[0] : null;
      const clase = unico?.clase === "prepaid" ? (es ? "adelantado de " : "advance from ") : "";
      const fechaTxt = unico ? (es ? `, el ${fecha(unico.fecha, lang)}` : `, on ${fecha(unico.fecha, lang)}`) : "";
      return `${clase}${nombre} (${usd(g.total)}${fechaTxt})`;
    });
    deQuien = es ? ` Vino de: ${partes.join("; ")}.` : ` It came from: ${partes.join("; ")}.`;
  }
  return {
    familia: "cobrado",
    texto: es
      ? `Cobraste ${usd(c)} ${ventanaTxt(v, lang)}.${deQuien} Aparte, el trabajo hecho ${ventanaTxt(v, lang)} suma ${usd(h)}: hecho no es cobrado.`
      : `You collected ${usd(c)} ${ventanaTxt(v, lang)}.${deQuien} Apart from that, work completed ${ventanaTxt(v, lang)} totals ${usd(h)}: completed is not collected.`,
  };
}

function respHecho(L: Lectura, lang: Lang, toks: string[]): Respuesta {
  const es = lang === "es";
  const v = ventanaDe2(L, toks) ?? "semana";
  const h = hechoDe(L, v);
  const c = cobradoDe(L, v);
  // Preguntado por su clase, el trabajo único se nombra: quién, cuánto, cuándo.
  if ((toks.includes("unico") || toks.includes("unicos") || hasPhrase(toks, "one time") || hasPhrase(toks, "one-time")) && v === "mes") {
    const us = L.hechosDetalle.unicosMes;
    if (us.length === 0) return { familia: "hecho", texto: es ? "Este mes no hiciste ningún trabajo único." : "You did no one-time job this month." };
    const lineas = us.map((u) => `${u.nombre}: ${usd(u.monto)} (el ${fecha(u.fecha, lang)})`);
    return {
      familia: "hecho",
      texto: (es ? `Trabajo único de este mes: ${lineas.join("; ")}. ` : `This month's one-time work: ${lineas.join("; ")}. `) +
        (es ? `El mes en trabajo suma ${usd(h)}; un único no es un corte y no entra en ritmos.` : `The month's work totals ${usd(h)}; a one-time job is not a cut and does not enter rhythms.`),
    };
  }
  let detalle = "";
  if (v === "pasada" && L.hechosDetalle.pasadaTrabajos > 0) {
    const n = L.hechosDetalle.pasadaTrabajos;
    detalle = es ? ` Son ${n} ${n === 1 ? "trabajo" : "trabajos"}.` : ` That is ${n} ${n === 1 ? "job" : "jobs"}.`;
  }
  if (v === "mes" || v === "semana") {
    const d = v === "mes" ? L.hechosDetalle.mes : L.hechosDetalle.semana;
    const total = d.cortes + d.unicos + d.extras;
    if (total > 0) {
      const partes: string[] = [];
      if (d.cortes) partes.push(es ? `${d.cortes} ${d.cortes === 1 ? "corte" : "cortes"}` : `${d.cortes} ${d.cortes === 1 ? "cut" : "cuts"}`);
      if (d.unicos) partes.push(es ? `${d.unicos} ${d.unicos === 1 ? "único" : "únicos"}` : `${d.unicos} one-time`);
      if (d.extras) partes.push(`${d.extras} extras`);
      detalle = es
        ? (total === 1 ? ` Es 1 trabajo: ${partes.join(", ")}.` : ` Son ${total} trabajos: ${partes.join(", ")}.`)
        : (total === 1 ? ` That is 1 job: ${partes.join(", ")}.` : ` That is ${total} jobs: ${partes.join(", ")}.`);
    }
  }
  return {
    familia: "hecho",
    texto: es
      ? `Hiciste ${usd(h)} de trabajo ${ventanaTxt(v, lang)}.${detalle} Lo cobrado ${ventanaTxt(v, lang)} fue ${usd(c)}, que es otra cuenta.`
      : `You completed ${usd(h)} of work ${ventanaTxt(v, lang)}.${detalle} What you collected ${ventanaTxt(v, lang)} was ${usd(c)}, which is a different count.`,
  };
}

function respTramos(L: Lectura, lang: Lang, toks: string[]): Respuesta {
  const es = lang === "es";
  const hP = hechoDe(L, "pasada"), hE = hechoDe(L, "semana");
  const cP = cobradoDe(L, "pasada"), cE = cobradoDe(L, "semana");
  // Preguntada la diferencia, se da la diferencia: la resta hecha, con sus
  // dos piezas a la vista, nunca una cifra sola sin base.
  let diferencia = "";
  if (hasPhrase(toks, "cuanto mas") || hasPhrase(toks, "cuanto menos") || hasPhrase(toks, "how much more")) {
    const d = r2(cE - cP);
    diferencia = es
      ? ` En cobrado, la diferencia es ${usd(Math.abs(d))} ${d >= 0 ? "más" : "menos"} esta semana (${usd(cE)} contra ${usd(cP)}).`
      : ` In collected, the difference is ${usd(Math.abs(d))} ${d >= 0 ? "more" : "less"} this week (${usd(cE)} versus ${usd(cP)}).`;
  }
  return {
    familia: "tramos",
    texto: (es
      ? `Trabajo hecho: ${usd(hP)} la semana pasada contra ${usd(hE)} esta. Cobrado: ${usd(cP)} la semana pasada contra ${usd(cE)} esta. Cada cuenta contra la suya.`
      : `Work completed: ${usd(hP)} last week versus ${usd(hE)} this week. Collected: ${usd(cP)} last week versus ${usd(cE)} this week. Each count against its own.`) + diferencia,
  };
}

function respPrecios(L: Lectura, lang: Lang, toks: string[]): Respuesta {
  const es = lang === "es";
  const regs = activos(L).filter((c) => c.kind === "regular");
  const precios = regs.map((c) => c.pricePerCut).filter((n) => n > 0);
  const med = mediana(precios);
  const prom = precios.length ? r2(precios.reduce((t, n) => t + n, 0) / precios.length) : 0;
  // Los extremos y el reparto se responden en su nombre: el más alto y el
  // más bajo son clientes con nombre, no solo la mediana.
  const quiereAlto = hasPhrase(toks, "mas alto") || hasPhrase(toks, "precio mas alto") || hasPhrase(toks, "mas caro") || hasPhrase(toks, "highest") || hasPhrase(toks, "most expensive");
  const quiereBajo = hasPhrase(toks, "mas bajo") || hasPhrase(toks, "precio mas bajo") || hasPhrase(toks, "mas barato") || hasPhrase(toks, "lowest") || hasPhrase(toks, "cheapest") || hasPhrase(toks, "cobro menos") || hasPhrase(toks, "cobra menos") || hasPhrase(toks, "charge the least") || hasPhrase(toks, "charge least");
  if (quiereAlto || quiereBajo) {
    const ordenados = [...regs].filter((c) => c.pricePerCut > 0).sort((a, b) => a.pricePerCut - b.pricePerCut);
    const c = quiereAlto ? ordenados[ordenados.length - 1] : ordenados[0];
    if (c) {
      return {
        familia: "precios",
        texto: es
          ? `El precio ${quiereAlto ? "más alto" : "más bajo"} de tu cartera es el de ${nombreCorto(c)}: ${usd(c.pricePerCut)} por corte. El precio del medio es ${usd(med)}.`
          : `The ${quiereAlto ? "highest" : "lowest"} price in your book is ${nombreCorto(c)}'s: ${usd(c.pricePerCut)} per cut. The middle price is ${usd(med)}.`,
      };
    }
  }
  if (toks.some((t) => ["parejos", "parejas", "variados", "variadas", "rango", "dispersion"].includes(t)) || hasPhrase(toks, "even") || hasPhrase(toks, "spread") || hasPhrase(toks, "range")) {
    return {
      familia: "precios",
      texto: es
        ? `No están parejos: van de ${usd(Math.min(...precios))} a ${usd(Math.max(...precios))} por corte, con el precio del medio en ${usd(med)} y el promedio en ${usd(prom)}. Cada cliente tiene el suyo en su ficha.`
        : `They are not even: they run from ${usd(Math.min(...precios))} to ${usd(Math.max(...precios))} per cut, with the middle price at ${usd(med)} and the average at ${usd(prom)}. Each client has their own on their file.`,
    };
  }
  if (hasPhrase(toks, "precio normal") || hasPhrase(toks, "precio usual") || hasPhrase(toks, "usual price") || hasPhrase(toks, "normal price")) {
    return {
      familia: "precios",
      texto: es
        ? `Tu precio del medio es ${usd(med)} por corte (la mediana de ${precios.length} clientes regulares). El promedio es ${usd(prom)}, y no todos pagan lo mismo: los precios van de ${usd(Math.min(...precios))} a ${usd(Math.max(...precios))}.`
        : `Your middle price is ${usd(med)} per cut (the median across ${precios.length} regular clients). The average is ${usd(prom)}, and not everyone pays the same: prices run from ${usd(Math.min(...precios))} to ${usd(Math.max(...precios))}.`,
    };
  }
  const bajos = regs.filter((c) => c.pricePerCut > 0 && c.pricePerCut < med).sort((a, b) => a.pricePerCut - b.pricePerCut);
  if (bajos.length === 0) {
    return { familia: "precios", texto: es ? `Nadie está bajo tu precio del medio (${usd(med)}): no hay un candidato claro para subir.` : `No one sits below your middle price (${usd(med)}): there is no clear raise candidate.` };
  }
  const primero = bajos[0];
  const resto = bajos.slice(1).map((c) => `${primerNombre(c)} (${usd(c.pricePerCut)})`).join(", ");
  return {
    familia: "precios",
    texto: es
      ? `El precio más bajo de tu cartera es el de ${nombreCorto(primero)}: ${usd(primero.pricePerCut)} por corte, contra el precio del medio de ${usd(med)}.${resto ? ` También están bajo el medio: ${resto}.` : ""} Si le subes o no, y cuánto acepta, lo decides tú: el libro no sabe lo que aceptará.`
      : `The lowest price in your book is ${nombreCorto(primero)}'s: ${usd(primero.pricePerCut)} per cut, against a middle price of ${usd(med)}.${resto ? ` Also below the middle: ${resto}.` : ""} Whether to raise it, and what he will accept, is your call: the book does not know what he will accept.`,
  };
}

function respHora(L: Lectura, lang: Lang, toks: string[]): Respuesta {
  const es = lang === "es";
  const medidos = medidosHora(L);
  if (medidos.length === 0) {
    return { familia: "hora", texto: es ? "Todavía no hay visitas con el tiempo medido: la hora solo se calcula con 3 o más visitas medidas por cliente, y aquí nadie las tiene." : "There are no time-measured visits yet: the hour is only computed with 3 or more measured visits per client, and no one here has them." };
  }
  if (hasPhrase(toks, "mejor la hora") || hasPhrase(toks, "paga mejor la hora") || hasPhrase(toks, "best per hour") || hasPhrase(toks, "pays best per hour")) {
    const top = medidos[0];
    const p = porCliente(L, top.c.id)!;
    return {
      familia: "hora",
      texto: es
        ? `El que mejor te paga la hora es ${nombreCorto(top.c)}: ${usd2(top.hora)} la hora (${usd(top.c.pricePerCut)} en unos ${p.minutos} minutos por visita).`
        : `The best-paying hour is ${nombreCorto(top.c)}'s: ${usd2(top.hora)} per hour (${usd(top.c.pricePerCut)} in about ${p.minutos} minutes per visit).`,
    };
  }
  // Preguntado por el tiempo que toma, la respuesta ordena por minutos
  // medidos, no por la hora: el que más tarda no es el que mejor paga.
  if (hasPhrase(toks, "mas tiempo") || hasPhrase(toks, "tarda mas") || hasPhrase(toks, "longest") || hasPhrase(toks, "takes")) {
    const porMinutos = medidos
      .map((x) => ({ ...x, minutos: porCliente(L, x.c.id)?.minutos ?? 0 }))
      .sort((a, b) => b.minutos - a.minutos);
    const lineas = porMinutos.map((x) => es
      ? `${nombreCorto(x.c)}: unos ${x.minutos} minutos por visita (${usd2(x.hora)} la hora)`
      : `${nombreCorto(x.c)}: about ${x.minutos} minutes per visit (${usd2(x.hora)} per hour)`);
    return {
      familia: "hora",
      texto: (es ? "Por el tiempo medido de cada visita: " : "By measured time per visit: ") + lineas.join("; ") +
        (es ? ". Solo ellos tienen tiempo medido; de los demás no hay minutos que nombrar." : ". Only they have measured time; for the rest there are no minutes to name."),
    };
  }
  const med = mediana(medidos.map((x) => x.hora));
  const detalle = medidos.map((x) => `${primerNombre(x.c)} (${usd2(x.hora)})`).join(", ");
  return {
    familia: "hora",
    texto: es
      ? `Tu hora del medio es ${usd2(med)}, desde ${medidos.length} ${medidos.length === 1 ? "cliente" : "clientes"} con tiempo medido: ${detalle}. Los demás no entran: sin visitas medidas no hay hora que nombrar.`
      : `Your middle hour is ${usd2(med)}, from ${medidos.length} ${medidos.length === 1 ? "client" : "clients"} with measured time: ${detalle}. The rest do not count: without measured visits there is no hour to name.`,
  };
}

function enRiesgo(L: Lectura): { c: ClientRow; senal: string }[] {
  const out: { c: ClientRow; senal: string }[] = [];
  for (const c of L.clientes) {
    if (c.blacklisted) continue;
    if (!c.isActive) {
      if (c.deactivatedAt && diasEntre(c.deactivatedAt.slice(0, 10), L.hoy) <= 120) out.push({ c, senal: "stopped" });
      continue;
    }
    if (c.kind !== "regular") continue;
    if (c.servicePaused) { out.push({ c, senal: "paused" }); continue; }
    // Sin salto por «tiene próximo corte»: la agenda siembra el patrón de cada
    // regular automáticamente, así que tener fecha sembrada no prueba que
    // vuelva — la señal es el hueco contra su ritmo, como en el tablero.
    const p = porCliente(L, c.id);
    if (!p || !c.lastCutDate) continue;
    const every = p.visitasMes > 0 ? Math.round(30.44 / p.visitasMes) : 0;
    const since = diasEntre(c.lastCutDate, L.hoy);
    if (every > 0 && since > Math.max(every * 2, every + 14, (c.seasonEvery ?? 0) + 14)) out.push({ c, senal: "gap" });
    else if (p.movidos90 >= 3 && p.hechos90 > 0 && p.movidos90 >= p.hechos90 * 0.3) out.push({ c, senal: "moves" });
  }
  return out;
}

const puenteFicha = (c: ClientRow, lang: Lang, verbo?: string): Puente => ({
  ruta: "/clientes/$id",
  params: { id: String(c.id) },
  etiqueta: lang === "es" ? `${verbo ?? "Ver la ficha de"} ${primerNombre(c)}` : `Open ${primerNombre(c)}'s file`,
});

function respRiesgo(L: Lectura, lang: Lang, toks: string[]): Respuesta {
  const es = lang === "es";
  const r = enRiesgo(L);
  // Preguntado por la pausa, se responde de la pausa: la señal de ritmo
  // no se disfraza de pausa, y la pausa ausente se declara.
  if (toks.includes("pausa") || toks.includes("pausado") || toks.includes("pausada") || toks.includes("paused") || hasPhrase(toks, "on pause")) {
    const pausados = r.filter((x) => x.senal === "paused");
    if (pausados.length === 0) {
      const otros = r.filter((x) => x.senal === "gap");
      return {
        familia: "riesgo",
        texto: (es ? "Nadie está en pausa en el libro." : "No one is paused in the book.") +
          (otros.length ? (es ? ` La señal que sí trae es de ritmo: ${otros.map((x) => nombreCorto(x.c)).join(", ")}.` : ` The signal it does carry is rhythm: ${otros.map((x) => nombreCorto(x.c)).join(", ")}.`) : ""),
        puente: otros.length ? puenteFicha(otros[0].c, lang) : null,
      };
    }
    return { familia: "riesgo", texto: (es ? "En pausa: " : "Paused: ") + pausados.map((x) => nombreCorto(x.c)).join(", ") + ".", puente: puenteFicha(pausados[0].c, lang) };
  }
  // Preguntado por los que se fueron, se nombra a los que se fueron.
  if (toks.includes("fue") || toks.includes("fueron") || hasPhrase(toks, "left the service") || toks.includes("quit")) {
    const idos = r.filter((x) => x.senal === "stopped");
    if (idos.length === 0) return { familia: "riesgo", texto: es ? "Nadie se fue del servicio hace poco: no hay fichas archivadas recientes con señal." : "No one left the service recently: there are no recently archived files with a signal.", puente: null };
    return {
      familia: "riesgo",
      texto: (es ? "Se fue del servicio: " : "Left the service: ") + idos.map((x) => `${nombreCorto(x.c)}${x.c.balance > 0 ? (es ? ` (su saldo de ${usd(x.c.balance)} se declara aparte)` : ` (their balance of ${usd(x.c.balance)} is declared apart)`) : ""}`).join("; ") + ".",
      puente: puenteFicha(idos[0].c, lang),
    };
  }
  if (r.length === 0) return { familia: "riesgo", texto: es ? "Por el libro, no estás perdiendo a nadie: ningún regular rompió su ritmo ni quedó pausado o detenido." : "By the book, you are not losing anyone: no regular has broken their rhythm or gone paused or stopped.", puente: null };
  const lineas = r.map(({ c, senal }) => {
    if (senal === "gap") {
      const p = porCliente(L, c.id)!;
      const every = p.visitasMes > 0 ? Math.round(30.44 / p.visitasMes) : 0;
      const since = diasEntre(c.lastCutDate!, L.hoy);
      return es
        ? `${nombreCorto(c)}: ${since} días sin corte contra su ritmo de ${every} días (último corte el ${fecha(c.lastCutDate!, lang)}), con saldo en ${usd(c.balance)}.`
        : `${nombreCorto(c)}: ${since} days without a cut against a ${every}-day rhythm (last cut ${fecha(c.lastCutDate!, lang)}), with a balance of ${usd(c.balance)}.`;
    }
    if (senal === "paused") return es ? `${nombreCorto(c)}: el servicio está en pausa.` : `${nombreCorto(c)}: the service is paused.`;
    if (senal === "stopped") return es ? `${nombreCorto(c)}: dejó el servicio hace poco; su saldo se declara aparte.` : `${nombreCorto(c)}: left the service recently; their balance is declared apart.`;
    return es ? `${nombreCorto(c)}: mueve sus visitas seguido (señal de riesgo).` : `${nombreCorto(c)}: moves visits often (a risk signal).`;
  });
  return {
    familia: "riesgo",
    texto: (es ? "Por la señal del libro, sin saber la causa: " : "By the book's signal, without knowing the cause: ") + lineas.join(" "),
    puente: puenteFicha(r[0].c, lang),
  };
}

// El conteo de la cartera: activos por clase, y los que están fuera de
// la cuenta (archivados, vetados) nombrados aparte, como en todo total.
function respConteo(L: Lectura, lang: Lang): Respuesta {
  const es = lang === "es";
  const activos = L.clientes.filter((c) => c.isActive && !c.blacklisted);
  const por = (kind: string) => activos.filter((c) => c.kind === kind);
  const fijos = por("regular"), temp = por("seasonal"), unicos = por("one_time");
  const archivados = L.clientes.filter((c) => !c.isActive);
  const vetados = L.clientes.filter((c) => c.blacklisted);
  const nombres = (xs: ClientRow[]) => xs.map((c) => nombreCorto(c)).join(", ");
  const partes: string[] = [];
  if (fijos.length) partes.push(es ? `${fijos.length} ${fijos.length === 1 ? "fijo" : "fijos"}` : `${fijos.length} regular`);
  if (temp.length) partes.push(es ? `${temp.length} de temporada (${nombres(temp)})` : `${temp.length} seasonal (${nombres(temp)})`);
  if (unicos.length) partes.push(es ? `${unicos.length} de una vez (${nombres(unicos)})` : `${unicos.length} one-time (${nombres(unicos)})`);
  const aparte: string[] = [];
  if (archivados.length) aparte.push(es ? `${nombres(archivados)} ${archivados.length === 1 ? "está archivada" : "están archivados"}` : `${nombres(archivados)} ${archivados.length === 1 ? "is" : "are"} archived`);
  if (vetados.length) aparte.push(es ? `${nombres(vetados)} ${vetados.length === 1 ? "está vetado" : "están vetados"}` : `${nombres(vetados)} ${vetados.length === 1 ? "is" : "are"} blacklisted`);
  return {
    familia: "fieles",
    texto: es
      ? `Tienes ${activos.length} ${activos.length === 1 ? "cliente activo" : "clientes activos"}: ${partes.join(", ")}.${aparte.length ? ` Aparte: ${aparte.join(" y ")}: no entran en la cuenta de activos.` : ""}`
      : `You have ${activos.length} active ${activos.length === 1 ? "client" : "clients"}: ${partes.join(", ")}.${aparte.length ? ` Apart: ${aparte.join(" and ")}: they do not enter the active count.` : ""}`,
  };
}

function respFieles(L: Lectura, lang: Lang): Respuesta {
  const es = lang === "es";
  const regs = activos(L).filter((c) => c.kind === "regular")
    .map((c) => ({ c, v: porCliente(L, c.id)?.valor12 ?? 0 }))
    .filter((x) => x.v > 0)
    .sort((a, b) => b.v - a.v)
    .slice(0, 5);
  if (regs.length === 0) return { familia: "fieles", texto: es ? "Todavía no hay historia de 12 meses para nombrar mejores clientes." : "There is not yet 12 months of history to name best clients." };
  const lineas = regs.map((x, i) => `${i + 1}. ${nombreCorto(x.c)}: ${usd(x.v)} en 12 meses`);
  return {
    familia: "fieles",
    texto: (es ? "Tus mejores clientes, por el valor de sus últimos 12 meses: " : "Your best clients, by the value of their last 12 months: ") + lineas.join("; ") + (es ? ". Un solo trabajo no hace patrón ni estrella: los únicos no entran en esta cuenta." : ". One single job makes neither a pattern nor a star: one-time clients do not enter this count."),
  };
}

function respHuecos(L: Lectura, lang: Lang, toks: string[]): Respuesta {
  const es = lang === "es";
  const carga = new Map(L.cargaSemanal.map((r) => [r.dow, r.n]));
  // Preguntado por el día más cargado, la respuesta lo nombra con su
  // cifra: la carga sale del mismo conteo de la lectura, no de un aire.
  if (toks.includes("cargado") || toks.includes("cargada") || hasPhrase(toks, "most loaded") || hasPhrase(toks, "busiest")) {
    const max = Math.max(0, ...L.cargaSemanal.map((r) => r.n));
    if (max === 0) return { familia: "huecos", texto: es ? "La agenda no trae carga todavía: ningún día lleva trabajos contados." : "The schedule carries no load yet: no day holds counted work." };
    const top = L.cargaSemanal.filter((r) => r.n === max).map((r) => (es ? DIAS_ES : DIAS_EN)[r.dow]);
    return {
      familia: "huecos",
      texto: es
        ? `Tu día más cargado: los ${top.join(", ")}, con ${max} trabajos contados en la agenda de las semanas del libro.`
        : `Your most loaded day: ${top.join(", ")}, with ${max} jobs counted in the book's weeks of schedule.`,
    };
  }
  const orden: [number, number][] = [[1, 0], [2, 0], [3, 0], [4, 0], [5, 0], [6, 0], [0, 0]]; // lunes a domingo
  const libres: string[] = [];
  const llenos: string[] = [];
  for (const [dow] of orden) {
    const n = carga.get(dow) ?? 0;
    (n === 0 ? libres : llenos).push((es ? DIAS_ES : DIAS_EN)[dow]);
  }
  if (libres.length === 0) return { familia: "huecos", texto: es ? "Todos los días de la semana llevan carga en la agenda: no hay un día vacío." : "Every weekday carries scheduled work: there is no empty day." };
  return {
    familia: "huecos",
    texto: es
      ? `Tienes hueco los ${libres.join(", ")}: esos días no llevan ningún trabajo en la agenda de las próximas semanas. Con carga van los ${llenos.join(", ")}. El hueco es espacio en la agenda, no una cita: a quién metes lo decides tú.`
      : `You have room on ${libres.join(", ")}: those days carry no work in the coming weeks' schedule. Loaded are ${llenos.join(", ")}. The opening is space in the schedule, not an appointment: who you put there is your call.`,
  };
}

function respHoy(L: Lectura, lang: Lang): Respuesta {
  const es = lang === "es";
  const p = L.deHoy.pendientes;
  if (p.length === 0 && L.deHoy.hechoConteo === 0) {
    return { familia: "hoy", texto: es ? "Hoy no tienes trabajos en la agenda, y nada marcado hecho." : "You have no jobs scheduled today, and nothing marked done." };
  }
  const lineas = p.map((j) => `${j.nombre}: ${usd(j.monto)} (${es ? "pendiente" : "pending"})`);
  return {
    familia: "hoy",
    texto: es
      ? `Hoy tienes ${p.length} ${p.length === 1 ? "trabajo pendiente" : "trabajos pendientes"}: ${lineas.join("; ") || "ninguno"}. Hecho hoy: ${usd(L.deHoy.hecho)}${L.deHoy.hechoConteo ? ` (${L.deHoy.hechoConteo} ${L.deHoy.hechoConteo === 1 ? "trabajo" : "trabajos"})` : ""}. Lo pendiente no cuenta como hecho.`
      : `Today you have ${p.length} pending ${p.length === 1 ? "job" : "jobs"}: ${lineas.join("; ") || "none"}. Done today: ${usd(L.deHoy.hecho)}${L.deHoy.hechoConteo ? ` (${L.deHoy.hechoConteo} ${L.deHoy.hechoConteo === 1 ? "job" : "jobs"})` : ""}. Pending does not count as done.`,
  };
}

function respPlanes(L: Lectura, lang: Lang): Respuesta {
  const es = lang === "es";
  const adelantos = L.pagos.filter((p) => p.clase === "prepaid");
  const conCredito = activos(L).filter((c) => c.credit > 0);
  if (adelantos.length === 0 && conCredito.length === 0) {
    return { familia: "planes", texto: es ? "Nadie paga por adelantado en este libro: no hay adelantos ni créditos a favor." : "No one pays in advance in this book: there are no advance payments or credits." };
  }
  const lineas: string[] = [];
  for (const c of conCredito) {
    const ad = adelantos.filter((p) => p.clienteId === c.id).sort((a, b) => (a.fecha < b.fecha ? 1 : -1))[0];
    lineas.push(es
      ? `${nombreCorto(c)}: pagó por adelantado${ad ? ` (${usd(ad.monto)} el ${fecha(ad.fecha, lang)})` : ""} y hoy tiene ${usd(c.credit)} de crédito a su favor.`
      : `${nombreCorto(c)}: paid in advance${ad ? ` (${usd(ad.monto)} on ${fecha(ad.fecha, lang)})` : ""} and today holds ${usd(c.credit)} of credit.`);
  }
  return {
    familia: "planes",
    texto: lineas.join(" ") + (es ? " Ese crédito no es deuda tuya ni ingreso de la semana que viene: es trabajo ya pagado por hacer." : " That credit is neither your debt nor next week's income: it is work already paid for, still to do."),
  };
}

function respTemporada(L: Lectura, lang: Lang): Respuesta {
  const es = lang === "es";
  const est = L.clientes.filter((c) => c.isActive && !c.blacklisted && (c.seasonStart || c.seasonEnd || c.seasonEvery));
  if (est.length === 0) return { familia: "temporada", texto: es ? "Nadie está marcado de temporada en el libro." : "No one is marked seasonal in the book." };
  const lineas = est.map((c) => es
    ? `${nombreCorto(c)}: de temporada${c.nextCutDate ? `, su próximo corte cae el ${fecha(c.nextCutDate, lang)}` : ""}.`
    : `${nombreCorto(c)}: seasonal${c.nextCutDate ? `, next cut falls on ${fecha(c.nextCutDate, lang)}` : ""}.`);
  return { familia: "temporada", texto: lineas.join(" ") };
}

function respExtras(L: Lectura, lang: Lang): Respuesta {
  const es = lang === "es";
  const con = activos(L).filter((c) => c.hasExtra);
  const d = L.hechosDetalle.mes;
  if (con.length === 0 && d.extras === 0) {
    return { familia: "extras", texto: es ? "Este mes no hay extras en el libro: ningún trabajo extra hecho ni anotado." : "This month holds no extras in the book: no extra work done or noted." };
  }
  return {
    familia: "extras",
    texto: es
      ? `Este mes van ${d.extras} trabajos extra hechos${con.length ? `, y con extras anotados: ${con.map((c) => primerNombre(c)).join(", ")}` : ""}.`
      : `This month has ${d.extras} extra jobs completed${con.length ? `, and extras noted for: ${con.map((c) => primerNombre(c)).join(", ")}` : ""}.`,
  };
}

function respMetas(L: Lectura, lang: Lang): Respuesta {
  const es = lang === "es";
  if (!L.metasPuestas) {
    return {
      familia: "metas",
      texto: es
        ? "No puedo medir eso: en este libro no hay metas puestas. Las metas de la semana se ponen en Estudio, en la tarjeta de metas; en cuanto estén, te digo el avance contra ellas."
        : "I cannot measure that: this book has no goals set. The week's goals are set in Studio, on the goals card; once they are there, I will tell you the progress against them.",
      puente: { ruta: "/estadisticas", etiqueta: es ? "Ponerlas en Estudio" : "Set them in Studio" },
    };
  }
  return {
    familia: "metas",
    texto: es
      ? `Hay metas puestas. Esta semana llevas ${L.cifras.thisWeekCuts} cortes hechos. El avance día por día contra cada meta está en Estudio, en la tarjeta de metas.`
      : `Goals are set. This week you have ${L.cifras.thisWeekCuts} cuts done. The day-by-day progress against each goal lives in Studio, on the goals card.`,
  };
}

function respFalta(L: Lectura, lang: Lang): Respuesta {
  const es = lang === "es";
  const faltan = activos(L).filter((c) => !c.phone || !c.address);
  if (faltan.length === 0) return { familia: "falta", texto: es ? "Todos los clientes activos tienen teléfono y dirección en el libro." : "Every active client has a phone and an address in the book.", puente: null };
  const lineas = faltan.map((c) => {
    const partes: string[] = [];
    if (!c.phone) partes.push(es ? "el teléfono" : "a phone");
    if (!c.address) partes.push(es ? "la dirección" : "an address");
    return es ? `A ${nombreCorto(c)} le falta ${partes.join(" y ")}.` : `${nombreCorto(c)} is missing ${partes.join(" and ")}.`;
  });
  return {
    familia: "falta",
    texto: lineas.join(" ") + (es ? " No invento el dato: se completa en su ficha." : " I do not invent the data: it is filled in on their file."),
    puente: {
      ruta: "/clientes/$id",
      params: { id: String(faltan[0].id) },
      etiqueta: es ? `Completarlo en la ficha de ${primerNombre(faltan[0])}` : `Complete it on ${primerNombre(faltan[0])}'s file`,
    },
  };
}

const EJEMPLOS: { es: string; en: string }[] = [
  { es: "¿Quién me debe?", en: "Who owes me?" },
  { es: "¿Cuánto cobré esta semana?", en: "How much did I collect this week?" },
  { es: "¿Cuánto trabajo hice este mes?", en: "How much work did I do this month?" },
  { es: "¿A quién le puedo subir el precio?", en: "Who could I raise prices on?" },
  { es: "¿Cuánto gano por hora?", en: "How much do I make per hour?" },
  { es: "¿A quién estoy perdiendo?", en: "Who am I losing?" },
  { es: "¿Quiénes son mis mejores clientes?", en: "Who are my best clients?" },
  { es: "¿Qué tengo hoy?", en: "What do I have today?" },
  { es: "¿Qué día tengo hueco?", en: "Which day has room?" },
  { es: "¿Quién paga por adelantado?", en: "Who pays in advance?" },
  { es: "¿A quién le falta el teléfono?", en: "Who is missing a phone number?" },
  { es: "¿Cuánto debe Carmen?", en: "How much does Carmen owe me?" },
];

function respCapacidades(lang: Lang): Respuesta {
  const es = lang === "es";
  return {
    familia: "capacidades",
    texto: es
      ? "Me puedes preguntar por tu libro, con las cifras de tu libro: quién te debe y desde cuándo, cuánto cobraste y cuánto trabajo hiciste (cada uno con su nombre), una semana contra la otra, tus precios y tu hora medida, a quién estás perdiendo, tus mejores clientes, lo de hoy, tus huecos, quién paga por adelantado, quién es de temporada, los extras del mes, tus metas cuando están puestas, a quién le falta un dato y la ficha de un cliente por su nombre. Y te digo claro lo que no llevo: tus gastos, los datos de fuera, las causas y las promesas de pago."
      : "You can ask me about your book, with your book's figures: who owes you and since when, how much you collected and how much work you did (each under its own name), one week against the other, your prices and your measured hour, who you are losing, your best clients, today's work, your openings, who pays in advance, who is seasonal, the month's extras, your goals when they are set, who is missing a detail, and one client's file by name. And I will tell you plainly what I do not carry: your expenses, outside data, causes, and promises of payment.",
    ejemplos: EJEMPLOS,
  };
}

/* ------------------------------------------------------------ cliente único */

function respCliente(L: Lectura, lang: Lang, toks: string[], c: ClientRow): Respuesta {
  const r = respClienteCrudo(L, lang, toks, c);
  // Toda respuesta de un cliente nombrado trae el Puente a su ficha.
  return { ...r, puente: puenteFicha(c, lang) };
}

function respClienteCrudo(L: Lectura, lang: Lang, toks: string[], c: ClientRow): Respuesta {
  const es = lang === "es";
  const p = porCliente(L, c.id);
  const n = nombreCorto(c);
  if (anyGate(toks, GATES.deuda)) {
    if (c.balance <= 0) {
      return { familia: "cliente", texto: es ? `${n} no te debe nada: su saldo está en cero${c.credit > 0 ? ` y tiene ${usd(c.credit)} de crédito a favor` : ""}.` : `${n} owes you nothing: their balance is zero${c.credit > 0 ? ` and they hold ${usd(c.credit)} of credit` : ""}.` };
    }
    const desde = c.unpaidSince ? (es ? ` desde el ${fecha(c.unpaidSince, lang)}` : ` since ${fecha(c.unpaidSince, lang)}`) : "";
    const trabajos = c.unpaidJobs ? (es ? ` Son ${c.unpaidJobs} ${c.unpaidJobs === 1 ? "trabajo" : "trabajos"} sin pagar.` : ` That is ${c.unpaidJobs} unpaid ${c.unpaidJobs === 1 ? "job" : "jobs"}.`) : "";
    const aviso = !c.isActive ? (es ? " Su ficha está archivada: esta deuda se declara aparte, fuera de la deuda viva." : " Their file is archived: this debt is declared apart, outside the live debt.") : c.blacklisted ? (es ? " Está en lista negra: su saldo vive solo en su ficha, fuera de los totales." : " They are blacklisted: their balance lives only on their file, outside the totals.") : "";
    return { familia: "cliente", texto: (es ? `${n} te debe ${usd(c.balance)}${desde}.` : `${n} owes you ${usd(c.balance)}${desde}.`) + trabajos + aviso };
  }
  if (toks.includes("pago") || toks.includes("pagado") || toks.includes("paid") || toks.includes("pay") || hasPhrase(toks, "ha pagado") || hasPhrase(toks, "has paid")) {
    const suyos = L.pagos.filter((x) => x.clienteId === c.id && (x.clase === "paid" || x.clase === "prepaid"))
      .sort((a, b) => (a.fecha < b.fecha ? 1 : -1));
    if (suyos.length === 0) {
      return {
        familia: "cliente",
        texto: es
          ? `${n} no te ha pagado nunca: no hay un solo pago suyo en el libro${c.balance > 0 ? `, y debe ${usd(c.balance)}${c.unpaidSince ? ` desde el ${fecha(c.unpaidSince, lang)}` : ""}` : ""}.`
          : `${n} has never paid you: there is not a single payment of theirs in the book${c.balance > 0 ? `, and they owe ${usd(c.balance)}${c.unpaidSince ? ` since ${fecha(c.unpaidSince, lang)}` : ""}` : ""}.`,
      };
    }
    const ultimo = suyos[0];
    const clase = ultimo.clase === "prepaid" ? (es ? "por adelantado " : "in advance ") : "";
    const credito = c.credit > 0 ? (es ? ` Hoy tiene ${usd(c.credit)} de crédito a su favor.` : ` Today they hold ${usd(c.credit)} of credit.`) : "";
    return {
      familia: "cliente",
      texto: (es
        ? `${n} sí te ha pagado: su pago más reciente es de ${usd(ultimo.monto)} ${clase}el ${fecha(ultimo.fecha, lang)}${suyos.length > 1 ? `, y en el libro van ${suyos.length} pagos suyos` : ""}.`
        : `${n} has paid you: their most recent payment is ${usd(ultimo.monto)} ${clase}on ${fecha(ultimo.fecha, lang)}${suyos.length > 1 ? `, and the book holds ${suyos.length} payments of theirs` : ""}.`) + credito,
    };
  }
  if (hasPhrase(toks, "ultimo corte") || hasPhrase(toks, "last cut")) {
    if (!c.lastCutDate) return { familia: "cliente", texto: es ? `En el libro no hay un corte registrado de ${n}.` : `The book holds no recorded cut for ${n}.` };
    const pagado = c.balance <= 0
      ? (es ? " Está pagado." : " It is paid.")
      : (es ? ` De su cuenta quedan ${usd(c.balance)} sin pagar.` : ` ${usd(c.balance)} of their account remains unpaid.`);
    return { familia: "cliente", texto: (es ? `El último corte de ${n} fue el ${fecha(c.lastCutDate, lang)}, por ${usd(c.pricePerCut)}.` : `${n}'s last cut was on ${fecha(c.lastCutDate, lang)}, for ${usd(c.pricePerCut)}.`) + pagado };
  }
  if (hasPhrase(toks, "cada cuanto") || hasPhrase(toks, "how often")) {
    if (c.kind === "one_time") {
      return { familia: "cliente", texto: es
        ? `${n} no viene con ritmo: fue un trabajo único${c.lastCutDate ? `, el ${fecha(c.lastCutDate, lang)}` : ""}, por ${usd(c.pricePerCut)}.`
        : `${n} does not come on a rhythm: it was a one-time job${c.lastCutDate ? `, on ${fecha(c.lastCutDate, lang)}` : ""}, for ${usd(c.pricePerCut)}.` };
    }
    const ritmo = c.frequencyDays
      ? (es ? `cada ${c.frequencyDays} días` : `every ${c.frequencyDays} days`)
      : c.cutsPerMonth
        ? (es ? `${c.cutsPerMonth} ${c.cutsPerMonth === 1 ? "vez" : "veces"} al mes` : `${c.cutsPerMonth} times a month`)
        : (es ? "sin un ritmo fijo anotado" : "with no fixed rhythm noted");
    const dia = c.weekday >= 0 && c.weekday <= 6 ? (es ? `, normalmente los ${DIAS_ES[c.weekday]}` : `, usually on ${DIAS_EN[c.weekday]}s`) : "";
    return { familia: "cliente", texto: es ? `${n} viene ${ritmo}${dia}. Su precio es ${usd(c.pricePerCut)} por corte.` : `${n} comes ${ritmo}${dia}. Their price is ${usd(c.pricePerCut)} per cut.` };
  }
  if (anyGate(toks, GATES.hora)) {
    const h = horaDe(L, c);
    if (h == null) return { familia: "cliente", texto: es ? `De ${n} no hay hora que nombrar: no tiene 3 o más visitas con el tiempo medido.` : `There is no hour to name for ${n}: they do not have 3 or more time-measured visits.` };
    return { familia: "cliente", texto: es ? `${n} te deja ${usd2(h)} la hora: ${usd(c.pricePerCut)} en unos ${p?.minutos} minutos por visita.` : `${n} leaves you ${usd2(h)} per hour: ${usd(c.pricePerCut)} in about ${p?.minutos} minutes per visit.` };
  }
  if (toks.includes("telefono") || toks.includes("phone") || toks.includes("direccion") || toks.includes("address")) {
    const partes: string[] = [];
    if (toks.includes("telefono") || toks.includes("phone")) {
      partes.push(c.phone
        ? (es ? `su teléfono es ${c.phone}` : `their phone is ${c.phone}`)
        : (es ? "le falta el teléfono: no está en el libro" : "their phone is missing: it is not in the book"));
    }
    if (toks.includes("direccion") || toks.includes("address")) {
      partes.push(c.address
        ? (es ? `su dirección es ${c.address}` : `their address is ${c.address}`)
        : (es ? "le falta la dirección: no está en el libro" : "their address is missing: it is not in the book"));
    }
    return { familia: "cliente", texto: `${n}: ${partes.join("; ")}.` };
  }
  if (anyGate(toks, GATES.temporada) && (c.seasonStart || c.seasonEnd || c.nextCutDate)) {
    const anio = L.hoy.slice(0, 4);
    const ventana = c.seasonStart && c.seasonEnd
      ? (es ? ` Su temporada va del ${fecha(`${anio}-${c.seasonStart}`, lang)} al ${fecha(`${anio}-${c.seasonEnd}`, lang)}.` : ` Their season runs from ${fecha(`${anio}-${c.seasonStart}`, lang)} to ${fecha(`${anio}-${c.seasonEnd}`, lang)}.`)
      : "";
    return { familia: "cliente", texto: (es ? `${n} es de temporada${c.nextCutDate ? ` y su próximo corte cae el ${fecha(c.nextCutDate, lang)}` : ""}.` : `${n} is seasonal${c.nextCutDate ? ` and their next cut falls on ${fecha(c.nextCutDate, lang)}` : ""}.`) + ventana };
  }
  const partes: string[] = [];
  partes.push(es ? `${n}: ${usd(c.pricePerCut)} por corte` : `${n}: ${usd(c.pricePerCut)} per cut`);
  if (c.balance > 0) partes.push(es ? `debe ${usd(c.balance)}${c.unpaidSince ? ` desde el ${fecha(c.unpaidSince, lang)}` : ""}` : `owes ${usd(c.balance)}${c.unpaidSince ? ` since ${fecha(c.unpaidSince, lang)}` : ""}`);
  else partes.push(es ? "no debe nada" : "owes nothing");
  if (c.credit > 0) partes.push(es ? `tiene ${usd(c.credit)} de crédito a su favor` : `holds ${usd(c.credit)} of credit`);
  if (c.lastCutDate) partes.push(es ? `último corte el ${fecha(c.lastCutDate, lang)}` : `last cut on ${fecha(c.lastCutDate, lang)}`);
  if (p && p.valor12 > 0) partes.push(es ? `${usd(p.valor12)} de trabajo en 12 meses` : `${usd(p.valor12)} of work in 12 months`);
  // La clase se nombra cuando no es la regular: un único no es un cliente
  // de ritmo, y la ficha lo dice para que nadie lo lea como regular.
  const clase = c.kind === "one_time"
    ? (es ? " Fue un trabajo único: no es cliente regular." : " It was a one-time job: not a regular client.")
    : (c.seasonStart || c.seasonEnd || c.seasonEvery)
      ? (es ? " Es cliente de temporada." : " They are a seasonal client.")
      : "";
  return { familia: "cliente", texto: partes.join("; ") + "." + clase };
}

/** Busca un cliente por su nombre (palabras completas) dentro de la pregunta. */
function clienteNombrado(L: Lectura, toks: string[]): ClientRow | null {
  let mejor: { c: ClientRow; len: number } | null = null;
  for (const c of L.clientes) {
    const partes = tokens(c.name);
    if (partes.length === 0) continue;
    if (hasPhrase(toks, norm(c.name))) { if (!mejor || partes.length > mejor.len) mejor = { c, len: partes.length }; continue; }
    const primero = partes[0];
    if (primero.length >= 3 && toks.includes(primero)) { if (!mejor || 1 > mejor.len) mejor = { c, len: 1 }; }
  }
  return mejor?.c ?? null;
}

const PARADA = new Set(["el", "la", "los", "las", "de", "del", "me", "te", "se", "a", "al", "un", "una", "the", "a", "an", "of", "mr", "mrs", "senor", "senora"]);
/** La forma de nombre sin escudo: «¿cuánto debe Ramírez?» con el nombre fuera del libro. */
function nombreSinEscudo(toks: string[], pregunta: string): string | null {
  const anclas: string[][] = [
    ["cuanto", "debe"], ["cuanto", "me", "debe"], ["debe"], ["cuando", "fue", "el", "ultimo", "corte", "de"],
    ["cada", "cuanto", "viene"], ["how", "much", "does"], ["when", "was"], ["how", "often", "does"],
  ];
  // El candidato debe parecer un nombre en la pregunta original: con
  // mayúscula y no en la primera palabra. Sin esa cerca, cualquier
  // sustantivo («dinero», «gente», «algo») se robaba la pregunta entera
  // (medido en el conjunto de construcción del paso 4).
  const originales = pregunta.split(/\s+/).map((w) => w.replace(/[¿?¡!.,;:()"']/g, ""));
  for (const ancla of anclas) {
    for (let i = 0; i + ancla.length <= toks.length; i++) {
      if (ancla.every((w, j) => toks[i + j] === w)) {
        const resto = toks.slice(i + ancla.length).filter((t) => !PARADA.has(t) && t !== "owe" && t !== "owes" && t !== "come" && t !== "last" && t !== "cut");
        if (resto.length >= 1 && resto.length <= 2) {
          const primera = originales.find((w) => norm(w) === resto[0]);
          const idx = primera ? originales.indexOf(primera) : -1;
          if (primera && idx > 0 && /^[A-ZÁÉÍÓÚÑÜ]/.test(primera)) return resto.join(" ");
          return null;
        }
      }
    }
  }
  return null;
}

/** Personas descritas, no nombradas: «el vecino», «la señora» — en el libro
 *  no hay nadie con esa descripción, y se declara en vez de acomodar. */
const DESCRIPTORES = ["vecino", "vecina", "senor", "senora", "hombre", "mujer", "neighbor", "neighbour", "guy", "lady", "gentleman"];
function descriptorSinNombre(toks: string[]): string | null {
  const d = toks.find((t) => DESCRIPTORES.includes(t));
  return d ?? null;
}

/* ------------------------------------------------------------ el juicio */

function distancia1(a: string, b: string): boolean {
  if (Math.abs(a.length - b.length) > 1) return false;
  if (a === b) return true;
  let i = 0, j = 0, dif = 0;
  while (i < a.length && j < b.length) {
    if (a[i] === b[j]) { i++; j++; continue; }
    dif++;
    if (dif > 1) return false;
    if (a.length === b.length) { i++; j++; } else if (a.length > b.length) i++; else j++;
  }
  return dif + (a.length - i) + (b.length - j) <= 1;
}

/** El Puente por familia: el lugar de la app donde la cifra de la
 *  respuesta vive. Las familias que no salen de esta vista o que son la
 *  frontera misma no llevan destino: no se inventa un lugar. */
const PUENTE_FAMILIA: Partial<Record<Familia, { ruta: "/cobros" | "/estadisticas" | "/clientes" | "/agenda" | "/"; es: string; en: string }>> = {
  deuda: { ruta: "/cobros", es: "Verlo en Cobros", en: "See it in Payments" },
  cobrado: { ruta: "/cobros", es: "Verlo en Cobros", en: "See it in Payments" },
  planes: { ruta: "/cobros", es: "Verlo en Cobros", en: "See it in Payments" },
  hecho: { ruta: "/estadisticas", es: "Verlo en Estudio", en: "See it in Studio" },
  tramos: { ruta: "/estadisticas", es: "Verlo en Estudio", en: "See it in Studio" },
  extras: { ruta: "/estadisticas", es: "Verlo en Estudio", en: "See it in Studio" },
  hora: { ruta: "/estadisticas", es: "Verlo en Estudio", en: "See it in Studio" },
  metas: { ruta: "/estadisticas", es: "Verlo en Estudio", en: "See it in Studio" },
  precios: { ruta: "/clientes", es: "Verlo en Clientes", en: "See it in Clients" },
  fieles: { ruta: "/clientes", es: "Verlo en Clientes", en: "See it in Clients" },
  hoy: { ruta: "/", es: "Verlo en Hoy", en: "See it in Today" },
  huecos: { ruta: "/agenda", es: "Verlo en Agenda", en: "See it in Agenda" },
  temporada: { ruta: "/agenda", es: "Verlo en Agenda", en: "See it in Agenda" },
};

export function preguntar(L: Lectura, pregunta: string, lang: Lang): Respuesta {
  const r = preguntarCrudo(L, pregunta, lang);
  if (r.puente === undefined) {
    const p = PUENTE_FAMILIA[r.familia];
    if (p) return { ...r, puente: { ruta: p.ruta, etiqueta: lang === "es" ? p.es : p.en } };
    return { ...r, puente: null };
  }
  return r;
}

function preguntarCrudo(L: Lectura, pregunta: string, lang: Lang): Respuesta {
  const es = lang === "es";
  const toks = tokens(pregunta);
  if (toks.length === 0) {
    return { familia: "desconocido", texto: es ? "Escríbeme o díctame la pregunta y la respondo desde tu libro." : "Type or dictate your question and I will answer it from your book.", ejemplos: EJEMPLOS.slice(0, 4) };
  }
  // 1) La frontera inequívoca, primero.
  for (const kind of ["gastos", "mercado", "impuestos", "borrado", "futuro", "causas"] as FronteraKind[]) {
    if (anyGate(toks, FRONTERA_GATES[kind])) return respFrontera(L, kind, lang);
  }
  const nombrado = clienteNombrado(L, toks);
  // «¿Por qué Pedro dejó de venir?» — el porqué no está en el libro: la
  // frontera de causas lo dice y nombra lo que sí está escrito.
  if ((hasPhrase(toks, "por que") || toks.includes("why")) &&
      ["dejo", "dejaron", "fue", "viene", "vino", "vienen", "stopped", "left", "quit", "coming"].some((w) => toks.includes(w))) {
    return respFrontera(L, "causas", lang, nombrado ?? undefined);
  }
  // Una orden de cambiar el libro tampoco es una pregunta: la puerta no
  // borra ni ajusta datos. Se declara y se dice dónde se hace.
  if (["borra", "borrar", "elimina", "eliminar", "quita", "quitar", "delete", "remove"].includes(toks[0])) {
    return {
      familia: "desconocido",
      puente: null,
      texto: es
        ? "No puedo hacerlo desde aquí: esta puerta responde preguntas, no cambia tu libro. Borrar o ajustar algo se hace en la ficha del cliente o en Cobros, donde queda escrito."
        : "I cannot do that from here: this gate answers questions, it does not change your book. Deleting or adjusting something is done on the client's file or in Payments, where it stays written down.",
    };
  }
  // Un pedido de acción no es una pregunta: la puerta responde preguntas
  // y no agenda ni promete hacer. Se declara y se nombra dónde se hace.
  if (toks.includes("agendar") || toks.includes("agendame") || toks.includes("apuntame") || toks.includes("programame") ||
      hasPhrase(toks, "can you book") || hasPhrase(toks, "please book") || hasPhrase(toks, "schedule a")) {
    return {
      familia: "desconocido",
      texto: es
        ? "Eso no lo hago yo: la puerta responde preguntas sobre tu libro, no agenda trabajos. Agendar se hace en Agenda, con el cliente y el día; yo te puedo decir qué día tienes hueco."
        : "That is not mine to do: the gate answers questions about your book, it does not book jobs. Booking is done in Agenda, with the client and the day; I can tell you which day you have room.",
    };
  }
  // «Will Luis pay me?» lleva el nombre en medio de la promesa: la puerta
  // estructural (will + pay) la oye igual que las frases hechas.
  const diaNombrado = ["lunes", "martes", "miercoles", "jueves", "viernes", "sabado", "domingo", "monday", "tuesday", "wednesday", "thursday", "friday", "saturday", "sunday"]
    .some((d) => { const i = toks.indexOf(d); return i > 0 && (toks[i - 1] === "el" || toks[i - 1] === "este" || toks[i - 1] === "this"); });
  const esPromesa = anyGate(toks, FRONTERA_GATES.promesas) ||
    (toks.includes("will") && toks.includes("pay")) ||
    (toks.includes("pagara") || toks.includes("va") && toks.includes("pagar")) ||
    (!!nombrado && (toks.includes("seguro") || toks.includes("manana") || diaNombrado) &&
      (toks.includes("paga") || toks.includes("pagara") || toks.includes("pague")));
  if (esPromesa) return respFrontera(L, "promesas", lang, nombrado ?? undefined);
  // Dos nombres en la pregunta: sus comparaciones van antes que la
  // ficha de uno solo.
  const nombrados = L.clientes.filter((c) => {
    const partes = tokens(c.name);
    return hasPhrase(toks, norm(c.name)) || (partes[0].length >= 3 && toks.includes(partes[0]));
  });
  if (anyGate(toks, GATES.hora)) {
    if (nombrados.length >= 2) {
      const conHora = nombrados.map((c) => ({ c, h: horaDe(L, c) })).filter((x) => x.h != null);
      if (conHora.length >= 2) {
        const lineas = conHora.map((x) => es
          ? `${nombreCorto(x.c)}: ${usd2(x.h!)} la hora (${usd(x.c.pricePerCut)} en unos ${porCliente(L, x.c.id)?.minutos} minutos)`
          : `${nombreCorto(x.c)}: ${usd2(x.h!)} per hour (${usd(x.c.pricePerCut)} in about ${porCliente(L, x.c.id)?.minutos} minutes)`);
        const mejor = conHora.reduce((a, b) => (b.h! > a.h! ? b : a));
        return {
          familia: "hora",
          texto: lineas.join("; ") + (es ? `. Mejor hora: la de ${primerNombre(mejor.c)}.` : `. Best hour: ${primerNombre(mejor.c)}'s.`),
        };
      }
    }
  }
  // Dos nombres y la deuda en juego: la comparación («¿quién me debe
  // más?») y la suma («¿cuánto me deben entre los dos?») se responden
  // con los dos, nunca con la ficha del primero.
  if (nombrados.length === 2 && anyGate(toks, GATES.deuda)) {
    const [a, b] = nombrados;
    const compara = toks.includes("mas") || toks.includes("more");
    const suma = toks.includes("entre") || toks.includes("juntos") || toks.includes("juntas") || toks.includes("between") || toks.includes("together");
    if (compara || suma) {
      const ev = L.evidencia.deudaViva;
      const parte = (c: ClientRow) => c.balance > 0
        ? (es ? `${nombreCorto(c)}: ${usd(c.balance)}${c.unpaidSince ? `, desde el ${fecha(c.unpaidSince, lang)}` : ""}` : `${nombreCorto(c)}: ${usd(c.balance)}${c.unpaidSince ? `, since ${fecha(c.unpaidSince, lang)}` : ""}`)
        : (es ? `${nombreCorto(c)} no te debe nada` : `${nombreCorto(c)} owes you nothing`);
      if (compara) {
        const mayor = a.balance === b.balance ? null : (a.balance > b.balance ? a : b);
        return {
          familia: "deuda",
          texto: mayor
            ? (es ? `De los dos, quien más te debe es ${nombreCorto(mayor)}: ${usd(mayor.balance)}. ${parte(a)}; ${parte(b)}.` : `Of the two, ${nombreCorto(mayor)} owes you the most: ${usd(mayor.balance)}. ${parte(a)}; ${parte(b)}.`)
            : (es ? `Los dos te deben lo mismo: ${usd(a.balance)} cada uno.` : `Both owe you the same: ${usd(a.balance)} each.`),
          base: ev.base[lang], exclusiones: ev.exclusiones.filter((x) => x.valor > 0).map((x) => `${x.nombre[lang]}: ${usd(x.valor)}`),
        };
      }
      return {
        familia: "deuda",
        texto: es
          ? `Entre ${nombreCorto(a)} y ${nombreCorto(b)} te deben ${usd(r2(a.balance + b.balance))}: ${parte(a)}; ${parte(b)}.`
          : `Between ${nombreCorto(a)} and ${nombreCorto(b)} you are owed ${usd(r2(a.balance + b.balance))}: ${parte(a)}; ${parte(b)}.`,
        base: ev.base[lang], exclusiones: ev.exclusiones.filter((x) => x.valor > 0).map((x) => `${x.nombre[lang]}: ${usd(x.valor)}`),
      };
    }
  }
  // 2) Cliente único: el nombre manda.
  if (nombrado) return respCliente(L, lang, toks, nombrado);
  const descriptor = descriptorSinNombre(toks);
  if (descriptor && (anyGate(toks, GATES.deuda) || anyGate(toks, GATES.cobrado) || toks.includes("pago") || toks.includes("pagado"))) {
    const visible = { senor: "señor", senora: "señora" }[descriptor] ?? descriptor;
    return {
      familia: "cliente",
      texto: es
        ? `En el libro no hay nadie con esa descripción («${visible}»): las fichas van por nombre. Si me das el nombre tal como está en su ficha, te respondo.`
        : `There is no one under that description ("${visible}") in the book: files go by name. Give me the name as it stands on their file and I will answer.`,
      puente: null,
    };
  }
  const sinEscudo = nombreSinEscudo(toks, pregunta);
  if (sinEscudo) {
    // El nombre se muestra tal como la persona lo escribió (con su acento),
    // buscándolo en la pregunta original, no en la forma normalizada.
    const original = pregunta.split(/\s+/).map((w) => w.replace(/[¿?¡!.,;:()"']/g, "")).find((w) => norm(w) === sinEscudo.split(" ")[0]);
    const bonito = original ?? sinEscudo.split(" ").map((w) => w.charAt(0).toUpperCase() + w.slice(1)).join(" ");
    return {
      familia: "cliente",
      texto: es
        ? `En el libro no hay ningún ${bonito}. No lo acomodo a otro cliente ni invento su cifra: si me das el nombre tal como está en su ficha, te respondo.`
        : `There is no ${bonito} in the book. I will not fit the name to another client or invent their figure: give me the name as it stands on their file and I will answer.`,
      puente: null,
    };
  }
  // 3) Capacidades.
  if (anyGate(toks, GATES.capacidades)) return respCapacidades(lang);
  // Las ventanas que la lectura no trae se declaran, nunca se sustituyen
  // por otra: ayer, el mes pasado y el año pasado no tienen cifra propia
  // en la lectura, y responder con la de esta semana sería inventar.
  const ventanaAjena =
    toks.includes("ayer") || toks.includes("anteayer") || toks.includes("yesterday") ||
    hasPhrase(toks, "mes pasado") || hasPhrase(toks, "ano pasado") || hasPhrase(toks, "el pasado") ||
    hasPhrase(toks, "last month") || hasPhrase(toks, "last year") ||
    mesNombrado(L, toks) === "otro";
  if (ventanaAjena && (anyGate(toks, GATES.cobrado) || anyGate(toks, GATES.hecho) || anyGate(toks, GATES.tramos))) {
    return {
      familia: "desconocido",
      texto: es
        ? "Esa ventana no la llevo suelta en la lectura: te puedo decir hoy, esta semana, la semana pasada, este mes y este año, cada una con su cifra. De ayer o de otro mes no te doy la de otra ventana como si fuera esa."
        : "I do not carry that window on its own in the reading: I can tell you today, this week, last week, this month and this year, each with its own figure. For yesterday or another month I will not hand you a different window's figure as if it were that one.",
      ejemplos: EJEMPLOS.slice(0, 4),
    };
  }
  // 4-8) El dinero: tramos compone cobrado y hecho; hoy solo si nadie más acierta.
  const esTramo = anyGate(toks, GATES.tramos) &&
    (anyGate(toks, GATES.cobrado) || anyGate(toks, GATES.hecho) ||
      (anyGate(toks, WINDOWS.semanaPasada) && anyGate(toks, WINDOWS.estaSemana)) ||
      anyGate(toks, WINDOWS.semanaPasada) || toks.includes("pasada"));
  if (esTramo) return respTramos(L, lang, toks);
  if (anyGate(toks, GATES.deuda)) return respDeuda(L, lang, toks);
  // «¿A quién le cobro menos?» habla de precios, no de cobrado: la
  // comparación de precios manda sobre la palabra «cobro» suelta.
  if (hasPhrase(toks, "le cobro menos") || hasPhrase(toks, "le cobro mas") || hasPhrase(toks, "cobra menos") || hasPhrase(toks, "cobra mas") ||
      hasPhrase(toks, "charge the least") || hasPhrase(toks, "charge the most") || hasPhrase(toks, "charge least") || hasPhrase(toks, "charge most")) {
    return respPrecios(L, lang, toks);
  }
  // El adelanto nombrado manda sobre la forma de cobrado: «¿quién me
  // pagó por adelantado?» pregunta por planes, no por la ventana.
  if (!nombrado && anyGate(toks, GATES.planes)) return respPlanes(L, lang);
  if (anyGate(toks, GATES.cobrado)) return respCobrado(L, lang, toks);
  // El extra nombrado manda sobre la forma de hecho: «¿cuántos extras
  // hice?» pregunta por los extras, no por el total del trabajo.
  if (toks.includes("extras") || toks.includes("extra")) return respExtras(L, lang);
  if (anyGate(toks, GATES.hecho)) return respHecho(L, lang, toks);
  // La palabra «meta» manda sobre el «hoy» suelto: «la meta de hoy» pregunta
  // por la meta, no por los trabajos de hoy (medido en el examen, nº 23).
  if (anyGate(toks, GATES.metas)) return respMetas(L, lang);
  if (anyGate(toks, GATES.hoy)) return respHoy(L, lang);
  // 9-18) El resto de las familias, en el orden del mapa.
  if (anyGate(toks, GATES.precios)) return respPrecios(L, lang, toks);
  if (anyGate(toks, GATES.hora)) return respHora(L, lang, toks);
  if (anyGate(toks, GATES.riesgo)) return respRiesgo(L, lang, toks);
  if (hasPhrase(toks, "cuantos clientes") || hasPhrase(toks, "how many clients")) return respConteo(L, lang);
  if (anyGate(toks, GATES.fieles)) return respFieles(L, lang);
  if (anyGate(toks, GATES.huecos)) return respHuecos(L, lang, toks);
  if (anyGate(toks, GATES.planes)) return respPlanes(L, lang);
  if (anyGate(toks, GATES.temporada)) return respTemporada(L, lang);
  if (anyGate(toks, GATES.extras)) return respExtras(L, lang);
  if (anyGate(toks, GATES.falta)) return respFalta(L, lang);
  // El error de dedo sobre una palabra de cabeza. Las de 4 letras
  // también cuentan (deve → debe), con cerca para los saludos y el
  // «debo» propio, que no son errores de dedo sobre una cabeza.
  for (const t of toks) {
    if (t.length < 4) continue;
    if (t.length === 4 && ["hola", "hello", "gracias", "thanks", "debo"].includes(t)) continue;
    for (const [cabeza, fam] of Object.entries(HEAD_WORDS)) {
      if (distancia1(t, cabeza)) {
        const falsa: Record<string, Respuesta> = {
          deuda: respDeuda(L, lang, toks), cobrado: respCobrado(L, lang, toks), hecho: respHecho(L, lang, toks),
          precios: respPrecios(L, lang, toks), hora: respHora(L, lang, toks), riesgo: respRiesgo(L, lang, toks),
          fieles: respFieles(L, lang), huecos: respHuecos(L, lang, toks), planes: respPlanes(L, lang),
          temporada: respTemporada(L, lang), extras: respExtras(L, lang), metas: respMetas(L, lang), falta: respFalta(L, lang),
        };
        if (falsa[fam]) return falsa[fam];
        return respFrontera(L, fam as FronteraKind, lang);
      }
    }
  }
  return {
    familia: "desconocido",
    texto: es
      ? "Esa no la sé responder desde tu libro. No te invento una respuesta: prueba con una de estas, o pregúntame qué te puedo preguntar."
      : "That one I cannot answer from your book. I will not invent an answer: try one of these, or ask me what you can ask me.",
    ejemplos: EJEMPLOS.slice(0, 4),
  };
}
