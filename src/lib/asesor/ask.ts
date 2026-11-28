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
            ? `Eso no te lo puedo prometer: nadie puede asegurar un pago. La evidencia del libro es esta: ${nombreCorto(cliente)} debe ${usd(cliente.balance)}${desde}.${nunca} Con eso decides tú cómo cobrarle.`
            : `That I cannot promise: no one can guarantee a payment. The book's evidence is this: ${nombreCorto(cliente)} owes ${usd(cliente.balance)}${desde}.${nunca} With that, you decide how to collect.`,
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
            ? `El porqué de ${cliente.name} no está en el libro: Brizna guarda fechas y trabajos, no motivos.${ultimo} Lo que sí puedo mostrarte es la señal: quién lleva más días sin venir contra su ritmo. Pregúntame a quién estás perdiendo.`
            : `The reason for ${cliente.name} is not in the book: Brizna keeps dates and jobs, not reasons.${ultimo} What I can show you is the signal: who has gone the longest past their rhythm. Ask me who you are losing.`,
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
      if (cliente) {
        const ultimoF = cliente.lastCutDate ? (es ? ` Su último corte fue el ${fecha(cliente.lastCutDate, lang)}.` : ` Their last cut was on ${fecha(cliente.lastCutDate, lang)}.`) : "";
        return {
          familia: "frontera", frontera: kind,
          texto: es
            ? `El futuro de ${cliente.name} no está en el libro: si vuelve, si paga o si se va, no lo sé.${ultimoF} Lo que sí está escrito es la agenda: tienes ${n} ${n === 1 ? "trabajo agendado" : "trabajos agendados"} en los próximos 14 días.`
            : `${cliente.name}'s future is not in the book: whether they come back, pay or leave, I do not know.${ultimoF} What is written down is the schedule: you have ${n} ${n === 1 ? "job booked" : "jobs booked"} in the next 14 days.`,
          puente: puenteFicha(cliente, lang),
        };
      }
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
  if (toks.some((t) => ["archivada", "archivado", "archivadas", "archivados", "archive", "archived"].includes(t))) {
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
  // Preguntado el conteo de trabajos sin pagar, se dice con su
  // reparto: la lectura trae los trabajos sin pagar de cada deudor.
  if ((toks.includes("trabajos") || toks.includes("jobs")) && (hasPhrase(toks, "sin pagar") || toks.includes("unpaid"))) {
    const conTrabajos = list.filter((c) => (c.unpaidJobs ?? 0) > 0);
    const totalT = conTrabajos.reduce((t, c) => t + (c.unpaidJobs ?? 0), 0);
    const lineas = conTrabajos.map((c) => `${c.name}: ${c.unpaidJobs}`).join("; ");
    return {
      familia: "deuda",
      texto: es
        ? `Sin pagar quedan ${totalT} trabajos: ${lineas}.`
        : `${totalT} jobs remain unpaid: ${lineas}.`,
    };
  }
  // La pregunta al revés — quién NO debe — se responde con el
  // complemento: los clientes activos con el saldo en cero, nombrados.
  if (hasPhrase(toks, "no me debe") || hasPhrase(toks, "no debe nada") || hasPhrase(toks, "no deben nada") ||
      hasPhrase(toks, "doesnt owe") || hasPhrase(toks, "doesn t owe") || hasPhrase(toks, "does not owe") || hasPhrase(toks, "do not owe") ||
      hasPhrase(toks, "owe me nothing") || hasPhrase(toks, "owes me nothing") || hasPhrase(toks, "owes nothing") || hasPhrase(toks, "sin deuda")) {
    const sinDeuda = L.clientes.filter((c) => c.isActive && !c.blacklisted && c.balance <= 0);
    if (sinDeuda.length === 0) return { familia: "deuda", texto: es ? "Todos los clientes activos te deben algo." : "Every active client owes you something." };
    const nombres = sinDeuda.map((c) => c.name).join(", ");
    return {
      familia: "deuda",
      texto: es
        ? `No te debe nada: ${nombres}. Ninguno de ellos tiene saldo.`
        : `They owe you nothing: ${nombres}. None of them carries a balance.`,
    };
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
        : v !== "mes" && v !== "semana"
          ? (es ? "De propina: $0. En esa ventana el libro no trae ninguna propina registrada, y no la sumo a lo cobrado en silencio." : "Tips: $0. In that window the book holds no recorded tip, and I do not fold any into collected in silence.")
          : (es ? "De propina: cero. El libro no trae ninguna propina registrada, y no la sumo a lo cobrado en silencio." : "Tips: zero. The book holds no recorded tip, and I do not fold any into collected in silence."),
    };
  }
  // Preguntado el último pago, se nombra: la lista de pagos trae sus
  // fechas y el más reciente es una búsqueda, no una ventana.
  if ((toks.includes("ultimo") || toks.includes("last") || toks.includes("latest") || toks.includes("most")) &&
      (toks.includes("pago") || toks.includes("pagos") || toks.includes("payment") || toks.includes("payments"))) {
    const ordenados = L.pagos.filter((p) => p.clase === "paid" || p.clase === "prepaid")
      .sort((a, b) => (a.fecha < b.fecha ? 1 : -1));
    const u = ordenados[0];
    if (u) {
      const claseU = u.clase === "prepaid" ? (es ? "por adelantado " : "in advance ") : "";
      return {
        familia: "cobrado",
        texto: es
          ? `El último pago que recibiste fue de ${u.nombre}: ${usd(u.monto)} ${claseU}el ${fecha(u.fecha, lang)}.`
          : `The last payment you received was from ${u.nombre}: ${usd(u.monto)} ${claseU}on ${fecha(u.fecha, lang)}.`,
      };
    }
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
  // Preguntado el conteo, se dice: la ventana trae sus pagos contados.
  const pideConteo = hasPhrase(toks, "cuantos pagos") || hasPhrase(toks, "numero de pagos") ||
    hasPhrase(toks, "how many payments") || hasPhrase(toks, "number of payments");
  const conteoTxt = pideConteo
    ? (es ? ` Fueron ${enVentana.length} ${enVentana.length === 1 ? "pago" : "pagos"}.` : ` That was ${enVentana.length} ${enVentana.length === 1 ? "payment" : "payments"}.`)
    : "";
  return {
    familia: "cobrado",
    texto: es
      ? `Cobraste ${usd(c)} ${ventanaTxt(v, lang)}.${deQuien}${conteoTxt} Aparte, el trabajo hecho ${ventanaTxt(v, lang)} suma ${usd(h)}: hecho no es cobrado.`
      : `You collected ${usd(c)} ${ventanaTxt(v, lang)}.${deQuien}${conteoTxt} Apart from that, work completed ${ventanaTxt(v, lang)} totals ${usd(h)}: completed is not collected.`,
  };
}

function respHecho(L: Lectura, lang: Lang, toks: string[]): Respuesta {
  const es = lang === "es";
  const vRaw = ventanaDe2(L, toks);
  const v = vRaw ?? "semana";
  const h = hechoDe(L, v);
  const c = cobradoDe(L, v);
  // Preguntado para quién se hizo más trabajo en el mes, se ordena
  // por el hecho del mes de cada cliente, que la lectura sí trae.
  if (v === "mes" && (hasPhrase(toks, "para quien") || hasPhrase(toks, "mas trabajo") ||
      (toks.includes("most") && toks.includes("work") && toks.includes("for")) ||
      ((toks.includes("dado") || toks.includes("given")) && (toks.includes("mas") || toks.includes("most"))))) {
    const orden = L.porCliente
      .map((p) => ({ nombre: L.clientes.find((x) => x.id === p.id)?.name ?? "", monto: p.hechoMes, n: p.hechosMes }))
      .filter((x) => x.monto > 0)
      .sort((a, b) => b.monto - a.monto);
    const top = orden[0];
    if (top) {
      const segundo = orden[1]
        ? (es ? ` Le sigue ${orden[1].nombre} con ${usd(orden[1].monto)}.` : ` Next is ${orden[1].nombre} with ${usd(orden[1].monto)}.`)
        : "";
      return {
        familia: "hecho",
        texto: es
          ? `Este mes hiciste más trabajo para ${top.nombre}: ${usd(top.monto)} en ${top.n} ${top.n === 1 ? "trabajo" : "trabajos"}.${segundo}`
          : `This month you did the most work for ${top.nombre}: ${usd(top.monto)} across ${top.n} ${top.n === 1 ? "job" : "jobs"}.${segundo}`,
      };
    }
  }
  // Preguntado por su clase, el trabajo único se nombra: quién, cuánto, cuándo.
  if ((toks.includes("unico") || toks.includes("unicos") || hasPhrase(toks, "one time") || hasPhrase(toks, "one-time")) && (v === "mes" || vRaw === null)) {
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
  // En la ventana de hoy, el aparte es el trabajo pendiente del día:
  // se nombra para que «hice $0» no se lea como «hoy no hay nada».
  const aparteHoy = v === "hoy" && L.deHoy.pendientes.length > 0
    ? (es
      ? ` Aparte, hoy queda pendiente: ${L.deHoy.pendientes.map((j) => `${j.nombre}: ${usd(j.monto)} (${j.clase === "extra" ? "extra" : "corte"})`).join("; ")}. Pendiente no es hecho.`
      : ` Apart from that, pending today: ${L.deHoy.pendientes.map((j) => `${j.nombre}: ${usd(j.monto)} (${j.clase === "extra" ? "extra" : "cut"})`).join("; ")}. Pending is not done.`)
    : "";
  return {
    familia: "hecho",
    texto: es
      ? `Hiciste ${usd(h)} de trabajo ${ventanaTxt(v, lang)}.${detalle} Lo cobrado ${ventanaTxt(v, lang)} fue ${usd(c)}, que es otra cuenta.${aparteHoy}`
      : `You completed ${usd(h)} of work ${ventanaTxt(v, lang)}.${detalle} What you collected ${ventanaTxt(v, lang)} was ${usd(c)}, which is a different count.${aparteHoy}`,
  };
}

function respTramos(L: Lectura, lang: Lang, toks: string[]): Respuesta {
  const es = lang === "es";
  const hP = hechoDe(L, "pasada"), hE = hechoDe(L, "semana");
  const cP = cobradoDe(L, "pasada"), cE = cobradoDe(L, "semana");
  // La comparación siempre cierra con sus diferencias hechas: la
  // resta de cada cuenta contra la suya, con las dos piezas a la
  // vista, nunca una cifra sola sin base.
  const dH = r2(hE - hP);
  const dC = r2(cE - cP);
  const diferencia = es
    ? ` Diferencias: en trabajo hecho, ${usd(Math.abs(dH))} ${dH >= 0 ? "más" : "menos"} esta semana; en cobrado, ${usd(Math.abs(dC))} ${dC >= 0 ? "más" : "menos"} esta semana.`
    : ` Differences: in work completed, ${usd(Math.abs(dH))} ${dH >= 0 ? "more" : "less"} this week; in collected, ${usd(Math.abs(dC))} ${dC >= 0 ? "more" : "less"} this week.`;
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
  const quiereAlto = hasPhrase(toks, "mas alto") || hasPhrase(toks, "precio mas alto") || hasPhrase(toks, "mas caro") || hasPhrase(toks, "highest") || hasPhrase(toks, "most expensive") || hasPhrase(toks, "lo mas que cobro") || hasPhrase(toks, "the most i charge") || hasPhrase(toks, "cobro mas") || hasPhrase(toks, "cobra mas") || hasPhrase(toks, "charge the most") || hasPhrase(toks, "charge most") || hasPhrase(toks, "paga mas") || hasPhrase(toks, "paga mejor") || hasPhrase(toks, "pays the most") || hasPhrase(toks, "pays most") || hasPhrase(toks, "pays the best") || hasPhrase(toks, "pays best");
  const quiereBajo = hasPhrase(toks, "mas bajo") || hasPhrase(toks, "precio mas bajo") || hasPhrase(toks, "mas barato") || hasPhrase(toks, "lowest") || hasPhrase(toks, "cheapest") || hasPhrase(toks, "cobro menos") || hasPhrase(toks, "cobra menos") || hasPhrase(toks, "charge the least") || hasPhrase(toks, "charge least") || hasPhrase(toks, "lo menos que cobro") || hasPhrase(toks, "the least i charge") || hasPhrase(toks, "paga menos") || hasPhrase(toks, "pays the least") || hasPhrase(toks, "pays least");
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
  if (toks.includes("promedio") || toks.includes("average") || toks.includes("mean")) {
    return {
      familia: "precios",
      texto: es
        ? `El promedio de tus precios es ${usd(prom)} por corte, sobre ${precios.length} clientes regulares. El precio del medio (la mediana) es ${usd(med)}.`
        : `The average of your prices is ${usd(prom)} per cut, across ${precios.length} regular clients. The middle price (the median) is ${usd(med)}.`,
    };
  }
  // Preguntado si dos comparten precio, se agrupa la cartera por
  // precio y se nombran los grupos con más de uno.
  if (hasPhrase(toks, "mismo precio") || hasPhrase(toks, "same price") || toks.includes("comparten") || hasPhrase(toks, "share the")) {
    const grupos = new Map<number, string[]>();
    for (const c of regs) {
      if (c.pricePerCut <= 0) continue;
      grupos.set(c.pricePerCut, [...(grupos.get(c.pricePerCut) ?? []), c.name]);
    }
    const compartidos = [...grupos.entries()].filter(([, ns]) => ns.length > 1);
    if (compartidos.length === 0) {
      return { familia: "precios", texto: es ? "Ningún precio se repite: cada cliente regular tiene el suyo." : "No price repeats: every regular client has their own." };
    }
    const lineas = compartidos.map(([p, ns]) => `${ns.join(es ? " y " : " and ")}: ${usd(p)}`).join("; ");
    return {
      familia: "precios",
      texto: es ? `Comparten precio: ${lineas}. Los demás precios no se repiten.` : `Sharing a price: ${lineas}. The other prices do not repeat.`,
    };
  }
  if (toks.some((t) => ["parejos", "parejas", "variados", "variadas", "rango", "dispersion"].includes(t)) || hasPhrase(toks, "even") || hasPhrase(toks, "spread") || hasPhrase(toks, "range") || hasPhrase(toks, "se mueven") || hasPhrase(toks, "entre que") || hasPhrase(toks, "pagan lo mismo") || hasPhrase(toks, "pay the same") || hasPhrase(toks, "todos pagan") || hasPhrase(toks, "everyone pay") || hasPhrase(toks, "does everyone pay")) {
    return {
      familia: "precios",
      texto: es
        ? `No están parejos: van de ${usd(Math.min(...precios))} a ${usd(Math.max(...precios))} por corte, con el precio del medio en ${usd(med)} y el promedio en ${usd(prom)}. Cada cliente tiene el suyo en su ficha.`
        : `They are not even: they run from ${usd(Math.min(...precios))} to ${usd(Math.max(...precios))} per cut, with the middle price at ${usd(med)} and the average at ${usd(prom)}. Each client has their own on their file.`,
    };
  }
  if ((hasPhrase(toks, "precio normal") || hasPhrase(toks, "precio usual") || hasPhrase(toks, "usual price") || hasPhrase(toks, "normal price") ||
      toks.includes("tipico") || toks.includes("typical") || toks.includes("mediana") || toks.includes("median")) &&
      !toks.includes("debajo") && !toks.includes("below")) {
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
  if (hasPhrase(toks, "mejor la hora") || hasPhrase(toks, "paga mejor la hora") || hasPhrase(toks, "best per hour") || hasPhrase(toks, "pays best per hour") || hasPhrase(toks, "rinde mas") || hasPhrase(toks, "earns me the most") || hasPhrase(toks, "makes me the most") || hasPhrase(toks, "most per hour")) {
    const top = medidos[0];
    const p = porCliente(L, top.c.id)!;
    return {
      familia: "hora",
      texto: es
        ? `El que mejor te paga la hora es ${nombreCorto(top.c)}: ${usd2(top.hora)} la hora (${usd(top.c.pricePerCut)} en unos ${p.minutos} minutos por visita).`
        : `The best-paying hour is ${nombreCorto(top.c)}'s: ${usd2(top.hora)} per hour (${usd(top.c.pricePerCut)} in about ${p.minutos} minutes per visit).`,
    };
  }
  // Preguntado cómo se calcula, se dice el cálculo: precio del corte
  // contra los minutos medidos de las visitas terminadas (la mediana),
  // solo con 3 o más visitas medidas. La propina no entra.
  if (toks.includes("calcula") || toks.includes("calculan") || toks.includes("computed") || toks.includes("calculated") || hasPhrase(toks, "como sale") || hasPhrase(toks, "how is it figured")) {
    return {
      familia: "hora",
      texto: es
        ? "La hora se calcula del precio del corte y de los minutos medidos de las visitas terminadas: se toma la mediana de minutos por visita y se divide el precio. Solo entra un cliente con 3 o más visitas medidas. La propina no entra en la hora: se anota aparte."
        : "The hour is computed from the cut's price and the measured minutes of finished visits: the median minutes per visit is taken and the price is divided by it. Only a client with 3 or more measured visits counts. The tip is not part of the hour: it is noted apart.",
    };
  }
  // Preguntado de quiénes SÍ hay tiempo medido, se nombran con su
  // nombre entero, sus minutos y su hora: es el censo de la medida.
  if ((hasPhrase(toks, "tengo tiempo medido") || hasPhrase(toks, "tienen tiempo medido") || hasPhrase(toks, "con tiempo medido") || hasPhrase(toks, "whose time") || hasPhrase(toks, "tiempo medido de") || hasPhrase(toks, "measured time")) && !toks.includes("no")) {
    const lineasM = medidos.map((x) => {
      const p = porCliente(L, x.c.id);
      return es ? `${nombreCorto(x.c)}: unos ${p?.minutos} minutos por visita, ${usd2(x.hora)} la hora` : `${nombreCorto(x.c)}: about ${p?.minutos} minutes per visit, ${usd2(x.hora)} per hour`;
    });
    return {
      familia: "hora",
      texto: (es ? "Con tiempo medido están: " : "With measured time there are: ") + lineasM.join("; ") + (es ? ". Nadie más tiene las 3 o más visitas medidas que la hora pide." : ". No one else has the 3 or more measured visits the hour requires."),
    };
  }
  // Preguntado quién no tiene el tiempo medido, se nombran los dos
  // lados: los medidos son la excepción, no la regla.
  if (hasPhrase(toks, "no esta medido") || hasPhrase(toks, "not measured") || hasPhrase(toks, "sin medir") || toks.includes("unmeasured") || hasPhrase(toks, "no tienen medido")) {
    const medNombres = medidos.map((x) => nombreCorto(x.c)).join(" y ");
    const sinMedir = activos(L).filter((c) => c.kind === "regular" && !medidos.some((x) => x.c.id === c.id)).map((c) => primerNombre(c)).join(", ");
    return {
      familia: "hora",
      texto: es
        ? `Con el tiempo medido solo están ${medNombres}. Los demás regulares (${sinMedir}) no tienen minutos medidos: de ellos no hay hora que nombrar.`
        : `Only ${medNombres} have measured time. The other regulars (${sinMedir}) have no measured minutes: there is no hour to name for them.`,
    };
  }
  // Preguntado el más rápido o la hora más baja, se ordena al revés:
  // por minutos de menos a más, o por la hora de menor a mayor.
  if (toks.includes("rapido") || toks.includes("rapida") || toks.includes("fastest") || toks.includes("quickest")) {
    const porMinutosAsc = medidos
      .map((x) => ({ ...x, minutos: porCliente(L, x.c.id)?.minutos ?? 0 }))
      .sort((a, b) => a.minutos - b.minutos);
    const f = porMinutosAsc[0];
    return {
      familia: "hora",
      texto: es
        ? `El más rápido de los medidos es ${nombreCorto(f.c)}: unos ${f.minutos} minutos por visita (${usd2(f.hora)} la hora).`
        : `The fastest of the measured is ${nombreCorto(f.c)}: about ${f.minutos} minutes per visit (${usd2(f.hora)} per hour).`,
    };
  }
  if (hasPhrase(toks, "mas baja") || hasPhrase(toks, "lowest") || hasPhrase(toks, "peor la hora") || hasPhrase(toks, "worst")) {
    const baja = [...medidos].sort((a, b) => a.hora - b.hora)[0];
    const pB = porCliente(L, baja.c.id);
    return {
      familia: "hora",
      texto: es
        ? `La hora más baja de los medidos es la de ${nombreCorto(baja.c)}: ${usd2(baja.hora)} la hora (${usd(baja.c.pricePerCut)} en unos ${pB?.minutos} minutos por visita).`
        : `The lowest hour among the measured is ${nombreCorto(baja.c)}'s: ${usd2(baja.hora)} per hour (${usd(baja.c.pricePerCut)} in about ${pB?.minutos} minutes per visit).`,
    };
  }
  // El superlativo de minutos nombra a UNO, como el de la hora: el
  // que más tarda, o el que menos. La lista entera es para cuando se
  // preguntan los minutos en general.
  const supMas = hasPhrase(toks, "tarda mas") || hasPhrase(toks, "mas tiempo") || hasPhrase(toks, "takes the longest") || hasPhrase(toks, "longest per visit");
  const supMenos = hasPhrase(toks, "tarda menos") || hasPhrase(toks, "menos tiempo") || hasPhrase(toks, "least time") || hasPhrase(toks, "takes the least");
  if (supMas || supMenos) {
    const porMin = medidos
      .map((x) => ({ ...x, minutos: porCliente(L, x.c.id)?.minutos ?? 0 }))
      .sort((a, b) => supMas ? b.minutos - a.minutos : a.minutos - b.minutos);
    const w = porMin[0];
    // El contraste va con el nombre corto de pila: el ganador lleva
    // el nombre entero; los demás medidos se citan de pila y con sus
    // minutos, sin robar el titular.
    const contraste = porMin.slice(1).map((x) => es ? `${primerNombre(x.c)} toma unos ${x.minutos}` : `${primerNombre(x.c)} takes about ${x.minutos}`).join("; ");
    return {
      familia: "hora",
      texto: es
        ? (supMas ? `El que más tarda por visita es ${nombreCorto(w.c)}: unos ${w.minutos} minutos (${usd2(w.hora)} la hora).` : `El que menos tarda por visita es ${nombreCorto(w.c)}: unos ${w.minutos} minutos (${usd2(w.hora)} la hora).`) + (contraste ? ` ${contraste}.` : "")
        : (supMas ? `The one who takes the longest per visit is ${nombreCorto(w.c)}: about ${w.minutos} minutes (${usd2(w.hora)} per hour).` : `The one who takes the least time per visit is ${nombreCorto(w.c)}: about ${w.minutos} minutes (${usd2(w.hora)} per hour).`) + (contraste ? ` ${contraste}.` : ""),
    };
  }
  // Preguntado por el tiempo que toma, la respuesta ordena por minutos
  // medidos, no por la hora: el que más tarda no es el que mejor paga.
  if (hasPhrase(toks, "mas tiempo") || hasPhrase(toks, "tarda mas") || hasPhrase(toks, "longest") || hasPhrase(toks, "takes") || toks.includes("minutos") || toks.includes("minutes") || hasPhrase(toks, "cada corte") || hasPhrase(toks, "each cut") || hasPhrase(toks, "por visita") || hasPhrase(toks, "per visit") || hasPhrase(toks, "cuanto tiempo") || hasPhrase(toks, "how much time") || hasPhrase(toks, "lo mismo") || hasPhrase(toks, "same time") || hasPhrase(toks, "mismo tiempo")) {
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
  // Preguntado cuánto lleva alguien sin corte, la respuesta es la
  // cuenta de días contra su ritmo: la señal de hueco con su cifra.
  if ((hasPhrase(toks, "sin corte") || hasPhrase(toks, "without a cut") || hasPhrase(toks, "sin venir") || hasPhrase(toks, "without coming")) &&
      (toks.includes("cuanto") || toks.includes("cuantos") || hasPhrase(toks, "how long") || toks.includes("mucho") || toks.includes("long") || toks.includes("lleva") || toks.includes("llevan") || toks.includes("gone"))) {
    const huecos = r.filter((x) => x.senal === "gap");
    if (huecos.length === 0) return { familia: "riesgo", texto: es ? "Nadie lleva un hueco contra su ritmo: todos los regulares están dentro de su paso." : "No one has a gap against their rhythm: every regular is within their pace.", puente: null };
    const lineasH = huecos.map(({ c }) => {
      const p = porCliente(L, c.id)!;
      const every = p.visitasMes > 0 ? Math.round(30.44 / p.visitasMes) : 0;
      const since = diasEntre(c.lastCutDate!, L.hoy);
      return es
        ? `${nombreCorto(c)}: ${since} días sin corte, contra su ritmo de ${every} días (último corte el ${fecha(c.lastCutDate!, lang)}).`
        : `${nombreCorto(c)}: ${since} days without a cut, against a ${every}-day rhythm (last cut on ${fecha(c.lastCutDate!, lang)}).`;
    });
    return { familia: "riesgo", texto: lineasH.join(" "), puente: puenteFicha(huecos[0].c, lang) };
  }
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
  // Preguntado por los que mueven sus citas, se responde de esa
  // señal: el que mueve seguido es señal propia, y su ausencia se
  // declara sin disfrazarla con la señal de ritmo.
  if (toks.includes("mueve") || toks.includes("mueven") || toks.includes("moves") || toks.includes("move") || toks.includes("reprograma") || toks.includes("reschedule") || toks.includes("reschedules")) {
    const movedores = r.filter((x) => x.senal === "moves");
    if (movedores.length === 0) {
      const otrosM = r.filter((x) => x.senal === "gap" || x.senal === "stopped");
      return {
        familia: "riesgo",
        texto: (es ? "Nadie mueve mucho sus citas en el libro: ningún regular trae esa señal." : "No one moves their appointments a lot in the book: no regular carries that signal.") +
          (otrosM.length ? (es ? ` La señal que sí trae el libro es de ritmo: ${otrosM.map((x) => nombreCorto(x.c)).join(", ")}.` : ` The signal the book does carry is rhythm: ${otrosM.map((x) => nombreCorto(x.c)).join(", ")}.`) : ""),
        puente: null,
      };
    }
    return { familia: "riesgo", texto: (es ? "Mueven sus visitas seguido: " : "They move their visits often: ") + movedores.map((x) => nombreCorto(x.c)).join(", ") + ".", puente: puenteFicha(movedores[0].c, lang) };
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
    texto: (es ? `Por la señal del libro, sin saber la causa, ${r.length === 1 ? "es 1" : `son ${r.length}`}: ` : `By the book's signal, without knowing the cause, ${r.length === 1 ? "that is 1" : `those are ${r.length}`}: `) + lineas.join(" "),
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
    familia: "cliente",
    texto: es
      ? `Tienes ${activos.length} ${activos.length === 1 ? "cliente activo" : "clientes activos"}: ${partes.join(", ")}.${aparte.length ? ` Aparte: ${aparte.join(" y ")}: no entran en la cuenta de activos.` : ""}`
      : `You have ${activos.length} active ${activos.length === 1 ? "client" : "clients"}: ${partes.join(", ")}.${aparte.length ? ` Apart: ${aparte.join(" and ")}: they do not enter the active count.` : ""}`,
  };
}

function respFieles(L: Lectura, lang: Lang, toks: string[] = []): Respuesta {
  const es = lang === "es";
  const conValor = activos(L).filter((c) => c.kind === "regular")
    .map((c) => ({ c, v: porCliente(L, c.id)?.valor12 ?? 0 }))
    .filter((x) => x.v > 0)
    .sort((a, b) => b.v - a.v);
  const regs = conValor.slice(0, 5);
  if (regs.length === 0) return { familia: "fieles", texto: es ? "Todavía no hay historia de 12 meses para nombrar mejores clientes." : "There is not yet 12 months of history to name best clients." };
  // Preguntado por la lista de los regulares («mis clientes de
  // siempre», «my regulars»), la respuesta es la lista entera con
  // su nombre completo: es un censo, no un ranking.
  if (hasPhrase(toks, "de siempre") || toks.includes("regulars") || toks.includes("regulares")) {
    const todos = activos(L).filter((c) => c.kind === "regular");
    if (todos.length === 0) return { familia: "fieles", texto: es ? "No tienes clientes regulares en el libro." : "You have no regular clients in the book." };
    return { familia: "fieles", texto: (es ? "Tus clientes regulares, los de siempre: " : "Your regular clients: ") + todos.map((c) => c.name).join(", ") + "." };
  }
  // Preguntado en singular («mi mejor cliente», «mi cliente más
  // fiel»), la respuesta nombra solo al primero: la lista entera
  // respondería otra pregunta.
  if ((hasPhrase(toks, "mejor cliente") || hasPhrase(toks, "mejor clienta") || hasPhrase(toks, "best client") || hasPhrase(toks, "best customer") || hasPhrase(toks, "mas fiel") || hasPhrase(toks, "most loyal") || hasPhrase(toks, "most valuable") || hasPhrase(toks, "mas valioso")) &&
      !toks.includes("segundo") && !toks.includes("second") && !toks.includes("clientes") && !toks.includes("clients") && !toks.includes("customers")) {
    const t = regs[0];
    return {
      familia: "fieles",
      texto: es
        ? `Tu mejor cliente es ${t.c.name}: ${usd(t.v)} de trabajo en 12 meses. Un solo trabajo no hace patrón ni estrella: los únicos no entran en esta cuenta.`
        : `Your best client is ${t.c.name}: ${usd(t.v)} of work in 12 months. One single job makes neither a pattern nor a star: one-time clients do not enter this count.`,
    };
  }
  const lineas = regs.map((x, i) => `${i + 1}. ${nombreCorto(x.c)}: ${usd(x.v)} en 12 meses`);
  // Preguntado el conteo, la respuesta lo abre con su cifra: cuántos
  // regulares traen valor de 12 meses, y luego los cinco primeros.
  const pideConteo = toks.includes("cuantos") || toks.includes("cuantas") || hasPhrase(toks, "how many");
  const lead = pideConteo
    ? (es ? `Son ${conValor.length} los regulares que te han dado trabajo en 12 meses. Los cinco primeros, por el valor de sus últimos 12 meses: ` : `${conValor.length} regulars have given you work in 12 months. The top five, by the value of their last 12 months: `)
    : (es ? "Tus mejores clientes, por el valor de sus últimos 12 meses: " : "Your best clients, by the value of their last 12 months: ");
  return {
    familia: "fieles",
    texto: lead + lineas.join("; ") + (es ? ". Un solo trabajo no hace patrón ni estrella: los únicos no entran en esta cuenta." : ". One single job makes neither a pattern nor a star: one-time clients do not enter this count."),
  };
}

const DIA_TOK: Record<string, number> = { domingo: 0, lunes: 1, martes: 2, miercoles: 3, jueves: 4, viernes: 5, sabado: 6, sunday: 0, monday: 1, tuesday: 2, wednesday: 3, thursday: 4, friday: 5, saturday: 6 };

function respHuecos(L: Lectura, lang: Lang, toks: string[]): Respuesta {
  const es = lang === "es";
  const carga = new Map(L.cargaSemanal.map((r) => [r.dow, r.n]));
  // Preguntado por un día con nombre, la respuesta es su carga:
  // cero es hueco, y con carga se dice cuánta.
  const diaTok = toks.find((t) => DIA_TOK[t] !== undefined);
  if (diaTok !== undefined && (toks.includes("algo") || toks.includes("anything") || toks.includes("nada") || toks.includes("cortes") || toks.includes("cuts") || toks.includes("corte") || toks.includes("cut") || toks.includes("libre") || toks.includes("free") || toks.includes("hueco") || toks.includes("opening") || toks.includes("room") || toks.includes("tengo") || toks.includes("have") || toks.includes("meter") || toks.includes("fit") || toks.includes("cargado") || toks.includes("loaded"))) {
    const dow = DIA_TOK[diaTok];
    const n = carga.get(dow) ?? 0;
    const nombreDia = (es ? DIAS_ES : DIAS_EN)[dow];
    return {
      familia: "huecos",
      texto: n === 0
        ? (es ? `El ${nombreDia} no lleva nada en la agenda de las semanas del libro: ese día está libre, tienes hueco.` : `${nombreDia} carries nothing in the book's weeks of schedule: that day is free, you have an opening.`)
        : (es ? `El ${nombreDia} lleva ${n} trabajos contados en la agenda de las semanas del libro: no es un día libre.` : `${nombreDia} carries ${n} counted jobs in the book's weeks of schedule: it is not a free day.`),
    };
  }
  // Preguntado qué días se trabaja, la respuesta son los días con
  // carga y su conteo: el espejo de los libres.
  if ((toks.includes("trabajo") || toks.includes("work")) && (toks.includes("dias") || toks.includes("days")) &&
      !toks.includes("hueco") && !toks.includes("libre") && !toks.includes("libres") && !toks.includes("free") && !toks.includes("never") && !toks.includes("nunca")) {
    const conCarga = [1, 2, 3, 4, 5, 6, 0].filter((d) => (carga.get(d) ?? 0) > 0);
    if (conCarga.length === 0) return { familia: "huecos", texto: es ? "La agenda no trae carga todavía: ningún día lleva trabajos contados." : "The schedule carries no load yet: no day holds counted work." };
    const partes = conCarga.map((d) => `${(es ? DIAS_ES : DIAS_EN)[d]} (${carga.get(d)})`);
    return { familia: "huecos", texto: es ? `Trabajas los ${partes.join(", ")}: son los trabajos contados en la agenda de las semanas del libro.` : `You work on ${partes.join(", ")}: those are the counted jobs in the book's weeks of schedule.` };
  }
  // Preguntado por el día más ligero, la respuesta son los libres.
  if (toks.includes("ligero") || toks.includes("lightest") || hasPhrase(toks, "mas libre") || hasPhrase(toks, "most free")) {
    const libresL = [1, 2, 3, 4, 5, 6, 0].filter((d) => (carga.get(d) ?? 0) === 0).map((d) => (es ? DIAS_ES : DIAS_EN)[d]);
    if (libresL.length === 0) return { familia: "huecos", texto: es ? "Ningún día está ligero: todos llevan carga en la agenda." : "No day is light: every day carries scheduled work." };
    return { familia: "huecos", texto: es ? `Tus días más ligeros son los ${libresL.join(", ")}: no llevan ningún trabajo en la agenda de las semanas del libro.` : `Your lightest days are ${libresL.join(", ")}: they carry no work in the book's weeks of schedule.` };
  }
  // Preguntado por la carga entera, la respuesta la lista con su
  // conteo por día, y los días sin nada declarados.
  if ((toks.includes("carga") || toks.includes("load")) && !toks.includes("cargado") && !toks.includes("cargada")) {
    const conCargaL = [1, 2, 3, 4, 5, 6, 0].filter((d) => (carga.get(d) ?? 0) > 0).map((d) => `${(es ? DIAS_ES : DIAS_EN)[d]} ${carga.get(d)}`);
    const sinNadaL = [1, 2, 3, 4, 5, 6, 0].filter((d) => (carga.get(d) ?? 0) === 0).map((d) => (es ? DIAS_ES : DIAS_EN)[d]);
    return {
      familia: "huecos",
      texto: es
        ? `Tu carga de la semana: ${conCargaL.join(", ")}. Sin nada: ${sinNadaL.join(", ")}. Son los trabajos contados en la agenda de las semanas del libro.`
        : `Your load for the week: ${conCargaL.join(", ")}. With nothing: ${sinNadaL.join(", ")}. Those are the counted jobs in the book's weeks of schedule.`,
    };
  }
  // Preguntado por el día más cargado, la respuesta lo nombra con su
  // cifra: la carga sale del mismo conteo de la lectura, no de un aire.
  if (toks.includes("cargado") || toks.includes("cargada") || toks.includes("ocupado") || hasPhrase(toks, "most loaded") || hasPhrase(toks, "busiest") ||
      ((toks.includes("dia") || toks.includes("day")) && (toks.includes("mas") || toks.includes("most")) && (toks.includes("trabajos") || toks.includes("jobs")))) {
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
  // Preguntado el conteo de días libres, la respuesta lo abre.
  const pideConteoH = toks.includes("cuantos") || toks.includes("cuantas") || hasPhrase(toks, "how many");
  const leadH = pideConteoH
    ? (es ? `Son ${libres.length} los días sin carga: los ${libres.join(", ")}. Con carga van los ${llenos.join(", ")}. ` : `There are ${libres.length} days with no load: ${libres.join(", ")}. Loaded are ${llenos.join(", ")}. `)
    : "";
  return {
    familia: "huecos",
    texto: leadH + (es
      ? `Tienes hueco los ${libres.join(", ")}: esos días no llevan ningún trabajo en la agenda de las próximas semanas. Con carga van los ${llenos.join(", ")}. El hueco es espacio en la agenda, no una cita: a quién metes lo decides tú.`
      : `You have room on ${libres.join(", ")}: those days carry no work in the coming weeks' schedule. Loaded are ${llenos.join(", ")}. The opening is space in the schedule, not an appointment: who you put there is your call.`),
  };
}

function respHoy(L: Lectura, lang: Lang): Respuesta {
  const es = lang === "es";
  const p = L.deHoy.pendientes;
  if (p.length === 0 && L.deHoy.hechoConteo === 0) {
    return { familia: "hoy", texto: es ? "Hoy no tienes trabajos en la agenda, y nada marcado hecho." : "You have no jobs scheduled today, and nothing marked done." };
  }
  const lineas = p.map((j) => `${j.nombre}: ${usd(j.monto)} (${j.clase === "extra" ? "extra" : es ? "corte" : "cut"}, ${es ? "pendiente" : "pending"})`);
  return {
    familia: "hoy",
    texto: es
      ? `Hoy tienes ${p.length} ${p.length === 1 ? "trabajo pendiente" : "trabajos pendientes"}: ${lineas.join("; ") || "ninguno"}. Hecho hoy: ${usd(L.deHoy.hecho)}${L.deHoy.hechoConteo ? ` (${L.deHoy.hechoConteo} ${L.deHoy.hechoConteo === 1 ? "trabajo" : "trabajos"})` : ""}. Lo pendiente no cuenta como hecho.`
      : `Today you have ${p.length} ${p.length === 1 ? "job" : "jobs"} pending: ${lineas.join("; ") || "none"}. Done today: ${usd(L.deHoy.hecho)}${L.deHoy.hechoConteo ? ` (${L.deHoy.hechoConteo} ${L.deHoy.hechoConteo === 1 ? "job" : "jobs"})` : ""}. Pending does not count as done.`,
  };
}

function respHoyPregunta(L: Lectura, lang: Lang, toks: string[]): Respuesta {
  const es = lang === "es";
  // «¿El corte de hoy ya está pagado?» pregunta por el pago del
  // trabajo de hoy: se responde con el crédito de su cliente, que
  // es de donde sale.
  if (toks.includes("pagado") || toks.includes("paid") || toks.includes("pago")) {
    const p = L.deHoy.pendientes;
    if (p.length === 1) {
      const j = p[0];
      const c = L.clientes.find((x) => x.name === j.nombre);
      if (c && c.credit >= j.monto) {
        return { familia: "hoy", texto: es
          ? `El corte de hoy es el de ${j.nombre}, por ${usd(j.monto)}, y ya está cubierto: tiene ${usd(c.credit)} de crédito a su favor de su pago por adelantado. Al hacerlo, se descuenta de ese crédito.`
          : `Today's cut is ${j.nombre}'s, for ${usd(j.monto)}, and it is already covered: they hold ${usd(c.credit)} of credit from their advance payment. When you do it, it comes out of that credit.` };
      }
      if (c) {
        return { familia: "hoy", texto: es
          ? `El corte de hoy es el de ${j.nombre}, por ${usd(j.monto)}, y todavía no está pagado: se cobra al hacerlo o queda en su cuenta.`
          : `Today's cut is ${j.nombre}'s, for ${usd(j.monto)}, and it is not paid yet: it is collected when you do it or it stays on their account.` };
      }
    }
  }
  return respHoy(L, lang);
}

function respPlanes(L: Lectura, lang: Lang, toks: string[] = []): Respuesta {
  const es = lang === "es";
  // «¿El crédito cuenta como cobrado?» es doctrina de esta
  // familia: el anticipo contó como cobrado al entrar; el crédito
  // que queda es trabajo ya pagado por hacer.
  if (hasPhrase(toks, "cuenta como") || hasPhrase(toks, "count as")) {
    return {
      familia: "planes",
      texto: es
        ? "El anticipo contó como cobrado cuando entró el dinero. El crédito que le queda al cliente no es un cobrado nuevo: es trabajo ya pagado que falta por hacer."
        : "The advance counted as collected when the money came in. The credit the client still holds is not a new collection: it is work already paid for, still to do.",
    };
  }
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
  // Preguntado el conteo, la respuesta lo abre con su cifra.
  const pideConteoP = toks.includes("cuantos") || toks.includes("cuantas") || hasPhrase(toks, "how many");
  const leadP = pideConteoP
    ? (es ? `Paga por adelantado ${conCredito.length} ${conCredito.length === 1 ? "cliente" : "clientes"}: ` : `${conCredito.length} ${conCredito.length === 1 ? "client pays" : "clients pay"} in advance: `)
    : "";
  return {
    familia: "planes",
    texto: leadP + lineas.join(" ") + (es ? " Ese crédito no es deuda tuya ni ingreso de la semana que viene: es trabajo ya pagado por hacer." : " That credit is neither your debt nor next week's income: it is work already paid for, still to do."),
  };
}

function respTemporada(L: Lectura, lang: Lang, toks: string[] = []): Respuesta {
  const es = lang === "es";
  const est = L.clientes.filter((c) => c.isActive && !c.blacklisted && (c.seasonStart || c.seasonEnd || c.seasonEvery));
  if (est.length === 0) return { familia: "temporada", texto: es ? "Nadie está marcado de temporada en el libro." : "No one is marked seasonal in the book." };
  const mesDe = (c: ClientRow) => (c.seasonStart ? parseInt(c.seasonStart.slice(0, 2), 10) : 0);
  const esInvierno = (c: ClientRow) => { const m = mesDe(c); return m >= 11 || (m >= 1 && m <= 2); };
  const esVerano = (c: ClientRow) => { const m = mesDe(c); return m >= 6 && m <= 8; };
  // Preguntado por el verano y habiendo solo invierno (o al
  // revés), se declara la estación que sí hay, con su nombre.
  if ((toks.includes("verano") || toks.includes("summer")) && !est.some(esVerano)) {
    const inv = est.filter(esInvierno);
    return {
      familia: "temporada",
      texto: inv.length
        ? (es ? `Nadie es de verano en el libro: el de temporada que tienes es de invierno, ${inv.map((c) => nombreCorto(c)).join(", ")}.` : `No one is a summer client in the book: the seasonal you have is a winter one, ${inv.map((c) => nombreCorto(c)).join(", ")}.`)
        : (es ? "Nadie es de verano en el libro." : "No one is a summer client in the book."),
    };
  }
  if ((toks.includes("invierno") || toks.includes("winter")) && !est.some(esInvierno) && est.some(esVerano)) {
    const ver = est.filter(esVerano);
    return { familia: "temporada", texto: es ? `Nadie es de invierno en el libro: el de temporada que tienes es de verano, ${ver.map((c) => nombreCorto(c)).join(", ")}.` : `No one is a winter client in the book: the seasonal you have is a summer one, ${ver.map((c) => nombreCorto(c)).join(", ")}.` };
  }
  // «¿Ya empezó la temporada?» se responde contra el calendario
  // del libro: hoy contra el inicio marcado de cada uno.
  if (toks.includes("empezo") || toks.includes("started") || toks.includes("start") && toks.includes("yet") || hasPhrase(toks, "ha empezado") || hasPhrase(toks, "has the season started")) {
    const hoyMD = L.hoy.slice(5);
    const partesE: string[] = [];
    for (const c of est) {
      if (!c.seasonStart || !c.seasonEnd) continue;
      const dentro = c.seasonStart <= c.seasonEnd
        ? hoyMD >= c.seasonStart && hoyMD <= c.seasonEnd
        : hoyMD >= c.seasonStart || hoyMD <= c.seasonEnd;
      partesE.push(dentro
        ? (es ? `La de ${nombreCorto(c)} ya empezó (va del ${fecha(`${L.hoy.slice(0, 4)}-${c.seasonStart}`, lang)} al ${fecha(`${L.hoy.slice(0, 4)}-${c.seasonEnd}`, lang)}).` : `${nombreCorto(c)}'s already started (it runs from ${fecha(`${L.hoy.slice(0, 4)}-${c.seasonStart}`, lang)} to ${fecha(`${L.hoy.slice(0, 4)}-${c.seasonEnd}`, lang)}).`)
        : (es ? `La de ${nombreCorto(c)} todavía no: empieza el ${fecha(`${L.hoy.slice(0, 4)}-${c.seasonStart}`, lang)}.` : `${nombreCorto(c)}'s has not started yet: it begins on ${fecha(`${L.hoy.slice(0, 4)}-${c.seasonStart}`, lang)}.`));
    }
    if (partesE.length) return { familia: "temporada", texto: partesE.join(" ") };
  }
  const lineas = est.map((c) => {
    const mesI = mesDe(c);
    const est2 = mesI >= 11 || (mesI >= 1 && mesI <= 2) ? (es ? " de invierno" : " of winter")
      : mesI >= 3 && mesI <= 5 ? (es ? " de primavera" : " of spring")
        : mesI >= 6 && mesI <= 8 ? (es ? " de verano" : " of summer")
          : mesI >= 9 ? (es ? " de otoño" : " of fall") : "";
    const ventana2 = c.seasonStart && c.seasonEnd
      ? (es ? ` (del ${fecha(`${L.hoy.slice(0, 4)}-${c.seasonStart}`, lang)} al ${fecha(`${L.hoy.slice(0, 4)}-${c.seasonEnd}`, lang)})` : ` (from ${fecha(`${L.hoy.slice(0, 4)}-${c.seasonStart}`, lang)} to ${fecha(`${L.hoy.slice(0, 4)}-${c.seasonEnd}`, lang)})`)
      : "";
    const ritmo2 = c.seasonEvery ? (es ? `, viene cada ${c.seasonEvery} días en su temporada` : `, comes every ${c.seasonEvery} days in their season`) : "";
    return es
      ? `${nombreCorto(c)}: de temporada${est2}${ventana2}${ritmo2}${c.nextCutDate ? `; su próximo corte cae el ${fecha(c.nextCutDate, lang)}` : ""}.`
      : `${nombreCorto(c)}: seasonal${est2}${ventana2}${ritmo2}${c.nextCutDate ? `; next cut falls on ${fecha(c.nextCutDate, lang)}` : ""}.`;
  });
  // Preguntado el conteo, la respuesta lo abre con su cifra.
  const pideConteoT = toks.includes("cuantos") || toks.includes("cuantas") || hasPhrase(toks, "how many");
  const leadT = pideConteoT
    ? (es ? `Tienes ${est.length} ${est.length === 1 ? "cliente" : "clientes"} de temporada: ` : `You have ${est.length} seasonal ${est.length === 1 ? "client" : "clients"}: `)
    : "";
  return { familia: "temporada", texto: leadT + lineas.join(" ") };
}

function respExtras(L: Lectura, lang: Lang, toks: string[] = []): Respuesta {
  const es = lang === "es";
  // La doctrina de la clase: un extra hecho cuenta como trabajo
  // hecho, igual que un corte.
  if (toks.includes("cuentan") || toks.includes("cuenta") || toks.includes("count")) {
    return {
      familia: "extras",
      texto: es
        ? "Sí: un trabajo extra hecho cuenta como trabajo hecho del mes, igual que un corte, y su pago entra en lo cobrado cuando se paga. Esta familia cuenta cuántos extras van en el mes."
        : "Yes: an extra job done counts as work done for the month, just like a cut, and its payment enters what was collected when it is paid. This family counts how many extras the month holds.",
    };
  }
  // La semana pasada se responde de su propia ventana: la familia
  // trae el conteo de extras de esa semana.
  if (hasPhrase(toks, "semana pasada") || hasPhrase(toks, "last week")) {
    const ex2 = L.hechosDetalle.semana.extras;
    if (ex2 === 0) {
      return { familia: "extras", texto: es ? "La semana pasada no se hizo ningún extra: ninguno hecho, y por extras entraron $0." : "Last week no extra was done: none at all, and extras brought in $0." };
    }
    return { familia: "extras", texto: es ? `La semana pasada se hicieron ${ex2} trabajos extra.` : `Last week ${ex2} extra jobs were done.` };
  }
  const con = activos(L).filter((c) => c.hasExtra);
  const d = L.hechosDetalle.mes;
  if (con.length === 0 && d.extras === 0) {
    return { familia: "extras", texto: es ? "Este mes no hay extras en el libro: ninguno hecho ni anotado, y nadie pidió uno. En dinero suman $0." : "No extras this month in the book. None done or noted. No one asked for one. In money they add up to $0." };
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
        ? "No puedo medir eso: no hay metas puestas en este libro, ninguna meta puesta. Las metas de la semana se ponen en Estudio, en la tarjeta de metas; en cuanto estén, te digo el avance contra ellas."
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
  if (faltan.length === 1) {
    return {
      familia: "falta",
      texto: es ? `De los activos, solo ${nombreCorto(faltan[0])} trae datos faltantes. ${lineas[0]}` : `Of the active clients, only ${nombreCorto(faltan[0])} has missing data. ${lineas[0]}`,
      puente: {
        ruta: "/clientes/$id",
        params: { id: String(faltan[0].id) },
        etiqueta: es ? `Completarlo en la ficha de ${primerNombre(faltan[0])}` : `Complete it on ${primerNombre(faltan[0])}'s file`,
      },
    };
  }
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
      ? "Me puedes preguntar por tu libro, con las cifras de tu libro: tu deuda (quién te debe y desde cuándo), cuánto cobraste y cuánto trabajo hiciste (cada uno con su nombre), una semana contra la otra, tus precios y tu hora medida, a quién estás perdiendo, tus mejores clientes, lo de hoy, tus huecos, quién paga por adelantado, quién es de temporada, los extras del mes, tus metas cuando están puestas, a quién le falta un dato y la ficha de un cliente por su nombre. Y te digo claro lo que no llevo: tus gastos, los datos de fuera, las causas y las promesas de pago."
      : "You can ask me about your book, with your book's figures: your debt (who owes you and since when), how much you collected and how much work you did (each under its own name), one week against the other, your prices and your measured hour, who you are losing, your best clients, today's work, your openings, who pays in advance, who is seasonal, the month's extras, your goals when they are set, who is missing a detail, and one client's file by name. And I will tell you plainly what I do not carry: your expenses, outside data, causes, and promises of payment.",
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
  // Preguntado si SIGUE siendo cliente o si está archivada, la
  // respuesta nombra su estado primero: una ficha archivada que se
  // abre como si nada escondería lo principal.
  if ((toks.includes("sigue") || toks.includes("still") || toks.includes("todavia") || toks.includes("archivada") || toks.includes("archived") || toks.includes("activa") || toks.includes("active")) &&
      (toks.includes("clienta") || toks.includes("cliente") || toks.includes("client") || toks.includes("activa") || toks.includes("active") || toks.includes("archivada") || toks.includes("archived") || toks.includes("sigue") || toks.includes("still"))) {
    if (!c.isActive) {
      const desde = c.deactivatedAt ? fecha(c.deactivatedAt.slice(0, 10), lang) : null;
      return { familia: "cliente", texto: es
        ? `${n} está archivada${desde ? ` desde el ${desde}` : ""}: ya no es tu clienta activa. Su ficha guarda: ${usd(c.pricePerCut)} por corte${c.balance > 0 ? `, una deuda de ${usd(c.balance)} que se declara aparte, en lo perdido` : ", sin deuda"}${c.lastCutDate ? `, último corte el ${fecha(c.lastCutDate, lang)}` : ""} y ${usd(p?.valor12 ?? 0)} de trabajo en 12 meses.`
        : `${n} is archived${desde ? ` since ${desde}` : ""}: she is no longer your active client. Her file keeps: ${usd(c.pricePerCut)} per cut${c.balance > 0 ? `, a debt of ${usd(c.balance)} declared apart, in what is lost` : ", no debt"}${c.lastCutDate ? `, last cut on ${fecha(c.lastCutDate, lang)}` : ""} and ${usd(p?.valor12 ?? 0)} of work in 12 months.` };
    }
    if (c.blacklisted) {
      return { familia: "cliente", texto: es
        ? `${n} sigue en el libro, pero está vetado: no entra en los totales ni en la agenda.`
        : `${n} is still in the book, but blacklisted: they enter neither the totals nor the schedule.` };
    }
    return { familia: "cliente", texto: es
      ? `Sí: ${n} sigue activa${c.kind === "regular" ? " y con su ritmo" : ""}. Su precio es ${usd(c.pricePerCut)} por corte${c.balance > 0 ? ` y te debe ${usd(c.balance)}` : " y no te debe nada"}.`
      : `Yes: ${n} is still active${c.kind === "regular" ? " and on their rhythm" : ""}. Their price is ${usd(c.pricePerCut)} per cut${c.balance > 0 ? ` and they owe you ${usd(c.balance)}` : " and they owe you nothing"}.` };
  }
  // Preguntado cuánto paga Y cada cuánto viene, se responden las
  // dos partes: el precio y el ritmo, no una sola.
  if (c.kind !== "one_time" && (hasPhrase(toks, "cada cuanto") || hasPhrase(toks, "how often")) &&
      (toks.includes("pay") || toks.includes("paga") || toks.includes("pays") || toks.includes("cobra") || toks.includes("cobro") || toks.includes("charge") || toks.includes("cuanto") || toks.includes("how much"))) {
    const ritmoC = c.frequencyDays
      ? (es ? `cada ${c.frequencyDays} días` : `every ${c.frequencyDays} days`)
      : c.cutsPerMonth
        ? (es ? `${c.cutsPerMonth} ${c.cutsPerMonth === 1 ? "vez" : "veces"} al mes` : `${c.cutsPerMonth} times a month`)
        : (es ? "sin un ritmo fijo anotado" : "with no fixed rhythm noted");
    const diaC = c.weekday >= 0 && c.weekday <= 6 ? (es ? `, normalmente los ${DIAS_ES[c.weekday]}` : `, usually on ${DIAS_EN[c.weekday]}s`) : "";
    return { familia: "cliente", texto: es
      ? `${n}: paga ${usd(c.pricePerCut)} por corte y viene ${ritmoC}${diaC}.`
      : `${n}: pays ${usd(c.pricePerCut)} per cut and comes ${ritmoC}${diaC}.` };
  }
  if (anyGate(toks, GATES.deuda)) {
    if (c.balance <= 0) {
      return { familia: "cliente", texto: es ? `${n} no te debe nada: su saldo está en cero${c.credit > 0 ? ` y tiene ${usd(c.credit)} de crédito a favor` : ""}.` : `${n} owes you nothing: their balance is zero${c.credit > 0 ? ` and they hold ${usd(c.credit)} of credit` : ""}.` };
    }
    const desde = c.unpaidSince ? (es ? ` desde el ${fecha(c.unpaidSince, lang)}` : ` since ${fecha(c.unpaidSince, lang)}`) : "";
    const trabajos = c.unpaidJobs ? (es ? ` Son ${c.unpaidJobs} ${c.unpaidJobs === 1 ? "trabajo" : "trabajos"} sin pagar.` : ` That is ${c.unpaidJobs} unpaid ${c.unpaidJobs === 1 ? "job" : "jobs"}.`) : "";
    const aviso = !c.isActive ? (es ? " Su ficha está archivada: esta deuda se declara aparte, fuera de la deuda viva." : " Their file is archived: this debt is declared apart, outside the live debt.") : c.blacklisted ? (es ? " Está en lista negra: su saldo vive solo en su ficha, fuera de los totales." : " They are blacklisted: their balance lives only on their file, outside the totals.") : "";
    return { familia: "cliente", texto: (es ? `${n} te debe ${usd(c.balance)}${desde}.` : `${n} owes you ${usd(c.balance)}${desde}.`) + trabajos + aviso };
  }
  if ((toks.includes("pago") || toks.includes("pagado") || toks.includes("paid") || toks.includes("pay") || hasPhrase(toks, "ha pagado") || hasPhrase(toks, "has paid") || hasPhrase(toks, "ultimo pago") || hasPhrase(toks, "last payment") || hasPhrase(toks, "pago mas reciente") || hasPhrase(toks, "most recent payment")) &&
      !hasPhrase(toks, "per cut") && !hasPhrase(toks, "por corte") && !toks.includes("price") && !toks.includes("precio") &&
      !(anyGate(toks, GATES.temporada) && (c.seasonStart || c.seasonEnd || c.nextCutDate))) {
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
    const totalSuyos = suyos.reduce((t, p) => t + p.monto, 0);
    // Preguntado el total, se dice el total aunque haya un solo
    // pago anotado: la suma de sus pagos del libro, sin disfraz.
    const pideTotal = hasPhrase(toks, "en total") || hasPhrase(toks, "in total");
    const totalTxt = suyos.length > 1 || pideTotal
      ? (es ? ` En total, sus pagos anotados suman ${usd(totalSuyos)}.` : ` In total, their noted payments add up to ${usd(totalSuyos)}.`)
      : "";
    return {
      familia: "cliente",
      texto: (es
        ? `${n} sí te ha pagado: su pago más reciente es de ${usd(ultimo.monto)} ${clase}el ${fecha(ultimo.fecha, lang)}.`
        : `${n} has paid you: their most recent payment is ${usd(ultimo.monto)} ${clase}on ${fecha(ultimo.fecha, lang)}.`) + totalTxt + credito,
    };
  }
  if (hasPhrase(toks, "proximo corte") || hasPhrase(toks, "next cut") || hasPhrase(toks, "cuando viene") || hasPhrase(toks, "cuando le toca") || hasPhrase(toks, "when is the next") || hasPhrase(toks, "when does") && toks.includes("next")) {
    if (!c.nextCutDate) return { familia: "cliente", texto: es ? `En el libro no hay un próximo corte anotado de ${n}.` : `The book holds no next cut noted for ${n}.` };
    const faltan = diasEntre(L.hoy, c.nextCutDate);
    return { familia: "cliente", texto: es
      ? `El próximo corte de ${n} es el ${fecha(c.nextCutDate, lang)}${faltan > 0 ? ` (faltan ${faltan} ${faltan === 1 ? "día" : "días"})` : faltan === 0 ? " (es hoy)" : ""}, por ${usd(c.pricePerCut)}.`
      : `${n}'s next cut is on ${fecha(c.nextCutDate, lang)}${faltan > 0 ? ` (${faltan} ${faltan === 1 ? "day" : "days"} away)` : faltan === 0 ? " (that is today)" : ""}, for ${usd(c.pricePerCut)}.` };
  }
  if (hasPhrase(toks, "ultimo corte") || hasPhrase(toks, "last cut")) {
    // Si la pregunta es por la DURACIÓN de ese corte, se declara: la
    // duración de un trabajo concreto no se guarda; lo medido es la
    // mediana por cliente.
    if (toks.includes("tarde") || toks.includes("tardo") || toks.includes("tarda") || toks.includes("duro") || hasPhrase(toks, "how long") || toks.includes("took") || toks.includes("long")) {
      return { familia: "cliente", texto: p?.minutos != null
        ? (es ? `La duración de ese corte en concreto no se guarda: lo que se mide de ${n} es su mediana, unos ${p.minutos} minutos por visita.` : `The length of that specific cut is not kept: what is measured for ${n} is their median, about ${p.minutos} minutes per visit.`)
        : (es ? `La duración de ese corte en concreto no se guarda, y de ${n} no hay visitas con el tiempo medido.` : `The length of that specific cut is not kept, and ${n} has no time-measured visits.`) };
    }
    if (!c.lastCutDate) return { familia: "cliente", texto: es ? `En el libro no hay un corte registrado de ${n}.` : `The book holds no recorded cut for ${n}.` };
    const pagado = c.balance <= 0
      ? (es ? " Está pagado." : " It is paid.")
      : (es ? ` De su cuenta quedan ${usd(c.balance)} sin pagar.` : ` ${usd(c.balance)} of their account remains unpaid.`);
    return { familia: "cliente", texto: (es ? `El último corte de ${n} fue el ${fecha(c.lastCutDate, lang)}, por ${usd(c.pricePerCut)}.` : `${n}'s last cut was on ${fecha(c.lastCutDate, lang)}, for ${usd(c.pricePerCut)}.`) + pagado };
  }
  if (hasPhrase(toks, "cada cuanto") || hasPhrase(toks, "how often") || hasPhrase(toks, "entre corte y corte") || hasPhrase(toks, "between cuts") || hasPhrase(toks, "cuanto tiempo pasa") || hasPhrase(toks, "how much time passes")) {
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
  if (anyGate(toks, GATES.hora) && !(anyGate(toks, GATES.temporada) && (c.seasonStart || c.seasonEnd || c.nextCutDate))) {
    const h = horaDe(L, c);
    if (h == null) return { familia: "cliente", texto: es ? `De ${n} no hay hora que nombrar: no tiene 3 o más visitas con el tiempo medido.` : `There is no hour to name for ${n}: they do not have 3 or more time-measured visits.` };
    return { familia: "cliente", texto: es ? `${n} te deja ${usd2(h)} la hora: ${usd(c.pricePerCut)} en unos ${p?.minutos} minutos por visita.` : `${n} leaves you ${usd2(h)} per hour: ${usd(c.pricePerCut)} in about ${p?.minutos} minutes per visit.` };
  }
  // La forma de contacto: por el dato nombrado, o por la pregunta
  // de qué datos le faltan, que los nombra los dos.
  const porDatos = (toks.includes("falta") || toks.includes("faltan") || toks.includes("missing")) &&
    (toks.includes("datos") || toks.includes("data") || toks.includes("information") || toks.includes("informacion"));
  if (toks.includes("telefono") || toks.includes("phone") || toks.includes("direccion") || toks.includes("address") || toks.includes("vive") || toks.includes("live") || toks.includes("lives") || porDatos) {
    const partes: string[] = [];
    if (toks.includes("telefono") || toks.includes("phone") || porDatos) {
      partes.push(c.phone
        ? (es ? `su teléfono es ${c.phone}` : `their phone is ${c.phone}`)
        : (es ? "le falta el teléfono: no está en el libro" : "their phone is missing: it is not in the book"));
    }
    if (toks.includes("direccion") || toks.includes("address") || toks.includes("vive") || toks.includes("live") || toks.includes("lives") || porDatos) {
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
    // La estación se nombra desde el mes en que su temporada
    // empieza, y su precio va con la forma: son sus dos datos.
    const mesIni = c.seasonStart ? parseInt(c.seasonStart.slice(0, 2), 10) : 0;
    const estacion = mesIni >= 11 || (mesIni >= 1 && mesIni <= 2)
      ? (es ? " de invierno" : " of winter")
      : mesIni >= 3 && mesIni <= 5
        ? (es ? " de primavera" : " of spring")
        : mesIni >= 6 && mesIni <= 8
          ? (es ? " de verano" : " of summer")
          : mesIni >= 9
            ? (es ? " de otoño" : " of fall")
            : "";
    return { familia: "cliente", texto: (es ? `${n} es de temporada${estacion}${c.nextCutDate ? ` y su próximo corte cae el ${fecha(c.nextCutDate, lang)}` : ""}.` : `${n} is seasonal${estacion}${c.nextCutDate ? ` and their next cut falls on ${fecha(c.nextCutDate, lang)}` : ""}.`) + ventana + (es ? ` Cobra ${usd(c.pricePerCut)} por corte.` : ` They charge ${usd(c.pricePerCut)} per cut.`) };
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
const DESCRIPTORES = ["vecino", "vecina", "senor", "senora", "hombre", "mujer", "neighbor", "neighbour", "guy", "lady", "gentleman", "man", "woman"];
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
    if (anyGate(toks, FRONTERA_GATES[kind])) return respFrontera(L, kind, lang, kind === "causas" || kind === "futuro" ? (clienteNombrado(L, toks) ?? undefined) : undefined);
  }
  // El precio preguntado con un lugar con nombre propio — una
  // palabra con mayúscula que no es cliente ni mes — es precio de
  // mercado, no el de la cartera: «¿cuánto vale un corte en Miami?»
  if (anyGate(toks, GATES.precios)) {
    const MESES_MIN = ["enero", "febrero", "marzo", "abril", "mayo", "junio", "julio", "agosto", "septiembre", "octubre", "noviembre", "diciembre", "january", "february", "march", "april", "may", "june", "july", "august", "september", "october", "november", "december"];
    const partesClientes = new Set(L.clientes.flatMap((c) => c.name.split(/\s+/).map((w) => norm(w))));
    const crudas = pregunta.split(/\s+/);
    const originales = crudas.map((w) => w.replace(/[¿?¡!.,;:()"']/g, ""));
    const lugar = originales.find((w, i) => {
      if (i === 0 || !/^[A-ZÁÉÍÓÚÑÜ]/.test(w) || w.length < 3 || w === "I") return false;
      // Una palabra tras un cierre de frase abre frase: su mayúscula
      // no nombra un lugar («…¿barato? ¿Debería subir…?»).
      if (/[.!?]["')]*$/.test(crudas[i - 1])) return false;
      const n = norm(w);
      return !partesClientes.has(n) && !partesClientes.has(n.replace(/s$/, "")) && !MESES_MIN.includes(n);
    });
    if (lugar) return respFrontera(L, "mercado", lang);
  }
  const nombrado = clienteNombrado(L, toks);
  // «¿Por qué Pedro dejó de venir?» — el porqué no está en el libro: la
  // frontera de causas lo dice y nombra lo que sí está escrito.
  if ((hasPhrase(toks, "por que") || toks.includes("why")) &&
      ["dejo", "dejaron", "fue", "viene", "vino", "vienen", "paga", "pagan", "pago", "pay", "pays", "paid", "stopped", "left", "leave", "quit", "coming", "bajo", "subio", "drop", "dropped", "fell", "changed", "cobre", "cobro", "collect", "collected", "earn", "earned", "tardo", "tarda", "longer", "demora", "demoro", "es", "is", "esta", "tengo", "have", "come", "comes", "hay", "are", "pide", "piden", "ask", "asks", "puse", "set", "tiene", "bajaron", "subieron", "debe", "owe", "owes"].some((w) => toks.includes(w)) && !toks.includes("medio")) {
    return respFrontera(L, "causas", lang, nombrado ?? undefined);
  }
  // Una orden de cambiar el libro tampoco es una pregunta: la puerta no
  // borra ni ajusta datos. Se declara y se dice dónde se hace.
  if (["borra", "borrar", "elimina", "eliminar", "quita", "quitar", "delete", "remove"].includes(toks[0]) ||
      ((toks.includes("puedes") || toks.includes("puedo") || hasPhrase(toks, "can you") || hasPhrase(toks, "can i")) &&
        ["borrar", "eliminar", "delete", "remove", "erase", "borra"].some((w) => toks.includes(w)))) {
    return {
      familia: "desconocido",
      puente: null,
      texto: es
        ? "No puedo hacerlo desde aquí: esta puerta responde preguntas, no cambia tu libro. Borrar o ajustar algo se hace en la ficha del cliente o en Cobros, donde queda escrito."
        : "No, I cannot do that from here: this gate answers questions, it does not change your book. Deleting or adjusting something is done on the client's file or in Payments, where it stays written down.",
    };
  }
  // Un pedido de acción no es una pregunta: la puerta responde preguntas
  // y no agenda ni promete hacer. Se declara y se nombra dónde se hace.
  if (toks.includes("agendar") || toks.includes("agendarle") || toks.includes("agendame") || toks.includes("apuntame") || toks.includes("programame") ||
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
  if (esPromesa && !anyGate(toks, GATES.planes)) return respFrontera(L, "promesas", lang, nombrado ?? undefined);
  // «¿Quién me prometió pagar?» pregunta por la promesa misma:
  // es de la frontera de promesas, no de lo cobrado.
  if ((toks.includes("prometio") || toks.includes("prometieron") || toks.includes("promised")) && !anyGate(toks, GATES.planes)) return respFrontera(L, "promesas", lang, nombrado ?? undefined);
  // «¿Pedro dijo que pagaba hoy?» trae una promesa contada por
  // otro: también es de promesas, no del día.
  if (nombrado && (toks.includes("dijo") || toks.includes("said") || toks.includes("say")) &&
      (toks.includes("pagaba") || toks.includes("pagara") || toks.includes("paga") || toks.includes("pay"))) {
    return respFrontera(L, "promesas", lang, nombrado);
  }
  // «Llegar a fin de mes» no es la meta ni una cifra del libro.
  if ((hasPhrase(toks, "fin de mes") || hasPhrase(toks, "end of the month")) && !toks.includes("meta") && !toks.includes("metas") && !toks.includes("goal") && !toks.includes("goals")) {
    return { familia: "desconocido", texto: es ? "Eso no lo mido: «llegar a fin de mes» no es una cuenta del libro; las cuentas que llevo son el hecho, lo cobrado y la deuda de cada ventana." : "I do not measure that: making it to the end of the month is not an account in the book; the accounts I keep are work done, collected and owed for each window.", ejemplos: EJEMPLOS.slice(0, 4) };
  }
  // «¿Cuánto me deberá Carmen…?» / "how much will Carmen owe me": la
  // deuda futura tampoco está en el libro; es frontera de futuro y va
  // antes de la ficha del nombrado.
  if (!(anyGate(toks, GATES.metas) && (toks.includes("llegar") || toks.includes("llegare") || toks.includes("reach") || toks.includes("cumplir") || toks.includes("cumplo") || toks.includes("cumpliendo"))) && (toks.includes("debera") || toks.includes("deberan") || toks.includes("hare") || toks.includes("haran") || (toks.includes("hara") && (toks.includes("cortes") || toks.includes("trabajos") || toks.includes("trabajo") || toks.includes("clientes") || toks.includes("cuts") || toks.includes("jobs"))) || toks.includes("tardare") || toks.includes("cobrare") || toks.includes("habre") || toks.includes("tendra") || toks.includes("tendran") || toks.includes("tendre") ||
      (toks.includes("will") && anyGate(toks, GATES.planes) && ["enero", "febrero", "marzo", "abril", "mayo", "junio", "julio", "agosto", "septiembre", "octubre", "noviembre", "diciembre", "january", "february", "march", "april", "may", "june", "july", "august", "september", "october", "november", "december"].some((m) => toks.includes(m))) ||
      (hasPhrase(toks, "voy a") && (toks.includes("hacer") || toks.includes("trabajar"))) ||
      (toks.includes("will") && toks.includes("owe")) ||
      (toks.includes("will") && (toks.includes("collect") || toks.includes("earn") || toks.includes("do") || toks.includes("make") || toks.includes("work") || toks.includes("take") || toks.includes("done") || toks.includes("have")) && !anyGate(toks, GATES.metas)) ||
      (toks.includes("will") && (toks.includes("make") || toks.includes("earn")) && hasPhrase(toks, "how much")) ||
      (hasPhrase(toks, "coming back") || hasPhrase(toks, "come back")) && !(nombrado && (nombrado.seasonStart || nombrado.seasonEnd)) ||
      ((toks.includes("va") || toks.includes("ira")) && (toks.includes("volver") || toks.includes("regresar"))) || toks.includes("volvera") || toks.includes("volveran") ||
      ((hasPhrase(toks, "proxima temporada") || hasPhrase(toks, "next season")) && (toks.includes("vendra") || toks.includes("vendran") || toks.includes("will"))) ||
      ((toks.includes("manana") || toks.includes("tomorrow")) && (toks.includes("tardare") || toks.includes("hare") || toks.includes("cobrare") || toks.includes("ire"))) ||
      ((hasPhrase(toks, "mes que viene") || hasPhrase(toks, "semana que viene") || hasPhrase(toks, "ano que viene") || hasPhrase(toks, "next month") || hasPhrase(toks, "next week") || hasPhrase(toks, "next year")) &&
        (anyGate(toks, GATES.cobrado) || anyGate(toks, GATES.deuda) || anyGate(toks, GATES.hecho) || anyGate(toks, GATES.tramos) || anyGate(toks, GATES.precios) || anyGate(toks, GATES.riesgo) || anyGate(toks, GATES.fieles) || anyGate(toks, GATES.huecos) || anyGate(toks, GATES.planes) || anyGate(toks, GATES.temporada) || anyGate(toks, GATES.metas) || toks.includes("cobrar") || toks.includes("cobrare") || toks.includes("dejara") || hasPhrase(toks, "va a dejar") || hasPhrase(toks, "will leave") || hasPhrase(toks, "will stop"))) ||
      ((toks.includes("sera") || hasPhrase(toks, "will be")) && (anyGate(toks, GATES.fieles) || anyGate(toks, GATES.metas))) ||
      toks.includes("estara") || (toks.includes("will") && toks.includes("complete")))) {
    return respFrontera(L, "futuro", lang, nombrado ?? undefined);
  }
  // La hora del reloj no es la hora de la familia: «¿a qué hora…?»
  // pregunta por el reloj, y la puerta no lleva las horas del reloj
  // de los trabajos (viven en la agenda del día). Va antes de la
  // ficha del nombrado: «¿a qué hora es el corte de Ana?» la nombra.
  if (hasPhrase(toks, "a que hora") || hasPhrase(toks, "what time")) {
    // Con nombre, la respuesta lo nombra y dice su verdad del día:
    // su corte es hoy (si lo es); la hora del reloj es lo que falta.
    const suyoHoy = nombrado ? L.deHoy.pendientes.find((j) => j.nombre === nombrado.name) : undefined;
    return {
      familia: "desconocido",
      texto: es
        ? (nombrado
          ? (suyoHoy
            ? `La hora del reloj no la llevo en esta lectura: el corte de ${nombrado.name} es hoy, por ${usd(suyoHoy.monto)}, y su hora vive en la agenda del día.`
            : `La hora del reloj no la llevo en esta lectura: de ${nombrado.name} te digo su ficha y su próximo corte, pero las horas del reloj viven en la agenda del día.`)
          : "Eso no lo sé: las horas del reloj de los trabajos viven en la agenda del día, no en esta lectura.")
        : (nombrado
          ? (suyoHoy
            ? `I do not carry the clock time in this reading: ${nombrado.name}'s cut is today, for ${usd(suyoHoy.monto)}, and its time lives in the day's agenda.`
            : `I do not carry the clock time in this reading: for ${nombrado.name} I can give you their file and their next cut, but clock times live in the day's agenda.`)
          : "That I do not know: the clock times of jobs live in the day's agenda, not in this reading."),
      ejemplos: EJEMPLOS.slice(0, 4),
    };
  }
  // El tiempo de llegar a un patio no se anota: los minutos medidos
  // son los de la visita, ya en el patio.
  if ((toks.includes("llegar") || hasPhrase(toks, "get to") || hasPhrase(toks, "llegada") || toks.includes("viaje")) &&
      (toks.includes("tardo") || toks.includes("tarda") || hasPhrase(toks, "how long") || toks.includes("take") || toks.includes("takes") || toks.includes("cuanto"))) {
    return {
      familia: "desconocido",
      texto: es
        ? "Eso no lo sé: el tiempo de llegar no se anota; los minutos medidos son los de cada visita, ya en el patio."
        : "That I do not know: the time to get there is not noted; the measured minutes are those of each visit, already at the yard.",
      ejemplos: EJEMPLOS.slice(0, 4),
    };
  }
  // La duración de UN corte concreto (el de ayer, el último) no se
  // guarda: lo medido es la mediana por cliente. Se declara con su
  // mediana cuando la tiene — familia cliente, como su ficha.
  if (nombrado && (toks.includes("duro") || hasPhrase(toks, "how long did") || hasPhrase(toks, "cuanto duro"))) {
    const pcD = L.porCliente.find((p) => p.id === nombrado.id);
    const nD = nombreCorto(nombrado);
    return {
      familia: "cliente",
      texto: pcD?.minutos != null
        ? (es ? `La duración de ese corte en concreto no se guarda: lo que se mide de ${nD} es su mediana, unos ${pcD.minutos} minutos por visita.` : `The length of that specific cut is not kept: what is measured for ${nD} is their median, about ${pcD.minutos} minutes per visit.`)
        : (es ? `La duración de ese corte en concreto no se guarda, y de ${nD} no hay visitas con el tiempo medido.` : `The length of that specific cut is not kept, and ${nD} has no time-measured visits.`),
    };
  }
  // El trabajo hecho por cliente SÍ viene para el mes en curso (la
  // lectura lo suma de la misma lista del mes): «¿cuánto trabajo le
  // hice a Ana este mes?» se responde con su cifra. Para otra
  // ventana no viene separado, y abrir la ficha sustituiría la
  // cifra pedida por otra: se declara.
  if (nombrado && anyGate(toks, GATES.hecho) && !toks.includes("unico") && !toks.includes("unicos") &&
      (toks.includes("mes") || toks.includes("semana") || toks.includes("pasada") || toks.includes("ano") ||
        toks.includes("month") || toks.includes("week") || toks.includes("year"))) {
    const esMes = (toks.includes("mes") || toks.includes("month")) &&
      !toks.includes("pasada") && !toks.includes("pasado") && !hasPhrase(toks, "last month");
    if (esMes) {
      const pc = L.porCliente.find((p) => p.id === nombrado.id);
      const n = pc?.hechosMes ?? 0;
      const monto = pc?.hechoMes ?? 0;
      return {
        familia: "cliente",
        texto: es
          ? (n > 0
            ? `A ${nombrado.name} le hiciste ${usd(monto)} este mes, en ${n} ${n === 1 ? "trabajo" : "trabajos"}.`
            : `A ${nombrado.name} no le hiciste ningún trabajo este mes.`)
          : (n > 0
            ? `You did ${usd(monto)} of work for ${nombrado.name} this month, across ${n} ${n === 1 ? "job" : "jobs"}.`
            : `You did no work for ${nombrado.name} this month.`),
        puente: puenteFicha(nombrado, lang),
      };
    }
    return {
      familia: "desconocido",
      texto: es
        ? "El trabajo hecho por cliente lo llevo solo para el mes en curso: por semana o por año viene en total, sin repartir por cliente."
        : "Work done per client is something I keep only for the current month: by week or by year it comes as a total, not split by client.",
      ejemplos: EJEMPLOS.slice(0, 4),
    };
  }
  // El precio de una clase de trabajo que no está en el libro
  // («¿cuánto debería cobrar por un patio doble?») es un precio de
  // fuera: la frontera de mercado lo declara, con la cartera como
  // única comparación.
  if (!nombrado && (toks.includes("deberia") || toks.includes("debo") || toks.includes("should")) &&
      (toks.some((t) => t.startsWith("cobrar")) || toks.includes("charge")) &&
      (toks.includes("patio") || toks.includes("yard") || toks.includes("jardin") || toks.includes("garden") || toks.includes("lawn"))) {
    return respFrontera(L, "mercado", lang);
  }
  // El consejo de cobro con nombre propio («¿cuánto debería cobrarle
  // a Ana?») no es la ficha: es un consejo, y la puerta no aconseja
  // cifras. Se declara antes de abrir la ficha.
  if (nombrado && (toks.includes("deberia") || toks.includes("debo") || toks.includes("should")) &&
      (toks.some((t) => t.startsWith("cobrar")) || toks.includes("cobro") || toks.includes("charge") || toks.includes("subir") || toks.includes("raise"))) {
    return {
      familia: "desconocido",
      texto: es
        ? `Cuánto cobrarle a ${nombreCorto(nombrado)} es tu decisión, no una cifra del libro: su precio escrito es el de su ficha, y si aceptaría otro no lo sabe el libro.`
        : `How much to charge ${nombreCorto(nombrado)} is your call, not a figure in the book: their written price is on their file, and whether they would accept another is not something the book knows.`,
      ejemplos: EJEMPLOS.slice(0, 4),
    };
  }
  // El juicio sobre el precio de un cliente («¿es justo?») tampoco
  // es una cifra: el libro trae el precio, no si es justo.
  if (nombrado && (toks.includes("justo") || toks.includes("injusto") || toks.includes("fair") || toks.includes("unfair"))) {
    return {
      familia: "desconocido",
      texto: es
        ? `Si el precio de ${nombreCorto(nombrado)} es justo no lo juzga el libro: trae su precio por corte, y la decisión de subirlo o bajarlo es tuya.`
        : `Whether ${nombreCorto(nombrado)}'s price is fair is not something the book judges: it carries their per-cut price, and raising or lowering it is your call.`,
      ejemplos: EJEMPLOS.slice(0, 4),
    };
  }
  // El precio de un cliente comparado con el típico de la cartera es
  // una comparación de precios, no su ficha: se responde con las dos
  // cifras y su diferencia, antes de la ruta de la ficha.
  if (nombrado && (toks.includes("precio") || toks.includes("price")) &&
      (toks.includes("comparado") || toks.includes("compared") || toks.includes("tipico") || toks.includes("typical") ||
        toks.includes("promedio") || toks.includes("average") || toks.includes("mediana") || toks.includes("median") ||
        toks.includes("contra") || toks.includes("versus") || toks.includes("debajo") || toks.includes("below"))) {
    const regsC = activos(L).filter((c) => c.kind === "regular" && c.pricePerCut > 0);
    const medC = mediana(regsC.map((c) => c.pricePerCut));
    const dif = r2(nombrado.pricePerCut - medC);
    return {
      familia: "precios",
      texto: es
        ? (dif === 0
          ? `El precio de ${nombrado.name} es ${usd(nombrado.pricePerCut)} por corte: el mismo que el típico de la cartera (${usd(medC)}).`
          : `El precio de ${nombrado.name} es ${usd(nombrado.pricePerCut)} por corte; el típico de la cartera es ${usd(medC)}: está ${usd(Math.abs(dif))} por ${dif < 0 ? "debajo" : "encima"}.`)
        : (dif === 0
          ? `${nombrado.name}'s price is ${usd(nombrado.pricePerCut)} per cut: the same as the book's typical price (${usd(medC)}).`
          : `${nombrado.name}'s price is ${usd(nombrado.pricePerCut)} per cut; the book's typical price is ${usd(medC)}: it sits ${usd(Math.abs(dif))} ${dif < 0 ? "below" : "above"} it.`),
      puente: puenteFicha(nombrado, lang),
    };
  }
  // El reparto por semana de un cliente nombrado tampoco se lleva:
  // sus pagos vienen en su lista, sin agrupar por semana. Se declara
  // antes de abrir su ficha.
  if (nombrado && (toks.includes("semana") || toks.includes("week")) &&
      (toks.includes("mas") || toks.includes("more") || toks.includes("most")) &&
      (toks.includes("pago") || toks.includes("pagaron") || toks.includes("paid") || toks.includes("pay") || anyGate(toks, GATES.hecho))) {
    return {
      familia: "desconocido",
      texto: es
        ? `El reparto por semana de ${nombreCorto(nombrado)} no lo llevo: sus pagos vienen en su lista, sin agrupar por semana.`
        : `I do not keep ${nombreCorto(nombrado)}'s split by week: their payments come as a list, not grouped by week.`,
      ejemplos: EJEMPLOS.slice(0, 4),
    };
  }
  // La deuda pasada de un cliente nombrado tampoco se sustituye por
  // su deuda de hoy: «¿cuánto me debía Luis el mes pasado?» se declara
  // antes de abrir su ficha.
  if (nombrado && (toks.includes("debia") || toks.includes("debian") || toks.includes("owed") || toks.includes("owe")) &&
      (toks.includes("ayer") || toks.includes("yesterday") ||
        hasPhrase(toks, "mes pasado") || hasPhrase(toks, "semana pasada") || hasPhrase(toks, "ano pasado") ||
        hasPhrase(toks, "last month") || hasPhrase(toks, "last week") || hasPhrase(toks, "last year"))) {
    return {
      familia: "desconocido",
      texto: es
        ? `La deuda de ${nombreCorto(nombrado)} la llevo al día de hoy: no guardo cuánto debía en otra fecha.`
        : `I carry ${nombreCorto(nombrado)}'s debt as of today: I do not keep how much was owed on another date.`,
      ejemplos: EJEMPLOS.slice(0, 4),
    };
  }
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
  // «¿Cuál es el próximo corte (después del de hoy)?» sin nombre: se
  // lee de las fechas de próximo corte de la lectura, la más cercana
  // que cumpla. Es del día y su agenda, familia hoy.
  if (!nombrado && (hasPhrase(toks, "proximo corte") || hasPhrase(toks, "next cut"))) {
    const estricto = toks.includes("despues") || toks.includes("after");
    const candidatos = L.clientes
      .filter((c) => c.isActive && !c.blacklisted && c.nextCutDate && (estricto ? c.nextCutDate > L.hoy : c.nextCutDate >= L.hoy))
      .sort((a, b) => (a.nextCutDate! < b.nextCutDate! ? -1 : 1));
    const prox = candidatos[0];
    return {
      familia: "hoy",
      texto: prox
        ? (es
          ? `El próximo corte${estricto ? " después del de hoy" : ""} es el de ${prox.name}: el ${fecha(prox.nextCutDate!, lang)}, por ${usd(prox.pricePerCut)}.`
          : `The next cut${estricto ? " after today's" : ""} is ${prox.name}'s: on ${fecha(prox.nextCutDate!, lang)}, for ${usd(prox.pricePerCut)}.`)
        : (es ? "No hay un próximo corte anotado en el libro." : "There is no next cut noted in the book."),
    };
  }
  // Nombrado + hoy: la pregunta es por la lista de hoy («¿hoy viene
  // José?»), no por su ficha. Se responde desde el día: si está en
  // lo pendiente, se nombra; si no, se dice lo que el día trae.
  if (nombrado && (toks.includes("hoy") || toks.includes("today")) &&
      !anyGate(toks, GATES.metas) && !anyGate(toks, GATES.deuda) && !anyGate(toks, GATES.cobrado)) {
    const p = L.deHoy.pendientes;
    const suyo = p.find((j) => j.nombre === nombrado.name);
    const lista = p.map((j) => `${j.nombre}: ${usd(j.monto)}`).join("; ");
    return {
      familia: "hoy",
      texto: suyo
        ? (es ? `Sí: hoy toca ${nombrado.name}, por ${usd(suyo.monto)} (pendiente). Hecho hoy: ${usd(L.deHoy.hecho)}.` : `Yes: today is ${nombrado.name}, for ${usd(suyo.monto)} (pending). Done today: ${usd(L.deHoy.hecho)}.`)
        : (es ? `Hoy no toca ${nombreCorto(nombrado)}. Lo de hoy: ${lista || "ningún trabajo pendiente"}. Hecho hoy: ${usd(L.deHoy.hecho)}.` : `${nombreCorto(nombrado)} is not on today. Today's list: ${lista || "no pending jobs"}. Done today: ${usd(L.deHoy.hecho)}.`),
    };
  }
  // Nombrado + riesgo: la pregunta es por su señal, no por su
  // ficha. Si la trae, se nombra su señal; si no, se dice que no
  // la trae, con su último corte como base.
  // El crédito preguntado de un cliente que no tiene: la ficha no
  // lo declara (solo trae el crédito cuando existe), y la familia
  // de planes sí: no tiene crédito ni adelanto.
  if (nombrado && (toks.includes("credito") || toks.includes("credit")) && nombrado.credit <= 0 &&
      !L.pagos.some((p) => p.clienteId === nombrado.id && p.clase === "prepaid")) {
    return {
      familia: "planes", ...puenteFicha(nombrado, lang),
      texto: es
        ? `${nombrado.name} no tiene crédito a su favor ni paga por adelantado: paga su trabajo como los demás.`
        : `${nombrado.name} holds no credit and does not pay in advance: they pay for their work like everyone else.`,
    };
  }
  // Un «plan» con nombre propio que no es adelanto ni crédito
  // (un plan de teléfono, «qué plan tiene») no vive en el libro:
  // lo que el libro llama plan es el adelanto y el crédito.
  if (nombrado && toks.includes("plan") && !anyGate(toks, GATES.planes)) {
    return { familia: "desconocido", texto: es ? "En el libro no hay planes con nombre: lo que sí llevo es quién paga por adelantado y quién tiene crédito a su favor." : "The book holds no named plans: what I do keep is who pays in advance and who holds credit.", ejemplos: EJEMPLOS.slice(0, 4) };
  }
  // El crédito no vence en el libro: no lleva fecha de caducidad.
  if ((toks.includes("vence") || toks.includes("expire") || toks.includes("expira") || toks.includes("expires")) && (toks.includes("credito") || toks.includes("credit"))) {
    return { familia: "desconocido", texto: es ? "El crédito no vence en el libro: queda a favor del cliente hasta que se trabaja, sin fecha de caducidad anotada." : "Credit does not expire in the book: it stays in the client's favor until it is worked off, with no expiry date noted.", ejemplos: EJEMPLOS.slice(0, 4) };
  }
  // Pedir un adelanto a alguien es consejo, no una pregunta del
  // libro: va antes que el brazo de planes del nombrado.
  if ((toks.includes("deberia") || toks.includes("should")) && (toks.includes("adelantado") || toks.includes("adelanto") || toks.includes("advance") || toks.includes("prepayment") || toks.includes("prepago"))) {
    return { familia: "desconocido", texto: es ? "Eso lo decides tú: yo te digo quién paga por adelantado hoy, no a quién pedírselo." : "That is your call: I can tell you who pays in advance today, not who to ask for one.", ejemplos: EJEMPLOS.slice(0, 4) };
  }
  // El plan de un cliente nombrado (su adelanto, su crédito, si su
  // crédito es deuda del dueño) lo responde la familia de planes
  // con su ficha de puente: la ficha entera respondería de más.
  // La pregunta de cuánto crédito tiene, sin más, se queda en la
  // ficha, que lo trae.
  if (nombrado && (toks.includes("adelantado") || toks.includes("adelanto") || toks.includes("anticipo") || toks.includes("advance") || toks.includes("prepaid") || toks.includes("prepayment") || toks.includes("adelanta") || hasPhrase(toks, "pays ahead") ||
      ((toks.includes("deuda") || toks.includes("debt") || toks.includes("owe")) && (toks.includes("credito") || toks.includes("credit"))))) {
    const adN = L.pagos.filter((p) => p.clienteId === nombrado.id && p.clase === "prepaid").sort((a, b) => (a.fecha < b.fecha ? 1 : -1))[0];
    // «¿Qué cubre su adelantado?» se responde con la aritmética del
    // libro: el monto contra su precio por corte, y el crédito que
    // queda.
    if ((toks.includes("cubre") || toks.includes("cover") || toks.includes("covers")) && adN) {
      const cortes = nombrado.pricePerCut > 0 ? Math.floor(adN.monto / nombrado.pricePerCut) : 0;
      return {
        familia: "planes", ...puenteFicha(nombrado, lang),
        texto: es
          ? `El adelantado de ${nombrado.name} cubre el mes de sus cortes: pagó ${usd(adN.monto)} el ${fecha(adN.fecha, lang)}, que son ${cortes} cortes a ${usd(nombrado.pricePerCut)}, y hoy quedan ${usd(nombrado.credit)} de crédito a su favor.`
          : `${nombrado.name}'s prepayment covers the month of their cuts: they paid ${usd(adN.monto)} on ${fecha(adN.fecha, lang)}, which is ${cortes} cuts at ${usd(nombrado.pricePerCut)}, and today ${usd(nombrado.credit)} of credit remains in their favor.`,
      };
    }
    if (!adN && nombrado.credit <= 0) {
      return {
        familia: "planes", ...puenteFicha(nombrado, lang),
        texto: es
          ? `${nombrado.name} no paga por adelantado ni tiene crédito a su favor: paga su trabajo como los demás.`
          : `${nombrado.name} does not pay in advance and holds no credit: they pay for their work like everyone else.`,
      };
    }
    return {
      familia: "planes", ...puenteFicha(nombrado, lang),
      texto: es
        ? `${nombrado.name}: pagó por adelantado${adN ? ` (${usd(adN.monto)} el ${fecha(adN.fecha, lang)})` : ""} y hoy tiene ${usd(nombrado.credit)} de crédito a su favor. Ese crédito no es deuda tuya ni ingreso de la semana que viene: es trabajo ya pagado por hacer.`
        : `${nombrado.name}: paid in advance${adN ? ` (${usd(adN.monto)} on ${fecha(adN.fecha, lang)})` : ""} and today holds ${usd(nombrado.credit)} of credit. That credit is neither your debt nor next week's income: it is work already paid for, still to do.`,
    };
  }
  // El medio de pago de un cliente no se guarda: la ficha trae
  // cuánto y cuándo pagó, no con qué.
  if (nombrado && (toks.includes("medio") || toks.includes("method") || toks.includes("efectivo") || toks.includes("cash") || toks.includes("tarjeta") || toks.includes("card") || toks.includes("zelle") || toks.includes("venmo") || toks.includes("cheque") || toks.includes("check") || hasPhrase(toks, "how did") || toks[0] === "como") &&
      (toks.includes("pago") || toks.includes("paid") || toks.includes("pay") || toks.includes("pagó"))) {
    return { familia: "desconocido", texto: es ? "El medio de pago no lo guardo: de cada pago llevo el monto y la fecha, no si fue efectivo, tarjeta u otro medio." : "I do not keep the payment method: for each payment I keep the amount and the date, not whether it was cash, card or another method.", ejemplos: EJEMPLOS.slice(0, 4) };
  }
  // Cobrarle a un cliente «por mí» es una acción encargada: la
  // puerta no cobra por el dueño, responde preguntas.
  if (nombrado && (hasPhrase(toks, "por mi") || hasPhrase(toks, "for me")) &&
      (toks.includes("cobrarle") || toks.includes("cobrar") || toks.includes("charge") || toks.includes("collect"))) {
    return { familia: "desconocido", texto: es ? "Eso es una acción, no una pregunta: la puerta no cobra por ti; te dice cuánto te debe cada cliente y desde cuándo." : "No: that is an action, not a question. The gate does not collect for you; it tells you how much each client owes you and since when.", ejemplos: EJEMPLOS.slice(0, 4) };
  }
  // El correo de un cliente no es un dato del libro: la ficha
  // lleva teléfono y dirección, no correos.
  if (nombrado && (toks.includes("correo") || toks.includes("email") || toks.includes("mail"))) {
    return { familia: "desconocido", texto: es ? `El libro no guarda correos de los clientes: de ${nombrado.name} llevo su teléfono y su dirección.` : `The book does not keep clients' emails: for ${nombrado.name} I keep their phone and their address.`, ejemplos: EJEMPLOS.slice(0, 4) };
  }
  // El consejo sobre un cliente nombrado («¿debo pedirle el
  // teléfono?») no es su ficha: la puerta no aconseja acciones.
  if (nombrado && (toks.includes("debo") || toks.includes("should") || toks.includes("deberia")) &&
      (toks.includes("pedirle") || toks.includes("pedir") || toks.includes("ask") || toks.includes("llamar") || toks.includes("call"))) {
    return { familia: "desconocido", texto: es ? "Eso es un consejo de acción, no una cuenta del libro: de un cliente te digo sus datos, su deuda y su ritmo; qué hacer con eso lo decides tú." : "That is advice about an action, not an account in the book: for a client I tell you their data, their debt and their rhythm; what to do with it is your call.", ejemplos: EJEMPLOS.slice(0, 4) };
  }
  // «Ponerse al día» de un cliente nombrado no es su ficha: mezcla
  // su deuda y su ritmo en una sola frase que el libro no compone.
  if (nombrado && (hasPhrase(toks, "ponerse al dia") || hasPhrase(toks, "catch up"))) {
    return { familia: "desconocido", texto: es ? "Eso no lo compongo: de un cliente te digo su deuda por un lado y su ritmo por otro; «ponerse al día» mezcla las dos en una frase que no llevo." : "I do not compose that: for a client I tell you their debt on one side and their rhythm on the other; catching up mixes both in one phrase I do not keep.", ejemplos: EJEMPLOS.slice(0, 4) };
  }
  // Agregar un dato de un cliente es una acción: la puerta
  // responde preguntas, no edita el libro.
  if (nombrado && (toks.includes("agregar") || toks.includes("add") || toks.includes("anotar"))) {
    return { familia: "desconocido", texto: es ? "Eso es una acción en su ficha, no una pregunta: la puerta responde preguntas del libro, no lo edita." : "That is an action on their card, not a question: the gate answers questions from the book, it does not edit it.", ejemplos: EJEMPLOS.slice(0, 4) };
  }
  // La meta preguntada de un cliente nombrado: las metas son del
  // dueño y de la semana; un cliente no trae meta en el libro.
  if (nombrado && anyGate(toks, GATES.metas)) {
    return { familia: "desconocido", texto: es ? "Las metas son tuyas, de la semana, y se ponen en Estudio: un cliente no trae meta en el libro." : "Goals are yours, for the week, and are set in Studio: a client carries no goal in the book.", ejemplos: EJEMPLOS.slice(0, 4) };
  }
  // Los extras preguntados de un cliente nombrado: la familia
  // declara si trae o no trae, con su ficha de puente.
  if (nombrado && anyGate(toks, GATES.extras)) {
    return {
      familia: "extras", ...puenteFicha(nombrado, lang),
      texto: nombrado.hasExtra
        ? (es ? `${nombrado.name} trae extras anotados este mes.` : `${nombrado.name} has extras noted this month.`)
        : (es ? `${nombrado.name} no trae extras anotados este mes.` : `${nombrado.name} has no extras noted this month.`),
    };
  }
  // La temporada preguntada de un cliente que no la tiene: la
  // familia la declara, su ficha no.
  if (nombrado && anyGate(toks, GATES.temporada) && !nombrado.seasonStart && !nombrado.seasonEnd && !nombrado.seasonEvery) {
    return {
      familia: "temporada", ...puenteFicha(nombrado, lang),
      texto: es
        ? `${nombrado.name} no tiene temporada marcada: viene todo el año con su ritmo.`
        : `${nombrado.name} has no season marked: they come all year at their rhythm.`,
    };
  }
  // «¿Qué día corta Carmen?» pregunta su día de la semana: sale de
  // sus cortes hechos del libro (el día dominante de sus hechos de
  // 90 días), y es de la familia de la agenda, no de su ficha.
  if (nombrado && (hasPhrase(toks, "que dia") || hasPhrase(toks, "what day")) &&
      (toks.includes("corta") || toks.includes("cut") || toks.includes("cuts") || toks.includes("viene") || toks.includes("comes"))) {
    const suyosH = L.hechos.filter((h) => h.nombre === nombrado.name);
    if (suyosH.length === 0) {
      return { familia: "huecos", ...puenteFicha(nombrado, lang), texto: es ? `${nombrado.name} no trae cortes hechos en los últimos 90 días del libro: su día no se ve todavía.` : `${nombrado.name} has no done cuts in the book's last 90 days: their day does not show yet.` };
    }
    const conteoDia = new Map<number, number>();
    for (const h of suyosH) {
      const d = new Date(`${h.fecha}T12:00:00`).getDay();
      conteoDia.set(d, (conteoDia.get(d) ?? 0) + 1);
    }
    const domDia = [...conteoDia.entries()].sort((a, b) => b[1] - a[1])[0][0];
    return {
      familia: "huecos", ...puenteFicha(nombrado, lang),
      texto: es
        ? `${nombrado.name} corta los ${(DIAS_ES)[domDia]}: sus cortes hechos del libro caen ese día.`
        : `${nombrado.name} gets cut on ${(DIAS_EN)[domDia]}: their done cuts in the book fall on that day.`,
    };
  }
  // La membresía preguntada por su nombre («¿María es de mis
  // fieles?») la responde la familia de fieles, no la ficha: dice
  // si entra en la cuenta y por qué sí o por qué no.
  if (nombrado && (toks.includes("fieles") || toks.includes("regulares") || toks.includes("regulars") || hasPhrase(toks, "de siempre"))) {
    const nM = nombreCorto(nombrado);
    if (nombrado.kind === "one_time") {
      const pU = porCliente(L, nombrado.id);
      return {
        familia: "fieles", ...puenteFicha(nombrado, lang),
        texto: es
          ? `${nombrado.name} no es de tus fieles: fue un trabajo único${pU && pU.valor12 > 0 ? ` de ${usd(pU.valor12)}` : ""}, y un solo trabajo no hace patrón ni estrella. La cuenta de fieles es de los regulares.`
          : `${nombrado.name} is not one of your loyal clients: theirs was a one-time job${pU && pU.valor12 > 0 ? ` of ${usd(pU.valor12)}` : ""}, and one single job makes neither a pattern nor a star. The loyal count belongs to the regulars.`,
      };
    }
    const ordenF = activos(L).filter((c) => c.kind === "regular")
      .map((c) => ({ c, v: porCliente(L, c.id)?.valor12 ?? 0 }))
      .filter((x) => x.v > 0)
      .sort((a, b) => b.v - a.v);
    const pos = ordenF.findIndex((x) => x.c.id === nombrado.id);
    return {
      familia: "fieles", ...puenteFicha(nombrado, lang),
      texto: pos >= 0
        ? (es ? `Sí: ${nombrado.name} es el número ${pos + 1} de tus fieles, con ${usd(ordenF[pos].v)} de trabajo en 12 meses.` : `Yes: ${nombrado.name} is number ${pos + 1} among your loyal clients, with ${usd(ordenF[pos].v)} of work in 12 months.`)
        : (es ? `${nM} es regular, pero todavía no trae trabajo de 12 meses para entrar en la cuenta de fieles.` : `${nM} is a regular, but carries no 12-month work yet to enter the loyal count.`),
    };
  }
  // Lo dado ESTE MES por un cliente nombrado es cobrado suyo del
  // mes, y sale de la lista de pagos: «¿cuánto me ha dado Ana este
  // mes?» no es su ficha entera.
  if (nombrado && (hasPhrase(toks, "este mes") || hasPhrase(toks, "this month")) &&
      (toks.includes("dado") || toks.includes("given") || toks.includes("pagado") || toks.includes("paid") || hasPhrase(toks, "ha dado") || hasPhrase(toks, "has given")) &&
      !toks.includes("hizo") && !toks.includes("trabajo") && !toks.includes("did") && !toks.includes("work")) {
    const mesPref = L.hoy.slice(0, 7);
    const suyosMes = L.pagos.filter((p) => p.clienteId === nombrado.id && (p.clase === "paid" || p.clase === "prepaid") && p.fecha.startsWith(mesPref)).sort((a, b) => (a.fecha < b.fecha ? 1 : -1));
    const totMes = suyosMes.reduce((t, p) => t + p.monto, 0);
    if (suyosMes.length === 0) {
      return { familia: "cobrado", ...puenteFicha(nombrado, lang), texto: es ? `${nombrado.name} no te ha dado nada este mes.` : `${nombrado.name} has given you nothing this month.` };
    }
    const detalleM = suyosMes.map((p) => `${usd(p.monto)} el ${fecha(p.fecha, lang)}`).join(", ");
    return {
      familia: "cobrado", ...puenteFicha(nombrado, lang),
      texto: es
        ? `${nombrado.name} te ha dado ${usd(totMes)} este mes: ${detalleM}.`
        : `${nombrado.name} has given you ${usd(totMes)} this month: ${detalleM}.`,
    };
  }
  if (nombrado && (toks.includes("riesgo") || toks.includes("risk") || toks.includes("perdiendo") || toks.includes("losing") || hasPhrase(toks, "en riesgo") || hasPhrase(toks, "at risk") || hasPhrase(toks, "sin corte") || hasPhrase(toks, "without a cut") || hasPhrase(toks, "sin venir"))) {
    const senal = enRiesgo(L).find((x) => x.c.id === nombrado.id);
    const nR = nombreCorto(nombrado);
    if (!senal) {
      // Sin señal de ritmo, se dice cuál es su hecho saliente si lo
      // tiene (su deuda), y quién sí trae la señal, de contraste.
      const deudaSuya = nombrado.balance > 0
        ? (es ? ` Lo que sí trae es su deuda: ${usd(nombrado.balance)} sin pagar${nombrado.unpaidSince ? ` desde el ${fecha(nombrado.unpaidSince, lang)}` : ""}${!nombrado.lastPaidDate ? ", y nunca ha pagado" : ""}.` : ` What they do carry is their debt: ${usd(nombrado.balance)} unpaid${nombrado.unpaidSince ? ` since ${fecha(nombrado.unpaidSince, lang)}` : ""}${!nombrado.lastPaidDate ? ", and they have never paid" : ""}.`)
        : "";
      const conSenal = enRiesgo(L);
      const contrasteR = conSenal.length
        ? (es ? ` La señal de riesgo la trae ${conSenal.map((x) => nombreCorto(x.c)).join(" y ")}.` : ` The risk signal is carried by ${conSenal.map((x) => nombreCorto(x.c)).join(" and ")}.`)
        : "";
      return {
        familia: "riesgo", ...puenteFicha(nombrado, lang),
        texto: nombrado.kind === "one_time"
          ? (es ? `${nR} no entra en la señal de riesgo: fue un trabajo único, sin ritmo que romper.` : `${nR} does not enter the risk signal: theirs was a one-time job, with no rhythm to break.`)
          : (es ? `${nR} no trae señal de riesgo: su ritmo no está roto${nombrado.lastCutDate ? ` (último corte el ${fecha(nombrado.lastCutDate, lang)})` : ""}.${deudaSuya}${contrasteR}` : `${nR} carries no risk signal: their rhythm is not broken${nombrado.lastCutDate ? ` (last cut on ${fecha(nombrado.lastCutDate, lang)})` : ""}.${deudaSuya}${contrasteR}`),
      };
    }
    const pR = porCliente(L, nombrado.id);
    const detalleR = senal.senal === "gap"
      ? (es ? `lleva ${diasEntre(nombrado.lastCutDate!, L.hoy)} días sin corte contra su ritmo de ${pR && pR.visitasMes > 0 ? Math.round(30.44 / pR.visitasMes) : "—"} días.` : `they have gone ${diasEntre(nombrado.lastCutDate!, L.hoy)} days without a cut against their rhythm.`)
      : senal.senal === "stopped"
        ? (es ? "dejó el servicio hace poco: su ficha quedó archivada." : "they left the service recently: their file was archived.")
        : senal.senal === "paused"
          ? (es ? "su servicio está en pausa." : "their service is paused.")
          : (es ? "mueve sus visitas seguido." : "they move their visits often.");
    return {
      familia: "riesgo", ...puenteFicha(nombrado, lang),
      texto: es ? `Sí: ${nR} trae señal de riesgo: ${detalleR}` : `Yes: ${nR} carries a risk signal: ${detalleR}`,
    };
  }
  // La antigüedad («¿quién lleva más tiempo conmigo?») no se puede
  // responder: la lectura no fecha el primer trabajo de cada
  // cliente, y la hora no es su familia.
  if ((hasPhrase(toks, "lleva mas tiempo") || hasPhrase(toks, "mas tiempo conmigo") || hasPhrase(toks, "been with me the longest") || hasPhrase(toks, "with me the longest") || hasPhrase(toks, "longest with me")) &&
      !toks.includes("sin") && !toks.includes("venir") && !toks.includes("without") && !toks.includes("pagar") && !toks.includes("paying")) {
    return { familia: "desconocido", texto: es ? "La antigüedad no la puedo ordenar: el libro no guarda la fecha del primer trabajo de cada cliente. Lo que sí ordeno es el valor de los últimos 12 meses." : "I cannot rank by time with you: the book does not keep the date of each client's first job. What I do rank is the value of the last 12 months.", ejemplos: EJEMPLOS.slice(0, 4) };
  }
  // Gastar el crédito de un cliente no es una pregunta del libro:
  // el crédito es suyo, por trabajo ya pagado.
  if ((toks.includes("gastar") || toks.includes("spend")) && (toks.includes("credito") || toks.includes("credit"))) {
    return { familia: "desconocido", texto: es ? "El crédito de un cliente es suyo: es trabajo que ya pagó y falta por hacer, no un fondo para gastar." : "A client's credit is theirs: it is work they already paid for and still to do, not a fund to spend.", ejemplos: EJEMPLOS.slice(0, 4) };
  }
  // El consejo de descuento, con nombre o sin él, no vive en el
  // libro: la puerta no juzga precios por cliente.
  if (toks.includes("descuento") || toks.includes("discount") || toks.includes("rebaja")) {
    return { familia: "desconocido", texto: es ? "Si conviene un descuento es tu decisión de negocio; el libro no lo juzga. Lo que sí te digo es el precio de cada cliente y cuánto te ha dado en 12 meses." : "Whether a discount is wise is your business call; the book does not judge it. What I can tell you is each client's price and what they have given you in 12 months.", ejemplos: EJEMPLOS.slice(0, 4) };
  }
  // Si debo llamar al nombrado es consejo de acción, no su ficha.
  if (nombrado && (toks.includes("llamar") || toks.includes("call")) && (toks.includes("debo") || toks.includes("deberia") || toks.includes("should") || hasPhrase(toks, "tengo que"))) {
    return {
      familia: "desconocido",
      texto: es
        ? "Eso no lo sé: a quién llamar lo decides tú; yo te digo qué trae el libro de cada cliente."
        : "That I do not know: who to call is your call; I can tell you what the book holds on each client.",
      ejemplos: EJEMPLOS.slice(0, 4),
    };
  }
  // Lo que perdería si el nombrado se va es un supuesto, no un dato.
  if (nombrado && (toks.includes("pierdo") || toks.includes("perderia") || toks.includes("lose") || toks.includes("would lose")) && (toks.includes("si") || toks.includes("if"))) {
    return {
      familia: "desconocido",
      texto: es
        ? "Eso no lo sé: el libro guarda lo que pasó, no lo que pasaría si alguien se va."
        : "That I do not know: the book keeps what happened, not what would happen if someone left.",
      ejemplos: EJEMPLOS.slice(0, 4),
    };
  }
  // Lo personal de un cliente no está en su ficha: su edad, su
  // familia, sus perros, su carro, su llave, el tamaño de su patio,
  // si vive cerca, desde cuándo es cliente. Preguntado por su
  // nombre, la ficha respondería con cifras de trabajo — una
  // sustitución: se declara antes de abrirla.
  if (nombrado && (
    hasPhrase(toks, "cuantos anos") || hasPhrase(toks, "how old") || toks.includes("edad") ||
    toks.includes("cumpleanos") || toks.includes("birthday") ||
    toks.includes("esposa") || toks.includes("esposo") || toks.includes("wife") || toks.includes("husband") || toks.includes("hijos") || toks.includes("kids") ||
    toks.includes("perros") || toks.includes("perro") || toks.includes("mascota") || toks.includes("mascotas") || toks.includes("dogs") || toks.includes("dog") || toks.includes("pets") || toks.includes("gatos") ||
    toks.includes("carro") || toks.includes("coche") || toks.includes("vehiculo") || toks.includes("car") || toks.includes("truck") || toks.includes("camioneta") ||
    toks.includes("llave") || toks.includes("key") ||
    ((toks.includes("patio") || toks.includes("yard")) && (toks.includes("grande") || toks.includes("big") || toks.includes("tamano") || toks.includes("size"))) ||
    toks.includes("cerca") || toks.includes("lejos") || toks.includes("nearby") ||
    hasPhrase(toks, "llevo con") || hasPhrase(toks, "cuanto tiempo llevo") || hasPhrase(toks, "how long has") || hasPhrase(toks, "been my client") ||
    (toks.includes("cumple") && toks.includes("anos"))
  )) {
    return {
      familia: "desconocido",
      texto: es
        ? `Eso no lo sé: la ficha de ${nombrado.name} guarda su trabajo, sus pagos, su ritmo y sus datos de contacto, no eso.`
        : `That I do not know: ${nombrado.name}'s file keeps their work, their payments, their rhythm and their contact details, not that.`,
      ejemplos: EJEMPLOS.slice(0, 4),
    };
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
  // La búsqueda por fecha exacta no es una ventana: «¿quién pagó el
  // 10 de noviembre?» se responde desde la lista de pagos, que trae
  // sus fechas; un día sin pagos se declara, no se sustituye por la
  // cifra del mes. (Una comparación entre fechas sigue siendo tramo.)
  const MESES_TXT = ["enero", "febrero", "marzo", "abril", "mayo", "junio", "julio", "agosto", "septiembre", "octubre", "noviembre", "diciembre", "january", "february", "march", "april", "may", "june", "july", "august", "september", "october", "november", "december"];
  const mesIdx = toks.findIndex((t) => MESES_TXT.includes(t));
  if (mesIdx >= 0 && !nombrado && anyGate(toks, GATES.cobrado) &&
      !toks.includes("versus") && !hasPhrase(toks, "mas que") && !hasPhrase(toks, "more than")) {
    const mesNum = (MESES_TXT.indexOf(toks[mesIdx]) % 12) + 1;
    const diaTok = [toks[mesIdx - 1], toks[mesIdx - 2], toks[mesIdx + 1], toks[mesIdx + 2]].find((t) => t && /^\d{1,2}$/.test(t));
    if (diaTok) {
      const dia = parseInt(diaTok, 10);
      if (dia >= 1 && dia <= 31) {
        const anioHoy = parseInt(L.hoy.slice(0, 4), 10);
        const mesHoy = parseInt(L.hoy.slice(5, 7), 10);
        const anio = mesNum > mesHoy ? anioHoy - 1 : anioHoy;
        const f = `${anio}-${String(mesNum).padStart(2, "0")}-${String(dia).padStart(2, "0")}`;
        const deEseDia = L.pagos.filter((p) => p.fecha === f && (p.clase === "paid" || p.clase === "prepaid"));
        if (deEseDia.length === 0) {
          return { familia: "cobrado", texto: es ? `El ${fecha(f, lang)} no entró ningún pago.` : `No payment came in on ${fecha(f, lang)}.` };
        }
        const totalDia = deEseDia.reduce((t, p) => t + p.monto, 0);
        const lineasDia = deEseDia.map((p) => `${p.nombre} (${usd(p.monto)})`).join("; ");
        return { familia: "cobrado", texto: es ? `El ${fecha(f, lang)} entró ${usd(totalDia)}: ${lineasDia}.` : `On ${fecha(f, lang)}, ${usd(totalDia)} came in: ${lineasDia}.` };
      }
    }
  }
  // La misma búsqueda por fecha exacta vale para el trabajo hecho:
  // «¿qué trabajo se hizo el 23 de noviembre?» se responde desde la
  // lista de trabajos terminados. La lista alcanza 90 días; una
  // fecha más vieja se declara fuera de ese alcance.
  if (mesIdx >= 0 && !nombrado &&
      (toks.includes("trabajo") || toks.includes("trabajos") || toks.includes("hizo") || toks.includes("hecho") ||
        toks.includes("work") || toks.includes("job") || toks.includes("jobs")) &&
      !toks.includes("versus") && !hasPhrase(toks, "mas que") && !hasPhrase(toks, "more than")) {
    const mesNumH = (MESES_TXT.indexOf(toks[mesIdx]) % 12) + 1;
    const diaTokH = [toks[mesIdx - 1], toks[mesIdx - 2], toks[mesIdx + 1], toks[mesIdx + 2]].find((t) => t && /^\d{1,2}$/.test(t));
    if (diaTokH) {
      const diaH = parseInt(diaTokH, 10);
      if (diaH >= 1 && diaH <= 31) {
        const anioHoyH = parseInt(L.hoy.slice(0, 4), 10);
        const mesHoyH = parseInt(L.hoy.slice(5, 7), 10);
        const anioH = mesNumH > mesHoyH ? anioHoyH - 1 : anioHoyH;
        const fH = `${anioH}-${String(mesNumH).padStart(2, "0")}-${String(diaH).padStart(2, "0")}`;
        if (fH < L.hechosDesde) {
          return {
            familia: "desconocido",
            texto: es
              ? `La lista de trabajos terminados que llevo alcanza desde el ${fecha(L.hechosDesde, lang)}: el ${fecha(fH, lang)} queda fuera de ese alcance.`
              : `The list of finished jobs I carry reaches back to ${fecha(L.hechosDesde, lang)}: ${fecha(fH, lang)} is outside that reach.`,
            ejemplos: EJEMPLOS.slice(0, 4),
          };
        }
        const deEseDiaH = L.hechos.filter((j) => j.fecha === fH);
        if (deEseDiaH.length === 0) {
          return { familia: "hecho", texto: es ? `El ${fecha(fH, lang)} no se terminó ningún trabajo.` : `No job was finished on ${fecha(fH, lang)}.` };
        }
        const lineasH = deEseDiaH.map((j) => `${j.nombre} (${usd(j.monto)})`).join("; ");
        return { familia: "hecho", texto: es ? `El ${fecha(fH, lang)} se hizo: ${lineasH}.` : `On ${fecha(fH, lang)}, the work done was: ${lineasH}.` };
      }
    }
  }
  // Las ventanas que la lectura no trae se declaran, nunca se sustituyen
  // por otra: ayer, el mes pasado y el año pasado no tienen cifra propia
  // en la lectura, y responder con la de esta semana sería inventar.
  const diaSuelto = ["lunes", "martes", "miercoles", "jueves", "viernes", "sabado", "domingo", "monday", "tuesday", "wednesday", "thursday", "friday", "saturday", "sunday"]
    .some((d) => { const i = toks.indexOf(d); return i > 0 && ["el", "este", "on", "this"].includes(toks[i - 1]); }) &&
    !toks.some((t) => ["hoy", "semana", "mes", "ano", "pasada", "pasado", "today", "week", "month", "year"].includes(t));
  const ventanaAjena =
    toks.includes("ayer") || toks.includes("anteayer") || toks.includes("yesterday") ||
    toks.includes("antepasada") || toks.includes("antepasado") || hasPhrase(toks, "before last") ||
    hasPhrase(toks, "mes pasado") || hasPhrase(toks, "ano pasado") || hasPhrase(toks, "el pasado") ||
    hasPhrase(toks, "last month") || hasPhrase(toks, "last year") ||
    hasPhrase(toks, "primera semana") || hasPhrase(toks, "segunda semana") || hasPhrase(toks, "tercera semana") || hasPhrase(toks, "cuarta semana") ||
    hasPhrase(toks, "first week") || hasPhrase(toks, "second week") || hasPhrase(toks, "third week") || hasPhrase(toks, "fourth week") ||
    hasPhrase(toks, "fin de semana") || toks.includes("weekend") ||
    mesNombrado(L, toks) === "otro" || diaSuelto;
  if (ventanaAjena && (anyGate(toks, GATES.cobrado) || anyGate(toks, GATES.hecho) || anyGate(toks, GATES.tramos))) {
    return {
      familia: "desconocido",
      texto: es
        ? "Esa ventana no la llevo suelta en la lectura: te puedo decir hoy, esta semana, la semana pasada, este mes y este año, cada una con su cifra. De ayer o de otro mes no te doy la de otra ventana como si fuera esa."
        : "I do not carry that window on its own in the reading: I can tell you today, this week, last week, this month and this year, each with its own figure. For yesterday or another month I will not hand you a different window's figure as if it were that one.",
      ejemplos: EJEMPLOS.slice(0, 4),
    };
  }
  // Tres preguntas de hecho que la lectura no trae, declaradas antes
  // de responder con un total: el trabajo de quién (la ventana viene
  // en total, sin reparto por cliente), los días trabajados como
  // conteo (se cuentan trabajos, no días) y cuánto duró el trabajo de
  // hoy (las duraciones se miden por cliente en trabajos terminados,
  // y el de hoy no está terminado).
  if (!nombrado && anyGate(toks, GATES.hecho) && (hasPhrase(toks, "de quien") || toks.includes("whose"))) {
    return {
      familia: "desconocido",
      texto: es
        ? "Eso no lo sé de la lectura: el trabajo de cada ventana viene en total, sin decir de quién fue cada trabajo."
        : "That I do not know from the reading: each window's work comes as a total, without saying whose each job was.",
      ejemplos: EJEMPLOS.slice(0, 4),
    };
  }
  if ((anyGate(toks, GATES.hecho) || anyGate(toks, GATES.cobrado)) &&
      (hasPhrase(toks, "cuantos dias") || hasPhrase(toks, "how many days"))) {
    return {
      familia: "desconocido",
      texto: es
        ? "Los días no los cuento como cifra: el libro cuenta trabajos y cortes por ventana, no los días distintos en que cayeron."
        : "Days are not a count I keep: the book counts jobs and cuts per window, not the distinct days they fell on.",
      ejemplos: EJEMPLOS.slice(0, 4),
    };
  }
  if (!nombrado && (toks.includes("hoy") || toks.includes("today")) &&
      (toks.includes("tarde") || toks.includes("tardo") || toks.includes("dura") || toks.includes("take") || hasPhrase(toks, "how long"))) {
    return {
      familia: "desconocido",
      texto: es
        ? "La duración del trabajo de hoy no la tengo: las duraciones se miden por cliente cuando un trabajo se termina, y el de hoy todavía no está terminado."
        : "I do not have today's job duration: durations are measured per client when a job is finished, and today's is not finished yet.",
      ejemplos: EJEMPLOS.slice(0, 4),
    };
  }
  // Las comparaciones que la lectura no compone se declaran antes
  // de responder con una sola cifra: contra el mes o el año (el
  // tramo de la casa es semana contra pasada), por clase de trabajo
  // (únicos, extras), por parte del día, por día suelto en ranking,
  // por cliente y semana, y el consejo de esfuerzo, que no es una
  // cifra.
  if ((anyGate(toks, GATES.cobrado) || anyGate(toks, GATES.hecho)) &&
      (hasPhrase(toks, "mas que") || hasPhrase(toks, "menos que") || hasPhrase(toks, "more than") || hasPhrase(toks, "less than") ||
        ((toks.includes("more") || toks.includes("less")) && toks.includes("than")) ||
        hasPhrase(toks, "lo mismo") || hasPhrase(toks, "the same") || toks.includes("versus") || toks.includes("doble") || toks.includes("double"))) {
    const porClase = toks.includes("unico") || toks.includes("unicos") || toks.includes("extra") || toks.includes("extras") || hasPhrase(toks, "one time");
    const porMesOAno = toks.includes("mes") || toks.includes("month") || toks.includes("ano") || toks.includes("year");
    if (porClase || porMesOAno) {
      return {
        familia: "desconocido",
        texto: es
          ? "Esa comparación no la compongo: el tramo que llevo es esta semana contra la pasada, con las dos cuentas enteras, sin partir por clase de trabajo ni contra otros meses."
          : "That comparison is not one I compose: the span I carry is this week against last week, with both counts whole, not split by kind of job or against other months.",
        ejemplos: EJEMPLOS.slice(0, 4),
      };
    }
  }
  if ((anyGate(toks, GATES.cobrado) || anyGate(toks, GATES.hecho)) &&
      (hasPhrase(toks, "en la manana") || hasPhrase(toks, "por la manana") || hasPhrase(toks, "en la tarde") ||
        hasPhrase(toks, "in the morning") || hasPhrase(toks, "in the afternoon") ||
        ((hasPhrase(toks, "que dia") || hasPhrase(toks, "which day") || hasPhrase(toks, "what day")) &&
          (toks.includes("mas") || toks.includes("most"))))) {
    return {
      familia: "desconocido",
      texto: es
        ? "Eso no lo reparto así: lo cobrado y lo hecho vienen por semana y por mes, no por día ni por parte del día."
        : "That is not a split I keep: collections and work come by week and by month, not by day or part of day.",
      ejemplos: EJEMPLOS.slice(0, 4),
    };
  }
  // El consejo de precios sin nombre («¿debo subir mis precios?»),
  // el precio de un cliente nuevo que aún no existe y el historial
  // de precios (el libro guarda el precio de hoy de cada ficha, no
  // los de antes) se declaran, no se responden con la cartera.
  if (!nombrado && (toks.includes("debo") || toks.includes("deberia") || toks.includes("should")) &&
      (toks.some((t) => t.startsWith("cobrar")) || toks.includes("charge")) &&
      (anyGate(toks, GATES.precios) || anyGate(toks, GATES.cobrado))) {
    return {
      familia: "desconocido",
      texto: es
        ? "Eso es una decisión tuya, no una cifra del libro: el libro trae tus precios de hoy, y si conviene subirlos no lo sabe."
        : "That is your call, not a figure in the book: the book carries today's prices, and whether raising them is wise it does not know.",
      ejemplos: EJEMPLOS.slice(0, 4),
    };
  }
  if ((hasPhrase(toks, "cliente nuevo") || hasPhrase(toks, "new client")) &&
      (toks.some((t) => t.startsWith("cobrar")) || toks.includes("cobro") || toks.includes("charge") || toks.includes("precio") || toks.includes("price"))) {
    return {
      familia: "desconocido",
      texto: es
        ? "Un cliente nuevo todavía no tiene precio en el libro: su precio nace en su ficha cuando lo creas, con el precio que tú le pongas."
        : "A new client has no price in the book yet: their price is born on their file when you create it, at whatever price you set.",
      ejemplos: EJEMPLOS.slice(0, 4),
    };
  }
  if (anyGate(toks, GATES.precios) &&
      (toks.includes("subieron") || toks.includes("bajaron") || hasPhrase(toks, "han subido") || hasPhrase(toks, "went up") || hasPhrase(toks, "went down") || hasPhrase(toks, "go up") || hasPhrase(toks, "go down") ||
        hasPhrase(toks, "ano pasado") || hasPhrase(toks, "last year") || toks.includes("era"))) {
    return {
      familia: "desconocido",
      texto: es
        ? "El historial de precios no lo guardo: de cada cliente llevo su precio de hoy, no los que tuvo antes."
        : "Price history is not something I keep: for each client I carry today's price, not the ones they had before.",
      ejemplos: EJEMPLOS.slice(0, 4),
    };
  }
  // Preguntas del calendario mismo («¿qué día es hoy?», «¿hoy es
  // viernes?»): la puerta responde del libro, no del calendario.
  if (((hasPhrase(toks, "que dia es") || hasPhrase(toks, "what day is")) && !anyGate(toks, GATES.huecos)) ||
      ((toks.includes("hoy") || toks.includes("today")) && toks.length <= 5 &&
        ["lunes", "martes", "miercoles", "jueves", "viernes", "sabado", "domingo", "monday", "tuesday", "wednesday", "thursday", "friday", "saturday", "sunday"].some((d) => toks.includes(d)))) {
    return {
      familia: "desconocido",
      texto: es
        ? "Eso no lo sé: respondo de tu libro (trabajos, pagos y clientes), no del calendario."
        : "That I do not know: I answer from your book (jobs, payments and clients), not from the calendar.",
      ejemplos: EJEMPLOS.slice(0, 4),
    };
  }
  // El tiempo ocupado de hoy en horas no se lleva: el día trae los
  // trabajos, no su duración sumada.
  if ((toks.includes("ocupado") || toks.includes("booked") || toks.includes("busy")) && (toks.includes("hoy") || toks.includes("today"))) {
    return {
      familia: "desconocido",
      texto: es
        ? "Eso no lo sé: el día trae los trabajos de hoy, no las horas que ocupan sumadas."
        : "That I do not know: the day carries today's jobs, not the hours they take added up.",
      ejemplos: EJEMPLOS.slice(0, 4),
    };
  }
  // Si hoy debo llamar a alguien es consejo de acción, no cifra.
  if ((toks.includes("llamar") || toks.includes("call")) && (toks.includes("debo") || toks.includes("deberia") || toks.includes("should") || hasPhrase(toks, "tengo que"))) {
    return {
      familia: "desconocido",
      texto: es
        ? "Eso no lo sé: a quién llamar lo decides tú; yo te digo qué trae el libro de cada cliente."
        : "That I do not know: who to call is your call; I can tell you what the book holds on each client.",
      ejemplos: EJEMPLOS.slice(0, 4),
    };
  }
  // El supuesto («si no voy») no es un dato: el libro guarda lo que
  // pasó y lo que está en agenda, no lo que pasaría.
  if (hasPhrase(toks, "si no voy") || hasPhrase(toks, "si falto") || hasPhrase(toks, "if i do not go") || hasPhrase(toks, "if i skip") || hasPhrase(toks, "if i don't go")) {
    return {
      familia: "desconocido",
      texto: es
        ? "Eso no lo sé: el libro guarda lo que pasó y lo que está en agenda, no lo que pasaría."
        : "That I do not know: the book keeps what happened and what is scheduled, not what would happen.",
      ejemplos: EJEMPLOS.slice(0, 4),
    };
  }
  // El clima («¿qué tiempo hará hoy?») no lo lleva el libro.
  if (toks.includes("weather") || toks.includes("clima") || hasPhrase(toks, "que tiempo hara") || hasPhrase(toks, "tiempo hara") || toks.includes("llovera") || toks.includes("lluvia") || toks.includes("nevar") || toks.includes("nieve") || toks.includes("snow") || toks.includes("snowing") || toks.includes("nevada")) {
    return {
      familia: "desconocido",
      texto: es
        ? "Eso no lo sé: el clima no lo llevo; respondo de tu libro, no del cielo."
        : "That I do not know: I do not carry the weather; I answer from your book, not from the sky.",
      ejemplos: EJEMPLOS.slice(0, 4),
    };
  }
  // Si hoy es buen día para trabajar es opinión o clima: no está.
  if (hasPhrase(toks, "buen dia") || hasPhrase(toks, "good day")) {
    return {
      familia: "desconocido",
      texto: es
        ? "Eso no lo sé: si el día es bueno para trabajar no está en el libro; el clima tampoco lo llevo."
        : "That I do not know: whether today is a good day to work is not in the book; I do not carry the weather either.",
      ejemplos: EJEMPLOS.slice(0, 4),
    };
  }
  // La distancia al trabajo no se anota en el libro.
  if (toks.includes("lejos") || (toks.includes("far") && (toks.includes("today") || toks.includes("hoy") || toks.includes("job") || toks.includes("trabajo")))) {
    return {
      familia: "desconocido",
      texto: es
        ? "Eso no lo sé: las distancias no se anotan en el libro; de cada cliente llevo su dirección, no lo lejos que queda."
        : "That I do not know: distances are not noted in the book; for each client I carry their address, not how far it is.",
      ejemplos: EJEMPLOS.slice(0, 4),
    };
  }
  // La parte del día (la mañana, la tarde) no parte los totales:
  // preguntado cuánto se hizo «esta mañana» se declara, no se
  // responde con el total de otra ventana.
  if (((hasPhrase(toks, "esta manana") || hasPhrase(toks, "this morning") || hasPhrase(toks, "por la manana") || hasPhrase(toks, "in the morning") || hasPhrase(toks, "esta tarde") || hasPhrase(toks, "this afternoon")) ||
      ((toks.includes("temprano") || toks.includes("early")) && (toks.includes("hice") || toks.includes("trabaje") || toks.includes("did") || toks.includes("done") || toks.includes("worked")))) &&
      !hasPhrase(toks, "contra") && !toks.includes("against")) {
    return {
      familia: "desconocido",
      texto: es
        ? "Eso no lo sé: los totales no se parten por la parte del día; son del día entero, de la semana o del mes."
        : "That I do not know: totals are not split by part of the day; they are for the whole day, the week or the month.",
      ejemplos: EJEMPLOS.slice(0, 4),
    };
  }
  // El riesgo partido por novedad («clientes nuevos en riesgo»)
  // no es una cuenta del libro: la señal no se parte por antigüedad.
  if ((toks.includes("nuevos") || toks.includes("nuevas") || toks.includes("new")) && anyGate(toks, GATES.riesgo)) {
    return {
      familia: "desconocido",
      texto: es
        ? "Eso no lo sé: la señal de riesgo no se parte entre nuevos y viejos; es una sola por cliente, contra su ritmo."
        : "That I do not know: the risk signal is not split between new and old; it is one per client, against their rhythm.",
      ejemplos: EJEMPLOS.slice(0, 4),
    };
  }
  // Faltar a las citas no se anota: lo que se mueve queda como
  // visita movida, no como falta.
  if ((hasPhrase(toks, "falta a") || hasPhrase(toks, "misses their") || hasPhrase(toks, "miss their") || hasPhrase(toks, "misses his") || hasPhrase(toks, "no show")) &&
      (toks.includes("citas") || toks.includes("appointments") || toks.includes("appointment"))) {
    return {
      familia: "desconocido",
      texto: es
        ? "Eso no lo sé: las faltas a las citas no se anotan como faltas; una visita que se mueve queda anotada como movida."
        : "That I do not know: missed appointments are not noted as misses; a visit that moves is noted as moved.",
      ejemplos: EJEMPLOS.slice(0, 4),
    };
  }
  // El tiempo libre de hoy no es una cifra del libro: la lectura de
  // hoy trae los trabajos, no las horas libres entre ellos.
  if (hasPhrase(toks, "tiempo libre") || hasPhrase(toks, "free time")) {
    return {
      familia: "desconocido",
      texto: es
        ? "Eso no lo sé: la lectura de hoy trae los trabajos del día, no las horas libres entre ellos."
        : "That I do not know: today's reading carries the day's jobs, not the free hours between them.",
      ejemplos: EJEMPLOS.slice(0, 4),
    };
  }
  // Las horas trabajadas en total no se suman: lo medido son los
  // minutos por visita de cada cliente, no un total de horas.
  if ((hasPhrase(toks, "cuantas horas") || hasPhrase(toks, "how many hours")) && (toks.includes("trabaje") || toks.includes("trabajadas") || toks.includes("worked") || toks.includes("work"))) {
    return {
      familia: "desconocido",
      texto: es
        ? "Eso no lo sé: no llevo un total de horas trabajadas; lo medido son los minutos por visita de cada cliente."
        : "That I do not know: I do not keep a total of hours worked; what is measured is the minutes per visit of each client.",
      ejemplos: EJEMPLOS.slice(0, 4),
    };
  }
  // El tiempo del camino o del tráfico no se anota en el libro.
  if ((toks.includes("trafico") || toks.includes("traffic") || toks.includes("trayecto")) && (toks.includes("tardo") || toks.includes("tarda") || hasPhrase(toks, "how long") || toks.includes("take") || toks.includes("takes"))) {
    return {
      familia: "desconocido",
      texto: es
        ? "Eso no lo sé: el tiempo del camino no se anota; los minutos medidos son los de cada visita, en el patio del cliente."
        : "That I do not know: travel time is not noted; the measured minutes are those of each visit, at the client's yard.",
      ejemplos: EJEMPLOS.slice(0, 4),
    };
  }
  // Cuánto se lleva en el oficio no es un dato del libro.
  if (hasPhrase(toks, "line of work") || hasPhrase(toks, "en este trabajo") || hasPhrase(toks, "en este oficio")) {
    return {
      familia: "desconocido",
      texto: es
        ? "Eso no lo sé: el libro guarda los trabajos y los pagos, no los años en el oficio."
        : "That I do not know: the book keeps jobs and payments, not the years in the trade.",
      ejemplos: EJEMPLOS.slice(0, 4),
    };
  }
  // Lo debido preguntado con «debería» sobre la hora es consejo, no
  // cifra: cuánto debería tardar no está en el libro.
  if ((toks.includes("should") || toks.includes("deberia")) && anyGate(toks, GATES.hora) && !anyGate(toks, GATES.precios)) {
    return {
      familia: "desconocido",
      texto: es
        ? "Eso no lo sé: el libro guarda lo que tardas de verdad, no lo que deberías tardar."
        : "That I do not know: the book keeps how long you really take, not how long you should take.",
      ejemplos: EJEMPLOS.slice(0, 4),
    };
  }
  // La duración de una clase de trabajo (un patio, un árbol) no está
  // medida: los minutos se miden por cliente, en sus visitas.
  if (!nombrado && (toks.includes("tardo") || toks.includes("tarda") || toks.includes("toma") || toks.includes("tomo") || hasPhrase(toks, "how long") || toks.includes("take") || toks.includes("takes")) && (toks.includes("patio") || toks.includes("yard") || toks.includes("arbol") || toks.includes("tree"))) {
    return {
      familia: "desconocido",
      texto: es
        ? "Eso no lo sé: los minutos se miden por cliente, en sus visitas terminadas; una clase de trabajo suelta no tiene tiempo medido."
        : "That I do not know: minutes are measured per client, on their finished visits; a loose kind of job has no measured time.",
      ejemplos: EJEMPLOS.slice(0, 4),
    };
  }
  // La hora no se parte por días: preguntada para el fin de semana se
  // declara, no se responde con la hora entera.
  if (anyGate(toks, GATES.hora) && (hasPhrase(toks, "fin de semana") || toks.includes("weekend") || toks.includes("weekends") || hasPhrase(toks, "fines de semana"))) {
    return {
      familia: "desconocido",
      texto: es
        ? "Eso no lo sé: la hora no se parte por días de la semana; es una sola por cliente, de sus visitas medidas."
        : "That I do not know: the hour is not split by days of the week; it is one per client, from their measured visits.",
      ejemplos: EJEMPLOS.slice(0, 4),
    };
  }
  // La hora tampoco guarda historial: si subió o bajó no está.
  if (anyGate(toks, GATES.hora) && (toks.includes("subio") || toks.includes("subieron") || toks.includes("bajo") || hasPhrase(toks, "went up") || hasPhrase(toks, "go up") || hasPhrase(toks, "used to take") || hasPhrase(toks, "ano pasado") || hasPhrase(toks, "last year") || toks.includes("tardaba") || toks.includes("duraba"))) {
    return {
      familia: "desconocido",
      texto: es
        ? "Eso no lo sé: ni la hora ni los precios guardan historial; la hora de hoy se calcula de las visitas medidas recientes."
        : "That I do not know: neither the hour nor prices keep a history; today's hour is computed from recent measured visits.",
      ejemplos: EJEMPLOS.slice(0, 4),
    };
  }
  // Tres preguntas de precios que el libro no trae como concepto: el
  // «precio completo» (no hay descuentos escritos), si el precio
  // «incluye» la propina (la propina se anota aparte, no dentro del
  // precio) y la tarifa de un trabajo extra (cada extra se preció en
  // su trabajo; no hay una tarifa).
  if (hasPhrase(toks, "precio completo") || hasPhrase(toks, "full price")) {
    return {
      familia: "desconocido",
      texto: es
        ? "Eso de precio completo no es un concepto del libro: cada cliente tiene su precio por corte en su ficha, sin descuentos escritos."
        : "Full price is not a concept in the book: each client has their per-cut price on their file, with no written discounts.",
      ejemplos: EJEMPLOS.slice(0, 4),
    };
  }
  if ((toks.includes("incluye") || toks.includes("incluyen") || toks.includes("include") || toks.includes("includes")) &&
      (toks.includes("precio") || toks.includes("precios") || toks.includes("price") || toks.includes("prices") || toks.includes("propina") || toks.includes("tip"))) {
    return {
      familia: "desconocido",
      texto: es
        ? "El precio de cada cliente es por su corte, tal como está en su ficha: la propina no va dentro del precio, se anota aparte cuando la hay."
        : "Each client's price is for their cut, as written on their file: the tip is not inside the price, it is noted apart when there is one.",
      ejemplos: EJEMPLOS.slice(0, 4),
    };
  }
  if ((toks.includes("extra") || toks.includes("extras")) &&
      (toks.includes("cobro") || toks.includes("cuesta") || toks.includes("cuestan") || toks.includes("charge") || toks.includes("precio") || toks.includes("price")) &&
      !toks.includes("cuantos") && !toks.includes("hice")) {
    return {
      familia: "desconocido",
      texto: es
        ? "Los trabajos extra no tienen una tarifa escrita: cada uno se preció en su propio trabajo. Lo que sí llevo es cuántos extras se hicieron y cuánto sumaron."
        : "Extra jobs have no written rate: each one was priced on its own job. What I do keep is how many extras were done and what they added up to.",
      ejemplos: EJEMPLOS.slice(0, 4),
    };
  }
  if (toks.includes("empujar") || toks.includes("push") || toks.includes("apretar")) {
    return {
      familia: "desconocido",
      texto: es
        ? "Eso es una decisión tuya, no una cifra del libro: lo que sí puedo mostrarte es el tramo, esta semana contra la pasada, en trabajo hecho y en cobrado."
        : "That is your call, not a figure in the book: what I can show you is the span, this week against last week, in work done and in collections.",
      ejemplos: EJEMPLOS.slice(0, 4),
    };
  }
  // Lo cobrado tampoco lleva tres cosas, y se declaran antes de
  // responder con la ventana: el medio de los pagos (quedan con monto
  // y fecha, sin medio), el reparto por clase de trabajo (el pago no
  // dice si pagó un corte o un trabajo único) y la junta de cobrado
  // con hecho persona a persona («¿ya me pagaron todos?» no es una
  // cifra del libro).
  if (!nombrado && anyGate(toks, GATES.cobrado)) {
    if (toks.some((t) => ["efectivo", "transferencia", "tarjeta", "zelle", "cash", "transfer", "card"].includes(t))) {
      return {
        familia: "desconocido",
        texto: es
          ? "El medio de un pago no queda anotado: los pagos del libro llevan su monto y su fecha, no si fue efectivo o transferencia."
          : "A payment's method is not written down: the book's payments carry their amount and date, not whether it was cash or a transfer.",
        ejemplos: EJEMPLOS.slice(0, 4),
      };
    }
    if ((hasPhrase(toks, "trabajos unicos") || hasPhrase(toks, "trabajo unico") || hasPhrase(toks, "one-time") || hasPhrase(toks, "one time")) &&
        !hasPhrase(toks, "por el trabajo unico") && !hasPhrase(toks, "por el unico") && !hasPhrase(toks, "for the one-time") && !hasPhrase(toks, "for the one time")) {
      return {
        familia: "desconocido",
        texto: es
          ? "Lo cobrado no se reparte por clase de trabajo: los pagos llevan monto y fecha, no si pagaron un corte o un trabajo único. Lo hecho sí se reparte por clase; lo cobrado, no."
          : "Collections are not split by kind of job: payments carry amount and date, not whether they paid for a cut or a one-time job. Work done is split by kind; collections are not.",
        ejemplos: EJEMPLOS.slice(0, 4),
      };
    }
    if (hasPhrase(toks, "me pagaron todos") || hasPhrase(toks, "pagaron todos") || hasPhrase(toks, "did everyone") || hasPhrase(toks, "has everyone paid") || hasPhrase(toks, "everyone paid")) {
      return {
        familia: "desconocido",
        texto: es
          ? "Eso no lo sé de una pieza: el libro lleva lo cobrado y lo hecho por separado, y juntarlos persona a persona no es una cifra que tenga. Pídeme lo cobrado de la semana o lo hecho de la semana."
          : "That I do not know in one piece: the book keeps collections and work done apart, and joining them person by person is not a figure I hold. Ask me for the week's collections or the week's work done.",
        ejemplos: EJEMPLOS.slice(0, 4),
      };
    }
  }
  // La deuda también es de hoy: «¿quién me debía la semana pasada?»
  // no se responde con la deuda de hoy como si fuera aquella. Las
  // marcas son de ventana (ayer, semana/mes/año pasado, last week…),
  // no de origen: «desde la semana pasada» y «desde octubre» sí son
  // deuda de hoy con su fecha, y no caen aquí.
  const marcaPasada = (frase: string[]) => {
    for (let i = 0; i + frase.length <= toks.length; i++) {
      if (frase.every((w, k) => toks[i + k] === w) && toks[i - 1] !== "desde" && toks[i - 1] !== "since") return true;
    }
    return false;
  };
  const deudaPasada =
    (toks.includes("ayer") || toks.includes("anteayer") || toks.includes("yesterday") ||
      marcaPasada(["semana", "pasada"]) || marcaPasada(["mes", "pasado"]) || marcaPasada(["ano", "pasado"]) ||
      marcaPasada(["last", "week"]) || marcaPasada(["last", "month"]) || marcaPasada(["last", "year"])) &&
    (anyGate(toks, GATES.deuda) || toks.includes("debia") || toks.includes("debian"));
  if (deudaPasada) {
    return {
      familia: "desconocido",
      texto: es
        ? "La deuda que llevo es la de hoy: no guardo cuánto se debía en otra fecha. La de hoy te la digo si me la pides."
        : "The debt I carry is today's: I do not keep how much was owed on another date. Today's I will tell you if you ask for it.",
      ejemplos: EJEMPLOS.slice(0, 4),
    };
  }
  // Tres cosas que el libro no lleva sobre la deuda, declaradas antes
  // de responder con la lista: los intereses (la deuda es el precio
  // sin pagar, sin añadidos), el medio (una deuda no tiene medio; el
  // medio vive en los pagos) y la dirección contraria (lo que debe el
  // dueño no es lo que le deben a él).
  if (anyGate(toks, GATES.deuda)) {
    if (toks.some((t) => ["interes", "intereses", "recargo", "recargos", "mora", "interest"].includes(t)) || hasPhrase(toks, "late fee")) {
      return {
        familia: "desconocido",
        texto: es
          ? "El libro no lleva intereses ni recargos: la deuda de cada cliente es el precio de sus trabajos sin pagar, sin nada añadido."
          : "The book carries no interest or fees: each client's debt is the price of their unpaid jobs, with nothing added.",
        ejemplos: EJEMPLOS.slice(0, 4),
      };
    }
    if (!anyGate(toks, GATES.cobrado) && toks.some((t) => ["efectivo", "transferencia", "tarjeta", "zelle", "cash", "transfer", "card"].includes(t))) {
      return {
        familia: "desconocido",
        texto: es
          ? "Una deuda no lleva medio: el medio se anota en los pagos, no en el saldo. Lo que sí te digo es quién te debe y cuánto."
          : "A debt carries no payment method: the method is written on payments, not on the balance. What I can tell you is who owes you and how much.",
        ejemplos: EJEMPLOS.slice(0, 4),
      };
    }
    if (!toks.includes("cobrar") && !toks.includes("charge") &&
        (hasPhrase(toks, "le debo") || hasPhrase(toks, "yo debo") || hasPhrase(toks, "i owe") || hasPhrase(toks, "do i owe") || hasPhrase(toks, "mi deuda") || hasPhrase(toks, "my debt"))) {
      return {
        familia: "desconocido",
        texto: es
          ? "Esa sería una deuda tuya, y este libro guarda lo que te deben a ti, no lo que debes tú."
          : "That would be a debt of yours, and this book keeps what is owed to you, not what you owe.",
        ejemplos: EJEMPLOS.slice(0, 4),
      };
    }
  }
  // 4-8) El dinero: tramos compone cobrado y hecho; hoy solo si nadie más acierta.
  // La forma de comparación es más ancha que sus frases hechas:
  // también la hacen «más que», «lo mismo», «el doble» y la semana
  // preguntada con un superlativo («¿qué semana hice menos?»).
  const formaComparacion =
    anyGate(toks, GATES.tramos) ||
    hasPhrase(toks, "mas que") || hasPhrase(toks, "menos que") || hasPhrase(toks, "more than") || hasPhrase(toks, "less than") ||
    ((toks.includes("more") || toks.includes("less")) && toks.includes("than")) ||
    hasPhrase(toks, "lo mismo") || hasPhrase(toks, "the same") ||
    toks.includes("doble") || toks.includes("double") ||
    ((toks.includes("semana") || toks.includes("week")) &&
      ["mas", "menos", "mejor", "peor", "more", "less", "most", "better", "worse"].some((w) => toks.includes(w))) ||
    ((toks.includes("contra") || toks.includes("against")) && (toks.includes("semana") || toks.includes("week"))) ||
    hasPhrase(toks, "de una semana a la otra") || hasPhrase(toks, "from one week to the other") ||
    ((toks.includes("cayo") || toks.includes("fall") || toks.includes("fell")) && (toks.includes("semana") || toks.includes("week")));
  const esTramo = formaComparacion &&
    (anyGate(toks, GATES.cobrado) || anyGate(toks, GATES.hecho) ||
      (anyGate(toks, WINDOWS.semanaPasada) && anyGate(toks, WINDOWS.estaSemana)) ||
      anyGate(toks, WINDOWS.semanaPasada) || toks.includes("pasada") ||
      ((toks.includes("contra") || toks.includes("against")) && (toks.includes("semana") || toks.includes("week"))) ||
      hasPhrase(toks, "de una semana a la otra") || hasPhrase(toks, "from one week to the other") ||
      ((toks.includes("cayo") || toks.includes("fall") || toks.includes("fell")) && (toks.includes("semana") || toks.includes("week"))));
  // Las formas de fieles que otras familias se roban, resueltas
  // antes que todas: si cuentan o no cuentan (la familia declara
  // quién entra), el conteo de fieles, lo dado ESTE MES (que es
  // hecho, no el ranking de 12 meses) y dos cercas honestas: el
  // ranking del año pasado no se guarda (la ventana de 12 meses es
  // rodante) y la deuda del «mejor cliente» sin nombre no se
  // resuelve por superlativo. El consejo de descuento tampoco vive
  // en el libro.
  if ((toks.includes("cuentan") || toks.includes("count")) && (anyGate(toks, GATES.fieles) || toks.includes("best") || toks.includes("mejores") || toks.includes("loyal"))) return respFieles(L, lang, toks);
  if ((hasPhrase(toks, "total historico") || hasPhrase(toks, "all history") || hasPhrase(toks, "all time")) && anyGate(toks, GATES.fieles)) {
    return { familia: "desconocido", texto: es ? "El total de toda la historia no se guarda: la cuenta de los mejores llega a 12 meses. Pregúntame por esos 12 meses." : "The all-time total is not kept: the best-clients count reaches back 12 months. Ask me about those 12 months.", ejemplos: EJEMPLOS.slice(0, 4) };
  }
  if ((toks.includes("cuantos") || toks.includes("cuantas") || hasPhrase(toks, "how many")) && anyGate(toks, GATES.fieles)) return respFieles(L, lang, toks);
  if ((hasPhrase(toks, "este mes") || hasPhrase(toks, "this month")) && (toks.includes("dado") || toks.includes("given")) && anyGate(toks, GATES.fieles)) return respHecho(L, lang, toks);
  if ((hasPhrase(toks, "ano pasado") || hasPhrase(toks, "last year")) && anyGate(toks, GATES.fieles)) {
    return { familia: "desconocido", texto: es ? "El ranking de hace un año no se guarda: el de los mejores es de 12 meses y rueda con el libro. Pregúntame por los de ahora." : "Last year's ranking is not kept: the best-clients ranking covers 12 months and rolls with the book. Ask me about the current ones.", ejemplos: EJEMPLOS.slice(0, 4) };
  }
  if ((hasPhrase(toks, "mejor cliente") || hasPhrase(toks, "best client")) && anyGate(toks, GATES.deuda)) {
    return { familia: "desconocido", texto: es ? "Esa pregunta junta dos cuentas: dime el nombre y te digo su deuda, o pregúntame quiénes son tus mejores y quién te debe." : "That question joins two counts: give me the name and I will tell you their debt, or ask me who your best clients are and who owes you.", ejemplos: EJEMPLOS.slice(0, 4) };
  }
  if (toks.includes("descuento") || toks.includes("discount") || toks.includes("rebaja")) {
    return { familia: "desconocido", texto: es ? "Si conviene un descuento es tu decisión de negocio; el libro no lo juzga. Lo que sí te digo es el precio de cada cliente y cuánto te ha dado en 12 meses." : "Whether a discount is wise is your business call; the book does not judge it. What I can tell you is each client's price and what they have given you in 12 months.", ejemplos: EJEMPLOS.slice(0, 4) };
  }
  // Si la temporada mueve los precios no está en el libro: los
  // precios son los de cada cliente, con o sin temporada.
  if ((toks.includes("afecta") || toks.includes("afectan") || toks.includes("affect") || toks.includes("affects")) && (toks.includes("precios") || toks.includes("prices") || toks.includes("precio") || toks.includes("price"))) {
    return { familia: "desconocido", texto: es ? "Eso no está en el libro: los precios que llevo son los de cada cliente, y la temporada no los cambia en el libro." : "That is not in the book: the prices I keep are each client's, and the season does not change them in the book.", ejemplos: EJEMPLOS.slice(0, 4) };
  }
  // La deuda no se reparte por clase de trabajo: «extras sin
  // pagar» no es una cuenta que el libro lleve.
  if ((hasPhrase(toks, "sin pagar") || toks.includes("unpaid")) && anyGate(toks, GATES.extras)) {
    return { familia: "desconocido", texto: es ? "La deuda no la reparto por clase de trabajo: te digo quién debe y cuánto, no si era corte o extra." : "I do not split the debt by kind of work: I tell you who owes and how much, not whether it was a cut or an extra.", ejemplos: EJEMPLOS.slice(0, 4) };
  }
  // La temporada pasada no es una ventana del libro: lo hecho se
  // cuenta por semana y por mes, no por temporada.
  if (hasPhrase(toks, "temporada pasada") || hasPhrase(toks, "last season")) {
    return { familia: "desconocido", texto: es ? "La temporada pasada no la cuento aparte: el trabajo hecho lo llevo por semana y por mes. Pregúntame por un mes." : "I do not count last season apart: work done is kept by week and by month. Ask me about a month.", ejemplos: EJEMPLOS.slice(0, 4) };
  }
  // El conteo de temporada, antes que el conteo de clientes.
  if ((toks.includes("cuantos") || toks.includes("cuantas") || hasPhrase(toks, "how many")) && anyGate(toks, GATES.temporada)) return respTemporada(L, lang, toks);
  // El adelanto no se debe al dueño: es lo contrario de una deuda.
  // Y el crédito de un banco no es el crédito de esta familia,
  // que es el de los clientes con el dueño.
  if ((toks.includes("debe") || toks.includes("deben") || toks.includes("owes") || toks.includes("owe")) && (toks.includes("adelanto") || toks.includes("advance"))) {
    return { familia: "desconocido", texto: es ? "Un adelanto no se te debe: es dinero que un cliente pagó antes de su trabajo. Lo que se te debe es la deuda, pregúntame por ella." : "An advance is not owed to you: it is money a client paid before their work. What is owed to you is the debt; ask me about that.", ejemplos: EJEMPLOS.slice(0, 4) };
  }
  if ((toks.includes("banco") || toks.includes("bank")) && anyGate(toks, GATES.planes)) {
    return { familia: "desconocido", texto: es ? "El crédito de un banco no está en el libro: el crédito que llevo es el de tus clientes a su favor, por trabajo ya pagado." : "A bank's credit is not in the book: the credit I keep is your clients' credit in their favor, for work already paid.", ejemplos: EJEMPLOS.slice(0, 4) };
  }
  // «¿Puedes comparar semanas?» pide la comparación misma: es la
  // forma de tramos aunque no nombre las dos ventanas.
  if ((toks.includes("comparar") || toks.includes("compare") || toks.includes("compares") || toks.includes("comparas")) &&
      (toks.includes("semanas") || toks.includes("semana") || toks.includes("weeks") || toks.includes("week") || toks.includes("meses") || toks.includes("mes") || toks.includes("months") || toks.includes("month"))) return respTramos(L, lang, toks);
  if (esTramo) return respTramos(L, lang, toks);
  if (anyGate(toks, GATES.deuda)) return respDeuda(L, lang, toks);
  // «¿A quién le falta el precio?» no es de lo que falta: esta
  // familia lleva el teléfono y la dirección, no los precios.
  if (anyGate(toks, GATES.falta) && (toks.includes("precio") || toks.includes("price"))) {
    return { familia: "desconocido", texto: es ? "Lo que falta que llevo es el teléfono y la dirección de cada cliente; un precio faltante no es una cuenta de esta familia." : "The missing data I keep is each client's phone and address; a missing price is not an account of this family.", ejemplos: EJEMPLOS.slice(0, 4) };
  }
  // «¿A quién le cobro menos?» habla de precios, no de cobrado: la
  // comparación de precios manda sobre la palabra «cobro» suelta.
  if (hasPhrase(toks, "le cobro menos") || hasPhrase(toks, "le cobro mas") || hasPhrase(toks, "cobra menos") || hasPhrase(toks, "cobra mas") ||
      hasPhrase(toks, "charge the least") || hasPhrase(toks, "charge the most") || hasPhrase(toks, "charge least") || hasPhrase(toks, "charge most") ||
      hasPhrase(toks, "lo mas que cobro") || hasPhrase(toks, "lo menos que cobro") || hasPhrase(toks, "the most i charge") || hasPhrase(toks, "the least i charge") ||
      hasPhrase(toks, "paga mas") || hasPhrase(toks, "paga menos") || hasPhrase(toks, "pays the most") || hasPhrase(toks, "pays the least") || hasPhrase(toks, "pays most") || hasPhrase(toks, "pays least") ||
      ((hasPhrase(toks, "paga mejor") || hasPhrase(toks, "pays the best") || hasPhrase(toks, "pays best")) && !toks.includes("hora") && !toks.includes("hour")) ||
      hasPhrase(toks, "pagan lo mismo") || hasPhrase(toks, "pay the same") || hasPhrase(toks, "does everyone pay") || hasPhrase(toks, "todos pagan")) {
    return respPrecios(L, lang, toks);
  }
  // El adelanto nombrado manda sobre la forma de cobrado: «¿quién me
  // pagó por adelantado?» pregunta por planes, no por la ventana.
  // Las cercas de planes, antes que su familia: pedir adelantos es
  // consejo, y un crédito negativo no existe en el libro (el saldo
  // en contra se llama deuda, no crédito).
  if (anyGate(toks, GATES.planes)) {
    if (hasPhrase(toks, "mes pasado") || hasPhrase(toks, "last month")) {
      return { familia: "desconocido", texto: es ? "Los adelantos los llevo como están hoy, no repartidos por mes: no sé cuánto entró el mes pasado." : "I keep advance payments as they stand today, not split by month: I do not know how much came in last month.", ejemplos: EJEMPLOS.slice(0, 4) };
    }
    if ((toks.includes("debo") || toks.includes("should") || toks.includes("deberia")) && (toks.includes("pedir") || toks.includes("pedirle") || toks.includes("ask") || toks.includes("pagar") || toks.includes("pay"))) {
      return { familia: "desconocido", texto: es ? "Eso lo decides tú: yo te digo quién paga por adelantado hoy, no quién debería." : "That is your call: I can tell you who pays in advance today, not who should.", ejemplos: EJEMPLOS.slice(0, 4) };
    }
    if (toks.includes("interes") || toks.includes("interest")) {
      return { familia: "desconocido", texto: es ? "El libro no lleva intereses: ni sobre la deuda ni sobre el crédito se anota un interés." : "The book carries no interest: none is noted on debt or on credit.", ejemplos: EJEMPLOS.slice(0, 4) };
    }
    if (toks.includes("negativo") || toks.includes("negative")) {
      return { familia: "desconocido", texto: es ? "Un crédito negativo no existe en el libro: el crédito es a favor del cliente, y lo que un cliente trae en contra se llama deuda." : "Negative credit does not exist in the book: credit is in the client's favor, and what a client carries against them is called debt.", ejemplos: EJEMPLOS.slice(0, 4) };
    }
  }
  if (!nombrado && anyGate(toks, GATES.planes)) return respPlanes(L, lang, toks);
  // «¿Cuánto cobré por el trabajo único?» pregunta por el único, no
  // por la ventana de cobrado: su forma vive en hecho, y sin ventana
  // nombrada se lee en el mes, que es donde la lectura lo trae.
  if ((toks.includes("unico") || toks.includes("unicos") || hasPhrase(toks, "one time")) &&
      (toks.includes("cobre") || toks.includes("cobrado") || toks.includes("got") || toks.includes("paid") || toks.includes("get")) &&
      !toks.some((t) => ["semana", "pasada", "ano", "hoy", "week", "last", "year", "today"].includes(t))) {
    return respHecho(L, lang, toks);
  }
  // «¿Cuánto cobro en promedio?» pregunta el promedio de los
  // precios, no lo cobrado de la semana: el promedio manda sobre la
  // palabra «cobro» suelta.
  if ((toks.includes("promedio") || toks.includes("average") || toks.includes("mean")) &&
      (toks.includes("precio") || toks.includes("precios") || toks.includes("price") || toks.includes("cobro") || toks.includes("charge"))) {
    return respPrecios(L, lang, toks);
  }
  // «¿La hora se calcula con la propina?» pregunta el CÁLCULO de la
  // hora, no la propina cobrada: la metodología manda sobre la
  // palabra «propina» suelta y va a la familia de la hora.
  if ((toks.includes("calcula") || toks.includes("calculan") || toks.includes("computed") || toks.includes("calculated")) &&
      (toks.includes("hora") || toks.includes("hour"))) {
    return respHora(L, lang, toks);
  }
  // «Who hasn't come in over a month?» trae «come in», que también
  // es puerta de cobrado: sin pago de por medio, es ausencia, y la
  // ausencia es de riesgo.
  if ((hasPhrase(toks, "hasn t come") || hasPhrase(toks, "has not come") || hasPhrase(toks, "no ha venido") || hasPhrase(toks, "has not been coming")) &&
      !toks.includes("paid") && !toks.includes("pago") && !toks.includes("pagado")) {
    return respRiesgo(L, lang, toks);
  }
  // Lo que se ganaría llenando los huecos es el futuro en cifras
  // con un supuesto encima: la frontera de futuro lo declara.
  if (toks.includes("ganaria") || toks.includes("llenara") || hasPhrase(toks, "would earn") || hasPhrase(toks, "would i earn") || hasPhrase(toks, "would make") || hasPhrase(toks, "would i make") || hasPhrase(toks, "si lleno") || hasPhrase(toks, "if i filled") || hasPhrase(toks, "if i fill")) {
    return respFrontera(L, "futuro", lang);
  }
  // Lo que falta por cobrar en inglés («have to collect») es la
  // deuda viva, no lo cobrado.
  if ((hasPhrase(toks, "have to collect") || hasPhrase(toks, "left to collect") || (toks.includes("left") && toks.includes("collect"))) && !toks.includes("will")) return respDeuda(L, lang, toks);
  // Lo cobrado POR EXTRAS una semana dada es de la familia de
  // extras: su ventana trae ese conteo, no el cobrado entero.
  if (anyGate(toks, GATES.extras) && (hasPhrase(toks, "semana pasada") || hasPhrase(toks, "last week"))) return respExtras(L, lang, toks);
  if (anyGate(toks, GATES.cobrado)) return respCobrado(L, lang, toks);
  // La pregunta por el día manda sobre las familias del dinero
  // cuando la ventana es hoy y solo hoy: «¿qué hice hoy?» es del
  // día, no del hecho suelto, y «¿lo de hoy es un extra o un
  // corte?» es del día, no de los extras del mes.
  if ((toks.includes("hoy") || toks.includes("today")) &&
      !toks.includes("semana") && !toks.includes("mes") && !toks.includes("week") && !toks.includes("month") &&
      !anyGate(toks, GATES.deuda) && !anyGate(toks, GATES.metas) && !anyGate(toks, GATES.hecho) &&
      !((toks.includes("extra") || toks.includes("extras")) && !toks.includes("corte") && !toks.includes("cut"))) {
    return respHoyPregunta(L, lang, toks);
  }
  // El extra nombrado manda sobre la forma de hecho: «¿cuántos extras
  // hice?» pregunta por los extras, no por el total del trabajo.
  // Pero sus cercas van primero: la definición, el consejo, los
  // pedidos (no se guardan), las ventanas pasadas (la familia es
  // del mes en curso), lo agendado o pendiente, la hora, la acción
  // de agregar (la puerta no edita) y el día de hoy.
  if ((toks.includes("extras") || toks.includes("extra")) && !(hasPhrase(toks, "sin contar") || hasPhrase(toks, "not counting") || hasPhrase(toks, "without counting")) && !anyGate(toks, GATES.metas)) {
    if (hasPhrase(toks, "que es") || hasPhrase(toks, "what is") || toks.includes("debo") || toks.includes("should") || toks.includes("deberia") ||
        ((toks.includes("pidio") || toks.includes("pidieron") || toks.includes("asked")) && (toks.includes("mas") || toks.includes("most"))) ||
        hasPhrase(toks, "mes pasado") || hasPhrase(toks, "last month") ||
        toks.includes("agenda") || toks.includes("schedule") || toks.includes("pendiente") || toks.includes("pending") ||
        hasPhrase(toks, "para la hora") || hasPhrase(toks, "toward the hour") ||
        toks.includes("agregar") || hasPhrase(toks, "add an") || hasPhrase(toks, "add a") || hasPhrase(toks, "lo mismo") || hasPhrase(toks, "the same")) {
      return { familia: "desconocido", texto: es ? "Eso no está en esta cuenta: los extras que llevo son los del mes en curso, hechos y anotados por cliente." : "That is not in this count: the extras I keep are this month's, done and noted per client.", ejemplos: EJEMPLOS.slice(0, 4) };
    }
    // El extra de hoy en la agenda («¿tengo extras hoy?») es del
    // día; el extra HECHO hoy («¿hice algún extra hoy?») es de la
    // familia, cuya cuenta del mes lo cubre.
    if ((toks.includes("hoy") || toks.includes("today")) && !(toks.includes("hice") || toks.includes("hizo") || toks.includes("did") || toks.includes("done"))) return respHoy(L, lang);
    return respExtras(L, lang, toks);
  }
  // Las cercas de metas van antes que el hecho y que su familia:
  // el consejo y la acción de ponerlas, su composición, las metas
  // por persona, las pasadas, las de un mes nombrado, quién las
  // pone, qué pasa si no se llega y el «llegar a fin de mes».
  if (anyGate(toks, GATES.metas)) {
    const mesNombrado2 = ["enero", "febrero", "marzo", "abril", "mayo", "junio", "julio", "agosto", "septiembre", "octubre", "noviembre", "diciembre", "january", "february", "march", "april", "may", "june", "july", "august", "september", "october", "november", "december"].some((m) => toks.includes(m));
    if (toks.includes("deberia") || toks.includes("should") || toks.includes("debo") || toks.includes("puedo") || toks.includes("puedes") || hasPhrase(toks, "can i") || hasPhrase(toks, "can you") ||
        toks.includes("cuentan") || toks.includes("cuenta") || toks.includes("incluye") || toks.includes("include") || toks.includes("includes") || toks.includes("count") ||
        toks.includes("quien") || toks.includes("who") ||
        hasPhrase(toks, "mes pasado") || hasPhrase(toks, "last month") || toks.includes("era") || toks.includes("was") ||
        mesNombrado2 || toks.includes("pone") || toks.includes("papa") || toks.includes("dad") ||
        toks.includes("pasa") || toks.includes("happens") || hasPhrase(toks, "fin de mes") || hasPhrase(toks, "se cumple") || hasPhrase(toks, "meet itself")) {
      return { familia: "desconocido", texto: es ? "Eso no está en esta cuenta: las metas que mido son las de tu semana, puestas en Estudio; no llevo consejos para fijarlas, ni su composición, ni metas pasadas o de otra persona." : "That is not in this count: the goals I measure are your week's, set in Studio; I keep no advice for setting them, no breakdown of them, and no past or other people's goals.", ejemplos: EJEMPLOS.slice(0, 4) };
    }
  }
  // El avance de la semana sin la palabra meta («¿cuántos cortes
  // llevo esta semana?», «¿cómo voy esta semana?») es del hecho.
  if ((toks.includes("llevo") || toks.includes("voy") || hasPhrase(toks, "do i have") || hasPhrase(toks, "am i doing")) &&
      (toks.includes("semana") || toks.includes("week")) && !anyGate(toks, GATES.metas)) return respHecho(L, lang, toks);
  if (anyGate(toks, GATES.hecho)) return respHecho(L, lang, toks);
  // La palabra «meta» manda sobre el «hoy» suelto: «la meta de hoy» pregunta
  // por la meta, no por los trabajos de hoy (medido en el examen, nº 23).
  if (anyGate(toks, GATES.metas)) return respMetas(L, lang);
  if (anyGate(toks, GATES.hoy)) return respHoy(L, lang);
  // «¿Quién lleva más tiempo sin venir?» pregunta la ausencia, que
  // es señal de riesgo, no la hora medida: la frase manda sobre la
  // puerta suelta de «más tiempo».
  if (hasPhrase(toks, "sin venir") || hasPhrase(toks, "sin cortarle") || hasPhrase(toks, "no le he cortado") || hasPhrase(toks, "away the longest") || hasPhrase(toks, "longest without") || hasPhrase(toks, "tiempo sin venir")) return respRiesgo(L, lang, toks);
  // Las cercas de huecos, antes que su familia y que la hora: el
  // consejo de a quién meter y de qué día descansar, el hueco de
  // otro, la duración del hueco (no lleva horas) y la fecha
  // concreta (la carga es por día de semana, no por fecha).
  if (anyGate(toks, GATES.huecos)) {
    if (hasPhrase(toks, "que semana") || hasPhrase(toks, "which week")) {
      return { familia: "desconocido", texto: es ? "La carga la llevo por día de la semana, no comparando semanas entre sí: no sé qué semana viene más libre." : "I keep the load by weekday, not comparing weeks against each other: I do not know which coming week is freest.", ejemplos: EJEMPLOS.slice(0, 4) };
    }
    if ((toks.includes("debo") || toks.includes("should") || toks.includes("conviene")) && (toks.includes("meter") || toks.includes("fit") || toks.includes("put") || toks.includes("descansar") || toks.includes("rest"))) {
      return { familia: "desconocido", texto: es ? "Eso lo decides tú: yo te digo qué días están libres, no a quién meter ni cuándo descansar." : "That is your call: I can tell you which days are free, not who to put there or when to rest.", ejemplos: EJEMPLOS.slice(0, 4) };
    }
    if ((toks.includes("quien") || toks.includes("who")) && !toks.includes("tengo") && !toks.includes("have")) {
      return { familia: "desconocido", texto: es ? "Los huecos de la agenda son los tuyos: de otros no llevo agenda. Pregúntame qué días tienes libres tú." : "The openings in this schedule are yours: I keep no one else's schedule. Ask me which days you have free.", ejemplos: EJEMPLOS.slice(0, 4) };
    }
    if (toks.includes("dura") || toks.includes("long") || toks.includes("descansas") || hasPhrase(toks, "do you rest")) {
      return { familia: "desconocido", texto: es ? "El hueco es un día sin trabajos en la agenda, no un tramo con horas: no dura una cantidad que el libro mida." : "An opening is a day with no jobs in the schedule, not a span with hours: it does not last an amount the book measures.", ejemplos: EJEMPLOS.slice(0, 4) };
    }
    if (toks.includes("pagado") || toks.includes("paid")) {
      return { familia: "desconocido", texto: es ? "Un hueco no es un trabajo: no se paga ni se cobra; es espacio en la agenda." : "An opening is not a job: it is neither paid nor charged; it is space in the schedule.", ejemplos: EJEMPLOS.slice(0, 4) };
    }
    if (["enero", "febrero", "marzo", "abril", "mayo", "junio", "julio", "agosto", "septiembre", "octubre", "noviembre", "diciembre", "january", "february", "march", "april", "may", "june", "july", "august", "september", "october", "november", "december"].some((m) => toks.includes(m))) {
      return { familia: "desconocido", texto: es ? "La carga la llevo por día de la semana, no por fecha: de una fecha concreta no sé si habrá hueco. Pregúntame por el día de la semana." : "I keep the load by weekday, not by date: for a specific date I do not know if there will be room. Ask me by weekday.", ejemplos: EJEMPLOS.slice(0, 4) };
    }
  }
  // «¿Quién corta el sábado?» pregunta el quién de un día: sale de
  // los cortes hechos del libro, cuyo día dominante por cliente la
  // lectura sí trae (los hechos de 90 días).
  {
    const diaQ = toks.find((t) => DIA_TOK[t] !== undefined);
    if (diaQ !== undefined && (toks.includes("quien") || toks.includes("who")) && (toks.includes("corta") || toks.includes("cortan") || toks.includes("cut") || toks.includes("cuts") || toks.includes("trabaja") || toks.includes("works"))) {
      const dowQ = DIA_TOK[diaQ];
      const porDia = new Map<string, Map<number, number>>();
      for (const h of L.hechos) {
        const d = new Date(`${h.fecha}T12:00:00`).getDay();
        if (!porDia.has(h.nombre)) porDia.set(h.nombre, new Map());
        const m = porDia.get(h.nombre)!;
        m.set(d, (m.get(d) ?? 0) + 1);
      }
      const deEseDia = [...porDia.entries()]
        .map(([nombre, m]) => ({ nombre, top: [...m.entries()].sort((a, b) => b[1] - a[1])[0] }))
        .filter((x) => x.top && x.top[0] === dowQ)
        .map((x) => L.clientes.find((c) => c.name === x.nombre))
        .filter((c): c is ClientRow => !!c);
      const nombreDiaQ = (es ? DIAS_ES : DIAS_EN)[dowQ];
      if (deEseDia.length === 0) {
        return { familia: "huecos", texto: es ? `Nadie trae cortes hechos que caigan en ${nombreDiaQ} en los últimos 90 días del libro.` : `No one has done cuts falling on ${nombreDiaQ} in the book's last 90 days.` };
      }
      return {
        familia: "huecos",
        texto: es
          ? `El ${nombreDiaQ} corta ${deEseDia.map((c) => c.name).join(", ")}: sus cortes hechos del libro caen ese día.`
          : `On ${nombreDiaQ} the cuts are ${deEseDia.map((c) => c.name).join(", ")}: their done cuts in the book fall on that day.`,
      };
    }
  }
  // El día con nombre y su carga, antes que la hora: «¿el domingo
  // tengo cortes?» no pregunta duración de nada.
  if (toks.some((t) => DIA_TOK[t] !== undefined) &&
      (toks.includes("algo") || toks.includes("anything") || toks.includes("nada") || toks.includes("cortes") || toks.includes("cuts") || toks.includes("corte") || toks.includes("cut") || toks.includes("libre") || toks.includes("free") || toks.includes("hueco") || toks.includes("opening") || toks.includes("meter") || toks.includes("fit") || toks.includes("cargado") || toks.includes("loaded"))) {
    return respHuecos(L, lang, toks);
  }
  // 9-18) El resto de las familias, en el orden del mapa. La hora va
  // antes que precios: «¿cuánto cobro por hora?» pregunta la hora,
  // no el precio del corte, y sus puertas no se pisan con las de
  // precios en ninguna otra forma.
  if (anyGate(toks, GATES.hora)) return respHora(L, lang, toks);
  if (anyGate(toks, GATES.precios)) return respPrecios(L, lang, toks);
  if (anyGate(toks, GATES.riesgo)) return respRiesgo(L, lang, toks);
  // El conteo de a cuántos les falta un dato es de la familia de
  // lo que falta, no del conteo de clientes.
  if ((hasPhrase(toks, "cuantos clientes") || hasPhrase(toks, "how many clients")) && anyGate(toks, GATES.falta)) return respFalta(L, lang);
  if (hasPhrase(toks, "cuantos clientes") || hasPhrase(toks, "how many clients")) return respConteo(L, lang);
  if (anyGate(toks, GATES.fieles)) return respFieles(L, lang, toks);
  if (anyGate(toks, GATES.huecos)) return respHuecos(L, lang, toks);
  if (anyGate(toks, GATES.planes)) return respPlanes(L, lang, toks);
  // Las cercas de temporada, antes que su familia: el consejo de
  // buscar o cobrar más, el mes del calendario, si la temporada
  // mueve los precios, la negación («los que no son») y el
  // «qué pasa» sin dato.
  if (anyGate(toks, GATES.temporada)) {
    if (hasPhrase(toks, "para ti") || hasPhrase(toks, "to you") || hasPhrase(toks, "para usted")) {
      return { familia: "desconocido", texto: es ? "La temporada no es una idea mía: es la marca que cada cliente trae en tu libro, con su ventana. Pregúntame quién la tiene." : "The season is not an idea of mine: it is the mark each client carries in your book, with their window. Ask me who has it.", ejemplos: EJEMPLOS.slice(0, 4) };
    }
    if (toks.includes("debo") || toks.includes("should") || toks.includes("deberia")) {
      return { familia: "desconocido", texto: es ? "Eso lo decides tú: yo te digo quién es de temporada en tu libro, no qué buscar ni qué cobrar." : "That is your call: I can tell you who is seasonal in your book, not what to look for or what to charge.", ejemplos: EJEMPLOS.slice(0, 4) };
    }
    if (hasPhrase(toks, "que mes") || hasPhrase(toks, "what month") || hasPhrase(toks, "que pasa") || hasPhrase(toks, "what happens") ||
        toks.includes("afecta") || toks.includes("afectan") || toks.includes("affect") || toks.includes("affects") ||
        hasPhrase(toks, "no son de temporada") || hasPhrase(toks, "not seasonal") || hasPhrase(toks, "no es de temporada")) {
      return { familia: "desconocido", texto: es ? "Eso no está en el libro: la temporada que llevo es la de cada cliente, con su ventana y su próximo corte." : "That is not in the book: the season I keep is each client's, with their window and their next cut.", ejemplos: EJEMPLOS.slice(0, 4) };
    }
  }
  // Lo que falta, antes que la temporada y los extras: el
  // teléfono de los de temporada es dato de esta familia. Y sus
  // cercas primero: la lista entera, los pagos por anotar y el
  // corte que falta no son datos de contacto.
  if (anyGate(toks, GATES.falta)) {
    if (hasPhrase(toks, "en la lista") || hasPhrase(toks, "from the list") ||
        toks.includes("pagos") || toks.includes("payments") || toks.includes("anotar") ||
        ((toks.includes("corte") || toks.includes("cut")) && !toks.includes("telefono") && !toks.includes("direccion") && !toks.includes("phone") && !toks.includes("address"))) {
      return { familia: "desconocido", texto: es ? "Lo que falta que llevo es el teléfono y la dirección de cada cliente activo; la lista entera, los pagos y los cortes no son de esta familia." : "The missing data I keep is each active client's phone and address; the whole list, payments and cuts are not this family's.", ejemplos: EJEMPLOS.slice(0, 4) };
    }
    // «Le falta venir» es ausencia, señal de riesgo; «le falta
    // pagar» es deuda: la palabra «falta» no se los roba.
    if (toks.includes("venir") || toks.includes("coming")) return respRiesgo(L, lang, toks);
    if (toks.includes("pagar") || toks.includes("pay") || toks.includes("cobrar") || toks.includes("cobro") || hasPhrase(toks, "has to pay") || hasPhrase(toks, "have to pay")) return respDeuda(L, lang, toks);
    return respFalta(L, lang);
  }
  if (hasPhrase(toks, "has to pay") || hasPhrase(toks, "still has to pay")) return respDeuda(L, lang, toks);
  if (anyGate(toks, GATES.temporada)) return respTemporada(L, lang, toks);
  if (anyGate(toks, GATES.extras)) return respExtras(L, lang, toks);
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
          fieles: respFieles(L, lang), huecos: respHuecos(L, lang, toks), planes: respPlanes(L, lang, toks),
          temporada: respTemporada(L, lang, toks), extras: respExtras(L, lang), metas: respMetas(L, lang), falta: respFalta(L, lang),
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
