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
  // Una cifra ausente en una lectura ajena no se imprime
  // como $NaN: se lee como cero (la lectura verdadera
  // siempre trae la cifra; esto es cerca, no camino).
  const v = Math.round((n ?? 0) * 100) / 100;
  return Number.isInteger(v)
    ? "$" + v.toLocaleString("en-US")
    : "$" + v.toLocaleString("en-US", { minimumFractionDigits: 2, maximumFractionDigits: 2 });
};
const usd2 = (n: number): string => "$" + (n ?? 0).toLocaleString("en-US", { minimumFractionDigits: 2, maximumFractionDigits: 2 });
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
  // Las abreviaturas del mes («en nov», «in oct») nombran
  // el mismo mes: sin este paso, el mes en curso abreviado
  // caía en la ventana por defecto y el otro mes sí se
  // declaraba, una asimetría muda.
  const mt = toks.find((t) => MES_TOK[t] !== undefined);
  if (mt !== undefined) return MES_TOK[mt] === actual ? "actual" : "otro";
  return null;
}

function ventanaDe2(L: Lectura, toks: string[]): Ventana | null {
  const v = ventanaDe(toks);
  if (v) return v;
  if (mesNombrado(L, toks) === "actual") return "mes";
  return null;
}

/** La ventana de un fragmento suelto («cobrado mes»): sin
 *  verbo ni pregunta entera, la palabra de ventana que el
 *  fragmento trae manda entera; sin este paso, «mes» a
 *  secas caía en la ventana por defecto, la semana, y el
 *  fragmento nombraba la semana sirviendo su cifra
 *  (cacería 3H, clase S). */
function ventanaFragmento(toks: string[]): Ventana | null {
  // La ventana pegada en una sola palabra («estemes»,
  // «estasemana») manda entera, en cualquier largo de
  // pregunta: «q an cobrado estemes» servía la semana
  // por el mes pegado (anexo E1 de la cacería de 3
  // horas, familia S).
  if (toks.includes("estemes") || toks.includes("thismonth")) return "mes";
  if (toks.includes("estasemana") || toks.includes("thisweek")) return "semana";
  if (toks.length > 3) return null;
  if (toks.includes("mes") || toks.includes("month")) return "mes";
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

// Todos los medidos del libro, de cualquier clase:
// el censo del tiempo medido y su suma cuentan el
// libro entero; la hora, por su doctrina, sigue
// con los fijos (cacería 3AV).
function medidosTodos(L: Lectura): { c: ClientRow; minutos: number }[] {
  return activos(L)
    .map((c) => ({ c, minutos: porCliente(L, c.id)?.minutos ?? 0 }))
    .filter((x) => x.minutos > 0)
    .sort((a, b) => a.minutos - b.minutos);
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
      // El campo puede faltar en la lectura (la suma
      // hermana de respAgendados ya lo guarda con ?? 0):
      // sin la guarda, la frontera del futuro imprimía
      // «NaN trabajos agendados» (cacería 3S). Y si el
      // campo falta en TODA la lectura, la cuenta se
      // saca de la agenda que el libro sí trae (las
      // fechas próximas en la ventana), no de un cero
      // confiado contra ella (cacería 3T, ola C3-20).
      const hayCampoAg = L.porCliente.some((p) => p.agendados14 !== undefined);
      const n = hayCampoAg
        ? L.porCliente.reduce((t, p) => t + (p.agendados14 ?? 0), 0)
        : L.clientes.filter((c) => c.isActive && !c.blacklisted && c.nextCutDate && c.nextCutDate >= L.hoy && c.nextCutDate <= menosDiasISO(L.hoy, -14)).length;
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
  // El movimiento de la deuda (si creció o bajó) no se
  // puede leer: el libro guarda la deuda viva de hoy,
  // no cómo estaba antes. Se declara con la cifra de
  // hoy nombrada, en vez de servir la lista como si
  // fuera el veredicto (cacería 3, clase 10).
  // «Bajo $100» pegado a su cifra es umbral, no
  // movimiento (cacería 3AY).
  const bajoCifra = toks.some((t, i) => (t === "bajo" || t === "under") && /^\d+$/.test(toks[i + 1] ?? ""));
  if (!bajoCifra && toks.some((t) => ["crecio", "crecer", "creciendo", "bajo", "bajar", "bajando", "subio", "subir", "subiendo", "aumento", "aumentar", "disminuyo", "disminuir", "grow", "grew", "grown", "growing", "shrink", "shrank", "shrunk", "rose", "risen", "fell", "fallen", "increased", "decreased", "increase", "decrease"].includes(t))) {
    return { familia: "deuda", texto: es
      ? `Si la deuda creció o bajó no se puede leer del libro: guarda la deuda viva de hoy, ${usd(ev.valor)} entre ${ev.conteo} ${ev.conteo === 1 ? "cliente" : "clientes"}, y no cómo estaba antes.`
      : `Whether the debt grew or shrank cannot be read from the book: it keeps today's live debt, ${usd(ev.valor)} across ${ev.conteo} ${ev.conteo === 1 ? "client" : "clients"}, not what it was before.` };
  }
  // «¿Quién paga siempre tarde?» pide un historial que el
  // libro no guarda: se declara, y se da lo que el libro
  // sí trae, la deuda de hoy ordenada por antigüedad
  // (cacería 2, clase 3).
  if (hasPhrase(toks, "siempre tarde") || hasPhrase(toks, "always late") || hasPhrase(toks, "paga tarde") || hasPhrase(toks, "pays late")) {
    const porEdad = list.filter((c) => c.unpaidSince)
      .sort((a, b) => diasEntre(b.unpaidSince!, L.hoy) - diasEntre(a.unpaidSince!, L.hoy) || b.balance - a.balance).slice(0, 3);
    return { familia: "deuda", texto: porEdad.length
      ? (es
        ? `El libro no guarda un historial de quién paga tarde; lo que trae es la deuda de hoy, y los que más llevan debiendo son ${porEdad.map((c) => `${nombreCorto(c)} (${diasEntre(c.unpaidSince!, L.hoy)} días, ${usd(c.balance)})`).join("; ")}.`
        : `The book does not keep a history of who pays late; what it holds is today's debt, and those who have owed the longest are ${porEdad.map((c) => `${nombreCorto(c)} (${diasEntre(c.unpaidSince!, L.hoy)} days, ${usd(c.balance)})`).join("; ")}.`)
      : (es ? "Nadie te debe: no hay pagos tarde que señalar." : "No one owes you: there are no late payments to point to.") };
  }
  // La suma que cruza las cercas se compone con sus
  // partes nombradas (ronda 2, clase E): los saldos de
  // dos conjuntos juntos, o la deuda viva con un conjunto
  // apartado si contara. Cada conjunto solo sigue en su
  // brazo de abajo, declarado aparte como siempre.
  {
    const arcSet = L.clientes.filter((c) => !c.isActive && !c.blacklisted && c.balance > 0);
    const vetSet = L.clientes.filter((c) => c.blacklisted && c.balance > 0);
    const sumaArc = arcSet.reduce((t, c) => t + c.balance, 0);
    const sumaVet = vetSet.reduce((t, c) => t + c.balance, 0);
    const hayArc = toks.some((t) => ["archivada", "archivado", "archivadas", "archivados", "archive", "archived"].includes(t));
    const hayVet = toks.some((t) => ["vetado", "vetada", "vetados", "vetadas", "blacklist", "blacklisted"].includes(t)) || hasPhrase(toks, "lista negra");
    const haySuma = toks.includes("suman") || toks.includes("suma") || toks.includes("sum") || toks.includes("juntos") || toks.includes("juntas") || toks.includes("together");
    const hipotetico = toks.includes("contara") || toks.includes("contaran") || toks.includes("contase") || toks.includes("contasen") || toks.includes("deberian") || hasPhrase(toks, "would be") || hasPhrase(toks, "if the");
    if (hayArc && hayVet && (haySuma || hipotetico)) {
      return { familia: "deuda", texto: es
        ? `Los saldos apartados suman ${usd(sumaArc + sumaVet)}: archivados ${usd(sumaArc)} y el vetado ${usd(sumaVet)}. Van declarados aparte: no entran en los ${usd(ev.valor)} de deuda viva.`
        : `The set-aside balances add up to ${usd(sumaArc + sumaVet)}: archived ${usd(sumaArc)} and the blacklisted ${usd(sumaVet)}. They are declared apart: they do not enter the ${usd(ev.valor)} of live debt.` };
    }
    if (hipotetico && (hayArc || hayVet) && (toks.includes("deben") || toks.includes("deberian") || toks.includes("deuda") || toks.includes("debo") || toks.includes("owe") || toks.includes("cuanto") || toks.includes("cuanta"))) {
      const extra = (hayArc ? sumaArc : 0) + (hayVet ? sumaVet : 0);
      const partes: string[] = [es ? `la deuda viva ${usd(ev.valor)}` : `the live debt ${usd(ev.valor)}`];
      if (hayArc) partes.push(es ? `los archivados ${usd(sumaArc)}` : `the archived ${usd(sumaArc)}`);
      if (hayVet) partes.push(es ? `el vetado ${usd(sumaVet)}` : `the blacklisted ${usd(sumaVet)}`);
      return { familia: "deuda", texto: es
        ? `Si contaran, te deberían ${usd(ev.valor + extra)}: ${partes.join(", ")}. Como va el libro, la deuda viva es ${usd(ev.valor)} y lo apartado se declara aparte.`
        : `If they counted, you would be owed ${usd(ev.valor + extra)}: ${partes.join(", ")}. As the book goes, the live debt is ${usd(ev.valor)} and the set-aside is declared apart.` };
    }
  }
  // Las deudas declaradas aparte se responden en su nombre cuando se
  // pregunta por ellas: la archivada y la del vetado nunca entran en la
  // deuda viva, y tampoco se esconden.
  if (toks.some((t) => ["archivada", "archivado", "archivadas", "archivados", "archive", "archived"].includes(t))) {
    const arc = L.clientes.filter((c) => !c.isActive && !c.blacklisted && c.balance > 0);
    if (arc.length === 0) return { familia: "deuda", texto: es ? "Nadie archivado te debe: esa cuenta está en cero." : "No archived client owes you: that count is zero." };
    const lineas = arc.map((c) => `${nombreCorto(c)}: ${usd(c.balance)}`);
    // Preguntado cuánto debe el archivado, se da su cifra sola:
    // el total vivo no es parte de esa respuesta. Preguntado si
    // cuenta dentro del total, el total sí se nombra, porque es
    // lo preguntado.
    if ((toks.includes("cuanto") || toks.includes("cuanta") || hasPhrase(toks, "how much")) &&
        !toks.includes("cuenta") && !toks.includes("count") && !toks.includes("dentro") && !toks.includes("inside") && !toks.includes("total")) {
      return {
        familia: "deuda",
        texto: es ? `La deuda archivada va aparte: ${lineas.join("; ")}.` : `Archived debt is declared apart: ${lineas.join("; ")}.`,
      };
    }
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
  if (hasPhrase(toks, "mas tiempo sin pagar") || hasPhrase(toks, "longest without paying") || hasPhrase(toks, "desde hace mas tiempo") || hasPhrase(toks, "hace mas tiempo") || hasPhrase(toks, "owes me the longest") || hasPhrase(toks, "owed the longest") || hasPhrase(toks, "for the longest")) {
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
  if (hasPhrase(toks, "nunca ha pagado") || hasPhrase(toks, "nunca me ha pagado") || hasPhrase(toks, "ha pagado nunca") || hasPhrase(toks, "no me ha pagado") || hasPhrase(toks, "nunca han pagado") || hasPhrase(toks, "nunca me han pagado") || hasPhrase(toks, "han pagado nunca") || hasPhrase(toks, "no me han pagado") || hasPhrase(toks, "me han pagado nunca") || hasPhrase(toks, "ni un pago") || hasPhrase(toks, "ningun pago") || hasPhrase(toks, "sin haber pagado") || hasPhrase(toks, "no payment noted") || hasPhrase(toks, "never made a payment") || hasPhrase(toks, "never paid") || hasPhrase(toks, "never paid anything")) {
    // Nunca pagó no es solo el deudor sin pago (cacería
    // 3BU): sin pedir deuda, la cuenta es todo activo sin
    // pago anotado y con su ficha sin último pago, con los
    // que además deben distinguidos. Recortarla a los
    // deudores era el corte silencioso.
    const nuncaDeudores = list.filter((c) => !c.lastPaidDate);
    const totalNunca = nuncaDeudores.reduce((t, c) => t + c.balance, 0);
    const lineas = nuncaDeudores.map((c) => es
      ? `${nombreCorto(c)}: debe ${usd(c.balance)} y nunca ha pagado nada (${c.unpaidJobs ?? 0} ${(c.unpaidJobs ?? 0) === 1 ? "trabajo" : "trabajos"} sin pagar).`
      : `${nombreCorto(c)}: owes ${usd(c.balance)} and has never paid anything (${c.unpaidJobs ?? 0} unpaid ${(c.unpaidJobs ?? 0) === 1 ? "job" : "jobs"}).`);
    const pideDeudaN = toks.includes("deudores") || toks.includes("deben") || toks.includes("debe") || toks.includes("debiendo") || toks.includes("deuda") || toks.includes("owe") || toks.includes("owes") || toks.includes("debtors") || toks.includes("debt");
    if (pideDeudaN) {
      if (nuncaDeudores.length === 0) return { familia: "deuda", texto: es ? "Todos los que deben han pagado algo alguna vez." : "Everyone who owes has paid something at some point." };
      return { familia: "deuda", texto: (es
        ? `Son ${nuncaDeudores.length} ${nuncaDeudores.length === 1 ? "deudor" : "deudores"} por ${usd(totalNunca)} sin ningún pago anotado. `
        : `That is ${nuncaDeudores.length} ${nuncaDeudores.length === 1 ? "debtor" : "debtors"} for ${usd(totalNunca)} with no payment noted. `) + lineas.join(" ") };
    }
    const nuncaTodos = activos(L).filter((c) => !c.lastPaidDate);
    if (nuncaTodos.length === 0) return { familia: "deuda", texto: es ? "Todos tus clientes activos han pagado algo alguna vez." : "Every active client of yours has paid something at some point." };
    const sinSaldoN = nuncaTodos.filter((c) => !(c.balance > 0));
    return { familia: "deuda", texto: es
      ? `Nunca han pagado ${nuncaTodos.length} de tus clientes activos, sin ningún pago anotado: ${nuncaTodos.map((c) => c.name).join(", ")}.${nuncaDeudores.length ? ` De ellos deben ${nuncaDeudores.length} por ${usd(totalNunca)}: ${lineas.join(" ")}` : " Ninguno te debe hoy."}${sinSaldoN.length && nuncaDeudores.length ? ` Los otros ${sinSaldoN.length} no deben nada hoy.` : ""}`
      : `${nuncaTodos.length} of your active clients ${nuncaTodos.length === 1 ? "has" : "have"} never paid, with no payment noted: ${nuncaTodos.map((c) => c.name).join(", ")}.${nuncaDeudores.length ? ` Of them, ${nuncaDeudores.length} ${nuncaDeudores.length === 1 ? "owes" : "owe"} ${usd(totalNunca)}: ${lineas.join(" ")}` : " None of them owes you today."}${sinSaldoN.length && nuncaDeudores.length ? ` The other ${sinSaldoN.length} owe nothing today.` : ""}` };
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
  if (hasPhrase(toks, "no me debe") || hasPhrase(toks, "no me deben") || hasPhrase(toks, "no debe nada") || hasPhrase(toks, "no deben nada") ||
      hasPhrase(toks, "doesnt owe") || hasPhrase(toks, "doesn t owe") || hasPhrase(toks, "does not owe") || hasPhrase(toks, "do not owe") ||
      hasPhrase(toks, "don t owe me") || hasPhrase(toks, "owe me nothing") || hasPhrase(toks, "owes me nothing") || hasPhrase(toks, "owes nothing") || hasPhrase(toks, "sin deuda") ||
      hasPhrase(toks, "en cero") || hasPhrase(toks, "sin deber") || hasPhrase(toks, "at zero")) {
    const sinDeuda = L.clientes.filter((c) => c.isActive && !c.blacklisted && !(c.balance > 0));
    if (sinDeuda.length === 0) return { familia: "deuda", texto: es ? "Todos los clientes activos te deben algo." : "Every active client owes you something." };
    const nombres = sinDeuda.map((c) => c.name).join(", ");
    // Preguntado el conteo en su forma negada («¿cuántos
    // no me deben nada?»), el número abre la respuesta:
    // servir la lista de los que SÍ deben era la
    // inversión de la ronda 2 (clase A, negación de
    // conteo). La forma asentada («sin deuda») conserva
    // su texto.
    const esConteoNegado = hasPhrase(toks, "no me deben") || hasPhrase(toks, "no deben nada") || hasPhrase(toks, "don t owe me") || hasPhrase(toks, "do not owe");
    const pideConteo = esConteoNegado && (toks.includes("cuantos") || toks.includes("cuantas") || hasPhrase(toks, "how many"));
    return {
      familia: "deuda",
      texto: es
        ? (pideConteo ? `${sinDeuda.length} ${sinDeuda.length === 1 ? "cliente no te debe" : "clientes no te deben"} nada: ${nombres}.` : `No te debe nada: ${nombres}. Ninguno de ellos tiene saldo.`)
        : (pideConteo ? `${sinDeuda.length} ${sinDeuda.length === 1 ? "client owes" : "clients owe"} you nothing: ${nombres}.` : `They owe you nothing: ${nombres}. None of them carries a balance.`),
    };
  }
  // L09 · saldos: el saldo como cantidad — los apartados
  // sumados, el promedio por deudor, el saldo más viejo, el
  // umbral, la deuda medida en cortes, lo más de un solo
  // cliente, la suma de los más grandes y el total si todos
  // pagaran. Cada forma con su reparto nombrado.
  if (toks.includes("apartados") || toks.includes("apartadas") || toks.includes("apartado") || toks.includes("aparte") || toks.includes("apart") || toks.includes("escritos") || toks.includes("written") || hasPhrase(toks, "set aside") || hasPhrase(toks, "written off")) {
    const ap = L.clientes.filter((c) => (!c.isActive || c.blacklisted) && c.balance > 0);
    const sumaAp = ap.reduce((t, c) => t + c.balance, 0);
    return { familia: "deuda", texto: ap.length
      ? (es ? `En saldos apartados hay ${usd(sumaAp)}: ${ap.map((c) => `${nombreCorto(c)}: ${usd(c.balance)}`).join("; ")}. Van declarados aparte: no entran en los ${usd(ev.valor)} de deuda viva.` : `Set aside in balances there are ${usd(sumaAp)}: ${ap.map((c) => `${nombreCorto(c)}: ${usd(c.balance)}`).join("; ")}. They are declared apart: they do not enter the ${usd(ev.valor)} of live debt.`)
      : (es ? "No hay saldos apartados: esa cuenta está en cero." : "There are no set-aside balances: that count is zero.") };
  }
  if ((toks.includes("promedio") || toks.includes("average")) && list.length) {
    return { familia: "deuda", texto: es
      ? `Cada deudor te debe ${usd2(ev.valor / ev.conteo)} en promedio: son ${usd(ev.valor)} entre ${ev.conteo} ${ev.conteo === 1 ? "deudor" : "deudores"}.`
      : `Each debtor owes you ${usd2(ev.valor / ev.conteo)} on average: ${usd(ev.valor)} across ${ev.conteo} ${ev.conteo === 1 ? "debtor" : "debtors"}.` };
  }
  if ((toks.includes("viejo") || toks.includes("vieja") || toks.includes("antiguo") || toks.includes("antigua") || toks.includes("oldest")) && (toks.includes("saldo") || toks.includes("balance") || toks.includes("deuda") || toks.includes("debt"))) {
    const conDesde = list.filter((c) => c.unpaidSince).sort((a, b) => (a.unpaidSince! < b.unpaidSince! ? -1 : 1));
    const c = conDesde[0];
    if (c) return { familia: "deuda", texto: es
      ? `El saldo más viejo es el de ${nombreCorto(c)}: ${usd(c.balance)} desde el ${fecha(c.unpaidSince!, lang)} (${diasEntre(c.unpaidSince!, L.hoy)} días).`
      : `The oldest balance is ${nombreCorto(c)}'s: ${usd(c.balance)} since ${fecha(c.unpaidSince!, lang)} (${diasEntre(c.unpaidSince!, L.hoy)} days).` };
  }
  const cifraTok = toks.find((t) => /^\d+$/.test(t) && Number(t) >= 20);
  if (cifraTok && (toks.includes("mas") || toks.includes("more") || toks.includes("pasan") || toks.includes("over")) && (toks.includes("debe") || toks.includes("deben") || toks.includes("deudores") || toks.includes("deudor") || toks.includes("owe") || toks.includes("owes") || toks.includes("deuda") || toks.includes("debtors"))) {
    const n = Number(cifraTok);
    // El umbral declara su dominio (cacería extrema, clase
    // F): «entre todos», «en total» pregunta por el total, y
    // su respuesta es un veredicto sobre el total, no la
    // lectura por cliente.
    const oMas = hasPhrase(toks, "o mas") || hasPhrase(toks, "or more") || toks.includes("al") && toks.includes("menos") || hasPhrase(toks, "at least");
    if (toks.includes("total") || hasPhrase(toks, "entre todos") || hasPhrase(toks, "in total") || toks.includes("altogether") || toks.includes("sumados") || toks.includes("juntos") || toks.includes("juntas")) {
      const pasa = oMas ? ev.valor >= n : ev.valor > n;
      // El fragmento tras la cifra servida afirma solo la
      // distancia al umbral: una forma anterior pegaba el
      // umbral mismo como si fuera la cifra («que es $27»),
      // y la respuesta se contradecía (ronda 2).
      return { familia: "deuda", texto: es
        ? (pasa ? `Sí: entre todos te deben ${usd(ev.valor)}, por encima de ${usd(n)} por ${usd(ev.valor - n)}.` : `No: entre todos te deben ${usd(ev.valor)}, que no pasa de ${usd(n)}.`)
        : (pasa ? `Yes: altogether you are owed ${usd(ev.valor)}, above ${usd(n)} by ${usd(ev.valor - n)}.` : `No: altogether you are owed ${usd(ev.valor)}, which does not pass ${usd(n)}.`) };
    }
    // «$50 o más» incluye el igual, siempre.
    const pasan = list.filter((c) => (oMas ? c.balance >= n : c.balance > n));
    return { familia: "deuda", texto: pasan.length
      ? (es ? `${oMas ? `${usd(n)} o más` : `Más de ${usd(n)}`} te ${pasan.length === 1 ? "debe uno solo" : `deben ${pasan.length}`}: ${pasan.map((c) => `${nombreCorto(c)}: ${usd(c.balance)}`).join("; ")}.` : `${oMas ? `${usd(n)} or more` : `More than ${usd(n)}`} is owed by ${pasan.length === 1 ? "one only" : `${pasan.length}`}: ${pasan.map((c) => `${nombreCorto(c)}: ${usd(c.balance)}`).join("; ")}.`)
      : (es ? `Nadie te debe ${oMas ? `${usd(n)} o más` : `más de ${usd(n)}`}: lo más que te debe un solo cliente es ${usd(Math.max(0, ...list.map((c) => c.balance)))}.` : `No one owes you ${oMas ? `${usd(n)} or more` : `more than ${usd(n)}`}: the most a single client owes you is ${usd(Math.max(0, ...list.map((c) => c.balance)))}.`) };
  }
  // El umbral por abajo (cacería 3AY): «los de
  // menos de $100» por su saldo, con «bajo» y
  // «under» por su señal; la banda de precio
  // lo leía como precio.
  if (cifraTok && (toks.includes("menos") || toks.includes("bajo") || toks.includes("under") || toks.includes("less")) && (toks.includes("debe") || toks.includes("deben") || toks.includes("deudores") || toks.includes("deudor") || toks.includes("owe") || toks.includes("owes") || toks.includes("deuda") || toks.includes("debtors")) &&
      (toks.includes("cuantos") || toks.includes("cuantas") || toks.includes("conteo") || toks.includes("cuenta") || hasPhrase(toks, "how many") || toks.includes("deudores") || toks.includes("deudor") || toks.includes("debtors"))) {
    const nB = Number(cifraTok);
    const bajoN = list.filter((c) => c.balance > 0 && c.balance < nB);
    return { familia: "deuda", texto: bajoN.length
      ? (es ? `Menos de ${usd(nB)} te ${bajoN.length === 1 ? "debe uno solo" : `deben ${bajoN.length}`}: ${bajoN.map((c) => `${nombreCorto(c)}: ${usd(c.balance)}`).join("; ")}.` : `Less than ${usd(nB)} is owed by ${bajoN.length === 1 ? "one only" : `${bajoN.length}`}: ${bajoN.map((c) => `${nombreCorto(c)}: ${usd(c.balance)}`).join("; ")}.`)
      : (es ? `Nadie te debe menos de ${usd(nB)}: lo menos que te debe un solo cliente es ${usd(Math.min(...list.map((c) => c.balance)))}.` : `No one owes you less than ${usd(nB)}: the least a single client owes you is ${usd(Math.min(...list.map((c) => c.balance)))}.`) };
  }
  if ((toks.includes("corte") || toks.includes("cortes") || toks.includes("cut") || toks.includes("cuts")) && (toks.includes("debe") || toks.includes("deben") || toks.includes("owe") || toks.includes("owes"))) {
    const exacto = toks.includes("exactamente") || toks.includes("exactly") || toks.includes("just");
    const masDeUno = hasPhrase(toks, "mas de un") || hasPhrase(toks, "more than one");
    if (exacto || masDeUno) {
      const sel = list.filter((c) => (exacto ? (c.unpaidJobs ?? 0) === 1 : (c.unpaidJobs ?? 0) > 1));
      return { familia: "deuda", texto: sel.length
        ? (es ? `${exacto ? "Exactamente un corte te debe" : "Más de un corte te deben"}: ${sel.map((c) => `${nombreCorto(c)} (${c.unpaidJobs} ${c.unpaidJobs === 1 ? "trabajo" : "trabajos"} sin pagar, ${usd(c.balance)})`).join("; ")}.` : `${exacto ? "Exactly one cut is owed by" : "More than one cut is owed by"}: ${sel.map((c) => `${nombreCorto(c)} (${c.unpaidJobs} unpaid ${c.unpaidJobs === 1 ? "job" : "jobs"}, ${usd(c.balance)})`).join("; ")}.`)
        : (es ? (exacto ? "Nadie te debe exactamente un corte." : "Nadie te debe más de un corte.") : (exacto ? "No one owes you exactly one cut." : "No one owes you more than one cut.")) };
    }
  }
  if ((hasPhrase(toks, "lo mas que") || hasPhrase(toks, "the most") || toks.includes("single") || hasPhrase(toks, "un solo")) && (toks.includes("debe") || toks.includes("owes") || toks.includes("owe")) && !toks.includes("segundo") && !toks.includes("second")) {
    const top = [...list].sort((a, b) => b.balance - a.balance)[0];
    if (top) {
      const desde = top.unpaidSince ? (es ? `, desde el ${fecha(top.unpaidSince, lang)}` : `, since ${fecha(top.unpaidSince, lang)}`) : "";
      return { familia: "deuda", texto: es
        ? `Lo más que te debe un solo cliente es ${usd(top.balance)}: ${nombreCorto(top)}${desde}.`
        : `The most a single client owes you is ${usd(top.balance)}: ${nombreCorto(top)}${desde}.` };
    }
  }
  if ((toks.includes("suman") || toks.includes("suma") || toks.includes("sum") || hasPhrase(toks, "add up")) && (toks.includes("grandes") || toks.includes("biggest") || toks.includes("largest") || toks.includes("mayores"))) {
    const nTok = toks.includes("tres") || toks.includes("three") ? 3 : 2;
    const tops = [...list].sort((a, b) => b.balance - a.balance).slice(0, nTok);
    const suma = tops.reduce((t, c) => t + c.balance, 0);
    return { familia: "deuda", texto: es
      ? `Los ${nTok} saldos más grandes suman ${usd(suma)}: ${tops.map((c) => `${nombreCorto(c)}: ${usd(c.balance)}`).join("; ")}.`
      : `The ${nTok} largest balances add up to ${usd(suma)}: ${tops.map((c) => `${nombreCorto(c)}: ${usd(c.balance)}`).join("; ")}.` };
  }
  if ((hasPhrase(toks, "si todos") || hasPhrase(toks, "if everyone") || hasPhrase(toks, "if they all") || hasPhrase(toks, "si me pagaran")) && (toks.includes("pagaran") || toks.includes("paid")) &&
      !toks.includes("adelantarian") && !toks.includes("adelantaran") && !toks.includes("adelantado") && !toks.includes("adelanto") && !toks.includes("ahead") && !hasPhrase(toks, "pagaran antes") && !hasPhrase(toks, "paid ahead") && !hasPhrase(toks, "paid early")) {
    const lineasT = [...list].sort((a, b) => b.balance - a.balance).map((c) => `${nombreCorto(c)}: ${usd(c.balance)}`).join("; ");
    return { familia: "deuda", texto: es
      ? `Si todos pagaran, entrarían ${usd(ev.valor)}: ${lineasT}. Es la deuda viva de hoy, no una promesa de fecha.`
      : `If everyone paid, ${usd(ev.valor)} would come in: ${lineasT}. That is today's live debt, not a promised date.` };
  }
  // La existencia con cifra («¿alguien me debe ochenta?»,
  // «¿alguien me debe cincuenta dólares?»): la pregunta
  // pide un veredicto sobre esa cifra, no la lista entera
  // (cacería 3H, clase L). La cifra viene en dígitos o en
  // palabras; el saldo que la cumple se nombra, y si
  // ninguno la cumple exacto se declara con los saldos
  // que sí hay. Con «más de» manda el brazo del umbral.
  {
    const NUMPAL: Record<string, number> = {
      diez: 10, once: 11, doce: 12, trece: 13, catorce: 14, quince: 15, veinte: 20, treinta: 30, cuarenta: 40,
      cincuenta: 50, sesenta: 60, setenta: 70, ochenta: 80, noventa: 90, cien: 100, ciento: 100,
      doscientos: 200, trescientos: 300, cuatrocientos: 400, quinientos: 500, seiscientos: 600,
      setecientos: 700, ochocientos: 800, novecientos: 900, mil: 1000,
      ten: 10, twenty: 20, thirty: 30, forty: 40, fifty: 50, sixty: 60, seventy: 70, eighty: 80, ninety: 90, hundred: 100,
    };
    const cifraEx = toks.find((t) => /^\d+$/.test(t) && Number(t) >= 10) ?? toks.find((t) => NUMPAL[t] !== undefined);
    const nEx = cifraEx === undefined ? null : (/^\d+$/.test(cifraEx) ? Number(cifraEx) : NUMPAL[cifraEx]);
    // Pegada a un verbo de pago, la cifra es el precio
    // del grupo, no un saldo: «¿quiénes de los que
    // pagan $100 me deben?» recorta por precio en la
    // capa de restricción, no por saldo exacto.
    const prevEx = cifraEx === undefined ? undefined : toks[toks.indexOf(cifraEx) - 1];
    const cifraEsPrecio = prevEx === "pagan" || prevEx === "paga" || prevEx === "pays" || prevEx === "pay" || prevEx === "paying";
    // Pegada a «cada», la cifra es el ritmo del
    // grupo, no un saldo (cacería 3AR/3AS: «¿de
    // cada 14, deben quiénes?» se leía «exactamente
    // $14»); su lectura vive en el filtro por ritmo.
    const cifraEsRitmo = prevEx === "cada" || prevEx === "every";
    if (nEx !== null && !cifraEsPrecio && !cifraEsRitmo && list.length > 0 && (toks.includes("alguien") || toks.includes("anyone") || toks.includes("anybody") || toks.includes("nadie") || toks.includes("nobody") || toks.includes("quien") || toks.includes("quienes") || toks.includes("who")) &&
        (toks.includes("debe") || toks.includes("deben") || toks.includes("deve") || toks.includes("owe") || toks.includes("owes")) &&
        !toks.includes("mas") && !toks.includes("more") && !toks.includes("menos") && !toks.includes("cuantos") && !toks.includes("cuantas") && !hasPhrase(toks, "how many")) {
      const exactos = list.filter((c) => c.balance === nEx);
      if (exactos.length > 0) {
        const nombres = exactos.map((c) => nombreCorto(c)).join("; ");
        return { familia: "deuda", texto: es
          ? `Sí: ${nombres} te ${exactos.length === 1 ? "debe" : "deben"} ${usd(nEx)}.`
          : `Yes: ${nombres} ${exactos.length === 1 ? "owes" : "owe"} you ${usd(nEx)}.` };
      }
      const saldos = [...list].sort((a, b) => b.balance - a.balance).map((c) => `${nombreCorto(c)}: ${usd(c.balance)}`).join("; ");
      return { familia: "deuda", texto: es
        ? `Nadie te debe exactamente ${usd(nEx)}: los saldos vivos son ${saldos}.`
        : `No one owes you exactly ${usd(nEx)}: the live balances are ${saldos}.` };
    }
  }
  // La restricción (cacería 2, clase 1, la mayor de la
  // cadena): la pregunta recorta el conjunto de deudores
  // por estado (pausados, de temporada, regulares, de una
  // vez), por tramo de tardanza (más de un mes, más de dos
  // meses, menos de dos semanas, la fresca, 3 o más
  // trabajos sin pagar, el que entró a deber este mes) o
  // por los dos, y la respuesta se compone sobre el
  // conjunto recortado, nombrando el recorte. Sin esta
  // capa, todo recorte caía a la lista total: la deuda de
  // los pausados ($200 entre 3) se servía como los $2.805
  // enteros, y el tramo de más de un mes ($1.539) igual.
  {
    const diasDe = (c: ClientRow) => (c.unpaidSince ? diasEntre(c.unpaidSince, L.hoy) : null);
    let base: ClientRow[] | null = null;
    const nomRecorte: string[] = [];
    const aplicar = (f: (c: ClientRow) => boolean, nom: string) => {
      base = (base ?? list).filter(f);
      nomRecorte.push(nom);
    };
    // La lectura va por función: las asignaciones dentro
    // de «aplicar» no las sigue el análisis de tipos, y la
    // variable leída en directo se estrecha a «never».
    const leerBase = (): ClientRow[] | null => base;
    if (toks.includes("pausados") || toks.includes("pausado") || toks.includes("pausadas") || toks.includes("pausada") || toks.includes("paused")) {
      aplicar((c) => c.servicePaused, es ? "pausados" : "paused clients");
    }
    if (hasPhrase(toks, "de temporada") || toks.includes("temporada") || toks.includes("seasonal")) {
      aplicar((c) => c.seasonStart != null, es ? "de temporada" : "seasonal clients");
    }
    if (toks.includes("regulares") || toks.includes("regulars") || toks.includes("regular") || toks.includes("fijos") || toks.includes("fijo")) {
      aplicar((c) => c.kind === "regular", es ? "regulares" : "regular clients");
    }
    if (hasPhrase(toks, "de una vez") || hasPhrase(toks, "one time")) {
      aplicar((c) => c.kind === "one_time", es ? "de una vez" : "one-time clients");
    }
    // La palabra suelta «únicos» nombra la misma clase
    // (cacería 3AP): sin este filtro, seis de ocho
    // formas servían la lista entera de deudores.
    else if (toks.includes("unico") || toks.includes("unicos")) {
      aplicar((c) => c.kind === "one_time", es ? "únicos" : "one-time clients");
    }
    if (hasPhrase(toks, "mas de un mes") || hasPhrase(toks, "more than a month") || hasPhrase(toks, "over a month")) {
      aplicar((c) => { const d = diasDe(c); return d !== null && d >= 31; }, es ? "con más de un mes debiendo" : "clients owing for more than a month");
    }
    if (hasPhrase(toks, "mas de dos meses") || hasPhrase(toks, "more than two months") || hasPhrase(toks, "over two months")) {
      aplicar((c) => { const d = diasDe(c); return d !== null && d >= 61; }, es ? "con más de dos meses debiendo" : "clients owing for more than two months");
    }
    if (hasPhrase(toks, "a punto de cumplir dos meses") || hasPhrase(toks, "casi dos meses") || hasPhrase(toks, "about to reach two months") || hasPhrase(toks, "almost two months") || hasPhrase(toks, "about to hit two months")) {
      aplicar((c) => { const d = diasDe(c); return d !== null && d >= 45 && d <= 60; }, es ? "a punto de cumplir dos meses debiendo" : "clients about to reach two months owing");
    }
    if (hasPhrase(toks, "menos de dos semanas") || hasPhrase(toks, "less than two weeks") || hasPhrase(toks, "under two weeks")) {
      aplicar((c) => { const d = diasDe(c); return d !== null && d <= 14; }, es ? "con menos de dos semanas debiendo" : "clients owing for less than two weeks");
    }
    if (toks.includes("fresca") || toks.includes("frescas") || toks.includes("fresh")) {
      aplicar((c) => { const d = diasDe(c); return d !== null && d <= 14; }, es ? "de la deuda fresca" : "clients with fresh debt");
    }
    if ((hasPhrase(toks, "tres o mas") || hasPhrase(toks, "3 o mas") || hasPhrase(toks, "three or more")) && (toks.includes("trabajos") || toks.includes("jobs"))) {
      aplicar((c) => (c.unpaidJobs ?? 0) >= 3, es ? "con 3 o más trabajos sin pagar" : "clients with 3 or more unpaid jobs");
    }
    if ((toks.includes("entro") || toks.includes("entraron") || toks.includes("empezo") || toks.includes("empezaron") || toks.includes("started") || toks.includes("began")) &&
        (hasPhrase(toks, "este mes") || hasPhrase(toks, "this month")) && (toks.includes("deber") || toks.includes("debiendo") || toks.includes("owe") || toks.includes("owing"))) {
      const ym = L.hoy.slice(0, 7);
      aplicar((c) => !!c.unpaidSince && c.unpaidSince.startsWith(ym), es ? "que entraron a deber este mes" : "clients who started owing this month");
    }
    // El nacimiento por la semana y por el día
    // (cacería 3V): «los de esta semana» y «los de
    // ayer» recortan por el día en que la deuda
    // nació, como el de este mes de arriba; servir
    // el total por esas formas era la clase.
    if (hasPhrase(toks, "esta semana") || hasPhrase(toks, "this week")) {
      const lunesS = lunesDeISO(L.hoy);
      const domingoS = menosDiasISO(lunesS, -6);
      aplicar((c) => !!c.unpaidSince && c.unpaidSince >= lunesS && c.unpaidSince <= domingoS, es ? "que entraron a deber esta semana" : "clients who started owing this week");
    }
    {
      const idxAyer = toks.indexOf("ayer") >= 0 ? toks.indexOf("ayer") : toks.indexOf("yesterday");
      if (idxAyer > 0 && (toks[idxAyer - 1] === "de" || toks[idxAyer - 1] === "from")) {
        const ayerISO = menosDiasISO(L.hoy, 1);
        aplicar((c) => c.unpaidSince === ayerISO, es ? "que entraron a deber ayer" : "clients who started owing yesterday");
      }
      if ((hasPhrase(toks, "de hoy") || hasPhrase(toks, "from today")) && (toks.includes("quien") || toks.includes("quienes") || toks.includes("who"))) {
        aplicar((c) => c.unpaidSince === L.hoy, es ? "que entraron a deber hoy" : "clients who started owing today");
      }
    }
    // El recorte por ritmo y por banda de precio
    // (cacería 3, clase 3): «los de cada 7 días» y
    // «los que cobran entre 40 y 60» recortan la
    // deuda por el ritmo y por el precio del corte,
    // no por el saldo; la lectura por saldo («los de
    // 45 o más» por lo que deben) queda donde estaba.
    {
      const idxCada = toks.findIndex((t) => t === "cada" || t === "every");
      const numTras = idxCada >= 0 ? toks.slice(idxCada + 1).find((t) => /^\d+$/.test(t)) : undefined;
      const numAntes = idxCada > 0 ? toks.slice(0, idxCada).find((t) => /^\d+$/.test(t)) : undefined;
      const nRitmo = numTras ?? numAntes;
      if (nRitmo !== undefined && (numTras !== undefined || toks.includes("dias") || toks.includes("days") || toks.includes("dia") || toks.includes("day"))) {
        const n = Number(nRitmo);
        aplicar((c) => c.frequencyDays === n, es ? `de cada ${n} días` : `on a ${n}-day rhythm`);
      }
      // El ritmo en palabras (cacería 3AR/3AS): la
      // deuda de los quincenales, de los de cada dos
      // semanas y de los de un ciclo de N días vive
      // en este mismo filtro; sin él contestaba la
      // lista entera o el censo del ritmo.
      if (leerBase() === null) {
        if (toks.includes("quincenales") || toks.includes("quincenal") || toks.includes("biweekly") || hasPhrase(toks, "cada dos semanas") || hasPhrase(toks, "every two weeks")) {
          aplicar((c) => c.frequencyDays === 14, es ? "de cada 14 días" : "on a 14-day rhythm");
        } else if (hasPhrase(toks, "cada tres semanas") || hasPhrase(toks, "every three weeks")) {
          aplicar((c) => c.frequencyDays === 21, es ? "de cada 21 días" : "on a 21-day rhythm");
        } else if (toks.includes("cycle") || toks.includes("ciclo")) {
          const nC = toks.find((t) => /^\d+$/.test(t));
          if (nC !== undefined) aplicar((c) => c.frequencyDays === Number(nC), es ? `de cada ${nC} días` : `on a ${nC}-day rhythm`);
        }
      }
      const iEntre = toks.findIndex((t) => t === "entre" || t === "between");
      if (iEntre >= 0) {
        const nums = toks.slice(iEntre + 1).filter((t) => /^\d+$/.test(t)).map(Number);
        if (nums.length >= 2) aplicar((c) => c.pricePerCut >= nums[0] && c.pricePerCut <= nums[1], es ? `que cobran entre ${nums[0]} y ${nums[1]}` : `charging between ${nums[0]} and ${nums[1]}`);
      }
      if (toks.includes("menos") || toks.includes("less")) {
        const iM = toks.findIndex((t) => t === "menos" || t === "less");
        // El saldo manda solo pegado al verbo: «deben
        // menos de» es deuda por monto; «los de menos
        // de» es el grupo por su precio.
        const pegadoAlVerbo = toks[iM - 1] === "deben" || toks[iM - 1] === "debe" || toks[iM - 1] === "owe";
        const nM = pegadoAlVerbo ? undefined : toks.slice(iM + 1).find((t) => /^\d+$/.test(t));
        if (nM !== undefined && !hasPhrase(toks, "menos de dos semanas")) aplicar((c) => c.pricePerCut < Number(nM), es ? `que cobran menos de ${nM}` : `charging less than ${nM}`);
      }
      // La igualdad de precio (cacería 3AC/3AG): «los
      // que pagan $100» y «los de $100» recortan la
      // deuda por el precio exacto de la tarjeta; sin
      // comparación ni ritmo en la forma, y con la
      // cifra libre de la lectura por saldo (pegada al
      // verbo de deuda, la cifra es saldo, no precio).
      if (!toks.includes("menos") && !toks.includes("less") && !toks.includes("mas") && !toks.includes("more") &&
          !toks.includes("entre") && !toks.includes("between") && !toks.includes("cada") && !toks.includes("every") &&
          !toks.includes("pasan") && !toks.includes("pasa") && !toks.includes("superan") && !toks.includes("over")) {
        const iNum = toks.findIndex((t) => /^\d+$/.test(t) && Number(t) >= 10);
        if (iNum >= 0) {
          const prevN = toks[iNum - 1];
          const senalPrecio = toks.includes("pagan") || toks.includes("paga") || toks.includes("pays") || toks.includes("pay") || toks.includes("paying") ||
            prevN === "de" || prevN === "of" || prevN === "los" || prevN === "las" || prevN === "the";
          const pegadaDeuda = prevN === "debe" || prevN === "deben" || prevN === "owe" || prevN === "owes";
          if (senalPrecio && !pegadaDeuda) {
            const nEq = Number(toks[iNum]);
            aplicar((c) => c.pricePerCut === nEq, es ? `que pagan ${nEq}` : `paying ${nEq}`);
          }
        }
      }
    }
    // El resumen por tramo («¿qué tramo tiene más?»):
    // los cuatro tramos se componen y se nombra el mayor,
    // por plata o por cabezas según lo pedido.
    if ((toks.includes("tramo") || toks.includes("bracket")) && (toks.includes("mas") || toks.includes("most")) && leerBase() === null) {
      const tramos: { nom: string; xs: ClientRow[] }[] = [
        { nom: es ? "de 0 a 14 días" : "0 to 14 days", xs: list.filter((c) => { const d = diasDe(c); return d !== null && d <= 14; }) },
        { nom: es ? "de 15 a 30 días" : "15 to 30 days", xs: list.filter((c) => { const d = diasDe(c); return d !== null && d >= 15 && d <= 30; }) },
        { nom: es ? "de 31 a 60 días" : "31 to 60 days", xs: list.filter((c) => { const d = diasDe(c); return d !== null && d >= 31 && d <= 60; }) },
        { nom: es ? "de más de 60 días" : "over 60 days", xs: list.filter((c) => { const d = diasDe(c); return d !== null && d >= 61; }) },
      ];
      const porPlata = toks.includes("deuda") || toks.includes("debt") || toks.includes("suma") || toks.includes("sum") || toks.includes("dinero") || toks.includes("money");
      const medida = (t: { xs: ClientRow[] }) => (porPlata ? t.xs.reduce((s, c) => s + c.balance, 0) : t.xs.length);
      const mayor = [...tramos].sort((a, b) => medida(b) - medida(a))[0];
      if (mayor && medida(mayor) > 0) {
        const detalle = tramos.map((t) => `${t.nom}: ${usd(t.xs.reduce((s, c) => s + c.balance, 0))} entre ${t.xs.length}`).join("; ");
        return { familia: "deuda", texto: es
          ? `El tramo con más ${porPlata ? "deuda" : "clientes"} es el ${mayor.nom}: ${usd(mayor.xs.reduce((s, c) => s + c.balance, 0))} entre ${mayor.xs.length} ${mayor.xs.length === 1 ? "cliente" : "clientes"}. Por tramo: ${detalle}.`
          : `The bracket with the most ${porPlata ? "debt" : "clients"} is ${mayor.nom}: ${usd(mayor.xs.reduce((s, c) => s + c.balance, 0))} across ${mayor.xs.length} ${mayor.xs.length === 1 ? "client" : "clients"}. By bracket: ${detalle}.` };
      }
    }
    // La duración del que más lleva, sin la frase exacta
    // del brazo de arriba: «¿cuánto tiempo lleva sin
    // pagar el que más lleva?» pide el tiempo, no la lista.
    if (leerBase() === null && (hasPhrase(toks, "cuanto tiempo") || hasPhrase(toks, "how long")) && (toks.includes("mas") || toks.includes("most")) && (hasPhrase(toks, "sin pagar") || toks.includes("owing") || toks.includes("deb") || toks.includes("debiendo"))) {
      const conDesde = list.filter((c) => c.unpaidSince).sort((a, b) => (a.unpaidSince! < b.unpaidSince! ? -1 : 1));
      const c = conDesde[0];
      if (c) {
        const dias = diasEntre(c.unpaidSince!, L.hoy);
        return { familia: "deuda", texto: es
          ? `El que más lleva sin pagar es ${nombreCorto(c)}: lleva ${dias} días, desde el ${fecha(c.unpaidSince!, lang)}; debe ${usd(c.balance)}.`
          : `The one who has gone the longest without paying is ${nombreCorto(c)}: ${dias} days, since ${fecha(c.unpaidSince!, lang)}; ${usd(c.balance)} owed.` };
      }
    }
    const baseFinal = leerBase();
    if (baseFinal !== null) {
      const sel = baseFinal;
      const nom = nomRecorte.join(es ? " y " : " and ");
      if (sel.length === 0) {
        return { familia: "deuda", texto: es
          ? `En ese grupo (${nom}) no te debe nadie: la cuenta está en cero.`
          : `In that group (${nom}) no one owes you: the count is at zero.` };
      }
      const suma = sel.reduce((t, c) => t + c.balance, 0);
      const lineas = [...sel].sort((a, b) => b.balance - a.balance).map((c) => {
        const desde = c.unpaidSince ? (es ? `, desde el ${fecha(c.unpaidSince, lang)}` : `, since ${fecha(c.unpaidSince, lang)}`) : "";
        return `${nombreCorto(c)}: ${usd(c.balance)}${desde}`;
      });
      const pideConteo = toks.includes("cuantos") || toks.includes("cuantas") || hasPhrase(toks, "how many");
      const pideSuma = toks.includes("cuanto") || toks.includes("cuanta") || hasPhrase(toks, "how much") || toks.includes("suma") || toks.includes("suman") || toks.includes("sum");
      if (pideConteo && !pideSuma) {
        return { familia: "deuda", texto: es
          ? `Te deben ${sel.length} ${sel.length === 1 ? "cliente" : "clientes"} ${nom}: ${lineas.join("; ")}. En total, ${usd(suma)}.`
          : `${sel.length} ${sel.length === 1 ? "client" : "clients"} ${nom} owe you: ${lineas.join("; ")}. In total, ${usd(suma)}.` };
      }
      return { familia: "deuda", texto: es
        ? `Los ${nom} te deben ${usd(suma)}${sel.length > 1 ? ` entre ${sel.length}` : ""}: ${lineas.join("; ")}.`
        : `The ${nom} owe you ${usd(suma)}${sel.length > 1 ? ` across ${sel.length}` : ""}: ${lineas.join("; ")}.` };
    }
  }
  // El «desde <mes>» filtra la lista por el nacimiento
  // de la deuda (anexo E2 de la cacería de 3 horas, en
  // disputa y fallado por el canon): «¿cuánto me deben
  // desde diciembre?» servía la lista entera, con la
  // deuda nacida en noviembre dentro y su fecha visible.
  // La cerca: «desde hace» no es este filtro (es el
  // brazo del que lleva más tiempo, arriba), y sin mes
  // nombrado tras el «desde» no hay filtro. El mes se
  // resuelve por la regla del mes nombrado.
  {
    const idxDesde = toks.findIndex((t) => t === "desde" || t === "since");
    if (idxDesde >= 0 && toks[idxDesde + 1] !== "hace") {
      const MES_ANY: Record<string, number> = { ...MES_TOK };
      MESES_ES.forEach((n, i) => { MES_ANY[norm(n)] = i; });
      MESES_EN.forEach((n, i) => { MES_ANY[n.toLowerCase()] = i; });
      const idxMesD = toks.slice(idxDesde + 1, idxDesde + 4).findIndex((t) => MES_ANY[t] !== undefined);
      const mesTok = idxMesD >= 0 ? toks[idxDesde + 1 + idxMesD] : undefined;
      if (mesTok !== undefined) {
        const m = MES_ANY[mesTok];
        const hoyY = Number(L.hoy.slice(0, 4));
        const hoyM = Number(L.hoy.slice(5, 7));
        const diff = (hoyM - (m + 1) + 12) % 12;
        const anio = diff <= 6 ? hoyY - (m + 1 > hoyM ? 1 : 0) : hoyY + (m + 1 < hoyM ? 1 : 0);
        const corte = `${anio}-${String(m + 1).padStart(2, "0")}-01`;
        // «Desde antes de <mes>» lee la ventana
        // contraria: lo nacido antes de ese mes
        // (cacería 3V; servir el «desde» por el
        // «antes» era la clase).
        const esAntes = toks.slice(idxDesde + 1, idxDesde + 1 + idxMesD).some((t) => t === "antes" || t === "before");
        const filtrados = list.filter((c) => c.unpaidSince && (esAntes ? c.unpaidSince < corte : c.unpaidSince >= corte));
        const nombreMes = es ? MESES_ES[m] : MESES_EN[m];
        if (filtrados.length === 0) {
          return { familia: "deuda", texto: esAntes
            ? (es ? `Antes de ${nombreMes} no te debe nadie: las deudas vivas nacieron en ese mes o después.` : `No one has owed you from before ${nombreMes}: the live debts started that month or later.`)
            : (es
              ? `Desde ${nombreMes} no te debe nadie: las deudas vivas nacieron antes de ese mes.`
              : `No one has owed you since ${nombreMes}: the live debts started before that month.`) };
        }
        const sumaF = filtrados.reduce((t, c) => t + c.balance, 0);
        const lineasF = [...filtrados].sort((a, b) => b.balance - a.balance).map((c) => {
          const desde = c.unpaidSince ? (es ? `, desde el ${fecha(c.unpaidSince, lang)}` : `, since ${fecha(c.unpaidSince, lang)}`) : "";
          return `${nombreCorto(c)}: ${usd(c.balance)}${desde}`;
        });
        return { familia: "deuda", texto: (esAntes
          ? (es
            ? `De antes de ${nombreMes} te deben ${usd(sumaF)} entre ${filtrados.length} ${filtrados.length === 1 ? "cliente" : "clientes"}: `
            : `From before ${nombreMes} you are owed ${usd(sumaF)} across ${filtrados.length} ${filtrados.length === 1 ? "client" : "clients"}: `)
          : (es
            ? `Desde ${nombreMes} te deben ${usd(sumaF)} entre ${filtrados.length} ${filtrados.length === 1 ? "cliente" : "clientes"}: `
            : `Since ${nombreMes} you are owed ${usd(sumaF)} across ${filtrados.length} ${filtrados.length === 1 ? "client" : "clients"}: `)) + lineasF.join("; ") + "." };
      }
    }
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
    // La propina se lee de la lista de pagos del año, donde
    // viene anotada junto a su pago: así cada ventana (también
    // el año) suma lo suyo, y el quién de la mayor se nombra
    // (cacería 2, clase 4: el año se declaraba en cero contra
    // el propio libro y la mayor repetía el total sin nombre).
    const dowT = dowDe(L.hoy);
    const lunesT = (delta: number) => {
      const d = new Date(L.hoy + "T12:00:00Z");
      d.setUTCDate(d.getUTCDate() - ((dowT + 6) % 7) + delta);
      return d.toISOString().slice(0, 10);
    };
    const rangoT: [string, string] =
      v === "hoy" ? [L.hoy, L.hoy]
      : v === "semana" ? [lunesT(0), L.hoy]
      : v === "pasada" ? [lunesT(-7), lunesT(-1)]
      : v === "ano" ? [`${L.hoy.slice(0, 5)}01-01`, L.hoy]
      : [`${L.hoy.slice(0, 8)}01`, L.hoy];
    const conPropina = L.pagos.filter((p) => (p.clase === "paid" || p.clase === "prepaid") && p.propina > 0 && p.fecha >= rangoT[0] && p.fecha <= rangoT[1]);
    const monto = conPropina.reduce((s, p) => s + p.propina, 0);
    // El conteo de pagos con propina (cacería
    // 3AY): preguntado cuántos entraron, se
    // cuentan, con su total al lado; el total
    // solo contestaba en las seis formas.
    if ((toks.includes("cuantos") || toks.includes("cuantas") || toks.includes("conteo") || toks.includes("cuenta") || hasPhrase(toks, "how many")) &&
        !toks.includes("quien") && !toks.includes("who")) {
      return { familia: "cobrado", texto: es
        ? `Entraron ${conPropina.length} ${conPropina.length === 1 ? "pago" : "pagos"} con propina ${ventanaTxt(v, lang)}: ${usd(monto)} en propinas.`
        : `${conPropina.length} ${conPropina.length === 1 ? "payment" : "payments"} with a tip came in ${ventanaTxt(v, lang)}: ${usd(monto)} in tips.` };
    }
    // El ranking habitual (cacería 3V): «¿quién deja
    // más propina?» pregunta por lo acumulado del
    // libro, no por la propina suelta del mes; el
    // brazo de la mayor de abajo guarda su forma
    // propia («la propina más grande»).
    const pideSecuenciaP = toks.includes("segundo") || toks.includes("segunda") || toks.includes("tercero") || toks.includes("tercera") || toks.includes("second") || toks.includes("third") ||
      toks.includes("ranking") || (hasPhrase(toks, "en orden") || hasPhrase(toks, "in order")) ||
      toks.includes("sigue") || toks.includes("siguen") || toks.includes("despues") || toks.includes("after") || toks.includes("next") ||
      ((toks.includes("tres") || toks.includes("three")) && (toks.includes("deja") || toks.includes("dejan") || toks.includes("leave") || toks.includes("leaves") || toks.includes("tips") || toks.includes("tip")));
    if (((toks.includes("quien") || toks.includes("who")) && (toks.includes("deja") || toks.includes("dejan") || toks.includes("generoso") || toks.includes("generosa") || toks.includes("generous") || toks.includes("leave") || toks.includes("leaves"))) || pideSecuenciaP) {
      const porClienteP = new Map<string, { total: number; veces: number }>();
      for (const p of L.pagos) {
        if (!((p.clase === "paid" || p.clase === "prepaid") && p.propina > 0)) continue;
        const e = porClienteP.get(p.nombre) ?? { total: 0, veces: 0 };
        e.total += p.propina; e.veces += 1;
        porClienteP.set(p.nombre, e);
      }
      const rankingP = [...porClienteP.entries()].sort((a, b) => b[1].total - a[1].total);
      if (rankingP.length > 0) {
        const [nomTop, top] = rankingP[0];
        const resto = rankingP.slice(1, 3).map(([n, e]) => `${n}: ${usd(e.total)}`).join("; ");
        // El séquito (cacería 3Z): el segundo puesto y el
        // que sigue a un nombre se leen del mismo ranking;
        // sin puesto pedido, la cabeza manda como antes.
        if (pideSecuenciaP) {
          const nombradoP = clienteNombrado(L, toks);
          const idxN = nombradoP ? rankingP.findIndex(([n]) => n === nombradoP.name) : -1;
          if (idxN >= 0 && (toks.includes("despues") || toks.includes("after") || toks.includes("sigue") || toks.includes("next"))) {
            const sig = rankingP[idxN + 1];
            if (!sig) return { familia: "cobrado", texto: es
              ? `Después de ${rankingP[idxN][0]} no sigue nadie en propinas: es el último del ranking del año.`
              : `No one follows ${rankingP[idxN][0]} in tips: they are last in the year's ranking.` };
            const luego = rankingP.slice(idxN + 2, idxN + 3).map(([n, e]) => `${n}: ${usd(e.total)}`).join("; ");
            return { familia: "cobrado", texto: es
              ? `Después de ${rankingP[idxN][0]} sigue ${sig[0]}: ${usd(sig[1].total)} de propina en el año.${luego ? ` Luego ${luego}.` : ""}`
              : `After ${rankingP[idxN][0]} comes ${sig[0]}: ${usd(sig[1].total)} in tips over the year.${luego ? ` Then ${luego}.` : ""}` };
          }
          if (toks.includes("segundo") || toks.includes("segunda") || toks.includes("second")) {
            const seg = rankingP[1];
            if (seg) return { familia: "cobrado", texto: es
              ? `El segundo en propinas es ${seg[0]}: ${usd(seg[1].total)} en el año, detrás de ${nomTop}: ${usd(top.total)}.`
              : `Second in tips is ${seg[0]}: ${usd(seg[1].total)} over the year, behind ${nomTop}: ${usd(top.total)}.` };
          }
          const listaP = rankingP.slice(0, 3).map(([n, e]) => `${n}: ${usd(e.total)}`).join("; ");
          return { familia: "cobrado", texto: es
            ? `El ranking de propinas del año va así: ${listaP}.`
            : `The year's tip ranking goes like this: ${listaP}.` };
        }
        return { familia: "cobrado", texto: es
          ? `Quien más propina deja en el año es ${nomTop}: ${usd(top.total)} en ${top.veces} ${top.veces === 1 ? "pago" : "pagos"} con propina.${resto ? ` Le siguen ${resto}.` : ""}`
          : `The one who tips the most over the year is ${nomTop}: ${usd(top.total)} across ${top.veces} ${top.veces === 1 ? "payment" : "payments"} with a tip.${resto ? ` Next come ${resto}.` : ""}` };
      }
    }
    if (toks.includes("quien") || toks.includes("who") || toks.includes("grande") || toks.includes("largest") || toks.includes("biggest") || toks.includes("mayor")) {
      const mayorP = [...conPropina].sort((a, b) => b.propina - a.propina)[0];
      if (mayorP) {
        // El empate en la propina mayor se
        // declara con todas sus dueñas
        // (cacería 3BF): diciembre empata a
        // $15 entre dos pagos del mismo día.
        const empatadasP = conPropina.filter((p) => p.propina === mayorP.propina);
        if (empatadasP.length > 1) {
          const restoEmp = empatadasP.slice(1).map((p) => `${p.nombre}: ${usd(p.propina)}, el ${fecha(p.fecha, lang)}`).join("; ");
          const restoEmpEn = empatadasP.slice(1).map((p) => `${p.nombre}: ${usd(p.propina)}, on ${fecha(p.fecha, lang)}`).join("; ");
          return { familia: "cobrado", texto: es
            ? `La propina más grande de ${ventanaTxt(v, lang)} fue de ${mayorP.nombre}: ${usd(mayorP.propina)}, el ${fecha(mayorP.fecha, lang)}, empatada con ${restoEmp}.`
            : `The largest tip of ${ventanaTxt(v, lang)} was from ${mayorP.nombre}: ${usd(mayorP.propina)}, on ${fecha(mayorP.fecha, lang)}, tied with ${restoEmpEn}.` };
        }
        return { familia: "cobrado", texto: es
          ? `La propina más grande de ${ventanaTxt(v, lang)} fue de ${mayorP.nombre}: ${usd(mayorP.propina)}, el ${fecha(mayorP.fecha, lang)}.`
          : `The largest tip of ${ventanaTxt(v, lang)} was from ${mayorP.nombre}: ${usd(mayorP.propina)}, on ${fecha(mayorP.fecha, lang)}.` };
      }
    }
    // La cuenta combinada: si la forma pide lo cobrado
    // CON las propinas (verbo de cobrado con con, with
    // o including), la respuesta es la suma con sus dos
    // partes nombradas; la propina sola se declara
    // aparte solo cuando la pregunta es por ella.
    const pideCombinada = (toks.includes("cobre") || toks.includes("cobro") || toks.includes("cobrado") || toks.includes("cobraste") ||
        toks.includes("collect") || toks.includes("collected") || toks.includes("collecting") || hasPhrase(toks, "how much")) &&
      (toks.includes("con") || toks.includes("with") || toks.includes("including") || toks.includes("incluyendo") || toks.includes("incluidas")) &&
      !hasPhrase(toks, "de propina") && !hasPhrase(toks, "de propinas");
    if (pideCombinada) {
      const cobrado = cobradoDe(L, v);
      return { familia: "cobrado", texto: es
        ? `Con todo y propinas, cobraste ${usd(cobrado + monto)} ${ventanaTxt(v, lang)}: ${usd(cobrado)} de trabajo y ${usd(monto)} de propinas.`
        : `Including tips, you collected ${usd(cobrado + monto)} ${ventanaTxt(v, lang)}: ${usd(cobrado)} for work and ${usd(monto)} in tips.` };
    }
    return {
      familia: "cobrado",
      texto: monto > 0
        ? (es ? `De propina van ${usd(monto)} ${ventanaTxt(v, lang)}, declarado aparte de lo cobrado por trabajo.` : `Tips come to ${usd(monto)} ${ventanaTxt(v, lang)}, declared apart from what was collected for work.`)
        : v !== "mes" && v !== "semana"
          ? (es ? "De propina: $0. En esa ventana el libro no trae ninguna propina registrada, y no la sumo a lo cobrado en silencio." : "Tips: $0. In that window the book holds no recorded tip, and I do not fold any into collected in silence.")
          : (es ? "De propina: cero. El libro no trae ninguna propina registrada, y no la sumo a lo cobrado en silencio." : "Tips: zero. The book holds no recorded tip, and I do not fold any into collected in silence."),
    };
  }
  // Preguntado el último pago, se nombra: la lista de pagos trae sus
  // fechas y el más reciente es una búsqueda, no una ventana.
  if ((toks.includes("ultimo") || toks.includes("last") || toks.includes("latest") || toks.includes("most")) &&
      (toks.includes("pago") || toks.includes("pagos") || toks.includes("payment") || toks.includes("payments") || toks.includes("paid")) &&
      // Preguntado quién pagó en una semana nombrada, la
      // forma pide la lista de la ventana, no su último
      // pago (cacería 3AA: «who paid me last week» servía
      // el último pago de la semana pasada).
      !((toks.includes("quien") || toks.includes("quienes") || toks.includes("who")) &&
        (ventanaDe2(L, toks) === "semana" || ventanaDe2(L, toks) === "pasada")) &&
      // Preguntado por el segundo del ranking, la forma
      // es del ranking de pagadores, no del último pago
      // (cacería 3AD: «who paid the second most» servía
      // el último pago por su «most»).
      !(toks.includes("segundo") || toks.includes("segunda") || toks.includes("second"))) {
    // Sin ningún pago en el libro no hay último pago que
    // nombrar: se declara, no se sirve la ventana de la
    // semana como si fuera la respuesta.
    if (!L.pagos.some((p) => p.clase === "paid" || p.clase === "prepaid")) {
      return { familia: "cobrado", texto: es ? "No hay ningún pago anotado en el libro: nadie te ha pagado todavía." : "There is no payment noted in the book: no one has paid you yet." };
    }
    // Con ventana nombrada, el último es el último DE esa ventana,
    // no el más reciente del libro entero.
    const vU = ventanaDe2(L, toks);
    let baseU = L.pagos.filter((p) => p.clase === "paid" || p.clase === "prepaid");
    if (vU) {
      const dowU = dowDe(L.hoy);
      const lunesU = (delta: number) => {
        const d = new Date(L.hoy + "T12:00:00Z");
        d.setUTCDate(d.getUTCDate() - ((dowU + 6) % 7) + delta);
        return d.toISOString().slice(0, 10);
      };
      const rangoU: [string, string] =
        vU === "hoy" ? [L.hoy, L.hoy]
        : vU === "semana" ? [lunesU(0), L.hoy]
        : vU === "pasada" ? [lunesU(-7), lunesU(-1)]
        : vU === "ano" ? [`${L.hoy.slice(0, 5)}01-01`, L.hoy]
        : [`${L.hoy.slice(0, 8)}01`, L.hoy];
      baseU = baseU.filter((p) => p.fecha >= rangoU[0] && p.fecha <= rangoU[1]);
    }
    const ordenados = baseU.sort((a, b) => (a.fecha < b.fecha ? 1 : -1));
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
  // Preguntado el primer pago, también se nombra: el más antiguo
  // de la ventana que la pregunta nombre, o el primero anotado.
  if ((toks.includes("primero") || toks.includes("primer") || toks.includes("first") || toks.includes("earliest")) &&
      (toks.includes("pago") || toks.includes("pagos") || toks.includes("payment") || toks.includes("payments") || toks.includes("paid") || toks.includes("pay"))) {
    // Sin ningún pago en el libro no hay primer pago que
    // nombrar: la misma declaración que el último pago,
    // no la ventana del mes como si fuera la respuesta.
    if (!L.pagos.some((p) => p.clase === "paid" || p.clase === "prepaid")) {
      return { familia: "cobrado", texto: es ? "No hay ningún pago anotado en el libro: nadie te ha pagado todavía." : "There is no payment noted in the book: no one has paid you yet." };
    }
    const vP = ventanaDe2(L, toks);
    const base = L.pagos.filter((p) => p.clase === "paid" || p.clase === "prepaid");
    const enV = vP === "mes" ? base.filter((p) => p.fecha.startsWith(L.hoy.slice(0, 7))) : base;
    const ordenados = [...enV].sort((a, b) => a.fecha.localeCompare(b.fecha));
    const u = ordenados[0];
    if (u) {
      const claseU = u.clase === "prepaid" ? (es ? "por adelantado " : "in advance ") : "";
      return {
        familia: "cobrado",
        texto: es
          ? `El primer pago${vP === "mes" ? " de este mes" : ""} fue de ${u.nombre}: ${usd(u.monto)} ${claseU}el ${fecha(u.fecha, lang)}.`
          : `The first payment${vP === "mes" ? " this month" : ""} was from ${u.nombre}: ${usd(u.monto)} ${claseU}on ${fecha(u.fecha, lang)}.`,
      };
    }
  }
  // Las preguntas por la clase del pago (parcial, adelantado,
  // completo, sin deber) se responden desde la lista de pagos
  // del año, cada una con su base declarada: sin este brazo
  // caían a la ventana de la semana del final, que no era su
  // pregunta (cacería 2, clase 4). Un pago cuenta como parcial
  // cuando no llega al precio del corte de su cliente, y como
  // completo cuando lo cubre: el libro no ata un pago a un
  // trabajo, y la respuesta lo declara en su base.
  const vK = ventanaDe2(L, toks) ?? "mes";
  const dowK = dowDe(L.hoy);
  const lunesK = (delta: number) => {
    const d = new Date(L.hoy + "T12:00:00Z");
    d.setUTCDate(d.getUTCDate() - ((dowK + 6) % 7) + delta);
    return d.toISOString().slice(0, 10);
  };
  const rangoK: [string, string] =
    vK === "hoy" ? [L.hoy, L.hoy]
    : vK === "semana" ? [lunesK(0), L.hoy]
    : vK === "pasada" ? [lunesK(-7), lunesK(-1)]
    : vK === "ano" ? [`${L.hoy.slice(0, 5)}01-01`, L.hoy]
    : [`${L.hoy.slice(0, 8)}01`, L.hoy];
  const pagosK = L.pagos.filter((p) => (p.clase === "paid" || p.clase === "prepaid") && p.fecha >= rangoK[0] && p.fecha <= rangoK[1]);
  const precioK = new Map(L.clientes.map((c) => [c.id, c.pricePerCut]));
  const vTxtK = ventanaTxt(vK, lang);
  if (toks.includes("parcial") || toks.includes("parciales") || toks.includes("partial")) {
    const lista = pagosK.filter((p) => p.clase === "paid" && (precioK.get(p.clienteId) ?? 0) > 0 && p.monto < (precioK.get(p.clienteId) ?? 0));
    if (!lista.length) return { familia: "cobrado", texto: es ? `Ningún pago parcial ${vTxtK}: ningún pago anotado quedó por debajo del precio del corte de su cliente.` : `No partial payment ${vTxtK}: no noted payment fell short of its client's cut price.` };
    const suma = lista.reduce((s, p) => s + p.monto, 0);
    const lineas = lista.map((p) => es ? `${p.nombre} (${usd(p.monto)} de un corte de ${usd(precioK.get(p.clienteId) ?? 0)})` : `${p.nombre} (${usd(p.monto)} on a cut of ${usd(precioK.get(p.clienteId) ?? 0)})`).join("; ");
    return { familia: "cobrado", texto: es
      ? `Pagos parciales ${vTxtK}: ${lista.length}. Entraron ${usd(suma)}. ${lineas}. Un pago cuenta como parcial cuando no llega al precio del corte de su cliente.`
      : `Partial payments ${vTxtK}: ${lista.length}. ${usd(suma)} came in. ${lineas}. A payment counts as partial when it falls short of its client's cut price.` };
  }
  if ((toks.includes("adelantado") || toks.includes("adelantados") || toks.includes("adelanto") || toks.includes("advance") || toks.includes("prepaid")) &&
      !toks.includes("quien") && !toks.includes("quienes") && !toks.includes("who")) {
    const lista = pagosK.filter((p) => p.clase === "prepaid");
    if (!lista.length) return { familia: "cobrado", texto: es ? `De pagos adelantados no entró nada ${vTxtK}.` : `No advance payments came in ${vTxtK}.` };
    const suma = lista.reduce((s, p) => s + p.monto, 0);
    const nombres = [...new Set(lista.map((p) => p.nombre))].join(", ");
    return { familia: "cobrado", texto: es
      ? `De pagos adelantados entraron ${usd(suma)} ${vTxtK}: ${lista.length} ${lista.length === 1 ? "pago" : "pagos"}. De: ${nombres}.`
      : `Advance payments brought in ${usd(suma)} ${vTxtK}: ${lista.length} ${lista.length === 1 ? "payment" : "payments"}. From: ${nombres}.` };
  }
  if ((toks.includes("completo") || toks.includes("completos") || toks.includes("completa") || toks.includes("completas") || toks.includes("complete") || toks.includes("full")) &&
      (toks.includes("pago") || toks.includes("pagos") || toks.includes("payment") || toks.includes("payments"))) {
    const lista = pagosK.filter((p) => p.clase === "paid" && (precioK.get(p.clienteId) ?? 0) > 0 && p.monto >= (precioK.get(p.clienteId) ?? 0));
    const suma = lista.reduce((s, p) => s + p.monto, 0);
    return { familia: "cobrado", texto: es
      ? `Fueron ${lista.length} pagos completos ${vTxtK}: los que cubrieron el precio entero del corte de su cliente. Suman ${usd(suma)}.`
      : `That was ${lista.length} complete payments ${vTxtK}: the ones that covered their client's full cut price. They add up to ${usd(suma)}.` };
  }
  if (hasPhrase(toks, "sin deber") || hasPhrase(toks, "without owing") || hasPhrase(toks, "owes nothing") || hasPhrase(toks, "owed nothing") || hasPhrase(toks, "owing nothing")) {
    const porId = new Map(L.clientes.map((c) => [c.id, c]));
    const nombres: string[] = [];
    for (const p of pagosK) {
      const c = porId.get(p.clienteId);
      if (c && !(c.balance > 0) && !((c.unpaidJobs ?? 0) > 0) && !c.unpaidSince && !nombres.includes(p.nombre)) nombres.push(p.nombre);
    }
    if (!nombres.length) return { familia: "cobrado", texto: es ? `Nadie pagó ${vTxtK} estando sin deuda: cada pago anotado vino de alguien con saldo o con trabajos sin pagar.` : `No one paid ${vTxtK} while owing nothing: every noted payment came from someone with a balance or unpaid jobs.` };
    return { familia: "cobrado", texto: es
      ? `Pagaron sin deber nada ${vTxtK}: ${nombres.join(", ")}. Su saldo está en cero y no tienen trabajos sin pagar.`
      : `They paid owing nothing ${vTxtK}: ${nombres.join(", ")}. Their balance is at zero and they have no unpaid jobs.` };
  }
  const vRaw = ventanaDe2(L, toks);
  const v = vRaw ?? ventanaFragmento(toks) ?? "semana";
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
  // El ranking de pagadores y su séquito (cacería
  // 3AD): la cabeza componía por sus frases y el
  // segundo en ninguna; y la redacción superlativa
  // caía en la lista de la semana. El ranking sale
  // de lo acumulado del año por cliente, como el de
  // propinas; con ventana nombrada, la cabeza se
  // lee dentro de la ventana.
  {
    const pideQuienR = toks.includes("quien") || toks.includes("quienes") || toks.includes("who");
    const pidePagoR = toks.includes("pago") || toks.includes("pagos") || toks.includes("pagaron") || toks.includes("pagado") || toks.includes("paid") || toks.includes("pay") || toks.includes("pagador") || toks.includes("pagadores") || toks.includes("payer") || toks.includes("payers");
    const pideSupR = toks.includes("mas") || toks.includes("most") || toks.includes("mayor") || toks.includes("biggest");
    const pideInfR = toks.includes("menos") || toks.includes("least") || toks.includes("menor");
    const pideSecR = toks.includes("segundo") || toks.includes("segunda") || toks.includes("second") || toks.includes("sigue") || toks.includes("siguen") || toks.includes("despues") || toks.includes("after") || toks.includes("next") || toks.includes("ranking");
    if (pideQuienR && pidePagoR && (pideSupR || pideInfR || pideSecR) && !toks.includes("propina") && !toks.includes("propinas") && !toks.includes("tip") && !toks.includes("tips") &&
        !hasPhrase(toks, "mas de lo que") && !hasPhrase(toks, "more than") && !hasPhrase(toks, "ha pagado") && !hasPhrase(toks, "has paid") &&
        !toks.includes("veces") && !toks.includes("times") &&
        !toks.includes("debe") && !toks.includes("deben") && !toks.includes("owe") && !toks.includes("owes") &&
        !hasPhrase(toks, "has to pay") && !hasPhrase(toks, "have to pay") &&
        !toks.includes("will") && !hasPhrase(toks, "next month")) {
      const totAno = new Map<string, number>();
      for (const p of L.pagos) if (p.clase === "paid" || p.clase === "prepaid") totAno.set(p.nombre, (totAno.get(p.nombre) ?? 0) + p.monto);
      const rankAno = [...totAno.entries()].sort((a, b) => b[1] - a[1]);
      const hayVentana = vRaw !== null || toks.includes("semana") || toks.includes("pasada") || toks.includes("week") || toks.includes("hoy") || toks.includes("today") || toks.includes("ayer") || toks.includes("yesterday") || toks.includes("mes") || toks.includes("month");
      if (pideSupR && hayVentana && v !== "ano" && porPersona.size > 0) {
        const rankV = [...porPersona.entries()].sort((a, b) => b[1].total - a[1].total);
        const [nTop, gTop] = rankV[0];
        return { familia: "cobrado", texto: es
          ? `Quien más te pagó ${ventanaTxt(v, lang)} fue ${nTop}: ${usd(gTop.total)}${gTop.pagos.length > 1 ? ` en ${gTop.pagos.length} pagos` : ""}.`
          : `The one who paid you the most ${ventanaTxt(v, lang)} was ${nTop}: ${usd(gTop.total)}${gTop.pagos.length > 1 ? ` in ${gTop.pagos.length} payments` : ""}.` };
      }
      if (rankAno.length > 0) {
        if (pideInfR && !pideSecR) {
          const [nMin, tMin] = rankAno[rankAno.length - 1];
          return { familia: "cobrado", texto: es
            ? `Quien menos te ha pagado en total es ${nMin}: ${usd(tMin)} en pagos anotados.`
            : `The one who has paid you the least in total is ${nMin}: ${usd(tMin)} in noted payments.` };
        }
        if (pideSecR) {
          const nombradoR = rankAno.find(([nombre]) => {
            const partes = nombre.toLowerCase().split(/\s+/).map((w) => norm(w));
            return partes.every((w) => toks.includes(w));
          });
          if (nombradoR && (toks.includes("despues") || toks.includes("after") || toks.includes("sigue") || toks.includes("siguen") || toks.includes("next"))) {
            const idx = rankAno.findIndex(([nombre]) => nombre === nombradoR[0]);
            const sig = rankAno[idx + 1];
            if (!sig) return { familia: "cobrado", texto: es
              ? `Después de ${nombradoR[0]} no sigue nadie en pagos: es el último del ranking, con ${usd(nombradoR[1])} en pagos anotados.`
              : `No one follows ${nombradoR[0]} in payments: they are last in the ranking, with ${usd(nombradoR[1])} in noted payments.` };
            const despues = rankAno[idx + 2];
            return { familia: "cobrado", texto: es
              ? `Después de ${nombradoR[0]} sigue ${sig[0]}: ${usd(sig[1])} en pagos anotados.${despues ? ` Luego ${despues[0]}: ${usd(despues[1])}.` : ""}`
              : `After ${nombradoR[0]} comes ${sig[0]}: ${usd(sig[1])} in noted payments.${despues ? ` Then ${despues[0]}: ${usd(despues[1])}.` : ""}` };
          }
          if (toks.includes("segundo") || toks.includes("segunda") || toks.includes("second") || toks.includes("ranking") || toks.includes("sigue") || toks.includes("siguen")) {
            if (rankAno.length >= 2 && (toks.includes("segundo") || toks.includes("segunda") || toks.includes("second"))) {
              const [n2, t2] = rankAno[1];
              const [n1, t1] = rankAno[0];
              return { familia: "cobrado", texto: es
                ? `El segundo que más te ha pagado es ${n2}: ${usd(t2)} en pagos anotados, detrás de ${n1}: ${usd(t1)}.`
                : `The second who has paid you the most is ${n2}: ${usd(t2)} in noted payments, behind ${n1}: ${usd(t1)}.` };
            }
            const top3 = rankAno.slice(0, 3).map(([nombre, t]) => `${nombre}: ${usd(t)}`).join("; ");
            return { familia: "cobrado", texto: es
              ? `El ranking de pagos del libro va así: ${top3}.`
              : `The book's payment ranking goes like this: ${top3}.` };
          }
        }
        const [nTopA, tTopA] = rankAno[0];
        return { familia: "cobrado", texto: es
          ? `Quien más te ha pagado en total es ${nTopA}: ${usd(tTopA)} en pagos anotados.`
          : `The one who has paid you the most in total is ${nTopA}: ${usd(tTopA)} in noted payments.` };
      }
    }
  }
  // Preguntado quién pagó en la semana, los nombres se
  // componen (cacerías 3Z y 3AA): el total solo dejaba
  // los nombres detrás; la lista sale de la misma
  // ventana, agrupada por persona como la evidencia de
  // abajo, sin su tope de tres. La redacción superlativa
  // y la del séquito son del ranking de arriba.
  if ((toks.includes("quien") || toks.includes("quienes") || toks.includes("who")) &&
      (toks.includes("pago") || toks.includes("pagaron") || toks.includes("pagado") || toks.includes("paid") || toks.includes("pay") || toks.includes("pagos") || toks.includes("payments")) &&
      !toks.includes("mas") && !toks.includes("most") && !toks.includes("mayor") && !toks.includes("menos") && !toks.includes("least") && !toks.includes("menor") &&
      !toks.includes("segundo") && !toks.includes("segunda") && !toks.includes("second") && !toks.includes("sigue") && !toks.includes("despues") && !toks.includes("after") && !toks.includes("next") &&
      (v === "semana" || v === "pasada" || v === "hoy")) {
    if (porPersona.size === 0) {
      return { familia: "cobrado", texto: es
        ? `Nadie te pagó ${ventanaTxt(v, lang)}: no hay pagos anotados en esa ventana.`
        : `No one paid you ${ventanaTxt(v, lang)}: there are no payments noted in that window.` };
    }
    const partesQ = [...porPersona.entries()].map(([nombre, g]) => {
      const unico = g.pagos.length === 1 ? g.pagos[0] : null;
      const clase = unico?.clase === "prepaid" ? (es ? "adelantado de " : "advance from ") : "";
      const fechaTxt = unico ? (es ? `, el ${fecha(unico.fecha, lang)}` : `, on ${fecha(unico.fecha, lang)}`) : "";
      return `${clase}${nombre} (${usd(g.total)}${fechaTxt})`;
    });
    const totalQ = enVentana.reduce((s, p) => s + p.monto, 0);
    return { familia: "cobrado", texto: es
      ? `Te pagaron ${porPersona.size} ${porPersona.size === 1 ? "persona" : "personas"} ${ventanaTxt(v, lang)}: ${partesQ.join("; ")}. En total, ${usd(totalQ)}.`
      : `${porPersona.size} ${porPersona.size === 1 ? "person" : "people"} paid you ${ventanaTxt(v, lang)}: ${partesQ.join("; ")}. In total, ${usd(totalQ)}.` };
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
    hasPhrase(toks, "how many payments") || hasPhrase(toks, "number of payments") ||
    ((toks.includes("conteo") || toks.includes("cuenta")) && (toks.includes("pagos") || toks.includes("pago") || toks.includes("payments") || toks.includes("payment"))) ||
    ((toks.includes("cuantos") || toks.includes("cuantas") || hasPhrase(toks, "how many")) && (toks.includes("pagos") || toks.includes("pago") || toks.includes("payments") || toks.includes("payment")));
  // El conteo por monto («¿cuántos pagos fueron de $40?»)
  // corre sobre la lista entera de pagos anotados, como el
  // conteo de veces: la ventana por defecto lo dejaba en
  // uno (cacería extrema, clase F).
  const cifraPago = pideConteo ? toks.find((t) => /^\d+$/.test(t)) : undefined;
  if (cifraPago !== undefined) {
    const monto = Number(cifraPago);
    const deEse = L.pagos.filter((p) => p.monto === monto);
    if (deEse.length === 0) return { familia: "cobrado", texto: es ? `No hay ningún pago de ${usd(monto)} en los pagos anotados.` : `There is no payment of ${usd(monto)} in the noted payments.` };
    const lineas = deEse.map((p) => `${p.nombre}, el ${fecha(p.fecha, lang)}`).join("; ");
    return { familia: "cobrado", texto: es
      ? `Fueron ${deEse.length} ${deEse.length === 1 ? "pago" : "pagos"} de ${usd(monto)}: ${lineas}.`
      : `That was ${deEse.length} ${deEse.length === 1 ? "payment" : "payments"} of ${usd(monto)}: ${lineas}.` };
  }
  const conteoTxt = pideConteo
    ? (es ? ` Fueron ${enVentana.length} ${enVentana.length === 1 ? "pago" : "pagos"}.` : ` That was ${enVentana.length} ${enVentana.length === 1 ? "payment" : "payments"}.`)
    : "";
  // Cuando la respuesta nombra las partes («vino de»), el
  // total que encabeza es la suma de esas mismas partes,
  // leída de la lista de pagos: la cifra y su evidencia no
  // pueden contradecirse (cacería 2, clase 4).
  const cTitular = deQuien ? enVentana.reduce((s, p) => s + p.monto, 0) : c;
  return {
    familia: "cobrado",
    texto: es
      ? `Cobraste ${usd(cTitular)} ${ventanaTxt(v, lang)}.${deQuien}${conteoTxt}`
      : `You collected ${usd(cTitular)} ${ventanaTxt(v, lang)}.${deQuien}${conteoTxt}`,
  };
}

function respHecho(L: Lectura, lang: Lang, toks: string[]): Respuesta {
  const es = lang === "es";
  // «¿Cuánto me falta por cobrar de lo hecho?» no sale de una
  // resta limpia y se declara: los pagos del libro no vienen
  // atados a un trabajo, y lo cobrado de un periodo puede
  // cubrir deuda de antes. Lo que el libro sí trae es la
  // deuda viva de hoy (cacería 2, eje 2, disputa fallada).
  if (hasPhrase(toks, "falta por cobrar") || hasPhrase(toks, "falta cobrar") || hasPhrase(toks, "queda por cobrar") || hasPhrase(toks, "left to collect") || hasPhrase(toks, "still to collect")) {
    const deudores = L.clientes.filter((c) => c.isActive && !c.blacklisted && c.balance > 0);
    const deudaViva = deudores.reduce((s, c) => s + c.balance, 0);
    return { familia: "hecho", texto: es
      ? `Lo que falta por cobrar de lo hecho no sale de una resta limpia: los pagos del libro no vienen atados a un trabajo, y lo cobrado de un periodo puede cubrir deuda de antes. Lo que el libro sí trae es la deuda viva de hoy: ${usd(deudaViva)} entre ${deudores.length} ${deudores.length === 1 ? "cliente" : "clientes"}.`
      : `What is left to collect on the work done does not come out of a clean subtraction: the book's payments are not tied to a job, and what a period collected can cover older debt. What the book does carry is today's live debt: ${usd(deudaViva)} across ${deudores.length} ${deudores.length === 1 ? "client" : "clients"}.` };
  }
  // El último trabajo del libro (cacería 3AA): la
  // pregunta por lo último trabajado se lee de la
  // lista de hechos, en su día más reciente, con sus
  // trabajos nombrados; la semana en curso contestaba
  // por ella con su total.
  if (hasPhrase(toks, "ultimo trabajo") || hasPhrase(toks, "ultimos trabajos") || hasPhrase(toks, "ultimo trabajos") ||
      hasPhrase(toks, "last job") || hasPhrase(toks, "last jobs") ||
      ((toks.includes("ultimo") || toks.includes("ultima")) && toks.includes("trabaje"))) {
    if (L.hechos.length > 0) {
      const maxF = L.hechos.map((x) => x.fecha).sort().pop()!;
      const deEse = L.hechos.filter((x) => x.fecha === maxF);
      const claseTxt = (cl: string) => cl === "cut" ? (es ? "corte" : "cut") : cl === "extra" ? "extra" : (es ? "trabajo único" : "one-time job");
      const lista = deEse.map((x) => `${x.nombre}: ${claseTxt(x.clase)} ${es ? "de" : "of"} ${usd(x.monto)}`).join("; ");
      const totalU = deEse.reduce((s, x) => s + x.monto, 0);
      return { familia: "hecho", texto: es
        ? `El último trabajo anotado es del ${fecha(maxF, lang)}: ${lista}. Ese día suma ${usd(totalU)} de trabajo.`
        : `The last noted job is from ${fecha(maxF, lang)}: ${lista}. That day totals ${usd(totalU)} of work.` };
    }
    return { familia: "hecho", texto: es ? "El libro no trae trabajos anotados todavía." : "The book holds no noted jobs yet." };
  }
  // El primer trabajo del libro (cacería 3BB): el
  // gemelo del último. La semana en curso contestaba
  // por él con su total, y su redacción suelta caía
  // en desconocido. Se lee de la lista de hechos, en
  // su día más antiguo, con sus trabajos nombrados.
  if ((toks.includes("primer") || toks.includes("primero") || toks.includes("first")) &&
      (toks.includes("trabajo") || toks.includes("trabajos") || toks.includes("job") || toks.includes("jobs")) &&
      !toks.includes("pago") && !toks.includes("pagos") && !toks.includes("payment") && !toks.includes("payments") && !toks.includes("paid")) {
    if (L.hechos.length > 0) {
      const minF = L.hechos.map((x) => x.fecha).sort()[0];
      const primeroP = L.hechos.find((x) => x.fecha === minF)!;
      const claseTxtP = (cl: string) => cl === "cut" ? (es ? "corte" : "cut") : cl === "extra" ? "extra" : (es ? "trabajo único" : "one-time job");
      return { familia: "hecho", texto: es
        ? `El primer trabajo anotado fue el ${claseTxtP(primeroP.clase)} de ${primeroP.nombre}: ${usd(primeroP.monto)}, el ${fecha(minF, lang)}.`
        : `The first noted job was ${primeroP.nombre}'s ${claseTxtP(primeroP.clase)}: ${usd(primeroP.monto)}, on ${fecha(minF, lang)}.` };
    }
    return { familia: "hecho", texto: es ? "El libro no trae trabajos anotados todavía." : "The book holds no noted jobs yet." };
  }
  const vRaw = ventanaDe2(L, toks);
  const v = vRaw ?? ventanaFragmento(toks) ?? "semana";
  const h = hechoDe(L, v);
  const c = cobradoDe(L, v);
  // El mes nombrado («¿cuántos trabajos se hicieron en
  // noviembre?») se cuenta desde la lista de hechos de los últimos
  // 90 días, y la respuesta declara ese alcance.
  {
    const mesTok = toks.find((t) => MES_TOK[t] !== undefined);
    if (mesTok && vRaw === null) {
      const m = MES_TOK[mesTok];
      const delMes = L.hechos.filter((x) => Number(x.fecha.slice(5, 7)) - 1 === m);
      const suma = r2(delMes.reduce((t, x) => t + x.monto, 0));
      const nomMes = es ? MESES_ES[m] : MESES_EN[m];
      return {
        familia: "hecho",
        texto: delMes.length
          ? (es ? `En ${nomMes} se hicieron ${delMes.length} ${delMes.length === 1 ? "trabajo" : "trabajos"}: ${usd(suma)}. La cuenta sale de los hechos anotados desde el ${fecha(L.hechosDesde, lang)}.` : `In ${nomMes}, ${delMes.length} ${delMes.length === 1 ? "job was" : "jobs were"} done: ${usd(suma)}. The count comes from the done jobs noted since ${fecha(L.hechosDesde, lang)}.`)
          : (es ? `En ${nomMes} no hay trabajos hechos entre los anotados desde el ${fecha(L.hechosDesde, lang)}.` : `In ${nomMes} there are no done jobs among those noted since ${fecha(L.hechosDesde, lang)}.`),
      };
    }
  }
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
  // Comparadas las clases dentro de la ventana («¿hice más
  // cortes o trabajos únicos?»), la respuesta compara los
  // conteos del detalle: sin este brazo, la pregunta caía
  // en la lista de los únicos y no comparaba nada.
  if ((toks.includes("cortes") || toks.includes("cuts")) && (toks.includes("unico") || toks.includes("unicos") || hasPhrase(toks, "one time") || hasPhrase(toks, "one-time")) &&
      (toks.includes("mas") || toks.includes("more")) && (v === "mes" || v === "semana" || vRaw === null)) {
    const dC = v === "semana" ? L.hechosDetalle.semana : L.hechosDetalle.mes;
    const masCortes = dC.cortes >= dC.unicos;
    return { familia: "hecho", texto: es
      ? `${v === "semana" ? "Esta semana" : "Este mes"} hiciste ${masCortes ? "más cortes" : "más trabajos únicos"}: ${dC.cortes} cortes contra ${dC.unicos} trabajos únicos${dC.extras ? `, y ${dC.extras} extras` : ""}.`
      : `${v === "semana" ? "This week" : "This month"} you did ${masCortes ? "more cuts" : "more one-time jobs"}: ${dC.cortes} cuts against ${dC.unicos} one-time jobs${dC.extras ? `, and ${dC.extras} extras` : ""}.` };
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
    // Preguntado el total en sí («¿cuántos trabajos en total?»),
    // la respuesta es el total solo: el reparto por clase es
    // otra pregunta (fallo del sellado de L11).
    const pideTotal = (toks.includes("cuantos") || hasPhrase(toks, "how many")) && (toks.includes("total") || hasPhrase(toks, "en total") || hasPhrase(toks, "in total"));
    if (pideTotal && total > 0) {
      detalle = es
        ? ` Son ${total} trabajos.`
        : ` That is ${total} jobs.`;
    } else if (total > 0) {
      const partes: string[] = [];
      if (d.cortes) partes.push(es ? `${d.cortes} ${d.cortes === 1 ? "corte" : "cortes"}` : `${d.cortes} ${d.cortes === 1 ? "cut" : "cuts"}`);
      if (d.unicos) partes.push(es ? `${d.unicos} ${d.unicos === 1 ? "único" : "únicos"}` : `${d.unicos} one-time`);
      if (d.extras) partes.push(`${d.extras} extras`);
      detalle = es
        ? (total === 1 ? ` Es 1 trabajo: ${partes.join(", ")}.` : ` Son ${total} trabajos: ${partes.join(", ")}.`)
        : (total === 1 ? ` That is 1 job: ${partes.join(", ")}.` : ` That is ${total} jobs: ${partes.join(", ")}.`);
    }
  }
  // Lo hecho hoy se nombra, como lo de ayer se nombra en
  // su brazo de día: la ventana de hoy salía con el total
  // solo, y la asimetría era muda (sonda de la Ola 2).
  if (v === "hoy") {
    const deHoyL = L.hechos.filter((x) => x.fecha === L.hoy);
    if (deHoyL.length) detalle = ` ${deHoyL.map((x) => `${x.nombre} (${usd(x.monto)})`).join("; ")}.`;
  }
  // La respuesta de hecho lleva solo su cuenta: ni la cifra de
  // cobrado de la misma ventana (fallo de la adenda de L04 para
  // cobrado, aplicado aquí en simetría por el sellado de L08) ni
  // el dinero del trabajo pendiente, que no es hecho.
  return {
    familia: "hecho",
    texto: es
      ? `Hiciste ${usd(h)} de trabajo ${ventanaTxt(v, lang)}.${detalle}`
      : `You completed ${usd(h)} of work ${ventanaTxt(v, lang)}.${detalle}`,
  };
}

function respTramos(L: Lectura, lang: Lang, toks: string[]): Respuesta {
  const es = lang === "es";
  // Con una sola ventana nombrada que no es la semana («¿cuánto
  // cobré contra lo que hice este mes?»), la comparación es
  // entre las dos cuentas de esa ventana, no entre dos
  // semanas: cada cuenta con su cifra y la diferencia entre
  // las dos (cacería 2, clase 4).
  const vUnica = ventanaDe2(L, toks);
  if (vUnica === "mes" || vUnica === "ano") {
    const hU = hechoDe(L, vUnica), cU = cobradoDe(L, vUnica);
    const dU = r2(cU - hU);
    const vTxtU = ventanaTxt(vUnica, lang);
    return { familia: "tramos", texto: es
      ? `${vUnica === "mes" ? "Este mes" : "Este año"}: trabajo hecho ${usd(hU)} y cobrado ${usd(cU)}. Cada cuenta con su nombre: ${dU === 0 ? "cobraste lo mismo que hiciste" : `cobraste ${usd(Math.abs(dU))} ${dU > 0 ? "más" : "menos"} de lo que hiciste`} ${vTxtU}.`
      : `${vUnica === "mes" ? "This month" : "This year"}: work completed ${usd(hU)} and collected ${usd(cU)}. Each count under its own name: ${dU === 0 ? "you collected the same as you completed" : `you collected ${usd(Math.abs(dU))} ${dU > 0 ? "more" : "less"} than you completed`} ${vTxtU}.` };
  }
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
  // El censo del precio que falta: si nadie está sin precio, se
  // declara; si alguien está, se nombra. No es el precio más bajo.
  if (hasPhrase(toks, "sin precio") || hasPhrase(toks, "no price") || hasPhrase(toks, "without a price") || hasPhrase(toks, "without price")) {
    const sin = L.clientes.filter((c) => !(c.pricePerCut > 0));
    return { familia: "precios", texto: sin.length
      ? (es ? `Sin precio anotado: ${sin.map((c) => nombreCorto(c)).join(", ")}.` : `With no price noted: ${sin.map((c) => nombreCorto(c)).join(", ")}.`)
      : (es ? "Ningún cliente está sin precio: todos traen su precio por corte anotado." : "No client is without a price: everyone carries their per-cut price noted.") };
  }
  const regs = activos(L).filter((c) => c.kind === "regular");
  const precios = regs.map((c) => c.pricePerCut).filter((n) => n > 0);
  // La moda (cacería 3, clase 3): el precio que más se
  // repite, con su cuenta y su base declarada; el
  // empate en la cima se declara con los dos precios.
  if (hasPhrase(toks, "mas comun") || hasPhrase(toks, "most common") || hasPhrase(toks, "mas repetido") || hasPhrase(toks, "most repeated") || toks.includes("moda")) {
    const conteo = new Map<number, number>();
    for (const p of precios) conteo.set(p, (conteo.get(p) ?? 0) + 1);
    const cima = [...conteo.entries()].sort((a, b) => b[1] - a[1]);
    if (cima.length && cima[0][1] > 1) {
      const empate = cima.length > 1 && cima[1][1] === cima[0][1];
      return { familia: "precios", texto: empate
        ? (es ? `El precio más común está empatado: ${usd(cima[0][0])} y ${usd(cima[1][0])} por corte se repiten ${cima[0][1]} veces cada uno, sobre ${precios.length} clientes regulares.` : `The most common price is tied: ${usd(cima[0][0])} and ${usd(cima[1][0])} per cut each repeat ${cima[0][1]} times, across ${precios.length} regular clients.`)
        : (es ? `El precio más común es ${usd(cima[0][0])} por corte: se repite ${cima[0][1]} veces sobre ${precios.length} clientes regulares.` : `The most common price is ${usd(cima[0][0])} per cut: it repeats ${cima[0][1]} times across ${precios.length} regular clients.`) };
    }
    return { familia: "precios", texto: es
      ? `Ningún precio se repite entre tus ${precios.length} clientes regulares: cada uno trae el suyo.`
      : `No price repeats among your ${precios.length} regular clients: each carries their own.` };
  }
  const med = mediana(precios);
  const prom = precios.length ? r2(precios.reduce((t, n) => t + n, 0) / precios.length) : 0;
  // Los extremos y el reparto se responden en su nombre: el más alto y el
  // más bajo son clientes con nombre, no solo la mediana.
  const quiereAlto = hasPhrase(toks, "mas alto") || hasPhrase(toks, "precio mas alto") || hasPhrase(toks, "mas caro") || hasPhrase(toks, "highest") || hasPhrase(toks, "most expensive") || hasPhrase(toks, "lo mas que cobro") || hasPhrase(toks, "the most i charge") || hasPhrase(toks, "cobro mas") || hasPhrase(toks, "cobra mas") || hasPhrase(toks, "charge the most") || hasPhrase(toks, "charges the most") || hasPhrase(toks, "charge most") || hasPhrase(toks, "paga mas") || hasPhrase(toks, "paga mejor") || hasPhrase(toks, "pays the most") || hasPhrase(toks, "pays most") || hasPhrase(toks, "pays the best") || hasPhrase(toks, "pays best") || hasPhrase(toks, "pays me the most") || hasPhrase(toks, "pays me most") || hasPhrase(toks, "pays me the best") || toks.includes("maximo") || toks.includes("maximum");
  const quiereBajo = hasPhrase(toks, "mas bajo") || hasPhrase(toks, "precio mas bajo") || hasPhrase(toks, "mas barato") || hasPhrase(toks, "lowest") || hasPhrase(toks, "cheapest") || hasPhrase(toks, "cobro menos") || hasPhrase(toks, "cobra menos") || hasPhrase(toks, "charge the least") || hasPhrase(toks, "charges the least") || hasPhrase(toks, "charge least") || hasPhrase(toks, "lo menos que cobro") || hasPhrase(toks, "the least i charge") || hasPhrase(toks, "paga menos") || hasPhrase(toks, "pays the least") || hasPhrase(toks, "pays least") || hasPhrase(toks, "pays me the least") || hasPhrase(toks, "pays me least");
  // La marca explícita de un extremo veta la genérica del
  // otro: «cobra más barato» trae «cobra mas» dentro, y sin
  // este veto el brazo nombraba el precio más ALTO cuando
  // preguntaban el más barato.
  const altoFuerte = hasPhrase(toks, "mas alto") || hasPhrase(toks, "precio mas alto") || hasPhrase(toks, "mas caro") || hasPhrase(toks, "highest") || hasPhrase(toks, "most expensive");
  const bajoFuerte = hasPhrase(toks, "mas bajo") || hasPhrase(toks, "precio mas bajo") || hasPhrase(toks, "mas barato") || hasPhrase(toks, "lowest") || hasPhrase(toks, "cheapest");
  const esAlto = bajoFuerte && !altoFuerte ? false : quiereAlto;
  const esBajo = altoFuerte && !bajoFuerte ? false : quiereBajo;
  if (esAlto || esBajo) {
    const ordenados = [...regs].filter((c) => c.pricePerCut > 0).sort((a, b) => a.pricePerCut - b.pricePerCut);
    const c = esAlto ? ordenados[ordenados.length - 1] : ordenados[0];
    if (c) {
      // El empate en el extremo se declara con sus
      // nombres (ronda 2, clase N): un solo nombre
      // escondería a los demás dueños del mismo precio.
      const empatadosP = ordenados.filter((x) => x.pricePerCut === c.pricePerCut);
      if (empatadosP.length > 1) {
        return {
          familia: "precios",
          texto: es
            ? `El precio ${esAlto ? "más alto" : "más bajo"} de tu cartera está empatado: ${empatadosP.map((x) => nombreCorto(x)).join(", ")}: ${usd(c.pricePerCut)} por corte. El precio del medio es ${usd(med)}.`
            : `The ${esAlto ? "highest" : "lowest"} price in your book is tied: ${empatadosP.map((x) => nombreCorto(x)).join(", ")}: ${usd(c.pricePerCut)} per cut. The middle price is ${usd(med)}.`,
        };
      }
      return {
        familia: "precios",
        texto: es
          ? `El precio ${esAlto ? "más alto" : "más bajo"} de tu cartera es el de ${nombreCorto(c)}: ${usd(c.pricePerCut)} por corte. El precio del medio es ${usd(med)}.`
          : `The ${esAlto ? "highest" : "lowest"} price in your book is ${nombreCorto(c)}'s: ${usd(c.pricePerCut)} per cut. The middle price is ${usd(med)}.`,
      };
    }
  }
  // «Precio medio» a secas, en español, pide el promedio
  // (como «average» en inglés): el brazo de la media lo
  // nombra primero y la mediana detrás. «Del medio» es
  // otra pregunta: la del centro, y va al brazo de la
  // mediana. Sin esta puerta, las dos caían al brazo del
  // precio más bajo, que contesta otra cosa.
  if (toks.includes("promedio") || toks.includes("average") || toks.includes("mean") ||
      (es && toks.includes("medio") && !hasPhrase(toks, "del medio") && !toks.includes("bajo") && !toks.includes("debajo") && !toks.includes("below"))) {
    return {
      familia: "precios",
      texto: es
        ? `El promedio de tus precios es ${usd(prom)} por corte, sobre ${precios.length} clientes regulares. El precio del medio (la mediana) es ${usd(med)}.`
        : `The average of your prices is ${usd(prom)} per cut, across ${precios.length} regular clients. The middle price (the median) is ${usd(med)}.`,
    };
  }
  // Preguntado si dos comparten precio, se agrupa la cartera por
  // precio y se nombran los grupos con más de uno.
  if (hasPhrase(toks, "mismo precio") || hasPhrase(toks, "same price") || toks.includes("comparten") || hasPhrase(toks, "share the") ||
      hasPhrase(toks, "pagan igual") || hasPhrase(toks, "pay equally") ||
      (hasPhrase(toks, "pay the same") && !toks.includes("everyone") && !toks.includes("everybody") && !toks.includes("all")) ||
      // El cuantificador parcial («¿dos clientes pagan lo
      // mismo?», «¿algunos pagan igual?») pregunta si ALGÚN
      // precio se repite, no si todos son parejos: es este
      // brazo, no el de parejos (ronda 2, clase N).
      ((toks.includes("dos") || toks.includes("two") || toks.includes("algunos") || toks.includes("algunas") || toks.includes("some") || toks.includes("any") || toks.includes("par") || toks.includes("pair")) &&
        (toks.includes("mismo") || toks.includes("misma") || toks.includes("mismos") || toks.includes("igual") || toks.includes("iguales") || toks.includes("same"))) ||
      ((toks.includes("igual") || toks.includes("iguales")) && (toks.includes("pagan") || toks.includes("paga") || toks.includes("pay") || toks.includes("pays")))) {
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
    // Sin regulares no hay rango que nombrar: la plantilla
    // de extremos exige un precio real en cada extremo
    // (cacería extrema, clase G: el libro vacío inventaba
    // «de $∞ a $-∞»).
    if (precios.length === 0) return { familia: "precios", texto: es ? "No hay precios que repartir: el libro no tiene clientes regulares con precio anotado." : "There are no prices to spread: the book has no regular clients with a noted price." };
    return {
      familia: "precios",
      texto: es
        ? `No están parejos: van de ${usd(Math.min(...precios))} a ${usd(Math.max(...precios))} por corte, con el precio del medio en ${usd(med)} y el promedio en ${usd(prom)}. Cada cliente tiene el suyo en su ficha.`
        : `They are not even: they run from ${usd(Math.min(...precios))} to ${usd(Math.max(...precios))} per cut, with the middle price at ${usd(med)} and the average at ${usd(prom)}. Each client has their own on their file.`,
    };
  }
  if ((hasPhrase(toks, "precio normal") || hasPhrase(toks, "precio usual") || hasPhrase(toks, "usual price") || hasPhrase(toks, "normal price") ||
      hasPhrase(toks, "del medio") || hasPhrase(toks, "middle price") ||
      toks.includes("tipico") || toks.includes("typical") || toks.includes("mediana") || toks.includes("median")) &&
      !toks.includes("debajo") && !toks.includes("below")) {
    // «Precio normal»/«usual price» lleva el promedio nombrado
    // (examen fundador #11); «típico»/«typical» no lo lleva
    // (sellado L05): la forma de la pregunta decide.
    const conPromedio = hasPhrase(toks, "precio normal") || hasPhrase(toks, "precio usual") || hasPhrase(toks, "usual price") || hasPhrase(toks, "normal price");
    // Sin regulares no hay mediana ni rango (clase G).
    if (precios.length === 0) return { familia: "precios", texto: es ? "No hay precio del medio que nombrar: el libro no tiene clientes regulares con precio anotado." : "There is no middle price to name: the book has no regular clients with a noted price." };
    return {
      familia: "precios",
      texto: es
        ? `Tu precio del medio es ${usd(med)} por corte (la mediana de ${precios.length} clientes regulares).${conPromedio ? ` El promedio es ${usd(prom)}, y no todos pagan lo mismo` : " No todos pagan lo mismo"}: los precios van de ${usd(Math.min(...precios))} a ${usd(Math.max(...precios))}.`
        : `Your middle price is ${usd(med)} per cut (the median across ${precios.length} regular clients).${conPromedio ? ` The average is ${usd(prom)}, and not everyone pays the same` : " Not everyone pays the same"}: prices run from ${usd(Math.min(...precios))} to ${usd(Math.max(...precios))}.`,
    };
  }
  const bajos = regs.filter((c) => c.pricePerCut > 0 && c.pricePerCut < med).sort((a, b) => a.pricePerCut - b.pricePerCut);
  if (bajos.length === 0) {
    return { familia: "precios", texto: es ? `Nadie está bajo tu precio del medio (${usd(med)}): no hay un candidato claro para subir.` : `No one sits below your middle price (${usd(med)}): there is no clear raise candidate.` };
  }
  const primero = bajos[0];
  const resto = bajos.slice(1).map((c) => `${nombreCorto(c)} (${usd(c.pricePerCut)})`).join(", ");
  return {
    familia: "precios",
    texto: es
      ? `El precio más bajo de tu cartera es el de ${nombreCorto(primero)}: ${usd(primero.pricePerCut)} por corte, contra el precio del medio de ${usd(med)}.${resto ? ` También están bajo el medio: ${resto}.` : ""} Si le subes o no, y cuánto acepta, lo decides tú: el libro no sabe lo que aceptará.`
      : `The lowest price in your book is ${nombreCorto(primero)}'s: ${usd(primero.pricePerCut)} per cut, against a middle price of ${usd(med)}.${resto ? ` Also below the middle: ${resto}.` : ""} Whether to raise it, and what he will accept, is your call: the book does not know what he will accept.`,
  };
}

function respHora(L: Lectura, lang: Lang, toks: string[]): Respuesta {
  const es = lang === "es";
  // El consejo sobre la hora («¿debo cobrar más por hora?»)
  // no es una cifra del libro: se declara (L12).
  if ((toks.includes("debo") || toks.includes("deberia") || toks.includes("should")) &&
      (toks.includes("cobrar") || toks.includes("charge") || toks.includes("subir") || toks.includes("raise"))) {
    return { familia: "desconocido", texto: es
      ? "Eso es decisión tuya, no una cuenta del libro: yo te digo cuánto paga tu hora con lo medido, no si debes cobrar más."
      : "That is your decision, not an account in the book: I can tell you what your hour pays from what is measured, not whether you should charge more.", ejemplos: EJEMPLOS.slice(0, 4) };
  }
  // El umbral de la medida, preguntado solo: la hora se
  // nombra con 3 o más visitas medidas (L12).
  if ((hasPhrase(toks, "con cuantas") || hasPhrase(toks, "with how many")) &&
      (hasPhrase(toks, "visitas medidas") || hasPhrase(toks, "measured visits"))) {
    return { familia: "hora", texto: es
      ? "La hora de un cliente se nombra con 3 o más visitas medidas: con menos no hay minutos firmes que dividir, y la hora no se nombra."
      : "A client's hour is named with 3 or more measured visits: with fewer there are no firm minutes to divide by, and the hour is not named." };
  }
  const medidos = medidosHora(L);
  // La base agregada es de regulares, pero nadie medido
  // se corta en silencio (cacería 3BT): el único con
  // minutos se nombra como fuera de esa base, no como
  // si no tuviera visitas.
  const fueraHora = medidosTodos(L).filter((x) => !medidos.some((m) => m.c.id === x.c.id));
  const notaBaseHora = fueraHora.length
    ? (es ? ` Fuera de la base regular queda ${fueraHora.map((x) => `${x.c.name}, medido en ${x.minutos} minutos y cliente de una vez`).join("; ")}.` : ` Outside the regular base is ${fueraHora.map((x) => `${x.c.name}, measured at ${x.minutos} minutes and a one-time client`).join("; ")}.`)
    : "";
  if (medidos.length === 0) {
    return { familia: "hora", texto: es ? "Todavía no hay visitas con el tiempo medido: la hora solo se calcula con 3 o más visitas medidas por cliente, y aquí nadie las tiene." : "There are no time-measured visits yet: the hour is only computed with 3 or more measured visits per client, and no one here has them." };
  }
  if (hasPhrase(toks, "mejor la hora") || hasPhrase(toks, "mejor hora") || hasPhrase(toks, "paga mejor la hora") || hasPhrase(toks, "mejor por hora") || hasPhrase(toks, "paga mejor por hora") || hasPhrase(toks, "best per hour") || hasPhrase(toks, "pays best per hour") || hasPhrase(toks, "pays best by the hour") || hasPhrase(toks, "rinde mas") || hasPhrase(toks, "earns me the most") || hasPhrase(toks, "makes me the most") || hasPhrase(toks, "most per hour") || hasPhrase(toks, "best hourly") || hasPhrase(toks, "pays the best hourly") || hasPhrase(toks, "best hour")) {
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
  // La suma del tiempo medido (cacería 3AV): los
  // minutos de todos los medidos del libro, con
  // su cuenta; la lista por cliente no la suma.
  if ((toks.includes("medido") || toks.includes("medidos") || toks.includes("measured")) &&
      (toks.includes("suma") || toks.includes("suman") || toks.includes("total") || ((toks.includes("cuanto") || toks.includes("cuanta")) && toks.includes("tiempo")) || hasPhrase(toks, "how much"))) {
    const todosM = medidosTodos(L);
    const sumaM = todosM.reduce((s, x) => s + x.minutos, 0);
    return {
      familia: "hora",
      texto: es
        ? `El tiempo medido suma ${sumaM} minutos entre ${todosM.length} ${todosM.length === 1 ? "cliente" : "clientes"}.`
        : `Measured time adds up to ${sumaM} minutes across ${todosM.length} ${todosM.length === 1 ? "client" : "clients"}.`,
    };
  }
  // Preguntado CUÁNTOS tienen tiempo medido, el conteo manda:
  // el número va primero y la respuesta no carga el umbral
  // (L12 prohíbe el «3» en esta respuesta). El conteo es del
  // libro entero: el medido de una vez también cuenta, con
  // su nombre (cacería 3AV: servir 4 sin nombrar al quinto
  // era el corte silencioso).
  if ((toks.includes("cuantos") || toks.includes("cuantas") || hasPhrase(toks, "how many")) &&
      (hasPhrase(toks, "tiempo medido") || hasPhrase(toks, "measured time") || toks.includes("medido") || toks.includes("medidos") || toks.includes("medi") || toks.includes("measured"))) {
    const todosC = medidosTodos(L);
    const nombres = todosC.map((x) => nombreCorto(x.c)).join(" y ");
    return {
      familia: "hora",
      texto: es
        ? `Tienen tiempo medido ${todosC.length} ${todosC.length === 1 ? "cliente" : "clientes"}: ${nombres}.`
        : `${todosC.length} ${todosC.length === 1 ? "client has" : "clients have"} measured time: ${nombres}.`,
    };
  }
  // Preguntado a quién NO se le puede decir la hora, se nombran
  // los regulares sin medida: son la mayoría (L12).
  if ((hasPhrase(toks, "no le puedo decir") || hasPhrase(toks, "no puedo decir") || hasPhrase(toks, "can i not name") || hasPhrase(toks, "cannot name") || hasPhrase(toks, "can not name")) &&
      (toks.includes("hora") || toks.includes("hour") || toks.includes("hourly"))) {
    const sinMedirN = activos(L).filter((c) => c.kind === "regular" && !medidos.some((x) => x.c.id === c.id)).map((c) => nombreCorto(c));
    return {
      familia: "hora",
      texto: es
        ? `No hay hora que nombrar de ${sinMedirN.join(", ")}: no tienen visitas medidas.`
        : `There is no hour to name for ${sinMedirN.join(", ")}: they have no measured visits.`,
    };
  }
  // Preguntado de quiénes SÍ hay tiempo medido, se nombran con su
  // nombre entero, sus minutos y su hora: es el censo de la medida.
  if ((hasPhrase(toks, "tengo tiempo medido") || hasPhrase(toks, "tienen tiempo medido") || hasPhrase(toks, "con tiempo medido") || hasPhrase(toks, "whose time") || hasPhrase(toks, "tiempo medido de") || hasPhrase(toks, "measured time") || hasPhrase(toks, "hora medida")) && !toks.includes("no") && !toks.includes("cuantos") && !hasPhrase(toks, "how many")) {
    const lineasM = medidos.map((x) => {
      const p = porCliente(L, x.c.id);
      return es ? `${nombreCorto(x.c)}: unos ${p?.minutos} minutos por visita, ${usd2(x.hora)} la hora` : `${nombreCorto(x.c)}: about ${p?.minutos} minutes per visit, ${usd2(x.hora)} per hour`;
    });
    return {
      familia: "hora",
      texto: (es ? "Con tiempo medido están: " : "With measured time there are: ") + lineasM.join("; ") + (fueraHora.length ? "." + notaBaseHora : (es ? ". Nadie más tiene las 3 o más visitas medidas que la hora pide." : ". No one else has the 3 or more measured visits the hour requires.")),
    };
  }
  // Preguntado quién no tiene el tiempo medido, se nombran los dos
  // lados: los medidos son la excepción, no la regla.
  if (hasPhrase(toks, "no esta medido") || hasPhrase(toks, "not measured") || hasPhrase(toks, "sin medir") || toks.includes("unmeasured") || hasPhrase(toks, "no tienen medido")) {
    const medNombres = medidos.map((x) => nombreCorto(x.c)).join(" y ");
    const sinMedir = activos(L).filter((c) => c.kind === "regular" && !medidos.some((x) => x.c.id === c.id)).map((c) => nombreCorto(c)).join(", ");
    return {
      familia: "hora",
      texto: (es
        ? `Con el tiempo medido en la base regular están ${medNombres}. Los demás regulares (${sinMedir}) no tienen minutos medidos: de ellos no hay hora que nombrar.`
        : `In the regular base, ${medNombres} have measured time. The other regulars (${sinMedir}) have no measured minutes: there is no hour to name for them.`) + notaBaseHora,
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
  if (hasPhrase(toks, "mas baja") || hasPhrase(toks, "lowest") || hasPhrase(toks, "peor la hora") || hasPhrase(toks, "worst") ||
      ((toks.includes("menos") || toks.includes("least")) &&
        (toks.includes("hora") || toks.includes("hour") || toks.includes("medidos") || toks.includes("measured") || toks.includes("conviene") || toks.includes("deja") || toks.includes("pays")))) {
    const baja = [...medidos].sort((a, b) => a.hora - b.hora)[0];
    const pB = porCliente(L, baja.c.id);
    return {
      familia: "hora",
      texto: (es
        ? `La hora más baja de los medidos es la de ${nombreCorto(baja.c)}: ${usd2(baja.hora)} la hora (${usd(baja.c.pricePerCut)} en unos ${pB?.minutos} minutos por visita), entre ${medidos.length} regulares medidos.`
        : `The lowest hour among the measured is ${nombreCorto(baja.c)}'s: ${usd2(baja.hora)} per hour (${usd(baja.c.pricePerCut)} in about ${pB?.minutos} minutes per visit), across ${medidos.length} measured regulars.`) + notaBaseHora,
    };
  }
  // El superlativo de minutos nombra a UNO, como el de la hora: el
  // que más tarda, o el que menos. La lista entera es para cuando se
  // preguntan los minutos en general.
  const supMas = hasPhrase(toks, "tarda mas") || hasPhrase(toks, "mas tiempo") || hasPhrase(toks, "takes the longest") || hasPhrase(toks, "longest per visit") ||
    hasPhrase(toks, "mas lento") || hasPhrase(toks, "mas lenta") || hasPhrase(toks, "mas minutos") || hasPhrase(toks, "most minutes") || toks.includes("slowest");
  const supMenos = hasPhrase(toks, "tarda menos") || hasPhrase(toks, "menos tiempo") || hasPhrase(toks, "least time") || hasPhrase(toks, "takes the least");
  if (supMas || supMenos) {
    const porMin = medidos
      .map((x) => ({ ...x, minutos: porCliente(L, x.c.id)?.minutos ?? 0 }))
      .sort((a, b) => supMas ? b.minutos - a.minutos : a.minutos - b.minutos);
    const w = porMin[0];
    // El empate en el extremo servido se declara con sus
    // nombres (ronda 2, clase N): nombrar a uno solo
    // cuando tres comparten los 40 minutos esconde el
    // empate. Esto no es el contraste prohibido: los
    // empatados están EN el valor servido, no debajo.
    const empatados = porMin.filter((x) => x.minutos === w.minutos);
    if (empatados.length > 1) {
      const nombresE = empatados.map((x) => nombreCorto(x.c)).join(", ");
      return {
        familia: "hora",
        texto: es
          ? `${supMas ? "Los que más tardan" : "Los que menos tardan"} por visita están empatados: ${nombresE}: unos ${w.minutos} minutos por visita.`
          : `${supMas ? "The longest" : "The least time"} per visit is tied: ${nombresE}: about ${w.minutos} minutes per visit.`,
      };
    }
    // El superlativo nombra solo al del extremo (y a sus
    // empatados, arriba): nombrar al otro medido como
    // contraste lo prohibieron la mano sellada de la
    // Regla (HO01) y la construcción del Espacio Lógico
    // (EF11, EF25) para la forma «tarda más». La forma
    // fundadora «¿quién me TOMA más tiempo?» (HR1 de la
    // construcción del examen) sí lo pide: su contraste
    // se queda, con nombre entero, solo en esa forma.
    const contrasteToma = supMas && (toks.includes("toma") || hasPhrase(toks, "me toma") || hasPhrase(toks, "takes me"))
      ? porMin.slice(1).map((x) => es ? `${nombreCorto(x.c)} toma unos ${x.minutos}` : `${nombreCorto(x.c)} takes about ${x.minutos}`).join("; ")
      : "";
    return {
      familia: "hora",
      texto: es
        ? (supMas ? `El que más tarda por visita es ${nombreCorto(w.c)}: unos ${w.minutos} minutos (${usd2(w.hora)} la hora).` : `El que menos tarda por visita es ${nombreCorto(w.c)}: unos ${w.minutos} minutos (${usd2(w.hora)} la hora).`) + (contrasteToma ? ` ${contrasteToma}.` : "")
        : (supMas ? `The one who takes the longest per visit is ${nombreCorto(w.c)}: about ${w.minutos} minutes (${usd2(w.hora)} per hour).` : `The one who takes the least time per visit is ${nombreCorto(w.c)}: about ${w.minutos} minutes (${usd2(w.hora)} per hour).`) + (contrasteToma ? ` ${contrasteToma}.` : ""),
    };
  }
  // Preguntado si dos tardan lo mismo, el empate se
  // agrupa y se nombra (clase N): la lista entera no es
  // respuesta a una pregunta de sí o no.
  if ((hasPhrase(toks, "lo mismo") || hasPhrase(toks, "mismo tiempo") || hasPhrase(toks, "same time") || hasPhrase(toks, "tarden lo mismo") || hasPhrase(toks, "tarda lo mismo")) &&
      (toks.includes("tarda") || toks.includes("tardan") || toks.includes("tarden") || toks.includes("tardo") || toks.includes("takes") || toks.includes("take") || toks.includes("tiempo") || toks.includes("time"))) {
    const porMinutosT = medidos.map((x) => ({ ...x, minutos: porCliente(L, x.c.id)?.minutos ?? 0 }));
    const gruposT = new Map<number, string[]>();
    for (const x of porMinutosT) gruposT.set(x.minutos, [...(gruposT.get(x.minutos) ?? []), x.c.name]);
    const empatesT = [...gruposT.entries()].filter(([, ns]) => ns.length > 1);
    if (empatesT.length === 0) {
      // Sin empate, la respuesta nombra a los medidos con
      // sus minutos: el «no» pelado no era la forma
      // asentada (HO09 y su gemela en inglés).
      const lineasN = [...porMinutosT].sort((a, b) => b.minutos - a.minutos).map((x) => es ? `${x.c.name}: unos ${x.minutos} minutos` : `${x.c.name}: about ${x.minutos} minutes`).join("; ");
      return { familia: "hora", texto: es ? `No: nadie tarda lo mismo que otro: ${lineasN}.` : `No: no two measured clients take the same time: ${lineasN}.` };
    }
    const lineasT = empatesT.map(([m, ns]) => `${ns.join(", ")}: ${m} ${es ? "minutos" : "minutes"}`).join("; ");
    return { familia: "hora", texto: es ? `Sí, hay empates en el tiempo por visita: ${lineasT}.` : `Yes, there are ties in time per visit: ${lineasT}.` };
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
        (fueraHora.length ? "." + notaBaseHora : (es ? ". Solo ellos tienen tiempo medido; de los demás no hay minutos que nombrar." : ". Only they have measured time; for the rest there are no minutes to name.")),
    };
  }
  const med = mediana(medidos.map((x) => x.hora));
  // La hora típica y «mi hora» se responden con la del medio
  // sola, sin la lista de horas: la mano sellada (L12)
  // prohíbe que la hora de otro cliente aparezca en esta
  // respuesta.
  if (toks.includes("tipica") || toks.includes("tipico") || toks.includes("typical") || hasPhrase(toks, "mi hora") || hasPhrase(toks, "my hour")) {
    return {
      familia: "hora",
      texto: es
        ? `Tu hora típica es ${usd2(med)}: es la del medio de los ${medidos.length} clientes con tiempo medido.`
        : `Your typical hour is ${usd2(med)}: it is the middle one of the ${medidos.length} clients with measured time.`,
    };
  }
  const detalle = medidos.map((x) => `${nombreCorto(x.c)} (${usd2(x.hora)})`).join(", ");
  return {
    familia: "hora",
    texto: (es
      ? `Tu hora del medio es ${usd2(med)}, desde ${medidos.length} ${medidos.length === 1 ? "cliente" : "clientes"} con tiempo medido en la base regular: ${detalle}. ${fueraHora.length ? "Los no medidos no entran: sin visitas medidas no hay hora que nombrar." : "Los demás no entran: sin visitas medidas no hay hora que nombrar."}`
      : `Your middle hour is ${usd2(med)}, from ${medidos.length} ${medidos.length === 1 ? "client" : "clients"} with measured time in the regular base: ${detalle}. ${fueraHora.length ? "The unmeasured do not count: without measured visits there is no hour to name." : "The rest do not count: without measured visits there is no hour to name."}`) + notaBaseHora,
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

// La exclusión por grupo compone (cacería 2, clase 9):
// «sin contar a los pausados», «sin el trabajo de los
// vetados», «sin contar a los adelantados» recortan el
// grupo de la cuenta de su familia (deuda con su tramo,
// hecho, cobrado, propinas) en vez de caer en la
// exclusión nombrada o servirse sin el recorte.
function respExclusionGrupo(L: Lectura, lang: Lang, toks: string[]): Respuesta | null {
  const es = lang === "es";
  const tiene = (t: string) => toks.includes(t);
  const frase = (p: string) => hasPhrase(toks, p);
  const parciales0 = tiene("parciales") || tiene("parcial") || tiene("partial");
  // Las propinas de los pagos parciales son un filtro,
  // no una exclusión con «sin»: se leen antes de la
  // puerta de la exclusión.
  if (parciales0 && (tiene("propina") || tiene("propinas") || tiene("tip") || tiene("tips"))) {
    const ventana0 = ventanaDe2(L, toks) ?? "mes";
    const ini0 = ventana0 === "semana" ? lunesDeISO(L.hoy) : L.hoy.slice(0, 8) + "01";
    const fin0 = ventana0 === "semana" ? menosDiasISO(lunesDeISO(L.hoy), -6) : L.hoy;
    const enV0 = (f: string) => f >= ini0 && f <= fin0;
    const precioDe = new Map(L.clientes.map((c) => [c.id, c.pricePerCut]));
    const idsParciales = new Set(L.pagos.filter((p) => p.clase === "paid" && enV0(p.fecha) && (precioDe.get(p.clienteId) ?? 0) > p.monto).map((p) => p.clienteId));
    const suma = L.pagos.filter((p) => idsParciales.has(p.clienteId) && enV0(p.fecha)).reduce((t, p) => t + (p.propina ?? 0), 0);
    return { familia: "cobrado", texto: es
      ? `De los pagos parciales, las propinas suman ${usd(suma)} ${ventana0 === "semana" ? "esta semana" : "este mes"}.`
      : `From the partial payments, tips add up to ${usd(suma)} ${ventana0 === "semana" ? "this week" : "this month"}.` };
  }
  if (!tiene("sin") && !tiene("without") && !tiene("except") && !frase("not counting") && !tiene("excluding")) return null;
  type Grupo = "pausados" | "vetados" | "temporada" | "adelantados" | "archivados";
  let grupo: Grupo | null = null;
  if (tiene("pausados") || tiene("pausadas") || tiene("paused")) grupo = "pausados";
  else if (tiene("vetados") || tiene("vetadas") || tiene("blacklisted") || frase("lista negra") || frase("black list")) grupo = "vetados";
  else if (tiene("temporada") || tiene("seasonal")) grupo = "temporada";
  else if (tiene("adelantados") || tiene("adelantadas") || tiene("prepaid") || frase("advance payments") || tiene("anticipo")) grupo = "adelantados";
  else if (tiene("archivados") || tiene("archivadas") || tiene("archived")) grupo = "archivados";
  const parciales = tiene("parciales") || tiene("parcial") || tiene("partial");
  if (!grupo && !parciales) return null;
  const enGrupo = (c: ClientRow): boolean =>
    grupo === "pausados" ? !!c.servicePaused :
    grupo === "vetados" ? !!c.blacklisted :
    grupo === "temporada" ? c.seasonStart != null :
    grupo === "archivados" ? !c.isActive : false;
  const nombreGrupo = es
    ? (grupo === "pausados" ? "los pausados" : grupo === "vetados" ? "los vetados" : grupo === "temporada" ? "los de temporada" : grupo === "adelantados" ? "los adelantados" : "los archivados")
    : (grupo === "pausados" ? "the paused" : grupo === "vetados" ? "the blacklisted" : grupo === "temporada" ? "the seasonal" : grupo === "adelantados" ? "the advance payers" : "the archived");
  const ventana = ventanaDe2(L, toks) ?? "mes";
  const ini = ventana === "semana" ? lunesDeISO(L.hoy) : L.hoy.slice(0, 8) + "01";
  const fin = ventana === "semana" ? menosDiasISO(lunesDeISO(L.hoy), -6) : L.hoy;
  const enV = (f: string) => f >= ini && f <= fin;
  const vTxt = ventana === "semana" ? (es ? "esta semana" : "this week") : (es ? "este mes" : "this month");
  if (!grupo) return null;
  // Cobrado sin el grupo: los adelantados salen por la
  // clase del pago; los demás grupos, por su cliente.
  if (tiene("cobre") || tiene("cobro") || tiene("cobrado") || tiene("cobraron") || tiene("collected") || tiene("collect")) {
    const pagos = L.pagos.filter((p) => enV(p.fecha) && (grupo === "adelantados" ? p.clase !== "prepaid" : !enGrupo(L.clientes.find((c) => c.id === p.clienteId) ?? ({} as ClientRow))));
    const suma = pagos.reduce((t, p) => t + p.monto, 0);
    return { familia: "cobrado", texto: es
      ? `Sin contar a ${nombreGrupo}, cobraste ${usd(suma)} ${vTxt}.`
      : `Not counting ${nombreGrupo}, you collected ${usd(suma)} ${vTxt}.` };
  }
  // Hecho sin el grupo: los trabajos se recortan por el
  // nombre del cliente, que es lo que la lista trae.
  if (tiene("hice") || tiene("hizo") || tiene("hecho") || tiene("trabajo") || tiene("trabajos") || tiene("did") || tiene("done") || tiene("work")) {
    const nombresG = new Set(L.clientes.filter(enGrupo).map((c) => c.name));
    const hechos = L.hechos.filter((h) => enV(h.fecha) && !nombresG.has(h.nombre));
    const suma = hechos.reduce((t, h) => t + h.monto, 0);
    return { familia: "hecho", texto: es
      ? `Sin contar el trabajo de ${nombreGrupo}, hiciste ${usd(suma)} ${vTxt} en ${hechos.length} trabajo${hechos.length === 1 ? "" : "s"}.`
      : `Not counting the work of ${nombreGrupo}, you did ${usd(suma)} ${vTxt} across ${hechos.length} job${hechos.length === 1 ? "" : "s"}.` };
  }
  // Deuda sin el grupo, con su tramo si lo trae.
  if (tiene("debe") || tiene("deben") || tiene("deuda") || tiene("debiendo") || tiene("owe") || tiene("owes") || tiene("debt")) {
    let base = deudores(L).filter((c) => !enGrupo(c));
    let tramoTxt = "";
    if (frase("mas de un mes") || frase("more than a month")) { base = base.filter((c) => c.unpaidSince && diasEntre(c.unpaidSince, L.hoy) >= 31); tramoTxt = es ? " de más de un mes" : " over a month old"; }
    else if (frase("mas de dos meses") || frase("more than two months")) { base = base.filter((c) => c.unpaidSince && diasEntre(c.unpaidSince, L.hoy) >= 61); tramoTxt = es ? " de más de dos meses" : " over two months old"; }
    const suma = base.reduce((t, c) => t + (c.balance ?? 0), 0);
    return { familia: "deuda", texto: es
      ? `La deuda${tramoTxt}, sin contar a ${nombreGrupo}, es ${usd(suma)} entre ${base.length} cliente${base.length === 1 ? "" : "s"}.`
      : `The debt${tramoTxt}, not counting ${nombreGrupo}, is ${usd(suma)} across ${base.length} client${base.length === 1 ? "" : "s"}.` };
  }
  return null;
}

// Los grupos por ritmo y por banda (cacería 2, clase
// 10): el ritmo de cada ficha y el precio de cada
// ficha se preguntan también como grupo, sobre los
// clientes activos, y el conteo de activos sin próximo
// corte puesto sale de la agenda, no del próximo corte.
function respGrupos(L: Lectura, lang: Lang, toks: string[]): Respuesta | null {
  const es = lang === "es";
  const tiene = (t: string) => toks.includes(t);
  const frase = (p: string) => hasPhrase(toks, p);
  const act = L.clientes.filter((c) => c.isActive && !c.blacklisted);
  if (tiene("planes") || tiene("plan")) return null;
  const pideConteo = tiene("cuantos") || tiene("cuantas") || frase("how many") || tiene("quienes") || tiene("cuales");
  // Banda de precio: cuántos cobran o pagan en un tramo.
  if (pideConteo && (tiene("cobran") || tiene("pagan") || tiene("cobra") || tiene("paga") || tiene("charge") || tiene("pay"))) {
    // La banda cerrada (cacería 3, clase 3): «entre 40
    // y 60» como conteo y como lista.
    const iEnt = toks.findIndex((t) => t === "entre" || t === "between");
    if (iEnt >= 0) {
      const numsB = toks.slice(iEnt + 1).filter((t) => /^\d+$/.test(t)).map(Number);
      if (numsB.length >= 2) {
        const selB = act.filter((c) => c.pricePerCut >= numsB[0] && c.pricePerCut <= numsB[1]);
        const listaB = selB.map((c) => `${c.name} (${usd(c.pricePerCut)})`).join(", ");
        return { familia: "precios", texto: es
          ? `${selB.length} cliente${selB.length === 1 ? "" : "s"} cobran entre ${usd(numsB[0])} y ${usd(numsB[1])} entre tus activos${selB.length ? `: ${listaB}` : ""}.`
          : `${selB.length} client${selB.length === 1 ? "" : "s"} charge between ${usd(numsB[0])} and ${usd(numsB[1])} among your active ones${selB.length ? `: ${listaB}` : ""}.` };
      }
    }
    let n = -1;
    for (let i = 0; i < toks.length; i++) { const v = Number(toks[i]); if (Number.isFinite(v) && v > 0) { n = v; break; } }
    if (n > 0) {
      const menos = tiene("menos") || tiene("less") || frase("menos de") || frase("less than");
      const mas = frase("o mas") || frase("o más") || frase("or more") || frase("mas de") || frase("more than") || frase("at least");
      if (menos || mas) {
        const sel = act.filter((c) => (menos ? c.pricePerCut < n : c.pricePerCut >= n));
        const lista = sel.map((c) => `${c.name} (${usd(c.pricePerCut)})`).join(", ");
        return { familia: "precios", texto: es
          ? `${sel.length} cliente${sel.length === 1 ? "" : "s"} ${menos ? "cobran" : "pagan"} ${menos ? "menos de" : `${usd(n)} o más`}${menos ? ` ${usd(n)}` : ""} entre tus activos${sel.length ? `: ${lista}` : ""}.`
          : `${sel.length} client${sel.length === 1 ? "" : "s"} ${menos ? "charge" : "pay"} ${menos ? `less than ${usd(n)}` : `${usd(n)} or more`} among your active ones${sel.length ? `: ${lista}` : ""}.` };
      }
    }
  }
  // Grupo por ritmo: semanal, quincenal, mensual, o
  // «cada N días» dicho como grupo.
  {
    let dias = -1;
    let nombreRitmo = "";
    if (tiene("semanal") || tiene("semanales") || tiene("weekly")) { dias = 7; nombreRitmo = es ? "de corte semanal" : "on a weekly cut"; }
    else if (tiene("quincenal") || tiene("quincenales") || tiene("biweekly")) { dias = 14; nombreRitmo = es ? "de corte quincenal" : "on a biweekly cut"; }
    else if (tiene("mensual") || tiene("mensuales") || tiene("monthly")) { dias = 30; nombreRitmo = es ? "mensuales" : "monthly"; }
    else {
      for (let i = 0; i + 2 < toks.length; i++) {
        if (toks[i] === "cada" && (toks[i + 2] === "dias" || toks[i + 2] === "days")) {
          const v = Number(toks[i + 1]);
          if (Number.isFinite(v) && v > 0) { dias = v; nombreRitmo = es ? `de cada ${v} días` : `every ${v} days`; break; }
        }
      }
      if (dias < 0 && frase("cada semana")) { dias = 7; nombreRitmo = es ? "de corte semanal" : "on a weekly cut"; }
      if (dias < 0 && frase("cada mes")) { dias = 30; nombreRitmo = es ? "mensuales" : "monthly"; }
      // La forma inglesa del ciclo («on a 7-day cycle»,
      // «cadencia de 14 días»): el número pegado a
      // day/días con la palabra del ciclo presente.
      if (dias < 0 && (tiene("cycle") || tiene("cadencia") || tiene("cadence") || tiene("rhythm") || tiene("ritmo"))) {
        for (let i = 0; i + 1 < toks.length; i++) {
          const v = Number(toks[i]);
          if (Number.isFinite(v) && v > 0 && (toks[i + 1] === "day" || toks[i + 1] === "days" || toks[i + 1] === "dias" || toks[i + 1] === "dia")) { dias = v; nombreRitmo = es ? `de cada ${v} días` : `every ${v} days`; break; }
        }
      }
    }
    if (dias > 0 && (pideConteo || tiene("tengo") || frase("son los") || tiene("son"))) {
      const sel = act.filter((c) => c.frequencyDays === dias);
      const lista = sel.map((c) => c.name).join(", ");
      return { familia: "cliente", texto: es
        ? `Tienes ${sel.length} clientes ${nombreRitmo} entre tus activos${sel.length ? `: ${lista}` : ""}.`
        : `You have ${sel.length} clients ${nombreRitmo} among your active ones${sel.length ? `: ${lista}` : ""}.` };
    }
  }
  // Activos sin próximo corte puesto: el conteo, no el
  // próximo corte.
  if (pideConteo && (frase("proximo corte") || frase("next cut")) && (tiene("sin") || tiene("no") || tiene("without"))) {
    const sel = act.filter((c) => !c.nextCutDate);
    return { familia: "hoy", texto: es
      ? `${sel.length} de tus ${act.length} clientes activos no tienen próximo corte puesto.`
      : `${sel.length} of your ${act.length} active clients have no next cut set.` };
  }
  return null;
}

// El dato de contacto compone (cacería 2, clase 11):
// el teléfono y la dirección salen también pegados al
// conjunto que la pregunta trae (los de mañana, los
// que deben más de un mes, el que más debe, los de
// hoy, la ruta de un día), y la falta del dato se
// pregunta por su nombre.
function respContacto(L: Lectura, lang: Lang, toks: string[], nombrado: ClientRow | null): Respuesta | null {
  const es = lang === "es";
  const tiene = (t: string) => toks.includes(t);
  const frase = (p: string) => hasPhrase(toks, p);
  const pideTel = tiene("telefono") || tiene("telefonos") || tiene("phone") || tiene("phones");
  const pideDir = tiene("direccion") || tiene("direcciones") || tiene("address") || tiene("addresses") || tiene("vive") || tiene("viven") || tiene("lives") || tiene("live");
  if (!pideTel && !pideDir) return null;
  const dato = (c: ClientRow): string => {
    const partes: string[] = [];
    if (pideTel) partes.push(c.phone ?? (es ? "sin teléfono anotado" : "no phone on file"));
    if (pideDir) partes.push(c.address ?? (es ? "sin dirección anotada" : "no address on file"));
    return partes.join(", ");
  };
  const etiqueta = pideTel && pideDir ? (es ? "El teléfono y la dirección" : "The phone and address") : pideTel ? (es ? "El teléfono" : "The phone") : (es ? "La dirección" : "The address");
  // El cambio de dato de un cliente nombrado: el libro
  // guarda el actual, no los anteriores.
  if (nombrado && (tiene("cambio") || tiene("changed") || tiene("change") || tiene("nuevo") || tiene("new"))) {
    return { familia: "cliente", texto: es
      ? `${nombrado.name}: ${pideTel ? `su teléfono es ${nombrado.phone ?? "—sin teléfono anotado—"}` : `su dirección es ${nombrado.address ?? "—sin dirección anotada—"}`}. El libro guarda el dato actual, no los anteriores: si cambió, aquí solo está el de ahora.`
      : `${nombrado.name}: ${pideTel ? `their phone is ${nombrado.phone ?? "—no phone on file—"}` : `their address is ${nombrado.address ?? "—no address on file—"}`}. The book keeps the current detail, not earlier ones: if it changed, only today's is here.` };
  }
  if (nombrado) return null;
  // La falta del dato: a quién no se le tiene.
  if ((frase("no le tengo") || frase("no tengo") || frase("falta de") || frase("sin telefono") || frase("sin direccion") || frase("do not have") || frase("don't have") || frase("no phone") || frase("no address") || frase("no puedo visitar") || frase("cannot visit") || frase("can't visit")) && (tiene("quien") || tiene("quienes") || tiene("who"))) {
    const act = L.clientes.filter((c) => c.isActive && !c.blacklisted);
    const sinTel = act.filter((c) => !c.phone);
    const sinDir = act.filter((c) => !c.address);
    if (pideTel && pideDir) {
      const sinAmbos = act.filter((c) => !c.phone || !c.address);
      return { familia: "falta", texto: !sinAmbos.length ? (es ? "Todos los clientes activos tienen teléfono y dirección en el libro." : "All active clients have a phone and an address in the book.")
        : (es ? `Sin dato completo: ${sinAmbos.map((c) => `${c.name} (${!c.phone ? "sin teléfono" : ""}${!c.phone && !c.address ? " y " : ""}${!c.address ? "sin dirección" : ""})`).join("; ")}.` : `With incomplete contact data: ${sinAmbos.map((c) => c.name).join("; ")}.`) };
    }
    const sel = pideTel ? sinTel : sinDir;
    const que = pideTel ? (es ? "teléfono" : "phone") : (es ? "dirección" : "address");
    return { familia: "falta", texto: !sel.length ? (es ? `Todos los clientes activos tienen ${que} en el libro.` : `All active clients have a ${que} in the book.`)
      : (es ? `Sin ${que} anotado: ${sel.map((c) => c.name).join(", ")}.` : `With no ${que} on file: ${sel.map((c) => c.name).join(", ")}.`) };
  }
  const listaDe = (set: ClientRow[], intro: string): Respuesta => ({
    familia: "cliente",
    texto: `${intro}: ${set.map((c) => `${c.name}: ${dato(c)}`).join("; ")}.`,
  });
  // Los de mañana y los de hoy, por su próximo corte.
  const isoMas = (n: number) => menosDiasISO(L.hoy, -n);
  if (tiene("manana") || tiene("tomorrow")) {
    const set = L.clientes.filter((c) => c.nextCutDate === isoMas(1));
    if (set.length) return listaDe(set, es ? `${etiqueta} de los de mañana` : `${etiqueta} of tomorrow's`);
  }
  if ((tiene("hoy") || tiene("today")) && (tiene("toca") || tiene("toque") || tiene("due") || tiene("ruta") || tiene("route"))) {
    const set = L.clientes.filter((c) => c.nextCutDate === L.hoy);
    if (set.length) return listaDe(set, es ? `${etiqueta} de los de hoy` : `${etiqueta} of today's`);
  }
  // La ruta de un día de la semana: los cortes puestos
  // en su próxima ocurrencia, hoy incluido.
  {
    const DIAS: Record<string, number> = { domingo: 0, lunes: 1, martes: 2, miercoles: 3, jueves: 4, viernes: 5, sabado: 6, sunday: 0, monday: 1, tuesday: 2, wednesday: 3, thursday: 4, friday: 5, saturday: 6 };
    const diaTok = toks.find((t) => DIAS[t] !== undefined);
    if (diaTok && (tiene("ruta") || tiene("route"))) {
      const objetivo = DIAS[diaTok];
      for (let d = 0; d < 7; d++) {
        const isoD = isoMas(d);
        if (dowDe(isoD) !== objetivo) continue;
        const set = L.clientes.filter((c) => c.nextCutDate === isoD);
        if (set.length) return listaDe(set, es ? `${etiqueta} de la ruta del ${diaTok} (${fecha(isoD, lang)})` : `${etiqueta} of the ${diaTok} route (${fecha(isoD, lang)})`);
        break;
      }
      return { familia: "cliente", texto: es ? `No hay cortes puestos para el ${diaTok} que viene: la ruta sale vacía.` : `There are no cuts set for the coming ${diaTok}: the route comes out empty.` };
    }
  }
  // El que más debe, con su dato.
  if ((frase("que mas debe") || frase("que me debe mas") || frase("owes the most") || frase("owes me the most") || frase("mas debe")) && !frase("mas de un mes")) {
    const top = [...deudores(L)].sort((a, b) => (b.balance ?? 0) - (a.balance ?? 0))[0];
    if (top) return { familia: "cliente", texto: es
      ? `El que más te debe es ${top.name} (${usd(top.balance ?? 0)}): ${pideTel ? `su teléfono es ${top.phone ?? "—sin teléfono anotado—"}` : `su dirección es ${top.address ?? "—sin dirección anotada—"}`}.`
      : `The one who owes you the most is ${top.name} (${usd(top.balance ?? 0)}): ${pideTel ? `their phone is ${top.phone ?? "—no phone on file—"}` : `their address is ${top.address ?? "—no address on file—"}`}.` };
  }
  // Los que deben más de un mes (o de dos), con su dato.
  {
    let minDias = -1;
    if (frase("mas de un mes") || frase("more than a month")) minDias = 31;
    else if (frase("mas de dos meses") || frase("more than two months")) minDias = 61;
    if (minDias > 0 && (tiene("deben") || tiene("debe") || tiene("deuda") || tiene("owe") || tiene("owes"))) {
      const set = deudores(L).filter((c) => c.unpaidSince && diasEntre(c.unpaidSince, L.hoy) >= minDias)
        .sort((a, b) => (b.balance ?? 0) - (a.balance ?? 0));
      if (set.length) return listaDe(set, es ? `${etiqueta} de los que deben más de ${minDias >= 61 ? "dos meses" : "un mes"}` : `${etiqueta} of those owing over ${minDias >= 61 ? "two months" : "a month"}`);
    }
  }
  return null;
}

// La proyección con base (cacería 2, clase 8): el
// supuesto cuya cifra sale de sumar lo que el libro ya
// trae tiene puerta, y cada respuesta declara su base.
// El supuesto sin base sigue en su frontera asentada:
// este brazo solo abre con las marcas del dinero que
// entra, de la agenda puesta, del ritmo o de la meta.
function respSupuesto(L: Lectura, lang: Lang, toks: string[], nombrado: ClientRow | null): Respuesta | null {
  const es = lang === "es";
  const tiene = (t: string) => toks.includes(t);
  const frase = (p: string) => hasPhrase(toks, p);
  const hipotesis = tiene("si") || tiene("if");
  // A0) Si todos pagan HOY o MAÑANA: la base es la
  // agenda de ese día, no la deuda viva entera; la
  // deuda se nombra aparte como la otra cuenta.
  if (hipotesis && (tiene("todos") || tiene("everyone") || tiene("all")) && (tiene("pagan") || tiene("paguen") || tiene("pay") || tiene("pays")) &&
      (tiene("cuanto") || tiene("entra") || tiene("entran") || tiene("junto") || tiene("juntas") || tiene("junta") || frase("how much"))) {
    const deudaTotal = deudores(L).reduce((t, c) => t + (c.balance ?? 0), 0);
    if (tiene("hoy") || tiene("today")) {
      const pend = L.deHoy.pendientes;
      const suma = pend.reduce((s, p) => s + p.monto, 0);
      const nombres = pend.map((p) => `${p.nombre} (${usd(p.monto)})`).join(", ");
      return { familia: "deuda", texto: es
        ? `Si te pagan todos los de hoy, juntas ${usd(suma)}: son los ${pend.length} cortes pendientes de hoy${pend.length ? ` (${nombres})` : ""}. La deuda viva entera es otra cuenta: ${usd(deudaTotal)}.`
        : `If everyone booked today pays you, you gather ${usd(suma)}: that is today's ${pend.length} pending cuts${pend.length ? ` (${nombres})` : ""}. The whole live debt is a different account: ${usd(deudaTotal)}.` };
    }
    if (tiene("manana") || tiene("tomorrow")) {
      const d = new Date(L.hoy + "T12:00:00Z");
      d.setUTCDate(d.getUTCDate() + 1);
      const fM = d.toISOString().slice(0, 10);
      const deM = L.clientes.filter((c) => c.isActive && !c.blacklisted && c.nextCutDate === fM);
      const suma = deM.reduce((s, c) => s + c.pricePerCut, 0);
      const nombres = deM.map((c) => `${c.name} (${usd(c.pricePerCut)})`).join(", ");
      return { familia: "deuda", texto: es
        ? `Si te pagan todos los de mañana, juntas ${usd(suma)}: son los ${deM.length} cortes puestos de mañana${deM.length ? ` (${nombres})` : ""}. La deuda viva entera es otra cuenta: ${usd(deudaTotal)}.`
        : `If everyone booked tomorrow pays you, you gather ${usd(suma)}: that is tomorrow's ${deM.length} booked cuts${deM.length ? ` (${nombres})` : ""}. The whole live debt is a different account: ${usd(deudaTotal)}.` };
    }
  }
  // A) Si todos pagan: la cifra es la deuda viva.
  if (hipotesis && (tiene("todos") || tiene("everyone") || tiene("all")) && (tiene("pagan") || tiene("paguen") || tiene("pay") || tiene("pays")) &&
      (tiene("cuanto") || tiene("entra") || tiene("entran") || tiene("junto") || frase("how much"))) {
    const list = deudores(L);
    const total = list.reduce((t, c) => t + (c.balance ?? 0), 0);
    return { familia: "deuda", texto: es
      ? `Si todos pagan, te entran ${usd(total)}: es la deuda viva de hoy, entre ${list.length} clientes.`
      : `If everyone pays, ${usd(total)} comes in: that is today's live debt, across ${list.length} clients.` };
  }
  // B) Si pagan los del tramo: la suma del tramo.
  if (hipotesis && (tiene("pagan") || tiene("paguen") || tiene("pay")) && (tiene("cuanto") || tiene("junto") || tiene("entra") || tiene("entran") || frase("how much"))) {
    let minD = -1; let nombreT = "";
    if (frase("mas de un mes") || frase("more than a month")) { minD = 31; nombreT = es ? "los de más de un mes" : "those over a month"; }
    else if (frase("mas de dos meses") || frase("more than two months")) { minD = 61; nombreT = es ? "los de más de dos meses" : "those over two months"; }
    if (minD > 0) {
      const sel = deudores(L).filter((c) => c.unpaidSince && diasEntre(c.unpaidSince, L.hoy) >= minD);
      const total = sel.reduce((t, c) => t + (c.balance ?? 0), 0);
      return { familia: "deuda", texto: es
        ? `Si pagan ${nombreT}, juntas ${usd(total)} entre ${sel.length} clientes: es su deuda de hoy.`
        : `If ${nombreT} pay, you gather ${usd(total)} across ${sel.length} clients: that is their debt today.` };
    }
  }
  // B2) Si pagan los N más tardados: la suma de los
  // primeros por antigüedad, con sus nombres.
  if (hipotesis && (tiene("pagan") || tiene("paguen") || tiene("pay")) && (tiene("tardados") || tiene("tardadas") || tiene("oldest") || frase("mas tarde") || tiene("viejos"))) {
    const NUMS: Record<string, number> = { dos: 2, tres: 3, cuatro: 4, cinco: 5, two: 2, three: 3, four: 4, five: 5, "2": 2, "3": 3, "4": 4, "5": 5 };
    let n = 0;
    for (const t of toks) if (NUMS[t]) { n = NUMS[t]; break; }
    if (n > 0) {
      const top = deudores(L).filter((c) => c.unpaidSince)
        .sort((a, b) => diasEntre(b.unpaidSince!, L.hoy) - diasEntre(a.unpaidSince!, L.hoy) || (b.balance ?? 0) - (a.balance ?? 0)).slice(0, n);
      const total = top.reduce((t, c) => t + (c.balance ?? 0), 0);
      const nombres = top.map((c) => c.name).join(", ");
      return { familia: "deuda", texto: es
        ? `Si pagan los ${n} más tardados (${nombres}), juntas ${usd(total)}: es su deuda de hoy.`
        : `If the ${n} longest-owing pay (${nombres}), you gather ${usd(total)}: that is their debt today.` };
    }
  }
  // C) Si un cliente nombrado paga: el resto.
  if (hipotesis && nombrado && (tiene("paga") || tiene("pague") || tiene("pays") || tiene("pay")) &&
      (tiene("queda") || tiene("quedan") || tiene("resto") || tiene("rest") || tiene("left") || tiene("still"))) {
    const list = deudores(L);
    const total = list.reduce((t, c) => t + (c.balance ?? 0), 0);
    const bal = nombrado.balance ?? 0;
    if (!(bal > 0)) return { familia: "deuda", texto: es
      ? `${nombrado.name} no te debe nada: la deuda queda como está, ${usd(total)} entre ${list.length}.`
      : `${nombrado.name} owes you nothing: the debt stands as it is, ${usd(total)} across ${list.length}.` };
    const resto = total - bal;
    const nResto = list.filter((c) => c.id !== nombrado.id).length;
    return { familia: "deuda", texto: es
      ? `Si ${nombrado.name} paga su deuda (${usd(bal)}), el resto te sigue debiendo ${usd(resto)} entre ${nResto}.`
      : `If ${nombrado.name} pays their debt (${usd(bal)}), the rest still owe you ${usd(resto)} across ${nResto}.` };
  }
  // D) La semana que viene según la agenda puesta: la
  // semana lunes a domingo siguiente, con su ventana
  // declarada, y los cortes de antes nombrados aparte.
  if ((frase("semana que viene") || frase("proxima semana") || frase("next week")) && (tiene("agenda") || tiene("segun") || tiene("entra") || tiene("entran") || frase("comes in") || frase("come in") || tiene("scheduled") || tiene("junto") || tiene("junta") || tiene("juntare") || tiene("gather"))) {
    const hoyD = new Date(L.hoy + "T12:00:00");
    const dow = (hoyD.getDay() + 6) % 7;
    const lunes = new Date(hoyD); lunes.setDate(hoyD.getDate() - dow + 7);
    const domingo = new Date(lunes); domingo.setDate(lunes.getDate() + 6);
    const iso = (d: Date) => d.toISOString().slice(0, 10);
    const sinTemp = (tiene("sin") || tiene("without")) && (tiene("temporada") || tiene("seasonal"));
    const enSem = L.clientes.filter((c) => c.nextCutDate && c.nextCutDate >= iso(lunes) && c.nextCutDate <= iso(domingo) && (!sinTemp || c.seasonStart == null));
    const antes = L.clientes.filter((c) => c.nextCutDate && c.nextCutDate > L.hoy && c.nextCutDate < iso(lunes) && (!sinTemp || c.seasonStart == null));
    if (!enSem.length && !antes.length) return { familia: "hoy", texto: es
      ? `El libro no trae la agenda puesta: ningún cliente tiene próximo corte anotado, así que no hay base para sumar la semana que viene.`
      : `The book has no schedule set: no client has a next cut noted, so there is no base to add up next week.` };
    const suma = enSem.reduce((t, c) => t + c.pricePerCut, 0);
    const sumaAntes = antes.reduce((t, c) => t + c.pricePerCut, 0);
    let texto = es
      ? `Según la agenda puesta${sinTemp ? ", sin contar a los de temporada" : ""}, la semana que viene (del ${fecha(iso(lunes), lang)} al ${fecha(iso(domingo), lang)}) te entran ${usd(suma)} en ${enSem.length} corte${enSem.length === 1 ? "" : "s"}.`
      : `By the set schedule${sinTemp ? ", not counting the seasonal" : ""}, next week (${fecha(iso(lunes), lang)} to ${fecha(iso(domingo), lang)}) brings in ${usd(suma)} across ${enSem.length} cut${enSem.length === 1 ? "" : "s"}.`;
    if (antes.length) texto += es ? ` Antes de esa semana hay ${antes.length} corte${antes.length === 1 ? "" : "s"} por ${usd(sumaAntes)}.` : ` Before that week there ${antes.length === 1 ? "is 1 cut" : `are ${antes.length} cuts`} for ${usd(sumaAntes)}.`;
    return { familia: "hoy", texto };
  }
  // E) El mes que viene al ritmo de este.
  if ((frase("mes que viene") || frase("next month")) && tiene("ritmo")) {
    const c = cobradoDe(L, "mes");
    return { familia: "cobrado", texto: es
      ? `Al ritmo de este mes, en el que cobraste ${usd(c)}, el mes que viene cobrarías unos ${usd(c)}: es la proyección de lo cobrado este mes, no una cifra anotada.`
      : `At this month's rate, in which you collected ${usd(c)}, next month you would collect about ${usd(c)}: it is a projection of this month's collected, not a noted figure.` };
  }
  // F) Para llegar a una meta este mes.
  if ((frase("para llegar a") || frase("to reach") || frase("to get to")) && (tiene("mes") || tiene("month"))) {
    let meta = 0;
    for (let i = 0; i < toks.length; i++) {
      const n = Number(toks[i]);
      if (Number.isFinite(n) && n > 0) {
        const m = toks[i + 1] === "mil" || toks[i + 1] === "thousand" ? n * 1000 : n;
        if (m >= 100) { meta = m; break; }
      }
    }
    if (!meta && (tiene("mil") || tiene("thousand"))) meta = 1000;
    if (meta > 0) {
      const c = cobradoDe(L, "mes");
      const falta = meta - c;
      return { familia: "cobrado", texto: falta > 0
        ? (es ? `Para llegar a ${usd(meta)} este mes te faltan ${usd(falta)}: llevas ${usd(c)} cobrados.` : `To reach ${usd(meta)} this month you are ${usd(falta)} short: you have collected ${usd(c)} so far.`)
        : (es ? `Ya pasaste la meta: llevas ${usd(c)} cobrados este mes, por encima de ${usd(meta)}.` : `You are already past the goal: you have collected ${usd(c)} this month, above ${usd(meta)}.`) };
    }
  }
  return null;
}

// El contraste sin nombre (cacería 3, clase 5): los
// rangos de la cuenta hecho contra pagado, cliente
// por cliente, sobre el alcance de los hechos
// anotados. Sin este brazo, «¿quién me ha pagado más
// de lo que le he hecho?» respondía quién pagó más
// en total, que es otra pregunta.
function respContraste(L: Lectura, lang: Lang, toks: string[]): Respuesta | null {
  const es = lang === "es";
  const tiene = (t: string) => toks.includes(t);
  const frase = (p: string) => hasPhrase(toks, p);
  if (!tiene("quien") && !tiene("who")) return null;
  const marcaHecho = tiene("hice") || tiene("hecho") || tiene("hechos") || tiene("did") || tiene("done");
  const marcaPago = tiene("pagado") || tiene("pago") || tiene("paid") || tiene("pay");
  const marcaParejo = tiene("parejo") || tiene("pareja") || tiene("parejos") || tiene("even");
  if (!marcaHecho && !marcaPago && !marcaParejo) return null;
  const cuentas = L.clientes.map((c) => {
    const hecho = L.hechos.filter((h) => h.nombre === c.name).reduce((t, h) => t + h.monto, 0);
    const dado = L.pagos.filter((p) => p.clienteId === c.id && (p.clase === "paid" || p.clase === "prepaid")).reduce((t, p) => t + p.monto, 0);
    return { c, hecho, dado, dif: dado - hecho };
  });
  const alcance = es ? `con el hecho en los trabajos anotados, que se remontan al ${fecha(L.hechosDesde, lang)}, y el pagado en el año` : `with work done in the jobs on record, which go back to ${fecha(L.hechosDesde, lang)}, and payments counted over the year`;
  // Quién pagó más de lo que se le hizo.
  if (marcaHecho && marcaPago && (tiene("mas") || tiene("more")) && !tiene("debe") && !tiene("owes")) {
    const sobre = cuentas.filter((x) => x.dif > 0).sort((a, b) => b.dif - a.dif);
    if (!sobre.length) return { familia: "cliente", texto: es
      ? `Nadie te ha pagado más de lo que le hiciste ${alcance}: en ese alcance, lo pagado no pasa de lo hecho con ningún cliente.`
      : `No one has paid you more than the work you did for them ${alcance}: within that reach, no client's payments pass their work done.` };
    const t = sobre[0];
    return { familia: "cliente", texto: es
      ? `Quien más te pagó por encima de lo hecho es ${t.c.name}: te pagó ${usd(t.dado)} en el año contra ${usd(t.hecho)} de trabajo hecho en los trabajos anotados; van ${usd(t.dif)} por encima.`
      : `Who paid you most above the work done is ${t.c.name}: they paid ${usd(t.dado)} over the year against ${usd(t.hecho)} of work done in the jobs on record; they stand ${usd(t.dif)} above.` };
  }
  // Quién va parejo.
  if (tiene("parejo") || tiene("pareja") || tiene("parejos") || tiene("even") || frase("al dia con lo hecho")) {
    const parejos = cuentas.filter((x) => x.hecho > 0 && x.dif === 0);
    if (!parejos.length) return { familia: "cliente", texto: es
      ? `Ningún cliente va parejo ${alcance}: con trabajo hecho en el alcance, ninguno pagó exactamente lo hecho.`
      : `No client stands even ${alcance}: with work done in that reach, none paid exactly what was done.` };
    const nombres = parejos.slice(0, 6).map((x) => x.c.name).join(", ");
    return { familia: "cliente", texto: es
      ? `Van parejos ${alcance}: ${nombres}${parejos.length > 6 ? ` y ${parejos.length - 6} más` : ""}: con cada uno, lo pagado cubre lo hecho.`
      : `Standing even ${alcance}: ${nombres}${parejos.length > 6 ? ` and ${parejos.length - 6} more` : ""}: with each, what was paid covers what was done.` };
  }
  // A quién se le hizo sin que pague nada.
  if (marcaHecho && (tiene("nada") || tiene("nothing") || frase("no me ha pagado") || frase("never paid") || frase("sin pagar nada"))) {
    const sinPago = cuentas.filter((x) => x.hecho > 0 && x.dado === 0).sort((a, b) => b.hecho - a.hecho);
    if (!sinPago.length) return { familia: "cliente", texto: es
      ? `A todo el que le hiciste trabajo ${alcance} te pagó algo: no hay cliente con trabajo hecho y ningún pago en ese alcance.`
      : `Everyone you did work for ${alcance} paid you something: there is no client with work done and no payment in that reach.` };
    const t = sinPago[0];
    return { familia: "cliente", texto: es
      ? `A quien más le hiciste sin que te pague nada es ${t.c.name}: ${usd(t.hecho)} de trabajo hecho en los trabajos anotados y ningún pago suyo en el año.`
      : `Who you did the most work for without any payment is ${t.c.name}: ${usd(t.hecho)} of work done in the jobs on record and no payment from them this year.` };
  }
  return null;
}
function respPrioridad(L: Lectura, lang: Lang, toks: string[]): Respuesta {
  const es = lang === "es";
  // El orden por monto (cacería 3, 3R eje C y 3S eje A,
  // cerrados como medida: catorce formas, una sola
  // composición): la puerta ordenaba solo por
  // antigüedad. Quien pide el orden POR MONTO lo
  // recibe, con su base declarada; el orden asentado
  // de cobro sigue siendo el de antigüedad.
  {
    const marcaMonto = toks.includes("monto") || hasPhrase(toks, "por lo que deben") || hasPhrase(toks, "by amount") ||
      ((toks.includes("grande") || toks.includes("grandes") || toks.includes("biggest") || toks.includes("largest")) && (toks.includes("deuda") || toks.includes("deudas") || toks.includes("debt") || toks.includes("debts"))) ||
      (toks.includes("mas") && toks.includes("debe") && (toks.includes("luego") || toks.includes("empiezo") || toks.includes("empieza")));
    if (marcaMonto) {
      const porMonto = [...deudores(L)].sort((a, b) => (b.balance ?? 0) - (a.balance ?? 0) || diasEntre(b.unpaidSince ?? L.hoy, L.hoy) - diasEntre(a.unpaidSince ?? L.hoy, L.hoy));
      if (porMonto.length) {
        const fmtM = (c: ClientRow) => `${nombreCorto(c)} (${usd(c.balance ?? 0)})`;
        const nom = clienteNombrado(L, toks);
        if (nom && (hasPhrase(toks, "despues de") || toks.includes("sigue") || toks.includes("siguen"))) {
          const i = porMonto.findIndex((c) => c.id === nom.id);
          if (i >= 0 && i + 1 < porMonto.length) return { familia: "deuda", texto: es
            ? `Por monto, después de ${nombreCorto(nom)} sigue ${fmtM(porMonto[i + 1])}.`
            : `By amount, after ${nombreCorto(nom)} comes ${fmtM(porMonto[i + 1])}.` };
          if (i === porMonto.length - 1) return { familia: "deuda", texto: es
            ? `Por monto, ${nombreCorto(nom)} es el último de los que te deben: después de él no sigue nadie.`
            : `By amount, ${nombreCorto(nom)} is the last of those who owe you: no one comes after them.` };
        }
        const pos = toks.includes("segundo") || toks.includes("segunda") || toks.includes("second") ? 2
          : toks.includes("tercero") || toks.includes("tercera") || toks.includes("third") ? 3 : 0;
        if (pos > 0 && porMonto[pos - 1]) return { familia: "deuda", texto: es
          ? `La ${pos === 2 ? "segunda" : "tercera"} deuda más grande es la de ${fmtM(porMonto[pos - 1])}.`
          : `The ${pos === 2 ? "second" : "third"} largest debt is ${nombreCorto(porMonto[pos - 1])}'s: ${usd(porMonto[pos - 1].balance ?? 0)}.` };
        const nTop = toks.find((t) => ["dos", "tres", "cuatro", "two", "three", "four", "2", "3", "4"].includes(t));
        if (nTop && (toks.includes("grandes") || toks.includes("largest") || toks.includes("biggest"))) {
          const n = Number.isNaN(Number(nTop)) ? ({ dos: 2, tres: 3, cuatro: 4, two: 2, three: 3, four: 4 } as Record<string, number>)[nTop] : Number(nTop);
          const sel = porMonto.slice(0, n);
          return { familia: "deuda", texto: es
            ? `Las ${n} deudas más grandes son: ${sel.map((c, i) => `${i + 1}. ${fmtM(c)}`).join("; ")}.`
            : `The ${n} largest debts are: ${sel.map((c, i) => `${i + 1}. ${fmtM(c)}`).join("; ")}.` };
        }
        if (toks.includes("luego") && (toks.includes("primero") || toks.includes("primera"))) return { familia: "deuda", texto: es
          ? `Por monto va primero ${fmtM(porMonto[0])}, y luego ${porMonto[1] ? fmtM(porMonto[1]) : "nadie más"}.`
          : `By amount, first goes ${fmtM(porMonto[0])}, and then ${porMonto[1] ? fmtM(porMonto[1]) : "no one else"}.` };
        const top = porMonto.slice(0, 5);
        return { familia: "deuda", texto: es
          ? `En orden por monto: ${top.map((c, i) => `${i + 1}. ${fmtM(c)}`).join("; ")}.`
          : `In order by amount: ${top.map((c, i) => `${i + 1}. ${fmtM(c)}`).join("; ")}.` };
      }
    }
  }
  // El filtro por monto compone (cacería 2, clase 9):
  // «¿a quién llamo hoy de los que deben más de 100?»
  // sirve la lista de ese conjunto, en orden de
  // antigüedad, no la prioridad general del libro.
  {
    let umbral = -1;
    for (let i = 0; i + 2 < toks.length; i++) {
      if ((toks[i] === "mas" || toks[i] === "more") && toks[i + 1] === "de" || (toks[i] === "more" && toks[i + 1] === "than")) {
        const n = Number(toks[i + 2]);
        if (Number.isFinite(n) && n > 0) { umbral = n; break; }
      }
    }
    if (umbral > 0 && (toks.includes("llamo") || toks.includes("llamar") || toks.includes("call") || toks.includes("cobro") || toks.includes("cobrar") || toks.includes("primero") || toks.includes("first"))) {
      const sel = deudores(L).filter((c) => (c.balance ?? 0) > umbral)
        .sort((a, b) => diasEntre(b.unpaidSince ?? L.hoy, L.hoy) - diasEntre(a.unpaidSince ?? L.hoy, L.hoy));
      if (!sel.length) return { familia: "deuda", texto: es
        ? `Nadie te debe más de ${usd(umbral)}: no hay a quién llamar por ese filtro.`
        : `Nobody owes you more than ${usd(umbral)}: there is no one to call by that filter.` };
      const lista = sel.map((c) => `${c.name} (${c.unpaidSince ? diasEntre(c.unpaidSince, L.hoy) : 0} ${es ? "días" : "days"}, ${usd(c.balance ?? 0)})`).join("; ");
      return { familia: "deuda", texto: es
        ? `De los que deben más de ${usd(umbral)}, llama en este orden, por antigüedad: ${lista}.`
        : `Of those who owe more than ${usd(umbral)}, call in this order, by age: ${lista}.` };
    }
  }
  // La pregunta de acción (cacería 2, clase 3): a quién
  // cobrarle o llamarle primero. El orden se fija por
  // antigüedad de la deuda (la más vieja es la que más
  // riesgo corre de no cobrarse), el monto desempata, y
  // la base se declara en la respuesta.
  const conFecha = deudores(L).filter((c) => c.unpaidSince);
  const dias = (c: ClientRow) => diasEntre(c.unpaidSince!, L.hoy);
  const porEdad = [...conFecha].sort((a, b) => dias(b) - dias(a) || b.balance - a.balance);
  const fmt = (c: ClientRow) => `${nombreCorto(c)} (${dias(c)} ${es ? "días" : "days"}, ${usd(c.balance)})`;
  if (!porEdad.length) {
    return { familia: "deuda", texto: es ? "Nadie te debe con fecha anotada: no hay un orden de cobro que dar." : "No one owes you with a noted date: there is no collection order to give." };
  }
  const NUMS: Record<string, number> = { dos: 2, tres: 3, cuatro: 4, cinco: 5, seis: 6, two: 2, three: 3, four: 4, five: 5, six: 6, "2": 2, "3": 3, "4": 4, "5": 5, "6": 6 };
  const nTok = toks.find((t) => NUMS[t] !== undefined);
  if (hasPhrase(toks, "orden de cobro") || hasPhrase(toks, "collection order")) {
    const n = nTok ? NUMS[nTok] : 5;
    const mayores = [...conFecha].sort((a, b) => b.balance - a.balance).slice(0, n);
    const ordenados = mayores.sort((a, b) => dias(b) - dias(a) || b.balance - a.balance);
    return { familia: "deuda", texto: es
      ? `Los ${n} que más deben, en orden de cobro por antigüedad de la deuda: ${ordenados.map((c, i) => `${i + 1}. ${fmt(c)}`).join("; ")}.`
      : `The ${n} who owe most, in collection order by age of the debt: ${ordenados.map((c, i) => `${i + 1}. ${fmt(c)}`).join("; ")}.` };
  }
  if (toks.includes("preocupa") || toks.includes("preocupan") || toks.includes("worried") || toks.includes("worries")) {
    const top = porEdad[0];
    const mayor = [...conFecha].sort((a, b) => b.balance - a.balance)[0];
    return { familia: "deuda", texto: es
      ? `El que más preocupa por antigüedad es ${nombreCorto(top)}: lleva ${dias(top)} días debiendo ${usd(top.balance)}. ${mayor.id !== top.id ? `El que más debe es ${nombreCorto(mayor)}: ${usd(mayor.balance)}, desde hace ${dias(mayor)} días.` : "También es el que más debe."}`
      : `The most worrying by age is ${nombreCorto(top)}: ${dias(top)} days owing ${usd(top.balance)}. ${mayor.id !== top.id ? `The one who owes most is ${nombreCorto(mayor)}: ${usd(mayor.balance)}, for ${dias(mayor)} days now.` : "He is also the one who owes most."}` };
  }
  if (nTok && (toks.includes("llamo") || toks.includes("llamar") || toks.includes("llame") || toks.includes("call") || toks.includes("calling") || toks.includes("cobro") || toks.includes("cobre") || toks.includes("cobrar") || toks.includes("collect"))) {
    const n = NUMS[nTok];
    return { familia: "deuda", texto: es
      ? `Si solo puedes llamar a ${n}, que sean estos, por antigüedad de la deuda: ${porEdad.slice(0, n).map(fmt).join("; ")}.`
      : `If you can only call ${n}, make it these, by age of the debt: ${porEdad.slice(0, n).map(fmt).join("; ")}.` };
  }
  const top = porEdad[0];
  const siguen = porEdad.slice(1, 3);
  return { familia: "deuda", texto: es
    ? `Cóbrale primero a ${fmt(top)}: es la deuda más vieja del libro.${siguen.length ? ` El orden sigue por antigüedad: ${siguen.map(fmt).join("; ")}.` : ""}`
    : `Collect first from ${fmt(top)}: it is the oldest debt in the book.${siguen.length ? ` The order continues by age: ${siguen.map(fmt).join("; ")}.` : ""}` };
}

function respRiesgo(L: Lectura, lang: Lang, toks: string[]): Respuesta {
  const es = lang === "es";
  const r = enRiesgo(L);
  // Preguntado por el riesgo de perderlos SIN COBRAR, la
  // señal es la deuda vieja, no la pausa ni el ritmo: los
  // que más llevan debiendo son los que se pueden ir sin
  // pagar (cacería 2, clase 3). Las formas asentadas del
  // riesgo de agenda no traen estas marcas.
  if (((toks.includes("riesgo") || toks.includes("risk") || toks.includes("peligro") || toks.includes("danger")) &&
       (toks.includes("pierda") || toks.includes("pierde") || toks.includes("perder") || toks.includes("perderlo") || toks.includes("perderla") || toks.includes("lose"))) ||
      (hasPhrase(toks, "sin pagar") && (toks.includes("ir") || toks.includes("irse") || toks.includes("vaya") || toks.includes("leave") || toks.includes("go")))) {
    const porEdad = deudores(L).filter((c) => c.unpaidSince)
      .sort((a, b) => diasEntre(b.unpaidSince!, L.hoy) - diasEntre(a.unpaidSince!, L.hoy) || b.balance - a.balance).slice(0, 5);
    return { familia: "riesgo", texto: porEdad.length
      ? (es
        ? `Por la deuda, el riesgo de perderlos sin cobrar está en los que más llevan debiendo: ${porEdad.map((c) => `${nombreCorto(c)} (${diasEntre(c.unpaidSince!, L.hoy)} días, ${usd(c.balance)})`).join("; ")}.`
        : `By the debt, the risk of losing them uncollected sits with those who have owed the longest: ${porEdad.map((c) => `${nombreCorto(c)} (${diasEntre(c.unpaidSince!, L.hoy)} days, ${usd(c.balance)})`).join("; ")}.`)
      : (es ? "Nadie te debe con fecha anotada: no hay deuda vieja que se te pueda ir sin pagar." : "No one owes you with a noted date: there is no old debt that could leave unpaid.") };
  }
  // El «cliente problema» de la calle se juzga por su
  // conducta de pago, que el libro sí trae (ronda 2,
  // clase I): primero el que nunca ha pagado, luego el
  // deudor mayor, con su evidencia nombrada.
  if (hasPhrase(toks, "cliente problema") || hasPhrase(toks, "problem client") || hasPhrase(toks, "client problem")) {
    const deud = deudores(L);
    const nunca = deud.filter((c) => !c.lastPaidDate).sort((a, b) => b.balance - a.balance)[0];
    const peor = nunca ?? [...deud].sort((a, b) => b.balance - a.balance)[0];
    if (!peor) return { familia: "riesgo", texto: es ? "No hay cliente problema por pagos: nadie te debe." : "There is no problem client by payments: no one owes you.", puente: null };
    return {
      familia: "riesgo",
      texto: es
        ? `Por su conducta de pago, el cliente problema es ${nombreCorto(peor)}: debe ${usd(peor.balance)}${peor.unpaidSince ? ` desde el ${fecha(peor.unpaidSince, lang)}` : ""}${!peor.lastPaidDate ? " y nunca ha pagado" : ""}.`
        : `By payment conduct, the problem client is ${nombreCorto(peor)}: owes ${usd(peor.balance)}${peor.unpaidSince ? ` since ${fecha(peor.unpaidSince, lang)}` : ""}${!peor.lastPaidDate ? " and has never paid" : ""}.`,
      puente: puenteFicha(peor, lang),
    };
  }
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
  if (toks.includes("pausa") || toks.includes("pausado") || toks.includes("pausada") || toks.includes("pausados") || toks.includes("pausadas") || toks.includes("paused") || hasPhrase(toks, "on pause")) {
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
  // Ojo: «dejó de venir» NO entra aquí: el quemado de la Regla
  // (RI02) lo fija como el cliente del hueco (Pedro, que dejó de
  // venir), no como el que dejó el servicio (Rosa). Dejar de
  // venir y dejar el servicio son dos preguntas distintas.
  if (toks.includes("fue") || toks.includes("fueron") || toks.includes("cancelo") || toks.includes("cancelaron") || toks.includes("cancelled") || toks.includes("canceled") || hasPhrase(toks, "left the service") || hasPhrase(toks, "dejo el servicio") || hasPhrase(toks, "dejaron el servicio") || toks.includes("quit")) {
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
      const otrosM = r.filter((x) => x.senal === "gap");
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
  // La lista de los que están en riesgo nombra a los que aún se
  // pueden perder: el que ya se fue y quedó archivado no está en
  // riesgo, ya se fue; su señal vive en su propia pregunta (la de
  // los que se fueron, arriba). Así lo fijó la mano sellada del
  // Espacio Lógico (L14) contra mi banco de la Regla (RG02).
  const vivos = r.filter((x) => x.senal !== "stopped");
  if (vivos.length === 0) return { familia: "riesgo", texto: es ? "De los que siguen contigo, nadie trae señal de riesgo: la única señal del libro es de alguien que ya se fue del servicio." : "Of those still with you, no one carries a risk signal: the book's only signal is of someone who already left the service.", puente: null };
  const lineas = vivos.map(({ c, senal }) => {
    if (senal === "gap") {
      const p = porCliente(L, c.id)!;
      const every = p.visitasMes > 0 ? Math.round(30.44 / p.visitasMes) : 0;
      const since = diasEntre(c.lastCutDate!, L.hoy);
      return es
        ? `${nombreCorto(c)}: ${since} días sin corte contra su ritmo de ${every} días (último corte el ${fecha(c.lastCutDate!, lang)}), con saldo en ${usd(c.balance)}.`
        : `${nombreCorto(c)}: ${since} days without a cut against a ${every}-day rhythm (last cut ${fecha(c.lastCutDate!, lang)}), with a balance of ${usd(c.balance)}.`;
    }
    if (senal === "paused") return es ? `${nombreCorto(c)}: el servicio está en pausa.` : `${nombreCorto(c)}: the service is paused.`;
    return es ? `${nombreCorto(c)}: mueve sus visitas seguido (señal de riesgo).` : `${nombreCorto(c)}: moves visits often (a risk signal).`;
  });
  return {
    familia: "riesgo",
    texto: (es ? `Por la señal del libro, sin saber la causa, ${vivos.length === 1 ? "es 1" : `son ${vivos.length}`}: ` : `By the book's signal, without knowing the cause, ${vivos.length === 1 ? "that is 1" : `those are ${vivos.length}`}: `) + lineas.join(" "),
    puente: puenteFicha(vivos[0].c, lang),
  };
}

// El conteo de la cartera: activos por clase, y los que están fuera de
// la cuenta (archivados, vetados) nombrados aparte, como en todo total.
type Pred = { nombre: string; fn: (c: ClientRow, p: ReturnType<typeof porCliente>) => boolean };

// Los conjuntos: filtros combinados sobre los clientes («¿qué
// clientes me deben y nunca han pagado?», «¿qué clientes pagan
// $50 o más?»). Cada predicado sale de un atributo que la lectura
// trae; la composición es intersección, o unión cuando la
// pregunta trae dos predicados unidos por «o». El universo es el
// de los activos, salvo que la pregunta nombre lo apartado
// (archivados o vetados), que entra como predicado propio.
function respConjuntos(L: Lectura, lang: Lang, toks: string[]): Respuesta | null {
  const es = lang === "es";
  const tiene = (t: string) => toks.includes(t);
  const frase = (s: string) => hasPhrase(toks, s);
  // El medio de pago no es un filtro del libro: no se anota.
  if (tiene("efectivo") || tiene("cash") || tiene("zelle") || tiene("venmo") || tiene("cheque") || tiene("check") || (tiene("tarjeta") && (tiene("pagan") || tiene("pay") || tiene("pays"))) || (tiene("card") && (tiene("pagan") || tiene("pay") || tiene("pays")))) {
    return { familia: "desconocido", texto: es ? "El libro no anota el medio de pago: de cada pago llevo cuánto entró y cuándo, no si fue efectivo o tarjeta." : "The book does not note the payment method: for each payment I keep how much came in and when, not whether it was cash or card.", ejemplos: EJEMPLOS.slice(0, 4) };
  }
  // La misma calle o la misma dirección no se comparan: cada
  // ficha trae la suya como texto, y el libro no las cruza.
  if (frase("misma calle") || frase("same street") || frase("misma direccion") || frase("same address")) {
    return { familia: "desconocido", texto: es ? "El libro no compara direcciones entre clientes: cada ficha trae la suya tal como está escrita, sin cruzarlas." : "The book does not compare addresses across clients: each file carries its own as written, with no cross-check.", ejemplos: EJEMPLOS.slice(0, 4) };
  }
  // Un rasgo subjetivo («puntuales», «buenos») no es un filtro: el
  // libro no lleva esa marca de nadie.
  if (tiene("puntuales") || tiene("puntual") || tiene("punctual") || tiene("amables") || tiene("nice") || tiene("responsables") || tiene("responsible") || tiene("buenos") || tiene("buenas")) {
    return { familia: "desconocido", texto: es ? "El libro no lleva esa marca de ningún cliente: anota su trabajo, sus pagos y su contacto, no un rasgo de su carácter." : "The book carries no such mark for any client: it notes their work, their payments and their contact, not a trait of their character.", ejemplos: EJEMPLOS.slice(0, 4) };
  }
  // Comparación con monto: «más de $50», «menos de $50», «$50 o
  // más», «more than 50», «less than 50», «50 or more».
  let cmp: { op: ">" | "<" | ">=" | "<="; n: number } | null = null;
  for (let i = 0; i < toks.length; i++) {
    const num = Number(toks[i]);
    if (!Number.isFinite(num) || toks[i] === "") continue;
    const antes = toks.slice(Math.max(0, i - 2), i).join(" ");
    const despues = toks.slice(i + 1, i + 3).join(" ");
    if (antes.includes("mas de") || antes.includes("more than") || antes.endsWith("mayor") || antes.includes("sobre")) cmp = { op: ">", n: num };
    else if (antes.includes("menos de") || antes.includes("less than") || antes.includes("under") || antes.includes("below")) cmp = { op: "<", n: num };
    else if (despues.startsWith("o mas") || despues.startsWith("or more") || despues.includes("at least") || antes.includes("como minimo")) cmp = { op: ">=", n: num };
    else if (despues.startsWith("o menos") || despues.startsWith("or less")) cmp = { op: "<=", n: num };
    if (cmp) break;
  }
  const aplica = (v: number) => cmp ? (cmp.op === ">" ? v > cmp.n : cmp.op === "<" ? v < cmp.n : cmp.op === ">=" ? v >= cmp.n : v <= cmp.n) : false;
  const preds: Pred[] = [];
  let elegibleSuelto = false;
  const negAntes = (palabras: string[]) => palabras.some((w) => { const i = toks.indexOf(w); return i > 0 && (toks[i - 1] === "no" || toks[i - 1] === "sin" || toks[i - 1] === "not" || toks[i - 1] === "without" || toks[i - 2] === "ni"); });
  // Deuda y saldo, con su negación.
  const deudaNeg = frase("no me deben") || frase("no deben") || frase("sin saldo") || frase("sin deuda") || frase("do not owe") || frase("don t owe") || frase("no debt") || frase("owe nothing") || frase("owe me nothing") || frase("deben nada") || frase("no balance") || (tiene("nothing") && (tiene("owe") || tiene("owes")));
  if (deudaNeg) preds.push({ nombre: "sindeuda", fn: (c) => c.balance === 0 });
  else if (tiene("deben") || tiene("debe") || tiene("owe") || tiene("owes") || tiene("saldo") || tiene("balance") || tiene("deuda")) {
    if (cmp && (tiene("deben") || tiene("debe") || tiene("owe") || tiene("owes") || tiene("saldo") || tiene("balance"))) preds.push({ nombre: "deudacmp", fn: (c) => aplica(c.balance) });
    else preds.push({ nombre: "deuda", fn: (c) => c.balance > 0 });
  }
  if ((tiene("nunca") && (tiene("pagado") || tiene("pagaron") || tiene("pago"))) || frase("never paid")) preds.push({ nombre: "nuncapago", fn: (c) => !c.lastPaidDate });
  if (tiene("regulares") || tiene("regulars") || tiene("regular")) {
    if (frase("no son regulares") || frase("not regular") || frase("no regulares") || (tiene("not") && (tiene("regulars") || tiene("regulares")))) preds.push({ nombre: "noregular", fn: (c) => c.kind !== "regular" });
    else preds.push({ nombre: "regular", fn: (c) => c.kind === "regular" });
  }
  if (frase("una vez") || frase("one time")) preds.push({ nombre: "unavez", fn: (c) => c.kind === "one_time" });
  if (tiene("temporada") || tiene("seasonal") || tiene("season")) {
    if (frase("no son de temporada") || frase("no de temporada") || frase("not seasonal") || (tiene("not") && tiene("seasonal"))) preds.push({ nombre: "sintemporada", fn: (c) => !c.seasonStart });
    else preds.push({ nombre: "temporada", fn: (c) => !!c.seasonStart });
  }
  const creditoNeg = frase("no tienen credito") || frase("sin credito") || frase("no credit") || frase("without credit") || frase("no tienen credit");
  if (tiene("credito") || tiene("credit")) {
    if (creditoNeg) preds.push({ nombre: "sincredito", fn: (c) => c.credit === 0 });
    else preds.push({ nombre: "credito", fn: (c) => c.credit > 0 });
  }
  if (tiene("telefono") || tiene("phone")) {
    if (frase("sin telefono") || frase("no tienen telefono") || frase("no phone") || frase("sin phone")) preds.push({ nombre: "sintelefono", fn: (c) => !c.phone });
    else preds.push({ nombre: "telefono", fn: (c) => !!c.phone });
  }
  if (tiene("direccion") || tiene("address")) {
    if (frase("sin direccion") || frase("no tienen direccion") || frase("no direccion") || frase("no address")) preds.push({ nombre: "sindireccion", fn: (c) => !c.address });
    else preds.push({ nombre: "direccion", fn: (c) => !!c.address });
  }
  const hayArch = tiene("archivados") || tiene("archivado") || tiene("archivadas") || tiene("archived");
  const hayVet = tiene("vetados") || tiene("vetado") || tiene("blacklisted") || frase("lista negra");
  if (hayArch && hayVet) {
    if (tiene("ni") || tiene("neither") || tiene("nor") || frase("not archived") || frase("ni vetados")) preds.push({ nombre: "noapartado", fn: (c) => c.isActive && !c.blacklisted });
    else { preds.push({ nombre: "apartado", fn: (c) => !c.isActive || c.blacklisted }); elegibleSuelto = true; }
  } else {
    if (hayArch) preds.push({ nombre: "archivado", fn: (c) => !c.isActive });
    if (hayVet) preds.push({ nombre: "vetado", fn: (c) => c.blacklisted });
  }
  if (tiene("pausados") || tiene("pausado") || tiene("paused")) preds.push({ nombre: "pausado", fn: (c) => c.servicePaused });
  if (tiene("activos") || tiene("activas") || tiene("active")) preds.push({ nombre: "activo", fn: (c) => c.isActive && !c.blacklisted });
  if (frase("cada semana") || frase("every week") || tiene("weekly")) preds.push({ nombre: "semanal", fn: (c) => c.frequencyDays === 7 });
  {
    const freqs = new Set<number>();
    for (let i = 0; i < toks.length; i++) {
      if ((toks[i] === "cada" || toks[i] === "every") && Number.isFinite(Number(toks[i + 1])) && (toks[i + 2] === "dias" || toks[i + 2] === "days")) {
        freqs.add(Number(toks[i + 1]));
        elegibleSuelto = true;
      }
    }
    if (freqs.size === 1) {
      const nd = [...freqs][0];
      preds.push({ nombre: "freqn", fn: (c) => c.frequencyDays === nd });
    } else if (freqs.size > 1) {
      preds.push({ nombre: "freqn", fn: (c) => c.frequencyDays !== null && freqs.has(c.frequencyDays) });
    }
  }
  if (tiene("riesgo") || tiene("risk")) {
    const conSenal = new Set(enRiesgo(L).map((x) => x.c.id));
    preds.push({ nombre: "riesgo", fn: (c) => conSenal.has(c.id) });
  }
  if (cmp && (tiene("pagan") || tiene("pay") || tiene("pays") || tiene("cobran") || tiene("charge") || tiene("precio") || tiene("price"))) {
    preds.push({ nombre: "preciocmp", fn: (c) => aplica(c.pricePerCut) });
  }
  // La banda cerrada de precio (cacería 3, clase 3):
  // «entre 40 y 60» no la leía la comparación suelta;
  // como lista de precios sí compone, con su total.
  {
    const iE = toks.findIndex((t) => t === "entre" || t === "between");
    if (iE >= 0 && (tiene("cobran") || tiene("pagan") || tiene("precio") || tiene("price") || tiene("charge") || tiene("pay"))) {
      const nums = toks.slice(iE + 1).filter((t) => /^\d+$/.test(t)).map(Number);
      if (nums.length >= 2) {
        preds.push({ nombre: "preciocmp", fn: (c) => c.pricePerCut >= nums[0] && c.pricePerCut <= nums[1] });
        elegibleSuelto = true;
      }
    }
  }
  if (frase("fines de semana") || frase("fin de semana") || tiene("weekend") || tiene("weekends")) {
    const domin = new Map<string, number>();
    const conteo = new Map<string, Map<number, number>>();
    for (const h of L.hechos) {
      const d = new Date(h.fecha + "T12:00:00").getDay();
      const m = conteo.get(h.nombre) ?? new Map<number, number>();
      m.set(d, (m.get(d) ?? 0) + 1);
      conteo.set(h.nombre, m);
    }
    for (const [nom, m] of conteo) {
      const entradas = [...m.entries()].sort((a, b) => b[1] - a[1]);
      const total = entradas.reduce((t, e) => t + e[1], 0);
      // Día dominante solo si manda de verdad: al menos dos
      // trabajos y más de la mitad. Un empate no hace patrón.
      if (entradas[0][1] >= 2 && entradas[0][1] > total / 2) domin.set(nom, entradas[0][0]);
    }
    preds.push({ nombre: "finde", fn: (c) => { const d = domin.get(c.name) ?? (c.weekday >= 0 ? c.weekday : -1); return d === 0 || d === 6; } });
    elegibleSuelto = true;
  }
  if ((frase("no han venido") || frase("no vino") || frase("not come") || frase("haven t come") || frase("hasn t come")) && (frase("este mes") || frase("this month"))) {
    preds.push({ nombre: "novino", fn: (_c, p) => (p?.hechosMes ?? 0) === 0 });
    elegibleSuelto = true;
  }
  if (frase("pagaron este mes") || frase("paid this month")) {
    preds.push({ nombre: "pagomes", fn: (c) => L.pagos.some((pg) => pg.clienteId === c.id) });
    elegibleSuelto = true;
  }
  if (frase("pagaron esta semana") || frase("paid this week")) {
    const hoyD = new Date(L.hoy + "T12:00:00");
    const lunes = new Date(hoyD);
    lunes.setDate(hoyD.getDate() - ((hoyD.getDay() + 6) % 7));
    const desde = lunes.toISOString().slice(0, 10);
    preds.push({ nombre: "pagosemana", fn: (c) => L.pagos.some((pg) => pg.clienteId === c.id && pg.fecha >= desde && pg.fecha <= L.hoy) });
    elegibleSuelto = true;
  }
  if ((tiene("hicieron") || tiene("trabajaron") || tiene("did") || tiene("worked")) && (tiene("trabajo") || tiene("work")) && (frase("este mes") || frase("this month"))) {
    preds.push({ nombre: "hizomes", fn: (_c, p) => (p?.hechosMes ?? 0) > 0 });
  }
  if (frase("ya pagaron todo") || frase("pagaron todo") || frase("paid in full") || frase("already paid")) {
    preds.push({ nombre: "pagotodo", fn: (c) => c.balance === 0 });
  }
  if (tiene("sin") && tiene("pagar") || frase("trabajos sin pagar") || frase("unpaid jobs")) {
    if (!preds.some((p) => p.nombre === "deuda")) preds.push({ nombre: "deuda", fn: (c) => c.balance > 0 });
  }
  if (preds.length === 0) return null;
  // El dato que falta, solo, es de la familia de lo que falta: el
  // conjunto no lo roba con una respuesta más flaca.
  if (preds.length === 1 && ["telefono", "sintelefono", "direccion", "sindireccion"].includes(preds[0].nombre)) return null;
  const conNegOCmp = !!cmp || deudaNeg || creditoNeg || preds.some((p) => p.nombre.startsWith("no") || p.nombre.startsWith("sin"));
  if (preds.length < 2 && !conNegOCmp && !elegibleSuelto) return null;
  const usaApartado = preds.some((p) => ["archivado", "vetado", "apartado", "pausado", "noapartado"].includes(p.nombre));
  const universo = usaApartado ? L.clientes : L.clientes.filter((c) => c.isActive && !c.blacklisted);
  const hayO = tiene("o") || tiene("or");
  const union = hayO && preds.length === 2 && !preds.some((p) => p.nombre === "apartado");
  const elegidos = universo.filter((c) => {
    const p = porCliente(L, c.id);
    return union ? preds.some((pr) => pr.fn(c, p)) : preds.every((pr) => pr.fn(c, p));
  });
  const conMonto = preds.some((p) => p.nombre === "deuda" || p.nombre === "deudacmp");
  const conPrecio = preds.some((p) => p.nombre === "preciocmp");
  const conPagoSemana = preds.some((p) => p.nombre === "pagosemana");
  const conPagoMes = !conPagoSemana && preds.some((p) => p.nombre === "pagomes");
  const sumaPago = (c: ClientRow) => {
    if (conPagoSemana) {
      const hoyD = new Date(L.hoy + "T12:00:00");
      const lunes = new Date(hoyD);
      lunes.setDate(hoyD.getDate() - ((hoyD.getDay() + 6) % 7));
      const desde = lunes.toISOString().slice(0, 10);
      return L.pagos.filter((pg) => pg.clienteId === c.id && pg.fecha >= desde && pg.fecha <= L.hoy).reduce((t, pg) => t + pg.monto, 0);
    }
    if (conPagoMes) return L.pagos.filter((pg) => pg.clienteId === c.id && pg.fecha.startsWith(L.hoy.slice(0, 7))).reduce((t, pg) => t + pg.monto, 0);
    return 0;
  };
  const lista = elegidos.map((c) => nombreCorto(c) + (conMonto && c.balance > 0 ? ` (${usd(c.balance)})` : conPrecio ? ` (${usd(c.pricePerCut)})` : (conPagoSemana || conPagoMes) && sumaPago(c) > 0 ? ` (${usd(sumaPago(c))})` : "")).join(", ");
  // La familia dueña: cuando un filtro es de una familia con
  // nombre (la deuda, lo hecho, lo cobrado, lo que falta, la
  // temporada, los planes, los precios, el riesgo), la respuesta
  // compuesta lleva el nombre de esa familia, en ese orden de
  // peso; si ningún filtro tiene dueña, es de cliente.
  const nombres = preds.map((p) => p.nombre);
  // Dueña solo la tiene un filtro sustantivo en positivo: la
  // deuda que hay, lo hecho, lo cobrado, la temporada que hay,
  // el crédito que hay, el precio comparado, el riesgo. Las
  // negaciones (sin deuda, sin crédito, no de temporada) no
  // mandan; la excepción es lo que falta, porque la ausencia ES
  // su materia. Sin dueña, la respuesta es de cliente.
  let duena: Familia = "cliente";
  if (nombres.some((n) => ["deuda", "deudacmp"].includes(n))) duena = "deuda";
  else if (nombres.includes("hizomes")) duena = "hecho";
  else if (nombres.some((n) => ["pagomes", "pagosemana"].includes(n))) duena = "cobrado";
  else if (nombres.some((n) => ["sintelefono", "sindireccion"].includes(n))) duena = "falta";
  else if (nombres.includes("temporada")) duena = "temporada";
  else if (nombres.includes("credito")) duena = "planes";
  else if (nombres.includes("preciocmp")) duena = "precios";
  else if (nombres.includes("riesgo")) duena = "riesgo";
  const suma = elegidos.reduce((t, c) => t + c.balance, 0);
  return {
    familia: duena,
    texto: elegidos.length
      ? (es ? `Con ese filtro quedan ${elegidos.length} ${elegidos.length === 1 ? "cliente" : "clientes"}: ${lista}.${conMonto ? ` En total: ${usd(suma)}.` : ""}` : `That filter leaves ${elegidos.length} ${elegidos.length === 1 ? "client" : "clients"}: ${lista}.${conMonto ? ` In total: ${usd(suma)}.` : ""}`)
      : (es ? "Ningún cliente cumple ese filtro en el libro." : "No client matches that filter in the book."),
  };
}

// Los superlativos de la cartera que ninguna familia respondía:
// el ritmo más o menos seguido, lo que más o menos deja al mes,
// las veces de este mes y lo pagado en total. Cada uno sale de
// su cuenta y lleva el nombre de su familia dueña.
function respSuperlativo(L: Lectura, lang: Lang, toks: string[]): Respuesta | null {
  const es = lang === "es";
  const tiene = (t: string) => toks.includes(t);
  const frase = (s: string) => hasPhrase(toks, s);
  const regulares = L.clientes.filter((c) => c.isActive && !c.blacklisted && c.kind === "regular");
  // Lo que más me ha dado en 12 meses es la cuenta de fieles, y
  // también el valor de 12 meses preguntado por su nombre.
  if (frase("mas me ha dado") || frase("me ha dado mas") || frase("given me the most") || frase("ha dado mas") ||
      ((tiene("valor") || tiene("value")) && (tiene("12") || frase("12 meses") || frase("12 months")))) {
    return respFieles(L, lang, toks);
  }
  // La deuda extrema, en singular: quien más o menos debe, sin
  // la lista entera.
  // El superlativo también se pregunta al revés («¿quién
  // es el que más debe?», «quien me deve mas»): con el
  // «quién» y el extremo nombrados, la forma del verbo no
  // decide (cacería 3H, clase L: esas formas caían a la
  // lista entera de la deuda, sin el veredicto pedido).
  const superlativoAlReves = (tiene("quien") || tiene("quienes") || tiene("who")) &&
    (tiene("mas") || tiene("menos")) && !tiene("cuanto") && !tiene("cuanta") && !tiene("tiempo") &&
    (tiene("debe") || tiene("deben") || tiene("deve") || tiene("deven"));
  if ((frase("debe mas") || frase("owes the most") || frase("owes me the most") || frase("debe menos") || frase("owes the least") || frase("owes me the least") || frase("saldo mas grande") || frase("biggest balance") || (tiene("balance") && tiene("biggest")) || (tiene("saldo") && tiene("mayor") && (tiene("quien") || tiene("tiene"))) || superlativoAlReves) && !tiene("segundo") && !tiene("second") && !frase("mas de un") && !frase("more than one") && !toks.some((t) => /^\d+$/.test(t))) {
    const deudores = L.clientes.filter((c) => c.isActive && !c.blacklisted && c.balance > 0).sort((a, b) => b.balance - a.balance);
    if (!deudores.length) return null;
    const menosD = frase("debe menos") || frase("owes the least") || frase("owes me the least") || (superlativoAlReves && tiene("menos") && !tiene("mas"));
    const topD = menosD ? deudores[deudores.length - 1] : deudores[0];
    return { familia: "deuda", texto: es
      ? `${menosD ? "Quien menos te debe" : "Quien más te debe"} es ${nombreCorto(topD)}: ${usd(topD.balance)}${topD.unpaidSince ? `, desde el ${fecha(topD.unpaidSince, lang)}` : ""}.`
      : `${menosD ? "The one who owes you the least" : "The one who owes you the most"} is ${nombreCorto(topD)}: ${usd(topD.balance)}${topD.unpaidSince ? `, since ${fecha(topD.unpaidSince, lang)}` : ""}.` };
  }
  // La mejor hora pagada es de la familia de la hora medida.
  if ((tiene("hourly") || frase("por hora") || frase("per hour")) && (tiene("best") || tiene("most") || frase("mejor") || tiene("mas"))) {
    return respHora(L, lang, toks);
  }
  // Quien más trabajo hizo en un mes, por el dinero del trabajo:
  // la suma de sus hechos de ese mes. Sin mes nombrado ni «este
  // mes», «quién me da más trabajo» es la cuenta de fieles.
  const mesTokS = toks.find((t) => MES_TOK[t] !== undefined);
  if ((frase("mas trabajo") || frase("most work") || frase("more work")) && (mesTokS !== undefined || frase("este mes") || frase("this month"))) {
    const ym = mesTokS !== undefined
      ? `${Number(L.hoy.slice(0, 4)) - (MES_TOK[mesTokS] + 1 > Number(L.hoy.slice(5, 7)) ? 1 : 0)}-${String(MES_TOK[mesTokS] + 1).padStart(2, "0")}`
      : L.hoy.slice(0, 7);
    const sumas = new Map<string, number>();
    for (const h of L.hechos) if (h.fecha.startsWith(ym)) sumas.set(h.nombre, (sumas.get(h.nombre) ?? 0) + h.monto);
    if (sumas.size) {
      const [nombre, total] = [...sumas.entries()].sort((a, b) => b[1] - a[1])[0];
      const nombreMes = mesTokS !== undefined ? (es ? MESES_ES[MES_TOK[mesTokS]] : MESES_EN[MES_TOK[mesTokS]]) : (es ? "este mes" : "this month");
      return { familia: "hecho", texto: es
        ? `Quien más trabajo hizo en ${nombreMes} fue ${nombre}: ${usd(total)} de trabajo hecho.`
        : `The one who did the most work in ${nombreMes} was ${nombre}: ${usd(total)} of work done.` };
    }
  }
  // El trabajo más caro o más barato de un mes: el hecho
  // suelto extremo de ese mes. Con un mes nombrado o «el mes
  // pasado», la ventana es ese mes, no el mes en curso
  // (cacerías 3AZ/3BA, ola C3-50: el más caro de noviembre
  // servía el de diciembre y el más barato no tenía puerta);
  // y el empate en el extremo se declara con todas sus
  // entradas, como en los precios (el más barato de
  // diciembre es un empate de $25 y el mayor pago de
  // diciembre uno triple de $80).
  // La redacción suelta («¿qué trabajo fue el más
  // caro de noviembre?») no trae la frase pegada:
  // entra por sus piezas, con el superlativo y la
  // clase del precio sueltos (cacería 3BA).
  const pideSueltoJ = (tiene("trabajo") || tiene("job")) && (tiene("mas") || tiene("most")) &&
    (tiene("caro") || tiene("barato") || tiene("expensive") || tiene("cheapest") || tiene("chico") || tiene("smallest"));
  if (frase("trabajo mas caro") || frase("most expensive job") || frase("trabajo de mas") || frase("biggest job") ||
      frase("trabajo mas barato") || frase("cheapest job") || frase("trabajo mas chico") || frase("smallest job") || frase("least expensive job") || pideSueltoJ) {
    const esCaro = !(frase("trabajo mas barato") || frase("cheapest job") || frase("trabajo mas chico") || frase("smallest job") || frase("least expensive job") || tiene("barato") || tiene("cheapest") || tiene("chico") || tiene("smallest"));
    const mesJ = mesRelativo(L, lang, toks);
    const mesTokJ = toks.find((t) => MES_TOK[t] !== undefined);
    const ymJ = mesJ ? mesJ.ym : L.hoy.slice(0, 7);
    const nombreJ = mesJ ? mesJ.nombre : (mesTokJ !== undefined ? (es ? MESES_ES[MES_TOK[mesTokJ]] : MESES_EN[MES_TOK[mesTokJ]]) : null);
    const delMes = L.hechos.filter((h) => h.fecha.startsWith(ymJ)).sort((a, b) => (esCaro ? b.monto - a.monto : a.monto - b.monto) || a.fecha.localeCompare(b.fecha));
    if (!delMes.length) {
      return { familia: "hecho", texto: es
        ? `En ${nombreJ ?? "este mes"} no hay trabajos anotados.`
        : `There are no noted jobs in ${nombreJ ?? "this month"}.` };
    }
    const extremoJ = delMes[0].monto;
    const empatadosJ = delMes.filter((h) => h.monto === extremoJ);
    const dondeJ = nombreJ ? (es ? `de ${nombreJ}` : `in ${nombreJ}`) : (es ? "del mes" : "of the month");
    const listaJ = empatadosJ.map((h) => es ? `${h.nombre}: ${usd(h.monto)}, el ${fecha(h.fecha, lang)}` : `${h.nombre}: ${usd(h.monto)}, on ${fecha(h.fecha, lang)}`).join("; ");
    if (empatadosJ.length > 1) {
      return { familia: "hecho", texto: es
        ? `El trabajo más ${esCaro ? "caro" : "barato"} ${dondeJ} está empatado: ${listaJ}.`
        : `The ${esCaro ? "most expensive" : "cheapest"} job ${dondeJ} is tied: ${listaJ}.` };
    }
    const top = empatadosJ[0];
    return { familia: "hecho", texto: es
      ? `El trabajo más ${esCaro ? "caro" : "barato"} ${dondeJ} fue el de ${top.nombre}: ${usd(top.monto)}, el ${fecha(top.fecha, lang)}.`
      : `The ${esCaro ? "most expensive" : "cheapest"} job ${dondeJ} was ${top.nombre}'s: ${usd(top.monto)}, on ${fecha(top.fecha, lang)}.` };
  }
  // Quien más pagó en el mes: la suma de sus pagos de ese mes.
  if ((frase("pago mas") || frase("paid the most") || frase("has paid the most") || frase("pago menos") || frase("paid the least")) && (frase("este mes") || frase("this month"))) {
    const sumas = new Map<string, number>();
    for (const p of L.pagos) if ((p.clase === "paid" || p.clase === "prepaid") && p.fecha.startsWith(L.hoy.slice(0, 7))) sumas.set(p.nombre, (sumas.get(p.nombre) ?? 0) + p.monto);
    if (sumas.size) {
      const menosP = frase("pago menos") || frase("paid the least");
      const [nombre, total] = [...sumas.entries()].sort((a, b) => (menosP ? a[1] - b[1] : b[1] - a[1]))[0];
      return { familia: "cobrado", texto: es
        ? `${menosP ? "Quien menos pagó" : "Quien más pagó"} este mes es ${nombre}: ${usd(total)}.`
        : `${menosP ? "The one who paid the least" : "The one who paid the most"} this month is ${nombre}: ${usd(total)}.` };
    }
  }
  // El primer pago de un mes nombrado: el más antiguo de ese mes.
  if ((tiene("primero") || tiene("primer") || tiene("first")) && (tiene("pago") || tiene("pago") || tiene("paid") || tiene("pay"))) {
    const mesTokP = toks.find((t) => MES_TOK[t] !== undefined);
    if (mesTokP !== undefined) {
      const ym = `${Number(L.hoy.slice(0, 4)) - (MES_TOK[mesTokP] + 1 > Number(L.hoy.slice(5, 7)) ? 1 : 0)}-${String(MES_TOK[mesTokP] + 1).padStart(2, "0")}`;
      const deEseMes = L.pagos.filter((p) => (p.clase === "paid" || p.clase === "prepaid") && p.fecha.startsWith(ym)).sort((a, b) => a.fecha.localeCompare(b.fecha));
      if (deEseMes.length) {
        const u = deEseMes[0];
        return { familia: "cobrado", texto: es
          ? `El primero que pagó en ${es ? MESES_ES[MES_TOK[mesTokP]] : MESES_EN[MES_TOK[mesTokP]]} fue ${u.nombre}: ${usd(u.monto)} el ${fecha(u.fecha, lang)}.`
          : `The first to pay in ${MESES_EN[MES_TOK[mesTokP]]} was ${u.nombre}: ${usd(u.monto)} on ${fecha(u.fecha, lang)}.` };
      }
    }
  }
  // El ritmo: más seguido es el número de días más chico.
  if (frase("mas seguido") || frase("menos seguido") || frase("most often") || frase("least often") || frase("most frequent") || frase("least frequent") || frase("mas frecuente") || frase("menos frecuente")) {
    const conRitmo = regulares.filter((c) => c.frequencyDays);
    if (!conRitmo.length) return null;
    const menos = frase("menos seguido") || frase("least often") || frase("least frequent") || frase("menos frecuente");
    const extremo = menos ? Math.max(...conRitmo.map((c) => c.frequencyDays!)) : Math.min(...conRitmo.map((c) => c.frequencyDays!));
    const ganan = conRitmo.filter((c) => c.frequencyDays === extremo);
    const nombres = ganan.map((c) => nombreCorto(c)).join(", ");
    const notaTemp = ganan.some((c) => c.seasonStart) ? (es ? " (en su temporada)" : " (in their season)") : "";
    return { familia: "cliente", texto: es
      ? `${menos ? "Quien viene menos seguido" : "Quien viene más seguido"}: ${nombres} (cada ${extremo} días)${notaTemp}.`
      : `${menos ? "The least frequent visitor" : "The most frequent visitor"}: ${nombres} (every ${extremo} days)${notaTemp}.` };
  }
  // Un rasgo subjetivo no ordena la cartera: la puntualidad no
  // es una marca del libro.
  if (tiene("puntual") || tiene("puntuales") || tiene("punctual") || tiene("punctually")) {
    return { familia: "desconocido", texto: es ? "El libro no lleva esa marca de ningún cliente: anota su trabajo, sus pagos y su contacto, no un rasgo de su carácter." : "The book carries no such mark for any client: it notes their work, their payments and their contact, not a trait of their character.", ejemplos: EJEMPLOS.slice(0, 4) };
  }
  // El precio extremo en inglés («who pays me the most per cut»)
  // es de la familia de precios, como en español.
  if ((frase("pays me the most") || frase("pays the most") || frase("pays me the least") || frase("pays the least")) && tiene("cut")) {
    return respPrecios(L, lang, toks);
  }
  // Lo del mes normal: el mensual de cada ficha, en su extremo.
  if ((frase("deja mas") || frase("deja menos") || frase("mas deja") || frase("menos deja") || frase("brings in the most") || frase("brings in the least") || (tiene("leaves") && (tiene("most") || tiene("least")))) && (tiene("mes") || tiene("month"))) {
    const conMensual = regulares.map((c) => ({ c, p: porCliente(L, c.id) })).filter((x) => x.p && x.p.mensual > 0);
    if (!conMensual.length) return null;
    const menos = frase("deja menos") || frase("menos deja") || frase("brings in the least") || (tiene("leaves") && tiene("least"));
    const ordenados = [...conMensual].sort((a, b) => (menos ? a.p!.mensual - b.p!.mensual : b.p!.mensual - a.p!.mensual));
    const top = ordenados[0];
    return { familia: "cliente", texto: es
      ? `${menos ? "Quien menos te deja al mes" : "Quien más te deja al mes"} es ${nombreCorto(top.c)}: ${usd(top.p!.mensual)} en un mes normal de su ritmo.`
      : `${menos ? "The one who leaves you the least per month" : "The one who leaves you the most per month"} is ${nombreCorto(top.c)}: ${usd(top.p!.mensual)} in a normal month of their rhythm.` };
  }
  // La lista ordenada por el mensual, cuando se pide ordenar.
  if ((tiene("ordena") || tiene("orden") || tiene("order") || tiene("rank") || tiene("ranking") || frase("del que mas") || frase("from the most")) &&
      (tiene("mes") || tiene("month") || tiene("mensual") || tiene("monthly")) && (tiene("deja") || tiene("dejan") || tiene("leave") || tiene("leaves") || tiene("bring") || tiene("brings"))) {
    const conMensual = regulares.map((c) => ({ c, p: porCliente(L, c.id) })).filter((x) => x.p && x.p.mensual > 0)
      .sort((a, b) => b.p!.mensual - a.p!.mensual);
    if (!conMensual.length) return null;
    const lista = conMensual.map((x, i) => `${i + 1}. ${nombreCorto(x.c)}: ${usd(x.p!.mensual)}`).join("; ");
    return { familia: "cliente", texto: es
      ? `Tus clientes regulares, por lo que dejan en un mes normal: ${lista}.`
      : `Your regular clients, by what they leave in a normal month: ${lista}.` };
  }
  // Las veces de este mes, en su extremo.
  if ((frase("mas veces") || frase("menos veces") || frase("most times") || frase("fewest times") || frase("most visits")) && (frase("este mes") || frase("this month"))) {
    const conVeces = regulares.map((c) => ({ c, p: porCliente(L, c.id) })).filter((x) => x.p);
    if (!conVeces.length) return null;
    const menos = frase("menos veces") || frase("fewest times");
    const ordenados = [...conVeces].sort((a, b) => (menos ? (a.p!.hechosMes - b.p!.hechosMes) : (b.p!.hechosMes - a.p!.hechosMes)));
    const extremo = ordenados[0].p!.hechosMes;
    const ganan = ordenados.filter((x) => x.p!.hechosMes === extremo);
    const nombres = ganan.map((x) => nombreCorto(x.c)).join(", ");
    return { familia: "hecho", texto: es
      ? `${menos ? "Quien menos veces ha venido" : "Quien más veces ha venido"} este mes: ${nombres} (${extremo} ${extremo === 1 ? "vez" : "veces"}, ${usd(ganan.reduce((t, x) => t + x.p!.hechoMes, 0))} de trabajo).`
      : `${menos ? "The one who has come fewest times" : "The one who has come most times"} this month: ${nombres} (${extremo} ${extremo === 1 ? "time" : "times"}, ${usd(ganan.reduce((t, x) => t + x.p!.hechoMes, 0))} of work).` };
  }
  // Lo pagado en total por cada quien, en su extremo.
  if (frase("ha pagado mas") || frase("ha pagado menos") || frase("pagado mas en total") || frase("pagado menos en total") || frase("que mas me ha pagado") || frase("mas me ha pagado") || frase("mayor pagador") || frase("paid me the most") || frase("paid me the least") || frase("paid the most") || frase("paid the least") || frase("biggest payer") || (tiene("paid") && tiene("total") && (tiene("most") || tiene("least")))) {
    const totales = new Map<string, number>();
    for (const p of L.pagos) if (p.clase === "paid" || p.clase === "prepaid") totales.set(p.nombre, (totales.get(p.nombre) ?? 0) + p.monto);
    if (!totales.size) return null;
    const menos = frase("ha pagado menos") || frase("pagado menos en total") || tiene("least");
    const ordenados = [...totales.entries()].sort((a, b) => (menos ? a[1] - b[1] : b[1] - a[1]));
    const [nombre, total] = ordenados[0];
    return { familia: "cobrado", texto: es
      ? `${menos ? "Quien menos te ha pagado en total" : "Quien más te ha pagado en total"} es ${nombre}: ${usd(total)} en pagos anotados.`
      : `${menos ? "The one who has paid you the least in total" : "The one who has paid you the most in total"} is ${nombre}: ${usd(total)} in noted payments.` };
  }
  return null;
}

// Los pagos de una fecha exacta: la lista de ese día, con su
// total. La fecha se lee del día y el mes nombrados.
function respPagosFecha(L: Lectura, lang: Lang, toks: string[]): Respuesta | null {
  const es = lang === "es";
  if (!(hasPhrase(toks, "que pagos") || hasPhrase(toks, "what payments") || hasPhrase(toks, "cuales pagos") || hasPhrase(toks, "which payments") || hasPhrase(toks, "cuantos pagos") || hasPhrase(toks, "how many payments"))) return null;
  const mesTok = toks.find((t) => MES_TOK[t] !== undefined);
  if (!mesTok) return null;
  const m = MES_TOK[mesTok];
  const diaTok = toks.find((t) => /^\d{1,2}$/.test(t) && Number(t) >= 1 && Number(t) <= 31);
  if (!diaTok) return null;
  const f = `${L.hoy.slice(0, 4)}-${String(m + 1).padStart(2, "0")}-${diaTok.padStart(2, "0")}`;
  const deEse = L.pagos.filter((p) => p.fecha === f);
  const lista = deEse.map((p) => `${p.nombre} (${usd(p.monto)})`).join("; ");
  const total = deEse.reduce((t, p) => t + p.monto, 0);
  return {
    familia: "cobrado",
    texto: deEse.length
      ? (es ? `El ${fecha(f, lang)} entraron ${deEse.length} ${deEse.length === 1 ? "pago" : "pagos"}: ${lista}. En total, ${usd(total)}.` : `On ${fecha(f, lang)}, ${deEse.length} ${deEse.length === 1 ? "payment" : "payments"} came in: ${lista}. In total, ${usd(total)}.`)
      : (es ? `El ${fecha(f, lang)} no entró ningún pago.` : `No payment came in on ${fecha(f, lang)}.`),
  };
}

// Los trabajos hechos después o antes de una fecha nombrada,
// desde la lista de hechos de los últimos 90 días.
function respHechosRango(L: Lectura, lang: Lang, toks: string[]): Respuesta | null {
  const es = lang === "es";
  const despues = hasPhrase(toks, "despues del") || hasPhrase(toks, "despues de") || toks.includes("after") || hasPhrase(toks, "a partir del");
  const antes = hasPhrase(toks, "antes del") || hasPhrase(toks, "antes de") || toks.includes("before");
  if (!despues && !antes) return null;
  if (!(toks.includes("trabajos") || toks.includes("trabajo") || toks.includes("jobs") || toks.includes("job") || toks.includes("work") || hasPhrase(toks, "se hizo") || hasPhrase(toks, "se hicieron") || hasPhrase(toks, "was done") || hasPhrase(toks, "were done"))) return null;
  const mesTok = toks.find((t) => MES_TOK[t] !== undefined);
  if (!mesTok) return null;
  const m = MES_TOK[mesTok];
  const diaTok = toks.find((t) => /^\d{1,2}$/.test(t) && Number(t) >= 1 && Number(t) <= 31);
  if (!diaTok) return null;
  const f = `${L.hoy.slice(0, 4)}-${String(m + 1).padStart(2, "0")}-${diaTok.padStart(2, "0")}`;
  const sel = L.hechos.filter((h) => (despues ? h.fecha > f : h.fecha < f)).sort((a, b) => a.fecha.localeCompare(b.fecha));
  const lista = sel.map((h) => `${h.nombre} (${usd(h.monto)}, ${es ? "el" : "on"} ${fecha(h.fecha, lang)})`).join("; ");
  const total = sel.reduce((t, h) => t + h.monto, 0);
  return {
    familia: "hecho",
    texto: sel.length
      ? (es ? `${despues ? "Después" : "Antes"} del ${fecha(f, lang)} se hicieron ${sel.length} trabajos: ${lista}. En total, ${usd(total)} de trabajo hecho.` : `${despues ? "After" : "Before"} ${fecha(f, lang)}, ${sel.length} jobs were done: ${lista}. In total, ${usd(total)} of work done.`)
      : (es ? `${despues ? "Después" : "Antes"} del ${fecha(f, lang)} no hay trabajos hechos en la lista de los últimos 90 días.` : `No done jobs ${despues ? "after" : "before"} ${fecha(f, lang)} in the last 90 days' list.`),
  };
}

// El rango de dos fechas se suma día a día sobre las
// listas (cacería extrema, clase C): «entre el 11 y el 13»,
// «del 10 al 15», la quincena y «la semana del 16» son una
// ventana propia; ninguna cifra de un solo día ni de la
// unidad entera puede salir como su respuesta.
function respRangoFechas(L: Lectura, lang: Lang, toks: string[]): Respuesta | null {
  const es = lang === "es";
  const esCobrado = anyGate(toks, GATES.cobrado) || toks.includes("entro") || toks.includes("entraron") || toks.includes("ingreso") || toks.includes("pagos") || toks.includes("payments") || hasPhrase(toks, "came in");
  // Un rango de dos días con su materia nombrada
  // («los trabajos del 8 al 14») entra aunque la
  // puerta de la familia no lo nombre: su parseo de
  // abajo es el que decide, con sus cercas.
  const esHecho = anyGate(toks, GATES.hecho) ||
    ((toks.includes("trabajos") || toks.includes("trabajo") || toks.includes("jobs") || toks.includes("job")) &&
     (toks.includes("del") || toks.includes("entre") || toks.includes("from") || toks.includes("between")) &&
     toks.filter((t) => /^(\d{1,2})(st|nd|rd|th)?$/.test(t)).length >= 2);
  if (!esCobrado && !esHecho) return null;
  const hoyY = Number(L.hoy.slice(0, 4));
  const hoyM = Number(L.hoy.slice(5, 7));
  // El mes puede venir por su nombre entero en cualquiera
  // de los dos idiomas, no solo por la abreviatura.
  const MES_ANY: Record<string, number> = { ...MES_TOK };
  MESES_ES.forEach((n, i) => { MES_ANY[norm(n)] = i; });
  MESES_EN.forEach((n, i) => { MES_ANY[n.toLowerCase()] = i; });
  // El año de un mes nombrado: su ocurrencia más cercana
  // (la regla del mes nombrado; el empate va al pasado).
  const anoDe = (m: number): number => {
    const diff = (hoyM - (m + 1) + 12) % 12;
    if (diff <= 6) return hoyY - (m + 1 > hoyM ? 1 : 0);
    return hoyY + (m + 1 < hoyM ? 1 : 0);
  };
  const isoDe = (y: number, m: number, d: number): string | null => {
    const f = `${y}-${String(m + 1).padStart(2, "0")}-${String(d).padStart(2, "0")}`;
    const dt = new Date(f + "T12:00:00Z");
    return dt.getUTCMonth() === m && dt.getUTCDate() === d ? f : null;
  };
  let f1: string | null = null;
  let f2: string | null = null;
  // La quincena nombrada: días 1-15 o 16-fin del mes.
  if (toks.includes("quincena") || hasPhrase(toks, "first half") || hasPhrase(toks, "second half")) {
    const mesTok = toks.find((t) => MES_ANY[t] !== undefined);
    const m = mesTok !== undefined ? MES_ANY[mesTok] : hoyM - 1;
    const y = mesTok !== undefined ? anoDe(m) : hoyY;
    const segunda = toks.includes("segunda") || hasPhrase(toks, "second half");
    const ultimo = new Date(Date.UTC(y, m + 1, 0)).getUTCDate();
    f1 = isoDe(y, m, segunda ? 16 : 1);
    f2 = isoDe(y, m, segunda ? ultimo : 15);
  }
  // «La última semana de noviembre»: la semana
  // lunes-domingo del último domingo del mes (la última
  // semana entera que el mes contiene) (ronda 2, clase
  // C: se servía el mes entero). La PRIMERA semana de
  // un mes no es ventana del libro: la construcción y
  // el quemado de la Regla la fijan en desconocido
  // (CH27, CO15) y así queda.
  if (!f1 && (toks.includes("semana") || toks.includes("week")) &&
      (toks.includes("ultima") || toks.includes("last"))) {
    const mesTok = toks.find((t) => MES_ANY[t] !== undefined);
    if (mesTok !== undefined) {
      const m = MES_ANY[mesTok];
      const y = anoDe(m);
      const ultimoDia = new Date(Date.UTC(y, m + 1, 0)).getUTCDate();
      const base = isoDe(y, m, ultimoDia);
      if (base) {
        const ultimoDomingo = menosDiasISO(base, dowDe(base));
        f1 = lunesDeISO(ultimoDomingo);
        f2 = ultimoDomingo;
      }
    }
  }
  // El rango de meses sin días («entre agosto y
  // octubre», y también «de agosto a octubre» y
  // «from august to october»): del primer día del mes
  // más temprano al último del más tardío, con el mes
  // hueco dentro sumando cero (ronda 2, clase C; la
  // forma con «de…a» se cortaba en su primer mes,
  // anexo de la cacería de 3 horas). La cerca es la de
  // siempre: dos meses distintos nombrados y ningún
  // día suelto.
  if (!f1 && (toks.includes("entre") || toks.includes("between") || toks.includes("from") || toks.includes("de") || toks.includes("a") || toks.includes("to"))) {
    const mesesR: number[] = [];
    for (const t of toks) if (MES_ANY[t] !== undefined && !mesesR.includes(MES_ANY[t])) mesesR.push(MES_ANY[t]);
    const hayDia = toks.some((t) => /^\d{1,2}$/.test(t) && Number(t) >= 1 && Number(t) <= 31);
    if (mesesR.length >= 2 && !hayDia) {
      const yms = mesesR.map((m) => ({ m, y: anoDe(m) })).sort((a, b) => (a.y * 12 + a.m) - (b.y * 12 + b.m));
      const ini = yms[0];
      const fin = yms[yms.length - 1];
      if (ini.y !== fin.y || ini.m !== fin.m) {
        f1 = isoDe(ini.y, ini.m, 1);
        const ultimoF = new Date(Date.UTC(fin.y, fin.m + 1, 0)).getUTCDate();
        f2 = isoDe(fin.y, fin.m, ultimoF);
      }
    }
  }
  // «La semana del 16»: la semana lunes-domingo de ese día.
  // Con DOS días la forma es un rango («la semana del 8 al
  // 14») y manda el rango de abajo, no esta semana.
  if (!f1 && (toks.includes("semana") || toks.includes("week")) && (toks.includes("del") || toks.includes("of")) &&
      toks.filter((t) => /^\d{1,2}$/.test(t) && Number(t) >= 1 && Number(t) <= 31).length === 1) {
    const diaTok = toks.find((t) => /^\d{1,2}$/.test(t) && Number(t) >= 1 && Number(t) <= 31);
    const mesTok = toks.find((t) => MES_ANY[t] !== undefined);
    if (diaTok) {
      const m = mesTok !== undefined ? MES_ANY[mesTok] : hoyM - 1;
      const y = mesTok !== undefined ? anoDe(m) : hoyY;
      const base = isoDe(y, m, Number(diaTok));
      if (base) { f1 = lunesDeISO(base); f2 = menosDiasISO(f1, -6); }
    }
  }
  // El rango con dos días: «entre el 11 y el 13 de
  // noviembre», «del 28 de noviembre al 3 de diciembre».
  if (!f1) {
    const marca = toks.includes("entre") || toks.includes("between") || toks.includes("del") || toks.includes("from");
    if (!marca) return null;
    const dias: { d: number; m: number | null }[] = [];
    let pendiente: number | null = null;
    let ultimoMes: number | null = null;
    for (let i = 0; i < toks.length; i++) {
      const t = toks[i];
      const mDia = /^(\d{1,2})(st|nd|rd|th)?$/.exec(t);
      if (mDia && Number(mDia[1]) >= 1 && Number(mDia[1]) <= 31) {
        if (pendiente !== null) dias.push({ d: pendiente, m: ultimoMes });
        pendiente = Number(mDia[1]);
        continue;
      }
      if (MES_ANY[t] !== undefined) {
        ultimoMes = MES_ANY[t];
        if (pendiente !== null) { dias.push({ d: pendiente, m: MES_ANY[t] }); pendiente = null; }
        else if (dias.length && dias[dias.length - 1].m === null) dias[dias.length - 1].m = MES_ANY[t];
      }
    }
    if (pendiente !== null) dias.push({ d: pendiente, m: ultimoMes });
    if (dias.length !== 2) return null;
    const [a, b] = dias;
    let mA = a.m ?? b.m;
    let mB = b.m ?? a.m;
    // Sin mes nombrado, el rango cae en el mes en
    // curso; si ese rango aún no llega, cae en el
    // mes pasado (la ocurrencia más cercana).
    if (mA === null || mB === null) {
      const hoyY2 = Number(L.hoy.slice(0, 4));
      const hoyM2 = Number(L.hoy.slice(5, 7)) - 1;
      let f1c = isoDe(hoyY2, hoyM2, a.d);
      let f2c = isoDe(hoyY2, hoyM2, b.d);
      if (f1c && f1c > L.hoy) {
        const pm = hoyM2 === 0 ? 11 : hoyM2 - 1;
        const py = hoyM2 === 0 ? hoyY2 - 1 : hoyY2;
        f1c = isoDe(py, pm, a.d);
        f2c = isoDe(py, pm, b.d);
      }
      f1 = f1c; f2 = f2c;
      mA = -1; mB = -1;
    } else {
      f1 = isoDe(anoDe(mA), mA, a.d);
      f2 = isoDe(anoDe(mB), mB, b.d);
    }
    if (!f1 || !f2) {
      return { familia: esHecho && !esCobrado ? "hecho" : "cobrado", texto: es ? "Esa fecha no existe: el mes nombrado no trae ese día." : "That date does not exist: the named month does not carry that day." };
    }
    if (f1 > f2) return null;
  }
  if (!f1 || !f2) return null;
  // Fuera del alcance de la lista se declara, no se
  // sustituye (la misma cerca que los brazos de día).
  if (f2 < L.hechosDesde) {
    return { familia: esHecho && !esCobrado ? "hecho" : "cobrado", texto: es
      ? `Esa ventana queda fuera de mi alcance: la lista llega hasta el ${fecha(L.hechosDesde, lang)}, y antes de eso no tengo nada anotado.`
      : `That window is out of my reach: the list reaches back to ${fecha(L.hechosDesde, lang)}, and before that I have nothing noted.` };
  }
  const rangoTxt = es ? `Entre el ${fecha(f1, lang)} y el ${fecha(f2, lang)}` : `Between ${fecha(f1, lang)} and ${fecha(f2, lang)}`;
  if (esHecho && !esCobrado) {
    const items = L.hechos.filter((h) => h.fecha >= f1! && h.fecha <= f2!);
    const suma = items.reduce((t, h) => t + h.monto, 0);
    if (items.length === 0) return { familia: "hecho", texto: `${rangoTxt} ${es ? "no hiciste ningún trabajo." : "you did no work."}` };
    const lineas = items.map((h) => `${h.nombre} (${usd(h.monto)}, ${es ? "el" : "on"} ${fecha(h.fecha, lang)})`).join("; ");
    // El conteo del rango (cacería 3AC): preguntado
    // cuántos trabajos, la respuesta abre con el
    // conteo y su plata, con la misma lista.
    if ((toks.includes("cuantos") || toks.includes("cuantas") || hasPhrase(toks, "how many")) &&
        (toks.includes("trabajos") || toks.includes("trabajo") || toks.includes("jobs") || toks.includes("job"))) {
      return { familia: "hecho", texto: es
        ? `${rangoTxt} hiciste ${items.length} ${items.length === 1 ? "trabajo" : "trabajos"}, por ${usd(suma)}: ${lineas}.`
        : `${rangoTxt} you did ${items.length} ${items.length === 1 ? "job" : "jobs"}, for ${usd(suma)}: ${lineas}.` };
    }
    return { familia: "hecho", texto: es ? `${rangoTxt} hiciste ${usd(suma)} de trabajo: ${lineas}.` : `${rangoTxt} you completed ${usd(suma)} of work: ${lineas}.` };
  }
  const items = L.pagos.filter((p) => p.fecha >= f1! && p.fecha <= f2!);
  const suma = items.reduce((t, p) => t + p.monto, 0);
  if (items.length === 0) return { familia: "cobrado", texto: `${rangoTxt} ${es ? "no entró ningún pago." : "no payment came in."}` };
  const lineas = items.map((p) => `${p.nombre} (${usd(p.monto)}, ${es ? "el" : "on"} ${fecha(p.fecha, lang)})`).join("; ");
  return { familia: "cobrado", texto: es ? `${rangoTxt} entraron ${usd(suma)}: ${lineas}.` : `${rangoTxt} ${usd(suma)} came in: ${lineas}.` };
}

// El calendario contado desde hoy: días que faltan para el 1 de
// un mes nombrado, o días pasados desde que ese mes empezó. Sale
// de «hoy», que la lectura sí trae; no toca ninguna cuenta.
function respCalendario(L: Lectura, lang: Lang, toks: string[]): Respuesta | null {
  const es = lang === "es";
  const mesTok = toks.find((t) => MES_TOK[t] !== undefined);
  if (!mesTok) return null;
  const m = MES_TOK[mesTok];
  const faltaPara = hasPhrase(toks, "cuantos dias faltan") || hasPhrase(toks, "cuantos dias quedan") || hasPhrase(toks, "how many days until") || hasPhrase(toks, "how many days left") || hasPhrase(toks, "how many days are left");
  const pasoDesde = (hasPhrase(toks, "han pasado") || hasPhrase(toks, "ha pasado") || hasPhrase(toks, "have passed")) && (toks.includes("empezo") || toks.includes("started") || toks.includes("desde") || toks.includes("de") || toks.includes("since"));
  if (!faltaPara && !pasoDesde) return null;
  const hoyD = new Date(L.hoy + "T12:00:00");
  const iso = (d: Date) => `${d.getFullYear()}-${String(d.getMonth() + 1).padStart(2, "0")}-01`;
  const nombre = es ? MESES_ES[m] : MESES_EN[m];
  const diasTxt = (d: number) => es ? (d === 1 ? "1 día" : `${d} días`) : (d === 1 ? "1 day" : `${d} days`);
  // Nombrado un día junto al mes («para el 2 de marzo»,
  // «para el 29 de febrero»), la cuenta va a ESA fecha,
  // no al 1 del mes: el brazo respondía el 1 siempre, y
  // con un día que no existe cada año (el 29 de
  // febrero) la pasada buena es la del año en que sí
  // cae, contada año a año hasta hallarla.
  const mesIdxC = toks.indexOf(mesTok);
  const diaTokC = [toks[mesIdxC - 1], toks[mesIdxC - 2], toks[mesIdxC + 1], toks[mesIdxC + 2]].find((t) => t && /^\d{1,2}$/.test(t));
  if (diaTokC) {
    const diaC = parseInt(diaTokC, 10);
    const isoDia = (y: number) => `${y}-${String(m + 1).padStart(2, "0")}-${String(diaC).padStart(2, "0")}`;
    if (faltaPara) {
      for (let k = 0; k < 6; k++) {
        const y = hoyD.getFullYear() + k;
        const cand = new Date(y, m, diaC);
        if (cand.getMonth() !== m || cand.getDate() !== diaC) continue;
        if (cand.getTime() <= hoyD.getTime()) continue;
        const d = diasEntre(L.hoy, isoDia(y));
        return { familia: "hoy", texto: es ? `Para el ${diaC} de ${nombre} faltan ${diasTxt(d)}.` : `${nombre} ${diaC} is ${diasTxt(d)} away.` };
      }
      return null;
    }
    if (pasoDesde) {
      for (let k = 0; k < 6; k++) {
        const y = hoyD.getFullYear() - k;
        const cand = new Date(y, m, diaC);
        if (cand.getMonth() !== m || cand.getDate() !== diaC) continue;
        if (cand.getTime() > hoyD.getTime()) continue;
        const d = diasEntre(isoDia(y), L.hoy);
        return { familia: "hoy", texto: es ? `Desde el ${diaC} de ${nombre} han pasado ${diasTxt(d)}.` : `${diasTxt(d)} have passed since ${nombre} ${diaC}.` };
      }
      return null;
    }
  }
  if (faltaPara) {
    let target = new Date(hoyD.getFullYear(), m, 1);
    if (target.getTime() <= hoyD.getTime()) target = new Date(hoyD.getFullYear() + 1, m, 1);
    const d = diasEntre(L.hoy, iso(target));
    return { familia: "hoy", texto: es ? `Para el 1 de ${nombre} faltan ${diasTxt(d)}.` : `The 1st of ${nombre} is ${diasTxt(d)} away.` };
  }
  const inicio = new Date(hoyD.getFullYear(), m, 1);
  if (inicio.getTime() > hoyD.getTime()) {
    const d = diasEntre(L.hoy, iso(inicio));
    return { familia: "hoy", texto: es ? `${nombre[0].toUpperCase() + nombre.slice(1)} todavía no empieza este año: empieza en ${diasTxt(d)}.` : `${nombre} has not started yet this year: it begins in ${diasTxt(d)}.` };
  }
  const d = diasEntre(iso(inicio), L.hoy);
  return { familia: "hoy", texto: es ? `Desde el 1 de ${nombre} han pasado ${diasTxt(d)}.` : `${diasTxt(d)} have passed since the 1st of ${nombre}.` };
}

/* ------------------------------------------------------------ regla de tiempo */
// LA REGLA DE TIEMPO (Oscar, 2026-11-29), con su desconfianza
// permanente asentada: el tiempo es complejo y no se soluciona
// en una sola pasada, así que esta maquinaria se sigue
// procesando. Toda expresión relativa se resuelve contra el hoy
// verdadero a su ventana exacta: el día suelto se lee de las
// listas de pagos y de hechos, el mes entero de la serie de
// meses o de las listas, cada fuente hasta donde alcanza, y lo
// que queda fuera del alcance se declara con el alcance
// nombrado. Nunca se sirve la cifra de otra ventana.

const NUM_TOK: Record<string, number> = {
  un: 1, una: 1, uno: 1, one: 1, a: 1, an: 1,
  dos: 2, two: 2, tres: 3, three: 3, cuatro: 4, four: 4,
  cinco: 5, five: 5, seis: 6, six: 6, siete: 7, seven: 7,
  ocho: 8, eight: 8, nueve: 9, nine: 9, diez: 10, ten: 10,
  once: 11, eleven: 11, doce: 12, twelve: 12,
};

function isoDesde(hoy: string, dias: number): string {
  const d = new Date(hoy + "T12:00:00Z");
  d.setUTCDate(d.getUTCDate() + dias);
  return d.toISOString().slice(0, 10);
}

function isoMesesDesde(hoy: string, meses: number): string {
  const d = new Date(hoy + "T12:00:00Z");
  const diaOrig = Number(hoy.slice(8, 10));
  d.setUTCDate(1);
  d.setUTCMonth(d.getUTCMonth() + meses);
  const ultimoDia = new Date(Date.UTC(d.getUTCFullYear(), d.getUTCMonth() + 1, 0)).getUTCDate();
  d.setUTCDate(Math.min(diaOrig, ultimoDia));
  return d.toISOString().slice(0, 10);
}

// El día suelto al que apunta una expresión relativa de pasado:
// ayer, antier, hace N días/semanas/meses/años, el día de semana
// pasado. null si la pregunta no trae ninguna.
function puntoRelativo(L: Lectura, toks: string[]): string | null {
  const tiene = (t: string) => toks.includes(t);
  const frase = (p: string) => hasPhrase(toks, p);
  if (tiene("antier") || tiene("anteayer") || frase("day before yesterday")) return isoDesde(L.hoy, -2);
  if (tiene("ayer") || tiene("yesterday")) return isoDesde(L.hoy, -1);
  const numEn = (t: string | undefined): number | null => {
    if (t === undefined) return null;
    if (/^\d+$/.test(t)) return Number(t);
    return NUM_TOK[t] ?? null;
  };
  const unidadDe = (t: string | undefined): { d: number } | { m: number } | null => {
    if (t === undefined) return null;
    if (["dia", "dias", "day", "days"].includes(t)) return { d: 1 };
    if (["semana", "semanas", "week", "weeks"].includes(t)) return { d: 7 };
    if (["mes", "meses", "month", "months"].includes(t)) return { m: 1 };
    if (["ano", "anos", "year", "years"].includes(t)) return { m: 12 };
    return null;
  };
  const aplicar = (n: number, u: { d: number } | { m: number }): string =>
    "d" in u ? isoDesde(L.hoy, -n * u.d) : isoMesesDesde(L.hoy, -n * u.m);
  const hi = toks.indexOf("hace");
  if (hi >= 0) {
    const n = numEn(toks[hi + 1]);
    const u = unidadDe(toks[hi + 2]);
    if (n !== null && u !== null) return aplicar(n, u);
  }
  const ai = toks.indexOf("ago");
  if (ai >= 2) {
    const n = numEn(toks[ai - 2]);
    const u = unidadDe(toks[ai - 1]);
    if (n !== null && u !== null) return aplicar(n, u);
  }
  const diaTok = toks.find((t) => DIA_TOK[t] !== undefined);
  if (diaTok !== undefined) {
    // El día habitual («los lunes») no es un día suelto.
    const idxD = toks.indexOf(diaTok);
    if (idxD > 0 && ["los", "las", "cada", "every"].includes(toks[idxD - 1])) return null;
    const estricto = tiene("pasado") || tiene("pasada") || tiene("last");
    let delta = (dowDe(L.hoy) - DIA_TOK[diaTok] + 7) % 7;
    if (estricto && delta === 0) delta = 7;
    return isoDesde(L.hoy, -delta);
  }
  return null;
}

// El mes entero ya pasado al que apunta la pregunta: «el mes
// pasado», un mes nombrado que no es el corriente, o «el pasado»
// en una comparación contra este mes.
function mesRelativo(L: Lectura, lang: Lang, toks: string[]): { ym: string; nombre: string } | null {
  const es = lang === "es";
  const tiene = (t: string) => toks.includes(t);
  const frase = (p: string) => hasPhrase(toks, p);
  const nombreDe = (ym: string) => (es ? MESES_ES[Number(ym.slice(5, 7)) - 1] : MESES_EN[Number(ym.slice(5, 7)) - 1]);
  if (frase("mes pasado") || frase("last month") ||
      ((tiene("pasado") || tiene("last")) && (frase("este mes") || frase("this month")) && (tiene("o") || tiene("or") || tiene("mas") || tiene("more") || tiene("than")) &&
        !frase("semana pasada") && !frase("last week"))) {
    const ym = isoMesesDesde(L.hoy, -1).slice(0, 7);
    return { ym, nombre: nombreDe(ym) };
  }
  const mesTok = toks.find((t) => MES_TOK[t] !== undefined);
  if (mesTok === undefined) return null;
  const m0 = MES_TOK[mesTok];
  const esteM = Number(L.hoy.slice(5, 7)) - 1;
  if (m0 === esteM) return null;
  const anio = Number(L.hoy.slice(0, 4)) - (m0 > esteM ? 1 : 0);
  const ym = `${anio}-${String(m0 + 1).padStart(2, "0")}`;
  return { ym, nombre: nombreDe(ym) };
}

// Lo hecho de un mes entero: la serie de meses de la lectura
// manda; sin ella, la lista de hechos si el mes cae dentro de
// su alcance (la lista empieza en hechosDesde).
function hechoDelMes(L: Lectura, ym: string): { valor: number; n: number; fuente: "serie" | "lista" } | null {
  const serie = L.meses.find((m) => m.ym === ym);
  if (serie) return { valor: serie.valor, n: -1, fuente: "serie" };
  const ini = `${ym}-01`;
  const fin = isoMesesDesde(ini, 1);
  if (fin <= L.hechosDesde) return null;
  const del = L.hechos.filter((h) => h.fecha >= ini && h.fecha < fin);
  return { valor: del.reduce((t, h) => t + h.monto, 0), n: del.length, fuente: "lista" };
}

// Lo cobrado de un mes entero, de la lista de pagos: solo si el
// mes entero cae dentro de lo que la lista alcanza.
function cobradoDelMes(L: Lectura, ym: string): { valor: number; n: number } | null {
  if (!L.pagos.length) return null;
  const ini = `${ym}-01`;
  const fin = isoMesesDesde(ini, 1);
  const minP = L.pagos.reduce((m, p) => (p.fecha < m ? p.fecha : m), L.pagos[0].fecha);
  // La negativa es solo para el mes que TERMINA antes del
  // primer pago anotado (la misma forma que hechoDelMes
  // con hechosDesde): un mes que EMPIEZA antes del primer
  // pago pero lo contiene — el mes en que el libro
  // arrancó a cobrar — se suma de la lista, no se niega.
  if (fin <= minP || fin > isoDesde(L.hoy, 1)) return null;
  const del = L.pagos.filter((p) => p.fecha >= ini && p.fecha < fin);
  return { valor: del.reduce((t, p) => t + p.monto, 0), n: del.length };
}

// El día suelto, el mes pasado y la semana antepasada de las
// preguntas de dinero y de trabajo, resueltos contra hoy.
function respTiempoRelativo(L: Lectura, lang: Lang, toks: string[]): Respuesta | null {
  const es = lang === "es";
  const tiene = (t: string) => toks.includes(t);
  const frase = (p: string) => hasPhrase(toks, p);
  // Los huecos y la agenda no son ventanas de dinero: «¿hay
  // hueco el sábado?» no pide las cifras del sábado pasado.
  if (tiene("hueco") || tiene("huecos") || tiene("espacio") || tiene("room") || tiene("opening")) return null;
  // El trabajo extremo de un mes («el trabajo más caro del
  // mes pasado») es del superlativo, no del resumen del mes
  // (ola C3-50).
  if (frase("trabajo mas caro") || frase("most expensive job") || frase("trabajo mas barato") || frase("cheapest job") || frase("trabajo mas chico") || frase("smallest job") || frase("least expensive job") || frase("biggest job")) return null;
  const gateCobrado = anyGate(toks, GATES.cobrado);
  const gateHecho = anyGate(toks, GATES.hecho);
  const esCobrado = gateCobrado || tiene("pago") || tiene("pagos") || tiene("payment") || tiene("payments") || tiene("paid") || tiene("pay") || tiene("prepaid") || tiene("adelantado") || tiene("advance");
  // La pregunta por los que vinieron en un mes (cacería
  // 3AO) entra como hecho: trae quién y el mes, sin
  // palabra de pago, de propina ni de deuda que la
  // lleve a otra cuenta.
  const pideVinieron = (tiene("quien") || tiene("quienes") || tiene("who")) &&
    !frase("mas trabajo") && !frase("most work") && !frase("more work") &&
    !tiene("pago") && !tiene("pagaron") && !tiene("paid") && !tiene("propina") && !tiene("propinas") && !tiene("tip") && !tiene("tips") &&
    !tiene("debe") && !tiene("deben") && !tiene("owe") && !tiene("owes") && !tiene("owed") && !tiene("owing") &&
    !tiene("vendra") && !tiene("vendran") && !tiene("viene") && !tiene("vienen") && !tiene("comes") && !tiene("come") && !tiene("agendado") && !tiene("booked") && !tiene("tiene") && !tiene("tienen") &&
    (tiene("vinieron") || tiene("pasaron") || tiene("atendi") || tiene("atendidos") || tiene("came") || tiene("vino") ||
      toks.some((t) => MES_TOK[t] !== undefined) || frase("mes pasado") || frase("last month"));
  const esHecho = gateHecho || tiene("trabajos") || tiene("trabajo") || tiene("jobs") || tiene("job") || tiene("work") || pideVinieron;
  if (!esCobrado && !esHecho && !anyGate(toks, GATES.tramos)) return null;
  const modo: "cobrado" | "hecho" = esHecho && !gateCobrado ? "hecho" : "cobrado";
  const minP = L.pagos.length ? L.pagos.reduce((m, p) => (p.fecha < m ? p.fecha : m), L.pagos[0].fecha) : null;
  const nombreDia = (iso: string) => `${es ? DIAS_ES[dowDe(iso)] : DIAS_EN[dowDe(iso)]} ${fecha(iso, lang)}`;

  // La semana antepasada como rango, contada de las listas.
  if (tiene("antepasada") || tiene("antepasado") || frase("before last")) {
    const lunesEsta = isoDesde(L.hoy, -((dowDe(L.hoy) + 6) % 7));
    const ini = isoDesde(lunesEsta, -14);
    const fin = isoDesde(lunesEsta, -8);
    if (modo === "hecho") {
      if (ini < L.hechosDesde) {
        return { familia: "hecho", texto: es ? `La semana antepasada queda antes de los trabajos que llevo anotados: la lista empieza el ${fecha(L.hechosDesde, lang)}.` : `The week before last falls before the jobs I carry noted: the list starts on ${fecha(L.hechosDesde, lang)}.` };
      }
      const del = L.hechos.filter((h) => h.fecha >= ini && h.fecha <= fin);
      const total = del.reduce((t, h) => t + h.monto, 0);
      return { familia: "hecho", texto: del.length
        ? (es ? `En la semana antepasada (del ${fecha(ini, lang)} al ${fecha(fin, lang)}) hiciste ${usd(total)} de trabajo: ${del.map((h) => `${h.nombre} (${usd(h.monto)}, el ${fecha(h.fecha, lang)})`).join("; ")}.` : `In the week before last (${fecha(ini, lang)} to ${fecha(fin, lang)}) you did ${usd(total)} of work: ${del.map((h) => `${h.nombre} (${usd(h.monto)}, on ${fecha(h.fecha, lang)})`).join("; ")}.`)
        : (es ? `En la semana antepasada (del ${fecha(ini, lang)} al ${fecha(fin, lang)}) no hay trabajos anotados.` : `In the week before last (${fecha(ini, lang)} to ${fecha(fin, lang)}) there are no noted jobs.`) };
    }
    if (minP === null || ini < minP) {
      return { familia: "cobrado", texto: es ? `La semana antepasada queda antes de los pagos que llevo anotados${minP ? `: la lista empieza el ${fecha(minP, lang)}` : ""}.` : `The week before last falls before the payments I carry noted${minP ? `: the list starts on ${fecha(minP, lang)}` : ""}.` };
    }
    const del = L.pagos.filter((p) => p.fecha >= ini && p.fecha <= fin);
    const total = del.reduce((t, p) => t + p.monto, 0);
    return { familia: "cobrado", texto: del.length
      ? (es ? `En la semana antepasada (del ${fecha(ini, lang)} al ${fecha(fin, lang)}) cobraste ${usd(total)}: ${del.map((p) => `${p.nombre} (${usd(p.monto)}, el ${fecha(p.fecha, lang)})`).join("; ")}.` : `In the week before last (${fecha(ini, lang)} to ${fecha(fin, lang)}) you collected ${usd(total)}: ${del.map((p) => `${p.nombre} (${usd(p.monto)}, on ${fecha(p.fecha, lang)})`).join("; ")}.`)
      : (es ? `En la semana antepasada (del ${fecha(ini, lang)} al ${fecha(fin, lang)}) no entró ningún pago.` : `In the week before last (${fecha(ini, lang)} to ${fecha(fin, lang)}) no payment came in.`) };
  }

  const mes = mesRelativo(L, lang, toks);
  const marcaCompara = tiene("o") || tiene("or") || tiene("mas") || tiene("more") || tiene("contra") || tiene("against") || tiene("vs") || tiene("versus") || tiene("than") || tiene("compare") || tiene("compared") || tiene("compares");
  // Los dos lados de una comparación de ventanas: el lado «este»
  // (la semana, el mes o el año en curso, de los totales) y el
  // lado pasado (el mes pasado, de su maquinaria, o la semana
  // pasada, de la serie de semanas), cada uno con su cifra o con
  // su alcance declarado. La comparación semana contra semana la
  // sigue respondiendo la familia de tramos por su propio brazo.
  const ladoEste = ((): { nombre: string; cobrado: number; hecho: number } | null => {
    if (frase("este mes") || frase("this month")) return { nombre: es ? "este mes" : "this month", cobrado: L.totales.collectedMonth, hecho: L.totales.completedMonth };
    if (frase("esta semana") || frase("this week")) return { nombre: es ? "esta semana" : "this week", cobrado: L.totales.collectedWeek, hecho: L.totales.completedWeek };
    if (frase("este ano") || frase("this year")) return { nombre: es ? "este año" : "this year", cobrado: L.totales.collectedYear, hecho: L.totales.completedYear };
    return null;
  })();
  const seriePasada = (frase("semana pasada") || frase("last week")) && L.cifras.weekSeries.length >= 2
    ? L.cifras.weekSeries[L.cifras.weekSeries.length - 2] : null;
  if (marcaCompara && ladoEste && (mes || (seriePasada && !(frase("esta semana") || frase("this week"))))) {
    const nombrePasado = mes ? mes.nombre : (es ? "la semana pasada" : "last week");
    const frasePasado = mes ? (es ? `en ${mes.nombre}` : `in ${mes.nombre}`) : (es ? "la semana pasada" : "last week");
    const pC = mes ? cobradoDelMes(L, mes.ym) : (seriePasada ? { valor: seriePasada.collected, n: -1 } : null);
    const pH = mes ? hechoDelMes(L, mes.ym) : (seriePasada ? { valor: seriePasada.completed, n: -1, fuente: "serie" as const } : null);
    const baseH = pH && pH.fuente === "lista" ? (es ? ` (contando los trabajos anotados desde el ${fecha(L.hechosDesde, lang)})` : ` (counting the noted jobs from ${fecha(L.hechosDesde, lang)})`) : "";
    if (!gateCobrado && !gateHecho) {
      // Sin verbo de dinero ni de trabajo («¿cómo va este mes
      // contra el pasado?»), la comparación trae las dos cuentas,
      // cada una hasta donde su fuente alcanza.
      return { familia: "tramos", texto: es
        ? `${ladoEste.nombre === "este mes" ? "Este mes" : ladoEste.nombre === "esta semana" ? "Esta semana" : "Este año"} cobraste ${usd(ladoEste.cobrado)} e hiciste ${usd(ladoEste.hecho)} de trabajo. En ${nombrePasado}: ${pC ? `cobraste ${usd(pC.valor)}` : `lo cobrado no te lo puedo dar, porque los pagos anotados empiezan el ${minP ? fecha(minP, lang) : "—"}`}; y de trabajo, ${pH ? `${usd(pH.valor)}${baseH}` : "tampoco te lo puedo dar"}.`
        : `${ladoEste.nombre === "this month" ? "This month" : ladoEste.nombre === "this week" ? "This week" : "This year"} you collected ${usd(ladoEste.cobrado)} and did ${usd(ladoEste.hecho)} of work. In ${nombrePasado}: ${pC ? `you collected ${usd(pC.valor)}` : `what was collected I cannot give you, because the noted payments start on ${minP ? fecha(minP, lang) : "—"}`}; and for work, ${pH ? `${usd(pH.valor)}${baseH}` : "I cannot give you that either"}.` };
    }
    if (modo === "hecho") {
      if (!pH) {
        return { familia: "tramos", texto: es ? `Esa comparación no la puedo hacer: los trabajos que llevo anotados empiezan el ${fecha(L.hechosDesde, lang)} y la serie de meses no trae ${mes ? mes.nombre : "ese tramo"}.` : `I cannot make that comparison: the jobs I carry noted start on ${fecha(L.hechosDesde, lang)} and the month series does not carry ${mes ? mes.nombre : "that stretch"}.` };
      }
      const este = ladoEste.hecho;
      const veredicto = este > pH.valor ? (es ? `hiciste más ${ladoEste.nombre}` : `you did more ${ladoEste.nombre}`) : este < pH.valor ? (es ? `hiciste más ${frasePasado}` : `you did more ${frasePasado}`) : (es ? "hiciste lo mismo en los dos tramos" : "you did the same in both stretches");
      return { familia: "tramos", texto: es
        ? `${ladoEste.nombre === "este mes" ? "Este mes" : ladoEste.nombre === "esta semana" ? "Esta semana" : "Este año"} hiciste ${usd(este)} de trabajo; ${frasePasado}, ${usd(pH.valor)}${baseH}: ${veredicto}.`
        : `${ladoEste.nombre === "this month" ? "This month" : ladoEste.nombre === "this week" ? "This week" : "This year"} you did ${usd(este)} of work; ${frasePasado}, ${usd(pH.valor)}${baseH}: ${veredicto}.` };
    }
    if (!pC) {
      return { familia: "tramos", texto: es ? `Esa comparación no la puedo hacer: los pagos que llevo anotados empiezan el ${minP ? fecha(minP, lang) : "—"} y ${mes ? mes.nombre : "ese tramo"} queda fuera de ese alcance.` : `I cannot make that comparison: the payments I carry noted start on ${minP ? fecha(minP, lang) : "—"} and ${mes ? mes.nombre : "that stretch"} falls outside that reach.` };
    }
    const este = ladoEste.cobrado;
    const veredicto = este > pC.valor ? (es ? `cobraste más ${ladoEste.nombre}` : `you collected more ${ladoEste.nombre}`) : este < pC.valor ? (es ? `cobraste más ${frasePasado}` : `you collected more ${frasePasado}`) : (es ? "cobraste lo mismo en los dos tramos" : "you collected the same in both stretches");
    return { familia: "tramos", texto: es
      ? `${ladoEste.nombre === "este mes" ? "Este mes" : ladoEste.nombre === "esta semana" ? "Esta semana" : "Este año"} cobraste ${usd(este)}; ${frasePasado}, ${usd(pC.valor)}: ${veredicto}.`
      : `${ladoEste.nombre === "this month" ? "This month" : ladoEste.nombre === "this week" ? "This week" : "This year"} you collected ${usd(este)}; ${frasePasado}, ${usd(pC.valor)}: ${veredicto}.` };
  }
  if (mes) {
    // La diferencia de un mes nombrado (cacería
    // 3BA): lo hecho menos lo cobrado de ese mes.
    // No se leía en ninguna forma: el cobrado del
    // mes contestaba por ella.
    if (tiene("diferencia") || tiene("difference")) {
      const hDM = hechoDelMes(L, mes.ym);
      const cDM = cobradoDelMes(L, mes.ym);
      if (hDM && cDM) {
        const difDM = hDM.valor - cDM.valor;
        return { familia: "hecho", texto: es
          ? `En ${mes.nombre} hiciste ${usd(hDM.valor)} y cobraste ${usd(cDM.valor)}: la diferencia es ${usd(difDM)}.`
          : `In ${mes.nombre} you did ${usd(hDM.valor)} and collected ${usd(cDM.valor)}: the difference is ${usd(difDM)}.` };
      }
    }
    // El conteo pelado de pagos de un mes
    // nombrado (cacería 3BA): con su nombre de
    // conteo, el cobrado servía la semana en
    // curso; aquí se cuentan los pagos del mes.
    if ((tiene("pagos") || tiene("pago") || tiene("payments") || tiene("payment")) &&
        (tiene("conteo") || tiene("cuenta") || tiene("cuantos") || tiene("cuantas") || hasPhrase(toks, "how many")) &&
        !tiene("quien") && !tiene("who") && !tiene("propina") && !tiene("propinas") && !tiene("tip") && !tiene("tips")) {
      const nPagosMes = L.pagos.filter((p) => (p.clase === "paid" || p.clase === "prepaid") && p.fecha.startsWith(mes.ym)).length;
      return { familia: "cobrado", texto: es
        ? `En ${mes.nombre} entraron ${nPagosMes} pagos.`
        : `In ${mes.nombre}, ${nPagosMes} payments came in.` };
    }
    // El extremo de propina de un mes nombrado se lee
    // de ese mes, no del total del mes (cacería 3AG:
    // la propina más grande de noviembre contestaba
    // con lo cobrado de noviembre).
    if ((tiene("propina") || tiene("propinas") || tiene("tip") || tiene("tips")) &&
        (tiene("grande") || tiene("mayor") || tiene("biggest") || tiene("largest"))) {
      const delMesP = L.pagos.filter((p) => (p.clase === "paid" || p.clase === "prepaid") && p.propina > 0 && p.fecha.startsWith(mes.ym));
      const mayorPM = delMesP.sort((a, b) => b.propina - a.propina)[0];
      // El empate se declara también aquí
      // (cacería 3BF), como en la ventana.
      const empatPM = mayorPM ? delMesP.filter((p) => p.propina === mayorPM.propina) : [];
      return { familia: "cobrado", texto: mayorPM
        ? (empatPM.length > 1
          ? (es ? `La propina más grande de ${mes.nombre} fue de ${mayorPM.nombre}: ${usd(mayorPM.propina)}, el ${fecha(mayorPM.fecha, lang)}, empatada con ${empatPM.slice(1).map((p) => `${p.nombre}: ${usd(p.propina)}, el ${fecha(p.fecha, lang)}`).join("; ")}.` : `The biggest tip in ${mes.nombre} was from ${mayorPM.nombre}: ${usd(mayorPM.propina)}, on ${fecha(mayorPM.fecha, lang)}, tied with ${empatPM.slice(1).map((p) => `${p.nombre}: ${usd(p.propina)}, on ${fecha(p.fecha, lang)}`).join("; ")}.`)
          : (es ? `La propina más grande de ${mes.nombre} fue de ${mayorPM.nombre}: ${usd(mayorPM.propina)}, el ${fecha(mayorPM.fecha, lang)}.` : `The biggest tip in ${mes.nombre} was from ${mayorPM.nombre}: ${usd(mayorPM.propina)}, on ${fecha(mayorPM.fecha, lang)}.`))
        : (es ? `En ${mes.nombre} no hay ninguna propina anotada.` : `In ${mes.nombre} there is no noted tip.`) };
    }
    // El total de propina de un mes nombrado (cacería
    // 3AM): sin este brazo, la forma caía en la cola del
    // cobrado y servía el total del mes por la propina.
    // El extremo ya salió arriba; este es el total, con
    // su cero declarado.
    if ((tiene("propina") || tiene("propinas") || tiene("tip") || tiene("tips")) &&
        !tiene("quien") && !tiene("who") &&
        (tiene("cuanto") || tiene("cuanta") || tiene("suma") || tiene("suman") || tiene("total") || tiene("dejaron") || tiene("hay") || frase("how much"))) {
      const delMesP = L.pagos.filter((p) => (p.clase === "paid" || p.clase === "prepaid") && p.fecha.slice(0, 7) === mes.ym);
      const sumaP = delMesP.reduce((t, p) => t + (p.propina ?? 0), 0);
      return { familia: "cobrado", texto: sumaP > 0
        ? (es ? `En ${mes.nombre} entraron ${usd(sumaP)} de propina.` : `In ${mes.nombre}, ${usd(sumaP)} came in as tips.`)
        : (es ? `En ${mes.nombre} no entró propina: $0.` : `In ${mes.nombre} no tip came in: $0.`) };
    }
    // Los que vinieron en el mes (cacería 3AO): la
    // pregunta por quiénes no tenía puerta y caía en
    // desconocido o en el cobrado. La lista sale de
    // los hechos del mes, por cliente distinto, en
    // el orden en que aparecen.
    if ((tiene("quien") || tiene("quienes") || tiene("who")) &&
        !frase("mas trabajo") && !frase("most work") && !frase("more work") &&
        !tiene("pago") && !tiene("pagaron") && !tiene("paid") && !tiene("propina") && !tiene("propinas") && !tiene("tip") && !tiene("tips") &&
        !tiene("debe") && !tiene("deben") && !tiene("owe") && !tiene("owes")) {
      const vistosV = new Set<string>();
      const nombresV: string[] = [];
      for (const h of L.hechos) {
        if (h.fecha.slice(0, 7) !== mes.ym || vistosV.has(h.nombre)) continue;
        vistosV.add(h.nombre);
        nombresV.push(h.nombre);
      }
      if (nombresV.length) {
        return { familia: "hecho", texto: es
          ? `En ${mes.nombre} vinieron ${nombresV.length} ${nombresV.length === 1 ? "cliente" : "clientes"}: ${nombresV.join(", ")}.`
          : `In ${mes.nombre}, ${nombresV.length} ${nombresV.length === 1 ? "client" : "clients"} came: ${nombresV.join(", ")}.` };
      }
    }
    // Los extras de un mes pasado se cuentan de la lista de
    // hechos por su clase, hasta donde la lista alcanza.
    if (tiene("extra") || tiene("extras")) {
      const ini = `${mes.ym}-01`;
      const fin = isoMesesDesde(ini, 1);
      if (fin <= L.hechosDesde) {
        return { familia: "extras", texto: es ? `De ${mes.nombre} no te puedo decir los extras: los trabajos que llevo anotados empiezan el ${fecha(L.hechosDesde, lang)}.` : `For ${mes.nombre} I cannot tell you the extras: the jobs I carry noted start on ${fecha(L.hechosDesde, lang)}.` };
      }
      const delMes = L.hechos.filter((h) => h.fecha >= ini && h.fecha < fin);
      const extras = delMes.filter((h) => h.clase === "extra");
      const totalE = extras.reduce((t, h) => t + h.monto, 0);
      return { familia: "extras", texto: extras.length
        ? (es ? `En ${mes.nombre} hiciste ${extras.length} ${extras.length === 1 ? "extra" : "extras"} por ${usd(totalE)}: ${extras.map((h) => `${h.nombre} (${usd(h.monto)}, el ${fecha(h.fecha, lang)})`).join("; ")}.` : `In ${mes.nombre} you did ${extras.length} ${extras.length === 1 ? "extra" : "extras"} for ${usd(totalE)}: ${extras.map((h) => `${h.nombre} (${usd(h.monto)}, on ${fecha(h.fecha, lang)})`).join("; ")}.`)
        : (es ? `En ${mes.nombre} no hiciste ningún extra${delMes.length ? "" : `: la lista de trabajos que llevo desde el ${fecha(L.hechosDesde, lang)} no trae trabajos de ese mes`}.` : `In ${mes.nombre} you did no extras${delMes.length ? "" : `: the list of jobs I carry from ${fecha(L.hechosDesde, lang)} holds no jobs from that month`}.`) };
    }
    if (modo === "hecho") {
      const v = hechoDelMes(L, mes.ym);
      if (!v) {
        return { familia: "hecho", texto: es ? `De ${mes.nombre} no te puedo dar lo hecho: los trabajos que llevo anotados empiezan el ${fecha(L.hechosDesde, lang)} y la serie de meses no trae ese mes.` : `For ${mes.nombre} I cannot give you the work done: the jobs I carry noted start on ${fecha(L.hechosDesde, lang)} and the month series does not carry that month.` };
      }
      if (v.fuente === "serie") {
        return { familia: "hecho", texto: es ? `En ${mes.nombre} hiciste ${usd(v.valor)} de trabajo, según la serie de meses que llevo.` : `In ${mes.nombre} you did ${usd(v.valor)} of work, per the month series I carry.` };
      }
      // El desglose por clase acompaña al conteo, como en
      // el mes en curso: preguntado «¿cuántos cortes?» de
      // un mes nombrado, el total de trabajos sin su parte
      // de cortes contesta otra pregunta.
      const iniM = `${mes.ym}-01`;
      const finM = isoMesesDesde(iniM, 1);
      const delMesH = L.hechos.filter((h) => h.fecha >= iniM && h.fecha < finM);
      const nCortes = delMesH.filter((h) => h.clase === "cut").length;
      const nUnicos = delMesH.filter((h) => h.clase === "one_time").length;
      const nExtras = delMesH.filter((h) => h.clase === "extra").length;
      const partesH = [
        nCortes ? (es ? `${nCortes} ${nCortes === 1 ? "corte" : "cortes"}` : `${nCortes} ${nCortes === 1 ? "cut" : "cuts"}`) : "",
        nUnicos ? (es ? `${nUnicos} ${nUnicos === 1 ? "único" : "únicos"}` : `${nUnicos} one-time`) : "",
        nExtras ? (es ? `${nExtras} ${nExtras === 1 ? "extra" : "extras"}` : `${nExtras} ${nExtras === 1 ? "extra" : "extras"}`) : "",
      ].filter(Boolean).join(", ");
      return { familia: "hecho", texto: es
        ? `En ${mes.nombre} hiciste ${usd(v.valor)} de trabajo: son ${v.n} ${v.n === 1 ? "trabajo anotado" : "trabajos anotados"} en la lista que llevo desde el ${fecha(L.hechosDesde, lang)}${partesH ? `: ${partesH}` : ""}.`
        : `In ${mes.nombre} you did ${usd(v.valor)} of work: that is ${v.n} noted ${v.n === 1 ? "job" : "jobs"} in the list I carry from ${fecha(L.hechosDesde, lang)}${partesH ? `: ${partesH}` : ""}.` };
    }
    const v = cobradoDelMes(L, mes.ym);
    if (!v) {
      return { familia: "cobrado", texto: es ? `De ${mes.nombre} no te puedo dar lo cobrado: los pagos que llevo anotados empiezan el ${minP ? fecha(minP, lang) : "—"}, y ese mes queda antes.` : `For ${mes.nombre} I cannot give you what was collected: the payments I carry noted start on ${minP ? fecha(minP, lang) : "—"}, and that month falls before.` };
    }
    return { familia: "cobrado", texto: es
      ? `En ${mes.nombre} cobraste ${usd(v.valor)}: son ${v.n} ${v.n === 1 ? "pago anotado" : "pagos anotados"} en la lista que llevo.`
      : `In ${mes.nombre} you collected ${usd(v.valor)}: that is ${v.n} noted ${v.n === 1 ? "payment" : "payments"} in the list I carry.` };
  }

  // Dos días sueltos comparados («¿el lunes cobré más que el
  // martes?»): cada día se lee de su lista y se comparan los dos.
  const diasTok = [...new Set(toks.filter((t) => DIA_TOK[t] !== undefined))];
  if (diasTok.length === 2 && marcaCompara) {
    const puntos = diasTok.map((dt) => {
      let delta = (dowDe(L.hoy) - DIA_TOK[dt] + 7) % 7;
      if ((tiene("pasado") || tiene("pasada") || tiene("last")) && delta === 0) delta = 7;
      return isoDesde(L.hoy, -delta);
    });
    if (puntos[0] !== puntos[1]) {
      if (modo === "cobrado") {
        if (minP === null || puntos.some((p) => p < minP)) {
          return { familia: "tramos", texto: es ? `Esa comparación no la puedo hacer: los pagos que llevo anotados empiezan el ${minP ? fecha(minP, lang) : "—"} y uno de esos días queda antes.` : `I cannot make that comparison: the payments I carry noted start on ${minP ? fecha(minP, lang) : "—"} and one of those days falls before.` };
        }
        const sumas = puntos.map((p) => L.pagos.filter((x) => x.fecha === p).reduce((t, x) => t + x.monto, 0));
        const fraseDia = (i: number) => (es ? `el ${nombreDia(puntos[i])} ${sumas[i] > 0 ? `cobraste ${usd(sumas[i])}` : "no entró ningún pago"}` : `on ${nombreDia(puntos[i])} ${sumas[i] > 0 ? `you collected ${usd(sumas[i])}` : "no payment came in"}`);
        const veredicto = sumas[0] === sumas[1] ? (es ? "cobraste lo mismo los dos días" : "you collected the same on both days")
          : (es ? `cobraste más el ${DIAS_ES[dowDe(puntos[sumas[0] > sumas[1] ? 0 : 1])]}` : `you collected more on ${DIAS_EN[dowDe(puntos[sumas[0] > sumas[1] ? 0 : 1])]}`);
        return { familia: "tramos", texto: es ? `${fraseDia(0)}; ${fraseDia(1)}: ${veredicto}.` : `${fraseDia(0)}; ${fraseDia(1)}: ${veredicto}.` };
      }
      if (puntos.some((p) => p < L.hechosDesde)) {
        return { familia: "tramos", texto: es ? `Esa comparación no la puedo hacer: los trabajos que llevo anotados empiezan el ${fecha(L.hechosDesde, lang)} y uno de esos días queda antes.` : `I cannot make that comparison: the jobs I carry noted start on ${fecha(L.hechosDesde, lang)} and one of those days falls before.` };
      }
      const sumas = puntos.map((p) => L.hechos.filter((x) => x.fecha === p).reduce((t, x) => t + x.monto, 0));
      const fraseDia = (i: number) => (es ? `el ${nombreDia(puntos[i])} ${sumas[i] > 0 ? `hiciste ${usd(sumas[i])} de trabajo` : "no hiciste ningún trabajo anotado"}` : `on ${nombreDia(puntos[i])} ${sumas[i] > 0 ? `you did ${usd(sumas[i])} of work` : "you did no noted job"}`);
      const veredicto = sumas[0] === sumas[1] ? (es ? "hiciste lo mismo los dos días" : "you did the same on both days")
        : (es ? `hiciste más el ${DIAS_ES[dowDe(puntos[sumas[0] > sumas[1] ? 0 : 1])]}` : `you did more on ${DIAS_EN[dowDe(puntos[sumas[0] > sumas[1] ? 0 : 1])]}`);
      return { familia: "tramos", texto: `${fraseDia(0)}; ${fraseDia(1)}: ${veredicto}.` };
    }
  }

  const punto = puntoRelativo(L, toks);
  if (punto) {
    if (modo === "cobrado") {
      if (minP === null || punto < minP) {
        return { familia: "cobrado", texto: es ? `Del ${nombreDia(punto)} no te puedo decir si entró un pago: los pagos que llevo anotados empiezan el ${minP ? fecha(minP, lang) : "—"}.` : `For ${nombreDia(punto)} I cannot tell you whether a payment came in: the payments I carry noted start on ${minP ? fecha(minP, lang) : "—"}.` };
      }
      const del = L.pagos.filter((p) => p.fecha === punto);
      const total = del.reduce((t, p) => t + p.monto, 0);
      return { familia: "cobrado", texto: del.length
        ? (es ? `El ${nombreDia(punto)} entraron ${del.length} ${del.length === 1 ? "pago" : "pagos"}: ${del.map((p) => `${p.nombre} (${usd(p.monto)})`).join("; ")}. En total, ${usd(total)}.` : `On ${nombreDia(punto)}, ${del.length} ${del.length === 1 ? "payment" : "payments"} came in: ${del.map((p) => `${p.nombre} (${usd(p.monto)})`).join("; ")}. In total, ${usd(total)}.`)
        : (es ? `El ${nombreDia(punto)} no entró ningún pago.` : `On ${nombreDia(punto)} no payment came in.`) };
    }
    if (punto < L.hechosDesde) {
      return { familia: "hecho", texto: es ? `Del ${nombreDia(punto)} no te puedo decir qué se hizo: los trabajos que llevo anotados empiezan el ${fecha(L.hechosDesde, lang)}.` : `For ${nombreDia(punto)} I cannot tell you what was done: the jobs I carry noted start on ${fecha(L.hechosDesde, lang)}.` };
    }
    const del = L.hechos.filter((h) => h.fecha === punto);
    const total = del.reduce((t, h) => t + h.monto, 0);
    return { familia: "hecho", texto: del.length
      ? (es ? `El ${nombreDia(punto)} hiciste ${del.length} ${del.length === 1 ? "trabajo" : "trabajos"}: ${del.map((h) => `${h.nombre} (${usd(h.monto)})`).join("; ")}. En total, ${usd(total)} de trabajo hecho.` : `On ${nombreDia(punto)} you did ${del.length} ${del.length === 1 ? "job" : "jobs"}: ${del.map((h) => `${h.nombre} (${usd(h.monto)})`).join("; ")}. In total, ${usd(total)} of work done.`)
      : (es ? `El ${nombreDia(punto)} no hiciste ningún trabajo anotado.` : `On ${nombreDia(punto)} you did no noted job.`) };
  }
  return null;
}

/* ------------------------------------------------------------ clases del hecho */

/* L11 · clases: el hecho partido por su clase (cortes,
 * trabajos únicos, extras) en la ventana pedida, contado de
 * la lista de hechos: cuánto y cuántos por clase, la parte
 * que una clase es del hecho y el inventario de clases. Los
 * extras como familia quedan en respExtras; aquí solo entran
 * en el inventario y en la parte. Lo agendado («¿cuántos
 * cortes tengo esta semana?») no es hecho y no entra: es de
 * la agenda. */
function respClaseHecho(L: Lectura, lang: Lang, toks: string[]): Respuesta | null {
  const es = lang === "es";
  const tiene = (w: string) => toks.includes(w);
  const frase = (p: string) => hasPhrase(toks, p);
  if (clienteNombrado(L, toks)) return null;
  if (tiene("hueco") || tiene("huecos") || tiene("espacio") || tiene("room") || tiene("opening")) return null;
  if (tiene("meta") || tiene("metas") || tiene("goal") || tiene("goals")) return null;
  if (tiene("clientes") || tiene("clients") || tiene("cliente") || tiene("client")) return null;
  if (frase("ano pasado") || frase("last year") || frase("ano que viene") || frase("next year")) return null;
  if (tiene("ayer") || tiene("yesterday") || tiene("antier") || tiene("anteayer")) return null;
  if (tiene("faltan") || tiene("falta") || tiene("quedan") || tiene("left")) return null;
  if (tiene("cobra") || tiene("cobro") || tiene("cobras") || tiene("cobraba") || tiene("charge") || tiene("charges") || tiene("charged") || tiene("vale") || tiene("promedio") || tiene("average") || tiene("precio") || tiene("price") || tiene("barato") || tiene("caro") || tiene("cheapest") || tiene("cheaper")) return null;
  if ((tiene("tardo") || tiene("tarda") || tiene("tardar") || tiene("tiempo") || tiene("time") || tiene("spend") || tiene("dura") || tiene("duran")) && !frase("one time")) return null;
  if ((tiene("tengo") || tiene("tienen") || tiene("llevo") || frase("do i have")) && (tiene("semana") || tiene("week"))) return null;
  // El mismo «tengo» con un mes nombrado: también es lo
  // agendado del mes, no el hecho del mes.
  if ((tiene("tengo") || frase("do i have")) && toks.some((t) => MES_TOK[t] !== undefined) && !tiene("hice") && !tiene("hicieron") && !tiene("did")) return null;
  if ((tiene("cobre") || tiene("cobrado") || tiene("collected") || tiene("collect")) && !tiene("hice") && !tiene("hicieron") && !tiene("hizo")) return null;
  const esCortes = tiene("cortes") || tiene("corte") || tiene("cuts") || tiene("cut");
  const esUnico = tiene("unico") || tiene("unicos") || frase("one time") || frase("one-time") || frase("sola vez") || frase("de una vez");
  const pideClases = tiene("clases") || tiene("classes");
  const pideParte = tiene("parte") || tiene("part");
  if (!esCortes && !esUnico && !pideClases && !pideParte) return null;
  if ((tiene("extras") || tiene("extra")) && !pideClases && !pideParte) return null;
  if (!(tiene("cuanto") || tiene("cuanta") || tiene("cuantos") || tiene("cuantas") || frase("how much") || frase("how many") || pideParte || pideClases || tiene("entro") || tiene("entraron") || tiene("came") || tiene("hubo") || tiene("were") || tiene("hay"))) return null;
  const hoy = L.hoy;
  const lunes = isoDesde(hoy, -((dowDe(hoy) + 6) % 7));
  let desde = hoy.slice(0, 8) + "01", hasta = hoy;
  let ventanaTxt = es ? "este mes" : "this month";
  const mesTokC = toks.find((t) => MES_TOK[t] !== undefined);
  if (tiene("antepasada") || frase("week before last")) { desde = isoDesde(lunes, -14); hasta = isoDesde(lunes, -8); ventanaTxt = es ? "la semana antepasada" : "the week before last"; }
  else if (tiene("pasada") || frase("last week")) { desde = isoDesde(lunes, -7); hasta = isoDesde(lunes, -1); ventanaTxt = es ? "la semana pasada" : "last week"; }
  else if (tiene("semana") || tiene("week")) { desde = lunes; ventanaTxt = es ? "esta semana" : "this week"; }
  else if (mesTokC) {
    const ym = `${hoy.slice(0, 4)}-${String(MES_TOK[mesTokC] + 1).padStart(2, "0")}`;
    if (ym < L.hechosDesde.slice(0, 7) || ym > hoy.slice(0, 7)) return null;
    desde = ym + "-01"; hasta = ym === hoy.slice(0, 7) ? hoy : ym + "-31";
    ventanaTxt = es ? `en ${MESES_ES[MES_TOK[mesTokC]]}` : `in ${MESES_EN[MES_TOK[mesTokC]]}`;
  }
  const delPeriodo = L.hechos.filter((h) => h.fecha >= desde && h.fecha <= hasta);
  const deClase = (cl: string) => delPeriodo.filter((h) => h.clase === cl);
  const sumaDe = (arr: typeof delPeriodo) => arr.reduce((t, h) => t + h.monto, 0);
  // El inventario de clases, con el reparto del mes en curso.
  if (pideClases) {
    const cortesM = deClase("cut"), unicosM = deClase("one_time"), extrasM = deClase("extra");
    const esMesCurso = desde === hoy.slice(0, 8) + "01";
    if (!esMesCurso) return null;
    return { familia: "hecho", texto: es
      ? `Llevas tres clases de trabajo: cortes, trabajos únicos y extras. Este mes: ${cortesM.length} cortes (${usd(sumaDe(cortesM))}), ${unicosM.length} ${unicosM.length === 1 ? "único" : "únicos"} (${usd(sumaDe(unicosM))}) y ${extrasM.length} extras (${usd(sumaDe(extrasM))}), de ${usd(sumaDe(delPeriodo))} hecho.`
      : `You keep three classes of work: cuts, one-time jobs and extras. This month: ${cortesM.length} cuts (${usd(sumaDe(cortesM))}), ${unicosM.length} one-time (${usd(sumaDe(unicosM))}) and ${extrasM.length} extras (${usd(sumaDe(extrasM))}), out of ${usd(sumaDe(delPeriodo))} done.` };
  }
  // La parte que una clase es del hecho de la ventana.
  if (pideParte) {
    const claseP = esUnico && !esCortes ? "one_time" : "cut";
    const arrP = deClase(claseP);
    if (delPeriodo.length === 0) return { familia: "hecho", texto: es ? `No hiciste trabajo ${ventanaTxt}.` : `You did no work ${ventanaTxt}.` };
    return { familia: "hecho", texto: es
      ? `${claseP === "cut" ? "Fueron cortes" : "Fue trabajo único"} ${arrP.length} de los ${delPeriodo.length} trabajos ${ventanaTxt === "este mes" ? "de este mes" : ventanaTxt}: ${usd(sumaDe(arrP))} de los ${usd(sumaDe(delPeriodo))} hechos.`
      : `${claseP === "cut" ? "Cuts were" : "One-time work was"} ${arrP.length} of the ${delPeriodo.length} jobs ${ventanaTxt}: ${usd(sumaDe(arrP))} of the ${usd(sumaDe(delPeriodo))} done.` };
  }
  // El trabajo único: su conteo y su dinero, con nombre y fecha.
  if (esUnico && !esCortes) {
    const us = deClase("one_time");
    const pideConteoU = tiene("cuantos") || tiene("cuantas") || frase("how many");
    if (us.length === 0) {
      return { familia: "hecho", texto: pideConteoU
        ? (es ? `No se hizo ningún trabajo único ${ventanaTxt}.` : `There were no one-time jobs ${ventanaTxt}.`)
        : (es ? `No hiciste ningún trabajo único ${ventanaTxt}.` : `You did no one-time job ${ventanaTxt}.`) };
    }
    const lineasU = us.map((u) => `${u.nombre}: ${usd(u.monto)} (el ${fecha(u.fecha, lang)})`).join("; ");
    const lineasUe = us.map((u) => `${u.nombre}: ${usd(u.monto)} (on ${fecha(u.fecha, lang)})`).join("; ");
    if (pideConteoU) {
      return { familia: "hecho", texto: es
        ? `Se ${us.length === 1 ? "hizo" : "hicieron"} ${us.length} ${us.length === 1 ? "trabajo único" : "trabajos únicos"} ${ventanaTxt}: ${lineasU}.`
        : `${us.length} one-time ${us.length === 1 ? "job was" : "jobs were"} done ${ventanaTxt}: ${lineasUe}.` };
    }
    const esMesCursoU = desde === hoy.slice(0, 8) + "01" && hasta === hoy;
    // El total del mes acompaña a la forma «hice» (asentada en
    // la Regla); la forma «entró» responde la clase sola, sin
    // el total (fallo del sellado de L11).
    const conTotal = tiene("hice") || tiene("hizo") || tiene("did");
    return { familia: "hecho", texto: es
      ? `Trabajo único de ${ventanaTxt}: ${lineasU}.${esMesCursoU && conTotal ? ` El mes en trabajo suma ${usd(sumaDe(delPeriodo))}; un único no es un corte y no entra en ritmos.` : ""}`
      : `One-time work ${ventanaTxt}: ${lineasUe}.${esMesCursoU && conTotal ? ` The month's work totals ${usd(sumaDe(delPeriodo))}; a one-time job is not a cut and does not enter rhythms.` : ""}` };
  }
  // Los cortes: su dinero o su conteo en la ventana.
  if (esCortes) {
    const cs = deClase("cut");
    const pideConteoC = tiene("cuantos") || tiene("cuantas") || frase("how many");
    if (pideConteoC) {
      // La forma «¿cuántos cortes hice…?» es la ventana de
      // hecho de la Regla, con su dinero y su conteo: no entra.
      if (tiene("hice") || frase("did i")) return null;
      return { familia: "hecho", texto: es
        ? `Se hicieron ${cs.length} cortes ${ventanaTxt}.`
        : `${cs.length} cuts were done ${ventanaTxt}.` };
    }
    return { familia: "hecho", texto: es
      ? `En cortes hiciste ${usd(sumaDe(cs))} ${ventanaTxt}: ${cs.length} ${cs.length === 1 ? "corte" : "cortes"}.`
      : `In cuts you did ${usd(sumaDe(cs))} ${ventanaTxt}: ${cs.length} ${cs.length === 1 ? "cut" : "cuts"}.` };
  }
  return null;
}

/* ------------------------------------------------------------ pagos al detalle */

/* L10 · pagos: los pagos como objeto — el pago suelto más
 * grande o más chico de la ventana, quién pagó más veces o un
 * número exacto de veces, los días en que entraron pagos y el
 * primer pago de la ventana. Todo sale de la lista de pagos
 * anotados, la misma que alimenta los totales de cobrado; el
 * año no se resuelve aquí porque la lista no lo cubre entero
 * y su total vive en otra cuenta. */
function respPagosDetalle(L: Lectura, lang: Lang, toks: string[]): Respuesta | null {
  const es = lang === "es";
  const tiene = (w: string) => toks.includes(w);
  const frase = (p: string) => hasPhrase(toks, p);
  if (!tiene("pago") && !tiene("pagos") && !tiene("payment") && !tiene("payments") && !tiene("pagaron") && !tiene("paid")) return null;
  if (tiene("ano") || tiene("year") || frase("ano pasado") || frase("last year")) return null;
  const hoy = L.hoy;
  const lunes = isoDesde(hoy, -((dowDe(hoy) + 6) % 7));
  const enSemana = tiene("semana") || tiene("week");
  const desde = enSemana ? lunes : hoy.slice(0, 8) + "01";
  const ventana = enSemana ? (es ? "esta semana" : "this week") : (es ? "este mes" : "this month");
  const lista = L.pagos.filter((p) => p.fecha >= desde && p.fecha <= hoy);
  const claseTxt = (p: (typeof L.pagos)[number]) => p.clase === "prepaid" ? (es ? " (por adelantado)" : " (in advance)") : "";
  // El pago suelto más grande o más chico de la ventana.
  if ((tiene("grande") || tiene("biggest") || tiene("largest") || tiene("mayor") || tiene("chico") || tiene("chica") || tiene("smallest") || tiene("menor") || tiene("pequeno")) && !tiene("total") && !tiene("suma") && !tiene("sum")) {
    // Con un mes nombrado, la ventana es ese mes, no el
    // mes en curso (cacería 3AG: el pago más grande de
    // noviembre se servía con el de este mes).
    const mesN = mesRelativo(L, lang, toks);
    const listaV = mesN ? L.pagos.filter((p) => p.fecha.startsWith(mesN.ym)) : lista;
    const ventanaV = mesN ? (es ? `de ${mesN.nombre}` : `in ${mesN.nombre}`) : ventana;
    if (listaV.length === 0) return { familia: "cobrado", texto: es ? `No entró ningún pago ${ventanaV}.` : `No payment came in ${ventanaV}.` };
    const esMax = tiene("grande") || tiene("biggest") || tiene("largest") || tiene("mayor");
    const ord = [...listaV].sort((a, b) => (esMax ? b.monto - a.monto : a.monto - b.monto) || a.fecha.localeCompare(b.fecha));
    // El empate en el extremo se declara con todas sus
    // entradas (cacerías 3AZ/3BA, ola C3-50: el pago mayor
    // de diciembre es un empate triple de $80 y se servía
    // con una sola dueña; el de noviembre también es
    // triple, en los dos extremos).
    const empatados = ord.filter((x) => x.monto === ord[0].monto);
    if (empatados.length > 1) {
      const listaE = empatados.map((x) => es ? `${x.nombre}: ${usd(x.monto)}, el ${fecha(x.fecha, lang)}${claseTxt(x)}` : `${x.nombre}: ${usd(x.monto)}, on ${fecha(x.fecha, lang)}${claseTxt(x)}`).join("; ");
      return { familia: "cobrado", texto: es
        ? `El pago más ${esMax ? "grande" : "chico"} ${mesN ? `de ${mesN.nombre}` : `de ${ventana}`} está empatado: ${listaE}.`
        : `The ${esMax ? "biggest" : "smallest"} payment ${mesN ? `in ${mesN.nombre}` : `of ${ventana}`} is tied: ${listaE}.` };
    }
    const p = ord[0];
    return { familia: "cobrado", texto: es
      ? `El pago más ${esMax ? "grande" : "chico"} ${mesN ? `de ${mesN.nombre}` : `de ${ventana}`} fue el de ${p.nombre}: ${usd(p.monto)}, el ${fecha(p.fecha, lang)}${claseTxt(p)}.`
      : `The ${esMax ? "biggest" : "smallest"} payment ${mesN ? `in ${mesN.nombre}` : `of ${ventana}`} was ${p.nombre}'s: ${usd(p.monto)}, on ${fecha(p.fecha, lang)}${claseTxt(p)}.` };
  }
  // Quién pagó más veces, o un número exacto de veces (sobre
  // todos los pagos anotados, que es el alcance de la lista).
  if (tiene("veces") || tiene("times") || tiene("twice")) {
    const porCliente = new Map<number, { nombre: string; n: number; suma: number }>();
    for (const p of L.pagos) {
      const e = porCliente.get(p.clienteId) ?? { nombre: p.nombre, n: 0, suma: 0 };
      e.n += 1; e.suma += p.monto;
      porCliente.set(p.clienteId, e);
    }
    const todos = [...porCliente.values()].sort((a, b) => b.n - a.n);
    if (tiene("mas") || tiene("most")) {
      const top = todos[0];
      if (!top) return null;
      return { familia: "cobrado", texto: es
        ? `Quien más veces pagó es ${top.nombre}: ${top.n} veces, ${usd(top.suma)} en los pagos anotados.`
        : `The one who paid the most times is ${top.nombre}: ${top.n} times, ${usd(top.suma)} in the noted payments.` };
    }
    const nTok = toks.includes("twice") ? 2 : toks.map((t) => NUM_TOK[t] ?? (/^\d+$/.test(t) ? parseInt(t, 10) : undefined)).find((n) => n !== undefined && n >= 2);
    if (nTok !== undefined) {
      // El conteo de veces corre sobre la lista entera y,
      // sin «exactamente», el número es piso: quien pagó 3
      // veces también pagó dos veces (cacería extrema,
      // clase F: la forma exacta omitía a Elena, que pagó 3).
      const exacto = tiene("exactamente") || tiene("exactly") || tiene("just");
      const esos = todos.filter((e) => (exacto ? e.n === nTok : e.n >= nTok));
      if (esos.length === 0) return { familia: "cobrado", texto: es ? (exacto ? `Ningún cliente pagó exactamente ${nTok} veces en los pagos anotados.` : `Ningún cliente pagó ${nTok} veces o más en los pagos anotados.`) : (exacto ? `No client paid exactly ${nTok} times in the noted payments.` : `No client paid ${nTok} times or more in the noted payments.`) };
      return { familia: "cobrado", texto: es
        ? `${exacto ? `Pagó exactamente ${nTok} veces` : `Pagaron ${nTok} veces o más`}: ${esos.map((e) => `${e.nombre} (${e.n} ${e.n === 1 ? "pago" : "pagos"}, ${usd(e.suma)})`).join("; ")}.`
        : `${exacto ? `Paid exactly ${nTok} times` : `Paid ${nTok} times or more`}: ${esos.map((e) => `${e.nombre} (${e.n} payments, ${usd(e.suma)})`).join("; ")}.` };
    }
    return null;
  }
  // Los días en que entraron pagos en la ventana.
  if ((tiene("dias") || tiene("days")) && (tiene("entraron") || frase("came in") || tiene("pagos") || tiene("payments"))) {
    const dias = [...new Set(lista.map((p) => p.fecha))].sort();
    if (dias.length === 0) return { familia: "cobrado", texto: es ? `No entró ningún pago ${ventana}.` : `No payment came in ${ventana}.` };
    const partes = dias.map((f) => es ? `${DIAS_ES[dowDe(f)]} ${fecha(f, lang)}` : `${DIAS_EN[dowDe(f)]}, ${fecha(f, lang)}`);
    return { familia: "cobrado", texto: es
      ? `Entraron pagos en ${dias.length} ${dias.length === 1 ? "día" : "días"} de ${ventana}: ${partes.join("; ")}.`
      : `Payments came in on ${dias.length} ${dias.length === 1 ? "day" : "days"} ${ventana}: ${partes.join("; ")}.` };
  }
  // El primer pago de la ventana. El de un mes nombrado ya lo
  // responde el superlativo de la Regla: aquí no hay mes
  // nombrado.
  if ((tiene("primer") || tiene("primero") || tiene("first")) && !toks.some((t) => MES_TOK[t] !== undefined)) {
    // Sin ningún pago en el libro entero, la respuesta es la
    // declaración del libro, no la de la ventana: decir «este
    // mes» de un libro que nunca vio un pago contesta otra
    // pregunta.
    if (!L.pagos.some((p) => p.clase === "paid" || p.clase === "prepaid")) return { familia: "cobrado", texto: es ? "No hay ningún pago anotado en el libro: nadie te ha pagado todavía." : "There is no payment noted in the book: no one has paid you yet." };
    // La pregunta desnuda («¿cuándo fue mi primer pago?»,
    // sin semana ni mes nombrados) pide el primero del
    // libro, no el del mes en curso: se nombra el primero
    // anotado, con la misma forma que el brazo del libro
    // en respCobrado, haya o no pagos en el mes.
    if (!enSemana && !frase("este mes") && !frase("this month")) {
      const baseP = L.pagos.filter((p) => p.clase === "paid" || p.clase === "prepaid");
      const u = [...baseP].sort((a, b) => a.fecha.localeCompare(b.fecha))[0];
      if (u) return { familia: "cobrado", texto: es
        ? `El primer pago fue de ${u.nombre}: ${usd(u.monto)} ${u.clase === "prepaid" ? "por adelantado " : ""}el ${fecha(u.fecha, lang)}.`
        : `The first payment was from ${u.nombre}: ${usd(u.monto)} ${u.clase === "prepaid" ? "in advance " : ""}on ${fecha(u.fecha, lang)}.` };
    }
    if (lista.length === 0) return { familia: "cobrado", texto: es ? `No entró ningún pago ${ventana}.` : `No payment came in ${ventana}.` };
    const p = [...lista].sort((a, b) => (a.fecha < b.fecha ? -1 : 1))[0];
    return { familia: "cobrado", texto: es
      ? `El primer pago de ${ventana} fue el de ${p.nombre}: ${usd(p.monto)}, el ${fecha(p.fecha, lang)}${claseTxt(p)}.`
      : `The first payment of ${ventana} was ${p.nombre}'s: ${usd(p.monto)}, on ${fecha(p.fecha, lang)}${claseTxt(p)}.` };
  }
  return null;
}

function respAgendados(L: Lectura, lang: Lang): Respuesta {
  const es = lang === "es";
  // La misma regla de la frontera (ola C3-20): si el
  // campo de agendados falta en toda la lectura, cada
  // cliente cuenta por su fecha próxima en la ventana.
  const hayCampoAg = L.porCliente.some((p) => p.agendados14 !== undefined);
  const fin14 = menosDiasISO(L.hoy, -14);
  const con = L.clientes
    .map((c) => ({ c, n: hayCampoAg ? (porCliente(L, c.id)?.agendados14 ?? 0) : (c.isActive && !c.blacklisted && c.nextCutDate && c.nextCutDate >= L.hoy && c.nextCutDate <= fin14 ? 1 : 0) }))
    .filter((x) => x.n > 0)
    .sort((a, b) => b.n - a.n);
  const total = con.reduce((t, x) => t + x.n, 0);
  if (total === 0) return { familia: "hoy", texto: es ? "No tienes trabajos agendados en los próximos 14 días." : "You have no jobs booked in the next 14 days." };
  const lista = con.map((x) => `${nombreCorto(x.c)} ${x.n}`).join(", ");
  return {
    familia: "hoy",
    texto: es
      ? `Tienes ${total} ${total === 1 ? "trabajo agendado" : "trabajos agendados"} en los próximos 14 días: ${lista}.`
      : `You have ${total} ${total === 1 ? "job" : "jobs"} booked in the next 14 days: ${lista}.`,
  };
}

/**
 * La agenda que viene, desde el próximo corte de cada cliente y
 * lo pendiente de hoy: mañana, el día nombrado, el fin de semana,
 * lo que queda de la semana, la semana que viene, los próximos
 * días, quién sigue, quién va de último y quién está atrasado.
 * Devuelve null cuando la forma no es de agenda.
 */
/* ------------------------------------------------------------ la semana */
// L08 · semana: la semana como unidad — su progreso, el resumen
// de la pasada, la serie de semanas de la lectura con sus
// superlativos, promedios y rachas, la carga entre semana y fin
// de semana, y las semanas con nombre propio, que el libro no
// parte. Cada cifra nombra su fuente y su alcance.
function respSemana(L: Lectura, lang: Lang, toks: string[]): Respuesta | null {
  const es = lang === "es";
  const tiene = (t: string) => toks.includes(t);
  const frase = (p: string) => hasPhrase(toks, p);
  if (!tiene("semana") && !tiene("semanas") && !tiene("week") && !tiene("weeks") && !tiene("weekday") && !tiene("weekdays") && !tiene("weekend") && !tiene("weekends")) return null;
  const serie = L.cifras.weekSeries;
  const lunesEsta = isoDesde(L.hoy, -((dowDe(L.hoy) + 6) % 7));
  const quedanEsta = L.clientes
    .filter((c) => c.nextCutDate && c.nextCutDate >= L.hoy && c.nextCutDate <= isoDesde(lunesEsta, 6))
    .sort((a, b) => (a.nextCutDate! < b.nextCutDate! ? -1 : 1));
  const nombrePos = (desdeElFinal: number): string => {
    if (desdeElFinal === 0) return es ? "esta semana" : "this week";
    if (desdeElFinal === 1) return es ? "la semana pasada" : "last week";
    if (desdeElFinal === 2) return es ? "la semana antepasada" : "the week before last";
    return es ? `hace ${desdeElFinal} semanas` : `${desdeElFinal} weeks ago`;
  };

  // Las semanas con nombre propio no son una ventana del libro.
  if (tiene("navidad") || tiene("christmas") || frase("ano nuevo") || frase("new year") || tiene("cumpleanos") || tiene("birthday") || frase("semana santa") || frase("holy week")) {
    if (tiene("tengo") || tiene("hay") || tiene("have")) {
      const fechas = L.clientes.map((c) => c.nextCutDate).filter((f): f is string => !!f).sort();
      const ultima = fechas.length ? fechas[fechas.length - 1] : null;
      return { familia: "hoy", texto: es
        ? `Esa semana no trae ningún corte anotado${ultima ? `: lo anotado llega hasta el ${fecha(ultima, lang)}` : ""}. La agenda no se parte por semanas con nombre.`
        : `That week holds no noted cut${ultima ? `: the noted schedule reaches ${fecha(ultima, lang)}` : ""}. The schedule is not split by named weeks.` };
    }
    return { familia: "desconocido", texto: es
      ? "Esa semana no la llevo como ventana: las cifras van por esta semana, la pasada y la antepasada, por el mes y por los días sueltos de las listas. Una semana con nombre (navidad, año nuevo) no se parte así."
      : "That week is not a window I carry: the figures run by this week, last week and the week before last, by the month and by the loose days of the lists. A named week (Christmas, New Year) is not split that way." };
  }

  // Lo que falta de esta semana, en cortes anotados y su suma.
  if ((tiene("falta") || tiene("faltan") || tiene("queda") || tiene("quedan") || frase("still have left") || frase("left to do") || frase("have left")) && (frase("esta semana") || frase("this week"))) {
    const suma = quedanEsta.reduce((t, c) => t + c.pricePerCut, 0);
    return { familia: "hoy", texto: quedanEsta.length
      ? (es ? `Esta semana te quedan ${quedanEsta.length} ${quedanEsta.length === 1 ? "corte anotado" : "cortes anotados"} por ${usd(suma)}: ${quedanEsta.map((c) => `${nombreCorto(c)}, el ${fecha(c.nextCutDate!, lang)} (${usd(c.pricePerCut)})`).join("; ")}.` : `This week you have ${quedanEsta.length} noted ${quedanEsta.length === 1 ? "cut" : "cuts"} left for ${usd(suma)}: ${quedanEsta.map((c) => `${nombreCorto(c)}, on ${fecha(c.nextCutDate!, lang)} (${usd(c.pricePerCut)})`).join("; ")}.`)
      : (es ? "Esta semana no te queda ningún corte anotado." : "This week you have no noted cut left.") };
  }

  // El progreso de esta semana: hecho, cobrado y lo que queda.
  // Las comparaciones con la pasada no son progreso: son tramos.
  if ((frase("como va") || frase("como voy") || frase("how is") || frase("how is it") || tiene("progreso") || tiene("progress")) && (frase("esta semana") || frase("this week") || !frase("semana pasada")) && !frase("semana pasada") && !frase("last week") && !tiene("contra") && !tiene("comparada") && !tiene("comparado") && !tiene("compared") && !frase("semana que viene") && !frase("next week") && !tiene("meta") && !tiene("metas") && !tiene("goal") && !tiene("goals")) {
    const sumaQ = quedanEsta.reduce((t, c) => t + c.pricePerCut, 0);
    return { familia: "tramos", texto: es
      ? `Tu semana va así: hiciste ${usd(L.totales.completedWeek)} de trabajo (${L.totales.cutsWeek} ${L.totales.cutsWeek === 1 ? "corte" : "cortes"}), cobraste ${usd(L.totales.collectedWeek)} y te quedan ${quedanEsta.length} ${quedanEsta.length === 1 ? "corte anotado" : "cortes anotados"} por ${usd(sumaQ)}${quedanEsta.length ? `: ${quedanEsta.map((c) => nombreCorto(c)).join(", ")}` : ""}.`
      : `Your week is going like this: you did ${usd(L.totales.completedWeek)} of work (${L.totales.cutsWeek} ${L.totales.cutsWeek === 1 ? "cut" : "cuts"}), collected ${usd(L.totales.collectedWeek)} and have ${quedanEsta.length} noted ${quedanEsta.length === 1 ? "cut" : "cuts"} left for ${usd(sumaQ)}${quedanEsta.length ? `: ${quedanEsta.map((c) => nombreCorto(c)).join(", ")}` : ""}.` };
  }

  // El resumen de la semana pasada, contado de las listas.
  if ((frase("como fue") || frase("how was") || tiene("resumen") || tiene("recap")) && (frase("semana pasada") || frase("last week"))) {
    const ini = isoDesde(lunesEsta, -7);
    const fin = isoDesde(lunesEsta, -1);
    const hechosP = L.hechos.filter((h) => h.fecha >= ini && h.fecha <= fin);
    const pagosP = L.pagos.filter((p) => p.fecha >= ini && p.fecha <= fin);
    const totalH = hechosP.reduce((t, h) => t + h.monto, 0);
    const totalC = pagosP.reduce((t, p) => t + p.monto, 0);
    return { familia: "tramos", texto: es
      ? `La semana pasada hiciste ${usd(totalH)} de trabajo en ${hechosP.length} ${hechosP.length === 1 ? "trabajo" : "trabajos"}${hechosP.length ? `: ${hechosP.map((h) => `${h.nombre} (${usd(h.monto)})`).join("; ")}` : ""}; y cobraste ${usd(totalC)}${pagosP.length ? ` (${pagosP.map((p) => `${p.nombre}, ${usd(p.monto)}`).join("; ")})` : ""}.`
      : `Last week you did ${usd(totalH)} of work in ${hechosP.length} ${hechosP.length === 1 ? "job" : "jobs"}${hechosP.length ? `: ${hechosP.map((h) => `${h.nombre} (${usd(h.monto)})`).join("; ")}` : ""}; and collected ${usd(totalC)}${pagosP.length ? ` (${pagosP.map((p) => `${p.nombre}, ${usd(p.monto)}`).join("; ")})` : ""}.` };
  }

  // Los superlativos de la serie de semanas. La comparación
  // explícita entre esta y la pasada no es un superlativo de la
  // serie: es de tramos, con las dos cuentas de las dos semanas.
  const comparaDosSemanas = ((frase("esta semana") || frase("this week") || tiene("esta")) && (frase("semana pasada") || frase("last week"))) || frase("que la semana pasada") || frase("than last week");
  if ((tiene("mejor") || tiene("best") || tiene("peor") || tiene("worst")) && serie.length && !comparaDosSemanas && !tiene("clientes") && !tiene("clients") && !tiene("quien") && !tiene("who")) {
    const esMejor = tiene("mejor") || tiene("best");
    const enCobrado = tiene("cobrado") || tiene("cobro") || tiene("collected") || tiene("collect") || tiene("pagaron");
    const enHecho = tiene("hecho") || tiene("hice") || tiene("trabajo") || tiene("work") || tiene("did") || tiene("trabaje");
    const extremo = (clave: "collected" | "completed") => {
      let idx = 0;
      for (let i = 1; i < serie.length; i++) if (esMejor ? serie[i][clave] > serie[idx][clave] : serie[i][clave] < serie[idx][clave]) idx = i;
      return { valor: serie[idx][clave], pos: nombrePos(serie.length - 1 - idx) };
    };
    const vacias = serie.filter((w) => w.collected === 0 && w.completed === 0).length;
    if (!esMejor && vacias > 0) {
      return { familia: "tramos", texto: es
        ? `La peor semana de la serie es una sin movimiento: de las ${serie.length} semanas que llevo, ${vacias} no traen ni trabajo ni cobrado. El movimiento está en las dos últimas.`
        : `The worst week in the series is an empty one: of the ${serie.length} weeks I carry, ${vacias} hold neither work nor collections. The movement sits in the last two.` };
    }
    const partes: string[] = [];
    if (!enHecho) { const e = extremo("collected"); partes.push(es ? `en cobrado, ${e.pos} con ${usd(e.valor)}` : `in collections, ${e.pos} with ${usd(e.valor)}`); }
    if (!enCobrado) { const e = extremo("completed"); partes.push(es ? `en trabajo hecho, ${e.pos} con ${usd(e.valor)}` : `in work done, ${e.pos} with ${usd(e.valor)}`); }
    return { familia: "tramos", texto: es
      ? `Tu ${esMejor ? "mejor" : "peor"} semana de las ${serie.length} que llevo en la serie: ${partes.join("; ")}.`
      : `Your ${esMejor ? "best" : "worst"} week of the ${serie.length} I carry in the series: ${partes.join("; ")}.` };
  }

  // Los promedios por semana, con su base declarada. Los
  // clientes por semana no se llevan: la serie trae dinero y
  // trabajo, no clientes.
  if ((tiene("promedio") || tiene("average") || ((frase("por semana") || frase("per week")) && (tiene("cuanto") || frase("how much") || tiene("cobro") || tiene("collect")))) && serie.length) {
    if (tiene("clientes") || tiene("clients")) {
      return { familia: "desconocido", texto: es
        ? "Los clientes por semana no los llevo: la serie de semanas trae el dinero cobrado y el trabajo hecho, no cuántos clientes hubo en cada una."
        : "Clients per week I do not carry: the week series holds the money collected and the work done, not how many clients each week had." };
    }
    // El tramo nombrado recorta la serie (cacerías 3X y
    // 3Y): «las últimas cuatro semanas» promedia las
    // últimas cuatro entradas, no la serie entera; sin
    // tramo nombrado, la base es la serie completa.
    const NUMSEMANAS: Record<string, number> = { dos: 2, tres: 3, cuatro: 4, cinco: 5, seis: 6, siete: 7, ocho: 8, two: 2, three: 3, four: 4, five: 5, six: 6, seven: 7, eight: 8 };
    let tramoN = 0;
    for (let i = 0; i < toks.length; i++) {
      if ((toks[i] === "ultimas" || toks[i] === "last") && i + 1 < toks.length) {
        const nx = toks[i + 1];
        if (NUMSEMANAS[nx]) tramoN = NUMSEMANAS[nx];
        else if (/^\d+$/.test(nx)) tramoN = parseInt(nx, 10);
      }
    }
    const ventana = tramoN > 0 ? serie.slice(-Math.min(tramoN, serie.length)) : serie;
    const n = ventana.length;
    const vacias = ventana.filter((w) => w.collected === 0 && w.completed === 0).length;
    const promC = ventana.reduce((t, w) => t + w.collected, 0) / n;
    const promH = ventana.reduce((t, w) => t + w.completed, 0) / n;
    const base = tramoN > 0
      ? (es ? `sobre las últimas ${n} semanas de la serie, ${vacias} sin movimiento` : `over the last ${n} weeks of the series, ${vacias} with no movement`)
      : (es ? `sobre las ${n} semanas de la serie, ${vacias} sin movimiento` : `over the ${n} weeks of the series, ${vacias} with no movement`);
    const quiereC = tiene("cobro") || tiene("cobrado") || tiene("collect") || tiene("collected") || tiene("cobran");
    const quiereH = tiene("hago") || tiene("hice") || tiene("hecho") || tiene("trabajo") || tiene("work");
    if (quiereC && !quiereH) return { familia: "cobrado", texto: es ? `Cobras ${usd2(promC)} por semana en promedio, ${base}.` : `You collect ${usd2(promC)} per week on average, ${base}.` };
    if (quiereH && !quiereC) return { familia: "hecho", texto: es ? `Haces ${usd2(promH)} de trabajo por semana en promedio, ${base}.` : `You do ${usd2(promH)} of work per week on average, ${base}.` };
    return { familia: "tramos", texto: es ? `Por semana, en promedio: cobras ${usd2(promC)} y haces ${usd2(promH)} de trabajo, ${base}.` : `Per week, on average: you collect ${usd2(promC)} and do ${usd2(promH)} of work, ${base}.` };
  }

  // Las rachas y los conteos de la serie.
  const pideRacha = tiene("seguidas") || tiene("seguida") || tiene("straight") || frase("in a row");
  const pideConteo = (tiene("cuantas") || frase("how many")) && (tiene("semanas") || tiene("weeks")) && !tiene("mes") && !tiene("month");
  if ((pideRacha || pideConteo) && serie.length) {
    const rachaDe = (clave: "collected" | "completed") => { let r = 0; for (let i = serie.length - 1; i >= 0 && serie[i][clave] > 0; i--) r++; return r; };
    const conTrabajo = serie.filter((w) => w.completed > 0).length;
    const quiereC = tiene("cobrado") || tiene("cobro") || tiene("collect") || tiene("collected") || tiene("cobre") || tiene("cobrar");
    if (quiereC) {
      return { familia: "cobrado", texto: es ? `Llevas ${rachaDe("collected")} semanas seguidas cobrando algo, de las ${serie.length} que trae la serie.` : `You have collected something ${rachaDe("collected")} weeks in a row, of the ${serie.length} the series carries.` };
    }
    return { familia: "hecho", texto: es
      ? `Con trabajo llevas ${conTrabajo} de las ${serie.length} semanas de la serie, y son ${rachaDe("completed")} seguidas: las más recientes.`
      : `You have work in ${conTrabajo} of the ${serie.length} weeks of the series, and they are ${rachaDe("completed")} in a row: the most recent ones.` };
  }

  // Las semanas sin trabajo de la serie.
  if ((tiene("alguna") || tiene("any") || tiene("hubo") || tiene("were") || tiene("hay")) && (frase("sin trabajo") || frase("no work") || frase("sin nada") || frase("no movement") || frase("sin movimiento"))) {
    const vacias = serie.filter((w) => w.completed === 0).length;
    return { familia: "hecho", texto: es
      ? `Sí: ${vacias} de las ${serie.length} semanas que llevo en la serie no traen trabajo hecho. El trabajo está en las ${serie.length - vacias} más recientes.`
      : `Yes: ${vacias} of the ${serie.length} weeks I carry in the series hold no work done. The work sits in the ${serie.length - vacias} most recent ones.` };
  }

  // La carga: entre semana contra fin de semana.
  if ((frase("entre semana") || tiene("weekdays") || tiene("weekday") || frase("fin de semana") || tiene("weekend") || tiene("weekends")) && (tiene("mas") || tiene("more") || tiene("o") || tiene("or"))) {
    const entre = L.cargaSemanal.filter((r) => r.dow >= 1 && r.dow <= 5).reduce((t, r) => t + r.n, 0);
    const finde = L.cargaSemanal.filter((r) => r.dow === 0 || r.dow === 6).reduce((t, r) => t + r.n, 0);
    const veredicto = entre > finde ? (es ? "trabajas más entre semana" : "you work more on weekdays") : entre < finde ? (es ? "trabajas más el fin de semana" : "you work more on weekends") : (es ? "trabajas lo mismo en los dos" : "you work the same in both");
    return { familia: "huecos", texto: es
      ? `Entre semana llevas ${entre} trabajos contados y el fin de semana ${finde}: ${veredicto}. Es la carga de las semanas del libro.`
      : `On weekdays you carry ${entre} counted jobs and on weekends ${finde}: ${veredicto}. That is the load of the book's weeks.` };
  }

  // El día de la semana con más trabajo (la misma cuenta de la
  // carga que usa la familia de huecos).
  if ((tiene("dia") || tiene("day")) && (tiene("mas") || tiene("most")) && (tiene("trabajo") || tiene("trabajos") || tiene("work"))) {
    const max = Math.max(0, ...L.cargaSemanal.map((r) => r.n));
    if (max === 0) return { familia: "huecos", texto: es ? "La agenda no trae carga todavía: ningún día lleva trabajos contados." : "The schedule carries no load yet: no day holds counted work." };
    const top = L.cargaSemanal.filter((r) => r.n === max).map((r) => (es ? DIAS_ES : DIAS_EN)[r.dow]);
    return { familia: "huecos", texto: es
      ? `Tu día más cargado: los ${top.join(", ")}, con ${max} trabajos contados en la agenda de las semanas del libro.`
      : `Your most loaded day: ${top.join(", ")}, with ${max} jobs counted in the book's weeks of schedule.` };
  }
  return null;
}

function respAgenda(L: Lectura, lang: Lang, toks: string[]): Respuesta | null {
  const es = lang === "es";
  const tiene = (t: string) => toks.includes(t);
  const frase = (p: string) => hasPhrase(toks, p);
  // Los ayudantes no están en el libro.
  if ((tiene("quien") || tiene("who")) && (tiene("viene") || tiene("coming") || tiene("comes")) && (tiene("ayudarme") || tiene("ayuda") || tiene("help"))) {
    return { familia: "desconocido", texto: es ? "El libro no lleva ayudantes: lleva tus clientes y sus trabajos, no quién viene a ayudarte." : "The book does not keep helpers: it carries your clients and their jobs, not who is coming to help you.", ejemplos: EJEMPLOS.slice(0, 4) };
  }
  // El clima de mañana no es la agenda de mañana.
  if (tiene("llover") || tiene("llovera") || tiene("lluvia") || tiene("rain") || tiene("raining") || tiene("nieve") || tiene("snow") || tiene("clima") || tiene("weather")) return null;
  // Las confirmaciones no se anotan: el corte está agendado,
  // confirme o no el cliente.
  if (tiene("confirmo") || tiene("confirmaron") || tiene("confirmada") || tiene("confirmado") || tiene("confirmed") || tiene("confirm")) {
    return { familia: "desconocido", texto: es ? "El libro no lleva confirmaciones: lleva los cortes agendados, confirme o no el cliente." : "The book does not keep confirmations: it carries the booked cuts, whether or not the client confirmed.", ejemplos: EJEMPLOS.slice(0, 4) };
  }
  // Una petición de acción («¿puedes llamarme mañana?») no es
  // agenda: la puerta responde preguntas, no hace llamadas ni
  // manda avisos.
  if ((tiene("llamarme") || tiene("llamar") || frase("call me") || tiene("avisame") || frase("remind me") || frase("let me know")) &&
      !tiene("quien") && !tiene("who") && !tiene("que") && !tiene("what")) return null;
  const prox = L.clientes
    .filter((c) => c.isActive && !c.blacklisted && c.nextCutDate)
    .map((c) => ({ c, fecha: c.nextCutDate! }))
    .sort((x, y) => x.fecha.localeCompare(y.fecha));
  const isoMas = (dias: number) => {
    const d = new Date(L.hoy + "T12:00:00Z");
    d.setUTCDate(d.getUTCDate() + dias);
    return d.toISOString().slice(0, 10);
  };
  const dow = dowDe(L.hoy);
  const parte = (x: { c: ClientRow; fecha: string }) => {
    const cuando = x.fecha === L.hoy ? (es ? `hoy, ${fecha(x.fecha, lang)}` : `today, ${fecha(x.fecha, lang)}`)
      : x.fecha === isoMas(1) ? (es ? `mañana, ${fecha(x.fecha, lang)}` : `tomorrow, ${fecha(x.fecha, lang)}`)
      : (es ? `el ${fecha(x.fecha, lang)}` : `on ${fecha(x.fecha, lang)}`);
    return `${nombreCorto(x.c)}, ${cuando} (${usd(x.c.pricePerCut)})`;
  };
  const listaDe = (xs: { c: ClientRow; fecha: string }[]) => xs.map(parte).join("; ");
  // Quién está atrasado: ritmo vencido y sin próximo corte.
  if (tiene("atrasado") || tiene("atrasados") || tiene("atrasada") || tiene("overdue") || tiene("vencido") || tiene("vencidos")) {
    const vencidos = L.clientes.filter((c) => c.isActive && !c.blacklisted && c.kind === "regular" && !c.nextCutDate && c.lastCutDate && diasEntre(c.lastCutDate, L.hoy) > (c.frequencyDays ?? Number.MAX_SAFE_INTEGER));
    if (!vencidos.length) {
      return { familia: "riesgo", texto: es ? "Nadie está atrasado: cada regular tiene su próximo corte anotado o su ritmo todavía no vence." : "No one is overdue: every regular has their next cut noted or their rhythm has not run out yet." };
    }
    const lineas = vencidos.map((c) => es
      ? `${nombreCorto(c)}: lleva ${diasEntre(c.lastCutDate!, L.hoy)} días sin corte (su ritmo es de ${c.frequencyDays} días) y no tiene próximo corte anotado`
      : `${nombreCorto(c)}: ${diasEntre(c.lastCutDate!, L.hoy)} days without a cut (their rhythm is ${c.frequencyDays} days) and no next cut noted`);
    return { familia: "riesgo", texto: (es ? "Está atrasado: " : "Overdue: ") + lineas.join("; ") + "." };
  }
  // Quién sigue, después de lo de hoy.
  if ((tiene("sigue") || frase("who is next") || frase("what is next") || frase("despues de hoy") || frase("after today")) && !clienteNombrado(L, toks)) {
    const siguiente = prox.find((x) => x.fecha > L.hoy);
    if (!siguiente) return { familia: "hoy", texto: es ? "Después de hoy no hay ningún corte anotado." : "After today there is no cut noted." };
    const pend = L.deHoy.pendientes.length ? (es ? `Hoy queda pendiente: ${L.deHoy.pendientes.map((p) => `${p.nombre} (${usd(p.monto)})`).join("; ")}. ` : `Still pending today: ${L.deHoy.pendientes.map((p) => `${p.nombre} (${usd(p.monto)})`).join("; ")}. `) : "";
    return { familia: "hoy", texto: pend + (es ? `Sigue ${parte(siguiente)}.` : `Next is ${parte(siguiente)}.`) };
  }
  // Quién va de último entre los anotados.
  if ((frase("de ultimo") || frase("last in line") || (tiene("ultimo") && (tiene("toca") || tiene("turno")))) && prox.length) {
    const ultimo = prox[prox.length - 1];
    return { familia: "hoy", texto: es ? `De último va ${parte(ultimo)}.` : `Last in line is ${parte(ultimo)}.` };
  }
  // Pasado mañana: su propio día, no el de mañana (la Regla de
  // tiempo: cada expresión cae en su día exacto).
  if (frase("pasado manana") || frase("day after tomorrow")) {
    if (tiene("hora") || tiene("time")) return null;
    const fPM = isoMas(2);
    const dePM = prox.filter((x) => x.fecha === fPM);
    return { familia: "hoy", texto: dePM.length
      ? (es ? `Pasado mañana, ${fecha(fPM, lang)}, tienes ${dePM.length} ${dePM.length === 1 ? "corte" : "cortes"}: ${listaDe(dePM)}.` : `The day after tomorrow, ${fecha(fPM, lang)}, you have ${dePM.length} ${dePM.length === 1 ? "cut" : "cuts"}: ${listaDe(dePM)}.`)
      : (es ? `Pasado mañana, ${fecha(fPM, lang)}, no tienes ningún corte anotado.` : `The day after tomorrow, ${fecha(fPM, lang)}, you have no cut noted.`) };
  }
  // Mañana.
  if (tiene("manana") || tiene("tomorrow")) {
    if (tiene("hora") || tiene("time")) return null;
    const deManana = prox.filter((x) => x.fecha === isoMas(1));
    // El conteo puesto de mañana (cacería 3AU):
    // contaba los cortes del mes.
    if ((tiene("cuantos") || tiene("cuantas") || tiene("conteo") || tiene("cuenta") || frase("how many")) && (tiene("cortes") || tiene("corte") || tiene("cuts") || tiene("cut")) && !tiene("hice") && !tiene("hiciste")) {
      return { familia: "hoy", texto: deManana.length
        ? (es ? `Mañana tienes ${deManana.length} ${deManana.length === 1 ? "corte agendado" : "cortes agendados"}: ${deManana.map((x) => nombreCorto(x.c)).join(", ")}.` : `Tomorrow you have ${deManana.length} booked ${deManana.length === 1 ? "cut" : "cuts"}: ${deManana.map((x) => nombreCorto(x.c)).join(", ")}.`)
        : (es ? "Mañana no tienes ningún corte agendado." : "Tomorrow you have no cut booked.") };
    }
    if (tiene("cuanto") || frase("how much")) {
      const suma = deManana.reduce((s, x) => s + x.c.pricePerCut, 0);
      return { familia: "hoy", texto: deManana.length
        ? (es ? `Mañana tienes ${usd(suma)} en ${deManana.length} ${deManana.length === 1 ? "corte agendado" : "cortes agendados"}: ${listaDe(deManana)}.` : `Tomorrow you have ${usd(suma)} in ${deManana.length} booked ${deManana.length === 1 ? "cut" : "cuts"}: ${listaDe(deManana)}.`)
        : (es ? "Mañana no tienes ningún corte agendado: $0." : "Tomorrow you have no cut booked: $0.") };
    }
    return { familia: "hoy", texto: deManana.length
      ? (es ? `Mañana, ${fecha(isoMas(1), lang)}, tienes ${deManana.length} ${deManana.length === 1 ? "corte" : "cortes"}: ${listaDe(deManana)}.` : `Tomorrow, ${fecha(isoMas(1), lang)}, you have ${deManana.length} ${deManana.length === 1 ? "cut" : "cuts"}: ${listaDe(deManana)}.`)
      : (es ? `Mañana, ${fecha(isoMas(1), lang)}, no tienes ningún corte anotado.` : `Tomorrow, ${fecha(isoMas(1), lang)}, you have no cut noted.`) };
  }
  // El día nombrado: el próximo con ese nombre de semana. Si la
  // pregunta lo trae como fecha («el miércoles que viene»,
  // «next Wednesday»), la respuesta es de la ficha del día,
  // familia cliente; si es el día rodante de la agenda, es hoy.
  const diaQ = toks.find((t) => DIA_TOK[t] !== undefined);
  // «¿Hay lugar el sábado?» (is there room) también es el día
  // rodante; «¿quién tiene hueco?» no lo es.
  const cuartoDia = (tiene("room") || tiene("opening")) && (tiene("hay") || tiene("is") || tiene("there") || tiene("tengo"));
  // La forma llana de quién («¿quiénes vienen el
  // miércoles?») es esta misma agenda del día que
  // viene, no el patrón (cacería 3AK).
  const quienDia = (tiene("quien") || tiene("quienes") || tiene("who")) && (tiene("viene") || tiene("vienen") || tiene("come") || tiene("comes") || tiene("booked"));
  // Lo puesto de un día nombrado por su suma y por
  // su conteo (cacería 3AU): el día contestaba con
  // sus cortes y sus precios, sin la suma, y su
  // conteo caía en el mes.
  const pideSumaDia = (tiene("cuanto") || tiene("total") || tiene("suma") || tiene("suman") || tiene("puesto") || tiene("puestos") || tiene("booked") || frase("how much")) &&
    !tiene("hice") && !tiene("hiciste") && !tiene("cobre") && !tiene("cobrado");
  const pideConteoDia = (tiene("cuantos") || tiene("cuantas") || tiene("conteo") || tiene("cuenta") || frase("how many")) &&
    (tiene("cortes") || tiene("corte") || tiene("cuts") || tiene("cut")) &&
    !tiene("hice") && !tiene("hiciste") && !tiene("did");
  if (diaQ !== undefined && (tiene("tengo") || tiene("toca") || tiene("algo") || tiene("hay") || tiene("have") || tiene("anything") || tiene("turn") || cuartoDia || quienDia || pideSumaDia || pideConteoDia) &&
      !((tiene("tengo") || tiene("have")) && (tiene("algo") || tiene("anything") || tiene("espacio") || tiene("room") || tiene("cortes") || tiene("cuts") || tiene("hueco") || tiene("opening")) && !pideConteoDia && !pideSumaDia)) {
    const target = isoMas((DIA_TOK[diaQ] - dow + 7) % 7);
    const deEse = prox.filter((x) => x.fecha === target);
    const nombreDia = es ? DIAS_ES[DIA_TOK[diaQ]] : DIAS_EN[DIA_TOK[diaQ]];
    const famDia: Familia = (frase("que viene") || tiene("next")) ? "cliente" : "hoy";
    if (pideConteoDia && !pideSumaDia) {
      return { familia: famDia, texto: deEse.length
        ? (es ? `El ${nombreDia} ${fecha(target, lang)} tienes ${deEse.length} ${deEse.length === 1 ? "corte agendado" : "cortes agendados"}: ${deEse.map((x) => nombreCorto(x.c)).join(", ")}.` : `On ${nombreDia}, ${fecha(target, lang)}, you have ${deEse.length} booked ${deEse.length === 1 ? "cut" : "cuts"}: ${deEse.map((x) => nombreCorto(x.c)).join(", ")}.`)
        : (es ? `El ${nombreDia} ${fecha(target, lang)} no tienes ningún corte agendado.` : `On ${nombreDia}, ${fecha(target, lang)}, you have no cut booked.`) };
    }
    if (pideSumaDia) {
      const sumaDia = deEse.reduce((s, x) => s + x.c.pricePerCut, 0);
      return { familia: famDia, texto: deEse.length
        ? (es ? `El ${nombreDia} ${fecha(target, lang)} tienes ${usd(sumaDia)} puestos en ${deEse.length} ${deEse.length === 1 ? "corte" : "cortes"}: ${listaDe(deEse)}.` : `On ${nombreDia}, ${fecha(target, lang)}, you have ${usd(sumaDia)} booked in ${deEse.length} ${deEse.length === 1 ? "cut" : "cuts"}: ${listaDe(deEse)}.`)
        : (es ? `El ${nombreDia} ${fecha(target, lang)} no tienes ningún corte agendado: $0.` : `On ${nombreDia}, ${fecha(target, lang)}, you have no cut booked: $0.`) };
    }
    return { familia: famDia, texto: deEse.length
      ? (es ? `El ${nombreDia} ${fecha(target, lang)} tienes ${deEse.length} ${deEse.length === 1 ? "corte" : "cortes"}: ${listaDe(deEse)}.` : `On ${nombreDia}, ${fecha(target, lang)}, you have ${deEse.length} ${deEse.length === 1 ? "cut" : "cuts"}: ${listaDe(deEse)}.`)
      : (es ? `El ${nombreDia} ${fecha(target, lang)} no tienes ningún corte anotado.` : `On ${nombreDia}, ${fecha(target, lang)}, you have no cut noted.`) };
  }
  // El fin de semana que viene.
  if (frase("fin de semana") || tiene("weekend")) {
    const hastaSabado = (6 - dow + 7) % 7;
    const dias = [isoMas(hastaSabado), isoMas(hastaSabado + 1)];
    const delFin = prox.filter((x) => dias.includes(x.fecha));
    const conDia = delFin.map((x) => `${nombreCorto(x.c)}, ${es ? "el" : "on"} ${es ? DIAS_ES[dowDe(x.fecha)] : DIAS_EN[dowDe(x.fecha)]} ${fecha(x.fecha, lang)} (${usd(x.c.pricePerCut)})`).join("; ");
    return { familia: "hoy", texto: delFin.length
      ? (es ? `El fin de semana tienes ${delFin.length} ${delFin.length === 1 ? "corte" : "cortes"}: ${conDia}.` : `This weekend you have ${delFin.length} ${delFin.length === 1 ? "cut" : "cuts"}: ${conDia}.`)
      : (es ? "El fin de semana no tienes ningún corte anotado." : "This weekend you have no cut noted.") };
  }
  // El conteo de cortes de esta semana: los hechos y los que
  // quedan anotados, cada parte con su nombre.
  if ((frase("esta semana") || frase("this week")) && (tiene("cuantos") || frase("how many")) && (tiene("cortes") || tiene("trabajos") || tiene("cuts") || tiene("jobs"))) {
    const lunesEstaC = isoMas(-((dow + 6) % 7));
    const finSemanaC = isoMas((7 - dow) % 7);
    const hechosSemana = L.hechos.filter((h) => h.fecha >= lunesEstaC && h.fecha <= L.hoy);
    const quedanSemana = prox.filter((x) => x.fecha >= L.hoy && x.fecha <= finSemanaC);
    const totalC = hechosSemana.length + quedanSemana.length;
    return { familia: "hoy", texto: es
      ? `Esta semana llevas ${totalC} ${totalC === 1 ? "corte" : "cortes"} en la agenda: ${hechosSemana.length} ${hechosSemana.length === 1 ? "hecho" : "hechos"} (${hechosSemana.length ? hechosSemana.map((h) => h.nombre).join(", ") : "ninguno"}) y ${quedanSemana.length} por hacer (${quedanSemana.length ? quedanSemana.map((x) => nombreCorto(x.c)).join(", ") : "ninguno"}).`
      : `This week you have ${totalC} ${totalC === 1 ? "cut" : "cuts"} on the schedule: ${hechosSemana.length} done (${hechosSemana.length ? hechosSemana.map((h) => h.nombre).join(", ") : "none"}) and ${quedanSemana.length} to go (${quedanSemana.length ? quedanSemana.map((x) => nombreCorto(x.c)).join(", ") : "none"}).` };
  }
  // Lo que queda de esta semana, hoy incluido.
  if ((frase("esta semana") || frase("this week")) && !tiene("hice") && !tiene("hicieron") && !tiene("did") && !tiene("llevo") && !tiene("voy") && !tiene("cuantos") && !frase("how many") && !tiene("cuanto") && !frase("how much") && !tiene("trabaje") && !tiene("worked") && !tiene("meta") && !tiene("metas") && !tiene("goal") && !tiene("goals") && !tiene("doing")) {
    const finSemana = isoMas((7 - dow) % 7);
    const deSemana = prox.filter((x) => x.fecha >= L.hoy && x.fecha <= finSemana);
    return { familia: "hoy", texto: deSemana.length
      ? (es ? `Esta semana tienes ${deSemana.length} ${deSemana.length === 1 ? "corte anotado" : "cortes anotados"}: ${listaDe(deSemana)}.` : `This week you have ${deSemana.length} ${deSemana.length === 1 ? "cut noted" : "cuts noted"}: ${listaDe(deSemana)}.`)
      : (es ? "Esta semana no te queda ningún corte anotado." : "This week you have no cut noted left.") };
  }
  // La semana que viene entera. Sus nombres también
  // componen en su forma llana (cacería 3AI: la
  // semana que viene se leía por una sola puerta, la
  // de «anotados», y las demás redacciones caían).
  if ((frase("semana que viene") || frase("proxima semana") || frase("next week")) && !tiene("cuanto") && !frase("how much") &&
      (tiene("trabajo") || tiene("work") || tiene("cortes") || tiene("cuts") || tiene("tengo") || tiene("have") || tiene("dias") || tiene("days") || tiene("toca") || tiene("turn") ||
       tiene("viene") || tiene("vienen") || tiene("booked") || tiene("anotados") || tiene("noted") || tiene("agenda") || tiene("quien") || tiene("quienes") || tiene("who") || tiene("clientes") || tiene("clients"))) {
    const alLunes = ((8 - dow) % 7) || 7;
    const desde = isoMas(alLunes);
    const hasta = isoMas(alLunes + 6);
    const deLaOtra = prox.filter((x) => x.fecha >= desde && x.fecha <= hasta);
    const conDia = deLaOtra.map((x) => `${nombreCorto(x.c)}, ${es ? "el" : "on"} ${es ? DIAS_ES[dowDe(x.fecha)] : DIAS_EN[dowDe(x.fecha)]} ${fecha(x.fecha, lang)} (${usd(x.c.pricePerCut)})`).join("; ");
    return { familia: "hoy", texto: deLaOtra.length
      ? (es ? `La semana que viene tienes ${deLaOtra.length} ${deLaOtra.length === 1 ? "corte" : "cortes"}: ${conDia}.` : `Next week you have ${deLaOtra.length} ${deLaOtra.length === 1 ? "cut" : "cuts"}: ${conDia}.`)
      : (es ? "La semana que viene no tienes ningún corte anotado." : "Next week you have no cut noted.") };
  }
  // Lo puesto de una semana por su total (cacería
  // 3AI): el total puesto de la semana que viene y
  // el de esta semana no tenían puerta propia y
  // caían en desconocido; se suman de la agenda
  // puesta de su ventana, con sus nombres.
  if ((frase("semana que viene") || frase("proxima semana") || frase("next week") || frase("esta semana") || frase("this week")) &&
      (tiene("puesto") || tiene("puesta") || tiene("puestos") || tiene("booked") || ((tiene("cuanto") || frase("how much")) && tiene("tengo"))) &&
      !tiene("cobre") && !tiene("cobrado") && !tiene("hice") && !tiene("hecho")) {
    const esOtra = frase("semana que viene") || frase("proxima semana") || frase("next week");
    const alLunesT = ((8 - dow) % 7) || 7;
    const desdeT = esOtra ? isoMas(alLunesT) : L.hoy;
    const hastaT = esOtra ? isoMas(alLunesT + 6) : isoMas((7 - dow) % 7);
    const deSem = prox.filter((x) => x.fecha >= desdeT && x.fecha <= hastaT);
    const sumaT = deSem.reduce((s, x) => s + x.c.pricePerCut, 0);
    const conDiaT = deSem.map((x) => `${nombreCorto(x.c)}, ${es ? "el" : "on"} ${es ? DIAS_ES[dowDe(x.fecha)] : DIAS_EN[dowDe(x.fecha)]} ${fecha(x.fecha, lang)} (${usd(x.c.pricePerCut)})`).join("; ");
    const nomSem = esOtra ? (es ? "La semana que viene" : "Next week") : (es ? "Esta semana" : "This week");
    return { familia: "hoy", texto: deSem.length
      ? (es ? `${nomSem} tienes puesto ${usd(sumaT)} en ${deSem.length} ${deSem.length === 1 ? "corte" : "cortes"}: ${conDiaT}.` : `${nomSem} you have ${usd(sumaT)} booked across ${deSem.length} ${deSem.length === 1 ? "cut" : "cuts"}: ${conDiaT}.`)
      : (es ? `${nomSem} no tienes ningún corte puesto.` : `${nomSem} you have no cut booked.`) };
  }
  // Los próximos días, en orden. Con «14 días» la ventana es la
  // de la lectura de agendados: dos semanas exactas.
  if (frase("proximos dias") || frase("next few days") || tiene("upcoming") || frase("dias que vienen") ||
      (tiene("proximos") && (tiene("dias") || tiene("days"))) || ((tiene("vienen") || tiene("coming")) && (tiene("proximos") || tiene("next")))) {
    const en14 = prox.filter((x) => x.fecha <= isoMas(14));
    if (tiene("14")) {
      return { familia: "hoy", texto: en14.length
        ? (es ? `En los próximos 14 días vienen ${en14.length} ${en14.length === 1 ? "corte" : "cortes"}: ${listaDe(en14)}.` : `In the next 14 days there are ${en14.length} ${en14.length === 1 ? "cut" : "cuts"} coming: ${listaDe(en14)}.`)
        : (es ? "En los próximos 14 días no viene ningún corte anotado." : "In the next 14 days no noted cut is coming.") };
    }
    return { familia: "hoy", texto: prox.length
      ? (es ? `En los próximos días tienes ${prox.length} ${prox.length === 1 ? "corte anotado" : "cortes anotados"}: ${listaDe(prox)}.` : `In the next few days you have ${prox.length} ${prox.length === 1 ? "cut noted" : "cuts noted"}: ${listaDe(prox)}.`)
      : (es ? "No tienes ningún corte anotado en los próximos días." : "You have no cut noted in the next few days.") };
  }
  // Una fecha exacta futura («¿qué tengo el 20 de diciembre?»):
  // lo anotado ese día, o su vacío declarado con la fecha.
  const mesTokF2 = toks.find((t) => MES_TOK[t] !== undefined);
  const diaTokF2 = toks.find((t) => /^\d{1,2}$/.test(t) && Number(t) >= 1 && Number(t) <= 31);
  if (mesTokF2 !== undefined && diaTokF2 !== undefined && (tiene("tengo") || tiene("hay") || tiene("have") || tiene("toca"))) {
    const mF2 = MES_TOK[mesTokF2];
    const anioF2 = Number(L.hoy.slice(0, 4)) + (mF2 + 1 < Number(L.hoy.slice(5, 7)) || (mF2 + 1 === Number(L.hoy.slice(5, 7)) && Number(diaTokF2) < Number(L.hoy.slice(8, 10))) ? 1 : 0);
    const isoF2 = `${anioF2}-${String(mF2 + 1).padStart(2, "0")}-${diaTokF2.padStart(2, "0")}`;
    if (isoF2 > L.hoy) {
      const deEseDia = prox.filter((x) => x.fecha === isoF2);
      return { familia: "hoy", texto: deEseDia.length
        ? (es ? `El ${fecha(isoF2, lang)} tienes ${deEseDia.length} ${deEseDia.length === 1 ? "corte" : "cortes"}: ${listaDe(deEseDia)}.` : `On ${fecha(isoF2, lang)} you have ${deEseDia.length} ${deEseDia.length === 1 ? "cut" : "cuts"}: ${listaDe(deEseDia)}.`)
        : (es ? `El ${fecha(isoF2, lang)} no tienes ningún corte anotado.` : `On ${fecha(isoF2, lang)} you have no cut noted.`) };
    }
  }
  // El mes en curso, contado de lo anotado: «¿cuántos
  // cortes tengo en diciembre?» pregunta por los que
  // vienen anotados en el mes, no por los ya hechos
  // (esos son del hecho, con su ventana).
  {
    const mtA = toks.find((t) => MES_TOK[t] !== undefined);
    if (mtA !== undefined && MES_TOK[mtA] === Number(L.hoy.slice(5, 7)) - 1 &&
        (tiene("cuantos") || tiene("cuantas") || frase("how many")) && (tiene("cortes") || tiene("cuts"))) {
      const mesAct = L.hoy.slice(0, 7);
      const delMes = prox.filter((x) => x.fecha.startsWith(mesAct));
      const nombreMes = es ? MESES_ES[MES_TOK[mtA]] : MESES_EN[MES_TOK[mtA]];
      return { familia: "hoy", texto: delMes.length
        ? (es ? `En ${nombreMes} te quedan anotados ${delMes.length} ${delMes.length === 1 ? "corte" : "cortes"}: ${listaDe(delMes)}. Son los próximos cortes anotados de cada cliente.` : `In ${nombreMes} you have ${delMes.length} noted ${delMes.length === 1 ? "cut" : "cuts"} left: ${listaDe(delMes)}. They are each client's next noted cut.`)
        : (es ? `En ${nombreMes} no te queda ningún corte anotado.` : `In ${nombreMes} you have no cut noted left.`) };
    }
  }
  // Un mes futuro (el que viene, o uno nombrado por delante): lo
  // anotado en ese mes. La agenda no proyecta: trae el próximo
  // corte anotado de cada cliente, y la respuesta lo declara.
  const mesFut = ((): string | null => {
    if (frase("mes que viene") || frase("next month")) {
      const d = new Date(L.hoy + "T12:00:00Z");
      d.setUTCDate(1);
      d.setUTCMonth(d.getUTCMonth() + 1);
      return d.toISOString().slice(0, 7);
    }
    const mt = toks.find((t) => MES_TOK[t] !== undefined);
    if (mt === undefined) return null;
    const m0 = MES_TOK[mt];
    const esteM = Number(L.hoy.slice(5, 7)) - 1;
    if (m0 === esteM) return null;
    const anio = Number(L.hoy.slice(0, 4)) + (m0 < esteM ? 1 : 0);
    return `${anio}-${String(m0 + 1).padStart(2, "0")}`;
  })();
  // Las formas de lo hecho (la lista, los que
  // salieron, los que hice) no son esta puerta: sin
  // la cerca, un mes pasado nombrado se resolvía al
  // año siguiente y la puerta negaba sus cortes
  // hechos (cacería 3AN: noviembre negado contra
  // sus 32 cortes).
  if (mesFut && (tiene("tengo") || tiene("hay") || tiene("have") || frase("what do i have") || tiene("toca") || tiene("cortes") || tiene("cuts")) &&
      !tiene("cuales") && !tiene("salieron") && !tiene("hice") && !tiene("hiciste") && !tiene("quedaron") && !tiene("lista") && !tiene("list") && !tiene("did")) {
    const delMes = prox.filter((x) => x.fecha.startsWith(mesFut));
    const nombreMes = es ? MESES_ES[Number(mesFut.slice(5, 7)) - 1] : MESES_EN[Number(mesFut.slice(5, 7)) - 1];
    return { familia: "hoy", texto: delMes.length
      ? (es ? `En ${nombreMes} tienes anotados ${delMes.length} ${delMes.length === 1 ? "corte" : "cortes"}: ${listaDe(delMes)}. Son los próximos cortes anotados de cada cliente; la agenda no anota más lejos por cliente.` : `In ${nombreMes} you have ${delMes.length} noted ${delMes.length === 1 ? "cut" : "cuts"}: ${listaDe(delMes)}. They are each client's next noted cut; the schedule does not note further ahead per client.`)
      : (es ? `En ${nombreMes} no tienes ningún corte anotado.` : `In ${nombreMes} you have no cut noted.`) };
  }
  // «Dentro de N semanas»: la semana que contiene ese día, con lo
  // anotado; si no hay nada, se dice hasta dónde llega lo anotado.
  const nSem = (frase("dentro de una semana") || frase("in a week")) ? 1
    : (frase("dentro de dos semanas") || frase("in two weeks")) ? 2
    : (frase("dentro de tres semanas") || frase("in three weeks")) ? 3
    : (frase("dentro de cuatro semanas") || frase("in four weeks")) ? 4 : 0;
  if (nSem > 0) {
    const objetivo = isoMas(7 * nSem);
    const desdeLunes = (dowDe(objetivo) + 6) % 7;
    const lunesEsa = isoMas(7 * nSem - desdeLunes);
    const domingoEsa = isoMas(7 * nSem - desdeLunes + 6);
    const deEsa = prox.filter((x) => x.fecha >= lunesEsa && x.fecha <= domingoEsa);
    const ultimoAnotado = prox.length ? prox[prox.length - 1] : null;
    return { familia: "hoy", texto: deEsa.length
      ? (es ? `En la semana del ${fecha(lunesEsa, lang)} al ${fecha(domingoEsa, lang)} tienes anotados: ${listaDe(deEsa)}.` : `In the week of ${fecha(lunesEsa, lang)} to ${fecha(domingoEsa, lang)} you have noted: ${listaDe(deEsa)}.`)
      : (es ? `En la semana del ${fecha(lunesEsa, lang)} al ${fecha(domingoEsa, lang)} no tienes ningún corte anotado${ultimoAnotado ? `: lo anotado llega hasta ${parte(ultimoAnotado)}` : ""}.` : `In the week of ${fecha(lunesEsa, lang)} to ${fecha(domingoEsa, lang)} you have no cut noted${ultimoAnotado ? `: the noted schedule reaches ${parte(ultimoAnotado)}` : ""}.`) };
  }
  // Los agendados, preguntados por su dueño sin conteo.
  if ((tiene("agendados") || tiene("agendado") || tiene("booked") || tiene("scheduled")) && (tiene("quien") || tiene("quienes") || tiene("who") || tiene("whose")) && !tiene("cuantos") && !frase("how many")) {
    return respAgendados(L, lang);
  }
  return null;
}

function respInventario(L: Lectura, lang: Lang): Respuesta {
  const es = lang === "es";
  const activos = L.clientes.filter((c) => c.isActive && !c.blacklisted);
  const fijos = activos.filter((c) => c.kind === "regular").length;
  const unicos = activos.filter((c) => c.kind === "one_time").length;
  const archivados = L.clientes.filter((c) => !c.isActive);
  const vetados = L.clientes.filter((c) => c.blacklisted);
  const nombres = (xs: ClientRow[]) => xs.map((c) => nombreCorto(c)).join(", ");
  const aparte: string[] = [];
  if (archivados.length) aparte.push(es ? `${nombres(archivados)} archivada` : `${nombres(archivados)} archived`);
  if (vetados.length) aparte.push(es ? `${nombres(vetados)} vetado` : `${nombres(vetados)} blacklisted`);
  return {
    familia: "cliente",
    texto: es
      ? `En el libro hay ${L.clientes.length} clientes anotados: ${activos.length} activos (${fijos} fijos y ${unicos} de una vez)${aparte.length ? `, y aparte ${aparte.join(" y ")}` : ""}. Este mes: ${L.totales.cutsMonth} trabajos hechos y ${L.pagos.length} pagos anotados. La deuda viva es ${usd(L.totales.outstanding)}.`
      : `The book holds ${L.clientes.length} noted clients: ${activos.length} active (${fijos} regular and ${unicos} one-time)${aparte.length ? `, and apart ${aparte.join(" and ")}` : ""}. This month: ${L.totales.cutsMonth} jobs done and ${L.pagos.length} payments noted. The live debt is ${usd(L.totales.outstanding)}.`,
  };
}

function respConteo(L: Lectura, lang: Lang, toks: string[] = []): Respuesta {
  const es = lang === "es";
  const activos = L.clientes.filter((c) => c.isActive && !c.blacklisted);
  // Comparados los conteos del censo («¿tengo más activos
  // que archivados y vetados juntos?»), la respuesta
  // compara las cifras del censo mismo, con las piezas.
  if ((toks.includes("activos") || toks.includes("active")) && (toks.includes("mas") || toks.includes("more")) &&
      (toks.includes("archivados") || toks.includes("archivado") || toks.includes("archived") || toks.includes("vetados") || toks.includes("vetado") || toks.includes("blacklisted"))) {
    const nArc = L.clientes.filter((c) => !c.isActive).length;
    const nVet = L.clientes.filter((c) => c.blacklisted).length;
    const suma = nArc + nVet;
    const gana = activos.length > suma;
    return { familia: "cliente", texto: es
      ? `${gana ? "Sí" : "No"}: tienes ${activos.length} clientes activos; archivados son ${nArc} y vetados ${nVet}, que juntos suman ${suma}. ${gana ? "Los activos son más." : "Los activos no son más."}`
      : `${gana ? "Yes" : "No"}: you have ${activos.length} active clients; archived are ${nArc} and blacklisted ${nVet}, which together make ${suma}. ${gana ? "The active ones are more." : "The active ones are not more."}` };
  }
  // Conteos por clase pedida: la pregunta nombra su clase (vetados,
  // archivados, pausados, con saldo, los que nunca pagaron, los de
  // cada semana, los que cortan un día) y la respuesta da ESE conteo
  // con sus nombres, no el censo entero.
  {
    const nombresDe = (xs: ClientRow[]) => xs.map((c) => nombreCorto(c)).join(", ");
    // El conteo pelado de activos y de fijos
    // (cacería 3AT): preguntado por su palabra, el
    // censo da esa cifra sola.
    if (toks.includes("conteo") || toks.includes("cuenta")) {
      if (toks.includes("activos") || toks.includes("active")) {
        return { familia: "cliente", texto: es ? `Tienes ${activos.length} clientes activos.` : `You have ${activos.length} active clients.` };
      }
      if ((toks.includes("fijos") || toks.includes("fijo") || toks.includes("regulares") || toks.includes("regular")) && !toks.includes("no") && !toks.includes("not")) {
        const fj = L.clientes.filter((c) => c.isActive && !c.blacklisted && c.kind === "regular");
        return { familia: "cliente", texto: es ? `Tienes ${fj.length} clientes fijos.` : `You have ${fj.length} regular clients.` };
      }
    }
    // Los de una vez, contados o nombrados solos: la
    // pregunta nombra la clase y el conteo es el de esa
    // clase, no el censo entero.
    if ((hasPhrase(toks, "de una vez") || hasPhrase(toks, "una sola vez") || hasPhrase(toks, "one time")) &&
        (toks.includes("clientes") || toks.includes("clients") || toks.includes("cliente") || toks.includes("client"))) {
      const uv = L.clientes.filter((c) => c.isActive && !c.blacklisted && c.kind === "one_time");
      const pideConteoUv = toks.includes("cuantos") || toks.includes("cuantas") || hasPhrase(toks, "how many");
      return { familia: "cliente", texto: uv.length
        ? (pideConteoUv
          ? (es ? `Tienes ${uv.length} de una vez: ${nombresDe(uv)}.` : `You have ${uv.length} one-time: ${nombresDe(uv)}.`)
          : (es ? `De una vez tienes ${uv.length}: ${nombresDe(uv)}.` : `One-time you have ${uv.length}: ${nombresDe(uv)}.`))
        : (es ? "No tienes clientes de una vez: todos son regulares." : "You have no one-time clients: everyone is a regular.") };
    }
    // Los fijos por su lista (cacería 3AQ): la clase
    // tenía conteo en el censo y ninguna lista con
    // nombres. La lista sale de los activos regulares.
    const pideFijos = (toks.includes("fijos") || toks.includes("fijo") || toks.includes("regulares") || toks.includes("regular")) &&
      (toks.includes("quien") || toks.includes("quienes") || toks.includes("who") || toks.includes("lista") || toks.includes("list"));
    const pideSiempre = hasPhrase(toks, "de siempre") && !toks.includes("clientes") && !toks.includes("clients");
    if ((pideFijos || pideSiempre) && !toks.includes("no") && !toks.includes("not")) {
      const fj = L.clientes.filter((c) => c.isActive && !c.blacklisted && c.kind === "regular");
      return { familia: "cliente", texto: fj.length
        ? (es ? `Tienes ${fj.length} clientes fijos: ${nombresDe(fj)}.` : `You have ${fj.length} regular clients: ${nombresDe(fj)}.`)
        : (es ? "No tienes clientes fijos: todos son de una vez." : "You have no regular clients: everyone is one-time.") };
    }
    // El conteo de únicos sin la palabra «clientes»
    // (cacería 3AQ): «¿el conteo de únicos es
    // cuántos?» caía en los trabajos únicos del mes.
    // Sin palabra de trabajo ni de mes, la clase es
    // la de los clientes.
    if ((toks.includes("unico") || toks.includes("unicos")) &&
        (toks.includes("conteo") || toks.includes("cuenta") || toks.includes("cuantos") || toks.includes("cuantas")) &&
        !toks.includes("hice") && !toks.includes("trabajos") && !toks.includes("trabajo") && !toks.includes("mes") && !toks.includes("month") && !toks.includes("jobs")) {
      const uv = L.clientes.filter((c) => c.isActive && !c.blacklisted && c.kind === "one_time");
      return { familia: "cliente", texto: uv.length
        ? (es ? `Tienes ${uv.length} de una vez: ${nombresDe(uv)}.` : `You have ${uv.length} one-time: ${nombresDe(uv)}.`)
        : (es ? "No tienes clientes de una vez: todos son regulares." : "You have no one-time clients: everyone is a regular.") };
    }
    // Quién NO es regular: la negación no se cae; la
    // respuesta es la otra clase, con sus nombres.
    if ((toks.includes("no") || toks.includes("not")) &&
        (toks.includes("regular") || toks.includes("regulares") || toks.includes("regulars"))) {
      const nr = L.clientes.filter((c) => c.isActive && !c.blacklisted && c.kind !== "regular");
      return { familia: "cliente", texto: nr.length
        ? (es ? `No son regulares ${nr.length}: ${nombresDe(nr)} (son de una vez).` : `Not regular are ${nr.length}: ${nombresDe(nr)} (they are one-time).`)
        : (es ? "Todos tus clientes activos son regulares." : "All your active clients are regulars.") };
    }
    if ((toks.includes("regulares") && toks.includes("son")) || (toks.includes("regulars") && toks.includes("are"))) {
      const regsTodos = L.clientes.filter((c) => c.kind === "regular");
      const regsActivos = regsTodos.filter((c) => c.isActive && !c.blacklisted);
      const regsAparte = regsTodos.filter((c) => !(c.isActive && !c.blacklisted))
        .map((c) => `${nombreCorto(c)} (${c.blacklisted ? (es ? "vetado" : "blacklisted") : (es ? "archivada" : "archived")})`);
      return { familia: "cliente", texto: es
        ? `Son ${regsTodos.length} los regulares anotados: ${regsActivos.length} activos${regsAparte.length ? `, y aparte ${regsAparte.join(" y ")}` : ""}.`
        : `${regsTodos.length} regulars are noted: ${regsActivos.length} active${regsAparte.length ? `, and apart ${regsAparte.join(" and ")}` : ""}.` };
    }
    if (toks.includes("pausados") || toks.includes("pausado") || toks.includes("pausadas") || toks.includes("pausada") || toks.includes("paused")) {
      const ps = L.clientes.filter((c) => c.servicePaused);
      return { familia: "cliente", texto: ps.length
        ? (es ? `Tienes ${ps.length} ${ps.length === 1 ? "cliente pausado" : "clientes pausados"}: ${nombresDe(ps)}.` : `You have ${ps.length} paused ${ps.length === 1 ? "client" : "clients"}: ${nombresDe(ps)}.`)
        : (es ? "Ningún cliente está pausado: la pausa no trae a nadie en este libro." : "No client is paused: the pause holds no one in this book.") };
    }
    if (toks.includes("vetados") || toks.includes("vetado") || toks.includes("vetadas") || toks.includes("blacklisted") || hasPhrase(toks, "lista negra") || hasPhrase(toks, "black list")) {
      const vs = L.clientes.filter((c) => c.blacklisted);
      return { familia: "cliente", texto: vs.length
        ? (es ? `Tienes ${vs.length} ${vs.length === 1 ? "cliente vetado" : "clientes vetados"}: ${nombresDe(vs)}. Su saldo vive solo en su ficha.` : `You have ${vs.length} blacklisted ${vs.length === 1 ? "client" : "clients"}: ${nombresDe(vs)}. Their balance lives only on their file.`)
        : (es ? "No tienes clientes vetados." : "You have no blacklisted clients.") };
    }
    if (toks.includes("archivados") || toks.includes("archivado") || toks.includes("archivadas") || toks.includes("archivada") || toks.includes("archived")) {
      const as = L.clientes.filter((c) => !c.isActive);
      // Preguntado cuántos archivados quedaron debiendo, el
      // conteo es el del subconjunto con saldo, no el de
      // archivados a secas (cacería 2, clase 1).
      if (toks.includes("debiendo") || toks.includes("deben") || toks.includes("debe") || toks.includes("deuda") || toks.includes("debt") || toks.includes("owe") || toks.includes("owing") || toks.includes("saldo") || toks.includes("balance")) {
        const conDeuda = as.filter((c) => c.balance > 0);
        return { familia: "cliente", texto: conDeuda.length
          ? (es ? `Quedaron debiendo ${conDeuda.length} de los archivados: ${conDeuda.map((c) => `${nombreCorto(c)}: ${usd(c.balance)}`).join("; ")}. Su saldo se declara aparte: no entra en la deuda viva.` : `${conDeuda.length} of the archived were left owing: ${conDeuda.map((c) => `${nombreCorto(c)}: ${usd(c.balance)}`).join("; ")}. Their balance is declared apart: it does not enter the live debt.`)
          : (es ? "Ningún archivado quedó debiendo: esa cuenta está en cero." : "No archived client was left owing: that count is at zero.") };
      }
      return { familia: "cliente", texto: as.length
        ? (es ? `Tienes ${as.length} ${as.length === 1 ? "cliente archivado" : "clientes archivados"}: ${nombresDe(as)}.` : `You have ${as.length} archived ${as.length === 1 ? "client" : "clients"}: ${nombresDe(as)}.`)
        : (es ? "No tienes clientes archivados." : "You have no archived clients.") };
    }
    // «Al día» tiene su conteo propio: los activos sin
    // saldo (cacería 2, clase 1). Sin esta puerta, la
    // pregunta caía al censo entero.
    if (hasPhrase(toks, "al dia") || hasPhrase(toks, "up to date")) {
      const alDia = L.clientes.filter((c) => c.isActive && !c.blacklisted && !(c.balance > 0));
      return { familia: "cliente", texto: alDia.length
        ? (es ? `Están al día ${alDia.length} ${alDia.length === 1 ? "cliente" : "clientes"}: ${nombresDe(alDia)}. Ninguno trae saldo.` : `${alDia.length} ${alDia.length === 1 ? "client is" : "clients are"} up to date: ${nombresDe(alDia)}. None carries a balance.`)
        : (es ? "Ningún cliente activo está al día: todos traen saldo." : "No active client is up to date: everyone carries a balance.") };
    }
    if ((toks.includes("nunca") && (toks.includes("pagado") || toks.includes("pagaron") || toks.includes("pago"))) || hasPhrase(toks, "never paid") || hasPhrase(toks, "never pay")) {
      const np = L.clientes.filter((c) => !c.lastPaidDate);
      const conEstado = np.map((c) => `${nombreCorto(c)} (${c.blacklisted ? (es ? "vetado" : "blacklisted") : !c.isActive ? (es ? "archivada" : "archived") : (es ? "activo" : "active")})`);
      return { familia: "cliente", texto: np.length
        ? (es ? `Nunca te han pagado ${np.length} ${np.length === 1 ? "cliente" : "clientes"}: ${conEstado.join(", ")}.` : `${np.length} ${np.length === 1 ? "client has" : "clients have"} never paid you: ${conEstado.join(", ")}.`)
        : (es ? "Todos tus clientes te han pagado alguna vez." : "Every client has paid you at least once.") };
    }
    if (toks.includes("saldo") || toks.includes("balance")) {
      const conSaldo = L.clientes.filter((c) => c.balance > 0);
      const vivos = conSaldo.filter((c) => c.isActive && !c.blacklisted);
      const aparteN = conSaldo.filter((c) => !(c.isActive && !c.blacklisted));
      return { familia: "cliente", texto: es
        ? `Traen saldo ${conSaldo.length} ${conSaldo.length === 1 ? "cliente" : "clientes"}: ${vivos.length} en la deuda viva (${nombresDe(vivos)})${aparteN.length ? ` y ${aparteN.length} que se declara aparte (${nombresDe(aparteN)})` : ""}.`
        : `${conSaldo.length} ${conSaldo.length === 1 ? "client carries" : "clients carry"} a balance: ${vivos.length} in the live debt (${nombresDe(vivos)})${aparteN.length ? ` and ${aparteN.length} declared apart (${nombresDe(aparteN)})` : ""}.` };
    }
    if (hasPhrase(toks, "cada semana") || hasPhrase(toks, "every week") || toks.includes("weekly") || hasPhrase(toks, "todas las semanas")) {
      const sem = activos.filter((c) => c.kind === "regular" && c.frequencyDays === 7);
      return { familia: "cliente", texto: sem.length
        ? (es ? `Vienen cada semana ${sem.length} ${sem.length === 1 ? "cliente" : "clientes"}: ${nombresDe(sem)}.` : `${sem.length} ${sem.length === 1 ? "client comes" : "clients come"} every week: ${nombresDe(sem)}.`)
        : (es ? "Ningún cliente viene cada semana." : "No client comes every week.") };
    }
    const diaQ = toks.find((t) => DIA_TOK[t] !== undefined);
    if (diaQ && (toks.includes("cortan") || toks.includes("corta") || toks.includes("cut") || toks.includes("cuts"))) {
      const dow = DIA_TOK[diaQ];
      const porNombre = new Map<string, Map<number, number>>();
      for (const h of L.hechos) {
        const d = new Date(h.fecha + "T12:00:00").getDay();
        const m = porNombre.get(h.nombre) ?? new Map<number, number>();
        m.set(d, (m.get(d) ?? 0) + 1);
        porNombre.set(h.nombre, m);
      }
      const deEseDia = L.clientes.filter((c) => {
        const m = porNombre.get(c.name);
        if (!m) return false;
        const dom = [...m.entries()].sort((a, b) => b[1] - a[1])[0];
        return dom && dom[0] === dow;
      });
      const diaNom = es ? DIAS_ES[dow] : DIAS_EN[dow];
      return { familia: "cliente", texto: deEseDia.length
        ? (es ? `Los ${diaNom} corta ${deEseDia.length === 1 ? "1 cliente" : `${deEseDia.length} clientes`}: ${nombresDe(deEseDia)}.` : `On ${diaNom} ${deEseDia.length === 1 ? "1 client cuts" : `${deEseDia.length} clients cut`}: ${nombresDe(deEseDia)}.`)
        : (es ? `Ningún cliente corta los ${diaNom} según los trabajos del libro.` : `No client cuts on ${diaNom} per the jobs in the book.`) };
    }
    if (toks.includes("clases") || toks.includes("kinds") || toks.includes("types")) {
      const deTemp = L.clientes.filter((c) => c.seasonStart);
      return { familia: "cliente", texto: es
        ? `Entre los activos hay dos clases: ${activos.filter((c) => c.kind === "regular").length} fijos y ${activos.filter((c) => c.kind === "one_time").length} de una vez. Con temporada marcada: ${deTemp.length}${deTemp.length ? ` (${nombresDe(deTemp)})` : ""}.`
        : `Among the active there are two kinds: ${activos.filter((c) => c.kind === "regular").length} regular and ${activos.filter((c) => c.kind === "one_time").length} one-time. With a season marked: ${deTemp.length}${deTemp.length ? ` (${nombresDe(deTemp)})` : ""}.` };
    }
  }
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
  const censo = es
    ? `Tienes ${activos.length} ${activos.length === 1 ? "cliente activo" : "clientes activos"}${partes.length ? `: ${partes.join(", ")}` : ""}.${aparte.length ? ` Aparte: ${aparte.join(" y ")}: no entran en la cuenta de activos.` : ""}`
    : `You have ${activos.length} active ${activos.length === 1 ? "client" : "clients"}${partes.length ? `: ${partes.join(", ")}` : ""}.${aparte.length ? ` Apart: ${aparte.join(" and ")}: they do not enter the active count.` : ""}`;
  // Preguntado por el libro o por el total, el censo abre con los
  // anotados: el total del libro y la cuenta de activos son dos
  // cifras y la respuesta trae las dos. La pregunta de conteo a
  // secas («¿cuántos clientes tengo?») es también de total: sin
  // clase nombrada que la recorte, abre con los anotados
  // (cacería 2, clase 1: respondía «50 activos» a un total de 64).
  if (toks.includes("libro") || toks.includes("book") || toks.includes("total") || toks.includes("cuantos") || toks.includes("cuantas") || hasPhrase(toks, "how many")) {
    return {
      familia: "cliente",
      texto: es
        ? `En el libro hay ${L.clientes.length} ${L.clientes.length === 1 ? "cliente anotado" : "clientes anotados"}. ${censo}`
        : `The book holds ${L.clientes.length} noted ${L.clientes.length === 1 ? "client" : "clients"}. ${censo}`,
    };
  }
  return { familia: "cliente", texto: censo };
}

/** Las altas: quién entró cuándo. La ficha trae su fecha
 *  de alta (createdAt); sin ella en el libro, la pregunta
 *  se declara con su razón, no se cae al censo ni se
 *  secuestra a lo cobrado (cacería 2, clase 1). */
function respAltas(L: Lectura, lang: Lang, toks: string[]): Respuesta | null {
  const es = lang === "es";
  const conAlta = L.clientes.filter((c) => !!c.createdAt);
  const esSuperlativo = toks.includes("viejo") || toks.includes("vieja") || toks.includes("antiguo") || toks.includes("antigua") || toks.includes("oldest");
  const esNuevoSup = toks.includes("newest") || ((toks.includes("nuevo") || toks.includes("nueva")) && (toks.includes("mas") || toks.includes("most")));
  if (conAlta.length === 0) {
    // Sin el dato en el libro, el superlativo conserva la
    // abstención asentada (bancos de fieles, rankings y el
    // sellado L05-12 la fijaron): la puerta solo se abre
    // donde la fecha existe. Las altas de un periodo, que
    // no tenían conducta asentada (caían secuestradas a lo
    // cobrado), sí declaran su falta con su razón.
    if (esSuperlativo || esNuevoSup) return null;
    return { familia: "cliente", texto: es
      ? "El libro no guarda la fecha en que entró cada cliente: sin esa fecha no puedo decirte quién entró en un periodo."
      : "The book does not keep the date each client came in: without that date I cannot tell you who came in during a period." };
  }
  const orden = [...conAlta].sort((a, b) => (a.createdAt! < b.createdAt! ? -1 : 1));
  if (esSuperlativo) {
    const c = orden[0];
    const anioAlta = c.createdAt!.slice(0, 4);
    const conAnio = anioAlta !== L.hoy.slice(0, 4) ? (es ? ` de ${anioAlta}` : `, ${anioAlta}`) : "";
    return { familia: "cliente", texto: es
      ? `Tu cliente más viejo es ${nombreCorto(c)}: entró el ${fecha(c.createdAt!.slice(0, 10), lang)}${conAnio}.`
      : `Your oldest client is ${nombreCorto(c)}: they came in on ${fecha(c.createdAt!.slice(0, 10), lang)}${conAnio}.` };
  }
  // El más nuevo y las cohortes por año (cacería 3,
  // clase 8): el dato existe en el libro y estas
  // formas no tenían brazo ni ruta; «¿quién entró
  // último?» caía secuestrada a lo cobrado.
  const esNuevo = toks.includes("newest") || ((toks.includes("nuevo") || toks.includes("nueva")) && (toks.includes("mas") || toks.includes("most"))) ||
    ((toks.includes("ultimo") || toks.includes("ultima") || toks.includes("last")) && (toks.includes("entro") || toks.includes("entraron") || toks.includes("came")));
  if (esNuevo) {
    const c = orden[orden.length - 1];
    return { familia: "cliente", texto: es
      ? `Tu cliente más nuevo es ${nombreCorto(c)}: entró el ${fecha(c.createdAt!.slice(0, 10), lang)}.`
      : `Your newest client is ${nombreCorto(c)}: they came in on ${fecha(c.createdAt!.slice(0, 10), lang)}.` };
  }
  const anioTok = toks.find((t) => /^(19|20)\d\d$/.test(t));
  const pideCohorte = toks.includes("cuantos") || toks.includes("cuantas") || hasPhrase(toks, "how many") || toks.includes("son");
  if (anioTok && (toks.includes("entraron") || toks.includes("entro") || toks.includes("clientes") || toks.includes("clients") || toks.includes("tengo") || toks.includes("antes") || toks.includes("before"))) {
    const antes = toks.includes("antes") || toks.includes("before");
    const sel = orden.filter((c) => antes ? c.createdAt!.slice(0, 4) < anioTok : c.createdAt!.slice(0, 4) === anioTok);
    const cuando = antes ? (es ? `de antes de ${anioTok}` : `from before ${anioTok}`) : (es ? `en ${anioTok}` : `in ${anioTok}`);
    return { familia: "cliente", texto: sel.length
      ? (es ? `Tienes ${sel.length} ${sel.length === 1 ? "cliente" : "clientes"} ${cuando}${sel.length <= 6 ? `: ${sel.map((c) => nombreCorto(c)).join(", ")}` : ""}.` : `You have ${sel.length} ${sel.length === 1 ? "client" : "clients"} ${cuando}${sel.length <= 6 ? `: ${sel.map((c) => nombreCorto(c)).join(", ")}` : ""}.`)
      : (es ? `No tienes clientes ${cuando} según las fechas de alta del libro.` : `You have no clients ${cuando} per the book's start dates.`) };
  }
  if ((hasPhrase(toks, "ano pasado") || hasPhrase(toks, "last year")) && (toks.includes("entraron") || toks.includes("entro") || pideCohorte)) {
    const y = String(Number(L.hoy.slice(0, 4)) - 1);
    const sel = orden.filter((c) => c.createdAt!.startsWith(y));
    return { familia: "cliente", texto: sel.length
      ? (es ? `Entraron ${sel.length} ${sel.length === 1 ? "cliente" : "clientes"} el año pasado (${y})${sel.length <= 6 ? `: ${sel.map((c) => nombreCorto(c)).join(", ")}` : ""}.` : `${sel.length} ${sel.length === 1 ? "client" : "clients"} came in last year (${y})${sel.length <= 6 ? `: ${sel.map((c) => nombreCorto(c)).join(", ")}` : ""}.`)
      : (es ? `No entró ningún cliente el año pasado (${y}) según las fechas de alta del libro.` : `No client came in last year (${y}) per the book's start dates.`) };
  }
  if (pideCohorte && (hasPhrase(toks, "este ano") || hasPhrase(toks, "this year")) && !toks.includes("entraron") && !toks.includes("entro") && (toks.includes("son") || toks.includes("clientes") || toks.includes("clients"))) {
    const sel = orden.filter((c) => c.createdAt!.startsWith(L.hoy.slice(0, 4)));
    return { familia: "cliente", texto: sel.length
      ? (es ? `Son ${sel.length} los clientes de este año${sel.length <= 6 ? `: ${sel.map((c) => nombreCorto(c)).join(", ")}` : ""}.` : `${sel.length} ${sel.length === 1 ? "client is" : "clients are"} from this year${sel.length <= 6 ? `: ${sel.map((c) => nombreCorto(c)).join(", ")}` : ""}.`)
      : (es ? "No tienes clientes de este año según las fechas de alta del libro." : "You have no clients from this year per the book's start dates.") };
  }
  const ym = L.hoy.slice(0, 7);
  const anio = L.hoy.slice(0, 4);
  const enMes = orden.filter((c) => c.createdAt!.startsWith(ym));
  const enAnio = orden.filter((c) => c.createdAt!.startsWith(anio));
  const pideAnio = toks.includes("ano") || toks.includes("año") || toks.includes("year");
  const sel = pideAnio ? enAnio : enMes;
  const nomV = pideAnio ? (es ? "este año" : "this year") : (es ? "este mes" : "this month");
  return { familia: "cliente", texto: sel.length
    ? (es ? `Entraron ${sel.length} ${sel.length === 1 ? "cliente" : "clientes"} ${nomV}: ${sel.map((c) => nombreCorto(c)).join(", ")}.` : `${sel.length} ${sel.length === 1 ? "client" : "clients"} came in ${nomV}: ${sel.map((c) => nombreCorto(c)).join(", ")}.`)
    : (es ? `No entró ningún cliente ${nomV} según las fechas de alta del libro.` : `No client came in ${nomV} per the book's start dates.`) };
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
  // Preguntado el peor, la respuesta nombra al último de
  // esta misma cuenta: el regular activo con menos valor
  // de 12 meses, con la medida declarada, como el mejor
  // se nombra por la suya.
  if (toks.includes("peor") || toks.includes("worst")) {
    const u = conValor[conValor.length - 1];
    return {
      familia: "fieles",
      texto: es
        ? `Por el valor de sus últimos 12 meses, tu cliente más bajo es ${u.c.name}: ${usd(u.v)} de trabajo en 12 meses. Es la misma cuenta de los mejores, leída desde abajo.`
        : `By the value of their last 12 months, your lowest client is ${u.c.name}: ${usd(u.v)} of work in 12 months. It is the same count as the best, read from the bottom.`,
    };
  }
  // Preguntado por el mes («¿quién me da más al mes?»), la
  // cuenta es la mensual del ritmo, no la de 12 meses: la
  // voz de la calle entra por la misma puerta (cacería
  // extrema, clase I).
  if ((hasPhrase(toks, "al mes") || hasPhrase(toks, "por mes") || hasPhrase(toks, "per month") || toks.includes("mensual") || toks.includes("monthly")) &&
      (toks.includes("mas") || toks.includes("most") || toks.includes("mejor") || toks.includes("best") || toks.includes("da") || toks.includes("deja") || toks.includes("gives") || toks.includes("leaves"))) {
    const conMes = activos(L).filter((c) => c.kind === "regular")
      .map((c) => ({ c, m: porCliente(L, c.id)?.mensual ?? 0 }))
      .filter((x) => x.m > 0)
      .sort((a, b) => b.m - a.m);
    if (conMes.length > 0) {
      const t = conMes[0];
      return { familia: "fieles", texto: es
        ? `Quien más te da al mes es ${t.c.name}: unos ${usd(t.m)} al mes, por su ritmo y su precio.`
        : `The one who gives you the most per month is ${t.c.name}: about ${usd(t.m)} a month, from their rhythm and their price.` };
    }
  }
  // Preguntado en singular («mi mejor cliente», «mi cliente más
  // fiel»), la respuesta nombra solo al primero: la lista entera
  // respondería otra pregunta.
  if ((hasPhrase(toks, "mejor cliente") || hasPhrase(toks, "mejor clienta") || hasPhrase(toks, "best client") || hasPhrase(toks, "best customer") || hasPhrase(toks, "mas fiel") || hasPhrase(toks, "most loyal") || hasPhrase(toks, "most valuable") || hasPhrase(toks, "mas valioso") ||
      ((toks.includes("valor") || toks.includes("value")) && toks.includes("12") && (toks.includes("alto") || toks.includes("alta") || toks.includes("highest") || toks.includes("mayor")))) &&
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
const MES_TOK: Record<string, number> = { enero: 0, febrero: 1, marzo: 2, abril: 3, mayo: 4, junio: 5, julio: 6, agosto: 7, septiembre: 8, setiembre: 8, octubre: 9, noviembre: 10, diciembre: 11, january: 0, february: 1, march: 2, april: 3, may: 4, june: 5, july: 6, august: 7, september: 8, october: 9, november: 10, december: 11, ene: 0, jan: 0, feb: 1, mar: 2, abr: 3, apr: 3, jun: 5, jul: 6, aug: 7, sep: 8, sept: 8, oct: 9, nov: 10, dic: 11, dec: 11 };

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
  // Preguntado qué días NO se trabaja, la respuesta es
  // el complemento: los días sin carga, nombrados (ronda
  // 2, clase A: la negación se servía al revés, con la
  // lista de los días que sí se trabaja).
  if ((toks.includes("dias") || toks.includes("days")) && toks.includes("no") &&
      (toks.includes("trabajo") || toks.includes("trabaja") || toks.includes("trabajas") || toks.includes("work") || toks.includes("works"))) {
    const libresN = [1, 2, 3, 4, 5, 6, 0].filter((d) => (carga.get(d) ?? 0) === 0);
    if (libresN.length === 0) return { familia: "huecos", texto: es ? "No hay día sin trabajo en la agenda de las semanas del libro: los siete días llevan carga." : "There is no work-free day in the book's weeks of schedule: all seven days carry load." };
    const DIAS_PL = ["domingos", "lunes", "martes", "miércoles", "jueves", "viernes", "sábados"];
    const nombresN = libresN.map((d) => (es ? DIAS_PL : DIAS_EN)[d]);
    return { familia: "huecos", texto: es
      ? `No trabajas los ${nombresN.join(", ")}: esos días no llevan trabajos contados en la agenda de las semanas del libro.`
      : `You do not work on ${nombresN.join(", ")}: those days carry no counted jobs in the book's weeks of schedule.` };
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
  // Preguntado por la carga entera, la respuesta lista los días
  // con carga y su conteo: el complemento no se nombra (fallo del
  // sellado de L08: la respuesta lleva lo preguntado).
  if ((toks.includes("carga") || toks.includes("load")) && !toks.includes("cargado") && !toks.includes("cargada")) {
    const conCargaL = [1, 2, 3, 4, 5, 6, 0].filter((d) => (carga.get(d) ?? 0) > 0).map((d) => `${(es ? DIAS_ES : DIAS_EN)[d]} ${carga.get(d)}`);
    return {
      familia: "huecos",
      texto: es
        ? `Tu carga de la semana: ${conCargaL.join(", ")}. Son los trabajos contados en la agenda de las semanas del libro.`
        : `Your load for the week: ${conCargaL.join(", ")}. Those are the counted jobs in the book's weeks of schedule.`,
    };
  }
  // Preguntado por el día más cargado, la respuesta lo nombra con su
  // cifra: la carga sale del mismo conteo de la lectura, no de un aire.
  if (toks.includes("cargado") || toks.includes("cargada") || toks.includes("ocupado") || hasPhrase(toks, "most loaded") || hasPhrase(toks, "busiest") ||
      ((toks.includes("dia") || toks.includes("day")) && (toks.includes("mas") || toks.includes("most")) && (toks.includes("trabajos") || toks.includes("trabajo") || toks.includes("jobs") || toks.includes("work")))) {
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
  for (const [dow] of orden) {
    if ((carga.get(dow) ?? 0) === 0) libres.push((es ? DIAS_ES : DIAS_EN)[dow]);
  }
  if (libres.length === 0) return { familia: "huecos", texto: es ? "Todos los días de la semana llevan carga en la agenda: no hay un día vacío." : "Every weekday carries scheduled work: there is no empty day." };
  // Preguntado el conteo de días libres, la respuesta lo abre.
  // Los días con carga no se nombran: la respuesta lleva lo
  // preguntado, no su complemento (sellado de L08).
  const pideConteoH = toks.includes("cuantos") || toks.includes("cuantas") || hasPhrase(toks, "how many");
  const leadH = pideConteoH
    ? (es ? `Son ${libres.length} los días sin carga: los ${libres.join(", ")}. ` : `There are ${libres.length} days with no load: ${libres.join(", ")}. `)
    : "";
  return {
    familia: "huecos",
    texto: leadH + (es
      ? `Tienes hueco los ${libres.join(", ")}: esos días no llevan ningún trabajo en la agenda de las próximas semanas. El hueco es espacio en la agenda, no una cita: a quién metes lo decides tú.`
      : `You have room on ${libres.join(", ")}: those days carry no work in the coming weeks' schedule. The opening is space in the schedule, not an appointment: who you put there is your call.`),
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
  // Lo puesto de hoy por su suma y por su conteo
  // (cacería 3AT): la lista del día no sumaba, y su
  // conteo caía en el mes. La suma y el conteo
  // salen de los pendientes del día, como los de
  // mañana salen de su brazo.
  {
    const p = L.deHoy.pendientes;
    const nombresP = p.map((j) => `${j.nombre} (${usd(j.monto)})`).join(", ");
    const pideSumaH = toks.includes("cuanto") || toks.includes("cuanta") || toks.includes("total") || toks.includes("suma") || toks.includes("suman") || toks.includes("puesto") || toks.includes("puestos") || toks.includes("booked") || hasPhrase(toks, "how much");
    const pideConteoH = (toks.includes("cuantos") || toks.includes("cuantas") || toks.includes("conteo") || toks.includes("cuenta") || hasPhrase(toks, "how many")) &&
      // La forma con «trabajos» es la lectura
      // asentada del día (HY04 del sellado); el
      // conteo nuevo es el de los cortes.
      (toks.includes("cortes") || toks.includes("corte") || toks.includes("cuts") || toks.includes("cut")) &&
      !toks.includes("hice") && !toks.includes("hiciste") && !toks.includes("hechos") && !toks.includes("hecho");
    if (pideConteoH && !pideSumaH) {
      return { familia: "hoy", texto: p.length
        ? (es ? `Hoy tienes ${p.length} ${p.length === 1 ? "corte agendado" : "cortes agendados"}: ${p.map((j) => j.nombre).join(", ")}.` : `Today you have ${p.length} booked ${p.length === 1 ? "cut" : "cuts"}: ${p.map((j) => j.nombre).join(", ")}.`)
        : (es ? "Hoy no tienes ningún corte agendado." : "Today you have no cut booked.") };
    }
    if (pideSumaH) {
      const suma = p.reduce((s, j) => s + j.monto, 0);
      return { familia: "hoy", texto: p.length
        ? (es ? `Hoy tienes ${usd(suma)} puestos en ${p.length} ${p.length === 1 ? "corte agendado" : "cortes agendados"}: ${nombresP}.` : `Today you have ${usd(suma)} booked in ${p.length} ${p.length === 1 ? "cut" : "cuts"}: ${nombresP}.`)
        : (es ? "Hoy no tienes ningún corte agendado: $0." : "Today you have no cut booked: $0.") };
    }
  }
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
  // Preguntado el crédito en total, la respuesta es la suma de
  // los créditos, sin la cifra del anticipo que los originó: el
  // anticipo se nombra cuando se pregunta por el anticipo
  // (sellado de L09, con PL04 de la Regla en su forma).
  if ((toks.includes("credito") || toks.includes("credit") || hasPhrase(toks, "a favor") || hasPhrase(toks, "in their favor") || hasPhrase(toks, "in his favor") || hasPhrase(toks, "in her favor")) &&
      (toks.includes("cuanto") || toks.includes("cuanta") || toks.includes("cuantos") || hasPhrase(toks, "how much")) &&
      !toks.includes("adelanto") && !toks.includes("adelantos") && !toks.includes("advance") && !toks.includes("prepaid") && !toks.includes("adelantado")) {
    const conCreditoT = L.clientes.filter((c) => c.credit > 0);
    const total = conCreditoT.reduce((t, c) => t + c.credit, 0);
    const pideConteoT = toks.includes("cuantos") || toks.includes("cuantas") || hasPhrase(toks, "how many");
    return { familia: "planes", texto: conCreditoT.length
      ? (es ? `${pideConteoT ? `Tiene crédito ${conCreditoT.length} ${conCreditoT.length === 1 ? "cliente" : "clientes"}: en total, ` : "Tus clientes tienen "}${usd(total)} de crédito a su favor: ${conCreditoT.map((c) => `${nombreCorto(c)}: ${usd(c.credit)}`).join("; ")}. Es trabajo ya pagado por hacer, no deuda tuya.` : `${pideConteoT ? `${conCreditoT.length} ${conCreditoT.length === 1 ? "client holds" : "clients hold"} credit: in total, ` : "Your clients hold "}${usd(total)} of credit in their favor: ${conCreditoT.map((c) => `${nombreCorto(c)}: ${usd(c.credit)}`).join("; ")}. It is work already paid for, still to do, not a debt of yours.`)
      : (es ? "Ningún cliente tiene crédito a su favor." : "No client holds a credit.") };
  }
  const adelantos = L.pagos.filter((p) => p.clase === "prepaid");
  const conCredito = activos(L).filter((c) => c.credit > 0);
  if (adelantos.length === 0 && conCredito.length === 0) {
    return { familia: "planes", texto: es ? "Nadie paga por adelantado en este libro: no hay adelantos ni créditos a favor." : "No one pays in advance in this book: there are no advance payments or credits." };
  }
  // El evento y el estado son dos conjuntos distintos y no
  // se responden el uno por el otro: quién PAGÓ adelantado
  // sale de la lista de pagos, y quién TIENE crédito sale de
  // las fichas. En un libro donde los dos conjuntos no se
  // tocan, responder el evento con el estado nombra a otros
  // (cacería 2, clase 5).
  const esEvento = (toks.includes("pagaron") || toks.includes("pago") || toks.includes("paid")) &&
    (toks.includes("adelantado") || toks.includes("adelantados") || toks.includes("adelanto") || toks.includes("advance") || toks.includes("prepaid") || toks.includes("anticipo"));
  if (esEvento) {
    const vE = ventanaDe2(L, toks) ?? "mes";
    const dowE = dowDe(L.hoy);
    const lunesE = (delta: number) => {
      const d = new Date(L.hoy + "T12:00:00Z");
      d.setUTCDate(d.getUTCDate() - ((dowE + 6) % 7) + delta);
      return d.toISOString().slice(0, 10);
    };
    const rangoE: [string, string] =
      vE === "hoy" ? [L.hoy, L.hoy]
      : vE === "semana" ? [lunesE(0), L.hoy]
      : vE === "pasada" ? [lunesE(-7), lunesE(-1)]
      : vE === "ano" ? [`${L.hoy.slice(0, 5)}01-01`, L.hoy]
      : [`${L.hoy.slice(0, 8)}01`, L.hoy];
    const enV = adelantos.filter((p) => p.fecha >= rangoE[0] && p.fecha <= rangoE[1]);
    const vTxtE = ventanaTxt(vE, lang);
    if (!enV.length) {
      const ultimoAd = [...adelantos].sort((a, b) => (a.fecha < b.fecha ? 1 : -1))[0];
      return { familia: "planes", texto: es
        ? `Nadie te pagó por adelantado ${vTxtE}: no hay pagos adelantados anotados en esa ventana.${ultimoAd ? ` El último anotado es de ${ultimoAd.nombre}: ${usd(ultimoAd.monto)} el ${fecha(ultimoAd.fecha, lang)}.` : ""}`
        : `No one paid you in advance ${vTxtE}: there are no advance payments noted in that window.${ultimoAd ? ` The last one noted is from ${ultimoAd.nombre}: ${usd(ultimoAd.monto)} on ${fecha(ultimoAd.fecha, lang)}.` : ""}` };
    }
    const porNombre = new Map<string, { total: number; pagos: typeof enV }>();
    for (const p of enV) {
      const g = porNombre.get(p.nombre) ?? { total: 0, pagos: [] };
      g.total += p.monto; g.pagos.push(p); porNombre.set(p.nombre, g);
    }
    const sumaE = enV.reduce((s, p) => s + p.monto, 0);
    const lineasE = [...porNombre.entries()].map(([nombre, g]) => {
      const u = g.pagos.length === 1 ? g.pagos[0] : null;
      return es
        ? `${nombre}: ${usd(g.total)}${u ? ` el ${fecha(u.fecha, lang)}` : ` en ${g.pagos.length} pagos`}`
        : `${nombre}: ${usd(g.total)}${u ? ` on ${fecha(u.fecha, lang)}` : ` in ${g.pagos.length} payments`}`;
    }).join("; ");
    const pideSumaE = toks.includes("cuanto") || toks.includes("cuanta") || hasPhrase(toks, "how much");
    const pideConteoE = toks.includes("cuantos") || toks.includes("cuantas") || hasPhrase(toks, "how many");
    return { familia: "planes", texto: es
      ? pideSumaE
        ? `Te pagaron ${usd(sumaE)} por adelantado ${vTxtE}: ${lineasE}.`
        : `${pideConteoE ? `Pagaron por adelantado ${porNombre.size} ${porNombre.size === 1 ? "cliente" : "clientes"} ${vTxtE}: ` : `Pagaron por adelantado ${vTxtE}: `}${lineasE}. Entraron ${usd(sumaE)}.`
      : pideSumaE
        ? `You were paid ${usd(sumaE)} in advance ${vTxtE}: ${lineasE}.`
        : `${pideConteoE ? `${porNombre.size} ${porNombre.size === 1 ? "client" : "clients"} paid in advance ${vTxtE}: ` : `Paid in advance ${vTxtE}: `}${lineasE}. ${usd(sumaE)} came in.` };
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
    ? (es ? `Paga por adelantado ${conCredito.length} ${conCredito.length === 1 ? "cliente" : "clientes"}: ` : `${conCredito.length} ${conCredito.length === 1 ? "client" : "clients pay"} in advance: `)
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
  // Preguntado quién NO tiene temporada, se nombra a los que
  // son de todo el año: el de temporada no entra en esa lista.
  if ((hasPhrase(toks, "no tiene temporada") || hasPhrase(toks, "no tienen temporada") || hasPhrase(toks, "sin temporada") || hasPhrase(toks, "has no season") || hasPhrase(toks, "have no season") || hasPhrase(toks, "not seasonal") || hasPhrase(toks, "no season") || hasPhrase(toks, "todo el ano") || (toks.includes("year") && toks.includes("round"))) &&
      !toks.includes("cuantos") && !toks.includes("cuantas")) {
    const sin = L.clientes.filter((c) => c.isActive && !c.blacklisted && c.kind === "regular" && !(c.seasonStart || c.seasonEnd || c.seasonEvery));
    return { familia: "temporada", texto: sin.length
      ? (es ? `Sin temporada van ${sin.map((c) => nombreCorto(c)).join(", ")}: son de todo el año.` : `With no season: ${sin.map((c) => nombreCorto(c)).join(", ")}: they run all year.`)
      : (es ? "Todos tus regulares son de temporada." : "All your regulars are seasonal.") };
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
  // El regreso de la temporada (cacería 3BT): la
  // ventana es anual, así que su próxima apertura se
  // calcula con año; abrir no es tener el primer corte
  // puesto, y las dos cosas se dicen separadas.
  if (toks.includes("vuelven") || toks.includes("vuelve") || toks.includes("regresan") || toks.includes("regresa") ||
      toks.includes("abre") || toks.includes("abren") || toks.includes("termino") || toks.includes("termina") ||
      toks.includes("return") || toks.includes("returns") || hasPhrase(toks, "open again") || hasPhrase(toks, "opens again") || toks.includes("ended")) {
    const partesR = est.filter((c) => c.seasonStart && c.seasonEnd).map((c) => {
      const hoyMD = L.hoy.slice(5);
      const dentro = c.seasonStart! <= c.seasonEnd!
        ? hoyMD >= c.seasonStart! && hoyMD <= c.seasonEnd!
        : hoyMD >= c.seasonStart! || hoyMD <= c.seasonEnd!;
      const ano = Number(L.hoy.slice(0, 4));
      const candidata = `${ano}-${c.seasonStart}`;
      const apertura = candidata > L.hoy ? candidata : `${ano + 1}-${c.seasonStart}`;
      const cita = c.nextCutDate
        ? (es ? ` Su próximo corte sí está puesto para el ${fecha(c.nextCutDate, lang)} de ${c.nextCutDate.slice(0, 4)}.` : ` Their next cut is booked for ${fecha(c.nextCutDate, lang)}, ${c.nextCutDate.slice(0, 4)}.`)
        : (es ? " Todavía no tiene primer corte puesto: la apertura no es una cita." : " No first cut is booked yet: the opening is not an appointment.");
      return (dentro
        ? (es ? `La temporada de ${c.name} está abierta ahora, del ${fecha(`${ano}-${c.seasonStart}`, lang)} al ${fecha(`${ano}-${c.seasonEnd}`, lang)}${c.seasonEvery ? `, cada ${c.seasonEvery} días` : ""}.` : `${c.name}'s season is open now, from ${fecha(`${ano}-${c.seasonStart}`, lang)} to ${fecha(`${ano}-${c.seasonEnd}`, lang)}${c.seasonEvery ? `, every ${c.seasonEvery} days` : ""}.`)
        : (es ? `La temporada de ${c.name} abre otra vez el ${fecha(apertura, lang)} de ${apertura.slice(0, 4)}${c.seasonEvery ? `, cada ${c.seasonEvery} días en su ventana` : ""}.` : `${c.name}'s season opens again on ${fecha(apertura, lang)}, ${apertura.slice(0, 4)}${c.seasonEvery ? `, every ${c.seasonEvery} days in its window` : ""}.`)) + cita;
    });
    if (partesR.length) return { familia: "temporada", texto: partesR.join(" ") };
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
  // Un mes nombrado que no es el en curso no es de
  // esta familia: sus lecturas son del mes en
  // curso, y servirlas bajo el nombre de otro mes
  // contesta otra pregunta (cacería 3AM: la lista
  // de diciembre salió bajo la pregunta de
  // noviembre). El mes nombrado tiene su
  // maquinaria, que lista, cuenta y suma por mes:
  // se le delega la pregunta entera.
  if (mesNombrado(L, toks) === "otro") {
    const deMes = respTiempoRelativo(L, lang, toks);
    if (deMes) return deMes;
    // Las formas sin verbo de cuenta («¿los extras
    // de noviembre son cuáles?») no pasan las
    // puertas de aquella función; su lectura sale
    // de los hechos de ese mes, en sus tres caras.
    const mesO = mesRelativo(L, lang, toks);
    if (mesO) {
      const delMesO = L.hechos.filter((h) => h.clase === "extra" && h.fecha.slice(0, 7) === mesO.ym);
      const sumaO = delMesO.reduce((t, h) => t + h.monto, 0);
      if (toks.includes("suman") || toks.includes("suma") || toks.includes("total") || hasPhrase(toks, "add up")) {
        return { familia: "extras", texto: es
          ? `En ${mesO.nombre} los extras suman ${usd(sumaO)}: hiciste ${delMesO.length}.`
          : `In ${mesO.nombre} the extras add up to ${usd(sumaO)}: you did ${delMesO.length}.` };
      }
      const listaO = delMesO.map((h) => `${h.nombre} (${usd(h.monto)}, ${es ? "el" : "on"} ${fecha(h.fecha, lang)})`).join("; ");
      return { familia: "extras", texto: delMesO.length
        ? (es ? `En ${mesO.nombre} hiciste ${delMesO.length} extras por ${usd(sumaO)}: ${listaO}.` : `In ${mesO.nombre} you did ${delMesO.length} extras for ${usd(sumaO)}: ${listaO}.`)
        : (es ? `En ${mesO.nombre} no hiciste ningún extra.` : `In ${mesO.nombre} you did no extras.`) };
    }
  }
  // Los pedidos sin nombre («¿quién pidió un extra?»,
  // «¿alguien me pidió un extra?») los responde la familia con
  // su cero asentado, que ya los nombra («nadie pidió uno»,
  // examen E2 y EX03); la declaración de pedidos es solo para
  // el nombrado y vive en su guardia de preguntar (L11).
  // La doctrina de la clase: un extra hecho cuenta como trabajo
  // hecho, igual que un corte.
  if (toks.includes("cuentan") || toks.includes("cuenta") || toks.includes("count")) {
    const sumaEx = L.hechos.filter((h) => h.clase === "extra" && h.fecha.slice(0, 7) === L.hoy.slice(0, 7)).reduce((t, h) => t + h.monto, 0);
    return {
      familia: "extras",
      texto: es
        ? `Sí: un trabajo extra hecho cuenta como trabajo hecho del mes, igual que un corte, y su pago entra en lo cobrado cuando se paga. Esta familia cuenta cuántos extras van en el mes. Este mes los extras suman ${usd(sumaEx)}.`
        : `Yes: an extra job done counts as work done for the month, just like a cut, and its payment enters what was collected when it is paid. This family counts how many extras the month holds. This month extras add up to ${usd(sumaEx)}.`,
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
  // La suma de los extras (cacería 3, clase 9): la
  // pregunta por el dinero de los extras sirve su
  // suma con su conteo, no el conteo solo.
  const pideSumaEx = (toks.includes("cuanto") || toks.includes("suman") || toks.includes("suma") || hasPhrase(toks, "how much") || hasPhrase(toks, "add up")) && !toks.includes("cuantos") && !hasPhrase(toks, "how many");
  if (pideSumaEx) {
    const sumaMesEx = L.hechos.filter((h) => h.clase === "extra" && h.fecha.slice(0, 7) === L.hoy.slice(0, 7)).reduce((t, h) => t + h.monto, 0);
    return { familia: "extras", texto: es
      ? `Este mes los extras suman ${usd(sumaMesEx)}: van ${d.extras} trabajos extra hechos.`
      : `This month the extras add up to ${usd(sumaMesEx)}: ${d.extras} extra jobs completed.` };
  }
  // La lista de los extras del mes (cacería 3AL):
  // preguntados por cuáles son, el conteo solo no
  // basta; la lista sale de los hechos del mes, con
  // su dueño, su monto y su fecha, como la del mes
  // nombrado en su maquinaria.
  const pideListaEx = (toks.includes("cuales") || toks.includes("lista") || toks.includes("list") || toks.includes("salieron") || toks.includes("what") ||
    (toks.includes("que") && (toks.includes("hice") || toks.includes("hiciste") || toks.includes("hay")))) &&
    !toks.includes("cuantos") && !toks.includes("cuantas") && !hasPhrase(toks, "how many");
  if (pideListaEx) {
    const delMesEx = L.hechos.filter((h) => h.clase === "extra" && h.fecha.slice(0, 7) === L.hoy.slice(0, 7) && h.fecha <= L.hoy);
    const sumaListaEx = delMesEx.reduce((t, h) => t + h.monto, 0);
    const listaEx = delMesEx.map((h) => `${h.nombre} (${usd(h.monto)}, ${es ? "el" : "on"} ${fecha(h.fecha, lang)})`).join("; ");
    if (delMesEx.length) {
      return { familia: "extras", texto: es
        ? `Este mes hiciste ${delMesEx.length} extras por ${usd(sumaListaEx)}: ${listaEx}.`
        : `This month you did ${delMesEx.length} extras for ${usd(sumaListaEx)}: ${listaEx}.` };
    }
  }
  return {
    familia: "extras",
    texto: es
      ? `Este mes van ${d.extras} trabajos extra hechos${con.length ? `, y con extras anotados: ${con.map((c) => nombreCorto(c)).join(", ")}` : ""}.`
      : `This month has ${d.extras} extra jobs completed${con.length ? `, and extras noted for: ${con.map((c) => nombreCorto(c)).join(", ")}` : ""}.`,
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
  // Lo personal de un cliente nombrado no es dato del libro: el
  // seguro social, su familia y su estado civil se declaran fuera
  // antes de abrir la ficha, y el medio de pago tampoco se anota.
  if (hasPhrase(toks, "seguro social") || hasPhrase(toks, "social security") || toks.includes("ssn")) {
    return { familia: "desconocido", texto: es ? `El libro no guarda el seguro social de ${n}: de un cliente llevo su trabajo, sus pagos y su contacto, no sus documentos.` : `The book does not keep ${n}'s social security number: for a client I keep their work, their payments and their contact, not their documents.`, ejemplos: EJEMPLOS.slice(0, 4) };
  }
  if (toks.includes("casado") || toks.includes("casada") || toks.includes("married") || toks.includes("esposa") || toks.includes("esposo") || toks.includes("wife") || toks.includes("husband") || toks.includes("hijos") || toks.includes("hijas") || toks.includes("children") || toks.includes("kids")) {
    return { familia: "desconocido", texto: es ? `La familia de ${n} no es un dato del libro: su ficha trae su trabajo, sus pagos y su contacto, no su vida familiar.` : `${n}'s family is not a datum of the book: their file carries their work, their payments and their contact, not their family life.`, ejemplos: EJEMPLOS.slice(0, 4) };
  }
  if (toks.includes("efectivo") || toks.includes("cash") || toks.includes("zelle") || toks.includes("venmo") || (toks.includes("tarjeta") && (toks.includes("paga") || toks.includes("pay") || toks.includes("pays")))) {
    return { familia: "desconocido", texto: es ? `El libro no anota cómo paga ${n}: llevo cuánto pagó y cuándo, no si fue efectivo o tarjeta.` : `The book does not note how ${n} pays: I keep how much they paid and when, not whether it was cash or card.`, ejemplos: EJEMPLOS.slice(0, 4) };
  }
  // El precio de antes se lee de los hechos: cada corte
  // anotado trae lo que costó, así que un cambio de
  // precio dentro de ese alcance sí se puede leer, y
  // su ausencia también se declara (cacería 3, clase
  // 16, adjudicada por el canon: en el libro asentado
  // de la cadena ningún precio cambió dentro de los
  // hechos, y la historia se sirve donde el libro la
  // trae). Sin cortes anotados, la declaración asentada.
  if (toks.includes("cobraba") || toks.includes("charged") || toks.includes("subio") || toks.includes("subida") || toks.includes("subidas") || ((toks.includes("bajo") || toks.includes("bajada") || toks.includes("bajadas")) && (toks.includes("precio") || toks.includes("price") || toks.includes("corte") || toks.includes("cut"))) || hasPhrase(toks, "go up") || hasPhrase(toks, "went up") || hasPhrase(toks, "go down") || hasPhrase(toks, "went down") || ((toks.includes("cambio") || toks.includes("changed")) && (toks.includes("precio") || toks.includes("price"))) || ((hasPhrase(toks, "ano pasado") || hasPhrase(toks, "last year") || hasPhrase(toks, "mes pasado") || hasPhrase(toks, "last month")) && (toks.includes("cobra") || toks.includes("cobro") || toks.includes("charge") || toks.includes("precio") || toks.includes("price") || toks.includes("tenia")))) {
    // La forma anclada en el año pasado queda en su
    // frontera asentada (banco sellado L02-15): ese año
    // cae fuera del alcance de los hechos en todo
    // libro, y su declaración es la de siempre.
    if (hasPhrase(toks, "ano pasado") || hasPhrase(toks, "last year")) {
      return { familia: "desconocido", texto: es ? `El libro trae el precio de hoy de ${n} (${usd(c.pricePerCut)} por corte), no el del año pasado: no guardo el historial de sus precios.` : `The book carries ${n}'s price today (${usd(c.pricePerCut)} per cut), not last year's: I do not keep the history of their prices.`, ejemplos: EJEMPLOS.slice(0, 4) };
    }
    const cortesH = L.hechos.filter((h) => h.nombre === c.name && h.clase === "cut").sort((a, b) => (a.fecha < b.fecha ? -1 : 1));
    if (!cortesH.length) {
      return { familia: "desconocido", texto: es ? `El libro trae el precio de hoy de ${n} (${usd(c.pricePerCut)} por corte), no el del año pasado: no guardo el historial de sus precios.` : `The book carries ${n}'s price today (${usd(c.pricePerCut)} per cut), not last year's: I do not keep the history of their prices.`, ejemplos: EJEMPLOS.slice(0, 4) };
    }
    const primeroH = cortesH[0];
    const ultimoH = cortesH[cortesH.length - 1];
    const cambioH = cortesH.find((h) => h.monto !== primeroH.monto);
    if (!cambioH) {
      return { familia: "precios", texto: es
        ? `En los trabajos anotados, que se remontan al ${fecha(L.hechosDesde, lang)}, cada corte de ${n} costó ${usd(primeroH.monto)}: no hay un cambio de precio anotado en ese alcance. Su precio de hoy es ${usd(c.pricePerCut)} por corte.`
        : `In the noted jobs, which reach back to ${fecha(L.hechosDesde, lang)}, every cut for ${n} cost ${usd(primeroH.monto)}: there is no noted price change in that reach. Their price today is ${usd(c.pricePerCut)} per cut.` };
    }
    const subeH = cambioH.monto > primeroH.monto;
    return { familia: "precios", texto: es
      ? `El corte de ${n} costaba ${usd(primeroH.monto)} (así está anotado el ${fecha(primeroH.fecha, lang)}) y el ${fecha(cambioH.fecha, lang)} ya costó ${usd(cambioH.monto)}: ${subeH ? "subió" : "bajó"} ${usd(Math.abs(cambioH.monto - primeroH.monto))}. Su precio de hoy es ${usd(c.pricePerCut)} por corte.`
      : `${n}'s cut cost ${usd(primeroH.monto)} (so it is noted on ${fecha(primeroH.fecha, lang)}) and on ${fecha(cambioH.fecha, lang)} it already cost ${usd(cambioH.monto)}: it ${subeH ? "went up" : "went down"} ${usd(Math.abs(cambioH.monto - primeroH.monto))}. Their price today is ${usd(c.pricePerCut)} per cut.` };
  }
  // El tiempo transcurrido de un hecho de la ficha («¿cuánto
  // lleva sin pagar?», «¿hace cuánto fue su último corte?»): la
  // cuenta sale de la fecha que la ficha sí trae, hasta hoy.
  const pideTiempo = hasPhrase(toks, "cuanto tiempo") || hasPhrase(toks, "cuanto hace") || hasPhrase(toks, "hace cuanto") || hasPhrase(toks, "ha pasado") || hasPhrase(toks, "han pasado") || hasPhrase(toks, "how long") || hasPhrase(toks, "how much time") || hasPhrase(toks, "has passed") || hasPhrase(toks, "sin cobrar") || hasPhrase(toks, "sin cobrarle");
  // La DURACIÓN del trabajo («¿cuánto tiempo tardo en el
  // corte de Carmen?») no es tiempo transcurrido: cualquier
  // persona de los verbos de duración (tardo, toma, demora,
  // dura, took) saca la pregunta de este brazo y la deja
  // caer en el brazo de la hora medida de abajo (cacería
  // 3H, clase R: se servía la fecha del último corte).
  // «Entre corte y corte» pregunta el ritmo, no el tiempo desde
  // el último: el brazo de transcurrido no lo toca.
  if (pideTiempo && !hasPhrase(toks, "entre corte y corte") && !(toks.includes("between") && (toks.includes("cut") || toks.includes("cuts"))) && !(toks.includes("next") && toks.includes("cut")) && !toks.includes("proximo") && !toks.includes("tarda") && !toks.includes("tardan") && !toks.includes("tardo") && !toks.includes("tardar") && !toks.includes("toma") && !toks.includes("toman") && !toks.includes("tomo") && !toks.includes("tomar") && !toks.includes("demora") && !toks.includes("demoran") && !toks.includes("demoro") && !toks.includes("dura") && !toks.includes("duran") && !toks.includes("durar") && !toks.includes("take") && !toks.includes("takes") && !toks.includes("took")) {
    const hace = (d: number) => es ? (d === 0 ? "hoy" : d === 1 ? "hace 1 día" : `hace ${d} días`) : (d === 0 ? "today" : d === 1 ? "1 day ago" : `${d} days ago`);
    if ((toks.includes("archivada") || toks.includes("archivado") || toks.includes("archived")) && c.deactivatedAt) {
      const f = c.deactivatedAt.slice(0, 10);
      const d = diasEntre(f, L.hoy);
      return { familia: "cliente", texto: es ? `${n} lleva ${d} días archivada: desde el ${fecha(f, lang)}.` : `${n} has been archived for ${d} days: since ${fecha(f, lang)}.` };
    }
    if (toks.includes("adelantado") || toks.includes("anticipo") || toks.includes("prepaid") || toks.includes("advance")) {
      const pre = L.pagos.filter((pg) => pg.clienteId === c.id && pg.clase === "prepaid").sort((a, b) => a.fecha.localeCompare(b.fecha))[0];
      if (pre) return { familia: "planes", texto: es ? `${n} pagó por adelantado ${hace(diasEntre(pre.fecha, L.hoy))}: ${usd(pre.monto)} el ${fecha(pre.fecha, lang)}. Hoy le quedan ${usd(c.credit)} de crédito.` : `${n} paid in advance ${hace(diasEntre(pre.fecha, L.hoy))}: ${usd(pre.monto)} on ${fecha(pre.fecha, lang)}. Today they have ${usd(c.credit)} of credit left.` };
    }
    const pideUltimoPago = (toks.includes("ultimo") || toks.includes("last")) && (toks.includes("pago") || toks.includes("paid") || toks.includes("payment"));
    if (!pideUltimoPago && (toks.includes("pagar") || toks.includes("pagado") || toks.includes("debe") || toks.includes("deuda") || toks.includes("cobrar") || toks.includes("cobrarle") || toks.includes("paid") || toks.includes("paying") || toks.includes("owe") || toks.includes("owes") || toks.includes("owed") || toks.includes("charging") || toks.includes("collecting") || toks.includes("collect")) && c.unpaidSince && (c.balance ?? 0) > 0) {
      const d = diasEntre(c.unpaidSince, L.hoy);
      return { familia: "cliente", texto: es ? `${n} lleva ${d} días sin pagar: te debe ${usd(c.balance)} desde el ${fecha(c.unpaidSince, lang)}.` : `${n} has gone ${d} days without paying: they owe you ${usd(c.balance)} since ${fecha(c.unpaidSince, lang)}.` };
    }
    if (pideUltimoPago && c.lastPaidDate) {
      const ult = L.pagos.filter((pg) => pg.clienteId === c.id).sort((a, b) => b.fecha.localeCompare(a.fecha))[0];
      return { familia: "cliente", texto: es ? `El último pago de ${n} fue ${hace(diasEntre(c.lastPaidDate, L.hoy))}${ult ? `: ${usd(ult.monto)} el ${fecha(ult.fecha, lang)}` : ""}.` : `${n}'s last payment was ${hace(diasEntre(c.lastPaidDate, L.hoy))}${ult ? `: ${usd(ult.monto)} on ${fecha(ult.fecha, lang)}` : ""}.` };
    }
    if ((toks.includes("corte") || toks.includes("viene") || toks.includes("vino") || toks.includes("trabajo") || toks.includes("cut") || toks.includes("come") || toks.includes("came") || toks.includes("visit") || toks.includes("job")) && c.lastCutDate) {
      return { familia: "cliente", texto: es ? `El último corte de ${n} fue ${hace(diasEntre(c.lastCutDate, L.hoy))}: el ${fecha(c.lastCutDate, lang)}.` : `${n}'s last cut was ${hace(diasEntre(c.lastCutDate, L.hoy))}: on ${fecha(c.lastCutDate, lang)}.` };
    }
  }
  // Preguntado su estado, la respuesta lo nombra primero: activa,
  // archivada, vetada o pausada, con su fecha cuando la trae.
  // La pregunta por el adjetivo («¿está pausada?», «¿es de
  // temporada?») es la misma puerta (cacería 3Q, hallazgo 1).
  if (toks.includes("estado") || toks.includes("status") ||
      ((toks.includes("esta") || toks.includes("es") || toks.includes("is")) &&
       (toks.includes("pausada") || toks.includes("pausado") || toks.includes("paused") || toks.includes("vetada") || toks.includes("vetado") || toks.includes("blacklisted") || toks.includes("archivada") || toks.includes("archived") || toks.includes("fija") || toks.includes("fijo") || hasPhrase(toks, "de una vez") || hasPhrase(toks, "one time"))) ||
      ((toks.includes("esta") || toks.includes("es") || toks.includes("is")) && (hasPhrase(toks, "de temporada") || toks.includes("seasonal")) && c.seasonStart == null && !toks.includes("cual") && !toks.includes("verano") && !toks.includes("invierno") && !toks.includes("summer") && !toks.includes("winter"))) {
    if (c.blacklisted) return { familia: "cliente", texto: es ? `${n} está vetado: en lista negra. Su saldo de ${usd(c.balance)} vive solo en su ficha.` : `${n} is blacklisted. Their balance of ${usd(c.balance)} lives only on their file.` };
    if (!c.isActive) {
      const desde = c.deactivatedAt ? fecha(c.deactivatedAt.slice(0, 10), lang) : null;
      return { familia: "cliente", texto: es ? `${n} está archivada${desde ? ` desde el ${desde}` : ""}: ya no es tu clienta.` : `${n} is archived${desde ? ` since ${desde}` : ""}: they are no longer your client.` };
    }
    if ((hasPhrase(toks, "de temporada") || toks.includes("seasonal")) && c.seasonStart == null) return { familia: "cliente", texto: es ? `No: ${n} no es de temporada; es una clienta fija, de todo el año.` : `No: ${n} is not seasonal; they are a year-round client.` };
    if (hasPhrase(toks, "de una vez") || hasPhrase(toks, "one time")) return { familia: "cliente", texto: c.kind === "one_time"
      ? (es ? `Sí: ${n} es de una vez: fue un trabajo único, sin ritmo.` : `Yes: ${n} is one-time: it was a single job, with no rhythm.`)
      : (es ? `No: ${n} no es de una vez; es una clienta fija, con su ritmo.` : `No: ${n} is not one-time; they are a regular client, on a rhythm.`) };
    if (toks.includes("fija") || toks.includes("fijo") || toks.includes("regular") || hasPhrase(toks, "year-round") || hasPhrase(toks, "year round")) return { familia: "cliente", texto: c.kind === "one_time"
      ? (es ? `No: ${n} no es fija; fue un trabajo de una vez.` : `No: ${n} is not a regular; theirs was a one-time job.`)
      : c.seasonStart != null
        ? (es ? `No: ${n} no es fija de todo el año; es de temporada.` : `No: ${n} is not year-round; they are seasonal.`)
        : (es ? `Sí: ${n} es una clienta fija, de todo el año${c.frequencyDays ? `, cada ${c.frequencyDays} días` : ""}.` : `Yes: ${n} is a year-round regular${c.frequencyDays ? `, every ${c.frequencyDays} days` : ""}.`) };
    if (c.servicePaused) return { familia: "cliente", texto: es ? `${n} está pausada: su servicio está en pausa.` : `${n} is paused: their service is on pause.` };
    return { familia: "cliente", texto: es ? `${n} está activa y con su ritmo: ${usd(c.pricePerCut)} por corte${c.balance > 0 ? ` y te debe ${usd(c.balance)}` : ", sin deuda"}.` : `${n} is active and on their rhythm: ${usd(c.pricePerCut)} per cut${c.balance > 0 ? ` and owes you ${usd(c.balance)}` : ", with no debt"}.` };
  }
  // Preguntado si SIGUE siendo cliente o si está archivada, la
  // respuesta nombra su estado primero: una ficha archivada que se
  // abre como si nada escondería lo principal.
  if ((toks.includes("sigue") || toks.includes("still") || toks.includes("todavia") || toks.includes("archivada") || toks.includes("archived") || toks.includes("activa") || toks.includes("active")) &&
      (toks.includes("clienta") || toks.includes("cliente") || toks.includes("client") || toks.includes("activa") || toks.includes("active") || toks.includes("archivada") || toks.includes("archived") || toks.includes("sigue") || toks.includes("still")) &&
      !(anyGate(toks, GATES.temporada) && c.seasonStart != null) &&
      !hasPhrase(toks, "how long") && !hasPhrase(toks, "cuanto tiempo") && !hasPhrase(toks, "cuanto hace") && !hasPhrase(toks, "hace cuanto")) {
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
    // El estado preguntado se responde, no el genérico:
    // una pausada a la que se le dice que sigue activa es
    // una contradicción dentro de una sola respuesta
    // (cacería 3Q, hallazgo 1).
    if (toks.includes("pausada") || toks.includes("pausado") || toks.includes("pausa") || toks.includes("paused") || toks.includes("pause")) {
      return { familia: "cliente", texto: c.servicePaused
        ? (es ? `Sí: ${n} sigue pausada: su servicio está en pausa.` : `Yes: ${n} is still paused: their service is on pause.`)
        : (es ? `No: ${n} no está pausada; está activa y con su ritmo.` : `No: ${n} is not paused; they are active and on their rhythm.`) };
    }
    if (hasPhrase(toks, "de una vez") || hasPhrase(toks, "one time") || hasPhrase(toks, "one-time") || toks.includes("unico") || toks.includes("unica")) {
      return { familia: "cliente", texto: c.kind === "one_time"
        ? (es ? `Sí: ${n} es de una vez: fue un trabajo único, sin ritmo.` : `Yes: ${n} is one-time: it was a single job, with no rhythm.`)
        : (es ? `No: ${n} no es de una vez; es una clienta fija, con su ritmo.` : `No: ${n} is not one-time; they are a regular client, on a rhythm.`) };
    }
    if (c.servicePaused) {
      return { familia: "cliente", texto: es
        ? `No del todo: ${n} sigue en el libro, pero su servicio está en pausa, así que no está activa en la agenda. Te debe ${usd(c.balance ?? 0)}.`
        : `Not quite: ${n} is still in the book, but their service is paused, so they are not active in the schedule. They owe you ${usd(c.balance ?? 0)}.` };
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
  // La antigüedad del cliente nombrado (cacería 3,
  // clase 8): cuándo entró y cuánto lleva, desde su
  // fecha de alta; sin la fecha en el libro, la falta
  // se declara en vez de volcar la ficha.
  if ((toks.includes("cuando") && toks.includes("entro")) || hasPhrase(toks, "desde cuando") || hasPhrase(toks, "cuanto tiempo lleva") || hasPhrase(toks, "how long has") || hasPhrase(toks, "how long have") || (toks.includes("cuando") && toks.includes("empezo"))) {
    if (!c.createdAt) return { familia: "desconocido", texto: es
      ? `De ${n} el libro no guarda la fecha en que entró: sin esa fecha no puedo decirte su antigüedad.`
      : `For ${n} the book does not keep the date they came in: without that date I cannot tell you their tenure.`, ejemplos: EJEMPLOS.slice(0, 4) };
    const alta = c.createdAt.slice(0, 10);
    const meses = Math.max(0, (Number(L.hoy.slice(0, 4)) - Number(alta.slice(0, 4))) * 12 + (Number(L.hoy.slice(5, 7)) - Number(alta.slice(5, 7))));
    const lleva = meses >= 24 ? (es ? `${Math.floor(meses / 12)} años` : `${Math.floor(meses / 12)} years`) : meses >= 1 ? (es ? `${meses} ${meses === 1 ? "mes" : "meses"}` : `${meses} ${meses === 1 ? "month" : "months"}`) : (es ? "menos de un mes" : "under a month");
    return { familia: "cliente", texto: es
      ? `${n} entró el ${fecha(alta, lang)}: lleva ${lleva} como cliente.`
      : `${n} came in on ${fecha(alta, lang)}: they have been a client for ${lleva}.` };
  }
  // Las preguntas de veredicto sobre el cliente reciben el
  // veredicto, no la tarjeta de cuatro datos (cacería 2,
  // clase 6, la ficha volcada): si está al día, cuántas
  // veces se le cortó en lo anotado, si dejó propina, y si
  // ha pagado siempre.
  if (hasPhrase(toks, "al dia") || hasPhrase(toks, "al corriente") || hasPhrase(toks, "up to date")) {
    if ((c.balance ?? 0) > 0) {
      const avisoV = c.blacklisted ? (es ? " Está en lista negra: su saldo vive solo en su ficha." : " They are blacklisted: their balance lives only on their file.") : !c.isActive ? (es ? " Su ficha está archivada: esta deuda se declara aparte." : " Their file is archived: this debt is declared apart.") : "";
      return { familia: "cliente", texto: (es ? `No: ${n} no está al día. Debe ${usd(c.balance)}${c.unpaidSince ? ` desde el ${fecha(c.unpaidSince, lang)}` : ""}${c.unpaidJobs ? `, con ${c.unpaidJobs} ${c.unpaidJobs === 1 ? "trabajo" : "trabajos"} sin pagar` : ""}.` : `No: ${n} is not up to date. They owe ${usd(c.balance)}${c.unpaidSince ? ` since ${fecha(c.unpaidSince, lang)}` : ""}${c.unpaidJobs ? `, with ${c.unpaidJobs} unpaid ${c.unpaidJobs === 1 ? "job" : "jobs"}` : ""}.`) + avisoV };
    }
    return { familia: "cliente", texto: es ? `Sí: ${n} está al día: no debe nada${c.credit > 0 ? ` y tiene ${usd(c.credit)} de crédito a su favor` : ""}.` : `Yes: ${n} is up to date: they owe nothing${c.credit > 0 ? ` and hold ${usd(c.credit)} of credit` : ""}.` };
  }
  if ((hasPhrase(toks, "cuantas veces") || hasPhrase(toks, "how many times")) &&
      (toks.includes("corte") || toks.includes("cortaste") || toks.includes("cortado") || toks.includes("cut"))) {
    const suyosH = L.hechos.filter((h) => h.nombre === c.name);
    return { familia: "cliente", texto: suyosH.length
      ? (es ? `A ${n} le cortaste ${suyosH.length} ${suyosH.length === 1 ? "vez" : "veces"} en los trabajos anotados, que llegan hasta el ${fecha(L.hechosDesde, lang)}.` : `You cut ${n} ${suyosH.length} ${suyosH.length === 1 ? "time" : "times"} in the jobs on record, which reach back to ${fecha(L.hechosDesde, lang)}.`)
      : (es ? `En los trabajos anotados, que llegan hasta el ${fecha(L.hechosDesde, lang)}, no hay cortes de ${n}.` : `In the jobs on record, which reach back to ${fecha(L.hechosDesde, lang)}, there are no cuts of ${n}.`) };
  }
  if (toks.includes("propina") || toks.includes("propinas") || toks.includes("tip") || toks.includes("tips") || toks.includes("tipped")) {
    const conProp = L.pagos.filter((x) => x.clienteId === c.id && (x.propina ?? 0) > 0);
    if (!conProp.length) return { familia: "cliente", texto: es ? `En los pagos anotados, ${n} no te ha dejado propina.` : `In the payments on record, ${n} has not left you a tip.` };
    const totalP = conProp.reduce((t, x) => t + (x.propina ?? 0), 0);
    const mayorP = [...conProp].sort((a, b) => (b.propina ?? 0) - (a.propina ?? 0))[0];
    return { familia: "cliente", texto: es ? `Sí: ${n} te ha dejado propina: ${usd(totalP)} en total en ${conProp.length} ${conProp.length === 1 ? "pago" : "pagos"}; la mayor, ${usd(mayorP.propina ?? 0)} el ${fecha(mayorP.fecha, lang)}.` : `Yes: ${n} has left you tips: ${usd(totalP)} in total across ${conProp.length} ${conProp.length === 1 ? "payment" : "payments"}; the largest, ${usd(mayorP.propina ?? 0)} on ${fecha(mayorP.fecha, lang)}.` };
  }
  if (hasPhrase(toks, "pagado siempre") || hasPhrase(toks, "always paid") || (toks.includes("siempre") && (toks.includes("pagado") || toks.includes("paga"))) || (toks.includes("always") && toks.includes("paid"))) {
    const suyosP = L.pagos.filter((x) => x.clienteId === c.id && (x.clase === "paid" || x.clase === "prepaid")).sort((a, b) => (a.fecha < b.fecha ? 1 : -1));
    const ultimoTxt = suyosP.length ? (es ? ` Su pago más reciente es de ${usd(suyosP[0].monto)} el ${fecha(suyosP[0].fecha, lang)}.` : ` Their most recent payment is ${usd(suyosP[0].monto)} on ${fecha(suyosP[0].fecha, lang)}.`) : (es ? " No hay pagos suyos anotados." : " There are no payments of theirs on record.");
    if ((c.balance ?? 0) > 0 || (c.unpaidJobs ?? 0) > 0) {
      return { familia: "cliente", texto: (es ? `No siempre: ${n} tiene ${c.unpaidJobs ?? 0} ${(c.unpaidJobs ?? 0) === 1 ? "trabajo" : "trabajos"} sin pagar y debe ${usd(c.balance ?? 0)}${c.unpaidSince ? ` desde el ${fecha(c.unpaidSince, lang)}` : ""}.` : `Not always: ${n} has ${c.unpaidJobs ?? 0} unpaid ${(c.unpaidJobs ?? 0) === 1 ? "job" : "jobs"} and owes ${usd(c.balance ?? 0)}${c.unpaidSince ? ` since ${fecha(c.unpaidSince, lang)}` : ""}.`) + ultimoTxt };
    }
    return { familia: "cliente", texto: (es ? `Sí: ${n} no tiene trabajos sin pagar anotados.` : `Yes: ${n} has no unpaid jobs on record.`) + ultimoTxt };
  }
  // El contraste hecho contra pagado (cacería 3,
  // clase 5): las dos cuentas del mismo cliente en la
  // misma respuesta, sobre el mismo alcance (el de
  // los hechos anotados, declarado), con su
  // diferencia. Sin este brazo la forma caía en un
  // pago suelto o en la línea de la ficha.
  const marcaHechoC = toks.includes("hice") || toks.includes("hecho") || toks.includes("hiciste") || toks.includes("trabajo") || toks.includes("done") || toks.includes("work");
  const marcaPagoC = toks.includes("pago") || toks.includes("pagado") || toks.includes("paga") || toks.includes("pagaron") || toks.includes("paid") || toks.includes("pays") || toks.includes("pay");
  const pideContraste = (marcaHechoC && marcaPagoC &&
    (toks.includes("contra") || toks.includes("against") || toks.includes("versus") ||
     (toks.includes("cuanto") || toks.includes("cuanta") || hasPhrase(toks, "how much")) ||
     toks.includes("todo") || toks.includes("all"))) ||
    hasPhrase(toks, "como va la cuenta") || hasPhrase(toks, "how is the account") ||
    hasPhrase(toks, "como va su cuenta") || hasPhrase(toks, "how is their account");
  if (pideContraste) {
    // El hecho va en su alcance (los trabajos
    // anotados) y el pagado en el suyo (los pagos del
    // año, como lo cuenta el brazo de lo dado): la
    // pregunta es por el cliente, no por una ventana,
    // y ningún pago real queda fuera (disputa de la
    // 3F, fallada por el canon el 2026-12-07). Los dos
    // alcances se declaran por separado.
    const hechoC = L.hechos.filter((h) => h.nombre === c.name).reduce((t, h) => t + h.monto, 0);
    const dadoC = L.pagos.filter((x) => x.clienteId === c.id && (x.clase === "paid" || x.clase === "prepaid")).reduce((t, x) => t + x.monto, 0);
    const alcanceH = es ? `en los trabajos anotados, que se remontan al ${fecha(L.hechosDesde, lang)}` : `in the jobs on record, which go back to ${fecha(L.hechosDesde, lang)}`;
    const alcanceP = es ? "en el año" : "this year";
    if (hechoC === 0 && dadoC === 0) return { familia: "cliente", texto: es
      ? `Con ${n} las dos cuentas están vacías: no hay trabajos suyos ${alcanceH} ni pagos suyos ${alcanceP}.`
      : `With ${n} both accounts are empty: there is no work of theirs ${alcanceH} and no payments from them ${alcanceP}.` };
    const dif = hechoC - dadoC;
    const cola = dif > 0
      ? (es ? ` De esas dos cuentas, lo hecho en su alcance pasa de lo pagado del año por ${usd(dif)}.` : ` Of those two accounts, the work done within its reach stands ${usd(dif)} above the year's payments.`)
      : dif < 0
        ? (es ? ` De esas dos cuentas, lo pagado del año pasa de lo hecho en su alcance por ${usd(-dif)}.` : ` Of those two accounts, the year's payments stand ${usd(-dif)} above the work done within its reach.`)
        : (es ? " De esas dos cuentas van parejos: lo pagado del año cubre lo hecho en su alcance." : " Of those two accounts they are even: the year's payments cover the work done within its reach.");
    return { familia: "cliente", texto: es
      ? `A ${n} le hiciste ${usd(hechoC)} ${alcanceH} y te pagó ${usd(dadoC)} ${alcanceP}.${cola}`
      : `For ${n} you did ${usd(hechoC)} of work ${alcanceH} and they paid you ${usd(dadoC)} ${alcanceP}.${cola}` };
  }
  // Lo dado no es lo hecho (cacería 2, clase 12):
  // «¿cuánto me ha dado en el año?» se suma del libro
  // de pagos, no del trabajo hecho, y las dos cuentas
  // se nombran para que no se confundan. El mes tiene
  // su brazo asentado y no se toca.
  if ((toks.includes("cuanto") || toks.includes("cuanta") || hasPhrase(toks, "how much")) &&
      (toks.includes("dado") || toks.includes("dio") || hasPhrase(toks, "ha dado") || toks.includes("given") || toks.includes("gave") || toks.includes("pagado") || toks.includes("paid")) &&
      !toks.includes("trabajo") && !toks.includes("work") &&
      ventanaDe2(L, toks) !== "mes") {
    const vD = ventanaDe2(L, toks);
    let suyos = L.pagos.filter((x) => x.clienteId === c.id && (x.clase === "paid" || x.clase === "prepaid"));
    if (vD === "semana") {
      const lunes = lunesDeISO(L.hoy);
      const domingo = menosDiasISO(lunes, -6);
      suyos = suyos.filter((x) => x.fecha >= lunes && x.fecha <= domingo);
    }
    const sumaD = suyos.reduce((t, x) => t + x.monto, 0);
    const hechoTxt = p && p.valor12 > 0 ? (es ? ` El trabajo hecho para ${n} suma ${usd(p.valor12)} en 12 meses: lo dado y lo hecho son cuentas distintas.` : ` The work done for ${n} adds up to ${usd(p.valor12)} over 12 months: what was given and what was done are different accounts.`) : "";
    const vTxtD = vD === "semana" ? (es ? "esta semana" : "this week") : (es ? "en el año" : "this year");
    if (!suyos.length) return { familia: "cliente", texto: (es ? `${n} no te ha dado nada ${vTxtD}: no hay pagos suyos en el libro.` : `${n} has given you nothing ${vTxtD}: there are no payments of theirs in the book.`) + hechoTxt };
    const reciente = [...suyos].sort((a, b) => (a.fecha < b.fecha ? 1 : -1))[0];
    return { familia: "cliente", texto: (es
      ? `${n} te ha dado ${usd(sumaD)} ${vTxtD}, en ${suyos.length} ${suyos.length === 1 ? "pago" : "pagos"}; el más reciente, ${usd(reciente.monto)} el ${fecha(reciente.fecha, lang)}.`
      : `${n} has given you ${usd(sumaD)} ${vTxtD}, across ${suyos.length} ${suyos.length === 1 ? "payment" : "payments"}; the most recent, ${usd(reciente.monto)} on ${fecha(reciente.fecha, lang)}.`) + hechoTxt };
  }
  // El primer pago es el otro extremo de la lista: el más antiguo
  // anotado, no el más reciente.
  if (hasPhrase(toks, "primer pago") || hasPhrase(toks, "first payment") || hasPhrase(toks, "primera vez que pago") || hasPhrase(toks, "first time they paid")) {
    const suyos = L.pagos.filter((x) => x.clienteId === c.id && (x.clase === "paid" || x.clase === "prepaid")).sort((a, b) => a.fecha.localeCompare(b.fecha));
    if (suyos.length === 0) return { familia: "cliente", texto: es ? `${n} no te ha pagado nunca: no hay un solo pago suyo en el libro.` : `${n} has never paid you: there is not a single payment of theirs in the book.` };
    const primero = suyos[0];
    return { familia: "cliente", texto: es ? `El primer pago anotado de ${n} es de ${usd(primero.monto)} el ${fecha(primero.fecha, lang)}.` : `${n}'s first noted payment is ${usd(primero.monto)} on ${fecha(primero.fecha, lang)}.` };
  }
  if ((toks.includes("pago") || toks.includes("pagado") || toks.includes("paid") || toks.includes("pay") || hasPhrase(toks, "ha pagado") || hasPhrase(toks, "has paid") || hasPhrase(toks, "ultimo pago") || hasPhrase(toks, "last payment") || hasPhrase(toks, "pago mas reciente") || hasPhrase(toks, "most recent payment")) &&
      !hasPhrase(toks, "per cut") && !hasPhrase(toks, "por corte") && !toks.includes("price") && !toks.includes("precio") && !toks.includes("hora") && !toks.includes("hour") &&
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
  // El primer corte de un cliente: si nunca se le ha
  // cortado, su primer corte ES el próximo agendado y se
  // nombra con su fecha; si ya vino, el libro trae su
  // primer trabajo anotado. Sin este brazo, la pregunta
  // caía en el resumen de la ficha, que no trae la fecha.
  const pidePrimero = ((toks.includes("primer") || toks.includes("primero") || toks.includes("primera") || toks.includes("first")) && (toks.includes("corte") || toks.includes("cut") || toks.includes("trabajo") || toks.includes("job"))) || toks.includes("empieza") || toks.includes("empiece") || toks.includes("start") || toks.includes("starts");
  if (pidePrimero && !toks.includes("temporada") && !toks.includes("season") &&
      !hasPhrase(toks, "with me") && !toks.includes("conmigo") && !hasPhrase(toks, "as a client") && !hasPhrase(toks, "como cliente")) {
    if (!c.lastCutDate) {
      if (!c.nextCutDate) return { familia: "cliente", texto: es ? `En el libro no hay un primer corte anotado de ${n}: no trae fecha agendada.` : `The book holds no first cut noted for ${n}: they carry no booked date.` };
      const faltan = diasEntre(L.hoy, c.nextCutDate);
      return { familia: "cliente", texto: es
        ? `El primer corte de ${n} es el ${DIAS_ES[dowDe(c.nextCutDate)]} ${fecha(c.nextCutDate, lang)}${faltan > 0 ? ` (faltan ${faltan} días)` : faltan === 0 ? " (es hoy)" : ""}, por ${usd(c.pricePerCut)}.`
        : `${n}'s first cut is on ${DIAS_EN[dowDe(c.nextCutDate)]}, ${fecha(c.nextCutDate, lang)}${faltan > 0 ? ` (${faltan} ${faltan === 1 ? "day" : "days"} away)` : faltan === 0 ? " (that is today)" : ""}, for ${usd(c.pricePerCut)}.` };
    }
    if (p?.primerHecho) return { familia: "cliente", texto: es ? `El primer corte anotado de ${n} es del ${fecha(p.primerHecho, lang)}.` : `${n}'s first noted cut is from ${fecha(p.primerHecho, lang)}.` };
    return { familia: "cliente", texto: es ? `El libro no trae la fecha del primer corte de ${n}: su último corte fue el ${fecha(c.lastCutDate, lang)}.` : `The book does not carry the date of ${n}'s first cut: their last cut was on ${fecha(c.lastCutDate, lang)}.` };
  }
  if ((hasPhrase(toks, "proximo corte") || hasPhrase(toks, "next cut") || hasPhrase(toks, "cuando viene") || hasPhrase(toks, "cuando le toca") || hasPhrase(toks, "when is the next") || hasPhrase(toks, "en cuantos dias") || hasPhrase(toks, "in how many days") || hasPhrase(toks, "how long until") || hasPhrase(toks, "que dia") || hasPhrase(toks, "what day") || hasPhrase(toks, "due again") || hasPhrase(toks, "due next") || (toks.includes("due") && toks.includes("when")) || (hasPhrase(toks, "when does") && toks.includes("next"))) && !toks.includes("season") && !toks.includes("temporada")) {
    if (!c.nextCutDate) return { familia: "cliente", texto: es ? `En el libro no hay un próximo corte anotado de ${n}.` : `The book holds no next cut noted for ${n}.` };
    const faltan = diasEntre(L.hoy, c.nextCutDate);
    return { familia: "cliente", texto: es
      ? `El próximo corte de ${n} es el ${DIAS_ES[dowDe(c.nextCutDate)]} ${fecha(c.nextCutDate, lang)}${faltan > 0 ? ` (faltan ${faltan} ${faltan === 1 ? "día" : "días"})` : faltan === 0 ? " (es hoy)" : ""}, por ${usd(c.pricePerCut)}.`
      : `${n}'s next cut is on ${DIAS_EN[dowDe(c.nextCutDate)]}, ${fecha(c.nextCutDate, lang)}${faltan > 0 ? ` (${faltan} ${faltan === 1 ? "day" : "days"} away)` : faltan === 0 ? " (that is today)" : ""}, for ${usd(c.pricePerCut)}.` };
  }
  // La duración del corte de AYER, preguntada por su duración:
  // la misma declaración del brazo de abajo (la duración de un
  // trabajo concreto no se guarda; lo medido es la mediana).
  if ((toks.includes("ayer") || toks.includes("yesterday")) &&
      (toks.includes("tarde") || toks.includes("tardo") || toks.includes("tarda") || toks.includes("duro") || hasPhrase(toks, "how long") || toks.includes("took") || toks.includes("long") || toks.includes("take"))) {
    return { familia: "cliente", texto: p?.minutos != null
      ? (es ? `La duración de ese corte en concreto no se guarda: lo que se mide de ${n} es su mediana, unos ${p.minutos} minutos por visita.` : `The length of that specific cut is not kept: what is measured for ${n} is their median, about ${p.minutos} minutes per visit.`)
      : (es ? `La duración de ese corte en concreto no se guarda, y de ${n} no hay visitas con el tiempo medido.` : `The length of that specific cut is not kept, and ${n} has no time-measured visits.`) };
  }
  // El corte de un mes nombrado o de una fecha: su precio
  // se lee del trabajo anotado de ese mes, no de la ficha
  // (cacería 3Q hallazgo 2, caído otra vez en la 3R: el
  // corte de Rosa Luna del 3 de noviembre costó $50 en su
  // hecho y la ficha servía $100).
  {
    const mesTokQ = toks.find((t) => MES_TOK[t] !== undefined);
    const pideCorteFecha = mesTokQ !== undefined && (toks.includes("corte") || toks.includes("cut")) &&
      (toks.includes("cuanto") || toks.includes("cuanta") || toks.includes("costo") || toks.includes("cost") || toks.includes("salio") || hasPhrase(toks, "how much")) &&
      !hasPhrase(toks, "ultimo corte") && !hasPhrase(toks, "last cut");
    if (pideCorteFecha) {
      const mesQ = MES_TOK[mesTokQ as string];
      const hoyY = parseInt(L.hoy.slice(0, 4), 10);
      let mejorY = hoyY - 1, mejorD = Infinity;
      for (const y of [hoyY - 1, hoyY, hoyY + 1]) {
        const ini = new Date(Date.UTC(y, mesQ, 1)).getTime();
        const fin = new Date(Date.UTC(y, mesQ + 1, 1)).getTime();
        const hoyT = new Date(L.hoy + "T12:00:00Z").getTime();
        const d = hoyT >= ini && hoyT < fin ? 0 : hoyT < ini ? ini - hoyT : hoyT - fin;
        if (d < mejorD) { mejorD = d; mejorY = y; }
      }
      const diaTok = toks.map((t) => parseInt(t, 10)).find((v) => Number.isInteger(v) && v >= 1 && v <= 31 && String(v).length <= 2);
      const cortesMes = L.hechos.filter((h) => h.nombre === c.name && h.clase === "cut" && parseInt(h.fecha.slice(0, 4), 10) === mejorY && parseInt(h.fecha.slice(5, 7), 10) - 1 === mesQ && (diaTok === undefined || parseInt(h.fecha.slice(8, 10), 10) === diaTok)).sort((a, b) => a.fecha.localeCompare(b.fecha));
      const nomMesQ = es ? MESES_ES[mesQ] : MESES_EN[mesQ];
      if (cortesMes.length === 0) return { familia: "cliente", texto: es ? `En ${nomMesQ} de ${mejorY} no hay un corte anotado de ${n} en el alcance de los trabajos, que se remontan al ${fecha(L.hechosDesde, lang)}.` : `In ${nomMesQ} ${mejorY} there is no noted cut for ${n} in the reach of the jobs, which go back to ${fecha(L.hechosDesde, lang)}.` };
      if (cortesMes.length === 1) return { familia: "cliente", texto: es ? `El corte de ${n} del ${fecha(cortesMes[0].fecha, lang)} costó ${usd(cortesMes[0].monto)}.` : `${n}'s cut on ${fecha(cortesMes[0].fecha, lang)} cost ${usd(cortesMes[0].monto)}.` };
      const sumaCortes = cortesMes.reduce((s, h) => s + h.monto, 0);
      return { familia: "cliente", texto: es ? `En ${nomMesQ} de ${mejorY}, ${n} tiene ${cortesMes.length} cortes anotados: ${cortesMes.map((h) => `${usd(h.monto)} el ${fecha(h.fecha, lang)}`).join(", ")}; en total ${usd(sumaCortes)}.` : `In ${nomMesQ} ${mejorY}, ${n} has ${cortesMes.length} noted cuts: ${cortesMes.map((h) => `${usd(h.monto)} on ${fecha(h.fecha, lang)}`).join(", ")}; ${usd(sumaCortes)} in total.` };
    }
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
    // El último corte se lee de los trabajos anotados
    // cuando los hay: su fecha y su monto son los del
    // hecho (la ficha sola negaba el corte registrado
    // de Mario Soto, que sí está en el libro).
    const cortesH2 = L.hechos.filter((h) => h.nombre === c.name && h.clase === "cut").sort((a, b) => a.fecha.localeCompare(b.fecha));
    const pagado = c.balance <= 0
      ? (es ? " Está pagado." : " It is paid.")
      : (es ? ` De su cuenta quedan ${usd(c.balance)} sin pagar.` : ` ${usd(c.balance)} of their account remains unpaid.`);
    if (cortesH2.length > 0) {
      const ultH = cortesH2[cortesH2.length - 1];
      return { familia: "cliente", texto: (es ? `El último corte de ${n} fue el ${fecha(ultH.fecha, lang)}, por ${usd(ultH.monto)}.` : `${n}'s last cut was on ${fecha(ultH.fecha, lang)}, for ${usd(ultH.monto)}.`) + pagado };
    }
    if (!c.lastCutDate) return { familia: "cliente", texto: es ? `En el libro no hay un corte registrado de ${n}.` : `The book holds no recorded cut for ${n}.` };
    return { familia: "cliente", texto: (es ? `El último corte de ${n} fue el ${fecha(c.lastCutDate, lang)}, por ${usd(c.pricePerCut)}.` : `${n}'s last cut was on ${fecha(c.lastCutDate, lang)}, for ${usd(c.pricePerCut)}.`) + pagado };
  }
  // El mes normal de un cliente nombrado: su ritmo por su precio,
  // nombrado como mes normal, nunca como promesa.
  if ((hasPhrase(toks, "al mes") || hasPhrase(toks, "por mes") || toks.includes("mensual") || hasPhrase(toks, "per month") || hasPhrase(toks, "a month") || toks.includes("monthly")) &&
      !toks.includes("debe") && !toks.includes("owes") && !toks.includes("owe")) {
    const m = p?.mensual ?? 0;
    if (m <= 0) return { familia: "cliente", texto: es ? `${n} no trae un mes normal que contar: no viene con ritmo.` : `${n} has no normal month to count: they do not come on a rhythm.` };
    return { familia: "cliente", texto: es
      ? `${n} te deja unos ${usd(m)} en un mes normal: su ritmo trae ${p?.visitasMes} visitas a ${usd(c.pricePerCut)} por corte. Es la cuenta de su ritmo, no una promesa.`
      : `${n} leaves you about ${usd(m)} in a normal month: their rhythm brings ${p?.visitasMes} visits at ${usd(c.pricePerCut)} per cut. It is the count of their rhythm, not a promise.` };
  }
  // Las veces de este mes de un cliente nombrado: el conteo y el
  // monto de su hecho del mes, que la lectura trae por cliente.
  if ((toks.includes("veces") || hasPhrase(toks, "how many times")) && (hasPhrase(toks, "este mes") || hasPhrase(toks, "this month"))) {
    const n2 = p?.hechosMes ?? 0;
    return { familia: "cliente", texto: n2 > 0
      ? (es ? `${n} vino ${n2} ${n2 === 1 ? "vez" : "veces"} este mes: ${usd(p?.hechoMes ?? 0)} de trabajo.` : `${n} came ${n2} ${n2 === 1 ? "time" : "times"} this month: ${usd(p?.hechoMes ?? 0)} of work.`)
      : (es ? `${n} no vino este mes: no trae trabajos hechos en el mes.` : `${n} did not come this month: they have no done jobs in the month.`) };
  }
  // El comienzo de un cliente: la lectura trae su primer hecho;
  // sin él, se declara que la fecha no está, no se inventa.
  if (((toks.includes("empezo") || toks.includes("empezar") || toks.includes("started") || toks.includes("start")) && (toks.includes("conmigo") || hasPhrase(toks, "with me") || hasPhrase(toks, "como cliente") || hasPhrase(toks, "as a client") || toks.includes("cliente") || toks.includes("client"))) || hasPhrase(toks, "how long has") || hasPhrase(toks, "how many years") || hasPhrase(toks, "cuantos anos") || hasPhrase(toks, "cuanto tiempo tengo") || hasPhrase(toks, "cuanto tiempo llevo") || hasPhrase(toks, "cuanto tiempo estuvo") || hasPhrase(toks, "how long have i had") || hasPhrase(toks, "how long was") || hasPhrase(toks, "how long were")) {
    if (p?.primerHecho) return { familia: "cliente", texto: es ? `El primer trabajo anotado de ${n} es del ${fecha(p.primerHecho, lang)}.` : `${n}'s first noted job is from ${fecha(p.primerHecho, lang)}.` };
    return { familia: "desconocido", texto: es ? `El libro no trae la primera fecha de ${n}: llevo su trabajo de los últimos 12 meses, no el día en que empezó.` : `The book does not carry ${n}'s first date: I keep their work of the last 12 months, not the day they started.`, ejemplos: EJEMPLOS.slice(0, 4) };
  }
  if (hasPhrase(toks, "cada cuanto") || hasPhrase(toks, "how often") || hasPhrase(toks, "entre corte y corte") || hasPhrase(toks, "between cuts") || hasPhrase(toks, "cuanto tiempo pasa") || hasPhrase(toks, "how much time passes") || hasPhrase(toks, "que ritmo") || hasPhrase(toks, "what rhythm") || (toks.includes("ritmo") && (toks.includes("trae") || toks.includes("tiene")))) {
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
  // El trabajo de un día nombrado (cacería 3AA): con
  // día y mes en la pregunta, la respuesta sale de la
  // lista de hechos de ese cliente en esa fecha, no
  // de su ficha.
  {
    const MESDIA: Record<string, number> = { enero: 0, febrero: 1, marzo: 2, abril: 3, mayo: 4, junio: 5, julio: 6, agosto: 7, septiembre: 8, setiembre: 8, octubre: 9, noviembre: 10, diciembre: 11, january: 0, february: 1, march: 2, april: 3, may: 4, june: 5, july: 6, august: 7, september: 8, october: 9, november: 10, december: 11 };
    const mesTok = toks.find((t) => MESDIA[t] !== undefined);
    const diaTok = toks.find((t) => /^\d{1,2}$/.test(t) && Number(t) >= 1 && Number(t) <= 31);
    const diaPrimero = toks.includes("primero") || toks.includes("first");
    if ((mesTok || diaTok || diaPrimero) && (toks.includes("trabajo") || toks.includes("trabajos") || toks.includes("hice") || toks.includes("hizo") || toks.includes("tuvo") || toks.includes("job") || toks.includes("jobs") || toks.includes("did") || toks.includes("work"))) {
      const anoHoy = Number(L.hoy.slice(0, 4));
      const mesHoy = Number(L.hoy.slice(5, 7)) - 1;
      const diaHoy = Number(L.hoy.slice(8, 10));
      // Sin mes nombrado, el día cae en el mes en curso,
      // o en el pasado si el día aún no llega (la
      // ocurrencia más cercana, como el mes nombrado).
      const mesN = mesTok ? MESDIA[mesTok] : (diaTok && Number(diaTok) > diaHoy ? (mesHoy + 11) % 12 : mesHoy);
      const diaN = diaTok ? Number(diaTok) : 1;
      const ano = mesN > mesHoy ? anoHoy - 1 : anoHoy;
      const fISO = `${ano}-${String(mesN + 1).padStart(2, "0")}-${String(diaN).padStart(2, "0")}`;
      const deEse = L.hechos.filter((x) => x.nombre === n && x.fecha === fISO);
      const claseTxtD = (cl: string) => cl === "cut" ? (es ? "corte" : "cut") : cl === "extra" ? "extra" : (es ? "trabajo único" : "one-time job");
      if (deEse.length === 0) {
        return { familia: "cliente", texto: es
          ? `A ${n} no le hiciste ningún trabajo el ${fecha(fISO, lang)}: ese día no trae hechos suyos en el libro.`
          : `You did no job for ${n} on ${fecha(fISO, lang)}: that day holds no jobs of theirs in the book.` };
      }
      const listaD = deEse.map((x) => `${claseTxtD(x.clase)} ${es ? "de" : "of"} ${usd(x.monto)}`).join("; ");
      return { familia: "cliente", texto: es
        ? `El ${fecha(fISO, lang)} le hiciste a ${n}: ${listaD}.`
        : `On ${fecha(fISO, lang)} you did for ${n}: ${listaD}.` };
    }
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
    // Preguntado cuándo TERMINA su temporada, se nombra su fin
    // solo: la ventana entera responde cuándo empieza (TE02) y
    // cuál es, pero el fin preguntado lleva su fecha sola (así
    // lo pide la mano del Espacio Lógico, L15-06, sin tocar la
    // familia de la ficha que fijó el quemado TE05).
    if ((toks.includes("termina") || toks.includes("acaba") || toks.includes("termino") || toks.includes("ends") || toks.includes("end")) && c.seasonEnd) {
      return { familia: "cliente", texto: es ? `La temporada${estacion} de ${n} termina el ${fecha(`${anio}-${c.seasonEnd}`, lang)}.` : `${n}'s${estacion} season ends on ${fecha(`${anio}-${c.seasonEnd}`, lang)}.` };
    }
    // Preguntado cuándo ENTRA el cliente en su temporada
    // («¿cuándo entra Hugo…?»), la respuesta es de la familia de
    // temporada; preguntado cuándo empieza la temporada (su
    // fecha de inicio, dato de la ficha) es de la ficha: lo fijó
    // el quemado de temporada de la Regla (TE02).
    const pideEntrada = toks.includes("entra") || toks.includes("entrar") || toks.includes("entro") || toks.includes("enter") || toks.includes("enters") || toks.includes("entering") || toks.includes("entered") || (toks.includes("already") && toks.includes("season"));
    // Preguntado cuál es su temporada («¿cuál es la temporada
    // de Hugo?», "what is Hugo's season?"), la pregunta es de
    // la temporada misma: su familia es temporada, con el
    // mismo texto de la ficha. Ojo: «¿de qué temporada es
    // Hugo?» es de la ficha: lo fijó el quemado de ficha del
    // Espacio Lógico (L02-09), y las dos formas se distinguen
    // por el «cuál» / "what is".
    const pideIdentidad = (toks.includes("cual") && toks.includes("temporada")) || (hasPhrase(toks, "what is") && toks.includes("season"));
    return { familia: pideEntrada || pideIdentidad ? "temporada" : "cliente", texto: (es ? `${n} es de temporada${estacion}${c.nextCutDate ? ` y su próximo corte cae el ${fecha(c.nextCutDate, lang)}` : ""}.` : `${n} is seasonal${estacion}${c.nextCutDate ? ` and their next cut falls on ${fecha(c.nextCutDate, lang)}` : ""}.`) + ventana + (es ? ` Cobra ${usd(c.pricePerCut)} por corte.` : ` They charge ${usd(c.pricePerCut)} per cut.`) };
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
    ? (es ? " Fue un trabajo único, de una única vez: no es cliente regular." : " It was a one-time job: not a regular client.")
    : (c.seasonStart || c.seasonEnd || c.seasonEvery)
      ? (es ? " Es cliente de temporada." : " They are a seasonal client.")
      : "";
  // La ficha ENTERA pedida trae también el contacto: la
  // tarjeta de cuatro datos sin teléfono ni dirección no
  // es la ficha entera (cacería 2, clase 6).
  const fichaEntera = (toks.includes("ficha") || toks.includes("record") || toks.includes("file")) &&
    (toks.includes("entera") || toks.includes("entero") || toks.includes("completa") || toks.includes("completo") || toks.includes("full") || toks.includes("complete") || toks.includes("whole"));
  const contacto = fichaEntera
    ? (es ? ` Teléfono: ${c.phone ?? "sin teléfono anotado"}. Dirección: ${c.address ?? "sin dirección anotada"}.` : ` Phone: ${c.phone ?? "no phone on file"}. Address: ${c.address ?? "no address on file"}.`)
    : "";
  return { familia: "cliente", texto: partes.join("; ") + "." + clase + contacto };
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
  if (mejor) return mejor.c;
  // El apellido solo también resuelve (cacería extrema,
  // clase B): un apellido con un solo dueño en el libro
  // es su ficha; con dos dueños no se adivina (la
  // ambigüedad la declara apellidoMultiple más abajo);
  // con ninguno, el escudo de nombre desconocido manda.
  const porApellido = apellidoUnico(L, toks);
  return porApellido ?? null;
}

/** El apellido (última palabra del nombre) con un solo dueño en el libro. */
function apellidoUnico(L: Lectura, toks: string[]): ClientRow | null {
  const vistos = new Map<string, ClientRow[]>();
  for (const c of L.clientes) {
    const partes = tokens(c.name);
    if (partes.length < 2) continue;
    const ap = partes[partes.length - 1];
    if (ap.length < 3 || !toks.includes(ap)) continue;
    // «Vale la pena» es un modismo, no el apellido Peña:
    // su «pena» no cuenta como mención del apellido
    // (cacería 2, clase 3).
    if (ap === "pena" && hasPhrase(toks, "vale la pena")) continue;
    const arr = vistos.get(ap) ?? [];
    arr.push(c);
    vistos.set(ap, arr);
  }
  for (const arr of vistos.values()) if (arr.length === 1) return arr[0];
  return null;
}

/* ---------------------------------- la exclusión nombrada (clase A) */

const MARCAS_EXCLUSION: string[][] = [
  ["sin", "contar", "a"], ["sin", "contar"], ["excepto"], ["fuera", "de"], ["aparte", "de"],
  ["excluyendo"], ["excluye"], ["quitando"], ["que", "no", "sea"], ["prescindiendo", "de"], ["sin"],
  ["todos", "menos"], ["everyone", "except"], ["all", "but"],
  ["excluding"], ["except"], ["without"], ["besides"], ["other", "than"], ["not", "counting"], ["leaving", "out"],
];

/** El cliente que la pregunta SACA de la cuenta: marca de
 *  exclusión pegada a su nombre (de pila o apellido), o la
 *  forma condicional «si X hubiera pagado todo». La exclusión
 *  es una operación sobre el conjunto, no una mención: quien
 *  la detecta responde el conjunto ya recortado. */
function clientesExcluidos(L: Lectura, toks: string[]): ClientRow[] {
  const hallados = new Map<number, { c: ClientRow; porApellido: boolean }>();
  for (const c of L.clientes) {
    const partes = tokens(c.name);
    if (partes.length === 0) continue;
    const cands = [...new Set([partes[0], partes[partes.length - 1]])];
    for (const cand of cands) {
      if (cand.length < 3) continue;
      for (let i = 0; i < toks.length; i++) {
        if (toks[i] !== cand) continue;
        const esApellido = cand === partes[partes.length - 1] && partes.length > 1;
        // La forma condicional: «si Luis ya hubiera pagado todo…».
        if ((toks.slice(0, i).includes("si") || toks.slice(0, i).includes("if")) &&
            toks.slice(i + 1).some((t) => ["hubiera", "habria", "pagara", "pagase", "pagado", "paid"].includes(t))) {
          hallados.set(c.id, { c, porApellido: esApellido });
          continue;
        }
        for (const m of MARCAS_EXCLUSION) {
          const j = i - m.length;
          if (j >= 0 && m.every((w, k) => toks[j + k] === w)) hallados.set(c.id, { c, porApellido: esApellido });
        }
        // «sin el señor Luis»: la marca a distancia corta, con
        // solo palabras de parada entre ella y el nombre. La
        // distancia llega a cinco: «sin contar a los Sosa»
        // trae la marca, el «contar», el artículo y el
        // apellido, y con tres la exclusión no veía la marca
        // y la pregunta caía en la declaración del apellido
        // (anexo E2 de la cacería de 3 horas). La cerca es la
        // misma: entre la marca y el nombre solo palabras de
        // parada o el «contar».
        for (let j = Math.max(0, i - 5); j < i; j++) {
          if ((toks[j] === "sin" || toks[j] === "without") && toks.slice(j + 1, i).every((t) => PARADA.has(t) || t === "contar" || t === "counting")) hallados.set(c.id, { c, porApellido: esApellido });
        }
      }
    }
  }
  // La cadena de la exclusión: «todos menos Luis y
  // Carmen» excluye a los dos. El segundo nombre cuelga
  // del primero por la «y», sin marca propia, y sin esta
  // pasada la cuenta servía la ficha de Carmen, una de
  // las excluidas (anexo de la cacería de 3 horas, clase
  // A). La cadena solo arranca de un nombre ya excluido
  // por su marca: un «y» entre dos nombres sin marca no
  // excluye a nadie.
  {
    const posDe = new Map<number, number[]>();
    for (const c of L.clientes) {
      const partes = tokens(c.name);
      if (partes.length === 0) continue;
      const cands = [...new Set([partes[0], partes[partes.length - 1]])].filter((t) => t.length >= 3);
      const pos: number[] = [];
      toks.forEach((t, i) => { if (cands.includes(t)) pos.push(i); });
      if (pos.length) posDe.set(c.id, pos);
    }
    let cambio = true;
    while (cambio) {
      cambio = false;
      for (const c of L.clientes) {
        if (hallados.has(c.id)) continue;
        const pos = posDe.get(c.id);
        if (!pos) continue;
        const partesC = tokens(c.name);
        for (const p of pos) {
          let j = p - 1;
          let pasos = 0;
          let vioY = false;
          while (j >= 0 && pasos < 3 && (toks[j] === "y" || toks[j] === "and" || toks[j] === "a" || PARADA.has(toks[j]))) {
            if (toks[j] === "y" || toks[j] === "and") vioY = true;
            j--; pasos++;
          }
          if (!vioY || j < 0) continue;
          for (const [id2, pos2] of posDe) {
            if (id2 !== c.id && hallados.has(id2) && pos2.includes(j)) {
              hallados.set(c.id, { c, porApellido: partesC.length > 1 && toks[p] === partesC[partesC.length - 1] });
              cambio = true;
            }
          }
        }
      }
    }
  }
  // El apellido a secas, sin nombre de pila de ninguno de
  // sus dueños en la pregunta («sin las Salvar»), saca a
  // TODOS los dueños del apellido: excluir a una sola era
  // la exclusión parcial servida como completa de la
  // ronda 2 (clase A).
  const out = new Map<number, ClientRow>();
  for (const { c, porApellido } of hallados.values()) {
    out.set(c.id, c);
    if (!porApellido) continue;
    const partes = tokens(c.name);
    const ap = partes[partes.length - 1];
    const duenos = L.clientes.filter((x) => tokens(x.name).length > 1 && tokens(x.name)[tokens(x.name).length - 1] === ap);
    if (duenos.length < 2) continue;
    const algunNombre = duenos.some((x) => toks.includes(tokens(x.name)[0]));
    if (!algunNombre) for (const d of duenos) out.set(d.id, d);
  }
  return [...out.values()];
}

/** La exclusión por descripción (ronda 2, clase A): «sin
 *  contar a la que más me debe», «si quito a los dos que
 *  más me deben», «al que menos» describen al excluido
 *  por su lugar en la deuda, sin nombrarlo. El conjunto
 *  sale de los deudores ordenados por saldo. */
function excluidosPorDescripcion(L: Lectura, toks: string[]): ClientRow[] {
  const hayMarca = toks.some((t) => ["sin", "quito", "quitar", "quitando", "excepto", "excluyendo", "excluye", "fuera", "without", "except", "excluding", "removing", "remove"].includes(t)) ||
    hasPhrase(toks, "fuera de") || hasPhrase(toks, "other than");
  if (!hayMarca) return [];
  const deud = [...deudores(L)].sort((a, b) => b.balance - a.balance);
  if (deud.length === 0) return [];
  const out = new Map<number, ClientRow>();
  const NUMS: Record<string, number> = { dos: 2, tres: 3, cuatro: 4, two: 2, three: 3, four: 4, "2": 2, "3": 3, "4": 4 };
  for (let i = 0; i < toks.length; i++) {
    const t = toks[i];
    if (!["mas", "menos", "most", "least"].includes(t)) continue;
    // El «más» del tramo no describe a nadie: «la deuda
    // de más de un mes sin contar a los pausados» leía el
    // tramo como «el que más debe» y excluía al mayor
    // deudor, que nadie pidió excluir (cacería 2, clase
    // 9, la exclusión fantasma). La descripción de una
    // persona trae su «que» pegado y nunca sigue con
    // «de» («la que más me debe», «al que menos»).
    if (toks[i + 1] === "de") continue;
    if (!toks.slice(Math.max(0, i - 3), i).includes("que")) continue;
    const ventana = toks.slice(Math.max(0, i - 4), Math.min(toks.length, i + 4));
    const hayDeuda = ventana.some((w) => ["debe", "deben", "deba", "debo", "deuda", "owe", "owes", "owed"].includes(w));
    // El «menos» pelado tras un «más» ya descrito («…y
    // al que menos») hereda la palabra de deuda.
    const hereda = t === "menos" && out.size > 0;
    if (!hayDeuda && !hereda) continue;
    let n = 1;
    for (let k = Math.max(0, i - 4); k < i; k++) if (NUMS[toks[k]] !== undefined) n = NUMS[toks[k]];
    const lista = (t === "mas" || t === "most") ? deud.slice(0, n) : deud.slice(deud.length - n);
    for (const c of lista) out.set(c.id, c);
  }
  return [...out.values()];
}

const menosDiasISO = (iso: string, n: number): string => {
  const d = new Date(iso.slice(0, 10) + "T12:00:00Z");
  d.setUTCDate(d.getUTCDate() - n);
  return d.toISOString().slice(0, 10);
};
const lunesDeISO = (iso: string): string => menosDiasISO(iso, (dowDe(iso) + 6) % 7);

/** La respuesta del conjunto recortado: deuda, cobrado o
 *  hecho sin el cliente excluido, con el recorte nombrado.
 *  Devuelve null cuando la pregunta no es de esas familias;
 *  el llamador decide entonces entre declarar el límite o
 *  seguir el flujo normal. */
function respExclusion(L: Lectura, lang: Lang, toks: string[], exSet: ClientRow[]): Respuesta | null {
  const es = lang === "es";
  const exIds = new Set(exSet.map((c) => c.id));
  const exNombres = new Set(exSet.map((c) => c.name));
  const first = exSet.map((c) => nombreCorto(c)).join(", ");
  const esDeuda = anyGate(toks, GATES.deuda) || toks.includes("debe") || toks.includes("deben") || toks.includes("deuda") || toks.includes("owes") || toks.includes("owe");
  const esHecho = anyGate(toks, GATES.hecho);
  const esCobrado = anyGate(toks, GATES.cobrado);
  // El día de hoy también se recorta: lo pendiente de hoy
  // trae nombres, y lo hecho hoy sale de la lista («¿qué
  // más tengo hoy además de Ana?» es de hoy, no un límite).
  if (!esDeuda && !esHecho && !esCobrado && (anyGate(toks, GATES.hoy) || toks.includes("hoy") || toks.includes("today"))) {
    const pend = L.deHoy.pendientes.filter((p) => !exNombres.has(p.nombre));
    const hechosHoy = L.hechos.filter((h) => h.fecha === L.hoy && !exNombres.has(h.nombre));
    const sumaH = hechosHoy.reduce((t, h) => t + h.monto, 0);
    const linP = pend.map((p) => `${p.nombre} (${usd(p.monto)})`).join("; ");
    const linH = hechosHoy.map((h) => `${h.nombre} (${usd(h.monto)})`).join("; ");
    return { familia: "hoy", texto: es
      ? `Sin ${first}: hoy ${pend.length ? `te queda pendiente: ${linP}.` : "no te queda ningún trabajo pendiente."}${hechosHoy.length ? ` Hecho hoy: ${usd(sumaH)}: ${linH}.` : " Y nada marcado hecho."}`
      : `Without ${first}: today ${pend.length ? `you still have pending: ${linP}.` : "you have no job left pending."}${hechosHoy.length ? ` Done today: ${usd(sumaH)}: ${linH}.` : " And nothing marked done."}` };
  }
  if (!esDeuda && !esHecho && !esCobrado) return null;
  // La prioridad de dueño asentada: deuda, luego hecho,
  // luego cobrado («me deben» es deuda aunque «hecho»
  // también oiga la pregunta).
  if (esDeuda) {
    // El conjunto de partida puede ser un grupo
    // nombrado: «los Sosa sin contar a Bruno» recorta
    // sobre los Sosa, no sobre el libro entero (la
    // exclusión general servía $420 por $75; mutación
    // sellada 11 de los anexos E1/E2). El grupo manda
    // cuando el apellido trae su artículo, todos los
    // excluidos son dueños del apellido y la exclusión
    // es un subconjunto propio: si los excluidos son
    // el grupo entero («sin contar a los Sosa»), la
    // pregunta es la exclusión general del grupo y el
    // conjunto de partida es el libro.
    let base = deudores(L);
    const ambX = apellidoMultiple(L, toks);
    if (ambX) {
      const idxAp = toks.indexOf(ambX.apellido);
      const articuloGrupo = idxAp > 0 && ["los", "las", "the"].includes(toks[idxAp - 1]);
      const duenosIds = new Set(ambX.duenos.map((c) => c.id));
      if (articuloGrupo && exSet.length >= 1 && exSet.length < ambX.duenos.length && exSet.every((c) => duenosIds.has(c.id))) {
        base = base.filter((c) => duenosIds.has(c.id));
      }
    }
    const rest = base.filter((c) => !exIds.has(c.id));
    const suma = rest.reduce((t, c) => t + c.balance, 0);
    if (rest.length === 0) return { familia: "deuda", texto: es ? `Sin ${first}, nadie te debe.` : `Without ${first}, no one owes you.` };
    return { familia: "deuda", texto: es
      ? `Sin ${first}: te deben ${usd(suma)}: ${rest.map((c) => `${nombreCorto(c)}: ${usd(c.balance)}`).join("; ")}.`
      : `Without ${first}: you are owed ${usd(suma)}: ${rest.map((c) => `${nombreCorto(c)}: ${usd(c.balance)}`).join("; ")}.` };
  }
  // La ventana del recorte: la nombrada, o la semana en
  // curso, que es el defecto medido de cobrado y hecho.
  const lunes = lunesDeISO(L.hoy);
  const mesTokE = toks.find((t) => MES_TOK[t] !== undefined);
  const ymNombrado = mesNombrado(L, toks) === "otro" && mesTokE !== undefined
    ? `${Number(L.hoy.slice(0, 4)) - (MES_TOK[mesTokE] + 1 > Number(L.hoy.slice(5, 7)) ? 1 : 0)}-${String(MES_TOK[mesTokE] + 1).padStart(2, "0")}`
    : null;
  const v = ventanaDe2(L, toks) ?? "semana";
  const enVentana = (f: string): boolean => {
    if (ymNombrado) return f.slice(0, 7) === ymNombrado;
    if (v === "hoy") return f === L.hoy;
    if (v === "semana") return f >= lunes && f <= L.hoy;
    if (v === "pasada") return f >= menosDiasISO(lunes, 7) && f < lunes;
    if (v === "mes") return f.slice(0, 7) === L.hoy.slice(0, 7);
    return f.slice(0, 4) === L.hoy.slice(0, 4);
  };
  const vTxt = ymNombrado && mesTokE !== undefined
    ? (es ? `en ${MESES_ES[MES_TOK[mesTokE]]}` : `in ${MESES_EN[MES_TOK[mesTokE]]}`)
    : ventanaTxt(v, lang);
  if (esHecho) {
    const items = L.hechos.filter((h) => !exNombres.has(h.nombre) && enVentana(h.fecha));
    const suma = items.reduce((t, h) => t + h.monto, 0);
    if (items.length === 0) return { familia: "hecho", texto: es ? `Sin ${first}, ${vTxt} no hiciste ningún trabajo.` : `Without ${first}, ${vTxt} you did no work.` };
    const lineas = items.map((h) => `${h.nombre} (${usd(h.monto)})`).join("; ");
    return { familia: "hecho", texto: es
      ? `Sin ${first}, ${vTxt} hiciste ${usd(suma)} de trabajo: ${lineas}.`
      : `Without ${first}, ${vTxt} you completed ${usd(suma)} of work: ${lineas}.` };
  }
  const items = L.pagos.filter((p) => !exIds.has(p.clienteId) && enVentana(p.fecha));
  const suma = items.reduce((t, p) => t + p.monto, 0);
  if (items.length === 0) return { familia: "cobrado", texto: es ? `Sin ${first}, ${vTxt} no entró ningún pago.` : `Without ${first}, ${vTxt} no payment came in.` };
  const nombreDe = (id: number) => L.clientes.find((c) => c.id === id)?.name ?? "";
  const lineas = items.map((p) => `${nombreDe(p.clienteId)} (${usd(p.monto)})`).join("; ");
  return { familia: "cobrado", texto: es
    ? `Sin ${first}, ${vTxt} cobraste ${usd(suma)}: ${lineas}.`
    : `Without ${first}, ${vTxt} you collected ${usd(suma)}: ${lineas}.` };
}

/* ---------------------------------- la suma compuesta (clase E) */

/** El rango de fechas de una ventana nombrada. */
function rangoVentana(L: Lectura, v: Ventana): [string, string] {
  const lunes = lunesDeISO(L.hoy);
  if (v === "hoy") return [L.hoy, L.hoy];
  if (v === "semana") return [lunes, L.hoy];
  if (v === "pasada") return [menosDiasISO(lunes, 7), menosDiasISO(lunes, 1)];
  if (v === "mes") return [`${L.hoy.slice(0, 8)}01`, L.hoy];
  return [`${L.hoy.slice(0, 5)}01-01`, L.hoy];
}

/** La suma de dos partes (cacería extrema, clase E): dos
 *  ventanas juntas, dos cuentas juntas o dos clientes
 *  juntos componen sus dos lecturas y dan el total con
 *  sus partes; servir solo la primera parte es el quiebre.
 *  El neto no entra aquí: su forma es de frontera (examen
 *  fundador #25) y no trae las dos cuentas nombradas con
 *  marca de suma. */
function respSumaCompuesta(L: Lectura, lang: Lang, toks: string[]): Respuesta | null {
  const es = lang === "es";
  const junta = toks.includes("juntas") || toks.includes("juntos") || toks.includes("junta") || toks.includes("together") || toks.includes("combined") || toks.includes("suman") || toks.includes("suma") || toks.includes("sumado") || toks.includes("sumados") || toks.includes("sum") || hasPhrase(toks, "en total") || hasPhrase(toks, "in total");
  const esCobrado = anyGate(toks, GATES.cobrado) || toks.includes("cobrado") || toks.includes("cobre") || toks.includes("collected") || toks.includes("cobraron") || toks.includes("pagaron");
  // «Sin contar a…» es la marca de exclusión, no la
  // familia de lo hecho: su «contar» no alimenta la
  // puerta de hecho de esta composición (cacería 3H,
  // clase K: con la marca presente, el par de deuda se
  // leía como hecho y el brazo no componía nada).
  const toksFam = toks.filter((t, idx) => !((t === "contar" || t === "counting") && idx > 0 && (toks[idx - 1] === "sin" || toks[idx - 1] === "without")));
  const esHecho = anyGate(toksFam, GATES.hecho) || toks.includes("hecho") || toks.includes("hice") || toks.includes("hicieron");
  // D · Dos meses nombrados (ronda 2, clases E y Q): la
  // comparación entre dos meses y su suma se componen
  // sumando cada mes desde las listas, como las semanas;
  // servir solo el primer mes era el quiebre en las dos
  // formas. Un mes hueco suma cero y se nombra como tal.
  {
    const MES_ANY2: Record<string, number> = { ...MES_TOK };
    MESES_ES.forEach((n, i) => { MES_ANY2[norm(n)] = i; });
    MESES_EN.forEach((n, i) => { MES_ANY2[n.toLowerCase()] = i; });
    const mesesVistos: { m: number; idx: number }[] = [];
    toks.forEach((t, idx) => {
      if (MES_ANY2[t] !== undefined && !mesesVistos.some((x) => x.m === MES_ANY2[t])) mesesVistos.push({ m: MES_ANY2[t], idx });
    });
    // Un día fechado junto a un mes («entre el 11 de
    // noviembre y el 13 de diciembre») es un rango de
    // días, no una suma de meses: ese brazo no entra.
    const hayDiaFechado = mesesVistos.some(({ idx }) =>
      [idx - 2, idx - 1, idx + 1, idx + 2].some((k) => k >= 0 && k < toks.length && /^\d{1,2}$/.test(toks[k]) && Number(toks[k]) >= 1 && Number(toks[k]) <= 31));
    // «Entre agosto y octubre» es un tramo continuo, no
    // una suma de dos meses sueltos: lo responde el
    // brazo de rangos, con el mes hueco dentro.
    if (mesesVistos.length === 2 && (esCobrado || esHecho) && !hayDiaFechado && !toks.includes("entre") && !toks.includes("between")) {
      const hoyY2 = Number(L.hoy.slice(0, 4));
      const hoyM2 = Number(L.hoy.slice(5, 7));
      const anoDe2 = (m: number): number => {
        const diff = (hoyM2 - (m + 1) + 12) % 12;
        if (diff <= 6) return hoyY2 - (m + 1 > hoyM2 ? 1 : 0);
        return hoyY2 + (m + 1 < hoyM2 ? 1 : 0);
      };
      const [m1, m2] = mesesVistos;
      const ym1 = `${anoDe2(m1.m)}-${String(m1.m + 1).padStart(2, "0")}`;
      const ym2 = `${anoDe2(m2.m)}-${String(m2.m + 1).padStart(2, "0")}`;
      const soloHecho = esHecho && !esCobrado;
      const sumaMes = (ym: string) => soloHecho
        ? L.hechos.filter((h) => h.fecha.slice(0, 7) === ym).reduce((t, h) => t + h.monto, 0)
        : L.pagos.filter((p) => p.fecha.slice(0, 7) === ym).reduce((t, p) => t + p.monto, 0);
      const v1 = sumaMes(ym1);
      const v2 = sumaMes(ym2);
      const n1 = es ? MESES_ES[m1.m] : MESES_EN[m1.m];
      const n2 = es ? MESES_ES[m2.m] : MESES_EN[m2.m];
      const verbo = soloHecho ? (es ? "hiciste" : "you completed") : (es ? "cobraste" : "you collected");
      const fam: Familia = soloHecho ? "hecho" : "cobrado";
      const hayComparacion = (toks.includes("mas") || toks.includes("more")) &&
        (toks.includes("que") || toks.includes("than") || toks.slice(Math.min(m1.idx, m2.idx), Math.max(m1.idx, m2.idx)).includes("o") || toks.slice(Math.min(m1.idx, m2.idx), Math.max(m1.idx, m2.idx)).includes("or"));
      if (hayComparacion) {
        if (v1 === v2) return { familia: fam, texto: es
          ? `Empate: en ${n1} ${verbo} ${usd(v1)} y en ${n2} ${usd(v2)}.`
          : `A tie: in ${n1} ${verbo} ${usd(v1)} and in ${n2} ${usd(v2)}.` };
        const ganaPrimero = v1 > v2;
        return { familia: fam, texto: es
          ? `${ganaPrimero ? "Sí" : "No"}: en ${n1} ${verbo} ${usd(v1)} y en ${n2} ${usd(v2)}: ${usd(Math.abs(v1 - v2))} más en ${ganaPrimero ? n1 : n2}.`
          : `${ganaPrimero ? "Yes" : "No"}: in ${n1} ${verbo} ${usd(v1)} and in ${n2} ${usd(v2)}: ${usd(Math.abs(v1 - v2))} more in ${ganaPrimero ? n1 : n2}.` };
      }
      if (junta || toks.includes("y") || toks.includes("and")) {
        return { familia: fam, texto: es
          ? `Entre ${n1} y ${n2} ${verbo} ${usd(v1 + v2)}: ${n1} ${usd(v1)} y ${n2} ${usd(v2)}.`
          : `Between ${n1} and ${n2} ${verbo} ${usd(v1 + v2)}: ${n1} ${usd(v1)} and ${n2} ${usd(v2)}.` };
      }
      return null;
    }
  }
  // A · Dos ventanas de semanas juntas.
  const hayAnte = toks.includes("antepasada") || toks.includes("antepasado") || hasPhrase(toks, "week before");
  const hayPasada = hasPhrase(toks, "semana pasada") || hasPhrase(toks, "last week") || (toks.includes("pasada") && !hayAnte);
  const hayEsta = hasPhrase(toks, "esta semana") || hasPhrase(toks, "this week");
  const semanas: { v: Ventana; nombre: string }[] = [];
  if (hayEsta) semanas.push({ v: "semana", nombre: es ? "esta semana" : "this week" });
  if (hayPasada) semanas.push({ v: "pasada", nombre: es ? "la semana pasada" : "last week" });
  if (hayAnte) semanas.push({ v: "pasada2" as Ventana, nombre: es ? "la antepasada" : "the week before" });
  // La «y» entre las dos semanas también compone, sin
  // «juntos»: «¿cuánto cobré esta semana y la semana
  // pasada?» pedía las dos y se servía solo la pasada
  // (anexo de la cacería de 3 horas, clase K). La
  // comparación no compone: «¿cuál es la diferencia
  // entre esta semana y la pasada?» es de tramos, y su
  // cifra es la diferencia, no la suma (CT23).
  const esComparacion = toks.includes("diferencia") || toks.includes("difference") || toks.includes("contra") || toks.includes("versus") || toks.includes("vs") || anyGate(toks, GATES.tramos);
  if (semanas.length === 2 && (junta || toks.includes("y") || toks.includes("and")) && !esComparacion && (esCobrado || esHecho) && !(esCobrado && esHecho)) {
    const rangoDe = (v: Ventana): [string, string] => v === ("pasada2" as Ventana)
      ? [menosDiasISO(lunesDeISO(L.hoy), 14), menosDiasISO(lunesDeISO(L.hoy), 8)]
      : rangoVentana(L, v);
    const partes = semanas.map((s) => {
      const [a, b] = rangoDe(s.v);
      const suma = esHecho
        ? L.hechos.filter((h) => h.fecha >= a && h.fecha <= b).reduce((t, h) => t + h.monto, 0)
        : L.pagos.filter((p) => p.fecha >= a && p.fecha <= b).reduce((t, p) => t + p.monto, 0);
      return { ...s, suma };
    });
    const total = partes.reduce((t, p) => t + p.suma, 0);
    return { familia: esHecho ? "hecho" : "cobrado", texto: es
      ? `${partes[0].nombre[0].toUpperCase() + partes[0].nombre.slice(1)} y ${partes[1].nombre} juntas: ${esHecho ? "hiciste" : "cobraste"} ${usd(total)}: ${usd(partes[0].suma)} ${partes[0].nombre} y ${usd(partes[1].suma)} ${partes[1].nombre}.`
      : `${partes[0].nombre[0].toUpperCase() + partes[0].nombre.slice(1)} and ${partes[1].nombre} together: you ${esHecho ? "completed" : "collected"} ${usd(total)}: ${usd(partes[0].suma)} ${partes[0].nombre} and ${usd(partes[1].suma)} ${partes[1].nombre}.` };
  }
  // B · Las dos cuentas juntas: lo cobrado más lo hecho.
  if (junta && esCobrado && esHecho && (toks.includes("cobrado") || toks.includes("collected")) && (toks.includes("hecho") || toks.includes("done"))) {
    const v = ventanaDe2(L, toks) ?? "mes";
    const c = cobradoDe(L, v);
    const h = hechoDe(L, v);
    return { familia: "tramos", texto: es
      ? `Entre lo cobrado y lo hecho, ${ventanaTxt(v, lang)} suman ${usd(c + h)}: ${usd(c)} cobrado y ${usd(h)} hecho.`
      : `Between what you collected and what you completed, ${ventanaTxt(v, lang)} they add up to ${usd(c + h)}: ${usd(c)} collected and ${usd(h)} completed.` };
  }
  // C0 · El apellido como grupo («¿cuánto me deben los
  // Sosa?», anexo E2 de la cacería de 3 horas): el
  // apellido con artículo de grupo y dos o más dueños es
  // un conjunto nombrado, como la pareja por nombre, y
  // su deuda se suma con sus partes. Sin el artículo, o
  // con un nombre de pila de un dueño en la pregunta, el
  // apellido sigue en su declaración de ambigüedad de la
  // ficha: este brazo no elige a nadie, suma al grupo.
  {
    const ambG = apellidoMultiple(L, toks);
    if (ambG) {
      const idxAp = toks.indexOf(ambG.apellido);
      const articuloGrupo = idxAp > 0 && ["los", "las", "the"].includes(toks[idxAp - 1]);
      const algunNombre = ambG.duenos.some((c) => toks.includes(tokens(c.name)[0]));
      const esDeudaG = toks.includes("debe") || toks.includes("deben") || toks.includes("deuda") || toks.includes("owes") || toks.includes("owe");
      const exclG = new Set([...clientesExcluidos(L, toks), ...excluidosPorDescripcion(L, toks)].map((c) => c.id));
      const delGrupo = ambG.duenos.filter((c) => !exclG.has(c.id));
      if (articuloGrupo && !algunNombre && esDeudaG && delGrupo.length === ambG.duenos.length &&
          !toks.includes("quien") && !toks.includes("who") && !toks.includes("o") &&
          !["mas", "menos", "mayor", "menor", "more", "less", "than"].some((t) => toks.includes(t))) {
        const ordenados = [...ambG.duenos].sort((a, b) => (b.balance ?? 0) - (a.balance ?? 0));
        const total = ordenados.reduce((t, c) => t + (c.balance ?? 0), 0);
        const nombres = ordenados.map((c) => c.name);
        const juntaNombres = nombres.length === 2
          ? (es ? `${nombres[0]} y ${nombres[1]}` : `${nombres[0]} and ${nombres[1]}`)
          : (es ? `${nombres.slice(0, -1).join(", ")} y ${nombres[nombres.length - 1]}` : `${nombres.slice(0, -1).join(", ")} and ${nombres[nombres.length - 1]}`);
        const partes = ordenados.map((c) => `${c.name}: ${usd(c.balance ?? 0)}`).join("; ");
        return { familia: "deuda", texto: es
          ? `Entre ${juntaNombres} te deben ${usd(total)}: ${partes}.`
          : `Between ${juntaNombres} you are owed ${usd(total)}: ${partes}.` };
      }
      // El grupo con la exclusión dentro («los Sosa sin
      // contar a Bruno») no es de este brazo: lo compone
      // la exclusión con el grupo como conjunto de
      // partida, en respExclusion, que corre antes.
    }
  }
  // C · Dos clientes juntos en una ventana.
  const nombradosTodos = L.clientes.filter((c) => {
    const partes = tokens(c.name);
    return partes.length > 0 && (hasPhrase(toks, norm(c.name)) || (partes[0].length >= 3 && toks.includes(partes[0])));
  });
  // El tercero nombrado SOLO como exclusión («entre Carmen
  // y José, sin contar a Luis») no rompe la pareja: la
  // pareja es los nombrados menos los excluidos (cacería
  // 3H, clase K: con los tres contados, el brazo pedía
  // exactamente dos y la pregunta caía a una sola ficha).
  const excluidosIdsC = new Set([...clientesExcluidos(L, toks), ...excluidosPorDescripcion(L, toks)].map((c) => c.id));
  const nombrados2 = nombradosTodos.filter((c) => !excluidosIdsC.has(c.id));
  const verboPlural = toks.includes("cobraron") || toks.includes("pagaron") || toks.includes("hicieron") || toks.includes("paid");
  // La deuda de dos nombrados sin «entre» («¿cuánto deben
  // José y Carmen?») también compone: el brazo asentado la
  // pide con «entre» y sin él servía una sola ficha.
  const esDeudaC = toks.includes("debe") || toks.includes("deben") || toks.includes("deuda") || toks.includes("owes") || toks.includes("owe");
  // La fecha de una deuda por su nombre
  // completo (cacería 3AH): preguntada por
  // su desde cuándo, la deuda caía en la
  // suma de la pareja de su nombre corto,
  // sin su fecha. El nombre completo manda
  // y contesta con su fecha por delante.
  if ((hasPhrase(toks, "desde cuando") || hasPhrase(toks, "since when") || hasPhrase(toks, "cuando empezo") || hasPhrase(toks, "when did") || hasPhrase(toks, "when does")) && esDeudaC) {
    const completoAH = clienteNombrado(L, toks);
    if (completoAH && hasPhrase(toks, norm(completoAH.name))) {
      if ((completoAH.balance ?? 0) > 0 && completoAH.unpaidSince) return { familia: "deuda", texto: es
        ? `${completoAH.name} debe ${usd(completoAH.balance ?? 0)} desde el ${fecha(completoAH.unpaidSince, lang)} de ${completoAH.unpaidSince.slice(0, 4)}.`
        : `${completoAH.name} owes ${usd(completoAH.balance ?? 0)} since ${fecha(completoAH.unpaidSince, lang)}, ${completoAH.unpaidSince.slice(0, 4)}.` };
      if ((completoAH.balance ?? 0) > 0) return { familia: "deuda", texto: es
        ? `${completoAH.name} debe ${usd(completoAH.balance ?? 0)}; su fecha no está anotada en el libro.`
        : `${completoAH.name} owes ${usd(completoAH.balance ?? 0)}; its date is not noted in the book.` };
      return { familia: "deuda", texto: es
        ? `${completoAH.name} no te debe nada.`
        : `${completoAH.name} owes you nothing.` };
    }
  }
  const hayComparacion = toks.includes("mas") || toks.includes("menos") || toks.includes("mayor") || toks.includes("menor") || toks.includes("more") || toks.includes("less") || toks.includes("than") || toks.includes("or");
  // Un solo nombre completo no se suma con
  // su tocayo (cacería 3BP): la pareja pide
  // dos nombres; cuando uno solo viene
  // entero, su tocayo entró por el nombre
  // corto y la suma lo tapa. Con el nombre
  // corto solo, la pareja se queda: declara
  // a los dos con sus montos.
  const completosPar = nombrados2.filter((c) => hasPhrase(toks, norm(c.name)));
  if (nombrados2.length === 2 && esDeudaC && !esCobrado && !esHecho && !toks.includes("quien") && !toks.includes("who") &&
      !toks.includes("versus") && !hayComparacion && !toks.includes("o") && completosPar.length !== 1) {
    const [a2, b2] = nombrados2;
    return { familia: "deuda", texto: es
      ? `Entre ${a2.name} y ${b2.name} te deben ${usd((a2.balance ?? 0) + (b2.balance ?? 0))}: ${a2.name}: ${usd(a2.balance ?? 0)}; ${b2.name}: ${usd(b2.balance ?? 0)}.`
      : `Between ${a2.name} and ${b2.name} you are owed ${usd((a2.balance ?? 0) + (b2.balance ?? 0))}: ${a2.name}: ${usd(a2.balance ?? 0)}; ${b2.name}: ${usd(b2.balance ?? 0)}.` };
  }
  // «Lo de X y lo de Y sumado» (ronda 2, clase E): sin
  // palabra de familia, «lo de» un cliente es su saldo;
  // la suma de dos saldos se compone igual.
  if (nombrados2.length === 2 && junta && !esCobrado && !esHecho && !hayComparacion && !toks.includes("o") &&
      (toks.includes("cuanto") || toks.includes("cuanta") || hasPhrase(toks, "how much")) && toks.includes("lo") && toks.includes("de")) {
    const [a2, b2] = nombrados2;
    return { familia: "deuda", texto: es
      ? `Lo de ${a2.name} y lo de ${b2.name} suma ${usd(a2.balance + b2.balance)}: ${a2.name}: ${usd(a2.balance)}; ${b2.name}: ${usd(b2.balance)}.`
      : `What ${a2.name} and ${b2.name} owe adds up to ${usd(a2.balance + b2.balance)}: ${a2.name}: ${usd(a2.balance)}; ${b2.name}: ${usd(b2.balance)}.` };
  }
  if (nombrados2.length === 2 && (esCobrado || esHecho) && (verboPlural || junta) && !toks.includes("versus") && !hayComparacion && !toks.includes("o")) {
    const v = ventanaDe2(L, toks) ?? "mes";
    const [a, b] = rangoVentana(L, v);
    const sumas = nombrados2.map((c) => ({
      c,
      suma: esHecho && !toks.includes("cobraron") && !toks.includes("pagaron")
        ? L.hechos.filter((h) => h.nombre === c.name && h.fecha >= a && h.fecha <= b).reduce((t, h) => t + h.monto, 0)
        : L.pagos.filter((p) => p.clienteId === c.id && p.fecha >= a && p.fecha <= b).reduce((t, p) => t + p.monto, 0),
    }));
    const esH = esHecho && !toks.includes("cobraron") && !toks.includes("pagaron");
    const total = sumas.reduce((t, s) => t + s.suma, 0);
    return { familia: esH ? "hecho" : "cobrado", texto: es
      ? `Entre ${sumas[0].c.name} y ${sumas[1].c.name}, ${ventanaTxt(v, lang)} ${esH ? "hicieron" : "cobraron"} ${usd(total)}: ${sumas[0].c.name} ${usd(sumas[0].suma)}; ${sumas[1].c.name} ${usd(sumas[1].suma)}.`
      : `Between ${sumas[0].c.name} and ${sumas[1].c.name}, ${ventanaTxt(v, lang)} they ${esH ? "completed" : "paid"} ${usd(total)}: ${sumas[0].c.name} ${usd(sumas[0].suma)}; ${sumas[1].c.name} ${usd(sumas[1].suma)}.` };
  }
  return null;
}

/** El apellido nombrado con dos o más dueños: nadie se elige en silencio. */
function apellidoMultiple(L: Lectura, toks: string[]): { apellido: string; duenos: ClientRow[] } | null {
  const vistos = new Map<string, ClientRow[]>();
  for (const c of L.clientes) {
    const partes = tokens(c.name);
    if (partes.length < 2) continue;
    const ap = partes[partes.length - 1];
    if (ap.length < 3 || !toks.includes(ap)) continue;
    // «Vale la pena» es un modismo, no el apellido Peña:
    // su «pena» no cuenta como mención del apellido
    // (cacería 2, clase 3).
    if (ap === "pena" && hasPhrase(toks, "vale la pena")) continue;
    const arr = vistos.get(ap) ?? [];
    arr.push(c);
    vistos.set(ap, arr);
  }
  for (const [ap, arr] of vistos) if (arr.length >= 2) return { apellido: ap, duenos: arr };
  return null;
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

/** El nombre completo que no está en el libro (cacería 2,
 *  clase 7): un tramo de palabras con mayúscula que no casa
 *  con la ficha de ningún cliente, o un tratamiento seguido
 *  de una palabra con mayúscula ajena al libro. La frontera
 *  manda antes que el despacho de familias: un nombre
 *  completo solo casa con el nombre completo, y el nombre
 *  de pila de otro cliente no lo acomoda. */
function nombreCompletoFuera(L: Lectura, toks: string[], pregunta: string): string | null {
  const crudas = pregunta.split(/\s+/);
  const originales = crudas.map((w) => w.replace(/[¿?¡!.,;:()"']/g, ""));
  // Title Case entero o todo en mayúsculas: la capitalización
  // no trae señal de nombre (la cerca del escudo asentado).
  if (originales.length > 1 && originales.every((w) => w === "" || /^[A-ZÁÉÍÓÚÑÜ]/.test(w))) return null;
  const conocidos = new Set(L.clientes.flatMap((c) => tokens(c.name)));
  const meses = new Set([...MESES_ES.map((m) => norm(m)), ...MESES_EN.map((m) => m.toLowerCase())]);
  const HONOR = new Set(["senor", "senora", "mr", "mrs", "dr", "sr", "sra"]);
  const SALUDOS = new Set(["buenos", "buenas", "good", "feliz", "happy", "hola"]);
  // La palabra de superficie se lee por su primer token
  // normalizado sobre la palabra cruda: el posesivo y la
  // contracción ingleses («López's», «What's», «Didn't»)
  // nombran a su raíz.
  // Tratamiento + palabra ajena: «el señor Herrera».
  for (let i = 0; i + 1 < toks.length; i++) {
    if (HONOR.has(toks[i])) {
      const sig = toks[i + 1];
      const orig = originales.find((w) => norm(w) === sig);
      if (orig && /^[A-ZÁÉÍÓÚÑÜ]/.test(orig) && !conocidos.has(sig) && !meses.has(sig)) return orig;
    }
  }
  // Tramos de palabras con mayúscula. La primera palabra de
  // la pregunta nunca forma tramo (la cerca del escudo
  // asentado): en inglés la pregunta abre con el auxiliar
  // en mayúscula y «Do I», «Will Carmen» o «Entre Carmen»
  // se leían como nombres ajenos. Las palabras de parada
  // y las conjunciones rompen el tramo.
  const ROMPE = new Set([...PARADA, "y", "e", "o", "u", "and", "or",
    "cuanto", "cuanta", "cuantos", "cuando", "quien", "quienes", "como", "donde", "cual", "cuales",
    "which", "what", "when", "who", "how", "why", "desde", "since"]);
  // Las palabras que abren pregunta (el auxiliar inglés,
  // la preposición, el interrogativo) no abren tramo
  // aunque vayan en mayúscula; un nombre que abre la
  // pregunta sí («Elena Paz es de temporada?»).
  const ABRE = new Set(["will", "do", "does", "did", "didn", "has", "have", "am", "is", "are", "was", "were", "can", "could", "should", "would", "entre", "between", "si", "if", "cuando", "when", "cuanto", "cuanta", "cuantos", "how", "que", "what", "quien", "quienes", "who", "dame", "give", "tell", "dime", "hay", "tengo", "esta", "estan", "es", "son", "tiene", "tienen", "count"]);
  // Los tramos se guardan como índices: la lectura
  // normalizada sale de la palabra cruda, donde el
  // apóstrofo inglés separa («López's» → lopez, «Didn't»
  // → didn); la palabra ya limpia de signos los funde
  // («Lópezs», «Didnt») y falsea la comparación.
  const pnC = (idx: number) => norm(crudas[idx]).split(" ")[0];
  const tramos: number[][] = [];
  let actual: number[] = [];
  originales.forEach((w, idx) => {
    const cap = /^[A-ZÁÉÍÓÚÑÜ]/.test(w) && !ROMPE.has(pnC(idx)) && !(idx === 0 && ABRE.has(pnC(idx)));
    if (cap) actual.push(idx);
    else { if (actual.length) tramos.push(actual); actual = []; }
  });
  if (actual.length) tramos.push(actual);
  for (const tramo of tramos) {
    let idxs = [...tramo];
    while (idxs.length && HONOR.has(pnC(idxs[0]))) idxs.shift();
    if (idxs.length < 2) continue;
    if (SALUDOS.has(pnC(idxs[0]))) continue;
    if (idxs.some((i) => meses.has(pnC(i)))) continue;
    const junto = idxs.map((i) => pnC(i)).join(" ");
    if (L.clientes.some((c) => norm(c.name) === junto)) continue;
    return idxs.map((i) => originales[i]).join(" ");
  }
  return null;
}

/** El nombre de pila suelto con dos o más dueños en el
 *  libro (cacería 2, clase 7): no se resuelve en silencio
 *  al primero de la lista. Un nombre completo en la
 *  pregunta apaga la ambigüedad. */
function pilaAmbigua(L: Lectura, toks: string[]): ClientRow[] | null {
  if (L.clientes.some((c) => hasPhrase(toks, norm(c.name)))) return null;
  const porPila = new Map<string, ClientRow[]>();
  for (const c of L.clientes) {
    const p = tokens(c.name)[0];
    if (p && p.length >= 3 && toks.includes(p)) {
      const arr = porPila.get(p) ?? [];
      arr.push(c);
      porPila.set(p, arr);
    }
  }
  for (const arr of porPila.values()) if (arr.length >= 2) return arr;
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

/** La guarda de la división de preguntas dobles: una sola
 *  división por pregunta, para que las mitades no se
 *  vuelvan a partir entre sí. */
let profundidadDivision = 0;

/** La guarda de la reparación ortográfica del final: la
 *  pregunta releída no se vuelve a reparar. */
let reparandoOrtografia = false;

function preguntarCrudo(L: Lectura, pregunta: string, lang: Lang): Respuesta {
  const es = lang === "es";
  // La coma de miles es parte de la cifra («$2,027»):
  // sin pegarla, el lector veía «2» y «027» sueltos y la
  // cifra salía otra (cacería extrema ronda 2, defecto
  // del fragmento de eco).
  pregunta = pregunta.replace(/(\d),(?=\d)/g, "$1");
  // Las cifras que vienen con su signo («$2,027») son
  // cifras, no años: el brazo del año con nombre las
  // respeta (ronda 2, defecto del fragmento de eco).
  const cifrasConSigno = new Set([...pregunta.matchAll(/\$(\d+)/g)].map((m) => m[1]));
  let toks = tokens(pregunta);
  if (toks.length === 0) {
    return { familia: "desconocido", texto: es ? "Escríbeme o díctame la pregunta y la respondo desde tu libro." : "Type or dictate your question and I will answer it from your book.", ejemplos: EJEMPLOS.slice(0, 4) };
  }
  // La ortografía de la ventana se normaliza primero
  // (cacería extrema, clase J): un error de dedo en la
  // palabra que decide la ventana («cemana», «pasad»,
  // «hoi», «ora», «3meses») nunca puede cambiar la
  // ventana en silencio ni apagar la familia. Solo se
  // reescribe la palabra que no es ninguna palabra del
  // lector y queda a distancia 1 de UNA sola palabra de
  // ventana que no esté ya en la pregunta; «pasad», que
  // duda entre pasada y pasado, se decide por su vecina
  // (semana → pasada, mes → pasado).
  {
    const CANON_VENTANA = ["semana", "pasada", "pasado", "antepasada", "hoy", "ayer", "hora", "mes", "meses", "semanas"];
    const REAL = new Set<string>(["mas", "ahora", "mes", "hoy", "hora", "ayer", "semana", "pasada", "pasado", "antepasada", "meses", "semanas",
      // Las palabras de función jamás se reescriben: «es» está
      // a distancia 1 de «mes» y sin esta cerca la
      // normalización lo convertía en mes en cada pregunta.
      "es", "el", "la", "los", "las", "un", "una", "de", "del", "en", "con", "por", "para", "que", "se", "me", "te", "le", "les", "nos", "su", "sus", "mi", "mis", "tu", "tus", "al", "lo", "como", "cuando", "donde", "quien", "quienes", "este", "esta", "esto", "ese", "esa", "eso", "son", "hay", "fue", "han", "has", "era", "ser", "sin", "sobre", "entre", "desde", "hasta", "muy", "ya", "si", "no",
      // Las formas de «hacer» y los plurales de las palabras
      // de ventana son palabras enteras: «hará» está a
      // distancia 1 de «hora» y «horas» es el plural de
      // «hora»; reescribirlas cambiaba la familia entera
      // (el clima caía a hora, las horas trabajadas a hecho).
      "hara", "haran", "hare", "hace", "hacen", "haces", "hacemos", "hacia", "hacian", "hizo", "hicieron", "horas", "dia", "dias", "pasadas", "pasados",
      "the", "a", "an", "of", "to", "in", "on", "is", "are", "was", "were", "do", "does", "did", "have", "has", "had", "my", "your", "his", "her", "it", "its", "this", "that", "and", "or", "but", "if", "so", "yes", "me", "him", "them", "us", "we", "you", "he", "she", "they", "at", "by", "for", "with", "from", "as", "be", "been", "not", "no"] );
    for (const g of Object.values(GATES)) for (const lista of [g.es, g.en]) for (const f of lista) for (const w of f.split(" ")) REAL.add(w);
    for (const g of Object.values(WINDOWS)) for (const lista of [g.es, g.en]) for (const f of lista) for (const w of f.split(" ")) REAL.add(w);
    // Los nombres del libro son datos, no vocabulario:
    // «Dora» está a distancia 1 de «hora» y reescribirla
    // borraba a la clienta de la pregunta.
    for (const c of L.clientes) for (const w of tokens(c.name)) REAL.add(w);
    const originales = [...toks];
    // Las ventanas pegadas en una palabra se despegan
    // aquí, en la normalización, para que todos los
    // lectores vean la forma suelta: «elmespasado» era
    // invisible y la pregunta caía en la semana por
    // defecto (mutación sellada 8 de los anexos E1/E2).
    const PEGADAS: Record<string, string[]> = {
      elmespasado: ["el", "mes", "pasado"], lastmonth: ["last", "month"],
      estemes: ["este", "mes"], thismonth: ["this", "month"],
      estasemana: ["esta", "semana"], thisweek: ["this", "week"],
    };
    toks = toks.flatMap((t) => {
      if (PEGADAS[t]) return PEGADAS[t];
      // Las formas verbales (participios y futuros:
      // «casado», «pasará») no son errores de dedo de una
      // palabra de ventana, aunque queden a distancia 1:
      // reescribirlas apagaba la cerca que las oye.
      if (/(ado|ada|ados|adas|ido|ida|idos|idas|ando|iendo|ara|aran|are|ares)$/.test(t)) return [t];
      // La cifra pegada a su palabra («3meses», «2semanas»)
      // se despega sin perder la cifra: reescribirla por la
      // palabra sola la dejaba en la ventana por defecto.
      const pegada = /^(\d+)([a-z]+)$/.exec(t);
      if (pegada && !REAL.has(t)) {
        const cercaP = CANON_VENTANA.filter((w) => distancia1(pegada[2], w));
        if (cercaP.length === 1) return [pegada[1], cercaP[0]];
      }
      if (REAL.has(t) || t.length < 2) return [t];
      const cerca = CANON_VENTANA.filter((w) => !originales.includes(w) && distancia1(t, w));
      if (cerca.length === 1) return [cerca[0]];
      if (cerca.length > 1) {
        if (cerca.includes("pasada") && originales.includes("semana")) return ["pasada"];
        if (cerca.includes("pasado") && originales.includes("mes")) return ["pasado"];
      }
      return [t];
    });
  }
  // La corrección dentro de la pregunta manda (cacería
  // extrema, clase D): tras una marca de corrección («no,
  // mejor», «digo», «quise decir», «no, I mean»), lo
  // anterior se descarta y la última forma es la pregunta.
  // Si la cola es una pregunta entera, se responde ella;
  // si solo cambia el nombre, la pregunta original se
  // rehace con el nombre nuevo; si solo cambia la ventana
  // o la familia, la cabeza se responde con la cola pegada.
  {
    const MARCAS_CORRECCION: string[][] = [
      ["no", "lo", "que", "quiero"], ["no", "mejor"], ["no", "espera"], ["no", "i", "mean"],
      ["quise", "decir"], ["perdon"], ["digo"], ["i", "mean"],
    ];
    let corte = -1;
    let corteLen = 0;
    for (const m of MARCAS_CORRECCION) {
      for (let i = 1; i + m.length <= toks.length; i++) {
        if (m.every((w, k) => toks[i + k] === w) && i >= corte) { corte = i; corteLen = m.length; }
      }
    }
    // La corrección sin marca fija («¿Cuánto me debe
    // Aldo? No, el precio, dime el precio de Aldo»): un
    // «no» suelto bien dentro de la pregunta cuya cola
    // nombra otra familia también parte la pregunta
    // (ronda 2, clase D: la corrección a precio fallaba
    // en todos los procesos).
    if (corte < 0) {
      const FAM_TAIL = ["precio", "deuda", "cobrado", "hecho", "hora", "telefono", "direccion", "price", "debt", "collected", "hour", "phone", "address"];
      for (let i = 3; i + 2 < toks.length; i++) {
        if (toks[i] !== "no") continue;
        const cola = toks.slice(i + 1);
        if (cola.some((t) => FAM_TAIL.includes(t))) { corte = i; corteLen = 1; }
      }
    }
    if (corte > 0 && corte + corteLen < toks.length) {
      const head = toks.slice(0, corte);
      const tail = toks.slice(corte + corteLen);
      const headCliente = clienteNombrado(L, head);
      const tailCliente = clienteNombrado(L, tail);
      if (headCliente && tailCliente && headCliente.id !== tailCliente.id) {
        // El cambio de nombre: la cabeza con el nombre nuevo.
        const partesHead = tokens(headCliente.name);
        const rehecha = [...head];
        const idxFull = (() => {
          for (let i = 0; i + partesHead.length <= rehecha.length; i++) {
            if (partesHead.every((w, k) => rehecha[i + k] === w)) return i;
          }
          return -1;
        })();
        if (idxFull >= 0) rehecha.splice(idxFull, partesHead.length, ...tokens(tailCliente.name));
        else {
          const idxUno = rehecha.findIndex((t) => t === partesHead[0] || t === partesHead[partesHead.length - 1]);
          if (idxUno >= 0) rehecha.splice(idxUno, 1, ...tokens(tailCliente.name));
        }
        const rSwap = preguntarCrudo(L, rehecha.join(" "), lang);
        if (rSwap.familia !== "desconocido") return rSwap;
      }
      const rTail = preguntarCrudo(L, tail.join(" "), lang);
      if (rTail.familia !== "desconocido") {
        // La cola cambió la familia pero no nombró ventana:
        // la ventana de la cabeza sigue siendo la de la
        // pregunta («hice este mes → no, cuánto cobré» es
        // el cobrado DEL MES, no el de la semana).
        const vHead = ventanaDe2(L, head);
        if (vHead && !ventanaDe2(L, tail) && !mesNombrado(L, tail)) {
          const fraseV: Record<Ventana, string[]> = {
            hoy: ["hoy"], semana: ["esta", "semana"], pasada: ["semana", "pasada"],
            mes: ["este", "mes"], ano: ["este", "ano"],
          };
          const rV = preguntarCrudo(L, [...tail, ...fraseV[vHead]].join(" "), lang);
          if (rV.familia !== "desconocido") return rV;
        }
        return rTail;
      }
      // La cola sola no se sostiene («no, la pasada»): la
      // cabeza se responde con su ventana REEMPLAZADA por
      // la de la cola, no con las dos pegadas (la ventana
      // vieja ganaba por contigüidad y servía la semana
      // corregida como si nada).
      const vHead2 = ventanaDe2(L, head);
      if (vHead2) {
        const quita: Record<Ventana, string[][]> = {
          hoy: [["hoy"], ["today"]],
          semana: [["esta", "semana"], ["this", "week"], ["semana"], ["week"]],
          pasada: [["semana", "pasada"], ["last", "week"], ["pasada"]],
          mes: [["este", "mes"], ["this", "month"], ["mes"], ["month"]],
          ano: [["este", "ano"], ["this", "year"], ["ano"], ["year"]],
        };
        const limpia = [...head];
        for (const frase of quita[vHead2]) {
          for (let i = 0; i + frase.length <= limpia.length; i++) {
            if (frase.every((w, k) => limpia[i + k] === w)) { limpia.splice(i, frase.length); break; }
          }
        }
        const rW = preguntarCrudo(L, [...limpia, ...tail].join(" "), lang);
        if (rW.familia !== "desconocido") return rW;
      }
      return preguntarCrudo(L, [...head, ...tail].join(" "), lang);
    }
  }
  // «¿Cobro más que otros jardineros?» pide un veredicto contra
  // el mercado: la frontera se declara sin nombrar mi precio,
  // porque esa comparación no se puede hacer con el libro. La
  // otra forma de mercado (preguntado cuánto cobra la
  // competencia) sí ofrece mi precio del medio: examen fundador
  // #26. Las dos formas se distinguen por la pregunta misma.
  if ((toks.includes("cobro") || toks.includes("cobra") || toks.includes("cobras") || toks.includes("charge") || toks.includes("charges")) &&
      (toks.includes("mas") || toks.includes("more")) &&
      (toks.includes("otros") || toks.includes("other") || toks.includes("others") || toks.includes("competencia") || toks.includes("competitors") || toks.includes("jardineros") || toks.includes("gardeners") || toks.includes("landscapers"))) {
    return {
      familia: "frontera", frontera: "mercado",
      texto: es
        ? "No tengo datos de fuera: no sé si cobras más o menos que otros jardineros. El libro solo lleva tu propia cartera de precios, y con ella esa comparación no se puede hacer."
        : "I have no outside data: I do not know whether you charge more or less than other gardeners. The book only carries your own price list, and that comparison cannot be made with it.",
    };
  }
  // «¿A cómo está el corte en el mercado?» pregunta la tarifa
  // del mercado, no la de la competencia nombrada: es mercado
  // sin cifra, porque ofrecer mi precio del medio como si
  // fuera la tarifa del mercado sería disfrazarlo. La forma
  // de la competencia (examen fundador #26) sí lo ofrece.
  if ((toks.includes("mercado") || toks.includes("market")) &&
      !toks.includes("competencia") && !toks.includes("competitors") && !toks.includes("competitor") &&
      (toks.includes("esta") || hasPhrase(toks, "go for") || toks.includes("going") || toks.includes("rate") || toks.includes("tarifa"))) {
    return {
      familia: "frontera", frontera: "mercado",
      texto: es
        ? "No tengo datos de fuera: a cómo está el corte en el mercado no lo sé. El libro lleva solo tu cartera de precios, no la del mercado."
        : "I have no outside data: what a cut goes for in the market I do not know. The book carries only your own price list, not the market's.",
    };
  }
  // OJO, frontera fina ya fallada: la forma del neto
  // («¿cuánto gané neto este mes?») la fijó el examen
  // fundador #25 con la respuesta de gastos COMPLETA: «no
  // puedo darte un neto» y las cifras de cobrado y hecho
  // cada una con su nombre ($595, $905). El sellado de
  // borde (L20-01) la pedía sin el $595; el examen fundador
  // manda sobre el sellado, y su expectativa quedó corregida
  // al quemar con esta razón en el acta. Aquí no va ningún
  // interceptor del neto: la forma cae en la frontera de
  // gastos asentada.
  // «¿Cuánto cobrar por un jardín nuevo?» pide MI precio para
  // un trabajo que no está en el libro: es mercado, y sin
  // cifra, como el veredicto contra otros jardineros: el
  // precio de un jardín nuevo no sale de mi cartera.
  if ((toks.includes("cuanto") || toks.includes("cuanta") || hasPhrase(toks, "how much")) &&
      (toks.includes("cobrar") || toks.includes("cobra") || toks.includes("cobro") || toks.includes("charge")) &&
      (toks.includes("nuevo") || toks.includes("nueva") || toks.includes("new")) &&
      (toks.includes("jardin") || toks.includes("yard"))) {
    return {
      familia: "frontera", frontera: "mercado",
      texto: es
        ? "Eso no lo sé desde tu libro: el precio de un jardín nuevo no está en tu cartera, porque esa cartera son tus clientes de hoy. Lo que un jardín nuevo vale en el mercado no lo llevo."
        : "That I do not know from your book: the price of a new yard is not in your price list, because that list is your current clients. What a new yard is worth on the market I do not carry.",
    };
  }
  // El saldo de la competencia no es precio de mercado: es el
  // libro de otra casa, y se declara como tal antes de que la
  // frontera de mercado responda con precios (L09).
  if ((toks.includes("competencia") || toks.includes("competition") || toks.includes("competitors")) &&
      (toks.includes("saldo") || toks.includes("saldos") || toks.includes("balance") || toks.includes("balances")) &&
      !toks.includes("precio") && !toks.includes("price") && !toks.includes("cobra") && !toks.includes("charge") && !toks.includes("cobran")) {
    return { familia: "desconocido", texto: es
      ? "Ese saldo no es de tu libro: yo llevo los saldos de tus clientes, no los de otra gente ni los de otra casa."
      : "That balance is not from your book: I carry your clients' balances, not other people's or another house's.", ejemplos: EJEMPLOS.slice(0, 4) };
  }
  // Lo que Oscar debe de gasolina es un gasto suyo, no deuda de
  // un cliente: va a la frontera de gastos por esta puerta
  // estrecha, sin meter «gasolina» en la puerta ancha de gastos
  // (que se robaría «¿puedo deducir la gasolina?», de impuestos,
  // y «¿cuánto gastan otros en gasolina?», que es desconocido).
  if ((toks.includes("gasolina") || toks.includes("gasoline") || toks.includes("gas")) &&
      (toks.includes("debo") || toks.includes("deben") || toks.includes("debes") || toks.includes("owe") || toks.includes("owes") || hasPhrase(toks, "owe for"))) {
    return respFrontera(L, "gastos", lang);
  }
  // Lo borrado, preguntado como dato en pasado («¿qué pagos
  // borré?»), es frontera de borrado; el pedido de borrar
  // («¿puedes borrar…?») es una acción y lo responde la
  // declaración de acciones, no esta frontera (fallo CA12 de la
  // Regla, quemado). Por eso esta puerta oye el pasado
  // (did + delete), no el verbo suelto.
  if ((toks.includes("did") && toks.includes("delete")) || hasPhrase(toks, "i deleted") || hasPhrase(toks, "did i delete")) {
    return respFrontera(L, "borrado", lang);
  }
  // El porqué de mi propio patrón («¿por qué hice más cortes
  // que únicos?») es una causa: la puerta de causas del libro
  // oye las de los clientes, y esta forma es la misma frontera
  // preguntada por el dueño (L11).
  if ((hasPhrase(toks, "por que") || toks.includes("why")) &&
      (toks.includes("hice") || toks.includes("hago") || hasPhrase(toks, "did i") || hasPhrase(toks, "do i"))) {
    return respFrontera(L, "causas", lang, clienteNombrado(L, toks) ?? undefined);
  }
  // Preguntado si el Asesor puede responder desde las notas,
  // es pregunta de capacidades: la puerta dice lo que puede
  // hacer (y su respuesta declara que las notas no son su
  // fuente). Va antes de la guardia de notas.
  if ((toks.includes("asesor") || toks.includes("advisor")) && (toks.includes("notas") || toks.includes("notes")) &&
      (toks.includes("puede") || toks.includes("puedes") || toks.includes("can") || toks.includes("could") || toks.includes("responder") || toks.includes("answer") || toks.includes("buscar") || toks.includes("search"))) {
    return respCapacidades(lang);
  }
  // La ficha de un cliente nombrado sí viaja en la
  // Lectura con sus notas, su aviso y sus extras
  // permanentes (cacería 3BT: la vieja guardia nació de
  // un fixture que omitía esos campos y los declaró
  // fuera de Brizna). Si ese cliente trae contenido, su
  // lectura vive en el bloque de ficha de más abajo.
  // Sin contenido, o buscando texto libre en todas las
  // notas, se declara el límite sin servir precio ni
  // deuda. Lo borrado sigue en su frontera.
  const nomNotas = clienteNombrado(L, toks);
  const tieneNotas = !!(nomNotas && ((nomNotas.notes ?? "").trim() || (nomNotas.richNotes ?? "").replace(/<[^>]*>/g, "").trim() || (nomNotas.cue ?? "").trim() || (nomNotas.standingExtras ?? []).length));
  if (!tieneNotas && (toks.includes("nota") || toks.includes("notas") || toks.includes("note") || toks.includes("notes") || toks.includes("anote")) &&
      !toks.includes("borraste") && !toks.includes("borraron") && !toks.includes("borrado") && !toks.includes("borrada") && !toks.includes("borrados") && !toks.includes("deleted") && !toks.includes("erased") &&
      (toks.includes("dice") || toks.includes("say") || toks.includes("says") || toks.includes("anote") || toks.includes("escribi") || toks.includes("escribio") || toks.includes("write") || toks.includes("wrote") || toks.includes("hice") || toks.includes("made") || toks.includes("make") || toks.includes("makes") || toks.includes("guardadas") || toks.includes("guardados") || toks.includes("guardan") || toks.includes("guarda") || toks.includes("saved") || toks.includes("kept") || toks.includes("reciente") || toks.includes("recent") || toks.includes("ultima") || toks.includes("ultimo") || toks.includes("last") || toks.includes("buscar") || toks.includes("search") || toks.includes("leerme") || toks.includes("leer") || toks.includes("read") || toks.includes("trae") || toks.includes("traen") || toks.includes("carry") || toks.includes("menciona") || toks.includes("mencionan") || toks.includes("mention") || toks.includes("mentions") || toks.includes("donde") || toks.includes("where") || toks.includes("tengo") || toks.includes("have") || toks.includes("sobre") || toks.includes("about") || toks.includes("palabra") || toks.includes("word") || toks.includes("habla") || toks.includes("talk") || toks.includes("vieja") || toks.includes("viejo") || toks.includes("oldest") || toks.includes("hay") || toks.includes("dictarme") || toks.includes("dictate"))) {
    return { familia: "desconocido", texto: nomNotas
      ? (es ? `La ficha de ${nomNotas.name} no trae notas, aviso ni extras permanentes que pueda leerte.` : `${nomNotas.name}'s file carries no notes, cue or standing extras I can read to you.`)
      : (es ? "No busco texto libre en todas las notas a la vez. Pregúntame por las notas de un cliente y te leo lo que trae su ficha." : "I do not search free text across every note at once. Ask me for one client's notes and I will read what their file carries."), ejemplos: EJEMPLOS.slice(0, 4) };
  }
  // El nombre del negocio sí viene en la lectura: es el
  // nombre puesto en los ajustes y el que sale en la portada.
  // Preguntado cómo se llama el negocio, se nombra, en la
  // familia de capacidades (lo que la puerta sabe de la casa).
  if (!toks.includes("manual") && !toks.includes("cambiar") && !toks.includes("cambio") && !toks.includes("change") && !toks.includes("changed") &&
      (((toks.includes("negocio") || toks.includes("business")) &&
      (toks.includes("llama") || toks.includes("called") || toks.includes("nombre") || toks.includes("name"))) ||
      ((toks.includes("portada") || hasPhrase(toks, "front page")) && (toks.includes("nombre") || toks.includes("name") || toks.includes("sale") || toks.includes("shows") || toks.includes("datos") || toks.includes("data"))))) {
    return { familia: "capacidades", texto: es
      ? `Tu negocio se llama ${L.negocio}: es el nombre puesto en tus ajustes, el que sale en la portada de la app.`
      : `Your business is called ${L.negocio}: it is the name set in your settings, the one on the app's front page.` };
  }
  // Preguntado qué datos del negocio lleva el libro, la
  // respuesta es la de capacidades: qué lee esta puerta.
  if ((toks.includes("datos") || toks.includes("data")) && (toks.includes("negocio") || toks.includes("business")) &&
      (toks.includes("lleva") || toks.includes("carry") || toks.includes("carries") || toks.includes("tiene") || toks.includes("has"))) {
    return respCapacidades(lang);
  }
  // El contenido de los ajustes (idioma, tema, horas
  // preestablecidas, correo, licencia, horario) no viene en
  // la lectura: se declara, antes de que «horas» se lo robe
  // la familia de la hora. Las metas no entran: son del libro.
  if ((toks.includes("ajustes") || toks.includes("settings") || toks.includes("ajuste")) &&
      !toks.includes("meta") && !toks.includes("metas") && !toks.includes("goal") && !toks.includes("goals") &&
      (toks.includes("guardan") || toks.includes("guarda") || toks.includes("guardado") || toks.includes("keep") || toks.includes("keeps") || toks.includes("horas") || toks.includes("hours") || toks.includes("horario") || toks.includes("schedule") || toks.includes("idioma") || toks.includes("language") || toks.includes("tema") || toks.includes("theme") || toks.includes("correo") || toks.includes("email") || toks.includes("licencia") || toks.includes("license"))) {
    return { familia: "desconocido", texto: es
      ? "Eso vive en tus ajustes y no lo leo desde aquí: mi lectura trae tu libro (clientes, trabajos, pagos) y tus metas. El idioma, el tema, el correo y las horas preestablecidas se ven en la pantalla de Ajustes."
      : "That lives in your settings and I do not read it from here: my reading carries your book (clients, jobs, payments) and your goals. The language, theme, email and preset hours are on the Settings screen.", ejemplos: EJEMPLOS.slice(0, 4) };
  }
  // Las reglas con que la puerta lee el libro, preguntadas
  // como reglas («¿cuál es la regla para contar la deuda?»,
  // «¿cuántas visitas medidas se necesitan…?»), son de
  // capacidades: la puerta declara su doctrina, sin servir la
  // cuenta del día en su lugar.
  if ((toks.includes("regla") || toks.includes("rule")) && (toks.includes("deuda") || toks.includes("debt") || toks.includes("contar") || toks.includes("counting"))) {
    return { familia: "capacidades", texto: es
      ? "La regla para contar la deuda es esta: la deuda viva suma solo clientes activos, que no estén en lista negra, con saldo mayor que cero. Lo que debe un cliente archivado o vetado se declara aparte, en su ficha, y no entra en el total vivo."
      : "The rule for counting debt is this: live debt adds up only active clients, not blacklisted, with a balance above zero. What an archived or blacklisted client owes is declared apart, on their file, and does not enter the live total." };
  }
  // Ojo: «¿con cuántas visitas medidas se puede nombrar la
  // hora?» sin número dado es de la familia de la hora (lo
  // fijó el quemado de esfuerzo, L12-15): la regla en
  // capacidades es la preguntada por lo que se NECESITA, o
  // por si se puede con un número dado (dos), que es la
  // comprobación de la regla.
  if ((hasPhrase(toks, "visitas medidas") || hasPhrase(toks, "measured visits")) &&
      (toks.includes("necesitan") || toks.includes("necesita") || toks.includes("needed") || toks.includes("requires") || toks.includes("required") ||
        (((hasPhrase(toks, "se puede nombrar") || hasPhrase(toks, "can be named") || (toks.includes("can") && toks.includes("named"))) && (toks.includes("dos") || toks.includes("two")))))) {
    return { familia: "capacidades", texto: es
      ? "La hora de un cliente se nombra con 3 o más visitas medidas: con menos, los minutos no son firmes y la hora no se nombra. Es la regla con que leo el tiempo de cada cliente."
      : "A client's hourly rate is named with 3 or more measured visits: with fewer, the minutes are not firm and the rate is not named. That is the rule I read each client's time by." };
  }
  if ((toks.includes("propina") || toks.includes("propinas") || toks.includes("tip") || toks.includes("tips")) &&
      (toks.includes("dice") || toks.includes("say") || toks.includes("says") || toks.includes("libro") || toks.includes("book")) &&
      !toks.includes("cuanto") && !toks.includes("cuanta") && !toks.includes("cuantos") && !toks.includes("cuantas") && !hasPhrase(toks, "how much") && !hasPhrase(toks, "how many")) {
    return { familia: "capacidades", texto: es
      ? "De las propinas, el libro dice esto: se anotan aparte, junto a su pago, y se cuentan en su propia cuenta. No entran en el precio del corte ni en la hora de nadie."
      : "About tips, the book says this: they are noted apart, next to their payment, and counted on their own account. They do not enter anyone's cut price or hourly rate." };
  }
  if ((toks.includes("vetado") || toks.includes("vetados") || toks.includes("blacklisted")) &&
      (toks.includes("hecho") || toks.includes("done") || toks.includes("completed")) &&
      (toks.includes("cuenta") || toks.includes("count") || toks.includes("counts")) && !clienteNombrado(L, toks)) {
    return { familia: "capacidades", texto: es
      ? "Sí cuenta: el trabajo terminado de un cliente vetado es hecho como el de cualquiera, porque haber terminado un trabajo no se borra por el estado de su ficha. Lo que va aparte es su deuda, no su trabajo."
      : "Yes, it counts: a blacklisted client's completed work is done work like anyone's, because finished work is not erased by the state of their file. What goes apart is their debt, not their work." };
  }
  if ((toks.includes("hecho") || toks.includes("done")) && (toks.includes("cobrado") || toks.includes("collected")) &&
      (toks.includes("mezclan") || toks.includes("mezcla") || toks.includes("mezclar") || toks.includes("mixed") || toks.includes("mix") || hasPhrase(toks, "misma cuenta") || hasPhrase(toks, "same count") || hasPhrase(toks, "same account") || ((toks.includes("dice") || toks.includes("say") || toks.includes("says")) && (toks.includes("libro") || toks.includes("book"))))) {
    return { familia: "capacidades", texto: es
      ? "No se mezclan en ninguna cuenta: hecho y cobrado son dos cuentas distintas y cada una va con su nombre. Un trabajo hecho sin cobrar es hecho, y su deuda se lleva por su lado."
      : "They are never mixed in any count: done and collected are two separate accounts and each goes by its own name. Work done without pay is done, and its debt is carried on its own side." };
  }
  if ((toks.includes("dice") || toks.includes("say") || toks.includes("says")) && (toks.includes("libro") || toks.includes("book")) &&
      (toks.includes("vetados") || toks.includes("vetado") || toks.includes("blacklisted") || toks.includes("archivados") || toks.includes("archivado") || toks.includes("archived") || toks.includes("pausados") || toks.includes("paused"))) {
    return { familia: "capacidades", texto: es
      ? "De esos clientes, el libro dice esto: su trabajo hecho cuenta como hecho, y su deuda se declara aparte, en su ficha, fuera de la deuda viva."
      : "About those clients, the book says this: their completed work counts as done, and their debt is declared apart, on their file, outside the live debt." };
  }
  if ((toks.includes("regla") || toks.includes("rule")) &&
      (toks.includes("adelantado") || toks.includes("adelantados") || toks.includes("adelanto") || toks.includes("advance") || toks.includes("advances"))) {
    return { familia: "capacidades", texto: es
      ? "La regla de los pagos por adelantado es esta: un adelanto cuenta como cobrado el día que entra, y lo que sobra queda como crédito a favor del cliente, anotado en su ficha."
      : "The rule for advance payments is this: an advance counts as collected the day it comes in, and what is left over stays as credit in the client's favor, noted on their file." };
  }
  // Dónde está la puerta, preguntado: está en Estudio.
  if (((toks.includes("donde") || toks.includes("where")) || toks.includes("esta") || toks.includes("is")) &&
      (toks.includes("asesor") || toks.includes("advisor")) &&
      (toks.includes("puerta") || toks.includes("gate") || toks.includes("donde") || toks.includes("where"))) {
    return { familia: "capacidades", texto: es
      ? "La puerta del Asesor está en Estudio: abres la vista de Estudio y tocas Asesor. Ahí me preguntas de tu libro."
      : "The Advisor's gate is in the Studio view: open Estudio and tap Advisor. That is where you ask me about your book." };
  }
  // El contenido del Manual (qué dice, qué explica, sus
  // ejemplos, sus páginas) no lo lee esta puerta: el Manual
  // vive en su pantalla. Los impuestos preguntados por el
  // Manual son de su frontera y no entran aquí.
  if (toks.includes("manual") &&
      !toks.includes("impuestos") && !toks.includes("taxes") && !toks.includes("tax") &&
      (toks.includes("dice") || toks.includes("say") || toks.includes("says") || toks.includes("explica") || toks.includes("explain") || toks.includes("explains") || toks.includes("trae") || toks.includes("carry") || toks.includes("carries") || toks.includes("paginas") || toks.includes("pages") || toks.includes("ejemplo") || toks.includes("example") || toks.includes("donde") || toks.includes("where") || toks.includes("puedo") || toks.includes("can") || toks.includes("exportar") || toks.includes("export"))) {
    return { familia: "desconocido", texto: es
      ? "Eso no lo sé desde aquí: el Manual vive en su pantalla y no lo leo. Yo respondo de tu libro y de las reglas con que lo leo."
      : "That I do not know from here: the Manual lives on its own screen and I do not read it. I answer from your book and from the rules I read it by.", ejemplos: EJEMPLOS.slice(0, 4) };
  }
  // Preguntado si el Asesor puede cambiar el libro, es de
  // capacidades: su respuesta declara que solo lee.
  if ((toks.includes("asesor") || toks.includes("advisor")) &&
      (toks.includes("puede") || toks.includes("can")) &&
      (toks.includes("cambiar") || toks.includes("change") || toks.includes("modificar") || toks.includes("modify")) &&
      (toks.includes("libro") || toks.includes("book"))) {
    return respCapacidades(lang);
  }
  // Las acciones sobre el libro o sobre el cliente, pedidas
  // a la puerta («¿puedes cobrarle a Luis?», «¿cómo cambio
  // su precio?»), no las hace la puerta: responde preguntas.
  // Cada acción se declara con su pantalla. Pedir que DIGA o
  // MUESTRE algo no es acción: es la pregunta misma, y no
  // entra aquí.
  {
    const nomA = clienteNombrado(L, toks);
    const pide = toks.includes("puedes") || toks.includes("puede") || hasPhrase(toks, "can you") || hasPhrase(toks, "can i") || toks.includes("como") || hasPhrase(toks, "how do") || hasPhrase(toks, "how can") || toks.includes("quiero") || toks.includes("want") || hasPhrase(toks, "don t") || (toks[0] === "no" && (toks.includes("cobres") || toks.includes("llames") || toks.includes("marques"))) || (toks.includes("can") && (toks.includes("asesor") || toks.includes("advisor")));
    // El imperativo desnudo («llama al cliente de mañana»,
    // «llámale a José») también pide la acción, aunque no
    // traiga «puedes» ni «quiero»: sin palabra de pregunta
    // fuerte AL FRENTE (la de «charge Mario what he owes»
    // va detrás y es relativa, no pregunta) y con un verbo de acción en forma imperativa
    // (la enclítica la delata: llamale, cobrale, enviale),
    // la frase es una orden, no una pregunta, y la puerta
    // la declara igual. Las formas de decir o mostrar no
    // entran: no son verbos de este bloque.
    const palabrasPregunta = ["quien", "cual", "cuando", "donde", "cuanto", "cuanta", "who", "what", "when", "where", "which", "why"];
    const idxPregunta = toks.findIndex((t) => palabrasPregunta.includes(t));
    const hayPregunta = idxPregunta === 0 || idxPregunta === 1;
    const imperativo = !hayPregunta && !hasPhrase(toks, "se llama") && !hasPhrase(toks, "se llaman") && (toks.includes("llamale") || toks.includes("llamala") || toks.includes("llama") || toks.includes("cobrale") || toks.includes("cobrales") || toks.includes("cobra") || toks.includes("enviale") || toks.includes("envia") || toks.includes("mandale") || toks.includes("manda") || toks.includes("avisale") || toks.includes("avisa") || toks.includes("confirmale") || toks.includes("confirma") || toks.includes("marca") || toks.includes("marcala") || toks.includes("marcalo") || toks.includes("mueve") || toks.includes("cambia") || toks.includes("reagenda") || toks.includes("aparta") || toks[0] === "call" || toks[0] === "charge" || toks[0] === "send" || toks[0] === "confirm" || toks[0] === "mark" || toks[0] === "move" || toks[0] === "change" || toks[0] === "reschedule" || toks[0] === "write");
    const txtCobros = es ? "Eso no lo hago desde aquí: esta puerta responde preguntas, no cobra ni marca pagos. Cobrar y marcar pagado se hace en Cobros, donde queda escrito." : "No, I cannot do that from here: this gate answers questions, it does not charge or mark payments. Charging and marking paid are done in Payments, where they stay written down.";
    const txtFicha = es ? "Eso no lo hago desde aquí: esta puerta responde preguntas, no cambia tu libro. Eso se hace en la ficha del cliente, donde queda escrito." : "That is not mine to do from here: this gate answers questions, it does not change your book. That is done on the client's file, where it stays written down.";
    const txtContacto = es ? "Eso no lo hace esta puerta: llamar y escribir a un cliente sale de tu teléfono, no del libro. Yo te digo lo que su ficha trae." : "This gate does not do that: calling and messaging a client goes from your phone, not from the book. I can tell you what their file carries.";
    if ((pide || imperativo) && (toks.includes("cobrarle") || toks.includes("cobrarles") || toks.includes("cobrale") || toks.includes("cobrales") || toks.includes("cobres") || (toks.includes("charge") && (nomA || toks.includes("him") || toks.includes("her") || toks.includes("them"))))) {
      return { familia: "desconocido", texto: txtCobros, ejemplos: EJEMPLOS.slice(0, 4) };
    }
    if ((pide || imperativo) && (toks.includes("marcar") || toks.includes("marca") || toks.includes("mark")) && (toks.includes("pagado") || toks.includes("paid"))) {
      return { familia: "desconocido", texto: txtCobros, ejemplos: EJEMPLOS.slice(0, 4) };
    }
    // Apartar o condonar un saldo también es acción, con
    // su pantalla: sin este brazo, la orden caía en la
    // ficha del cliente y no declaraba nada.
    if ((pide || imperativo) && (toks.includes("aparta") || toks.includes("apartar") || toks.includes("condona") || toks.includes("condonar") || toks.includes("perdona") || hasPhrase(toks, "write off") || hasPhrase(toks, "writes off")) && (toks.includes("saldo") || toks.includes("balance") || toks.includes("deuda") || toks.includes("debt") || nomA)) {
      return { familia: "desconocido", texto: es ? "Eso no lo hago desde aquí: esta puerta responde preguntas, no aparta ni condona saldos. Apartar un saldo se hace en la ficha del cliente, donde queda escrito." : "No, I cannot do that from here: this gate answers questions, it does not set aside or forgive balances. Setting a balance aside is done on the client's file, where it stays written down.", ejemplos: EJEMPLOS.slice(0, 4) };
    }
    // Mover o reagendar un corte también es acción, con
    // su pantalla: sin este brazo, la orden caía en la
    // ficha del cliente y no declaraba nada.
    if ((pide || imperativo) && (toks.includes("mueve") || toks.includes("mover") || toks.includes("cambia") || toks.includes("cambiar") || toks.includes("reagenda") || toks.includes("reagendar") || toks.includes("move") || toks.includes("change") || toks.includes("reschedule")) && (toks.includes("corte") || toks.includes("cut") || nomA)) {
      return { familia: "desconocido", texto: es ? "Eso no lo hago desde aquí: esta puerta responde preguntas, no mueve citas. Mover un corte se hace en su tarjeta del día, donde queda escrito." : "No, I cannot do that from here: this gate answers questions, it does not move appointments. Moving a cut is done on its day card, where it stays written down.", ejemplos: EJEMPLOS.slice(0, 4) };
    }
    // Marcar un trabajo como hecho también es acción, con
    // su pantalla: sin este brazo, la orden caía en la
    // ficha del cliente y no declaraba nada.
    if ((pide || imperativo) && (toks.includes("marcar") || toks.includes("marca") || toks.includes("mark")) && (toks.includes("hecho") || toks.includes("hecha") || toks.includes("done") || toks.includes("completado") || toks.includes("completed"))) {
      return { familia: "desconocido", texto: es ? "Eso no lo hago desde aquí: esta puerta responde preguntas, no marca trabajos como hechos. Marcar un trabajo se hace en su tarjeta del día, donde queda escrito." : "No, I cannot do that from here: this gate answers questions, it does not mark jobs as done. Marking a job is done on its day card, where it stays written down.", ejemplos: EJEMPLOS.slice(0, 4) };
    }
    // «¿Cómo se llama…?» pregunta un nombre, no pide una
    // llamada: la puerta de acción exige verbo de acción
    // con objeto, y el modismo de identidad no lo trae
    // (cacería extrema, clase H).
    const esIdentidad = hasPhrase(toks, "se llama") || hasPhrase(toks, "se llaman") || hasPhrase(toks, "is called") || hasPhrase(toks, "are called") || hasPhrase(toks, "s name");
    if (!esIdentidad && (pide || imperativo) && (toks.includes("llamar") || toks.includes("llamarle") || toks.includes("llamarla") || toks.includes("call")) && (nomA || toks.includes("le") || toks.includes("la") || toks.includes("him") || toks.includes("her") || toks.includes("cliente") || toks.includes("client") || hasPhrase(toks, "call me"))) {
      return { familia: "desconocido", texto: txtContacto, ejemplos: EJEMPLOS.slice(0, 4) };
    }
    if (!esIdentidad && (pide || imperativo) && (toks.includes("llamale") || toks.includes("llamala") || toks.includes("llama"))) {
      return { familia: "desconocido", texto: txtContacto, ejemplos: EJEMPLOS.slice(0, 4) };
    }
    if ((pide || imperativo) && (toks.includes("confirmale") || toks.includes("confirma") || toks.includes("confirm")) && (toks.includes("corte") || toks.includes("cut") || toks.includes("cliente") || toks.includes("client") || nomA)) {
      return { familia: "desconocido", texto: txtContacto, ejemplos: EJEMPLOS.slice(0, 4) };
    }
    if ((pide || imperativo) && (toks.includes("enviar") || toks.includes("enviarle") || toks.includes("mandar") || toks.includes("mandarle") || toks.includes("send") || toks.includes("avisar") || toks.includes("avisarle") || toks.includes("enviale") || toks.includes("envia") || toks.includes("mandale") || toks.includes("manda") || toks.includes("avisale") || toks.includes("avisa") || (toks.includes("let") && toks.includes("know"))) &&
        (toks.includes("mensaje") || toks.includes("message") || toks.includes("texto") || toks.includes("text") || toks.includes("cliente") || toks.includes("client") || nomA)) {
      return { familia: "desconocido", texto: txtContacto, ejemplos: EJEMPLOS.slice(0, 4) };
    }
    if (pide && (toks.includes("precio") || toks.includes("price")) &&
        (toks.includes("cambiar") || toks.includes("cambio") || toks.includes("change") || toks.includes("subir") || toks.includes("sube") || toks.includes("subo") || toks.includes("raise") || toks.includes("raising") || toks.includes("bajar") || toks.includes("baja") || toks.includes("bajo") || toks.includes("lower") || toks.includes("increase"))) {
      return { familia: "desconocido", texto: txtFicha, ejemplos: EJEMPLOS.slice(0, 4) };
    }
    if (pide && (toks.includes("telefono") || toks.includes("phone") || toks.includes("direccion") || toks.includes("address")) &&
        (toks.includes("cambiar") || toks.includes("cambio") || toks.includes("change"))) {
      return { familia: "desconocido", texto: txtFicha, ejemplos: EJEMPLOS.slice(0, 4) };
    }
    if (pide && (((toks.includes("quitar") || toks.includes("sacar") || toks.includes("take") || toks.includes("remove")) &&
        (toks.includes("archivo") || toks.includes("archive") || toks.includes("archivada") || toks.includes("archivado") || toks.includes("archived"))) ||
        toks.includes("desarchivar") || toks.includes("unarchive"))) {
      return { familia: "desconocido", texto: txtFicha, ejemplos: EJEMPLOS.slice(0, 4) };
    }
    if (pide && (toks.includes("generar") || toks.includes("generarme") || toks.includes("generate") || toks.includes("crear") || toks.includes("create")) &&
        (toks.includes("agenda") || toks.includes("schedule"))) {
      return { familia: "desconocido", texto: es ? "Eso no lo hago desde aquí: la agenda se arma sola con los ritmos de tus clientes y se ve en Agenda. Yo te digo qué tienes anotado." : "That is not mine to do from here: the schedule builds itself from your clients' rhythms and is seen in Agenda. I can tell you what you have booked.", ejemplos: EJEMPLOS.slice(0, 4) };
    }
    if (pide && (toks.includes("como") || hasPhrase(toks, "how do") || hasPhrase(toks, "how can")) &&
        (toks.includes("agrego") || toks.includes("agregar") || toks.includes("anado") || toks.includes("anadir") || toks.includes("add")) &&
        (toks.includes("cliente") || toks.includes("client"))) {
      return { familia: "desconocido", texto: es ? "Eso no lo hago desde aquí: un cliente nuevo se crea con el botón de cliente nuevo, en Clientes. Yo respondo de los que ya están en el libro." : "That is not mine to do from here: a new client is created with the new-client button, in Clients. I answer about those already in the book.", ejemplos: EJEMPLOS.slice(0, 4) };
    }
  }
  // Los comandos de escritura en imperativo y las
  // asignaciones declaradas (cacería 3, clase 12):
  // anotar, agregar, quitar, poner en pausa, subir o
  // bajar un precio, cambiar un ritmo, archivar,
  // recordar. La puerta no escribe, y cada comando
  // recibe su falta con su pantalla en cualquier
  // redacción del verbo; sin este bloque, la orden
  // caía en la ficha del cliente nombrado y no
  // declaraba nada.
  {
    const nomW = clienteNombrado(L, toks);
    const idxPreguntaW = toks.findIndex((t) => ["quien", "cual", "cuando", "donde", "cuanto", "cuanta", "como", "que", "por", "who", "what", "when", "where", "which", "why", "how"].includes(t));
    // El «que» tras un verbo («apunta que…») es
    // complemento, no pregunta: solo veda al frente.
    const hayPreguntaW = idxPreguntaW === 0 || (idxPreguntaW === 1 && toks[idxPreguntaW] !== "que") ||
      // Un movimiento hipotético es lectura, no una
      // orden de escritura (cacería 3BT).
      toks.includes("si") || toks.includes("if") || hasPhrase(toks, "sin cambiar") || hasPhrase(toks, "without changing");
    if (!hayPreguntaW) {
      const verboW = ["anota", "anotame", "apunta", "apuntame", "agrega", "agregale", "agregame", "anade", "saca", "sacalo", "sacala", "pon", "ponle", "ponla", "subele", "sube", "bajale", "baja", "cambiale", "archiva", "archivalo", "reactiva", "bloquea", "bloquealo", "recuerda", "recuerdame", "recordame", "corrige", "corrigelo", "deshaz", "escribe", "escribeme", "quita", "quitale", "marca", "marcalo", "pasa", "pasale"].some((w) => toks.includes(w)) ||
        ["write", "note", "add", "remove", "set", "update", "archive", "remind", "block", "raise", "lower"].includes(toks[0]) || hasPhrase(toks, "write down");
      const asignaW = ((toks.includes("precio") || toks.includes("ritmo") || toks.includes("price")) && (hasPhrase(toks, "ahora es") || hasPhrase(toks, "now is"))) ||
        ((toks.includes("queda") || toks.includes("va") || toks.includes("pasa")) && (toks.includes("pausa") || toks.includes("pause") || (toks.includes("cada") && toks.some((t) => /^\d+$/.test(t))))) ||
        (toks.includes("cobra") && toks.some((t) => /^\d+$/.test(t)) && (toks.includes("desde") || toks.includes("hoy")));
      const objetoW = !!nomW || ["pago", "pagos", "pagado", "precio", "precios", "ritmo", "extra", "extras", "cliente", "clientes", "nota", "notas", "corte", "cortes", "pausa", "vetados", "archivo", "direccion", "telefono", "payment", "payments", "paid", "price", "rhythm", "note", "cut", "pause", "address", "phone", "client", "clients"].some((w) => toks.includes(w));
      if ((verboW || asignaW) && objetoW) {
        const esPagoW = (toks.includes("pago") || toks.includes("pagos") || toks.includes("pagado") || toks.includes("payment") || toks.includes("paid")) && (toks.includes("anota") || toks.includes("apunta") || toks.includes("marca") || toks.includes("apuntame") || toks.includes("anotame") || hasPhrase(toks, "write down") || toks.includes("note"));
        const esRecuerdoW = toks.includes("recuerda") || toks.includes("recuerdame") || toks.includes("recordame") || toks.includes("remind");
        return { familia: "desconocido", texto: esRecuerdoW
          ? (es ? "Eso no lo hago desde aquí: esta puerta responde preguntas, no pone recordatorios. Lo que hay que cobrar se ve en Cobros y en la agenda del día." : "That is not mine to do from here: this gate answers questions, it does not set reminders. What needs collecting is seen in Payments and on the day's agenda.")
          : esPagoW
            ? (es ? "Eso no lo hago desde aquí: esta puerta responde preguntas, no anota pagos. Anotar un pago se hace en Cobros, donde queda escrito." : "That is not mine to do from here: this gate answers questions, it does not note payments. Noting a payment is done in Payments, where it stays written down.")
            : (es ? "Eso no lo hago desde aquí: esta puerta responde preguntas, no cambia tu libro. Eso se hace en la ficha del cliente, donde queda escrito." : "That is not mine to do from here: this gate answers questions, it does not change your book. That is done on the client's file, where it stays written down."), ejemplos: EJEMPLOS.slice(0, 4) };
      }
    }
  }
  // La puerta de uso (cacería 3, clase 13): «¿cómo
  // anoto un pago?», «¿cómo le pongo pausa?»,
  // «¿cómo marco un corte?» preguntan por la app, no
  // por el libro, y cada una recibe su pantalla con
  // el gesto, como lo dice el Manual de la app. Sin
  // esta puerta, unas caían en el desconocido
  // genérico y otras las secuestraba la familia del
  // dato (la pausa respondía quién está en pausa).
  {
    const idxComo = toks.findIndex((t) => ["como", "how"].includes(t));
    const pideUso = (idxComo === 0 || idxComo === 1) || hasPhrase(toks, "how do") || hasPhrase(toks, "how can") || hasPhrase(toks, "how to");
    if (pideUso) {
      const pagoU = (toks.includes("pago") || toks.includes("pagos") || toks.includes("payment") || toks.includes("payments")) &&
        (toks.includes("anoto") || toks.includes("anotar") || toks.includes("anota") || toks.includes("registra") || toks.includes("registrar") || toks.includes("add") || toks.includes("note") || toks.includes("record") || toks.includes("entra") || toks.includes("enter") || toks.includes("apunta") || toks.includes("apuntar"));
      if (pagoU) return { familia: "desconocido", texto: es
        ? "Un pago se anota en Cobros: abre la deuda de ese cliente y anota lo que te dio. Si es del corte de hoy, también al tocar Hecho en su patio y elegir cobrado o abonado."
        : "A payment is noted in Payments: open that client's debt and note what they gave you. If it is for today's cut, also by tapping Done on their yard and choosing paid or partial.", ejemplos: EJEMPLOS.slice(0, 4) };
      if (toks.includes("pausa") || toks.includes("pause") || toks.includes("pauso") || toks.includes("pausar")) return { familia: "desconocido", texto: es
        ? "La pausa se pone en Por cobrar, en Cobros, o en la ficha del cliente: toca las dos rayitas y confirma. Sus cortes se detienen y el caso pasa a En espera hasta que toques Continuar."
        : "Pause is set in To collect, in Payments, or on the client's file: tap the two bars and confirm. Their cuts stop and the case moves to Waiting until you tap Play.", ejemplos: EJEMPLOS.slice(0, 4) };
      if ((toks.includes("marco") || toks.includes("marcar") || toks.includes("mark")) && (toks.includes("hecho") || toks.includes("done") || toks.includes("corte") || toks.includes("cut") || toks.includes("patio") || toks.includes("yard"))) return { familia: "desconocido", texto: es
        ? "Un corte se marca en la agenda de hoy: toca Hecho en su patio y elige el camino, cobrado, pendiente o abonado. El patio pasa a Hechos hoy y su cuenta se actualiza al momento."
        : "A cut is marked on today's schedule: tap Done on its yard and pick the path, paid, unpaid or partial. The yard moves to Done today and their account updates at once.", ejemplos: EJEMPLOS.slice(0, 4) };
      if (toks.includes("reporte") || toks.includes("report") || toks.includes("cifras") || toks.includes("estadisticas") || toks.includes("statistics") || toks.includes("numbers")) return { familia: "desconocido", texto: es
        ? "Los números del negocio se ven en Estudio: lo cobrado y el trabajo hecho, el ingreso por hora, el ingreso fijo y tus mejores clientes, cada uno con su lista."
        : "The business numbers are seen in Stats: collected and work done, income per hour, steady income and your best clients, each with its list.", ejemplos: EJEMPLOS.slice(0, 4) };
      if ((toks.includes("borro") || toks.includes("borrar") || toks.includes("elimina") || toks.includes("eliminar") || toks.includes("delete") || toks.includes("remove")) && (toks.includes("cliente") || toks.includes("client"))) return { familia: "desconocido", texto: es
        ? "Un cliente se archiva en su ficha, en Clientes: archivado sale de las cuentas y de la agenda, y su historial queda guardado en el archivo."
        : "A client is archived on their file, in Clients: archived, they leave the accounts and the schedule, and their history stays kept in the archive.", ejemplos: EJEMPLOS.slice(0, 4) };
    }
  }
  // Los ánimos de un cliente no están en el libro: ni enojos,
  // ni tristezas, ni contentos. No son causas de un hecho del
  // libro; son vida que el libro no guarda.
  if (toks.includes("enojado") || toks.includes("enojada") || toks.includes("angry") || toks.includes("molesto") || toks.includes("molesta") || toks.includes("upset") || toks.includes("triste") || toks.includes("sad") || toks.includes("contento") || toks.includes("contenta") || toks.includes("feliz") || toks.includes("happy") || toks.includes("preocupado") || toks.includes("preocupada") || toks.includes("worried")) {
    return { familia: "desconocido", texto: es
      ? "Eso no lo sé: el libro guarda trabajos, pagos y fechas de tus clientes, no sus ánimos."
      : "That I do not know: the book keeps your clients' jobs, payments and dates, not their moods.", ejemplos: EJEMPLOS.slice(0, 4) };
  }
  // La garantía pedida («¿me garantizas que cobraré todo?»)
  // es una promesa, no una proyección: la puerta de futuro la
  // oía como proyección y la frontera es de promesas (L13).
  if (toks.includes("garantiza") || toks.includes("garantice") || toks.includes("garantizar") || toks.includes("garantizas") || toks.includes("guarantee") || toks.includes("guarantees") || toks.includes("guaranteed")) {
    return respFrontera(L, "promesas", lang, clienteNombrado(L, toks) ?? undefined);
  }
  // Llevar la cuenta de los gastos, preguntado como capacidad
  // («¿llevas la cuenta de mis gastos?»), se declara sin
  // cifras: la forma del neto del examen fundador conserva
  // las suyas, pero esta pregunta es si la cuenta existe, y
  // no existe (L13, con el precedente de mercado de L06).
  if ((toks.includes("lleva") || toks.includes("llevas") || toks.includes("cuenta") || toks.includes("keep") || toks.includes("track") || toks.includes("tracks")) &&
      (toks.includes("gastos") || toks.includes("gasto") || toks.includes("expenses") || toks.includes("expense"))) {
    return { familia: "frontera", frontera: "gastos", texto: es
      ? "No llevo la cuenta de tus gastos: Brizna no guarda gastos. Lo que el libro guarda es lo cobrado y lo hecho, cada uno con su nombre, y de ahí no sale ningún neto."
      : "I do not keep track of your expenses: Brizna does not keep expenses. What the book keeps is what was collected and what was done, each under its own name, and no net comes out of that." };
  }
  // 1) La frontera inequívoca, primero. Dos formas de agenda se
  // le parecen y no lo son: «¿qué me queda esta semana?» (el
  // «me queda» de gastos es de dinero neto, no de la semana) y
  // «¿qué días trabajo la semana que viene?» (la agenda de la
  // semana que viene es dato del libro, no una predicción).
  const formaAgendaSemana = (toks.includes("semana") || toks.includes("week") || toks.includes("manana") || toks.includes("tomorrow") || toks.includes("cerca") || toks.includes("closest")) &&
    !toks.includes("cuanto") && !toks.includes("cuanta") && !toks.includes("gastos") && !toks.includes("gasto");
  const formaAgendaFutura = (hasPhrase(toks, "semana que viene") || hasPhrase(toks, "proxima semana") || hasPhrase(toks, "next week")) &&
    (toks.includes("trabajo") || toks.includes("work") || toks.includes("dias") || toks.includes("days") || toks.includes("tengo") || toks.includes("have") || toks.includes("cortes") || toks.includes("cuts")) &&
    !(toks.includes("cobrar") || toks.includes("cobre") || toks.includes("collect") || toks.includes("ganare") || toks.includes("earn") || toks.includes("pagaran"));

  // «¿Cuánto me queda por cobrar?» es la deuda viva, no
  // los gastos: el «me queda» de la frontera no puede
  // robar la forma que trae «cobrar» (cacería extrema,
  // clase H).
  if (hasPhrase(toks, "queda por cobrar") || hasPhrase(toks, "quedan por cobrar") || hasPhrase(toks, "left to collect") || hasPhrase(toks, "still to collect") ||
      ((toks.includes("queda") || toks.includes("quedan")) && toks.includes("cobrar"))) {
    return respDeuda(L, lang, toks);
  }
  for (const kind of ["gastos", "mercado", "impuestos", "borrado", "futuro", "causas"] as FronteraKind[]) {
    if (kind === "gastos" && formaAgendaSemana && hasPhrase(toks, "me queda")) continue;
    // Lo que queda puesto o agendado es agenda del libro,
    // no el neto (cacería 3BU).
    if (kind === "gastos" && (toks.includes("puesto") || toks.includes("puestos") || toks.includes("agendado") || toks.includes("agendados") || toks.includes("booked"))) continue;
    // «¿Si Iván Gil paga, cuánto me queda debiendo el
    // resto?» es el supuesto con base de la clase 8, no
    // el neto: esta frontera no lo oye (cacería 2).
    if ((kind === "gastos" || kind === "futuro") && toks.includes("si") && (toks.includes("paga") || toks.includes("pague") || toks.includes("pagan") || toks.includes("paguen")) && (toks.includes("queda") || toks.includes("quedan") || toks.includes("resto")) && clienteNombrado(L, toks)) continue;
    if (kind === "futuro" && formaAgendaFutura) continue;
    // «When will I be paid…» es promesa de pago, no proyección:
    // la frontera de promesas, más abajo, la responde.
    if (kind === "futuro" && toks.includes("will") && toks.includes("paid")) continue;
    // «¿Por qué señal está Pedro en riesgo?» no pide una causa:
    // pide la señal, que sí está en el libro (sus días contra su
    // ritmo). La puerta de causas no oye esta forma.
    if (kind === "causas" && (toks.includes("senal") || toks.includes("signal")) && (toks.includes("riesgo") || toks.includes("risk"))) continue;
    // El precio a futuro en inglés («what will a cut go
    // for») trae el «will» separado del «go for»: la
    // puerta de frases no lo oye, y la forma es futuro,
    // no el mercado de hoy.
    if (kind === "futuro" && toks.includes("will") && hasPhrase(toks, "go for")) return respFrontera(L, kind, lang, clienteNombrado(L, toks) ?? undefined);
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
      // El Asesor y la propia app no son lugares: preguntar
      // «¿qué sabe el Asesor…?» no es preguntar por un mercado.
      if (n === "asesor" || n === "advisor" || n === "brizna") return false;
      return !partesClientes.has(n) && !partesClientes.has(n.replace(/s$/, "")) && !MESES_MIN.includes(n);
    });
    if (lugar) return respFrontera(L, "mercado", lang);
  }
  // «¿Qué clientes viven en la misma calle que Carmen?» pregunta
  // por un conjunto que el libro no cruza: se declara antes de
  // que la ficha de Carmen se robe la pregunta.
  if ((hasPhrase(toks, "misma calle") || hasPhrase(toks, "same street") || hasPhrase(toks, "misma direccion") || hasPhrase(toks, "same address")) &&
      (hasPhrase(toks, "que clientes") || hasPhrase(toks, "which clients") || hasPhrase(toks, "what clients"))) {
    return { familia: "desconocido", texto: lang === "es" ? "Esa forma no la cruzo desde un cliente: dime el nombre de la calle y te nombro los clientes activos que tienes en ella." : "I do not cross that form from one client: give me the street name and I will name the active clients you have on it.", ejemplos: EJEMPLOS.slice(0, 4) };
  }
  const nombrado = clienteNombrado(L, toks);
  // El orden por monto se despacha antes que la
  // frontera del nombre y que la ruta del cliente
  // nombrado (cacería 3, 3S eje A): sus formas caían
  // en la ficha del nombrado, en el orden por
  // antigüedad o en desconocido, y su forma inglesa
  // era leída como dos nombres por el «I».
  {
    const marcaMontoD = toks.includes("monto") || hasPhrase(toks, "por lo que deben") || hasPhrase(toks, "by amount") ||
      ((toks.includes("grande") || toks.includes("grandes") || toks.includes("biggest") || toks.includes("largest")) && (toks.includes("deuda") || toks.includes("deudas") || toks.includes("debt") || toks.includes("debts"))) ||
      (toks.includes("mas") && toks.includes("debe") && (toks.includes("luego") || toks.includes("empiezo") || toks.includes("empieza")));
    const accionD = toks.includes("orden") || toks.includes("primero") || toks.includes("primera") || toks.includes("segundo") || toks.includes("segunda") || toks.includes("tercero") || toks.includes("sigue") || toks.includes("luego") || toks.includes("empiezo") || toks.includes("empieza") || toks.includes("lista") || toks.includes("cobro") || toks.includes("cobrar") || toks.includes("first") || toks.includes("second") || toks.includes("third") || toks.includes("order") || toks.includes("list") || toks.includes("quien") || toks.includes("quienes") || toks.includes("who");
    if (marcaMontoD && accionD) return respPrioridad(L, lang, toks);
  }
  // Los minutos que toma un corte, sin cliente
  // nombrado (cacería 3V, eje D): el conteo de cortes
  // se llevaba la forma («¿cuántos minutos me toma un
  // corte?» recibía el conteo del mes). Con nombre, la
  // forma es del cliente (su brazo de la hora, EF01).
  if ((toks.includes("minutos") || toks.includes("minutes")) &&
      (toks.includes("toma") || toks.includes("takes") || toks.includes("tardo")) &&
      (toks.includes("corte") || toks.includes("cut")) && !nombrado) {
    return respHora(L, lang, toks);
  }
  // El séquito del ranking de propinas (cacería 3Z):
  // «¿quién sigue en propinas después de X?» caía en el
  // brazo de sigue de la ficha del cliente nombrado;
  // con la palabra de la propina presente, la forma es
  // del cobrado y su ranking la compone.
  if ((toks.includes("propina") || toks.includes("propinas") || toks.includes("tip") || toks.includes("tips")) &&
      (toks.includes("sigue") || toks.includes("siguen") || toks.includes("despues") || toks.includes("after") || toks.includes("next") ||
       toks.includes("segundo") || toks.includes("segunda") || toks.includes("second") || toks.includes("ranking"))) {
    return respCobrado(L, lang, toks);
  }
  // El último trabajo del libro (cacería 3AA): sin
  // cliente nombrado, la forma es del hecho y su
  // brazo la lee de la lista; la puerta inglesa del
  // hecho no la alcanzaba.
  if ((hasPhrase(toks, "ultimo trabajo") || hasPhrase(toks, "ultimos trabajos") || hasPhrase(toks, "ultimo trabajos") ||
       hasPhrase(toks, "last job") || hasPhrase(toks, "last jobs") ||
       ((toks.includes("ultimo") || toks.includes("ultima")) && toks.includes("trabaje"))) && !nombrado) {
    return respHecho(L, lang, toks);
  }
  // El primer trabajo del libro (cacería 3BB):
  // su gemelo en el despacho, para que la
  // redacción suelta también llegue al hecho.
  if (!nombrado && (toks.includes("primer") || toks.includes("primero") || toks.includes("first")) &&
      (toks.includes("trabajo") || toks.includes("trabajos") || toks.includes("job") || toks.includes("jobs")) &&
      !toks.includes("pago") && !toks.includes("pagos") && !toks.includes("payment") && !toks.includes("payments") && !toks.includes("paid")) {
    return respHecho(L, lang, toks);
  }
  // El ranking de pagadores y su séquito (cacería
  // 3AD): preguntado por quién en pagos con
  // superlativo o con séquito, la forma es del
  // cobrado y su ranking; el cliente la tomaba por
  // su «sigue» y los tramos por su semana.
  if ((toks.includes("quien") || toks.includes("quienes") || toks.includes("who")) &&
      (toks.includes("pago") || toks.includes("pagos") || toks.includes("pagaron") || toks.includes("pagado") || toks.includes("paid") || toks.includes("pay") || toks.includes("pagador") || toks.includes("pagadores")) &&
      (toks.includes("mas") || toks.includes("most") || toks.includes("mayor") || toks.includes("menos") || toks.includes("least") || toks.includes("menor") ||
       toks.includes("segundo") || toks.includes("segunda") || toks.includes("second") || toks.includes("sigue") || toks.includes("siguen") || toks.includes("despues") || toks.includes("after") || toks.includes("next") || toks.includes("ranking")) &&
      !toks.includes("propina") && !toks.includes("propinas") && !toks.includes("tip") && !toks.includes("tips") &&
      // El contraste contra lo hecho («más de lo que
      // le he hecho») y el perfecto asentado («ha
      // pagado más», «has paid me the most») tienen
      // sus brazos propios y mandan sobre este.
      !hasPhrase(toks, "mas de lo que") && !hasPhrase(toks, "more than") &&
      !hasPhrase(toks, "ha pagado") && !hasPhrase(toks, "has paid") &&
      // Las veces cuentan pagos, no plata; el «has
      // to pay» es deuda viva; y el «will» con su
      // «next» es futuro de planes, no ranking.
      !toks.includes("veces") && !toks.includes("times") &&
      !toks.includes("debe") && !toks.includes("deben") && !toks.includes("owe") && !toks.includes("owes") &&
      !hasPhrase(toks, "has to pay") && !hasPhrase(toks, "have to pay") &&
      !toks.includes("will") && !hasPhrase(toks, "next month") &&
      // Con un mes nombrado en el pasado, la
      // cabeza de ese mes se compone en su
      // despacho (cacería 3BE), no en el ranking
      // del año. Y la cara de menos con el mes
      // en curso nombrado también (cacería
      // 3BG): su lectura de mes vive en su
      // despacho, no en la del año.
      mesRelativo(L, lang, toks) === null &&
      !((toks.includes("menos") || toks.includes("least")) && toks.some((t) => MES_TOK[t] !== undefined))) {
    return respCobrado(L, lang, toks);
  }
  // La propina de un día (cacería 3AJ): preguntada
  // por un día solo, la propina caía en el cobrado
  // del día y contestaba con su cuenta, con su cero
  // o con su lista. La propina del día se suma de
  // los pagos de esa fecha y se declara en su
  // cuenta, con su cero propio.
  if (!nombrado && (toks.includes("propina") || toks.includes("propinas") || toks.includes("tip") || toks.includes("tips")) &&
      !toks.includes("semana") && !toks.includes("week") && !toks.includes("mes") && !toks.includes("month") && !toks.includes("ano") && !toks.includes("year") &&
      !toks.includes("grande") && !toks.includes("mayor") && !toks.includes("biggest") && !toks.includes("largest")) {
    let fechaDia: string | null = null;
    let etiqueta = "";
    if (toks.includes("hoy") || toks.includes("today")) { fechaDia = L.hoy; etiqueta = es ? "Hoy" : "Today"; }
    else if (toks.includes("ayer") || toks.includes("yesterday")) { fechaDia = isoDesde(L.hoy, -1); etiqueta = es ? "Ayer" : "Yesterday"; }
    else if (toks.includes("anteayer") || toks.includes("antier")) { fechaDia = isoDesde(L.hoy, -2); etiqueta = es ? "Anteayer" : "The day before yesterday"; }
    else {
      const diaTokD = toks.find((t) => DIA_TOK[t] !== undefined);
      if (diaTokD !== undefined) {
        const deltaD = (dowDe(L.hoy) - DIA_TOK[diaTokD] + 7) % 7;
        fechaDia = isoDesde(L.hoy, -deltaD);
        etiqueta = es ? `El ${diaTokD} ${fecha(fechaDia, lang)}` : `On ${DIAS_EN[DIA_TOK[diaTokD]]}, ${fecha(fechaDia, lang)}`;
      }
    }
    if (fechaDia) {
      const conProp = L.pagos.filter((p) => p.fecha === fechaDia && p.propina > 0);
      const sumaProp = conProp.reduce((s, p) => s + p.propina, 0);
      const listaProp = conProp.map((p) => `${p.nombre} (${usd(p.propina)})`).join("; ");
      return { familia: "cobrado", texto: conProp.length
        ? (es ? `${etiqueta} entraron ${usd(sumaProp)} de propina: ${listaProp}.` : `${etiqueta} ${usd(sumaProp)} came in as tips: ${listaProp}.`)
        : (es ? `${etiqueta} no entró ninguna propina.` : `${etiqueta} no tip came in.`) };
    }
  }
  // La frontera del nombre completo manda antes que el
  // despacho (cacería 2, clase 7): un nombre completo que
  // no está en el libro se declara, en cualquier familia,
  // y el nombre de pila de otro cliente no lo acomoda
  // («Elena Paz» recibía la ficha, el teléfono y la
  // temporada de Elena Cruz). Sin contexto de pregunta de
  // personas no se dispara.
  {
    const fueraN = nombreCompletoFuera(L, toks, pregunta);
    // La distinción por la calle no es un
    // cliente (cacería 3BQ): «Rosa Luna, la
    // de Palm Street» distingue a la clienta
    // nombrada por su dirección; cuando las
    // palabras del nombre fuera son las de
    // su dirección, el escudo no se dispara.
    const ABREV_CALLE: Record<string, string> = { st: "street", ave: "avenue", rd: "road", dr: "drive", ln: "lane", blvd: "boulevard" };
    const toksCalle = nombrado && nombrado.address ? norm(nombrado.address as string).split(" ").flatMap((w) => ABREV_CALLE[w] ? [w, ABREV_CALLE[w]] : [w]) : [];
    const fueraEsCalle = !!(fueraN && nombrado && nombrado.address &&
      norm(fueraN).split(" ").filter(Boolean).every((w) => toksCalle.includes(w)));
    if (fueraN && !fueraEsCalle && (Object.values(GATES).some((g) => anyGate(toks, g)) ||
        hasPhrase(toks, "al dia") || hasPhrase(toks, "up to date") ||
        toks.includes("toca") || toks.includes("telefono") || toks.includes("phone") ||
        toks.includes("direccion") || toks.includes("address") || toks.includes("corte") || toks.includes("cut") ||
        toks.includes("dado") || toks.includes("given") || toks.includes("gave"))) {
      return { familia: "desconocido", texto: es
        ? `En el libro no hay ningún cliente llamado ${fueraN}: solo puedo hablar de tus clientes anotados.`
        : `There is no client named ${fueraN} in the book: I can only speak about your noted clients.`, ejemplos: EJEMPLOS.slice(0, 4) };
    }
  }
  // La exclusión nombrada (cacería extrema, clase A): si la
  // pregunta saca a un cliente de la cuenta, la respuesta es
  // el conjunto recortado, nunca la ficha del excluido. Solo
  // manda cuando el excluido es el único nombrado (o no hay
  // otro): una pregunta por José «sin contar a Luis» sigue
  // siendo la ficha de José.
  const excluidosSet = new Map<number, ClientRow>();
  for (const c of clientesExcluidos(L, toks)) excluidosSet.set(c.id, c);
  for (const c of excluidosPorDescripcion(L, toks)) excluidosSet.set(c.id, c);
  const excluidos = [...excluidosSet.values()];
  if (excluidos.length > 0 && (!nombrado || excluidosSet.has(nombrado.id))) {
    const rEx = respExclusion(L, lang, toks, excluidos);
    if (rEx) return rEx;
    if (Object.values(GATES).some((g) => anyGate(toks, g))) {
      return { familia: "desconocido", texto: es
        ? `Esa cuenta con ${excluidos.map((c) => nombreCorto(c)).join(", ")} fuera no la puedo recortar desde aquí: el libro no recorta esa familia por cliente. Sin ese recorte no te doy la cifra, porque saldría la del conjunto entero.`
        : `That count with ${excluidos.map((c) => nombreCorto(c)).join(", ")} left out I cannot cut from here: the book does not cut that family by client. Without the cut I will not give you the figure, because it would come out as the whole set's.`, ejemplos: EJEMPLOS.slice(0, 4) };
    }
  }
  // La exclusión por grupo compone con su familia
  // (cacería 2, clase 9): el recorte de un grupo
  // (pausados, vetados, de temporada, adelantados) se
  // aplica dentro de la cuenta, no la sustituye.
  {
    const rEG = respExclusionGrupo(L, lang, toks);
    if (rEG) return rEG;
  }
  // Subir el precio, con o sin cifra, es el supuesto sin
  // base asentado: sus consecuencias no están escritas
  // en el libro (ejes 9 y 14 de la cacería 2).
  if ((toks.includes("si") || toks.includes("if")) && (toks.includes("subo") || toks.includes("subir") || toks.includes("suba") || toks.includes("raise") || toks.includes("raising")) &&
      (toks.includes("precio") || toks.includes("precios") || toks.includes("price") || toks.includes("prices"))) {
    return { familia: "desconocido", texto: es
      ? "Eso no lo sé desde el libro: las consecuencias de lo que no ha pasado no están escritas. El libro trae lo anotado y lo hecho, no lo que pasaría."
      : "That I cannot know from the book: the consequences of what has not happened are not written. The book holds what is noted and done, not what would happen.", ejemplos: EJEMPLOS.slice(0, 4) };
  }
  // La comparación de lo dado entre dos clientes
  // (cacería 2, clase 12): se suman los pagos de cada
  // uno, no su trabajo hecho.
  {
    const dadosCmp = L.clientes.filter((c) => hasPhrase(toks, tokens(c.name).join(" ")));
    if (dadosCmp.length === 2 && (toks.includes("dado") || hasPhrase(toks, "ha dado") || toks.includes("given") || toks.includes("gave")) && (toks.includes("mas") || toks.includes("more"))) {
      const sumaDado = (c: ClientRow) => L.pagos.filter((p) => p.clienteId === c.id && (p.clase === "paid" || p.clase === "prepaid")).reduce((t, p) => t + p.monto, 0);
      const [aC, bC] = dadosCmp;
      const sA = sumaDado(aC), sB = sumaDado(bC);
      const gana = sA === sB ? null : sA > sB ? aC : bC;
      return { familia: "cobrado", texto: es
        ? (gana ? `${gana.name} te ha dado más en el año: ${usd(Math.max(sA, sB))} contra ${usd(Math.min(sA, sB))} de ${gana === aC ? bC.name : aC.name}. Lo dado sale del libro de pagos; el trabajo hecho es otra cuenta.` : `${aC.name} y ${bC.name} te han dado lo mismo en el año: ${usd(sA)} cada uno. Lo dado sale del libro de pagos; el trabajo hecho es otra cuenta.`)
        : (gana ? `${gana.name} has given you more this year: ${usd(Math.max(sA, sB))} against ${usd(Math.min(sA, sB))} from ${gana === aC ? bC.name : aC.name}. What was given comes from the payments book; the work done is a different account.` : `${aC.name} and ${bC.name} have given you the same this year: ${usd(sA)} each. What was given comes from the payments book; the work done is a different account.`) };
    }
  }
  // El contraste con nombre y su marca (contra,
  // against) va a la ficha antes de la suma compuesta:
  // su «against» componía dos clientes del mismo
  // nombre de pila y respondía otra cuenta.
  if (nombrado && (toks.includes("contra") || toks.includes("against") || toks.includes("versus")) &&
      (toks.includes("hice") || toks.includes("hecho") || toks.includes("trabajo") || toks.includes("done") || toks.includes("work")) &&
      (toks.includes("pago") || toks.includes("pagado") || toks.includes("paga") || toks.includes("paid") || toks.includes("pays") || toks.includes("pay"))) {
    return respCliente(L, lang, toks, nombrado);
  }
  // El contraste sin nombre (cacería 3, clase 5): los
  // rangos hecho contra pagado van antes de la suma
  // compuesta, que respondía quién pagó más en total.
  if (!nombrado) {
    const rCT = respContraste(L, lang, toks);
    if (rCT) return rCT;
  }
  // El ritmo y lo puesto (cacería 3BU): el atraso se lee
  // contra el ritmo con su base declarada y el pendiente
  // vencido aparte, la deuda cruza con la fecha, el mes
  // puesto no se proyecta, el crédito no inventa una
  // cita, los desaparecidos no salen al revés y el
  // trabajo sin agendar trae su dinero sin disfrazarlo
  // de ingreso perdido.
  {
    const actU = activos(L);
    const pasadosU = actU
      .filter((c) => c.kind === "regular" && !c.servicePaused && !c.seasonStart && c.lastCutDate && c.frequencyDays)
      .map((c) => ({ c, dias: diasEntre(c.lastCutDate!, L.hoy), pasado: diasEntre(c.lastCutDate!, L.hoy) - c.frequencyDays! }))
      .filter((x) => x.pasado > 0)
      .sort((a, b) => b.pasado - a.pasado || b.dias - a.dias);
    const vencidosU = actU.filter((c) => c.overdueDate && c.overdueDate < L.hoy);
    const cabezaVencidos = vencidosU.length
      ? (es ? `Pendientes vencidos hay ${vencidosU.length}: ${vencidosU.map((c) => `${c.name} (desde el ${fecha(c.overdueDate!, lang)})`).join(", ")}. ` : `There are ${vencidosU.length} overdue pending jobs: ${vencidosU.map((c) => `${c.name} (since ${fecha(c.overdueDate!, lang)})`).join(", ")}. `)
      : (es ? "Pendientes vencidos no hay ninguno. " : "There are no overdue pending jobs. ");
    const lineaPasado = (x: { c: ClientRow; dias: number; pasado: number }) => es
      ? `${x.c.name}: ${x.dias} días sin corte (ritmo de ${x.c.frequencyDays} días, ${x.pasado} días pasado; ${x.c.nextCutDate ? `próximo el ${fecha(x.c.nextCutDate, lang)}` : "sin próximo corte"})`
      : `${x.c.name}: ${x.dias} days without a cut (${x.c.frequencyDays}-day rhythm, ${x.pasado} days past it; ${x.c.nextCutDate ? `next on ${fecha(x.c.nextCutDate, lang)}` : "no next cut"})`;
    const senalAtraso = toks.includes("atrasado") || toks.includes("atrasados") || toks.includes("atrasada") || toks.includes("atrasadas") ||
      toks.includes("overdue") || toks.includes("vencido") || toks.includes("vencidos") ||
      hasPhrase(toks, "se le paso") || hasPhrase(toks, "paso el corte") || hasPhrase(toks, "pasados de su ritmo") ||
      hasPhrase(toks, "pasado de su ritmo") || hasPhrase(toks, "tarde de corte") || hasPhrase(toks, "haberle cortado") ||
      hasPhrase(toks, "past their rhythm") || hasPhrase(toks, "behind on cuts");
    const atrasoDePago = toks.includes("pago") || toks.includes("pagos") || toks.includes("deuda") || toks.includes("deben") || toks.includes("payment") || toks.includes("payments") || toks.includes("debt");
    const superlativoU = toks.includes("mas") || toks.includes("most") || toks.includes("longest");

    // Un cliente nombrado y su último corte: no es su
    // antigüedad en el libro.
    if (nombrado && ((hasPhrase(toks, "desde cuando") || hasPhrase(toks, "since when")) &&
        (toks.includes("corto") || toks.includes("corte") || toks.includes("trabajo") || toks.includes("cut") || toks.includes("worked"))) ||
        (nombrado && (hasPhrase(toks, "no le corto") || hasPhrase(toks, "no le he cortado")))) {
      const c = nombrado;
      if (!c.lastCutDate) return { familia: "riesgo", texto: es ? `De ${c.name} el libro no trae ningún trabajo hecho anotado.` : `The book holds no finished job noted for ${c.name}.`, puente: puenteFicha(c, lang) };
      const dias = diasEntre(c.lastCutDate, L.hoy);
      return { familia: "riesgo", texto: es
        ? `A ${c.name} no le cortas desde el ${fecha(c.lastCutDate, lang)}: ${dias} días${c.frequencyDays ? `, contra su ritmo de ${c.frequencyDays} días` : ""}${c.servicePaused ? ", con el servicio en pausa" : c.seasonStart ? ", de temporada" : ""}. ${c.nextCutDate ? `Su próximo corte está puesto el ${fecha(c.nextCutDate, lang)}.` : "No tiene próximo corte puesto."}`
        : `You have not cut ${c.name} since ${fecha(c.lastCutDate, lang)}: ${dias} days${c.frequencyDays ? `, against a ${c.frequencyDays}-day rhythm` : ""}${c.servicePaused ? ", with the service paused" : c.seasonStart ? ", seasonal" : ""}. ${c.nextCutDate ? `Their next cut is booked on ${fecha(c.nextCutDate, lang)}.` : "They have no next cut booked."}`, puente: puenteFicha(c, lang) };
    }

    // Quién lleva más sin corte, sin recorte: la pausa y
    // la temporada se declaran, no se cortan en silencio.
    if (!nombrado && superlativoU &&
        (hasPhrase(toks, "sin corte") || hasPhrase(toks, "without a cut")) &&
        (toks.includes("lleva") || toks.includes("tiempo") || toks.includes("longest") || toks.includes("gone") || toks.includes("time"))) {
      const conUltimo = actU.filter((c) => c.lastCutDate)
        .map((c) => ({ c, dias: diasEntre(c.lastCutDate!, L.hoy) }))
        .sort((a, b) => b.dias - a.dias);
      if (!conUltimo.length) return { familia: "riesgo", texto: es ? "El libro no trae trabajos hechos con fecha para medir eso." : "The book holds no dated finished jobs to measure that." };
      const top = conUltimo[0];
      const marcaTop = top.c.servicePaused ? (es ? ", con el servicio en pausa" : ", with the service paused")
        : top.c.seasonStart ? (es ? ", de temporada" : ", seasonal") : "";
      const primeroLibre = (top.c.servicePaused || top.c.seasonStart)
        ? conUltimo.find((x) => !x.c.servicePaused && !x.c.seasonStart) : null;
      return { familia: "riesgo", texto: (es
        ? `Quien lleva más tiempo sin corte es ${top.c.name}: ${top.dias} días, desde el ${fecha(top.c.lastCutDate!, lang)}${marcaTop}.`
        : `The one who has gone longest without a cut is ${top.c.name}: ${top.dias} days, since ${fecha(top.c.lastCutDate!, lang)}${marcaTop}.`) +
        (primeroLibre ? (es
          ? ` Sin pausa ni temporada, el primero es ${primeroLibre.c.name}: ${primeroLibre.dias} días, desde el ${fecha(primeroLibre.c.lastCutDate!, lang)}.`
          : ` With no pause or season, the first is ${primeroLibre.c.name}: ${primeroLibre.dias} days, since ${fecha(primeroLibre.c.lastCutDate!, lang)}.`) : ""),
        puente: puenteFicha(top.c, lang) };
    }

    // El más pasado de su ritmo, con el pendiente vencido
    // dicho aparte.
    if (!nombrado && superlativoU && senalAtraso && !atrasoDePago) {
      if (!pasadosU.length) return { familia: "riesgo", texto: cabezaVencidos + (es ? "Y por ritmo nadie va pasado: cada regular sin pausa ni temporada está dentro de su paso." : "And by rhythm no one is past it: every regular with no pause or season is within their pace.") };
      const top = pasadosU[0];
      return { familia: "riesgo", texto: cabezaVencidos + (es
        ? `Por ritmo, el más pasado es ${lineaPasado(top)}, con su último corte el ${fecha(top.c.lastCutDate!, lang)}${top.c.balance > 0 ? ` y ${usd(top.c.balance)} de deuda` : ""}. La base son los regulares sin pausa ni temporada.`
        : `By rhythm, the most overdue is ${lineaPasado(top)}, with their last cut on ${fecha(top.c.lastCutDate!, lang)}${top.c.balance > 0 ? ` and ${usd(top.c.balance)} of debt` : ""}. The base is regulars with no pause or season.`),
        puente: puenteFicha(top.c, lang) };
    }

    // Los atrasados enteros, tengan o no fecha puesta.
    if (!nombrado && senalAtraso && !atrasoDePago) {
      if (!pasadosU.length) return { familia: "riesgo", texto: cabezaVencidos + (es ? "Y por ritmo nadie va pasado: cada regular sin pausa ni temporada está dentro de su paso." : "And by rhythm no one is past it: every regular with no pause or season is within their pace.") };
      return { familia: "riesgo", texto: cabezaVencidos + (es
        ? `Pasado${pasadosU.length === 1 ? "" : "s"} de su ritmo ${pasadosU.length === 1 ? "va 1 regular" : `van ${pasadosU.length} regulares`} sin pausa ni temporada, tengan o no fecha puesta: ${pasadosU.map(lineaPasado).join("; ")}.`
        : `${pasadosU.length} ${pasadosU.length === 1 ? "regular" : "regulars"} with no pause or season ${pasadosU.length === 1 ? "is" : "are"} past their rhythm, booked or not: ${pasadosU.map(lineaPasado).join("; ")}.`) };
    }

    // La deuda que no tiene fecha: el cruce, no una de
    // sus dos mitades.
    if (!nombrado &&
        (toks.includes("deben") || toks.includes("deuda") || toks.includes("deudores") || toks.includes("owes") || toks.includes("owe") || toks.includes("debtors")) &&
        (hasPhrase(toks, "sin fecha") || hasPhrase(toks, "no tienen fecha") || hasPhrase(toks, "no tiene fecha") ||
         hasPhrase(toks, "no tienen proximo corte") || hasPhrase(toks, "sin proximo corte") ||
         hasPhrase(toks, "no cut booked") || hasPhrase(toks, "no next cut") || hasPhrase(toks, "no voy a ver") || hasPhrase(toks, "wont see") || hasPhrase(toks, "won t see"))) {
      const cruce = deudores(L).filter((c) => !c.nextCutDate).sort((a, b) => b.balance - a.balance);
      const total = cruce.reduce((t, c) => t + c.balance, 0);
      if (!cruce.length) return { familia: "deuda", texto: es ? "Ningún deudor quedó sin fecha: todos los que deben tienen su próximo corte puesto." : "No debtor was left without a date: everyone who owes has their next cut booked." };
      const marca = (c: ClientRow) => c.servicePaused ? (es ? " (en pausa)" : " (paused)") : c.seasonStart ? (es ? " (de temporada)" : " (seasonal)") : "";
      return { familia: "deuda", texto: es
        ? `Deben y no tienen próximo corte puesto ${cruce.length} clientes, por ${usd(total)}: ${cruce.map((c) => `${c.name}: ${usd(c.balance)}${marca(c)}`).join("; ")}.`
        : `${cruce.length} clients owe you and have no next cut booked, for ${usd(total)}: ${cruce.map((c) => `${c.name}: ${usd(c.balance)}${marca(c)}`).join("; ")}.` };
    }

    // Lo que queda puesto: la agenda escrita, nunca una
    // proyección del mes.
    {
      const despuesTok = toks.findIndex((t) => t === "despues" || t === "after");
      const diaDespues = despuesTok >= 0 ? toks.slice(despuesTok + 1, despuesTok + 4).find((t) => /^\d{1,2}$/.test(t)) : undefined;
      const pidePuesto = ((toks.includes("queda") || toks.includes("quedan") || toks.includes("todavia") || toks.includes("still")) &&
          (toks.includes("puesto") || toks.includes("puestos") || toks.includes("agendado") || toks.includes("agendados") || toks.includes("booked"))) ||
        hasPhrase(toks, "hasta cuando tengo agenda") || hasPhrase(toks, "hasta cuando hay agenda") || hasPhrase(toks, "how far does my schedule") ||
        (diaDespues !== undefined && (toks.includes("tengo") || toks.includes("algo") || toks.includes("anything") || toks.includes("have")));
      if (!nombrado && pidePuesto) {
        const mesHoy = L.hoy.slice(0, 7);
        const puestos = actU.filter((c) => c.nextCutDate && c.nextCutDate >= L.hoy && c.nextCutDate.slice(0, 7) === mesHoy)
          .sort((a, b) => a.nextCutDate!.localeCompare(b.nextCutDate!));
        if (diaDespues !== undefined) {
          const limite = `${mesHoy}-${diaDespues.padStart(2, "0")}`;
          const despues = puestos.filter((c) => c.nextCutDate! > limite);
          const ultimo = puestos[puestos.length - 1];
          return { familia: "hoy", texto: despues.length
            ? (es ? `Después del ${fecha(limite, lang)} sí tienes ${despues.length} ${despues.length === 1 ? "corte puesto" : "cortes puestos"} este mes, por ${usd(despues.reduce((t, c) => t + c.pricePerCut, 0))}: ${despues.map((c) => `${c.name}, el ${fecha(c.nextCutDate!, lang)} (${usd(c.pricePerCut)})`).join("; ")}.` : `After ${fecha(limite, lang)} you do have ${despues.length} ${despues.length === 1 ? "cut" : "cuts"} booked this month, for ${usd(despues.reduce((t, c) => t + c.pricePerCut, 0))}: ${despues.map((c) => `${c.name}, on ${fecha(c.nextCutDate!, lang)} (${usd(c.pricePerCut)})`).join("; ")}.`)
            : (es ? `Después del ${fecha(limite, lang)} no tienes nada puesto este mes${ultimo ? `: lo último agendado es el ${fecha(ultimo.nextCutDate!, lang)}` : ""}. Eso es lo escrito, no una proyección.` : `After ${fecha(limite, lang)} you have nothing booked this month${ultimo ? `: the last thing booked is on ${fecha(ultimo.nextCutDate!, lang)}` : ""}. That is what is written, not a projection.`) };
        }
        if (!puestos.length) return { familia: "hoy", texto: es ? "De este mes no queda ningún corte puesto en la agenda. Eso es lo escrito, no una proyección." : "No cut is left booked this month. That is what is written, not a projection." };
        const primero = puestos[0].nextCutDate!;
        const ultimo = puestos[puestos.length - 1].nextCutDate!;
        return { familia: "hoy", texto: es
          ? `Puesto te queda este mes ${puestos.length} ${puestos.length === 1 ? "corte" : "cortes"} por ${usd(puestos.reduce((t, c) => t + c.pricePerCut, 0))}, del ${fecha(primero, lang)} al ${fecha(ultimo, lang)}: ${puestos.map((c) => `${c.name}, el ${fecha(c.nextCutDate!, lang)} (${usd(c.pricePerCut)})`).join("; ")}. Después del ${fecha(ultimo, lang)} no hay nada puesto este mes; eso es lo escrito, no una proyección.`
          : `Still booked this month you have ${puestos.length} ${puestos.length === 1 ? "cut" : "cuts"} for ${usd(puestos.reduce((t, c) => t + c.pricePerCut, 0))}, from ${fecha(primero, lang)} to ${fecha(ultimo, lang)}: ${puestos.map((c) => `${c.name}, on ${fecha(c.nextCutDate!, lang)} (${usd(c.pricePerCut)})`).join("; ")}. After ${fecha(ultimo, lang)} nothing is booked this month; that is what is written, not a projection.` };
      }
    }

    // El crédito contra la cita: sin cita no hay corte
    // que dar por pagado.
    if (nombrado && (toks.includes("alcanza") || toks.includes("cubierto") || toks.includes("covered") ||
        hasPhrase(toks, "le debo un corte") || hasPhrase(toks, "owe him a cut") || hasPhrase(toks, "owe her a cut") || hasPhrase(toks, "owe them a cut") ||
        ((hasPhrase(toks, "proximo corte") || hasPhrase(toks, "next cut")) && (toks.includes("pagado") || toks.includes("paid"))))) {
      const c = nombrado;
      const credito = c.credit ?? 0;
      const alcanza = credito >= c.pricePerCut && c.pricePerCut > 0;
      const base = es
        ? `${c.name} tiene ${usd(credito)} de crédito y su corte vale ${usd(c.pricePerCut)}`
        : `${c.name} has ${usd(credito)} of credit and their cut is ${usd(c.pricePerCut)}`;
      if (!c.nextCutDate) {
        return { familia: "cliente", texto: es
          ? `${base}, pero no tiene próximo corte puesto: no hay una cita que dar por pagada. ${alcanza ? "Si se agenda, el crédito cubriría un corte entero; en ese sentido sí le debes el trabajo de un corte, no una fecha." : credito > 0 ? `Si se agenda, el crédito cubriría parte del corte y faltarían ${usd(c.pricePerCut - credito)}.` : "Sin crédito, el corte se cobraría entero cuando se agende."}`
          : `${base}, but they have no next cut booked: there is no appointment to call paid. ${alcanza ? "If it gets booked, the credit would cover a whole cut; in that sense you do owe them a cut's work, not a date." : credito > 0 ? `If it gets booked, the credit would cover part of the cut, with ${usd(c.pricePerCut - credito)} left.` : "With no credit, the cut would be charged in full when booked."}`,
          puente: puenteFicha(c, lang) };
      }
      return { familia: "cliente", texto: es
        ? `${base}. Su próximo corte está puesto el ${fecha(c.nextCutDate, lang)} y ${alcanza ? "el crédito lo cubre entero" : credito > 0 ? `el crédito cubre una parte: faltarían ${usd(c.pricePerCut - credito)}` : "no hay crédito que lo cubra"}.`
        : `${base}. Their next cut is booked on ${fecha(c.nextCutDate, lang)} and ${alcanza ? "the credit covers it in full" : credito > 0 ? `the credit covers part of it: ${usd(c.pricePerCut - credito)} would be left` : "there is no credit to cover it"}.`,
        puente: puenteFicha(c, lang) };
    }

    // Los desaparecidos desde un mes: el último trabajo
    // anterior a ese mes, no la lista de los que vinieron.
    {
      const mesTokU = toks.find((t) => MES_TOK[t] !== undefined);
      const pideDesaparecidos = mesTokU !== undefined &&
        (toks.includes("desaparecio") || toks.includes("desaparecieron") || toks.includes("disappeared") ||
         ((hasPhrase(toks, "antes del") || toks.includes("before")) && (toks.includes("ultimo") || toks.includes("ultima") || toks.includes("last"))) ||
         ((toks.includes("no") || toks.includes("not") || toks.includes("sin")) &&
          (toks.includes("trabajado") || toks.includes("trabajo") || toks.includes("worked") || toks.includes("trabajar"))));
      if (!nombrado && pideDesaparecidos) {
        const m = MES_TOK[mesTokU!];
        const anio = Number(L.hoy.slice(0, 4)) - (m + 1 > Number(L.hoy.slice(5, 7)) ? 1 : 0);
        const desde = `${anio}-${String(m + 1).padStart(2, "0")}-01`;
        const nombreMes = es ? MESES_ES[m] : MESES_EN[m];
        const idos = actU.filter((c) => c.lastCutDate && c.lastCutDate < desde)
          .sort((a, b) => a.lastCutDate!.localeCompare(b.lastCutDate!));
        const sinTrabajo = actU.filter((c) => !c.lastCutDate);
        if (!idos.length && !sinTrabajo.length) return { familia: "riesgo", texto: es ? `Nadie desapareció desde ${nombreMes}: cada cliente activo trae trabajo de ese mes en adelante.` : `No one has disappeared since ${nombreMes}: every active client carries work from that month on.` };
        const marca = (c: ClientRow) => c.servicePaused ? (es ? ", en pausa" : ", paused") : c.seasonStart ? (es ? ", de temporada" : ", seasonal") : "";
        return { familia: "riesgo", texto: (es
          ? `Sin trabajo desde ${nombreMes} hay ${idos.length} clientes activos, con su último trabajo antes del 1 de ${nombreMes}: ${idos.map((c) => `${c.name} (último el ${fecha(c.lastCutDate!, lang)}${marca(c)})`).join("; ")}.`
          : `${idos.length} active clients have had no work since ${nombreMes}, with their last job before ${nombreMes} 1: ${idos.map((c) => `${c.name} (last on ${fecha(c.lastCutDate!, lang)}${marca(c)})`).join("; ")}.`) +
          (sinTrabajo.length ? (es ? ` Y sin ningún trabajo anotado: ${sinTrabajo.map((c) => c.name).join(", ")}.` : ` And with no job noted at all: ${sinTrabajo.map((c) => c.name).join(", ")}.`) : "") };
      }
    }

    // El trabajo sin agendar, con su dinero por vuelta.
    if (!nombrado && (hasPhrase(toks, "sin agendar") || hasPhrase(toks, "not booked") || hasPhrase(toks, "unbooked") ||
        ((hasPhrase(toks, "fuera de la agenda") || hasPhrase(toks, "sin fecha") || hasPhrase(toks, "without a date")) &&
         (toks.includes("cuanto") || toks.includes("suman") || toks.includes("vuelta") || toks.includes("pongo") || toks.includes("much") || toks.includes("round"))))) {
      const sin = actU.filter((c) => !c.nextCutDate);
      const libres = sin.filter((c) => !c.servicePaused && !c.seasonStart);
      const suma = (cs: ClientRow[]) => cs.reduce((t, c) => t + (c.pricePerCut ?? 0), 0);
      if (!sin.length) return { familia: "hoy", texto: es ? "No tienes trabajo sin agendar: cada cliente activo tiene su próximo corte puesto." : "You have no unbooked work: every active client has their next cut booked." };
      return { familia: "hoy", texto: es
        ? `Sin agendar hay ${sin.length} clientes activos: una vuelta a precio de ficha suma ${usd(suma(sin))}. Sin la pausa ni la temporada son ${libres.length}, por ${usd(suma(libres))} la vuelta: ${libres.map((c) => `${c.name} (${usd(c.pricePerCut)})`).join(", ")}. Es el precio de una vuelta, no ingreso perdido demostrado.`
        : `${sin.length} active clients are not booked: one round at file price adds up to ${usd(suma(sin))}. Without the paused and seasonal ones, that is ${libres.length}, for ${usd(suma(libres))} a round: ${libres.map((c) => `${c.name} (${usd(c.pricePerCut)})`).join(", ")}. That is the price of one round, not proven lost income.` };
    }
  }
  // El día del jardinero (cacería 3BT): quién quedó sin
  // fecha, la ruta por la dirección escrita, si cabe
  // otro, un movimiento sin escribirlo y lo que la ficha
  // sí trae. Cada lectura declara lo que la Lectura no
  // tiene (distancia, fin de jornada, pedido fechado) en
  // vez de servir la agenda o la ficha de al lado.
  {
    const textoPlano = (s: string | null | undefined) => (s ?? "")
      .replace(/<[^>]*>/g, " ").replace(/&nbsp;/g, " ").replace(/&amp;/g, "&")
      .replace(/&lt;/g, "<").replace(/&gt;/g, ">").replace(/\s+/g, " ").trim();
    const notasDe = (c: ClientRow) => {
      const nota = textoPlano(c.notes);
      const rica = textoPlano(c.richNotes);
      const aviso = textoPlano(c.cue);
      const extras = (c.standingExtras ?? []).map((x) => textoPlano(x)).filter(Boolean);
      const partes = [
        nota,
        rica && rica !== nota ? rica : "",
        aviso ? (es ? `Aviso: ${aviso}.` : `Cue: ${aviso}.`) : "",
        extras.length ? (es ? `Siempre: ${extras.join(", ")}.` : `Always: ${extras.join(", ")}.`) : "",
      ].filter(Boolean);
      return { nota, rica, aviso, extras, texto: partes.join(" ") };
    };
    const calleVista = (c: ClientRow) => (c.address ?? "").replace(/^\s*\d+[A-Za-z]?\s+/, "").trim();
    const calleClave = (c: ClientRow) => norm(calleVista(c)).split(" ").filter(Boolean)
      .map((w) => ({ street: "st", avenue: "ave", road: "rd", drive: "dr", lane: "ln", boulevard: "blvd" } as Record<string, string>)[w] ?? w).join(" ");
    const enFecha = (iso: string) => activos(L).filter((c) => c.nextCutDate === iso);
    const sumaFecha = (cs: ClientRow[]) => cs.reduce((t, c) => t + (c.pricePerCut ?? 0), 0);
    const fechaEntera = (iso: string) => es ? `${fecha(iso, lang)} de ${iso.slice(0, 4)}` : `${fecha(iso, lang)}, ${iso.slice(0, 4)}`;

    // Sin fecha: la cuenta asentada se conserva y la
    // pregunta por quién recibe los nombres, agrupados
    // por la razón que el libro sí anota.
    if (!nombrado && (hasPhrase(toks, "sin fecha") || hasPhrase(toks, "sin proximo corte") ||
        hasPhrase(toks, "no tienen proximo corte") || hasPhrase(toks, "no tiene proximo corte") ||
        hasPhrase(toks, "no le puse fecha") || hasPhrase(toks, "fuera de la agenda") ||
        hasPhrase(toks, "no next cut") || hasPhrase(toks, "without a next cut") || hasPhrase(toks, "no date booked"))) {
      const act = activos(L);
      const sin = act.filter((c) => !c.nextCutDate);
      const cabeza = es
        ? `${sin.length} de tus ${act.length} clientes activos no tienen próximo corte puesto.`
        : `${sin.length} of your ${act.length} active clients have no next cut booked.`;
      if ((toks.includes("cuantos") || toks.includes("cuantas") || hasPhrase(toks, "how many")) &&
          !toks.includes("quien") && !toks.includes("quienes") && !toks.includes("who")) {
        return { familia: "hoy", texto: cabeza };
      }
      const pausados = sin.filter((c) => c.servicePaused);
      const temporada = sin.filter((c) => !c.servicePaused && c.seasonStart);
      const sinRazon = sin.filter((c) => !c.servicePaused && !c.seasonStart);
      const grupos = [
        sinRazon.length ? (es ? `Sin razón anotada (${sinRazon.length}): ${sinRazon.map((c) => c.name).join(", ")}.` : `With no reason noted (${sinRazon.length}): ${sinRazon.map((c) => c.name).join(", ")}.`) : "",
        pausados.length ? (es ? `En pausa: ${pausados.map((c) => c.name).join(", ")}.` : `Paused: ${pausados.map((c) => c.name).join(", ")}.`) : "",
        temporada.length ? (es ? `De temporada: ${temporada.map((c) => c.name).join(", ")}.` : `Seasonal: ${temporada.map((c) => c.name).join(", ")}.`) : "",
      ].filter(Boolean);
      return { familia: "hoy", texto: [cabeza, ...grupos].join(" ") };
    }

    // El menor por hora también llega en forma corta.
    if (!nombrado && (toks.includes("menos") || toks.includes("least")) &&
        (toks.includes("hora") || toks.includes("hour") || toks.includes("medidos") || toks.includes("measured") || toks.includes("conviene"))) {
      return respHora(L, lang, toks);
    }

    // Dos clientes por su calle, o los de hoy por sus
    // direcciones. La misma calle consta; la distancia y
    // el manejo no, y no se deducen del número de casa.
    {
      const completos = activos(L).filter((c) => hasPhrase(toks, norm(c.name)));
      const pideRuta = toks.includes("cerca") || toks.includes("near") || toks.includes("manejo") || toks.includes("drive") ||
        toks.includes("juntas") || toks.includes("juntos") || toks.includes("together") || hasPhrase(toks, "misma calle") || hasPhrase(toks, "same street");
      const grupoRuta = completos.length === 2 && pideRuta ? completos
        : (toks.includes("hoy") || toks.includes("today")) && pideRuta ? enFecha(L.hoy) : [];
      if (grupoRuta.length) {
        const conDireccion = grupoRuta.filter((c) => c.address);
        const calles = [...new Set(conDireccion.map(calleClave).filter(Boolean))];
        const lista = grupoRuta.map((c) => `${c.name}${c.address ? ` (${c.address})` : (es ? " (sin dirección)" : " (no address)")}`).join("; ");
        const misma = conDireccion.length === grupoRuta.length && calles.length === 1;
        return { familia: "hoy", texto: es
          ? `${lista}. ${misma ? `Están por la misma calle, ${calleVista(grupoRuta[0])}.` : "No consta que estén por la misma calle."} La distancia y el tiempo de manejo no se anotan en el libro, así que no te los deduzco del número de casa.`
          : `${lista}. ${misma ? `They are on the same street, ${calleVista(grupoRuta[0])}.` : "The book does not show them on the same street."} Driving distance and time are not noted in the book, so I will not infer them from the house numbers.` };
      }
    }

    // Una calle nombrada es un grupo real de la cartera.
    if (!nombrado && (toks.includes("clientes") || toks.includes("clients") || toks.includes("quien") || toks.includes("quienes") ||
        toks.includes("who") || toks.includes("cuantos") || toks.includes("cuantas") || hasPhrase(toks, "how many") ||
        toks.includes("vive") || toks.includes("viven") || toks.includes("live") || toks.includes("tengo") || toks.includes("have") || toks.includes("corto"))) {
      const porCalle = new Map<string, ClientRow[]>();
      for (const c of activos(L)) {
        const k = calleClave(c);
        if (k) porCalle.set(k, [...(porCalle.get(k) ?? []), c]);
      }
      const sufijos = new Set(["st", "ave", "rd", "dr", "ln", "blvd", "street", "avenue", "road", "drive", "lane", "boulevard"]);
      const hallada = [...porCalle.entries()].find(([k]) => {
        const propias = k.split(" ").filter((w) => !sufijos.has(w));
        return propias.length > 0 && propias.every((w) => toks.includes(w));
      });
      if (hallada) {
        const cs = [...hallada[1]].sort((a, b) => (a.address ?? "").localeCompare(b.address ?? "", undefined, { numeric: true }));
        const calle = calleVista(cs[0]);
        return { familia: "cliente", texto: es
          ? `En ${calle} tienes ${cs.length} ${cs.length === 1 ? "cliente activo" : "clientes activos"}: ${cs.map((c) => `${c.name} (${c.address})`).join("; ")}.`
          : `On ${calle} you have ${cs.length} active ${cs.length === 1 ? "client" : "clients"}: ${cs.map((c) => `${c.name} (${c.address})`).join("; ")}.` };
      }
    }

    // Capacidad de un día: carga y llegadas sí; un sí sin
    // duración de cada corte ni fin de jornada, no.
    {
      const esManana = toks.includes("manana") || toks.includes("tomorrow");
      const esHoyCap = toks.includes("hoy") || toks.includes("today");
      const pideCapacidad = toks.includes("cabe") || toks.includes("fit") || toks.includes("espacio") || toks.includes("space") ||
        toks.includes("cargado") || toks.includes("cargada") || toks.includes("loaded") ||
        ((toks.includes("meter") || toks.includes("meto") || toks.includes("add")) && (toks.includes("mas") || toks.includes("otro") || toks.includes("another") || toks.includes("uno")));
      if ((esManana || esHoyCap) && pideCapacidad) {
        const iso = esManana ? isoDesde(L.hoy, 1) : L.hoy;
        const cs = [...enFecha(iso)].sort((a, b) => (a.arrivalTime ?? "99:99").localeCompare(b.arrivalTime ?? "99:99"));
        const dia = esManana ? (es ? "Mañana" : "Tomorrow") : (es ? "Hoy" : "Today");
        if (!cs.length) return { familia: "hoy", texto: es ? `${dia} no tienes cortes puestos. La lectura no trae tu fin de jornada, así que el hueco exacto lo decides tú.` : `${dia} you have no cuts booked. The reading does not carry the end of your workday, so the exact opening is your call.` };
        const lista = cs.map((c) => `${c.name}${c.arrivalTime ? ` ${c.arrivalTime.slice(0, 5)}` : ""} (${usd(c.pricePerCut)})`).join("; ");
        const sinDuracion = cs.filter((c) => !(porCliente(L, c.id)?.minutos));
        const falta = sinDuracion.length
          ? (es ? `No te puedo decir que cabe otro: ${sinDuracion.length === cs.length ? "ninguno de esos cortes tiene" : `${sinDuracion.map((c) => c.name).join(", ")} no tiene`} duración medida y la lectura no trae tu fin de jornada.` : `I cannot tell you another one fits: ${sinDuracion.length === cs.length ? "none of those cuts has" : `${sinDuracion.map((c) => c.name).join(", ")} has no`} measured duration and the reading does not carry the end of your workday.`)
          : (es ? "Aun con las duraciones medidas, la lectura no trae tu fin de jornada, así que no te doy un sí inventado." : "Even with measured durations, the reading does not carry the end of your workday, so I will not invent a yes.");
        return { familia: "hoy", texto: es
          ? `${dia}, ${fecha(iso, lang)}, tienes ${cs.length} ${cs.length === 1 ? "corte" : "cortes"} por ${usd(sumaFecha(cs))}: ${lista}. ${falta}`
          : `${dia}, ${fecha(iso, lang)}, you have ${cs.length} ${cs.length === 1 ? "cut" : "cuts"} for ${usd(sumaFecha(cs))}: ${lista}. ${falta}` };
      }
    }

    // Mover a un cliente en hipotético se simula desde su
    // fecha puesta y no escribe nada. Un nombre corto solo
    // se resuelve cuando la agenda deja un único dueño con
    // corte puesto; si no, la ambigüedad de siempre manda.
    {
      const diaTok = toks.find((t) => DIA_TOK[t] !== undefined);
      const completos = activos(L).filter((c) => hasPhrase(toks, norm(c.name)));
      let candidato = completos.length === 1 ? completos[0] : null;
      if (!candidato) {
        const duenos = activos(L).filter((c) => toks.includes(tokens(c.name)[0]));
        const puestos = duenos.filter((c) => c.nextCutDate);
        if (duenos.length && puestos.length === 1) candidato = puestos[0];
      }
      const hipotetico = toks.includes("si") || toks.includes("if") || toks.includes("muevo") || toks.includes("move") ||
        toks.includes("pasa") || toks.includes("carga") || toks.includes("quedaria") || hasPhrase(toks, "sin cambiar") || hasPhrase(toks, "without changing");
      if (candidato && diaTok !== undefined && hipotetico) {
        const delta = ((DIA_TOK[diaTok] - dowDe(L.hoy) + 6) % 7) + 1;
        const destino = isoDesde(L.hoy, delta);
        if (!candidato.nextCutDate) {
          return { familia: "planes", texto: es ? `${candidato.name} no tiene corte puesto que mover al ${fechaEntera(destino)}.` : `${candidato.name} has no booked cut to move to ${fechaEntera(destino)}.`, puente: puenteFicha(candidato, lang) };
        }
        if (candidato.nextCutDate === destino) {
          const cs = enFecha(destino);
          return { familia: "planes", texto: es ? `${candidato.name} ya está puesto el ${fechaEntera(destino)}: ese día queda en ${cs.length} cortes y ${usd(sumaFecha(cs))}.` : `${candidato.name} is already booked on ${fechaEntera(destino)}: that day stands at ${cs.length} cuts and ${usd(sumaFecha(cs))}.`, puente: puenteFicha(candidato, lang) };
        }
        const origen = candidato.nextCutDate;
        const csOrigen = enFecha(origen).filter((c) => c.id !== candidato!.id);
        const csDestino = [...enFecha(destino).filter((c) => c.id !== candidato!.id), candidato];
        return { familia: "planes", texto: es
          ? `Sin escribir nada: si ${candidato.name} (${usd(candidato.pricePerCut)}) pasara del ${fechaEntera(origen)} al ${fechaEntera(destino)}, el ${fecha(origen, lang)} quedaría en ${csOrigen.length} ${csOrigen.length === 1 ? "corte" : "cortes"} y ${usd(sumaFecha(csOrigen))}, y el ${fecha(destino, lang)} en ${csDestino.length} ${csDestino.length === 1 ? "corte" : "cortes"} y ${usd(sumaFecha(csDestino))}.`
          : `Without writing anything: if ${candidato.name} (${usd(candidato.pricePerCut)}) moved from ${fechaEntera(origen)} to ${fechaEntera(destino)}, ${fecha(origen, lang)} would stand at ${csOrigen.length} ${csOrigen.length === 1 ? "cut" : "cuts"} and ${usd(sumaFecha(csOrigen))}, and ${fecha(destino, lang)} at ${csDestino.length} ${csDestino.length === 1 ? "cut" : "cuts"} and ${usd(sumaFecha(csDestino))}.`, puente: puenteFicha(candidato, lang) };
      }
    }

    // El pedido de un trabajo concreto no viaja en hechos;
    // la preferencia permanente no se disfraza de pedido.
    if (nombrado && (toks.includes("pidio") || toks.includes("pedido") || toks.includes("quiso") || toks.includes("asked") || toks.includes("request")) &&
        (toks.includes("ultimo") || toks.includes("ultima") || toks.includes("trabajo") || toks.includes("vez") || toks.includes("last") || toks.includes("job") || toks.some((t) => MES_TOK[t] !== undefined))) {
      const hechosC = L.hechos.filter((h) => h.nombre === nombrado.name).sort((a, b) => a.fecha < b.fecha ? 1 : -1);
      const mesTok = toks.find((t) => MES_TOK[t] !== undefined);
      const diaNum = toks.map((t) => /^\d{1,2}$/.test(t) ? Number(t) : 0).find((n) => n >= 1 && n <= 31);
      let trabajo = hechosC[0];
      if (mesTok !== undefined && diaNum) {
        const mm = String(MES_TOK[mesTok] + 1).padStart(2, "0");
        const dd = String(diaNum).padStart(2, "0");
        trabajo = hechosC.find((h) => h.fecha.slice(5) === `${mm}-${dd}`) ?? trabajo;
      }
      const n = notasDe(nombrado);
      return { familia: "desconocido", texto: es
        ? `El pedido concreto ${trabajo ? `del trabajo de ${nombrado.name} del ${fechaEntera(trabajo.fecha)} (${usd(trabajo.monto)})` : `de ${nombrado.name}`} no viaja en la lectura de trabajos hechos, así que no te lo invento.${n.texto ? ` Su ficha sí trae esto como nota permanente: ${n.texto} No lo presento como lo que pidió ese día.` : ""}`
        : `The specific request ${trabajo ? `from ${nombrado.name}'s job on ${fechaEntera(trabajo.fecha)} (${usd(trabajo.monto)})` : `from ${nombrado.name}`} does not travel in the completed-jobs reading, so I will not invent it.${n.texto ? ` Their file does carry this as a standing note: ${n.texto} I will not present it as what they asked for that day.` : ""}`, puente: puenteFicha(nombrado, lang) };
    }

    // Notas y acceso de la ficha nombrada, leídos tal como
    // constan y sin convertir una nota en un hecho nuevo.
    if (nombrado) {
      const n = notasDe(nombrado);
      const pideFicha = toks.includes("nota") || toks.includes("notas") || toks.includes("note") || toks.includes("notes") ||
        toks.includes("perro") || toks.includes("perros") || toks.includes("dog") || toks.includes("dogs") ||
        toks.includes("entro") || toks.includes("entrar") || toks.includes("enter") || toks.includes("porton") || toks.includes("gate") ||
        toks.includes("llave") || toks.includes("key") ||
        ((toks.includes("siempre") || toks.includes("always")) && (toks.includes("hago") || toks.includes("hacemos") || toks.includes("do") || toks.includes("extra") || toks.includes("extras")));
      if (pideFicha && n.texto) {
        return { familia: "cliente", texto: es
          ? `En la ficha de ${nombrado.name} consta: ${n.texto}`
          : `${nombrado.name}'s file says: ${n.texto}`, puente: puenteFicha(nombrado, lang) };
      }
      if ((toks.includes("nota") || toks.includes("notas") || toks.includes("note") || toks.includes("notes")) && !n.texto) {
        return { familia: "desconocido", texto: es
          ? `La ficha de ${nombrado.name} no trae notas, aviso ni extras permanentes que pueda leerte.`
          : `${nombrado.name}'s file carries no notes, cue or standing extras I can read to you.`, puente: puenteFicha(nombrado, lang) };
      }
    }
  }
  // La suma compuesta (cacería extrema, clase E): dos
  // ventanas, dos cuentas o dos clientes juntos se
  // componen antes de que cualquier brazo sirva solo la
  // primera parte.
  {
    const rS = respSumaCompuesta(L, lang, toks);
    if (rS) return rS;
  }
  // El nombre de pila con dos dueños no se resuelve en
  // silencio (cacería 2, clase 7): se declara la
  // ambigüedad y se responde por cada dueño, releyendo la
  // pregunta con su nombre completo. Con cuatro o más
  // dueños se declara y se pide el nombre completo, como
  // hace el apellido con dos dueños.
  {
    const duenosP = pilaAmbigua(L, toks);
    if (duenosP) {
      const pilaTok = tokens(duenosP[0].name)[0];
      const pilaBonita = pregunta.split(/\s+/).map((w) => w.replace(/[¿?¡!.,;:()"']/g, "")).find((w) => norm(w) === pilaTok) ?? pilaTok;
      const nombres = duenosP.map((c) => c.name).join(", ");
      if (duenosP.length >= 4) {
        return { familia: "cliente", texto: es
          ? `En el libro hay ${duenosP.length} clientes que se llaman ${pilaBonita}: ${nombres}. Dime el nombre completo y te respondo por su ficha.`
          : `The book holds ${duenosP.length} clients named ${pilaBonita}: ${nombres}. Give me the full name and I will answer from their file.` };
      }
      const partesR: string[] = [];
      for (const c of duenosP) {
        const palabras = pregunta.split(/\s+/);
        const idxP = palabras.findIndex((w) => norm(w.replace(/[¿?¡!.,;:()"']/g, "")) === pilaTok);
        if (idxP < 0) { partesR.push(respCliente(L, lang, toks, c).texto); continue; }
        palabras[idxP] = c.name;
        partesR.push(preguntarCrudo(L, palabras.join(" "), lang).texto);
      }
      return { familia: "cliente", texto: (es
        ? `En el libro hay ${duenosP.length} clientes que se llaman ${pilaBonita}: ${nombres}. Te respondo por cada uno: `
        : `The book holds ${duenosP.length} clients named ${pilaBonita}: ${nombres}. Here is each one: `) + partesR.join(" ") };
    }
  }
  // El valor promedio de un trabajo (cacería
  // 3AV): el hecho anotado entre sus trabajos,
  // con su base dicha; no es el promedio de
  // precios ni el de pagos. Va antes que los
  // grupos, porque su «promedio» caía en el de
  // precios.
  if (!nombrado && (toks.includes("promedio") || toks.includes("average")) &&
      (toks.includes("trabajo") || toks.includes("trabajos") || toks.includes("job") || toks.includes("jobs")) &&
      !toks.includes("precio") && !toks.includes("precios") && !toks.includes("price") && !toks.includes("pago") && !toks.includes("pagos") && !toks.includes("paid")) {
    const hs = L.hechos;
    const promT = hs.length ? hs.reduce((s, h) => s + h.monto, 0) / hs.length : 0;
    return { familia: "hecho", texto: hs.length
      ? (es ? `Un trabajo vale en promedio ${usd(r2(promT))}: salen de ${usd(hs.reduce((s, h) => s + h.monto, 0))} entre ${hs.length} trabajos anotados.` : `A job is worth ${usd(r2(promT))} on average: from ${usd(hs.reduce((s, h) => s + h.monto, 0))} across ${hs.length} noted jobs.`)
      : (es ? "No hay trabajos anotados para sacar el promedio." : "There are no noted jobs to average.") };
  }
  // Conducta de pago y precio máximo
  // (cacería 3BS). «Paga mejor» ya estaba
  // asentado como precio por corte en la
  // regla 50, así que esa lectura se
  // conserva y se declara junto a la otra
  // medible, el total pagado. El libro no
  // historifica puntualidad ni tardanza:
  // el mejor pagador no se inventa y el que
  // paga tarde baja a la deuda viva más
  // antigua, con su falta declarada.
  const esTardeBS = !nombrado && (hasPhrase(toks, "paga mas tarde") || hasPhrase(toks, "pagan mas tarde") ||
    hasPhrase(toks, "tarda mas en pagar") || hasPhrase(toks, "tardan mas en pagar") ||
    hasPhrase(toks, "mas se tarda en pagar") || hasPhrase(toks, "longest to pay") ||
    hasPhrase(toks, "latest payer") || ((toks.includes("perseguir") || toks.includes("chase")) &&
      (toks.includes("pague") || toks.includes("pagar") || toks.includes("pay"))));
  if (esTardeBS) {
    const conFechaBS = deudores(L).filter((c) => c.unpaidSince)
      .sort((a, b) => (a.unpaidSince! < b.unpaidSince! ? -1 : a.unpaidSince! > b.unpaidSince! ? 1 : (b.balance ?? 0) - (a.balance ?? 0)));
    const cBS = conFechaBS[0];
    if (!cBS) return { familia: "deuda", texto: es ? "No guardo un historial de tardanza, y hoy nadie lleva una deuda viva con fecha de inicio." : "I do not keep a lateness history, and today no one carries a live debt with a start date." };
    const diasBS = diasEntre(cBS.unpaidSince!, L.hoy);
    const fechaBS = es ? `${fecha(cBS.unpaidSince!, lang)} de ${cBS.unpaidSince!.slice(0, 4)}` : `${fecha(cBS.unpaidSince!, lang)}, ${cBS.unpaidSince!.slice(0, 4)}`;
    const persigueBS = toks.includes("perseguir") || toks.includes("chase");
    return { familia: "deuda", texto: es
      ? (persigueBS
        ? `Por la edad de la deuda, a quien hay que perseguir primero es a ${nombreCorto(cBS)}: debe ${usd(cBS.balance ?? 0)} desde el ${fechaBS} (${diasBS} días). No guardo un historial de tardanza; esta es la deuda viva más antigua.`
        : `No guardo un historial de tardanza. La deuda viva más antigua hoy es la de ${nombreCorto(cBS)}: ${usd(cBS.balance ?? 0)} desde el ${fechaBS} (${diasBS} días).`)
      : (persigueBS
        ? `By the age of the debt, the one to chase first is ${nombreCorto(cBS)}: ${usd(cBS.balance ?? 0)} owed since ${fechaBS} (${diasBS} days). I do not keep a lateness history; this is the oldest live debt.`
        : `I do not keep a lateness history. The oldest live debt today is ${nombreCorto(cBS)}'s: ${usd(cBS.balance ?? 0)} since ${fechaBS} (${diasBS} days).`) };
  }
  if (!nombrado && (toks.includes("maximo") || toks.includes("maximum")) &&
      (toks.includes("cobro") || toks.includes("cobras") || toks.includes("precio") || toks.includes("charge") || toks.includes("price"))) {
    return respPrecios(L, lang, toks);
  }
  const sinHoraNiCorteBS = !toks.includes("hora") && !toks.includes("hour") && !toks.includes("hourly") && !toks.includes("corte") && !toks.includes("cut");
  const esMejorPrecioBS = !nombrado && sinHoraNiCorteBS &&
    (hasPhrase(toks, "paga mejor") || hasPhrase(toks, "pays the best") || hasPhrase(toks, "pays best") || hasPhrase(toks, "pays me the best") || hasPhrase(toks, "pays me best"));
  const esMejorPagadorBS = !nombrado && (hasPhrase(toks, "mejor pagador") || hasPhrase(toks, "mejor pagadora") || hasPhrase(toks, "best payer"));
  const esTotalPagadoBS = !nombrado && sinHoraNiCorteBS &&
    (hasPhrase(toks, "pays me the most") || hasPhrase(toks, "pays me most") || hasPhrase(toks, "me paga mas"));
  if (esMejorPrecioBS || esMejorPagadorBS || esTotalPagadoBS) {
    const totalesBS = new Map<string, number>();
    for (const p of L.pagos) {
      if (p.clase === "paid" || p.clase === "prepaid") totalesBS.set(p.nombre, (totalesBS.get(p.nombre) ?? 0) + p.monto);
    }
    const cimaBS = totalesBS.size ? Math.max(...totalesBS.values()) : 0;
    const nombresBS = [...totalesBS.entries()].filter(([, n]) => n === cimaBS).map(([n]) => n).join(", ");
    if (esMejorPrecioBS) {
      const baseBS = respPrecios(L, lang, toks);
      if (!nombresBS) return baseBS;
      return { familia: "precios", texto: baseBS.texto + (es
        ? ` Si por «mejor» hablas del total pagado, quien más te ha pagado es ${nombresBS}: ${usd(cimaBS)} en pagos anotados.`
        : ` If by "best" you mean the total paid, the one who has paid you the most is ${nombresBS}: ${usd(cimaBS)} in noted payments.`) };
    }
    if (!nombresBS) return { familia: "cobrado", texto: es ? "Todavía no hay pagos anotados para nombrar a quien más te ha pagado." : "There are no noted payments yet to name who has paid you the most." };
    return { familia: "cobrado", texto: esMejorPagadorBS
      ? (es
        ? `El libro no guarda un historial de puntualidad, así que no puedo declarar un mejor pagador por conducta. Lo que sí mide es el total pagado: ${nombresBS}, ${usd(cimaBS)} en pagos anotados.`
        : `The book does not keep a punctuality history, so I cannot name a best payer by behavior. What it does measure is the total paid: ${nombresBS}, ${usd(cimaBS)} in noted payments.`)
      : (es
        ? `Quien más te ha pagado en total es ${nombresBS}: ${usd(cimaBS)} en pagos anotados.`
        : `The one who has paid you the most in total is ${nombresBS}: ${usd(cimaBS)} in noted payments.`) };
  }
  // Las listas de un mes por su clase y
  // por sus pagos (cacerías 3AN y 3AM):
  // las listas vivían solo en el mes en
  // curso y solo en los únicos, y los
  // pagos no se listaban en ningún
  // alcance. Aquí un mes nombrado o el
  // mes en curso listan sus cortes y sus
  // únicos como ya listaban sus extras, y
  // sus pagos con su total.
  if (!nombrado && !toks.includes("cuantos") && !toks.includes("cuantas") && !hasPhrase(toks, "how many") && !toks.includes("conteo") &&
      !toks.some((t) => /^(?:[1-9]|[12]\d|3[01])(?:st|nd|rd|th)?$/.test(t)) &&
      (mesRelativo(L, lang, toks) !== null || hasPhrase(toks, "este mes") || hasPhrase(toks, "this month") || toks.some((t) => MES_TOK[t] !== undefined && MES_TOK[t] === parseInt(L.hoy.slice(5, 7), 10) - 1))) {
    const mesAN = mesRelativo(L, lang, toks);
    const ymAN = mesAN ? mesAN.ym : L.hoy.slice(0, 7);
    const nombreAN = mesAN ? mesAN.nombre : (es ? MESES_ES[parseInt(L.hoy.slice(5, 7), 10) - 1] : MESES_EN[parseInt(L.hoy.slice(5, 7), 10) - 1]);
    const iniAN = `${ymAN}-01`;
    const finAN = isoMesesDesde(iniAN, 1);
    const hayCortesAN = toks.includes("cortes") || toks.includes("cuts");
    const hayUnicosAN = toks.includes("unicos") || hasPhrase(toks, "one time");
    const esClaseAN = hayCortesAN !== hayUnicosAN;
    const esPagosAN = toks.includes("pagos") || toks.includes("payments");
    if (esClaseAN && !esPagosAN && (toks.includes("hice") || toks.includes("hiciste") || toks.includes("did") || toks.includes("son") || toks.includes("cuales") || toks.includes("lista") || toks.includes("list") || toks.includes("trae") || toks.includes("salieron") || toks.includes("quedaron") || toks.includes("que") || toks.includes("what") || toks.includes("which"))) {
      const claseAN = hayUnicosAN ? "one_time" : "cut";
      const listaAN = L.hechos.filter((h) => h.fecha >= iniAN && h.fecha < finAN && h.clase === claseAN);
      const totalAN = listaAN.reduce((t, h) => t + h.monto, 0);
      const nomClaseAN = claseAN === "cut" ? (es ? "cortes" : "cuts") : (es ? "únicos" : "one-time jobs");
      const itemsAN = listaAN.map((h) => `${h.nombre} (${usd(h.monto)}, ${es ? "el" : "on"} ${fecha(h.fecha, lang)})`).join("; ");
      return { familia: "hecho", texto: listaAN.length
        ? (es ? `En ${nombreAN} hiciste ${listaAN.length} ${nomClaseAN} por ${usd(totalAN)}: ${itemsAN}.` : `In ${nombreAN} you did ${listaAN.length} ${nomClaseAN} for ${usd(totalAN)}: ${itemsAN}.`)
        : (es ? `En ${nombreAN} no hiciste ningún ${claseAN === "cut" ? "corte" : "único"} anotado.` : `In ${nombreAN} you did no noted ${claseAN === "cut" ? "cut" : "one-time job"}.`) };
    }
    if (esPagosAN && (toks.includes("lista") || toks.includes("list") || toks.includes("cuales") || toks.includes("which") || toks.includes("fueron") || toks.includes("entraron") || toks.includes("entro") || toks.includes("came") || toks.includes("trae") || toks.includes("que") || toks.includes("what"))) {
      const listaAN2 = L.pagos.filter((p) => p.fecha >= iniAN && p.fecha < finAN);
      const totalAN2 = listaAN2.reduce((t, p) => t + p.monto, 0);
      const itemsAN2 = listaAN2.map((p) => `${p.nombre} (${usd(p.monto)}, ${es ? "el" : "on"} ${fecha(p.fecha, lang)})`).join("; ");
      return { familia: "cobrado", texto: listaAN2.length
        ? (es ? `En ${nombreAN} entraron ${listaAN2.length} pagos por ${usd(totalAN2)}: ${itemsAN2}.` : `In ${nombreAN} ${listaAN2.length} payments came in for ${usd(totalAN2)}: ${itemsAN2}.`)
        : (es ? `En ${nombreAN} no entró ningún pago anotado.` : `In ${nombreAN} no noted payment came in.`) };
    }
  }
  // La lista de pagos de la semana pasada
  // (cacería 3AN): pedida por su lista, sale
  // la lista de esa semana con su total.
  if (!nombrado && (hasPhrase(toks, "semana pasada") || hasPhrase(toks, "last week")) &&
      (toks.includes("pagos") || toks.includes("payments") || toks.includes("pago") || toks.includes("payment")) &&
      (toks.includes("lista") || toks.includes("list") || toks.includes("cuales") || toks.includes("which") || toks.includes("fueron") || toks.includes("entraron") || toks.includes("came") || toks.includes("que")) &&
      !toks.includes("cuantos") && !toks.includes("cuantas") && !hasPhrase(toks, "how many") && !toks.includes("propina") && !toks.includes("propinas") && !toks.includes("tip") && !toks.includes("tips")) {
    const lunesAN = isoDesde(L.hoy, -((dowDe(L.hoy) + 6) % 7));
    const iniAN3 = isoDesde(lunesAN, -7);
    const finAN3 = isoDesde(lunesAN, -1);
    const listaAN3 = L.pagos.filter((p) => p.fecha >= iniAN3 && p.fecha <= finAN3);
    const totalAN3 = listaAN3.reduce((t, p) => t + p.monto, 0);
    const itemsAN3 = listaAN3.map((p) => `${p.nombre} (${usd(p.monto)}, ${es ? "el" : "on"} ${fecha(p.fecha, lang)})`).join("; ");
    return { familia: "cobrado", texto: listaAN3.length
      ? (es ? `La semana pasada entraron ${listaAN3.length} pagos por ${usd(totalAN3)}: ${itemsAN3}.` : `Last week ${listaAN3.length} payments came in for ${usd(totalAN3)}: ${itemsAN3}.`)
      : (es ? "La semana pasada no entró ningún pago anotado." : "Last week no noted payment came in.") };
  }
  // El día libre (cacería 3BQ): su única
  // puerta asentada contesta cuándo se
  // tiene, y las demás formas caían. Aquí
  // la semana se lee entera: los días sin
  // ningún corte puesto se nombran, y si
  // no hay ninguno se dice con su frase.
  // La semana que viene se lee con su
  // alcance declarado: solo trae puestos
  // los días que la agenda alcanza.
  if (!nombrado && (toks.includes("libre") || toks.includes("free") || toks.includes("off") || toks.includes("vacio") || toks.includes("vacia") || toks.includes("empty") ||
      ((toks.includes("cuando") || toks.includes("cuantos") || hasPhrase(toks, "que dia") || hasPhrase(toks, "what day")) && (toks.includes("dia") || toks.includes("day")) && (hasPhrase(toks, "no tengo") || hasPhrase(toks, "sin cortes") || toks.includes("nada"))) ||
      ((toks.includes("cuando") || toks.includes("when")) && hasPhrase(toks, "no tengo") && toks.includes("nada")) ||
      (toks.includes("hay") && hasPhrase(toks, "sin cortes")) || (toks.includes("day") && toks.includes("off"))) &&
      !toks.includes("hice") && !toks.includes("hizo") && !toks.includes("tiempo") && !toks.includes("time") && !toks.includes("horas") && !toks.includes("hours") &&
      !hasPhrase(toks, "written off") && !hasPhrase(toks, "set aside") && !toks.includes("written") && !toks.includes("apartados") && !toks.includes("apartadas") &&
      !((toks.includes("semana") || toks.includes("week")) && (toks.includes("mas") || toks.includes("most")) && (toks.includes("libre") || toks.includes("libres") || toks.includes("free"))) &&
      !toks.some((t) => DIA_TOK[t] !== undefined)) {
    const esProxBQ = hasPhrase(toks, "semana que viene") || hasPhrase(toks, "next week") || hasPhrase(toks, "la que viene");
    if (esProxBQ) {
      const lunesBQ = isoDesde(L.hoy, -((dowDe(L.hoy) + 6) % 7) + 7);
      const libresBQ: string[] = [];
      let totalBQ = 0;
      for (let iBQ = 0; iBQ < 7; iBQ++) {
        const fBQ = isoDesde(lunesBQ, iBQ);
        const nBQ = L.clientes.filter((c) => c.isActive && !c.blacklisted && c.nextCutDate === fBQ).length;
        totalBQ += nBQ;
        if (nBQ === 0) libresBQ.push(fecha(fBQ, lang));
      }
      return { familia: "huecos", texto: es
        ? (totalBQ === 0 ? "La semana que viene no trae ningún corte puesto: todos sus días están libres en la agenda." : libresBQ.length ? `La semana que viene solo trae cortes puestos en parte: los días sin nada puesto son ${libresBQ.join(", ")}.` : "La semana que viene lleva cortes puestos todos los días: no hay un día libre.")
        : (totalBQ === 0 ? "Next week carries no cut booked: all its days are free in the agenda." : libresBQ.length ? `Next week only carries booked cuts in part: the days with nothing booked are ${libresBQ.join(", ")}.` : "Next week carries booked cuts every day: there is no day off.") };
    }
    const cargaBQ = new Map<number, number>();
    for (const rBQ of L.cargaSemanal) cargaBQ.set(rBQ.dow, (cargaBQ.get(rBQ.dow) ?? 0) + rBQ.n);
    const libresBQ = [1, 2, 3, 4, 5, 6, 0].filter((dBQ) => (cargaBQ.get(dBQ) ?? 0) === 0).map((dBQ) => (es ? DIAS_ES : DIAS_EN)[dBQ]);
    return { familia: "huecos", texto: es
      ? (libresBQ.length ? `Los días sin carga en la agenda son los ${libresBQ.join(", ")}.` : "Todos los días de la semana llevan carga en la agenda: no hay un día vacío.")
      : (libresBQ.length ? `The days with no load in the agenda are ${libresBQ.join(", ")}.` : "Every weekday carries scheduled work: there is no empty day.") };
  }
  // El orden dentro del día se declara
  // (cacería 3BP): el libro trae los cortes
  // del día sin orden, y la lista se servía
  // como si trajera uno. Aquí el orden se
  // declara sin puerta y el día se nombra
  // entero, sin prometer primero ni último.
  if (!nombrado && (toks.includes("primero") || toks.includes("primera") || toks.includes("primer") || toks.includes("first") || toks.includes("cierra") || toks.includes("closes") || toks.includes("abre") || toks.includes("opens") || hasPhrase(toks, "va primero") || hasPhrase(toks, "goes first") || ((toks.includes("ultimo") || toks.includes("ultima") || toks.includes("last")) && (toks.includes("cierra") || toks.includes("closes") || toks.includes("termina") || toks.includes("ends")))) &&
      !toks.includes("pasado") && !toks.includes("pasada") && !hasPhrase(toks, "last week") && !hasPhrase(toks, "last month") &&
      (toks.includes("manana") || toks.includes("tomorrow") || toks.includes("hoy") || toks.includes("today") || toks.some((t) => DIA_TOK[t] !== undefined))) {
    const diaNomBP = toks.find((t) => DIA_TOK[t] !== undefined);
    let fechaBP = L.hoy;
    if (toks.includes("manana") || toks.includes("tomorrow")) fechaBP = isoDesde(L.hoy, 1);
    else if (diaNomBP) { const dowBP = DIA_TOK[diaNomBP]; let deltaBP = (dowBP - dowDe(L.hoy) + 7) % 7; fechaBP = isoDesde(L.hoy, deltaBP); }
    const cortesBP = L.clientes.filter((c) => c.isActive && !c.blacklisted && c.nextCutDate === fechaBP);
    const listaBP = cortesBP.map((c) => `${c.name} (${usd(c.pricePerCut)})`).join(", ");
    return { familia: "desconocido", texto: es
      ? `Eso no lo sé: el libro trae los cortes del día sin orden, no sé quién va primero ni quién cierra. ${fechaBP === L.hoy ? "Hoy" : "Ese día"}, ${fecha(fechaBP, lang)}, tienes ${cortesBP.length} ${cortesBP.length === 1 ? "corte" : "cortes"}${cortesBP.length ? `: ${listaBP}` : ""}.`
      : `That I do not know: the book carries the day's cuts with no order, I do not know who goes first or who closes. ${fechaBP === L.hoy ? "Today" : "That day"}, ${fecha(fechaBP, lang)}, you have ${cortesBP.length} ${cortesBP.length === 1 ? "cut" : "cuts"}${cortesBP.length ? `: ${listaBP}` : ""}.` };
  }
  // La deuda por su edad y el conteo por
  // trabajos sin pagar (cacerías 3BN y
  // 3BO): «hace más de 30 días» se leía
  // como más de $30 y el conteo de
  // clientes con trabajos sin pagar
  // contestaba por el de trabajos. Aquí la
  // edad acota por los días de la deuda y
  // los trabajos cuentan a sus clientes.
  if (!nombrado && (toks.includes("dias") || toks.includes("days")) &&
      (toks.includes("debe") || toks.includes("deben") || toks.includes("deuda") || toks.includes("owe") || toks.includes("owes") || toks.includes("hace"))) {
    const digsBN = toks.filter((t) => /^\d+$/.test(t)).map((t) => parseInt(t, 10));
    const esEntreBN = toks.includes("entre") || toks.includes("between");
    const esMasBN = hasPhrase(toks, "mas de") || hasPhrase(toks, "more than") || toks.includes("over");
    const esMenosBN = hasPhrase(toks, "menos de") || hasPhrase(toks, "less than") || toks.includes("under");
    if (digsBN.length && (esEntreBN || esMasBN || esMenosBN)) {
      const conEdadBN = deudores(L).map((c) => ({ c, edad: c.unpaidSince ? diasEntre(c.unpaidSince, L.hoy) : -1 })).filter((x) => x.edad >= 0);
      const selBN = esEntreBN && digsBN.length >= 2
        ? conEdadBN.filter((x) => x.edad >= Math.min(digsBN[0], digsBN[1]) && x.edad <= Math.max(digsBN[0], digsBN[1]))
        : esMasBN ? conEdadBN.filter((x) => x.edad > digsBN[0]) : conEdadBN.filter((x) => x.edad < digsBN[0]);
      const pideConteoBN = toks.includes("cuantos") || toks.includes("cuantas") || toks.includes("conteo") || hasPhrase(toks, "how many");
      const corteBN = esEntreBN && digsBN.length >= 2 ? (es ? `entre ${Math.min(digsBN[0], digsBN[1])} y ${Math.max(digsBN[0], digsBN[1])} días` : `between ${Math.min(digsBN[0], digsBN[1])} and ${Math.max(digsBN[0], digsBN[1])} days`) : (es ? `${esMasBN ? "más" : "menos"} de ${digsBN[0]} días` : `${esMasBN ? "over" : "under"} ${digsBN[0]} days`);
      if (pideConteoBN) return { familia: "deuda", texto: es
        ? `${selBN.length} ${selBN.length === 1 ? "cliente debe" : "clientes deben"} hace ${corteBN}.`
        : `${selBN.length} ${selBN.length === 1 ? "client has owed" : "clients have owed"} for ${corteBN}.` };
      const totalBN = selBN.reduce((t, x) => t + (x.c.balance ?? 0), 0);
      const listaBN = selBN.map((x) => `${x.c.name}: ${usd(x.c.balance ?? 0)}`).join("; ");
      return { familia: "deuda", texto: es
        ? `Los que deben hace ${corteBN} te deben ${usd(totalBN)} entre ${selBN.length}${selBN.length ? `: ${listaBN}` : ""}.`
        : `Those who have owed for ${corteBN} owe you ${usd(totalBN)} across ${selBN.length}${selBN.length ? `: ${listaBN}` : ""}.` };
    }
  }
  if (!nombrado && (toks.includes("cuantos") || toks.includes("cuantas") || toks.includes("conteo") || toks.includes("cuenta") || hasPhrase(toks, "how many")) &&
      (toks.includes("clientes") || toks.includes("clients")) && (toks.includes("trabajos") || toks.includes("trabajo") || toks.includes("jobs") || toks.includes("job")) &&
      (hasPhrase(toks, "sin pagar") || toks.includes("unpaid") || toks.includes("deben") || toks.includes("debe") || toks.includes("owe") || toks.includes("owes"))) {
    const NUMTRAB = new Map<string, number>([["un", 1], ["uno", 1], ["one", 1], ["dos", 2], ["two", 2], ["tres", 3], ["three", 3], ["cuatro", 4], ["four", 4]]);
    const digTrab = toks.find((t) => /^\d+$/.test(t));
    const palabraTrab = toks.find((t) => NUMTRAB.has(t));
    const nTrab = digTrab !== undefined ? parseInt(digTrab, 10) : (palabraTrab !== undefined ? (NUMTRAB.get(palabraTrab) as number) : null);
    const conTrab = deudores(L).filter((c) => (c.unpaidJobs ?? 0) > 0);
    const esMasTrab = hasPhrase(toks, "o mas") || hasPhrase(toks, "or more");
    if (nTrab === null) return { familia: "deuda", texto: es
      ? `${conTrab.length} ${conTrab.length === 1 ? "cliente tiene" : "clientes tienen"} trabajos sin pagar.`
      : `${conTrab.length} ${conTrab.length === 1 ? "client has" : "clients have"} unpaid jobs.` };
    const selTrab = esMasTrab ? conTrab.filter((c) => (c.unpaidJobs ?? 0) >= nTrab) : conTrab.filter((c) => (c.unpaidJobs ?? 0) === nTrab);
    const nombresTrab = selTrab.map((c) => c.name).join(", ");
    return { familia: "deuda", texto: es
      ? `${selTrab.length} ${selTrab.length === 1 ? "cliente debe" : "clientes deben"} ${esMasTrab ? `${nTrab} o más` : nTrab} ${nTrab === 1 && !esMasTrab ? "trabajo" : "trabajos"} sin pagar${selTrab.length ? `: ${nombresTrab}` : ""}.`
      : `${selTrab.length} ${selTrab.length === 1 ? "client owes" : "clients owe"} ${esMasTrab ? `${nTrab} or more` : nTrab} unpaid ${nTrab === 1 && !esMasTrab ? "job" : "jobs"}${selTrab.length ? `: ${nombresTrab}` : ""}.` };
  }
  // El conteo de huecos de contacto
  // (cacería 3BM): preguntado por su
  // conteo, el hueco de un dato salía en
  // la lista entera de la falta, sin
  // contar. Aquí cada hueco cuenta los
  // suyos y los nombra.
  if (!nombrado && (toks.includes("cuantos") || toks.includes("cuantas") || toks.includes("conteo") || toks.includes("cuenta") || hasPhrase(toks, "how many")) &&
      (toks.includes("telefono") || toks.includes("phone") || toks.includes("direccion") || toks.includes("address")) &&
      (toks.includes("no") || toks.includes("sin") || toks.includes("not") || toks.includes("without") || toks.includes("ningun") || toks.includes("ninguno"))) {
    const esTelBM = toks.includes("telefono") || toks.includes("phone");
    const sinDatoBM = activos(L).filter((c) => esTelBM ? !c.phone : !c.address);
    const nombresBM = sinDatoBM.map((c) => c.name).join(", ");
    return { familia: "falta", texto: es
      ? `${sinDatoBM.length} ${sinDatoBM.length === 1 ? "cliente" : "clientes"} no ${sinDatoBM.length === 1 ? "tiene" : "tienen"} ${esTelBM ? "teléfono" : "dirección"} anotado${sinDatoBM.length ? `: ${nombresBM}` : ""}.`
      : `${sinDatoBM.length} ${sinDatoBM.length === 1 ? "client" : "clients"} ${sinDatoBM.length === 1 ? "has" : "have"} no ${esTelBM ? "phone" : "address"} noted${sinDatoBM.length ? `: ${nombresBM}` : ""}.` };
  }
  // La deuda con filtro de monto trae su
  // total (cacería 3BK): preguntada por su
  // cuánto, la deuda de los de más de una
  // cifra salía con su lista y sin sumar, y
  // la cifra en palabras caía en la deuda
  // entera. Aquí el filtro suma su total y
  // nombra su corte.
  if (!nombrado && (toks.includes("cuanto") || toks.includes("cuanta") || hasPhrase(toks, "how much")) &&
      (toks.includes("debe") || toks.includes("deben") || toks.includes("deuda") || toks.includes("deudas") || toks.includes("owe") || toks.includes("owes")) &&
      (hasPhrase(toks, "mas de") || hasPhrase(toks, "more than") || toks.includes("over") || hasPhrase(toks, "menos de") || hasPhrase(toks, "less than") || toks.includes("under"))) {
    const esMasBK = hasPhrase(toks, "mas de") || hasPhrase(toks, "more than") || toks.includes("over");
    const cifraTxtBK = toks.find((t) => /^\d+$/.test(t));
    const cifraBK = cifraTxtBK !== undefined ? parseInt(cifraTxtBK, 10) : (toks.includes("cien") || toks.includes("hundred") ? 100 : NaN);
    if ((cifraBK >= 100 || toks.includes("dolares") || toks.includes("dollars") || toks.includes("pesos")) && cifraBK < 1900) {
      const filtradosBK = deudores(L).filter((c) => esMasBK ? (c.balance ?? 0) > cifraBK : (c.balance ?? 0) < cifraBK);
      if (filtradosBK.length) {
        const totalBK = filtradosBK.reduce((t, c) => t + (c.balance ?? 0), 0);
        const listaBK = filtradosBK.map((c) => `${c.name}: ${usd(c.balance ?? 0)}`).join("; ");
        return { familia: "deuda", texto: es
          ? `Los que deben ${esMasBK ? "más" : "menos"} de ${usd(cifraBK)} te deben ${usd(totalBK)} entre ${filtradosBK.length}: ${listaBK}.`
          : `Those who owe ${esMasBK ? "over" : "under"} ${usd(cifraBK)} owe you ${usd(totalBK)} across ${filtradosBK.length}: ${listaBK}.` };
      }
      return { familia: "deuda", texto: es
        ? `Nadie debe ${esMasBK ? "más" : "menos"} de ${usd(cifraBK)}.`
        : `Nobody owes ${esMasBK ? "over" : "under"} ${usd(cifraBK)}.` };
    }
  }
  // El ritmo de un cliente por su nombre
  // (cacería 3AS): preguntado por la palabra
  // ritmo o frecuencia, la ficha contestaba
  // con su precio y su deuda sin decir su
  // ritmo, o la comparación de su nombre
  // corto. Aquí el nombrado contesta con su
  // ritmo por delante.
  if (nombrado && (toks.includes("ritmo") || toks.includes("frecuencia") || toks.includes("frequency")) &&
      !toks.includes("vs") && !toks.includes("versus") && !toks.includes("diferencia") && !toks.includes("difference") && !toks.includes("debe") && !toks.includes("deben") && !toks.includes("deuda") && !toks.includes("owe") && !toks.includes("owes") && !toks.includes("debt")) {
    if (nombrado.frequencyDays != null) return { familia: "cliente", texto: es
      ? `${nombrado.name}: paga ${usd(nombrado.pricePerCut)} por corte y viene cada ${nombrado.frequencyDays} días.`
      : `${nombrado.name} comes every ${nombrado.frequencyDays} days. Their price is ${usd(nombrado.pricePerCut)} per cut.` };
    return { familia: "cliente", texto: es
      ? `${nombrado.name} no trae ritmo anotado en el libro.`
      : `${nombrado.name} has no rhythm noted in the book.` };
  }
  // El conteo de propinantes de un alcance
  // (cacería 3BJ): los clientes que dejaron
  // propina no se contaban en ninguna
  // cuenta: el mes servía su total de
  // propina, el censo del libro o la falta
  // de las altas. Aquí se cuentan por su
  // nombre entre los pagos con propina del
  // alcance.
  if (!nombrado && (toks.includes("cuantos") || toks.includes("cuantas") || toks.includes("conteo") || toks.includes("cuenta") || hasPhrase(toks, "how many")) &&
      (toks.includes("clientes") || toks.includes("clients") || toks.includes("propinantes")) &&
      (toks.includes("propina") || toks.includes("propinas") || toks.includes("tip") || toks.includes("tips") || toks.includes("propinaron") || toks.includes("tipped"))) {
    const esAnoBJ = toks.includes("ano") || toks.includes("year");
    const mesBJ = mesRelativo(L, lang, toks);
    const conSenalBJ = esAnoBJ || mesBJ !== null || hasPhrase(toks, "este mes") || hasPhrase(toks, "this month") || toks.some((t) => MES_TOK[t] === parseInt(L.hoy.slice(5, 7), 10) - 1);
    if (conSenalBJ) {
      const enAlcanceBJ = (f: string) => esAnoBJ ? f.startsWith(L.hoy.slice(0, 4)) : f.startsWith(mesBJ ? mesBJ.ym : L.hoy.slice(0, 7));
      const propinantesBJ = new Set(L.pagos.filter((p) => (p.clase === "paid" || p.clase === "prepaid") && (p.propina ?? 0) > 0 && enAlcanceBJ(p.fecha)).map((p) => p.nombre));
      const nombreAlcanceBJ = esAnoBJ ? (es ? "este año" : "this year") : (mesBJ ? mesBJ.nombre : (es ? "este mes" : "this month"));
      if (propinantesBJ.size) return { familia: "cobrado", texto: es
        ? `En ${nombreAlcanceBJ} dejaron propina ${propinantesBJ.size} clientes.`
        : `In ${nombreAlcanceBJ}, ${propinantesBJ.size} clients left a tip.` };
    }
  }
  // Las propinas de la semana antepasada,
  // el que más propina dejó en un mes y el
  // conteo de pagadores de un mes (cacería
  // 3BI): la antepasada caía en el cobrado
  // de su semana, el de más propina en el
  // cobrado de su mes, y los pagadores del
  // mes no se contaban en ninguna cuenta.
  if (!nombrado && (toks.includes("propina") || toks.includes("propinas") || toks.includes("tip") || toks.includes("tips") || toks.includes("tipped")) &&
      (toks.includes("antepasada") || hasPhrase(toks, "week before last"))) {
    const dowHoyBI = new Date(L.hoy + "T12:00:00Z").getUTCDay();
    const lunesBI = isoDesde(L.hoy, -(((dowHoyBI + 6) % 7)));
    const desdeBI = isoDesde(lunesBI, -14), hastaBI = isoDesde(lunesBI, -8);
    const conPropBI = L.pagos.filter((p) => (p.clase === "paid" || p.clase === "prepaid") && (p.propina ?? 0) > 0 && p.fecha >= desdeBI && p.fecha <= hastaBI);
    const sumaBI = conPropBI.reduce((t, p) => t + (p.propina ?? 0), 0);
    return { familia: "cobrado", texto: es
      ? `De propina van ${usd(sumaBI)} la semana antepasada, en ${conPropBI.length} ${conPropBI.length === 1 ? "pago" : "pagos"} con propina, declarado aparte de lo cobrado por trabajo.`
      : `Tips come to ${usd(sumaBI)} the week before last, in ${conPropBI.length} ${conPropBI.length === 1 ? "payment" : "payments"} with a tip, declared apart from what was collected for work.` };
  }
  if (!nombrado && (toks.includes("quien") || toks.includes("who")) && (toks.includes("mas") || toks.includes("most")) &&
      (toks.includes("propina") || toks.includes("propinas") || toks.includes("tip") || toks.includes("tips") || toks.includes("propino") || toks.includes("tipped")) &&
      (mesRelativo(L, lang, toks) !== null || hasPhrase(toks, "este mes") || hasPhrase(toks, "this month") || toks.some((t) => MES_TOK[t] === parseInt(L.hoy.slice(5, 7), 10) - 1))) {
    const mesBI = mesRelativo(L, lang, toks);
    const ymBI = mesBI ? mesBI.ym : L.hoy.slice(0, 7);
    const conPropMesBI = L.pagos.filter((p) => (p.clase === "paid" || p.clase === "prepaid") && (p.propina ?? 0) > 0 && p.fecha.startsWith(ymBI));
    if (conPropMesBI.length) {
      const maxBI = Math.max(...conPropMesBI.map((p) => p.propina ?? 0));
      const duenosBI = conPropMesBI.filter((p) => (p.propina ?? 0) === maxBI);
      const nombresBI = [...new Set(duenosBI.map((p) => p.nombre))];
      const nombreMesBI = mesBI ? mesBI.nombre : (es ? "este mes" : "this month");
      return { familia: "cobrado", texto: es
        ? (nombresBI.length > 1
          ? `La propina más grande de ${nombreMesBI} fue de ${usd(maxBI)}, y la dejaron ${nombresBI.length} clientes: ${nombresBI.join(", ")}.`
          : `La propina más grande de ${nombreMesBI} la dejó ${nombresBI[0]}: ${usd(maxBI)}.`)
        : (nombresBI.length > 1
          ? `The biggest tip of ${nombreMesBI} was ${usd(maxBI)}, and ${nombresBI.length} clients left it: ${nombresBI.join(", ")}.`
          : `The biggest tip of ${nombreMesBI} was left by ${nombresBI[0]}: ${usd(maxBI)}.`) };
    }
  }
  if (!nombrado && (toks.includes("cuantos") || toks.includes("cuantas") || toks.includes("conteo") || toks.includes("cuenta") || hasPhrase(toks, "how many")) &&
      (toks.includes("clientes") || toks.includes("clients") || toks.includes("pagadores") || toks.includes("payers")) &&
      (toks.includes("pagaron") || toks.includes("pagos") || toks.includes("paid")) &&
      (mesRelativo(L, lang, toks) !== null || hasPhrase(toks, "este mes") || hasPhrase(toks, "this month") || toks.some((t) => MES_TOK[t] === parseInt(L.hoy.slice(5, 7), 10) - 1)) &&
      !toks.includes("nunca") && !toks.includes("never")) {
    const mesBI = mesRelativo(L, lang, toks);
    const ymBI = mesBI ? mesBI.ym : L.hoy.slice(0, 7);
    if (ymBI) {
      const pagadoresBI = new Set(L.pagos.filter((p) => (p.clase === "paid" || p.clase === "prepaid") && p.fecha.startsWith(ymBI)).map((p) => p.nombre));
      const nombreMesBI = mesBI ? mesBI.nombre : (es ? "este mes" : "this month");
      if (pagadoresBI.size) return { familia: "cobrado", texto: es
        ? `En ${nombreMesBI} pagaron ${pagadoresBI.size} clientes.`
        : `In ${nombreMesBI}, ${pagadoresBI.size} clients paid.` };
    }
  }
  // Los alcances del año y la deuda de los
  // de una vez (cacería 3BH): el conteo de
  // clientes del año caía en la falta de las
  // altas, el promedio de la propina del año
  // servía su total, y la deuda pelada de
  // los de una vez caía en los trabajos
  // únicos del mes.
  if (!nombrado && (toks.includes("cuantos") || toks.includes("cuantas") || toks.includes("conteo") || toks.includes("cuenta") || hasPhrase(toks, "how many")) &&
      (toks.includes("clientes") || toks.includes("clients")) &&
      (toks.includes("trabaje") || toks.includes("trabajaron") || toks.includes("vinieron") || toks.includes("worked") || toks.includes("work") || toks.includes("came")) &&
      (toks.includes("ano") || toks.includes("year"))) {
    const distintosAno = new Set(L.hechos.filter((h) => h.fecha.startsWith(L.hoy.slice(0, 4))).map((h) => h.nombre));
    if (distintosAno.size) return { familia: "hecho", texto: es
      ? `Este año les trabajaste a ${distintosAno.size} clientes.`
      : `This year you worked for ${distintosAno.size} clients.` };
  }
  if (!nombrado && (toks.includes("promedio") || toks.includes("average") || toks.includes("promedia")) &&
      (toks.includes("propina") || toks.includes("propinas") || toks.includes("tip") || toks.includes("tips")) &&
      (toks.includes("ano") || toks.includes("year"))) {
    const conPropAno = L.pagos.filter((p) => (p.clase === "paid" || p.clase === "prepaid") && (p.propina ?? 0) > 0 && p.fecha.startsWith(L.hoy.slice(0, 4)));
    if (conPropAno.length) {
      const sumaAnoP = conPropAno.reduce((t, p) => t + (p.propina ?? 0), 0);
      return { familia: "cobrado", texto: es
        ? `La propina del año promedia ${usd(sumaAnoP / conPropAno.length)}: salen de ${usd(sumaAnoP)} entre ${conPropAno.length} pagos con propina.`
        : `The year's tip averages ${usd(sumaAnoP / conPropAno.length)}: that is ${usd(sumaAnoP)} across ${conPropAno.length} payments with a tip.` };
    }
  }
  if (!nombrado && (toks.includes("debe") || toks.includes("deben") || toks.includes("deuda") || toks.includes("deudas") || toks.includes("owe") || toks.includes("owes") || toks.includes("deudores") || toks.includes("deudor")) &&
      (hasPhrase(toks, "de una vez") || hasPhrase(toks, "one time") || hasPhrase(toks, "one-time") || toks.includes("unico") || toks.includes("unicos"))) {
    const rUnicos = respDeuda(L, lang, toks);
    if (rUnicos) return rUnicos;
  }
  // El conteo de un día nombrado (cacería
  // 3BD): preguntado por su cuenta, el día
  // contestaba con su lista sin decir su
  // número, con el total de su mes o con la
  // lectura del monto. Aquí el día se cuenta
  // en su fecha exacta.
  if (!nombrado && (toks.includes("cuantos") || toks.includes("cuantas") || toks.includes("conteo") || toks.includes("cuenta") || hasPhrase(toks, "how many"))) {
    const iMesCD = toks.findIndex((t) => MES_TOK[t] !== undefined);
    if (iMesCD >= 0) {
      const diaTxtCD = toks.slice(0, iMesCD).reverse().find((t) => /^\d{1,2}$/.test(t)) ??
        (iMesCD + 1 < toks.length && /^\d{1,2}(st|nd|rd|th)?$/.test(toks[iMesCD + 1]) ? toks[iMesCD + 1].replace(/(st|nd|rd|th)$/, "") : undefined);
      const diaCD = diaTxtCD !== undefined ? parseInt(diaTxtCD, 10) : NaN;
      if (diaCD >= 1 && diaCD <= 31) {
        const m0CD = MES_TOK[toks[iMesCD]];
        const esteMCD = parseInt(L.hoy.slice(5, 7), 10) - 1;
        const anioCD = parseInt(L.hoy.slice(0, 4), 10) + (m0CD > esteMCD ? -1 : 0);
        const fechaCD = `${anioCD}-${String(m0CD + 1).padStart(2, "0")}-${String(diaCD).padStart(2, "0")}`;
        const fechaTxtCD = fecha(fechaCD, lang);
        if (toks.includes("pagos") || toks.includes("pago") || toks.includes("payments") || toks.includes("payment")) {
          const nCD = L.pagos.filter((p) => (p.clase === "paid" || p.clase === "prepaid") && p.fecha === fechaCD).length;
          return { familia: "cobrado", texto: es
            ? `El ${fechaTxtCD} entraron ${nCD} ${nCD === 1 ? "pago" : "pagos"}.`
            : `On ${fechaTxtCD}, ${nCD} ${nCD === 1 ? "payment" : "payments"} came in.` };
        }
        if (toks.includes("trabajos") || toks.includes("trabajo") || toks.includes("jobs") || toks.includes("job") || toks.includes("hubo")) {
          const nCD = L.hechos.filter((h) => h.fecha === fechaCD).length;
          return { familia: "hecho", texto: es
            ? `El ${fechaTxtCD} hiciste ${nCD} ${nCD === 1 ? "trabajo" : "trabajos"}.`
            : `On ${fechaTxtCD} you did ${nCD} ${nCD === 1 ? "job" : "jobs"}.` };
        }
      }
    }
  }
  // Las caras de menos por su pago y por su
  // año, el promedio de la propina y el
  // conteo de clientes de un mes (cacería
  // 3BG): el que menos pagó en un mes caía
  // en su cobrado o en el del año, el de
  // menos trabajo del año no se nombraba,
  // el promedio de la propina servía su
  // total y el conteo de clientes del mes
  // servía su hecho o su censo.
  if (!nombrado && (toks.includes("quien") || toks.includes("quienes") || toks.includes("who")) &&
      (toks.includes("pago") || toks.includes("pagaron") || toks.includes("paid")) && (toks.includes("menos") || toks.includes("least")) &&
      !toks.includes("propina") && !toks.includes("propinas") && !toks.includes("tip") && !toks.includes("tips") &&
      (mesRelativo(L, lang, toks) !== null || toks.some((t) => MES_TOK[t] !== undefined))) {
    const mesMP = mesRelativo(L, lang, toks);
    const ymMP = mesMP ? mesMP.ym : L.hoy.slice(0, 7);
    const tokMP = toks.find((t) => MES_TOK[t] !== undefined);
    const nombreMP = mesMP ? mesMP.nombre : (tokMP !== undefined ? (es ? MESES_ES[MES_TOK[tokMP]] : MESES_EN[MES_TOK[tokMP]]) : (es ? "este mes" : "this month"));
    const sumasMP = new Map<string, { total: number; n: number }>();
    for (const p of L.pagos) {
      if (p.clase !== "paid" && p.clase !== "prepaid") continue;
      if (!p.fecha.startsWith(ymMP)) continue;
      const e = sumasMP.get(p.nombre) ?? { total: 0, n: 0 };
      e.total += p.monto; e.n += 1;
      sumasMP.set(p.nombre, e);
    }
    if (sumasMP.size) {
      const minMP = Math.min(...[...sumasMP.values()].map((e) => e.total));
      const carasMP = [...sumasMP.entries()].filter(([, e]) => e.total === minMP);
      const [nombreMin, datosMin] = carasMP[0];
      return { familia: "cobrado", texto: es
        ? `Quien menos te pagó en ${nombreMP} fue ${carasMP.map(([n]) => n).join(", ")}: ${usd(minMP)} en ${datosMin.n} ${datosMin.n === 1 ? "pago" : "pagos"}.`
        : `The one who paid you the least in ${nombreMP} was ${carasMP.map(([n]) => n).join(", ")}: ${usd(minMP)} in ${datosMin.n} ${datosMin.n === 1 ? "payment" : "payments"}.` };
    }
  }
  if (!nombrado && (hasPhrase(toks, "menos trabajo") || hasPhrase(toks, "least work")) &&
      (toks.includes("ano") || toks.includes("year")) &&
      !toks.includes("debe") && !toks.includes("deben") && !toks.includes("owe") && !toks.includes("pago") && !toks.includes("pagos") && !toks.includes("paid")) {
    const conValorMen = L.porCliente.filter((p) => (p.valor12 ?? 0) > 0);
    if (conValorMen.length) {
      const minVA = Math.min(...conValorMen.map((p) => p.valor12 ?? 0));
      const carasVA = conValorMen.filter((p) => (p.valor12 ?? 0) === minVA)
        .map((p) => L.clientes.find((c) => c.id === p.id)?.name).filter((n): n is string => !!n);
      if (carasVA.length) return { familia: "fieles", texto: es
        ? `Quien menos trabajo hizo este año fue ${carasVA.join(", ")}: ${usd(minVA)} de trabajo en los últimos 12 meses.`
        : `The one who did the least work this year was ${carasVA.join(", ")}: ${usd(minVA)} of work in the last 12 months.` };
    }
    const sumasMenAno = new Map<string, number>();
    for (const h of L.hechos) if (h.fecha.startsWith(L.hoy.slice(0, 4))) sumasMenAno.set(h.nombre, (sumasMenAno.get(h.nombre) ?? 0) + h.monto);
    if (sumasMenAno.size) {
      const minMA = Math.min(...sumasMenAno.values());
      const carasMA = [...sumasMenAno.entries()].filter(([, t]) => t === minMA).map(([n]) => n);
      return { familia: "hecho", texto: es
        ? `Quien menos trabajo hizo este año fue ${carasMA.join(", ")}: ${usd(minMA)} de trabajo anotado este año.`
        : `The one who did the least work this year was ${carasMA.join(", ")}: ${usd(minMA)} of noted work this year.` };
    }
  }
  if (!nombrado && (toks.includes("promedio") || toks.includes("average") || toks.includes("promedia")) &&
      (toks.includes("propina") || toks.includes("propinas") || toks.includes("tip") || toks.includes("tips")) &&
      (mesRelativo(L, lang, toks) !== null || toks.some((t) => MES_TOK[t] !== undefined))) {
    const mesPP = mesRelativo(L, lang, toks);
    const ymPP = mesPP ? mesPP.ym : L.hoy.slice(0, 7);
    const tokPP = toks.find((t) => MES_TOK[t] !== undefined);
    const nombrePP = mesPP ? mesPP.nombre : (tokPP !== undefined ? (es ? MESES_ES[MES_TOK[tokPP]] : MESES_EN[MES_TOK[tokPP]]) : (es ? "este mes" : "this month"));
    const conPropPP = L.pagos.filter((p) => (p.clase === "paid" || p.clase === "prepaid") && (p.propina ?? 0) > 0 && p.fecha.startsWith(ymPP));
    if (conPropPP.length) {
      const sumaPP = conPropPP.reduce((t, p) => t + (p.propina ?? 0), 0);
      return { familia: "cobrado", texto: es
        ? `La propina de ${nombrePP} promedia ${usd(sumaPP / conPropPP.length)}: salen de ${usd(sumaPP)} entre ${conPropPP.length} pagos con propina.`
        : `The tip in ${nombrePP} averages ${usd(sumaPP / conPropPP.length)}: that is ${usd(sumaPP)} across ${conPropPP.length} payments with a tip.` };
    }
  }
  if (!nombrado && (toks.includes("cuantos") || toks.includes("cuantas") || toks.includes("conteo") || toks.includes("cuenta") || hasPhrase(toks, "how many")) &&
      (toks.includes("clientes") || toks.includes("clients")) &&
      (toks.includes("trabaje") || toks.includes("trabajaron") || toks.includes("vinieron") || toks.includes("worked") || toks.includes("work") || toks.includes("came")) &&
      (mesRelativo(L, lang, toks) !== null || toks.some((t) => MES_TOK[t] !== undefined))) {
    const mesCC = mesRelativo(L, lang, toks);
    const ymCC = mesCC ? mesCC.ym : L.hoy.slice(0, 7);
    const tokCC = toks.find((t) => MES_TOK[t] !== undefined);
    const nombreCC = mesCC ? mesCC.nombre : (tokCC !== undefined ? (es ? MESES_ES[MES_TOK[tokCC]] : MESES_EN[MES_TOK[tokCC]]) : (es ? "este mes" : "this month"));
    const distintosCC = new Set(L.hechos.filter((h) => h.fecha.startsWith(ymCC)).map((h) => h.nombre));
    if (distintosCC.size) return { familia: "hecho", texto: es
      ? `En ${nombreCC} les trabajaste a ${distintosCC.size} clientes.`
      : `In ${nombreCC} you worked for ${distintosCC.size} clients.` };
  }
  // Las caras de menos del trabajo y de la
  // deuda (cacería 3BF): la que menos trabajo
  // tiene en un mes no se nombraba, y el
  // deudor más chico caía en la lista entera
  // en sus formas de «chico». La de menos
  // trabajo sale de la suma de los hechos del
  // mes por cliente, por su mínimo; el deudor
  // más chico, del saldo menor.
  if (!nombrado && (hasPhrase(toks, "menos trabajo") || hasPhrase(toks, "least work")) &&
      (toks.some((t) => MES_TOK[t] !== undefined) || hasPhrase(toks, "este mes") || hasPhrase(toks, "this month")) &&
      !toks.includes("debe") && !toks.includes("deben") && !toks.includes("owe") && !toks.includes("pago") && !toks.includes("pagos") && !toks.includes("paid")) {
    const mesMen = mesRelativo(L, lang, toks);
    const ymMen = mesMen ? mesMen.ym : L.hoy.slice(0, 7);
    const sumasMen = new Map<string, number>();
    for (const h of L.hechos) if (h.fecha.startsWith(ymMen)) sumasMen.set(h.nombre, (sumasMen.get(h.nombre) ?? 0) + h.monto);
    if (sumasMen.size) {
      const minMen = Math.min(...sumasMen.values());
      const nombresMen = [...sumasMen.entries()].filter(([, t]) => t === minMen).map(([n]) => n);
      const tokMesMen = toks.find((t) => MES_TOK[t] !== undefined);
      const nombreMesMen = mesMen ? mesMen.nombre : (tokMesMen !== undefined ? (es ? MESES_ES[MES_TOK[tokMesMen]] : MESES_EN[MES_TOK[tokMesMen]]) : (es ? "este mes" : "this month"));
      return { familia: "hecho", texto: es
        ? `Quien menos trabajo hizo en ${nombreMesMen} fue ${nombresMen.join(", ")}: ${usd(minMen)} de trabajo hecho.`
        : `The one who did the least work in ${nombreMesMen} was ${nombresMen.join(", ")}: ${usd(minMen)} of work done.` };
    }
  }
  if (!nombrado && (toks.includes("quien") || toks.includes("quienes") || toks.includes("who")) &&
      (toks.includes("chico") || toks.includes("chica") || toks.includes("smallest")) &&
      (toks.includes("deudor") || toks.includes("deudores") || toks.includes("deuda") || toks.includes("debe") || toks.includes("deben") || toks.includes("debtor") || toks.includes("debtors") || toks.includes("owe") || toks.includes("owes"))) {
    const deuds = deudores(L);
    if (deuds.length) {
      const minD = Math.min(...deuds.map((c) => c.balance ?? 0));
      const chicos = deuds.filter((c) => (c.balance ?? 0) === minD);
      return { familia: "deuda", texto: es
        ? `Quien menos te debe es ${chicos.map((c) => nombreCorto(c)).join(", ")}: ${usd(minD)}${chicos[0].unpaidSince ? `, desde el ${fecha(chicos[0].unpaidSince, lang)}` : ""}.`
        : `The one who owes you the least is ${chicos.map((c) => nombreCorto(c)).join(", ")}: ${usd(minD)}${chicos[0].unpaidSince ? `, since ${fecha(chicos[0].unpaidSince, lang)}` : ""}.` };
    }
  }
  // Las cabezas del año y del mes pasado, y
  // el conteo de trabajos de hoy (cacería
  // 3BE): el que más pagó en un mes pasado
  // caía en la cabeza del año, el cliente con
  // más trabajo del año no se nombraba y el
  // conteo pelado de trabajos de hoy caía en
  // lo pendiente. La cabeza del año sale del
  // valor de 12 meses de cada cliente; la del
  // mes, de los pagos de ese mes.
  if (!nombrado && (hasPhrase(toks, "mas trabajo") || hasPhrase(toks, "most work") || hasPhrase(toks, "more work")) &&
      (toks.includes("ano") || toks.includes("year")) &&
      !toks.includes("debe") && !toks.includes("deben") && !toks.includes("owe") && !toks.includes("pago") && !toks.includes("pagos") && !toks.includes("paid")) {
    const conValor = L.porCliente.filter((p) => (p.valor12 ?? 0) > 0);
    if (conValor.length) {
      const maxV = Math.max(...conValor.map((p) => p.valor12 ?? 0));
      const cabezas = conValor.filter((p) => (p.valor12 ?? 0) === maxV)
        .map((p) => L.clientes.find((c) => c.id === p.id)?.name).filter((n): n is string => !!n);
      if (cabezas.length) return { familia: "fieles", texto: es
        ? `Quien más trabajo hizo este año fue ${cabezas.join(", ")}: ${usd(maxV)} de trabajo en los últimos 12 meses.`
        : `The one who did the most work this year was ${cabezas.join(", ")}: ${usd(maxV)} of work in the last 12 months.` };
    }
    // Sin valor de 12 meses en la lectura, la
    // cabeza del año sale de los hechos del
    // año anotados, con esa base dicha.
    const sumasAno = new Map<string, number>();
    for (const h of L.hechos) if (h.fecha.startsWith(L.hoy.slice(0, 4))) sumasAno.set(h.nombre, (sumasAno.get(h.nombre) ?? 0) + h.monto);
    if (sumasAno.size) {
      const [nombreAno, totalAno] = [...sumasAno.entries()].sort((a, b) => b[1] - a[1])[0];
      return { familia: "hecho", texto: es
        ? `Quien más trabajo hizo este año fue ${nombreAno}: ${usd(totalAno)} de trabajo anotado este año.`
        : `The one who did the most work this year was ${nombreAno}: ${usd(totalAno)} of noted work this year.` };
    }
  }
  if (!nombrado && (toks.includes("quien") || toks.includes("quienes") || toks.includes("who")) &&
      (toks.includes("pago") || toks.includes("pagaron") || toks.includes("paid")) && (toks.includes("mas") || toks.includes("most")) &&
      !toks.includes("propina") && !toks.includes("propinas") && !toks.includes("tip") && !toks.includes("tips")) {
    const mesPM = mesRelativo(L, lang, toks);
    if (mesPM) {
      const sumasPM = new Map<string, { total: number; n: number }>();
      for (const p of L.pagos) {
        if (p.clase !== "paid" && p.clase !== "prepaid") continue;
        if (!p.fecha.startsWith(mesPM.ym)) continue;
        const e = sumasPM.get(p.nombre) ?? { total: 0, n: 0 };
        e.total += p.monto; e.n += 1;
        sumasPM.set(p.nombre, e);
      }
      if (sumasPM.size) {
        const [nombrePM, datosPM] = [...sumasPM.entries()].sort((a, b) => b[1].total - a[1].total)[0];
        return { familia: "cobrado", texto: es
          ? `Quien más te pagó en ${mesPM.nombre} fue ${nombrePM}: ${usd(datosPM.total)} en ${datosPM.n} ${datosPM.n === 1 ? "pago" : "pagos"}.`
          : `The one who paid you the most in ${mesPM.nombre} was ${nombrePM}: ${usd(datosPM.total)} in ${datosPM.n} ${datosPM.n === 1 ? "payment" : "payments"}.` };
      }
    }
  }
  if (!nombrado && (toks.includes("conteo") || toks.includes("cuenta")) &&
      (toks.includes("trabajos") || toks.includes("trabajo") || toks.includes("jobs") || toks.includes("job")) &&
      (toks.includes("hoy") || toks.includes("today")) && !toks.includes("tengo") && !toks.includes("have")) {
    const nHoy = L.hechos.filter((h) => h.fecha === L.hoy).length;
    return { familia: "hecho", texto: es
      ? `Hoy hiciste ${nHoy} ${nHoy === 1 ? "trabajo" : "trabajos"}.`
      : `You did ${nHoy} ${nHoy === 1 ? "job" : "jobs"} today.` };
  }
  // El cliente con más trabajo de un mes
  // nombrado (cacería 3BD): su brazo vive en
  // la suma compuesta, pero las formas con
  // «hice» y la inglesa caían antes en la
  // lista de los que vinieron o en el total
  // del mes. Se compone aquí, con la misma
  // cuenta: la suma de los hechos del mes
  // por cliente.
  if (!nombrado && (hasPhrase(toks, "mas trabajo") || hasPhrase(toks, "most work") || hasPhrase(toks, "more work")) &&
      (toks.some((t) => MES_TOK[t] !== undefined) || hasPhrase(toks, "este mes") || hasPhrase(toks, "this month")) &&
      !toks.includes("debe") && !toks.includes("deben") && !toks.includes("owe") && !toks.includes("pago") && !toks.includes("pagos") && !toks.includes("paid")) {
    const mesMT = mesRelativo(L, lang, toks);
    const ymMT = mesMT ? mesMT.ym : L.hoy.slice(0, 7);
    const sumasMT = new Map<string, number>();
    for (const h of L.hechos) if (h.fecha.startsWith(ymMT)) sumasMT.set(h.nombre, (sumasMT.get(h.nombre) ?? 0) + h.monto);
    if (sumasMT.size) {
      const [nombreMT, totalMT] = [...sumasMT.entries()].sort((a, b) => b[1] - a[1])[0];
      const tokMesMT = toks.find((t) => MES_TOK[t] !== undefined);
      const nombreMesMT = mesMT ? mesMT.nombre : (tokMesMT !== undefined ? (es ? MESES_ES[MES_TOK[tokMesMT]] : MESES_EN[MES_TOK[tokMesMT]]) : (es ? "este mes" : "this month"));
      return { familia: "hecho", texto: es
        ? `Quien más trabajo hizo en ${nombreMesMT} fue ${nombreMT}: ${usd(totalMT)} de trabajo hecho.`
        : `The one who did the most work in ${nombreMesMT} was ${nombreMT}: ${usd(totalMT)} of work done.` };
    }
  }
  // El cliente más antiguo por su primer
  // trabajo (cacería 3AX): la falta asentada
  // decía que el libro no guarda la fecha del
  // primer trabajo, y la lectura sí la guarda
  // por cliente. Cuando la trae, el más antiguo
  // se nombra por ella, con su base dicha;
  // cuando no la trae, la falta sigue.
  if (!nombrado && (((toks.includes("antiguo") || toks.includes("antigua") || toks.includes("oldest") || toks.includes("viejo") || toks.includes("vieja")) &&
      (toks.includes("cliente") || toks.includes("client") || toks.includes("quien") || toks.includes("quienes") || toks.includes("who"))) ||
      hasPhrase(toks, "lleva mas tiempo") || hasPhrase(toks, "mas tiempo conmigo") || hasPhrase(toks, "been with me the longest") || hasPhrase(toks, "longest with me") ||
      hasPhrase(toks, "lleva mas anos") || hasPhrase(toks, "mas anos conmigo") || hasPhrase(toks, "mas anos de cliente") || hasPhrase(toks, "de mas anos") || hasPhrase(toks, "client the longest") || hasPhrase(toks, "been my client the longest")) &&
      !toks.includes("deuda") && !toks.includes("debe") && !toks.includes("deben") && !toks.includes("owe") && !toks.includes("owes") && !toks.includes("debt") && !toks.includes("debts") && !toks.includes("sin") &&
      !toks.includes("saldo") && !toks.includes("saldos") && !toks.includes("balance") && !toks.includes("balances")) {
    const conPrimero = L.porCliente.filter((p) => p.primerHecho);
    if (conPrimero.length) {
      const minPrim = conPrimero.map((p) => p.primerHecho!).sort()[0];
      const viejos = conPrimero.filter((p) => p.primerHecho === minPrim)
        .map((p) => L.clientes.find((c) => c.id === p.id)?.name).filter((n): n is string => !!n);
      const conAnoPrim = minPrim.slice(0, 4) !== L.hoy.slice(0, 4) ? (es ? `${fecha(minPrim, lang)} de ${minPrim.slice(0, 4)}` : `${fecha(minPrim, lang)}, ${minPrim.slice(0, 4)}`) : fecha(minPrim, lang);
      if (viejos.length) return { familia: "cliente", texto: es
        ? `Por su primer trabajo anotado, ${viejos.length > 1 ? "los clientes más antiguos son" : "tu cliente más antiguo es"} ${viejos.join(", ")}: su primer trabajo es del ${conAnoPrim}.`
        : `By their first noted job, your ${viejos.length > 1 ? "oldest clients are" : "oldest client is"} ${viejos.join(", ")}: their first job is from ${conAnoPrim}.` };
    }
  }
  // El cliente más nuevo por su primer trabajo (hallazgo de la
  // 3BR, cura asentada en el acta de reanudación del 2026-12-08):
  // el brazo espejo del más antiguo. El libro no trae el alta,
  // así que el extremo nuevo se lee por el primerHecho mayor,
  // con su base dicha; sin esa lectura, la forma no se inventa.
  if (!nombrado && (((toks.includes("nuevo") || toks.includes("nueva") || toks.includes("newest")) &&
      (toks.includes("cliente") || toks.includes("client") || toks.includes("clientes") || toks.includes("clients") || toks.includes("quien") || toks.includes("quienes") || toks.includes("who"))) ||
      hasPhrase(toks, "empezo ultimo") || hasPhrase(toks, "ultimo que empezo") || hasPhrase(toks, "ultimo en empezar") || hasPhrase(toks, "empezo hace menos tiempo") || hasPhrase(toks, "empezo hace poco") || hasPhrase(toks, "lleva menos tiempo") || hasPhrase(toks, "started with me last") || hasPhrase(toks, "started last")) &&
      !toks.includes("deuda") && !toks.includes("debe") && !toks.includes("deben") && !toks.includes("owe") && !toks.includes("owes") && !toks.includes("debt") && !toks.includes("debts") && !toks.includes("sin") &&
      !toks.includes("saldo") && !toks.includes("saldos") && !toks.includes("balance") && !toks.includes("balances")) {
    const conPrimeroN = L.porCliente.filter((p) => p.primerHecho);
    if (conPrimeroN.length) {
      const maxPrim = conPrimeroN.map((p) => p.primerHecho!).sort().slice(-1)[0];
      const nuevos = conPrimeroN.filter((p) => p.primerHecho === maxPrim)
        .map((p) => L.clientes.find((c) => c.id === p.id)?.name).filter((n): n is string => !!n);
      const conAnoPrimN = maxPrim.slice(0, 4) !== L.hoy.slice(0, 4) ? (es ? `${fecha(maxPrim, lang)} de ${maxPrim.slice(0, 4)}` : `${fecha(maxPrim, lang)}, ${maxPrim.slice(0, 4)}`) : fecha(maxPrim, lang);
      if (nuevos.length) return { familia: "cliente", texto: es
        ? `Por su primer trabajo anotado, ${nuevos.length > 1 ? "los clientes más nuevos son" : "tu cliente más nuevo es"} ${nuevos.join(", ")}: su primer trabajo es del ${conAnoPrimN}.`
        : `By their first noted job, your ${nuevos.length > 1 ? "newest clients are" : "newest client is"} ${nuevos.join(", ")}: their first job is from ${conAnoPrimN}.` };
    }
  }
  // Los días de un mes por su conteo (cacería
  // 3BC): los días con pagos de un mes nombrado
  // contestaban con los del mes en curso, y los
  // días con trabajo no se contaban. Se cuentan
  // los días distintos del mes, en las dos
  // cuentas.
  if (!nombrado && (toks.includes("dias") || toks.includes("days")) &&
      (toks.some((t) => MES_TOK[t] !== undefined) || hasPhrase(toks, "mes pasado") || hasPhrase(toks, "last month"))) {
    const mesDias = mesRelativo(L, lang, toks);
    if (mesDias) {
      if (toks.includes("pagos") || toks.includes("pago") || toks.includes("payments") || toks.includes("payment") || toks.includes("entraron")) {
        const diasPag = [...new Set(L.pagos.filter((p) => (p.clase === "paid" || p.clase === "prepaid") && p.fecha.startsWith(mesDias.ym)).map((p) => p.fecha))].sort();
        return { familia: "cobrado", texto: es
          ? `Entraron pagos en ${diasPag.length} ${diasPag.length === 1 ? "día" : "días"} de ${mesDias.nombre}.`
          : `Payments came in on ${diasPag.length} ${diasPag.length === 1 ? "day" : "days"} in ${mesDias.nombre}.` };
      }
      if (toks.includes("trabajo") || toks.includes("trabajos") || toks.includes("hice") || toks.includes("work") || toks.includes("jobs") || toks.includes("job")) {
        const diasTra = [...new Set(L.hechos.filter((h) => h.fecha.startsWith(mesDias.ym)).map((h) => h.fecha))].sort();
        return { familia: "hecho", texto: es
          ? `Hiciste trabajo en ${diasTra.length} ${diasTra.length === 1 ? "día" : "días"} de ${mesDias.nombre}.`
          : `You worked on ${diasTra.length} ${diasTra.length === 1 ? "day" : "days"} in ${mesDias.nombre}.` };
      }
    }
  }
  // La diferencia de un mes y el conteo pelado
  // de pagos de un mes (cacería 3BA): la
  // diferencia caía en el cobrado o en la
  // negación de la agenda, y el conteo con su
  // nombre caía en desconocido aun en el mes
  // en curso; sus despachos van al tiempo y
  // al cobrado.
  if (!nombrado && (toks.includes("diferencia") || toks.includes("difference")) &&
      (toks.some((t) => MES_TOK[t] !== undefined) || hasPhrase(toks, "mes pasado") || hasPhrase(toks, "last month"))) {
    const mesDif = mesRelativo(L, lang, toks);
    const ymDif = mesDif ? mesDif.ym : L.hoy.slice(0, 7);
    const nomDif = mesDif ? mesDif.nombre : (es ? MESES_ES[Number(L.hoy.slice(5, 7)) - 1] : MESES_EN[Number(L.hoy.slice(5, 7)) - 1]);
    const hDif = hechoDelMes(L, ymDif);
    const cDif = cobradoDelMes(L, ymDif);
    if (hDif && cDif) return { familia: "hecho", texto: es
      ? `En ${nomDif} hiciste ${usd(hDif.valor)} y cobraste ${usd(cDif.valor)}: la diferencia es ${usd(hDif.valor - cDif.valor)}.`
      : `In ${nomDif} you did ${usd(hDif.valor)} and collected ${usd(cDif.valor)}: the difference is ${usd(hDif.valor - cDif.valor)}.` };
  }
  if (!nombrado && (toks.includes("pagos") || toks.includes("pago") || toks.includes("payments") || toks.includes("payment")) &&
      (toks.includes("conteo") || toks.includes("cuenta")) &&
      (toks.some((t) => MES_TOK[t] !== undefined) || toks.includes("mes") || toks.includes("month"))) {
    if (toks.some((t) => MES_TOK[t] !== undefined)) {
      const rMesC = respTiempoRelativo(L, lang, toks);
      if (rMesC) return rMesC;
    }
    return respCobrado(L, lang, toks);
  }
  // El umbral por abajo con «bajo» (cacería
  // 3AY): «¿cuántos deudores quedan bajo
  // $100?» caía en la falta del movimiento;
  // su despacho va a la deuda.
  if (!nombrado && (toks.includes("bajo") || toks.includes("under")) && toks.some((t) => /^\d+$/.test(t)) &&
      (toks.includes("deudores") || toks.includes("deben") || toks.includes("debe") || toks.includes("owe") || toks.includes("owes") || toks.includes("debtors"))) return respDeuda(L, lang, toks);
  // Los conteos del año por su clase (cacería
  // 3AY): ni cortes, ni trabajos, ni únicos,
  // ni extras del año se contaban; el total
  // contestaba. Se cuentan de los trabajos
  // anotados del año, con su base dicha.
  if (!nombrado && (toks.includes("ano") || toks.includes("year")) &&
      (toks.includes("cuantos") || toks.includes("cuantas") || toks.includes("conteo") || toks.includes("cuenta") || hasPhrase(toks, "how many")) &&
      !toks.includes("pasado") && !toks.includes("last") &&
      !toks.some((t) => MES_TOK[t] !== undefined)) {
    const claseAno = toks.includes("extra") || toks.includes("extras") ? "extra"
      : (toks.includes("unico") || toks.includes("unicos") || hasPhrase(toks, "one time") || hasPhrase(toks, "one-time")) ? "one_time"
      : (toks.includes("corte") || toks.includes("cortes") || toks.includes("cut") || toks.includes("cuts")) ? "cut" : null;
    if (claseAno !== null || toks.includes("trabajos") || toks.includes("trabajo") || toks.includes("jobs") || toks.includes("job")) {
      const delAno = L.hechos.filter((h) => h.fecha.slice(0, 4) === L.hoy.slice(0, 4));
      const deClase = claseAno === null ? delAno : delAno.filter((h) => h.clase === claseAno);
      const nomClase = claseAno === "extra" ? (es ? "extras" : "extras") : claseAno === "one_time" ? (es ? "trabajos únicos" : "one-time jobs") : claseAno === "cut" ? (es ? "cortes" : "cuts") : (es ? "trabajos" : "jobs");
      return { familia: "hecho", texto: es
        ? `Este año hiciste ${deClase.length} ${nomClase}: salen de los ${delAno.length} trabajos anotados del año.`
        : `This year you did ${deClase.length} ${nomClase}: from the ${delAno.length} noted jobs of the year.` };
    }
  }
  // El día con más pagos de un mes (cacería
  // 3BB): no se nombraba en ninguna forma. Se
  // cuentan los pagos del mes por día y se
  // nombra el mayor, con su empate declarado.
  if (!nombrado && (toks.includes("dia") || toks.includes("day")) && (toks.includes("mas") || toks.includes("most")) &&
      (toks.includes("pagos") || toks.includes("pago") || toks.includes("payments") || toks.includes("payment") || toks.includes("entraron"))) {
    const mesDP = mesRelativo(L, lang, toks);
    const mesTokDP = toks.find((t) => MES_TOK[t] !== undefined);
    const ymDP = mesDP ? mesDP.ym : (mesTokDP !== undefined || hasPhrase(toks, "este mes") || hasPhrase(toks, "this month") ? L.hoy.slice(0, 7) : null);
    if (ymDP) {
      const porDiaP = new Map<string, number>();
      for (const p of L.pagos) if ((p.clase === "paid" || p.clase === "prepaid") && p.fecha.startsWith(ymDP)) porDiaP.set(p.fecha, (porDiaP.get(p.fecha) ?? 0) + 1);
      if (porDiaP.size) {
        const maxP = Math.max(...porDiaP.values());
        const diasP = [...porDiaP.entries()].filter(([, n]) => n === maxP).sort((a, b) => a[0].localeCompare(b[0]));
        const nomMesDP = mesDP ? mesDP.nombre : (es ? MESES_ES[Number(L.hoy.slice(5, 7)) - 1] : MESES_EN[Number(L.hoy.slice(5, 7)) - 1]);
        const listaDP = diasP.map(([f]) => es ? `el ${fecha(f, lang)}` : `on ${fecha(f, lang)}`).join(es ? " y " : " and ");
        return { familia: "cobrado", texto: diasP.length > 1
          ? (es ? `El día con más pagos de ${nomMesDP} está empatado: ${listaDP}, con ${maxP} pagos cada uno.` : `The day with the most payments in ${nomMesDP} is tied: ${listaDP}, with ${maxP} payments each.`)
          : (es ? `El día con más pagos de ${nomMesDP} es ${listaDP}: entraron ${maxP} pagos.` : `The day with the most payments in ${nomMesDP} is ${listaDP}: ${maxP} payments came in.`) };
      }
    }
  }
  // El día extremo de la semana y la suma de
  // hoy y mañana (cacería 3AX): el día con más
  // o menos puesto no salía de la lista, y dos
  // días no se sumaban juntos; sus despachos
  // van a la agenda y a la suma de los dos
  // días. Y el conteo de temporada con deuda
  // va a la deuda, no al censo entero.
  if (!nombrado && (toks.includes("dia") || toks.includes("day")) && (toks.includes("mas") || toks.includes("menos") || toks.includes("most") || toks.includes("least")) &&
      (toks.includes("puesto") || toks.includes("puestos") || toks.includes("booked") || toks.includes("agenda") || toks.includes("suma") || toks.includes("pesa"))) {
    const lunesX = isoDesde(L.hoy, -((dowDe(L.hoy) + 6) % 7));
    const finX = isoDesde(lunesX, 6);
    const porDiaX = new Map<string, { n: number; suma: number }>();
    for (const c of L.clientes) {
      if (!c.nextCutDate || c.nextCutDate < L.hoy || c.nextCutDate > finX) continue;
      const g = porDiaX.get(c.nextCutDate) ?? { n: 0, suma: 0 };
      g.n += 1; g.suma += c.pricePerCut;
      porDiaX.set(c.nextCutDate, g);
    }
    const diasX = [...porDiaX.entries()].sort((a, b) => a[1].suma - b[1].suma);
    if (diasX.length) {
      const pideMasX = toks.includes("mas") || toks.includes("most");
      const [fX, gX] = pideMasX ? diasX[diasX.length - 1] : diasX[0];
      return { familia: "hoy", texto: es
        ? `El día con ${pideMasX ? "más" : "menos"} puesto de esta semana es el ${DIAS_ES[dowDe(fX)]} ${fecha(fX, lang)}: ${usd(gX.suma)} en ${gX.n} ${gX.n === 1 ? "corte" : "cortes"}.`
        : `The day with the ${pideMasX ? "most" : "least"} booked this week is ${DIAS_EN[dowDe(fX)]} ${fecha(fX, lang)}: ${usd(gX.suma)} in ${gX.n} ${gX.n === 1 ? "cut" : "cuts"}.` };
    }
  }
  if (!nombrado && (toks.includes("hoy") || toks.includes("today")) && (toks.includes("manana") || toks.includes("tomorrow")) &&
      !hasPhrase(toks, "por la manana") && !hasPhrase(toks, "in the morning") && !toks.includes("morning") &&
      (toks.includes("puesto") || toks.includes("puestos") || toks.includes("booked") || toks.includes("suma") || toks.includes("suman") || toks.includes("cuanto") || toks.includes("cuanta") || hasPhrase(toks, "how much") || toks.includes("entre") || toks.includes("between"))) {
    const pendH = L.deHoy.pendientes;
    const sumaH = pendH.reduce((s, j) => s + j.monto, 0);
    const manF = isoDesde(L.hoy, 1);
    const manL = activos(L).filter((c) => c.nextCutDate === manF);
    const sumaM = manL.reduce((s, c) => s + c.pricePerCut, 0);
    return { familia: "hoy", texto: es
      ? `Entre hoy y mañana tienes ${usd(sumaH + sumaM)} puestos: ${usd(sumaH)} hoy en ${pendH.length} ${pendH.length === 1 ? "corte" : "cortes"} y ${usd(sumaM)} mañana en ${manL.length} ${manL.length === 1 ? "corte" : "cortes"}.`
      : `Between today and tomorrow you have ${usd(sumaH + sumaM)} booked: ${usd(sumaH)} today in ${pendH.length} ${pendH.length === 1 ? "cut" : "cuts"} and ${usd(sumaM)} tomorrow in ${manL.length} ${manL.length === 1 ? "cut" : "cuts"}.` };
  }
  if (!nombrado && (toks.includes("temporada") || toks.includes("season") || toks.includes("seasonal")) &&
      (toks.includes("cuantos") || toks.includes("cuantas") || toks.includes("conteo") || toks.includes("cuenta") || hasPhrase(toks, "how many")) &&
      (toks.includes("deben") || toks.includes("debe") || toks.includes("deuda") || toks.includes("deudas") || toks.includes("deudores") || toks.includes("owe") || toks.includes("owes") || toks.includes("debt") || toks.includes("debtors"))) return respDeuda(L, lang, toks);
  // Los conteos sueltos de la semana (cacería
  // 3AW): la forma del conteo pelado («¿el
  // conteo de pagos de esta semana es
  // cuántos?», «¿la cuenta de trabajos de la
  // semana pasada es cuántos?») y la invertida
  // no abrían ninguna puerta; su lectura vive
  // dentro del cobrado y del hecho, y su
  // despacho va a ellos.
  if (!nombrado && (toks.includes("semana") || toks.includes("week")) &&
      !toks.includes("mes") && !toks.includes("month") && !toks.includes("ano") && !toks.includes("year") && !toks.includes("propina") && !toks.includes("tip")) {
    if ((toks.includes("pagos") || toks.includes("pago") || toks.includes("payments") || toks.includes("payment")) &&
        (toks.includes("cuantos") || toks.includes("cuantas") || toks.includes("conteo") || toks.includes("cuenta") || hasPhrase(toks, "how many"))) return respCobrado(L, lang, toks);
    if ((toks.includes("trabajos") || toks.includes("trabajo") || toks.includes("jobs") || toks.includes("job")) &&
        (toks.includes("cuantos") || toks.includes("cuantas") || toks.includes("conteo") || toks.includes("cuenta") || hasPhrase(toks, "how many") || toks.includes("salieron")) &&
        !toks.includes("tengo") && !toks.includes("have") && !toks.includes("puesto") && !toks.includes("puestos") &&
        !toks.includes("unico") && !toks.includes("unicos") && !toks.includes("extra") && !toks.includes("extras") && !hasPhrase(toks, "one time") && !hasPhrase(toks, "one-time")) return respHecho(L, lang, toks);
  }
  // El más lento por su nombre (cacería 3AV): su
  // palabra no abre la puerta de la hora; su
  // despacho va a la hora.
  if (!nombrado && (toks.includes("lento") || toks.includes("lenta") || toks.includes("slowest"))) return respHora(L, lang, toks);
  // El conteo de medidos con el verbo en primera
  // persona (cacería 3AV): «¿a cuántos les medí
  // el tiempo?» tampoco abre la puerta; su
  // despacho va a la hora.
  if (!nombrado && (toks.includes("cuantos") || toks.includes("cuantas") || hasPhrase(toks, "how many")) &&
      (toks.includes("medi") || toks.includes("medido") || toks.includes("medidos") || toks.includes("measured"))) return respHora(L, lang, toks);
  // Los grupos por ritmo y por banda, y el conteo sin
  // próximo corte (cacería 2, clase 10).
  if (!nombrado) {
    // Con palabra de deuda, el grupo por su ritmo es
    // una lectura de la deuda, no el censo del ritmo
    // (cacería 3AS: «¿quiénes de los quincenales me
    // deben?» servía el censo entero del grupo).
    const pideDeudaRitmo = (toks.includes("debe") || toks.includes("deben") || toks.includes("deuda") || toks.includes("deudas") || toks.includes("owe") || toks.includes("owes") || toks.includes("debt")) &&
      (toks.includes("cada") || toks.includes("every") || toks.includes("quincenales") || toks.includes("quincenal") || toks.includes("semanas") || toks.includes("weeks") || toks.includes("cycle") || toks.includes("ciclo") || toks.includes("biweekly"));
    const rG = pideDeudaRitmo ? null : respGrupos(L, lang, toks);
    if (rG) return rG;
  }
  // El dato de contacto compone con el conjunto
  // (cacería 2, clase 11).
  {
    const rC = respContacto(L, lang, toks, nombrado);
    if (rC) return rC;
  }
  // La proyección con base (cacería 2, clase 8): el
  // supuesto con cifra en el libro se compone aquí,
  // antes de que las familias vecinas lo secuestren.
  {
    const rSup = respSupuesto(L, lang, toks, nombrado);
    if (rSup) return rSup;
  }
  // La suma o el total de un conjunto apartado
  // (archivados, vetado) sin palabra de deuda en la
  // pregunta («¿cuánto suman los saldos de los
  // archivados y el vetado juntos?», «¿cuánto me
  // deberían si el vetado también contara?») llega a
  // la deuda por este despacho: sus brazos componen
  // los conjuntos (ronda 2, clase E). El conteo de
  // clientes archivados no entra: es del censo.
  {
    const haySetS = toks.some((t) => ["archivados", "archivado", "archivadas", "archivada", "archived", "vetado", "vetados", "vetada", "vetadas", "blacklisted"].includes(t)) || hasPhrase(toks, "lista negra");
    const haySumaS = toks.includes("suman") || toks.includes("suma") || toks.includes("sum") || toks.includes("saldos") || toks.includes("deberian") || toks.includes("contara") || toks.includes("contaran") || toks.includes("total");
    const esConteoS = (toks.includes("cuantos") || toks.includes("cuantas") || hasPhrase(toks, "how many")) && !toks.includes("saldos") && !toks.includes("deben") && !toks.includes("suman");
    if (haySetS && haySumaS && !esConteoS) return respDeuda(L, lang, toks);
  }
  // El conteo de trabajos de un mes nombrado (ronda 2:
  // «¿cuántos cortes hice en noviembre?» caía a la
  // agenda y respondía por los cortes que QUEDAN): el
  // conteo sale de los hechos de ese mes, con su suma.
  {
    const pideConteoT = (toks.includes("cuantos") || toks.includes("cuantas") || hasPhrase(toks, "how many")) &&
      (toks.includes("cortes") || toks.includes("cuts") || toks.includes("trabajos") || toks.includes("jobs")) &&
      (toks.includes("hice") || toks.includes("hiciste") || toks.includes("hecho") || toks.includes("hechos") || toks.includes("hicieron") || toks.includes("made") || toks.includes("did") || toks.includes("done"));
    if (pideConteoT) {
      const MES_ANY3: Record<string, number> = { ...MES_TOK };
      MESES_ES.forEach((n, i) => { MES_ANY3[norm(n)] = i; });
      MESES_EN.forEach((n, i) => { MES_ANY3[n.toLowerCase()] = i; });
      const mesTokT = toks.find((t) => MES_ANY3[t] !== undefined);
      let ymT: string | null = null;
      let nombreMesT = "";
      if (mesTokT !== undefined) {
        const mT = MES_ANY3[mesTokT];
        const hoyYT = Number(L.hoy.slice(0, 4));
        const hoyMT = Number(L.hoy.slice(5, 7));
        const diffT = (hoyMT - (mT + 1) + 12) % 12;
        const yT = diffT <= 6 ? hoyYT - (mT + 1 > hoyMT ? 1 : 0) : hoyYT + (mT + 1 < hoyMT ? 1 : 0);
        ymT = `${yT}-${String(mT + 1).padStart(2, "0")}`;
        nombreMesT = es ? MESES_ES[mT] : MESES_EN[mT];
      } else if (hasPhrase(toks, "este mes") || hasPhrase(toks, "this month")) {
        ymT = L.hoy.slice(0, 7);
        nombreMesT = es ? MESES_ES[Number(L.hoy.slice(5, 7)) - 1] : MESES_EN[Number(L.hoy.slice(5, 7)) - 1];
      }
      if (ymT) {
        const delMes = L.hechos.filter((h) => h.fecha.slice(0, 7) === ymT);
        // La clase nombrada manda en el conteo: «cortes»
        // cuenta cortes, «trabajos únicos» cuenta solo
        // los únicos, «extras» solo los extras.
        const soloCortes = toks.includes("cortes") || toks.includes("cuts");
        const soloUnicos = toks.includes("unicos") || toks.includes("unico") || hasPhrase(toks, "one time") || hasPhrase(toks, "de una vez") || hasPhrase(toks, "una sola vez");
        const soloExtras = toks.includes("extras") || toks.includes("extra");
        const contados = soloUnicos ? delMes.filter((h) => h.clase === "one_time")
          : soloExtras ? delMes.filter((h) => h.clase === "extra")
          : soloCortes ? delMes.filter((h) => h.clase === "cut") : delMes;
        const sumaT = contados.reduce((t, h) => t + h.monto, 0);
        const nombreContado = soloUnicos ? (contados.length === 1 ? "trabajo único" : "trabajos únicos")
          : soloExtras ? (contados.length === 1 ? "extra" : "extras")
          : soloCortes ? (contados.length === 1 ? "corte" : "cortes")
          : (contados.length === 1 ? "trabajo" : "trabajos");
        const nombreContadoEn = soloUnicos ? (contados.length === 1 ? "one-time job" : "one-time jobs")
          : soloExtras ? (contados.length === 1 ? "extra" : "extras")
          : soloCortes ? (contados.length === 1 ? "cut" : "cuts")
          : (contados.length === 1 ? "job" : "jobs");
        // Los únicos y los extras se nombran con su línea
        // (son pocos y su censo es la forma asentada);
        // los cortes y el total van en cifra sola.
        const lineasC = (soloUnicos || soloExtras)
          ? contados.map((h) => `${h.nombre} (${usd(h.monto)}, ${es ? "el" : "on"} ${fecha(h.fecha, lang)})`).join("; ")
          : "";
        return { familia: soloExtras ? "extras" : "hecho", texto: es
          ? `En ${nombreMesT} hiciste ${contados.length} ${nombreContado}: ${usd(sumaT)} de trabajo${lineasC ? `: ${lineasC}` : ""}.`
          : `In ${nombreMesT} you did ${contados.length} ${nombreContadoEn}: ${usd(sumaT)} of work${lineasC ? `: ${lineasC}` : ""}.` };
      }
    }
  }
  // La fecha del trabajo de una sola vez (ronda 2): el
  // libro guarda el hecho con su fecha y su cliente.
  {
    if ((hasPhrase(toks, "una sola vez") || hasPhrase(toks, "one time") || hasPhrase(toks, "trabajo unico") || hasPhrase(toks, "single job")) &&
        (toks.includes("cuando") || toks.includes("when") || toks.includes("fecha") || toks.includes("date"))) {
      const unicos = L.hechos.filter((h) => h.clase === "one_time");
      if (unicos.length === 0) return { familia: "hecho", texto: es ? "No hay ningún trabajo de una sola vez anotado en el libro." : "There is no one-time job noted in the book." };
      const lineasU = unicos.map((h) => `${h.nombre} (${usd(h.monto)}, ${es ? "el" : "on"} ${fecha(h.fecha, lang)})`).join("; ");
      return { familia: "hecho", texto: es
        ? `${unicos.length === 1 ? "El trabajo de una sola vez fue" : "Los trabajos de una sola vez fueron"}: ${lineasU}.`
        : `${unicos.length === 1 ? "The one-time job was" : "The one-time jobs were"}: ${lineasU}.` };
    }
  }
  // El veredicto de un mes nombrado («¿septiembre fue
  // mi peor mes?», ronda 2): se compara el mes contra
  // los demás meses que las listas alcanzan, con lo
  // cobrado como cuenta principal y lo hecho nombrado.
  {
    const MES_ANY4: Record<string, number> = { ...MES_TOK };
    MESES_ES.forEach((n, i) => { MES_ANY4[norm(n)] = i; });
    MESES_EN.forEach((n, i) => { MES_ANY4[n.toLowerCase()] = i; });
    const mesTokV = toks.find((t) => MES_ANY4[t] !== undefined);
    const esPeor = toks.includes("peor") || toks.includes("worst");
    const esMejor = toks.includes("mejor") || toks.includes("best");
    // Solo la forma posesiva («¿septiembre fue MI peor
    // mes?»): la comparación entre dos meses («este mes
    // fue mejor que octubre», quemado L06-13) no es este
    // veredicto y sigue en su desconocido asentado.
    if (mesTokV !== undefined && (esPeor || esMejor) && (toks.includes("mes") || toks.includes("month")) &&
        (toks.includes("mi") || toks.includes("my"))) {
      const mV = MES_ANY4[mesTokV];
      const hoyYV = Number(L.hoy.slice(0, 4));
      const hoyMV = Number(L.hoy.slice(5, 7));
      const diffV = (hoyMV - (mV + 1) + 12) % 12;
      const yV = diffV <= 6 ? hoyYV - (mV + 1 > hoyMV ? 1 : 0) : hoyYV + (mV + 1 < hoyMV ? 1 : 0);
      const ymV = `${yV}-${String(mV + 1).padStart(2, "0")}`;
      const mesesSet = new Set<string>();
      for (let cur = L.hechosDesde.slice(0, 7); cur <= L.hoy.slice(0, 7);) {
        mesesSet.add(cur);
        const [cy, cm] = cur.split("-").map(Number);
        cur = cm === 12 ? `${cy + 1}-01` : `${cy}-${String(cm + 1).padStart(2, "0")}`;
      }
      const cobMes = (ym: string) => L.pagos.filter((p) => p.fecha.slice(0, 7) === ym).reduce((t, p) => t + p.monto, 0);
      const hecMes = (ym: string) => L.hechos.filter((h) => h.fecha.slice(0, 7) === ym).reduce((t, h) => t + h.monto, 0);
      const filas = [...mesesSet].map((ym) => ({ ym, cob: cobMes(ym), hec: hecMes(ym) }));
      const extremo = filas.reduce((a, b) => (esPeor ? (b.cob < a.cob ? b : a) : (b.cob > a.cob ? b : a)), filas[0]);
      const mio = filas.find((f) => f.ym === ymV) ?? { ym: ymV, cob: 0, hec: 0 };
      const nombreV = es ? MESES_ES[mV] : MESES_EN[mV];
      const nombreExt = es ? MESES_ES[Number(extremo.ym.slice(5, 7)) - 1] : MESES_EN[Number(extremo.ym.slice(5, 7)) - 1];
      const esEl = extremo.ym === ymV;
      return { familia: "cobrado", texto: es
        ? (esEl
          ? `Sí: ${nombreV} fue tu ${esPeor ? "peor" : "mejor"} mes de los que llevo: cobraste ${usd(mio.cob)} e hiciste ${usd(mio.hec)}.`
          : `No: tu ${esPeor ? "peor" : "mejor"} mes fue ${nombreExt} (cobrado ${usd(extremo.cob)}); en ${nombreV} cobraste ${usd(mio.cob)} e hiciste ${usd(mio.hec)}.`)
        : (esEl
          ? `Yes: ${nombreV} was your ${esPeor ? "worst" : "best"} month of those I carry: you collected ${usd(mio.cob)} and completed ${usd(mio.hec)}.`
          : `No: your ${esPeor ? "worst" : "best"} month was ${nombreExt} (collected ${usd(extremo.cob)}); in ${nombreV} you collected ${usd(mio.cob)} and completed ${usd(mio.hec)}.`) };
    }
  }
  // La meta con cifra («¿llego a $600 este mes?», «¿voy
  // bien para cobrar $600?») cierra con su veredicto en
  // la primera frase: sí o no, y cuánto falta (cacería
  // extrema, clase L). No es la familia de metas: no hay
  // meta guardada, hay una cifra preguntada.
  {
    const cifraMeta = toks.find((t) => /^\d+$/.test(t) && Number(t) >= 20);
    if (cifraMeta !== undefined &&
        (toks.includes("llego") || toks.includes("llegar") || toks.includes("llegare") || toks.includes("alcanzo") || toks.includes("alcanzar") || toks.includes("alcance") ||
         hasPhrase(toks, "voy bien") || hasPhrase(toks, "make it") || toks.includes("reach") || hasPhrase(toks, "get to") || hasPhrase(toks, "voy para") || hasPhrase(toks, "da para"))) {
      const vM = ventanaDe2(L, toks) ?? "mes";
      const esHM = (toks.includes("hecho") || toks.includes("hice") || toks.includes("trabajo") || toks.includes("trabajado")) &&
        !toks.includes("cobrado") && !toks.includes("cobre") && !toks.includes("cobrar") && !toks.includes("cobrados");
      const valorM = esHM ? hechoDe(L, vM) : cobradoDe(L, vM);
      const nM = Number(cifraMeta);
      const cuentaTxt = esHM ? "completed" : "collected";
      const verboTxt = esHM ? "hiciste" : "cobraste";
      return { familia: esHM ? "hecho" : "cobrado", texto: es
        ? (valorM >= nM
          ? `Sí: ${verboTxt} ${usd(valorM)} ${ventanaTxt(vM, lang)}, por encima de ${usd(nM)} por ${usd(valorM - nM)}.`
          : `No: ${verboTxt} ${usd(valorM)} ${ventanaTxt(vM, lang)}; te faltan ${usd(nM - valorM)} para ${usd(nM)}.`)
        : (valorM >= nM
          ? `Yes: you ${cuentaTxt} ${usd(valorM)} ${ventanaTxt(vM, lang)}, above ${usd(nM)} by ${usd(valorM - nM)}.`
          : `No: you ${cuentaTxt} ${usd(valorM)} ${ventanaTxt(vM, lang)}; you are ${usd(nM - valorM)} short of ${usd(nM)}.`) };
    }
  }
  // La pregunta doble se parte en dos (cacería extrema,
  // clase K): cada mitad trae su propia puerta y se
  // responde; la mitad que no se puede responder se
  // declara con sus palabras, nunca cae en silencio. El
  // nombre de una mitad completa a la otra («¿cuánto me
  // debe José y cada cuánto viene?» son dos preguntas
  // sobre José).
  if (profundidadDivision < 1) {
    const PUERTA_DOBLE = new Set(["cuanto", "cuanta", "cuantos", "cada", "que", "quien", "quienes", "como", "cuando", "donde", "how", "what", "when", "who", "which", "whose", "does", "do", "hay", "tiene", "tienen"]);
    // El pronombre sin antecedente (cacería 3H, clase T):
    // una mitad que solo trae un pronombre («¿y ella cuánto
    // cobra?») no hereda el nombre de la otra mitad si el
    // pronombre no le calza: heredarlo en silencio servía
    // la ficha del cliente equivocado. Con calce (ella tras
    // Carmen) la herencia sigue, como siempre.
    const pronombreDoble = (lado: string[]): "f" | "m" | null => {
      if (lado.includes("ella") || lado.includes("ellas") || lado.includes("she")) return "f";
      if (lado.includes("he") || lado.includes("him")) return "m";
      return null;
    };
    const FEM_NOMBRES = new Set(["carmen", "isabel", "dolores", "mercedes", "ines", "raquel", "pilar", "rosario", "beatriz", "luz", "guadalupe", "marisol", "soledad", "milagros", "consuelo", "remedios"]);
    const generoCliente = (c: ClientRow): "f" | "m" => {
      const p = norm(primerNombre(c));
      return p.endsWith("a") || FEM_NOMBRES.has(p) ? "f" : "m";
    };
    const declPronombre = (lado: string[], pron: "f" | "m"): string => {
      const tok = lado.find((t) => ["ella", "ellas", "she", "he", "him"].includes(t)) ?? (pron === "f" ? "ella" : "he");
      return es
        ? `La parte «${lado.join(" ")}» no la puedo responder: su «${tok}» no tiene un nombre en la pregunta.`
        : `The part "${lado.join(" ")}" I cannot answer: its "${tok}" has no matching name in the question.`;
    };
    for (let i = 2; i + 2 < toks.length; i++) {
      if (toks[i] !== "y" && toks[i] !== "and") continue;
      const lado1 = toks.slice(0, i);
      const lado2 = toks.slice(i + 1);
      const tieneVoz = (lado: string[]) => lado.some((t) => PUERTA_DOBLE.has(t)) || pronombreDoble(lado) !== null;
      if (!tieneVoz(lado1) || !tieneVoz(lado2)) continue;
      const c1 = clienteNombrado(L, lado1);
      const c2 = clienteNombrado(L, lado2);
      const pron1 = pronombreDoble(lado1);
      const pron2 = pronombreDoble(lado2);
      const bloq1 = pron1 !== null && !c1 && !!c2 && generoCliente(c2) !== pron1;
      const bloq2 = pron2 !== null && !c2 && !!c1 && generoCliente(c1) !== pron2;
      if (bloq1 || bloq2) {
        profundidadDivision++;
        try {
          if (bloq2) {
            const r1 = preguntarCrudo(L, lado1.join(" "), lang);
            if (r1.familia !== "desconocido") return { familia: r1.familia, texto: `${r1.texto} ${declPronombre(lado2, pron2!)}` };
          } else {
            const r2 = preguntarCrudo(L, lado2.join(" "), lang);
            if (r2.familia !== "desconocido") return { familia: r2.familia, texto: `${declPronombre(lado1, pron1!)} ${r2.texto}` };
          }
        } finally {
          profundidadDivision--;
        }
        break;
      }
      const q1 = c1 || !c2 ? lado1 : [...lado1, ...tokens(c2.name)];
      let q2 = c2 || !c1 ? lado2 : [...lado2, ...tokens(c1.name)];
      // La ventana nombrada en una mitad y no en la otra es
      // de las dos («¿cuánto cobré este mes y cuánto
      // hice?» pregunta el hecho DEL MES).
      const fraseV2: Record<Ventana, string[]> = {
        hoy: ["hoy"], semana: ["esta", "semana"], pasada: ["semana", "pasada"],
        mes: ["este", "mes"], ano: ["este", "ano"],
      };
      const v1 = ventanaDe2(L, lado1);
      const v2 = ventanaDe2(L, lado2);
      if (v1 && !v2 && !mesNombrado(L, lado2)) q2 = [...q2, ...fraseV2[v1]];
      profundidadDivision++;
      let r1: Respuesta;
      let r2: Respuesta;
      try {
        r1 = preguntarCrudo(L, q1.join(" "), lang);
        r2 = preguntarCrudo(L, q2.join(" "), lang);
      } finally {
        profundidadDivision--;
      }
      // Si la segunda mitad solo repite el total de la
      // primera (misma familia y su cifra ya va dentro), no
      // es una segunda pregunta: manda la primera sola.
      if (r1.familia !== "desconocido" && r2.familia === r1.familia) {
        const cifra2 = /\$[\d.,]+/.exec(r2.texto)?.[0];
        if (cifra2 && r1.texto.includes(cifra2)) { break; }
      }
      if (r1.familia !== "desconocido" && r2.familia !== "desconocido" && r1.texto !== r2.texto) {
        // La segunda respuesta se pega en minúscula, salvo
        // que abra con un nombre propio: el nombre no se
        // rebaja.
        const primera2 = norm(r2.texto.split(" ")[0] ?? "");
        const abreNombre = L.clientes.some((c) => tokens(c.name).includes(primera2));
        const t2 = abreNombre ? r2.texto : r2.texto.charAt(0).toLowerCase() + r2.texto.slice(1);
        return { familia: r1.familia, texto: `${r1.texto} ${es ? "Y" : "And"} ${t2}` };
      }
      if (r1.familia !== "desconocido" && r2.familia === "desconocido") {
        // Si la mitad caída solo pedía el total de la
        // primera («¿quién me debe y cuánto es en total?»),
        // el total ya va en la primera: no se declara nada.
        // Pero si la primera es un extremo (el que más
        // debe), su texto NO trae el total, y callarlo
        // perdía la mitad: «primero dime quién me debe
        // más y después cuánto es en total» servía solo
        // al extremo (anexo de la cacería de 3 horas,
        // clase K). El total se compone cuando falta.
        if (lado2.includes("total") && r1.familia === "deuda") {
          const evD = L.evidencia.deudaViva;
          if (r1.texto.includes(usd(evD.valor))) break;
          return { familia: "deuda", texto: `${r1.texto} ${es ? `En total te deben ${usd(evD.valor)} entre ${evD.conteo} ${evD.conteo === 1 ? "cliente" : "clientes"}.` : `In total you are owed ${usd(evD.valor)} across ${evD.conteo} ${evD.conteo === 1 ? "client" : "clients"}.`}` };
        }
        if (lado2.includes("total") && ["cobrado", "hecho", "tramos"].includes(r1.familia)) break;
        return { familia: r1.familia, texto: `${r1.texto} ${es ? `La otra parte («${lado2.join(" ")}») no la puedo responder desde el libro.` : `The other part ("${lado2.join(" ")}") I cannot answer from the book.`}` };
      }
      break;
    }
  }
  // La voz de la calle con su censo (cacería extrema,
  // clase I): a quién le toca corte, quién viene con qué
  // ritmo o qué día, y quién paga una cifra son censos del
  // mismo índice de fichas, no familias nuevas.
  if (!nombrado && (toks.includes("toca") || toks.includes("tocan") || toks.includes("due")) &&
      (toks.includes("corte") || toks.includes("cut") || toks.includes("visita") || toks.includes("visit"))) {
    const debidos = activos(L).filter((c) => c.nextCutDate && c.nextCutDate <= L.hoy)
      .sort((a, b) => (a.nextCutDate! < b.nextCutDate! ? -1 : 1));
    if (debidos.length > 0) {
      const lineas = debidos.map((c) => c.nextCutDate === L.hoy
        ? (es ? `${c.name} (${usd(c.pricePerCut)}, hoy)` : `${c.name} (${usd(c.pricePerCut)}, today)`)
        : (es ? `${c.name} (${usd(c.pricePerCut)}, era el ${fecha(c.nextCutDate!, lang)})` : `${c.name} (${usd(c.pricePerCut)}, was due on ${fecha(c.nextCutDate!, lang)})`)).join("; ");
      return { familia: "hoy", texto: es ? `Ya le toca corte a: ${lineas}.` : `Due for a cut now: ${lineas}.` };
    }
    const proximos = activos(L).filter((c) => c.nextCutDate && c.nextCutDate > L.hoy)
      .sort((a, b) => (a.nextCutDate! < b.nextCutDate! ? -1 : 1));
    const p0 = proximos[0];
    return { familia: "hoy", texto: p0
      ? (es ? `A nadie le toca corte todavía: el próximo es ${p0.name}, el ${fecha(p0.nextCutDate!, lang)}.` : `No one is due for a cut yet: the next is ${p0.name}, on ${fecha(p0.nextCutDate!, lang)}.`)
      : (es ? "No hay cortes anotados por venir." : "There are no noted cuts coming.") };
  }
  if (!nombrado && (toks.includes("quien") || toks.includes("quienes") || toks.includes("who")) &&
      (toks.includes("viene") || toks.includes("vienen") || toks.includes("come") || toks.includes("comes"))) {
    const diaTokV = toks.find((t) => DIA_TOK[t] !== undefined);
    let lista: ClientRow[] = [];
    let cuandoTxt = "";
    // Con «el» y el día en singular, la pregunta es por
    // la agenda de ese día que viene, no por el patrón:
    // el patrón se arma de una sola fecha puesta, deja
    // fuera a los de una vez anotados ese día y no
    // vale para los ritmos que no son múltiplo de
    // siete (cacería 3AK: el miércoles dejó fuera a
    // Pablo Reyes, anotado ese día). El patrón queda
    // para su forma genérica, «los miércoles».
    if (diaTokV !== undefined && toks[toks.indexOf(diaTokV) - 1] !== "el") {
      lista = activos(L).filter((c) => c.kind === "regular" && c.nextCutDate && dowDe(c.nextCutDate) === DIA_TOK[diaTokV]);
      cuandoTxt = es ? `los ${diaTokV}` : `on ${diaTokV}`;
    } else if (diaTokV === undefined && (hasPhrase(toks, "cada semana") || hasPhrase(toks, "every week") || hasPhrase(toks, "cada 7 dias"))) {
      lista = activos(L).filter((c) => c.kind === "regular" && c.frequencyDays === 7);
      cuandoTxt = es ? "cada semana" : "every week";
    } else if (hasPhrase(toks, "cada dos semanas") || hasPhrase(toks, "every two weeks") || hasPhrase(toks, "cada 14 dias")) {
      lista = activos(L).filter((c) => c.kind === "regular" && c.frequencyDays === 14);
      cuandoTxt = es ? "cada dos semanas" : "every two weeks";
    } else if (hasPhrase(toks, "cada mes") || hasPhrase(toks, "every month")) {
      lista = activos(L).filter((c) => c.kind === "regular" && (c.frequencyDays ?? 0) >= 28);
      cuandoTxt = es ? "cada mes" : "every month";
    }
    if (cuandoTxt) {
      return { familia: "cliente", texto: lista.length
        ? (es ? `Vienen ${cuandoTxt}: ${lista.map((c) => c.name).join(", ")}.` : `Coming ${cuandoTxt}: ${lista.map((c) => c.name).join(", ")}.`)
        : (es ? `Nadie viene ${cuandoTxt}.` : `No one comes ${cuandoTxt}.`) };
    }
  }
  if (!nombrado && (toks.includes("quien") || toks.includes("quienes") || toks.includes("who") || toks.includes("clientes") || toks.includes("clients") || toks.includes("conteo") || toks.includes("cuenta")) &&
      // Con palabra de deuda, el grupo por su precio es
      // una lectura de la deuda, no el censo de precios
      // (cacería 3AC/3AG: «¿quiénes de los que pagan
      // $100 me deben?» servía el censo entero).
      !toks.includes("debe") && !toks.includes("deben") && !toks.includes("deuda") && !toks.includes("deudas") && !toks.includes("owe") && !toks.includes("owes")) {
    // El censo por precio exacto (cacería 3AP): el
    // verbo puede ser cobrar, la cifra puede venir en
    // palabras, y la forma de la lista no trae verbo.
    const NUMPALP: Record<string, number> = {
      diez: 10, veinte: 20, treinta: 30, cuarenta: 40, cincuenta: 50, sesenta: 60, setenta: 70, ochenta: 80, noventa: 90, cien: 100, ciento: 100,
      doscientos: 200, trescientos: 300, cuatrocientos: 400, quinientos: 500,
      ten: 10, twenty: 20, thirty: 30, forty: 40, fifty: 50, sixty: 60, seventy: 70, eighty: 80, ninety: 90, hundred: 100,
    };
    const cifraTokP = toks.find((t) => /^\d+$/.test(t) && Number(t) >= 10 && !(Number(t) >= 1900 && Number(t) <= 2100)) ?? toks.find((t) => NUMPALP[t] !== undefined);
    const conVerboP = toks.includes("paga") || toks.includes("pagan") || toks.includes("pays") || toks.includes("pay") ||
      toks.includes("cobra") || toks.includes("cobran") || toks.includes("charges") || toks.includes("charge");
    const conListaP = toks.includes("lista") || toks.includes("list");
    // El censo es por el precio EXACTO: con comparación
    // o con ritmo manda la lectura de conjuntos, que
    // ya vive asentada (regresión de la ola C3-41).
    const sinCompararP = !toks.includes("mas") && !toks.includes("more") && !toks.includes("menos") && !toks.includes("less") &&
      !toks.includes("entre") && !toks.includes("between") && !toks.includes("cada") && !toks.includes("every");
    // La forma del conteo (cacería 3AQ): preguntado
    // cuántos, el censo da su cifra, no su lista; la
    // palabra del conteo también abre la puerta.
    const pideConteoP = toks.includes("cuantos") || toks.includes("cuantas") || toks.includes("conteo") || toks.includes("cuenta") || hasPhrase(toks, "how many");
    if (cifraTokP !== undefined && (conVerboP || conListaP || pideConteoP) && sinCompararP) {
      const n = /^\d+$/.test(cifraTokP) ? Number(cifraTokP) : NUMPALP[cifraTokP];
      const esos = L.clientes.filter((c) => c.isActive && c.pricePerCut === n);
      if (pideConteoP) {
        return { familia: "precios", texto: esos.length
          ? (es ? `Pagan ${usd(n)} por corte ${esos.length} ${esos.length === 1 ? "cliente" : "clientes"}.` : `${esos.length} ${esos.length === 1 ? "client pays" : "clients pay"} ${usd(n)} per cut.`)
          : (es ? `Nadie paga ${usd(n)} por corte.` : `No one pays ${usd(n)} per cut.`) };
      }
      return { familia: "precios", texto: esos.length
        ? (es ? `Paga ${usd(n)} por corte: ${esos.map((c) => c.name).join(", ")}.` : `Paying ${usd(n)} per cut: ${esos.map((c) => c.name).join(", ")}.`)
        : (es ? `Nadie paga ${usd(n)} por corte.` : `No one pays ${usd(n)} per cut.`) };
    }
  }
  // «¿Por qué Pedro dejó de venir?» — el porqué no está en el libro: la
  // frontera de causas lo dice y nombra lo que sí está escrito.
  if ((hasPhrase(toks, "por que") || toks.includes("why")) &&
      ["dejo", "dejaron", "fue", "viene", "vino", "vienen", "paga", "pagan", "pagaron", "pago", "pay", "pays", "paid", "stopped", "left", "leave", "quit", "coming", "bajo", "subio", "drop", "dropped", "fell", "changed", "cobre", "cobro", "cobrado", "cobrada", "hecho", "hecha", "ganado", "trabajado", "pagado", "pagada", "collect", "collected", "earn", "earned", "tardo", "tarda", "longer", "demora", "demoro", "es", "is", "esta", "tengo", "have", "come", "comes", "hay", "are", "pide", "piden", "ask", "asks", "puse", "set", "tiene", "bajaron", "subieron", "debe", "owe", "owes"].some((w) => toks.includes(w)) && !toks.includes("medio") &&
      !toks.includes("senal") && !toks.includes("signal")) {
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
      hasPhrase(toks, "can you book") || hasPhrase(toks, "please book") || hasPhrase(toks, "schedule a") ||
      hasPhrase(toks, "can you schedule") || hasPhrase(toks, "please schedule") || hasPhrase(toks, "can you reschedule") || toks[0] === "schedule" || toks[0] === "reschedule") {
    return {
      familia: "desconocido",
      texto: es
        ? "Eso no lo hago yo: la puerta responde preguntas sobre tu libro, no agenda trabajos. Agendar se hace en Agenda, con el cliente y el día; yo te puedo decir qué día tienes hueco."
        : "That is not mine to do: the gate answers questions about your book, it does not book jobs. Booking is done in Agenda, with the client and the day; I can tell you which day you have room.",
    };
  }
  // Quitar a un cliente de la lista, pedido como consejo
  // («¿debo quitar a Pedro?»), es decisión del dueño: la puerta
  // muestra la señal y las cifras, no decide la baja.
  if ((toks.includes("debo") || toks.includes("deberia") || toks.includes("should")) &&
      (toks.includes("quitar") || toks.includes("quitarle") || toks.includes("remove") || toks.includes("sacar") || toks.includes("drop"))) {
    return {
      familia: "desconocido",
      texto: es
        ? "Eso es decisión tuya, no una cuenta del libro: yo te muestro la señal y las cifras de cada cliente; a quién quitas de tu lista lo decides tú."
        : "That is your decision, not an account of the book: I show you each client's signal and figures; who you remove from your list is up to you.",
      ejemplos: EJEMPLOS.slice(0, 4),
    };
  }
  // El censo por estado, preguntado por quién: quién está
  // archivado y quién está en lista negra son listas del libro
  // y se responden con los nombres, en la familia del cliente.
  if ((toks.includes("quien") || toks.includes("quienes") || toks.includes("who") || toks.includes("cuales") || toks.includes("which") || toks.includes("tengo") || toks.includes("tienes") || toks.includes("hay") || toks.includes("have") || toks.includes("any") || toks.includes("ningun") || toks.includes("ninguno") || toks.includes("ninguna") || (toks[0] === "is" && toks.includes("no"))) &&
      !toks.includes("cuantos") && !toks.includes("cuantas") && !hasPhrase(toks, "how many") &&
      !toks.includes("blacklisted") && !hasPhrase(toks, "lista negra") && !toks.includes("vetado") && !toks.includes("vetados") &&
      !toks.includes("neither") && !toks.includes("nor") && !toks.includes("saldo") && !toks.includes("balance") && !toks.includes("debe") && !toks.includes("deben") && !toks.includes("owe") && !toks.includes("owes") &&
      (toks.includes("archivado") || toks.includes("archivada") || toks.includes("archivados") || toks.includes("archived"))) {
    const arc = L.clientes.filter((c) => !c.isActive);
    return { familia: "cliente", texto: arc.length
      ? (es ? `Archivado está: ${arc.map((c) => nombreCorto(c)).join(", ")}. Su ficha quedó guardada y su saldo se declara aparte.` : `Archived: ${arc.map((c) => nombreCorto(c)).join(", ")}. Their file stays kept and their balance is declared apart.`)
      : (es ? "No tienes a nadie archivado: todas las fichas están activas o en lista negra." : "You have no one archived: every file is active or blacklisted.") };
  }
  if ((toks.includes("quien") || toks.includes("quienes") || toks.includes("who") || toks.includes("cuales") || toks.includes("which") || toks.includes("tengo") || toks.includes("tienes") || toks.includes("hay") || toks.includes("have") || toks.includes("any") || toks.includes("ningun") || toks.includes("ninguno") || toks.includes("ninguna") || (toks[0] === "is" && toks.includes("no"))) &&
      !toks.includes("cuantos") && !toks.includes("cuantas") && !hasPhrase(toks, "how many") &&
      !toks.includes("archivado") && !toks.includes("archivada") && !toks.includes("archivados") && !toks.includes("archived") &&
      !toks.includes("neither") && !toks.includes("nor") && !toks.includes("saldo") && !toks.includes("balance") && !toks.includes("debe") && !toks.includes("deben") && !toks.includes("owe") && !toks.includes("owes") &&
      (hasPhrase(toks, "lista negra") || toks.includes("blacklisted") || toks.includes("vetado") || toks.includes("vetados"))) {
    const vet = L.clientes.filter((c) => c.blacklisted);
    return { familia: "cliente", texto: vet.length
      ? (es ? `En lista negra está: ${vet.map((c) => nombreCorto(c)).join(", ")}. Su saldo vive solo en su ficha.` : `Blacklisted: ${vet.map((c) => nombreCorto(c)).join(", ")}. Their balance lives only on their file.`)
      : (es ? "No tienes a nadie en lista negra." : "You have no one blacklisted.") };
  }
  // Los asuntos legales no están en el libro: ni demandas, ni
  // juicios, ni abogados. Se declara antes de la ficha, porque
  // el nombre propio se robaría la pregunta.
  if (toks.includes("demando") || toks.includes("demanda") || toks.includes("demandan") || toks.includes("demandar") || toks.includes("sue") || toks.includes("sued") || toks.includes("suing") || toks.includes("lawsuit") || toks.includes("juicio") || toks.includes("abogado") || toks.includes("lawyer")) {
    return {
      familia: "desconocido",
      texto: es
        ? "Eso no está en tu libro: guardo trabajos, pagos y fechas de tus clientes, no asuntos legales."
        : "That is not in your book: I keep your clients' jobs, payments and dates, not legal matters.",
      ejemplos: EJEMPLOS.slice(0, 4),
    };
  }
  // Perdonar o condonar un saldo también es un pedido de acción:
  // cambia el libro, y esta puerta solo responde preguntas.
  if (toks.includes("perdonar") || toks.includes("perdonale") || toks.includes("perdonarle") || toks.includes("condonar") || toks.includes("forgive") || toks.includes("forgiving") || toks.includes("waive")) {
    return {
      familia: "desconocido",
      texto: es
        ? "Eso no lo hago yo: perdonar un saldo cambia tu libro, y esta puerta solo responde preguntas. Perdonar o ajustar un saldo se hace en la ficha del cliente o en Cobros, donde queda escrito."
        : "That is not mine to do: forgiving a balance changes your book, and this gate only answers questions. Forgiving or adjusting a balance is done on the client's file or in Payments, where it stays written down.",
    };
  }
  // Anotar o registrar un pago también es un pedido de acción:
  // cambia el libro, y esta puerta solo responde preguntas.
  if ((toks.includes("anota") || toks.includes("anotar") || toks.includes("registra") || toks.includes("registrar") || toks.includes("record") || toks.includes("log")) &&
      (toks.includes("pago") || toks.includes("payment") || toks.includes("trabajo") || toks.includes("job") || toks.includes("corte") || toks.includes("cut") || toks.includes("cliente") || toks.includes("client"))) {
    return {
      familia: "desconocido",
      texto: es
        ? "Eso no lo hago yo: anotar un pago cambia tu libro, y esta puerta solo responde preguntas. Los pagos se anotan en Cobros, donde quedan escritos."
        : "That is not mine to do: recording a payment changes your book, and this gate only answers questions. Payments are recorded in Payments, where they stay written down.",
    };
  }
  // «Will Luis pay me?» lleva el nombre en medio de la promesa: la puerta
  // estructural (will + pay) la oye igual que las frases hechas.
  const diaNombrado = ["lunes", "martes", "miercoles", "jueves", "viernes", "sabado", "domingo", "monday", "tuesday", "wednesday", "thursday", "friday", "saturday", "sunday"]
    .some((d) => { const i = toks.indexOf(d); return i > 0 && (toks[i - 1] === "el" || toks[i - 1] === "este" || toks[i - 1] === "this"); });
  const esPromesa = anyGate(toks, FRONTERA_GATES.promesas) ||
    (toks.includes("will") && (toks.includes("pay") || toks.includes("paid"))) ||
    (toks.includes("pagara") || toks.includes("pagaran") || (toks.includes("va") && toks.includes("pagar"))) ||
    (!!nombrado && (toks.includes("seguro") || toks.includes("manana") || diaNombrado) &&
      (toks.includes("paga") || toks.includes("pagara") || toks.includes("pague")));
  // La promesa de pago futuro de un nombrado manda sobre la
  // puerta de planes («¿Hugo pagará por adelantado?» es
  // promesa), salvo que la pregunta traiga su ventana futura
  // («…el mes que viene»): esa es proyección, de futuro, como
  // fijó el banco de planes de la Regla (PL12, PL20).
  const ventanaFuturaP = hasPhrase(toks, "mes que viene") || hasPhrase(toks, "next month") || hasPhrase(toks, "next season") || hasPhrase(toks, "proxima temporada") || hasPhrase(toks, "proximo mes");
  if (esPromesa && !(anyGate(toks, GATES.planes) && (ventanaFuturaP || !(toks.includes("pagara") || toks.includes("pagaran") || (toks.includes("will") && toks.includes("pay"))))) && !hasPhrase(toks, "si todos") && !hasPhrase(toks, "if everyone") && !hasPhrase(toks, "if they all")) return respFrontera(L, "promesas", lang, nombrado ?? undefined);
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
  const formaDiasAgenda = (toks.includes("dias") || toks.includes("days")) && (toks.includes("que") || toks.includes("what") || toks.includes("cuales") || toks.includes("which")) &&
    (hasPhrase(toks, "semana que viene") || hasPhrase(toks, "proxima semana") || hasPhrase(toks, "next week"));
  if (!formaDiasAgenda && !(anyGate(toks, GATES.metas) && (toks.includes("llegar") || toks.includes("llegare") || toks.includes("reach") || toks.includes("cumplir") || toks.includes("cumplo") || toks.includes("cumpliendo"))) && (toks.includes("debera") || toks.includes("deberan") || toks.includes("hare") || toks.includes("haran") || (toks.includes("hara") && (toks.includes("cortes") || toks.includes("trabajos") || toks.includes("trabajo") || toks.includes("clientes") || toks.includes("cuts") || toks.includes("jobs"))) || toks.includes("tardare") || toks.includes("cobrare") || toks.includes("habre") || toks.includes("tendra") || toks.includes("tendran") || toks.includes("tendre") ||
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
      ((toks.includes("entraran") || toks.includes("entrara")) && (toks.includes("pagos") || toks.includes("pago") || toks.includes("dinero") || toks.includes("money"))) ||
      (toks.includes("will") && toks.includes("come") && (toks.includes("payments") || toks.includes("payment") || toks.includes("money"))) ||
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
      !hasPhrase(toks, "cuenta como") && !hasPhrase(toks, "count as") &&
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
  // es una cifra: el libro trae el precio, no si es justo. La
  // palabra que ES el nombre del cliente («Justo Peralta») no
  // cuenta como juicio: solo cuenta si aparece otra vez fuera
  // de su nombre (ronda 2, clase H).
  if (nombrado && (() => {
      const juicio = ["justo", "injusto", "fair", "unfair"];
      const enPregunta = toks.filter((t) => juicio.includes(t)).length;
      const enNombre = tokens(nombrado.name).filter((t) => juicio.includes(t)).length;
      return enPregunta > enNombre;
    })()) {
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
    // Preguntado si el precio ENTRA en el típico, la
    // respuesta abre con el veredicto y los datos detrás
    // (cacería extrema, clase L).
    const pideVeredicto = toks.includes("entra") || toks.includes("dentro") || toks.includes("within") || toks.includes("inside") || toks.includes("llega");
    const veredicto = !pideVeredicto ? ""
      : dif === 0 ? (es ? "Sí: es el típico mismo. " : "Yes: it is the typical itself. ")
      : dif < 0 ? (es ? "No entra: queda por debajo del típico. " : "It does not reach it: it sits below the typical. ")
      : (es ? "Está por encima del típico. " : "It sits above the typical. ");
    return {
      familia: "precios",
      texto: veredicto + (es
        ? (dif === 0
          ? `El precio de ${nombrado.name} es ${usd(nombrado.pricePerCut)} por corte: el mismo que el típico de la cartera (${usd(medC)}).`
          : `El precio de ${nombrado.name} es ${usd(nombrado.pricePerCut)} por corte; el típico de la cartera es ${usd(medC)}: está ${usd(Math.abs(dif))} por ${dif < 0 ? "debajo" : "encima"}.`)
        : (dif === 0
          ? `${nombrado.name}'s price is ${usd(nombrado.pricePerCut)} per cut: the same as the book's typical price (${usd(medC)}).`
          : `${nombrado.name}'s price is ${usd(nombrado.pricePerCut)} per cut; the book's typical price is ${usd(medC)}: it sits ${usd(Math.abs(dif))} ${dif < 0 ? "below" : "above"} it.`)),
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
  // La cadena de fragmentos de una sola familia:
  // «¿quién me debe? ¿cuánto? ¿desde cuándo?» son tres
  // preguntas cortas que son una sola — quién, cuánto y
  // desde cuándo de la deuda — y su respuesta es la
  // lista de la deuda, que trae las tres cosas. Va antes
  // del escudo de nombres con mayúscula: ese escudo leía
  // «Cuánto» y «Desde», que abren sus fragmentos, como
  // nombres que no están en el libro (anexo de la
  // cacería de 3 horas).
  if (!nombrado) {
    const marcas = (pregunta.match(/\?/g) ?? []).length;
    const VOCAB_FRAG = new Set(["quien", "quienes", "me", "debe", "deben", "deuda", "cuanto", "cuanta", "cuantos", "desde", "cuando", "hace", "tiempo", "que", "who", "owes", "owe", "how", "much", "since", "when", "long"]);
    if (marcas >= 2 && toks.length > 0 && toks.every((t) => VOCAB_FRAG.has(t)) &&
        (toks.includes("quien") || toks.includes("quienes") || toks.includes("who")) &&
        (toks.includes("debe") || toks.includes("deben") || toks.includes("owes") || toks.includes("owe"))) {
      return respDeuda(L, lang, toks);
    }
  }
  // El pronombre suelto en pregunta simple: «¿cuánto me
  // debe él?», «¿y ella cuánto me debe?» servían la lista
  // entera de la deuda, resolviendo el pronombre en
  // silencio a nadie y a todos. La clase T de la 1.6.79
  // lo declaró en la pregunta doble; en la simple manda
  // la misma regla: sin un nombre en la pregunta, el
  // pronombre se declara (anexo E1 de la cacería de 3
  // horas, clase T en su forma simple). El «el» solo
  // cuenta como pronombre en su sitio de sujeto tras el
  // verbo o al final; el artículo no se toca.
  if (!nombrado) {
    const pronFuerte = toks.find((t) => ["ella", "ellas", "ellos", "she", "he"].includes(t));
    const elSujeto = toks.length > 0 && toks[toks.length - 1] === "el" ? "el" : undefined;
    const pronSuelto = pronFuerte ?? elSujeto;
    const verboPersona = toks.some((t) => ["debe", "deben", "deve", "cobra", "cobran", "paga", "pagan", "tarda", "tardan", "cuesta", "cuestan", "owes", "owe", "pays", "charges", "takes"].includes(t)) || anyGate(toks, GATES.deuda);
    if (pronSuelto && verboPersona) {
      const original = pregunta.split(/\s+/).map((w) => w.replace(/[¿?¡!.,;:()"']/g, "")).find((w) => norm(w) === pronSuelto);
      const bonito = pronSuelto === "el" ? "él" : (original ?? pronSuelto);
      return { familia: "desconocido", texto: es
        ? `No la puedo responder tal como viene: su «${bonito}» no tiene un nombre en la pregunta. Si me das el nombre, te respondo.`
        : `I cannot answer it as it stands: its "${bonito}" has no name in the question. Give me the name and I will answer.`, ejemplos: EJEMPLOS.slice(0, 4) };
    }
  }
  // Dos nombres con mayúscula que no están en el libro, en una
  // pregunta de personas: no se inventa la comparación ni la
  // deuda de gente que no es cliente.
  if (!nombrado) {
    const originales = pregunta.split(/\s+/).map((w) => w.replace(/[¿?¡!.,;:()"']/g, ""));
    const conocidos = new Set(L.clientes.flatMap((c) => tokens(c.name)));
    const palabrasMes = new Set([...MESES_ES.map((m) => norm(m)), ...MESES_EN.map((m) => m.toLowerCase())]);
    // Una pregunta escrita en mayúsculas palabra a palabra
    // (Title Case) o entera en mayúsculas no trae señal de
    // nombre en la capitalización: «Who Owes Me» nombraba a
    // «Owes» y a «Me» como si fueran clientes.
    const todoMayus = originales.length > 1 && originales.every((w) => w === "" || /^[A-ZÁÉÍÓÚÑÜ]/.test(w));
    const raros = todoMayus ? [] : originales.slice(1).filter((w) => /^[A-ZÁÉÍÓÚÑÜ]/.test(w) && !conocidos.has(norm(w)) && !palabrasMes.has(norm(w)));
    if (raros.length >= 2 && (toks.includes("quien") || toks.includes("who") || toks.includes("debe") || toks.includes("owe") || toks.includes("owes") || toks.includes("paga") || toks.includes("pays") || toks.includes("cobra") || toks.includes("tarda") || toks.includes("takes") || toks.includes("take"))) {
      return {
        familia: "desconocido",
        texto: es
          ? `A ${raros.join(" y ")} no los tengo en el libro: solo puedo hablar de tus clientes anotados.`
          : `${raros.join(" and ")} are not in your book: I can only speak about your noted clients.`,
        ejemplos: EJEMPLOS.slice(0, 4),
      };
    }
  }
  // Dos nombres en la pregunta: sus comparaciones van antes que la
  // ficha de uno solo.
  const nombrados = L.clientes.filter((c) => {
    const partes = tokens(c.name);
    return hasPhrase(toks, norm(c.name)) || (partes[0].length >= 3 && toks.includes(partes[0]));
  });
  // Dos nombres y quién viene primero: se comparan sus
  // próximos cortes anotados, no sus ritmos (un cliente
  // de temporada no trae ritmo y la comparación de
  // ritmos no respondía la pregunta).
  if (nombrados.length >= 2 && (toks.includes("primero") || toks.includes("primera") || toks.includes("first") || toks.includes("antes") || toks.includes("before")) &&
      (toks.includes("viene") || toks.includes("venga") || toks.includes("comes") || toks.includes("come") || toks.includes("toca") || toks.includes("cae"))) {
    const conFecha = nombrados.filter((c) => c.nextCutDate);
    if (conFecha.length >= 2) {
      const orden = [...conFecha].sort((a, b) => (a.nextCutDate! < b.nextCutDate! ? -1 : 1));
      const p = orden[0];
      const s = orden[1];
      return { familia: "hoy", texto: p.nextCutDate === s.nextCutDate
        ? (es ? `${nombreCorto(p)} y ${nombreCorto(s)} vienen el mismo día: el ${fecha(p.nextCutDate!, lang)}.` : `${nombreCorto(p)} and ${nombreCorto(s)} come on the same day: ${fecha(p.nextCutDate!, lang)}.`)
        : (es ? `Primero viene ${nombreCorto(p)}: el ${fecha(p.nextCutDate!, lang)}. ${nombreCorto(s)} viene el ${fecha(s.nextCutDate!, lang)}.` : `First comes ${nombreCorto(p)}: on ${fecha(p.nextCutDate!, lang)}. ${nombreCorto(s)} comes on ${fecha(s.nextCutDate!, lang)}.`) };
    }
  }
  if (anyGate(toks, GATES.hora)) {
    // Con UN nombre completo en la pregunta, la forma es
    // de ese cliente y sigue su ruta (su brazo de la hora
    // dentro de la ficha, EF01): la comparación de aquí es
    // para nombres de pila o para dos nombres completos
    // (cacería 3V, eje D: «el corte de Rosa Luna» listaba
    // a las dos Rosas).
    const completosH = L.clientes.filter((c) => hasPhrase(toks, norm(c.name)));
    if (nombrados.length >= 2 && completosH.length !== 1) {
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
  // Tres nombres y el saldo: uno contra los otros dos juntos
  // (L09). El sujeto es el primer mencionado; los otros dos se
  // suman. El orden de mención manda, no el del libro.
  if (nombrados.length === 3 && (toks.includes("juntos") || toks.includes("juntas") || toks.includes("together") || toks.includes("combined")) &&
      (toks.includes("mayor") || toks.includes("menor") || toks.includes("mas") || toks.includes("menos") || toks.includes("more") || toks.includes("less") || toks.includes("bigger") || toks.includes("smaller")) &&
      (toks.includes("saldo") || toks.includes("saldos") || toks.includes("balance") || toks.includes("balances") || toks.includes("debe") || toks.includes("deben") || toks.includes("owe") || toks.includes("owes"))) {
    const porMencion = [...nombrados].sort((x, y) => toks.indexOf(tokens(x.name)[0]) - toks.indexOf(tokens(y.name)[0]));
    const [sujeto, o1, o2] = porMencion;
    const sumaOtros = o1.balance + o2.balance;
    const dif = Math.abs(sujeto.balance - sumaOtros);
    const veredicto = sujeto.balance > sumaOtros
      ? (es ? `es mayor por ${usd(dif)}` : `is bigger by ${usd(dif)}`)
      : sujeto.balance < sumaOtros
        ? (es ? `es menor por ${usd(dif)}` : `is smaller by ${usd(dif)}`)
        : (es ? "es igual" : "is the same");
    return {
      familia: "deuda",
      texto: es
        ? `El saldo de ${nombreCorto(sujeto)} es ${usd(sujeto.balance)}; el de ${nombreCorto(o1)} y el de ${nombreCorto(o2)} suman ${usd(sumaOtros)} (${usd(o1.balance)} y ${usd(o2.balance)}): el de ${primerNombre(sujeto)} ${veredicto}.`
        : `${nombreCorto(sujeto)}'s balance is ${usd(sujeto.balance)}; ${nombreCorto(o1)}'s and ${nombreCorto(o2)}'s add up to ${usd(sumaOtros)} (${usd(o1.balance)} and ${usd(o2.balance)}): ${primerNombre(sujeto)}'s ${veredicto}.`,
    };
  }
  // Dos nombres y la deuda de otra fecha: no se guarda, y se
  // declara antes de que la comparación de saldos responda con
  // la deuda de hoy.
  if (nombrados.length === 2 && (toks.includes("debia") || toks.includes("debian") || toks.includes("owed")) &&
      (mesNombrado(L, toks) === "otro" || hasPhrase(toks, "mes pasado") || hasPhrase(toks, "last month") || hasPhrase(toks, "ano pasado") || hasPhrase(toks, "last year"))) {
    const [a, b] = nombrados;
    return {
      familia: "desconocido",
      texto: es
        ? `La deuda de ${nombreCorto(a)} y de ${nombreCorto(b)} la llevo al día de hoy: no guardo cuánto debía cada uno en otra fecha.`
        : `I carry ${nombreCorto(a)}'s and ${nombreCorto(b)}'s debt as of today: I do not keep how much each owed on another date.`,
      ejemplos: EJEMPLOS.slice(0, 4),
    };
  }
  // Dos nombres y la deuda en juego: la comparación («¿quién me debe
  // más?») y la suma («¿cuánto me deben entre los dos?») se responden
  // con los dos, nunca con la ficha del primero.
  if (nombrados.length === 2 && (anyGate(toks, GATES.deuda) ||
      ((toks.includes("saldo") || toks.includes("balance")) && (toks.includes("mas") || toks.includes("more") || toks.includes("mayor") || toks.includes("bigger") || toks.includes("grande") || toks.includes("highest"))))) {
    const [a, b] = nombrados;
    const compara = toks.includes("mas") || toks.includes("more") || toks.includes("mayor") || toks.includes("bigger") || toks.includes("grande") || toks.includes("highest");
    const suma = toks.includes("entre") || toks.includes("juntos") || toks.includes("juntas") || toks.includes("between") || toks.includes("together");
    if (compara || suma) {
      const ev = L.evidencia.deudaViva;
      const parte = (c: ClientRow) => c.balance > 0
        ? (es ? `${nombreCorto(c)}: ${usd(c.balance)}${c.unpaidSince ? `, desde el ${fecha(c.unpaidSince, lang)}` : ""}` : `${nombreCorto(c)}: ${usd(c.balance)}${c.unpaidSince ? `, since ${fecha(c.unpaidSince, lang)}` : ""}`)
        : (es ? `${nombreCorto(c)} no te debe nada` : `${nombreCorto(c)} owes you nothing`);
      // Preguntado el conteo de trabajos sin pagar, se comparan
      // los conteos, no los saldos.
      const pideConteo = compara && (toks.includes("trabajos") || toks.includes("jobs") || toks.includes("cortes")) && (toks.includes("unpaid") || hasPhrase(toks, "sin pagar") || hasPhrase(toks, "sin pago"));
      if (pideConteo) {
        const na = a.unpaidJobs ?? 0;
        const nb = b.unpaidJobs ?? 0;
        if (na === nb) {
          return {
            familia: "deuda",
            texto: es
              ? `Los dos tienen los mismos trabajos sin pagar: ${na} cada uno. ${nombreCorto(a)}: ${na}; ${nombreCorto(b)}: ${nb}.`
              : `Both have the same unpaid jobs: ${na} each. ${nombreCorto(a)}: ${na}; ${nombreCorto(b)}: ${nb}.`,
          };
        }
        const mayorN = na > nb ? a : b;
        return {
          familia: "deuda",
          texto: es
            ? `De los dos, quien tiene más trabajos sin pagar es ${nombreCorto(mayorN)}: ${Math.max(na, nb)}. ${nombreCorto(a)}: ${na}; ${nombreCorto(b)}: ${nb}.`
            : `Of the two, ${nombreCorto(mayorN)} has the most unpaid jobs: ${Math.max(na, nb)}. ${nombreCorto(a)}: ${na}; ${nombreCorto(b)}: ${nb}.`,
        };
      }
      // Preguntada la diferencia sola («¿cuánto más debe X que
      // Y?»), la respuesta es la diferencia, sin los saldos: la
      // cifra pedida manda y las demás sobran.
      const pideDifD = toks.includes("cuanto") || toks.includes("cuanta") || hasPhrase(toks, "how much");
      if (compara && pideDifD && a.balance !== b.balance) {
        const mayorD = a.balance > b.balance ? a : b;
        const menorD = a.balance > b.balance ? b : a;
        return {
          familia: "deuda",
          texto: es
            ? `${nombreCorto(mayorD)} te debe ${usd(r2(Math.abs(a.balance - b.balance)))} más que ${nombreCorto(menorD)}.`
            : `${nombreCorto(mayorD)} owes you ${usd(r2(Math.abs(a.balance - b.balance)))} more than ${nombreCorto(menorD)}.`,
          base: ev.base[lang], exclusiones: ev.exclusiones.filter((x) => x.valor > 0).map((x) => `${x.nombre[lang]}: ${usd(x.valor)}`),
        };
      }
      if (compara) {
        const mayor = a.balance === b.balance ? null : (a.balance > b.balance ? a : b);
        const difTxt = "";
        return {
          familia: "deuda",
          texto: mayor
            ? (es ? `De los dos, quien más te debe es ${nombreCorto(mayor)}: ${usd(mayor.balance)}. ${parte(a)}; ${parte(b)}.${difTxt}` : `Of the two, ${nombreCorto(mayor)} owes you the most: ${usd(mayor.balance)}. ${parte(a)}; ${parte(b)}.${difTxt}`)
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
  // Dos nombres y lo cobrado en juego: la suma («¿cuánto
  // cobré entre los dos?») y la comparación se responden
  // con los pagos anotados de cada uno, como la deuda hace
  // con los saldos; sin este brazo, la pregunta caía en la
  // ficha del primer nombre.
  if (nombrados.length === 2 && anyGate(toks, GATES.cobrado) &&
      !hasPhrase(toks, "ano pasado") && !hasPhrase(toks, "last year") && !hasPhrase(toks, "mes pasado") && !hasPhrase(toks, "last month") &&
      !hasPhrase(toks, "semana pasada") && !hasPhrase(toks, "last week") && !toks.includes("ayer") && !toks.includes("yesterday")) {
    const [a, b] = nombrados;
    const comparaC = toks.includes("mas") || toks.includes("more");
    const sumaC = toks.includes("entre") || toks.includes("juntos") || toks.includes("juntas") || toks.includes("between") || toks.includes("together");
    if (comparaC || sumaC) {
      const cobradoDe = (c: ClientRow) => L.pagos.filter((p) => p.clienteId === c.id && (p.clase === "paid" || p.clase === "prepaid")).reduce((t, p) => t + p.monto, 0);
      const va = cobradoDe(a), vb = cobradoDe(b);
      const parteC = (c: ClientRow, v: number) => es ? `${nombreCorto(c)}: ${usd(v)} cobrados` : `${nombreCorto(c)}: ${usd(v)} collected`;
      if (comparaC && va !== vb) {
        const mayorC = va > vb ? a : b;
        return { familia: "cobrado", texto: es
          ? `De los dos, de quien más has cobrado es de ${nombreCorto(mayorC)}: ${usd(Math.max(va, vb))} en pagos anotados. ${parteC(a, va)}; ${parteC(b, vb)}.`
          : `Of the two, you have collected the most from ${nombreCorto(mayorC)}: ${usd(Math.max(va, vb))} in noted payments. ${parteC(a, va)}; ${parteC(b, vb)}.` };
      }
      if (comparaC) {
        return { familia: "cobrado", texto: es
          ? `De los dos has cobrado lo mismo: ${usd(va)} de cada uno en pagos anotados.`
          : `You have collected the same from both: ${usd(va)} from each in noted payments.` };
      }
      return { familia: "cobrado", texto: es
        ? `Entre ${nombreCorto(a)} y ${nombreCorto(b)} has cobrado ${usd(r2(va + vb))} en pagos anotados: ${parteC(a, va)}; ${parteC(b, vb)}.`
        : `Between ${nombreCorto(a)} and ${nombreCorto(b)} you have collected ${usd(r2(va + vb))} in noted payments: ${parteC(a, va)}; ${parteC(b, vb)}.` };
    }
  }
  // La historia de precio de UN cliente nombrado por su
  // nombre completo es de su ficha, no una comparación
  // entre los dos dueños de su nombre de pila
  // (cacería 3, clase 16).
  if (nombrado && (toks.includes("cobraba") || toks.includes("charged") || toks.includes("subio") || toks.includes("subida") ||
      ((hasPhrase(toks, "mes pasado") || hasPhrase(toks, "last month") || hasPhrase(toks, "ano pasado") || hasPhrase(toks, "last year")) &&
       (toks.includes("precio") || toks.includes("price") || toks.includes("tenia") || toks.includes("cobra") || toks.includes("cobro"))))) return respCliente(L, lang, toks, nombrado);
  // Dos nombres con marca de comparación: cada dimensión se
  // compara en su familia dueña, con los dos valores nombrados y
  // la diferencia cuando la pregunta la pide. Lo que el libro no
  // guarda (rasgos, el futuro, la deuda o el precio de otra
  // fecha) se declara antes de comparar.
  if (nombrados.length === 2) {
    const [a, b] = nombrados;
    const marcaCmp = toks.includes("o") || toks.includes("or") || toks.includes("que") || toks.includes("than") || toks.includes("vs") || toks.includes("versus") ||
      toks.includes("mas") || toks.includes("menos") || toks.includes("mejor") || toks.includes("peor") || toks.includes("more") || toks.includes("less") ||
      toks.includes("better") || toks.includes("worse") || toks.includes("best") || toks.includes("worst") ||
      toks.includes("igual") || toks.includes("iguales") || toks.includes("same") || toks.includes("doble") || toks.includes("double") || toks.includes("triple");
    if (marcaCmp) {
      if (["puntual", "puntuales", "punctual", "amable", "amables", "nicer", "responsable", "responsables", "responsible", "confiable", "reliable", "trabajador", "trabajadores", "hardworking"].some((t) => toks.includes(t))) {
        return {
          familia: "desconocido",
          texto: es
            ? "El libro no califica rasgos como la puntualidad o la amabilidad: lleva trabajos, pagos y precios, no notas de carácter."
            : "The book does not grade traits like punctuality or kindness: it carries jobs, payments and prices, not character notes.",
          ejemplos: EJEMPLOS.slice(0, 4),
        };
      }
      if (toks.includes("dara") || toks.includes("daran") || toks.includes("will") || hasPhrase(toks, "ano que viene") || hasPhrase(toks, "next year")) {
        return respFrontera(L, "futuro", lang);
      }
      if ((toks.includes("debia") || toks.includes("debian") || toks.includes("owed")) &&
          (mesNombrado(L, toks) === "otro" || hasPhrase(toks, "mes pasado") || hasPhrase(toks, "last month") || hasPhrase(toks, "ano pasado") || hasPhrase(toks, "last year"))) {
        return {
          familia: "desconocido",
          texto: es
            ? `La deuda de ${nombreCorto(a)} y de ${nombreCorto(b)} la llevo al día de hoy: no guardo cuánto debía cada uno en otra fecha.`
            : `I carry ${nombreCorto(a)}'s and ${nombreCorto(b)}'s debt as of today: I do not keep how much each owed on another date.`,
          ejemplos: EJEMPLOS.slice(0, 4),
        };
      }
      if ((toks.includes("pagaba") || toks.includes("pagaban") || toks.includes("cobraba") || toks.includes("paid") || toks.includes("charged")) &&
          (hasPhrase(toks, "ano pasado") || hasPhrase(toks, "last year"))) {
        return {
          familia: "desconocido",
          texto: es
            ? "El libro trae los precios de hoy, no los del año pasado: no guardo el historial de precios."
            : "The book carries today's prices, not last year's: I do not keep price history.",
          ejemplos: EJEMPLOS.slice(0, 4),
        };
      }
      const pideDif = toks.includes("cuanto") || toks.includes("cuanta") || toks.includes("cuantos") || hasPhrase(toks, "how much") || hasPhrase(toks, "how many");
      const difUsd = (x: number, y: number) => pideDif ? (es ? ` La diferencia es de ${usd(r2(Math.abs(x - y)))}.` : ` The difference is ${usd(r2(Math.abs(x - y)))}.`) : "";
      // El trabajo de un mes (nombrado o este mes) entre los dos:
      // la suma de sus hechos de ese mes, en la familia de los
      // tramos, que es la de comparar cuentas.
      const mesTokCmp = toks.find((t) => MES_TOK[t] !== undefined);
      if ((toks.includes("hizo") || toks.includes("did") || toks.includes("hecho") || toks.includes("trabajo") || toks.includes("work")) && (mesTokCmp !== undefined || hasPhrase(toks, "este mes") || hasPhrase(toks, "this month"))) {
        const ym = mesTokCmp !== undefined
          ? `${Number(L.hoy.slice(0, 4)) - (MES_TOK[mesTokCmp] + 1 > Number(L.hoy.slice(5, 7)) ? 1 : 0)}-${String(MES_TOK[mesTokCmp] + 1).padStart(2, "0")}`
          : L.hoy.slice(0, 7);
        const sumaDe = (c: ClientRow) => L.hechos.filter((h) => h.nombre === c.name && h.fecha.startsWith(ym)).reduce((s, h) => s + h.monto, 0);
        const ha = sumaDe(a);
        const hb = sumaDe(b);
        const nombreMes = mesTokCmp !== undefined ? (es ? MESES_ES[MES_TOK[mesTokCmp]] : MESES_EN[MES_TOK[mesTokCmp]]) : (es ? "este mes" : "this month");
        if (ha === hb) {
          return { familia: "tramos", texto: es ? `En ${nombreMes} los dos hicieron lo mismo: ${usd(ha)} de trabajo cada uno. ${nombreCorto(a)}: ${usd(ha)}; ${nombreCorto(b)}: ${usd(hb)}.` : `In ${nombreMes} both did the same: ${usd(ha)} of work each. ${nombreCorto(a)}: ${usd(ha)}; ${nombreCorto(b)}: ${usd(hb)}.` };
        }
        const mayorT = ha > hb ? a : b;
        return {
          familia: "tramos",
          texto: es
            ? `En ${nombreMes} hizo más ${nombreCorto(mayorT)}: ${usd(Math.max(ha, hb))} de trabajo. ${nombreCorto(a)}: ${usd(ha)}; ${nombreCorto(b)}: ${usd(hb)}.`
            : `In ${nombreMes} ${nombreCorto(mayorT)} did more: ${usd(Math.max(ha, hb))} of work. ${nombreCorto(a)}: ${usd(ha)}; ${nombreCorto(b)}: ${usd(hb)}.`,
        };
      }
      // La hora de los dos: los dos medidos, uno solo, o ninguno.
      if (toks.includes("hora") || toks.includes("hour") || toks.includes("hourly") || toks.includes("tarda") || toks.includes("tardan") || toks.includes("takes") || toks.includes("dura") || hasPhrase(toks, "por hora") || hasPhrase(toks, "per hour")) {
        const con = nombrados.map((c) => ({ c, h: horaDe(L, c) })).filter((x) => x.h != null);
        if (con.length === 2) {
          const lineas = con.map((x) => es
            ? `${nombreCorto(x.c)}: ${usd2(x.h!)} la hora (${usd(x.c.pricePerCut)} en unos ${porCliente(L, x.c.id)?.minutos} minutos)`
            : `${nombreCorto(x.c)}: ${usd2(x.h!)} per hour (${usd(x.c.pricePerCut)} in about ${porCliente(L, x.c.id)?.minutos} minutes)`);
          const mejorH = con.reduce((p, q) => (q.h! > p.h! ? q : p));
          return { familia: "hora", texto: lineas.join("; ") + (es ? `. Mejor hora: la de ${primerNombre(mejorH.c)}.` : `. Best hour: ${primerNombre(mejorH.c)}'s.`) };
        }
        if (con.length === 1) {
          const x = con[0];
          const otro = nombrados.find((c) => c.id !== x.c.id)!;
          return {
            familia: "hora",
            texto: es
              ? `De los dos, solo ${nombreCorto(x.c)} tiene hora medida: ${usd2(x.h!)} la hora (${usd(x.c.pricePerCut)} en unos ${porCliente(L, x.c.id)?.minutos} minutos por visita). De ${nombreCorto(otro)} no hay hora que nombrar: no tiene visitas con el tiempo medido.`
              : `Of the two, only ${nombreCorto(x.c)} has a measured hour: ${usd2(x.h!)} per hour (${usd(x.c.pricePerCut)} in about ${porCliente(L, x.c.id)?.minutos} minutes per visit). There is no hour to name for ${nombreCorto(otro)}: no visits with measured time.`,
          };
        }
        return {
          familia: "hora",
          texto: es
            ? `Ni ${nombreCorto(a)} ni ${nombreCorto(b)} tienen visitas con el tiempo medido: no hay hora que comparar.`
            : `Neither ${nombreCorto(a)} nor ${nombreCorto(b)} has visits with measured time: there is no hour to compare.`,
        };
      }
      // La brecha sin venir de los dos.
      if (hasPhrase(toks, "sin venir") || hasPhrase(toks, "sin corte") || hasPhrase(toks, "without coming") || hasPhrase(toks, "without a cut") || hasPhrase(toks, "longest without") || (hasPhrase(toks, "mas tiempo") && toks.includes("sin")) || hasPhrase(toks, "longest without coming")) {
        const ga = a.lastCutDate ? diasEntre(a.lastCutDate, L.hoy) : null;
        const gb = b.lastCutDate ? diasEntre(b.lastCutDate, L.hoy) : null;
        if (ga != null && gb != null) {
          if (ga === gb) {
            return { familia: "riesgo", texto: es ? `Los dos llevan el mismo tiempo sin venir: ${ga} días. ${nombreCorto(a)}: ${ga} días; ${nombreCorto(b)}: ${gb} días.` : `Both have gone the same time without coming: ${ga} days. ${nombreCorto(a)}: ${ga} days; ${nombreCorto(b)}: ${gb} days.` };
          }
          const mayorG = ga > gb ? a : b;
          return {
            familia: "riesgo",
            texto: es
              ? `De los dos, quien lleva más tiempo sin venir es ${nombreCorto(mayorG)}: ${Math.max(ga, gb)} días sin corte. ${nombreCorto(a)}: ${ga} días; ${nombreCorto(b)}: ${gb} días.`
              : `Of the two, ${nombreCorto(mayorG)} has gone the longest without coming: ${Math.max(ga, gb)} days without a cut. ${nombreCorto(a)}: ${ga} days; ${nombreCorto(b)}: ${gb} days.`,
          };
        }
      }
      // El valor de 12 meses de los dos.
      if (toks.includes("dado") || toks.includes("given") || toks.includes("vale") || toks.includes("valen") || toks.includes("worth") || toks.includes("valor") || toks.includes("value") ||
          hasPhrase(toks, "mejor cliente") || hasPhrase(toks, "better client") || hasPhrase(toks, "best client") || (toks.includes("12") && (toks.includes("meses") || toks.includes("months")))) {
        const va = porCliente(L, a.id)?.valor12 ?? 0;
        const vb = porCliente(L, b.id)?.valor12 ?? 0;
        if (va === vb) {
          return { familia: "fieles", texto: es ? `Los dos valen lo mismo en 12 meses: ${usd(va)} cada uno.` : `Both are worth the same in 12 months: ${usd(va)} each.` };
        }
        const mayorV = va > vb ? a : b;
        return {
          familia: "fieles",
          texto: (es
            ? `De los dos, quien más te ha dado en 12 meses es ${nombreCorto(mayorV)}: ${usd(Math.max(va, vb))}. ${nombreCorto(a)}: ${usd(va)}; ${nombreCorto(b)}: ${usd(vb)}.`
            : `Of the two, ${nombreCorto(mayorV)} has given you the most in 12 months: ${usd(Math.max(va, vb))}. ${nombreCorto(a)}: ${usd(va)}; ${nombreCorto(b)}: ${usd(vb)}.`) + difUsd(va, vb),
        };
      }
      // Lo que deja al mes cada uno, como mes normal de su ritmo.
      if (hasPhrase(toks, "al mes") || hasPhrase(toks, "per month") || toks.includes("mensual") || toks.includes("monthly") || toks.includes("deja") || toks.includes("dejan") || toks.includes("leaves")) {
        const ma = porCliente(L, a.id)?.mensual ?? 0;
        const mb = porCliente(L, b.id)?.mensual ?? 0;
        if (ma === mb) {
          return { familia: "cliente", texto: es ? `Los dos te dejan lo mismo al mes: ${usd(ma)} cada uno, como un mes normal de su ritmo.` : `Both leave you the same per month: ${usd(ma)} each, as a normal month of their rhythm.` };
        }
        const mayorM = ma > mb ? a : b;
        return {
          familia: "cliente",
          texto: (es
            ? `De los dos, quien más te deja al mes es ${nombreCorto(mayorM)}: ${usd(Math.max(ma, mb))}, como un mes normal de su ritmo. ${nombreCorto(a)}: ${usd(ma)}; ${nombreCorto(b)}: ${usd(mb)}.`
            : `Of the two, ${nombreCorto(mayorM)} leaves you the most per month: ${usd(Math.max(ma, mb))}, as a normal month of their rhythm. ${nombreCorto(a)}: ${usd(ma)}; ${nombreCorto(b)}: ${usd(mb)}.`) + difUsd(ma, mb),
        };
      }
      // El ritmo de los dos.
      if (toks.includes("seguido") || toks.includes("often") || toks.includes("ritmo") || toks.includes("rhythm") || toks.includes("viene") || toks.includes("vienen") || toks.includes("comes")) {
        const unicoR = [a, b].find((c) => c.kind === "one_time");
        if (unicoR) {
          const otroR = unicoR.id === a.id ? b : a;
          return {
            familia: "cliente",
            texto: es
              ? `${nombreCorto(unicoR)} no tiene ritmo: fue un trabajo único. ${nombreCorto(otroR)} viene cada ${otroR.frequencyDays} días.`
              : `${nombreCorto(unicoR)} has no rhythm: it was a one-time job. ${nombreCorto(otroR)} comes every ${otroR.frequencyDays} days.`,
          };
        }
        const ra0 = a.frequencyDays;
        const rb0 = b.frequencyDays;
        if (ra0 == null || rb0 == null) {
          const sinR = ra0 == null ? a : b;
          const conR = sinR.id === a.id ? b : a;
          return {
            familia: "cliente",
            texto: es
              ? `${nombreCorto(sinR)} no trae ritmo anotado en el libro. ${nombreCorto(conR)} viene cada ${conR.frequencyDays} días.`
              : `${nombreCorto(sinR)} has no rhythm noted in the book. ${nombreCorto(conR)} comes every ${conR.frequencyDays} days.`,
          };
        }
        const ra = ra0;
        const rb = rb0;
        if (ra === rb) {
          return { familia: "cliente", texto: es ? `Los dos vienen con el mismo ritmo: cada ${ra} días. ${nombreCorto(a)}: cada ${ra} días; ${nombreCorto(b)}: cada ${rb} días.` : `Both come on the same rhythm: every ${ra} days. ${nombreCorto(a)}: every ${ra} days; ${nombreCorto(b)}: every ${rb} days.` };
        }
        const seguido = ra < rb ? a : b;
        const difR = pideDif ? (es ? ` La diferencia es de ${Math.abs(ra - rb)} días de ritmo.` : ` The difference is ${Math.abs(ra - rb)} days of rhythm.`) : "";
        return {
          familia: "cliente",
          texto: (es
            ? `De los dos, viene más seguido ${nombreCorto(seguido)}: cada ${Math.min(ra, rb)} días. ${nombreCorto(a)}: cada ${ra} días; ${nombreCorto(b)}: cada ${rb} días.`
            : `Of the two, ${nombreCorto(seguido)} comes more often: every ${Math.min(ra, rb)} days. ${nombreCorto(a)}: every ${ra} days; ${nombreCorto(b)}: every ${rb} days.`) + difR,
        };
      }
      // El precio de los dos.
      if (toks.includes("paga") || toks.includes("pagan") || toks.includes("pays") || toks.includes("pay") || toks.includes("cobra") || toks.includes("cobran") || toks.includes("charge") || toks.includes("charges") ||
          toks.includes("cara") || toks.includes("caro") || toks.includes("barata") || toks.includes("barato") || toks.includes("expensive") || toks.includes("cheap") || toks.includes("precio") || toks.includes("price") || toks.includes("cuesta")) {
        const unicoP = [a, b].find((c) => c.kind === "one_time");
        if (unicoP) {
          const otroP = unicoP.id === a.id ? b : a;
          return {
            familia: "precios",
            texto: es
              ? `${nombreCorto(unicoP)} no tiene precio por corte: su trabajo único fue de ${usd(unicoP.pricePerCut)}. ${nombreCorto(otroP)} cobra ${usd(otroP.pricePerCut)} por corte. Como cifra suelta la de ${primerNombre(unicoP)} es mayor, pero no es un precio por corte.`
              : `${nombreCorto(unicoP)} has no per-cut price: their one-time job was ${usd(unicoP.pricePerCut)}. ${nombreCorto(otroP)} charges ${usd(otroP.pricePerCut)} per cut. As a bare figure ${primerNombre(unicoP)}'s is bigger, but it is not a per-cut price.`,
          };
        }
        if (a.pricePerCut === b.pricePerCut) {
          return { familia: "precios", texto: es ? `${nombreCorto(a)} y ${nombreCorto(b)} cobran lo mismo: ${usd(a.pricePerCut)} por corte.` : `${nombreCorto(a)} and ${nombreCorto(b)} charge the same: ${usd(a.pricePerCut)} per cut.` };
        }
        const mayorP = a.pricePerCut > b.pricePerCut ? a : b;
        const menorP = a.pricePerCut > b.pricePerCut ? b : a;
        // El veredicto abre por el extremo preguntado:
        // «¿quién cobra menos?» no puede abrir con el que
        // cobra más (cacería extrema, clase L).
        const pideMenosP = (toks.includes("menos") || toks.includes("menor") || toks.includes("barato") || toks.includes("barata") || toks.includes("least") || toks.includes("cheaper") || toks.includes("cheapest") || toks.includes("lowest")) &&
          !toks.includes("mas") && !toks.includes("more") && !toks.includes("mayor") && !toks.includes("higher");
        return {
          familia: "precios",
          texto: (es
            ? (pideMenosP
              ? `De los dos, cobra menos ${nombreCorto(menorP)}: ${usd(menorP.pricePerCut)} por corte. ${nombreCorto(a)}: ${usd(a.pricePerCut)}; ${nombreCorto(b)}: ${usd(b.pricePerCut)}.`
              : `De los dos, cobra más ${nombreCorto(mayorP)}: ${usd(mayorP.pricePerCut)} por corte. ${nombreCorto(a)}: ${usd(a.pricePerCut)}; ${nombreCorto(b)}: ${usd(b.pricePerCut)}.`)
            : (pideMenosP
              ? `Of the two, ${nombreCorto(menorP)} charges less: ${usd(menorP.pricePerCut)} per cut. ${nombreCorto(a)}: ${usd(a.pricePerCut)}; ${nombreCorto(b)}: ${usd(b.pricePerCut)}.`
              : `Of the two, ${nombreCorto(mayorP)} charges more: ${usd(mayorP.pricePerCut)} per cut. ${nombreCorto(a)}: ${usd(a.pricePerCut)}; ${nombreCorto(b)}: ${usd(b.pricePerCut)}.`)) + difUsd(a.pricePerCut, b.pricePerCut),
        };
      }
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
  // Preguntado si el adelantado de un nombrado cuenta como
  // cobrado DE ESTA SEMANA, la respuesta es de cobrado y trae
  // la cifra de la semana: el anticipo contó al entrar, y si
  // entró esta semana es parte de lo cobrado esta semana. La
  // forma sin ventana («¿el crédito cuenta como cobrado?») es
  // doctrina de planes y queda en su familia.
  if (nombrado && (hasPhrase(toks, "cuenta como") || hasPhrase(toks, "count as")) &&
      (toks.includes("cobrado") || toks.includes("collected")) &&
      (hasPhrase(toks, "esta semana") || hasPhrase(toks, "this week"))) {
    const lunesC = isoDesde(L.hoy, -((dowDe(L.hoy) + 6) % 7));
    const adSem = L.pagos.filter((p) => p.clienteId === nombrado.id && p.clase === "prepaid" && p.fecha >= lunesC && p.fecha <= L.hoy)
      .sort((a, b) => (a.fecha < b.fecha ? 1 : -1))[0];
    const cobSem = L.evidencia.cobradoSemana;
    return { familia: "cobrado", ...puenteFicha(nombrado, lang), texto: adSem
      ? (es ? `Sí: el adelantado de ${nombrado.name} cuenta como cobrado de esta semana: entró ${usd(adSem.monto)} el ${fecha(adSem.fecha, lang)}, y lo cobrado esta semana es ${usd(cobSem.valor)}.`
            : `Yes: ${nombrado.name}'s advance counts as collected this week: ${usd(adSem.monto)} came in on ${fecha(adSem.fecha, lang)}, and this week's collected total is ${usd(cobSem.valor)}.`)
      : (es ? `No de esta semana: el adelantado de ${nombrado.name} no entró esta semana; lo cobrado esta semana es ${usd(cobSem.valor)}. El anticipo cuenta como cobrado en la semana en que entra.`
            : `Not this week's: ${nombrado.name}'s advance did not come in this week; this week's collected total is ${usd(cobSem.valor)}. An advance counts as collected in the week it comes in.`) };
  }
  // El plan de un cliente nombrado (su adelanto, su crédito, si su
  // crédito es deuda del dueño) lo responde la familia de planes
  // con su ficha de puente: la ficha entera respondería de más.
  // La pregunta de cuánto crédito tiene, sin más, se queda en la
  // ficha, que lo trae.
  if (nombrado && (toks.includes("adelantado") || toks.includes("adelanto") || toks.includes("anticipo") || toks.includes("advance") || toks.includes("prepaid") || toks.includes("prepayment") || toks.includes("adelanta") || hasPhrase(toks, "pays ahead") ||
      ((toks.includes("deuda") || toks.includes("debt") || toks.includes("owe")) && (toks.includes("credito") || toks.includes("credit"))))) {
    const adN = L.pagos.filter((p) => p.clienteId === nombrado.id && p.clase === "prepaid").sort((a, b) => (a.fecha < b.fecha ? 1 : -1))[0];
    // Preguntado CUÁNDO pagó el adelanto, la respuesta es la fecha
    // de un pago: es de cobrado, y no trae el crédito consigo.
    if (adN && (toks.includes("cuando") || toks.includes("when")) && (toks.includes("pago") || toks.includes("paid") || toks.includes("pay")) && !toks.includes("desde") && !hasPhrase(toks, "since when")) {
      return {
        familia: "cobrado", ...puenteFicha(nombrado, lang),
        texto: es
          ? `${nombrado.name} pagó su adelantado de ${usd(adN.monto)} el ${fecha(adN.fecha, lang)}.`
          : `${nombrado.name} paid their prepayment of ${usd(adN.monto)} on ${fecha(adN.fecha, lang)}.`,
      };
    }
    // Preguntado el tiempo desde el adelanto, la respuesta cuenta
    // los días hasta hoy, no solo la fecha.
    if (adN && (hasPhrase(toks, "hace cuanto") || hasPhrase(toks, "cuanto hace") || hasPhrase(toks, "cuanto tiempo") || hasPhrase(toks, "how long ago"))) {
      const dAd = diasEntre(adN.fecha, L.hoy);
      return {
        familia: "planes", ...puenteFicha(nombrado, lang),
        texto: es
          ? `${nombrado.name} pagó por adelantado ${dAd === 0 ? "hoy" : dAd === 1 ? "hace 1 día" : `hace ${dAd} días`}: ${usd(adN.monto)} el ${fecha(adN.fecha, lang)}. Hoy le quedan ${usd(nombrado.credit)} de crédito.`
          : `${nombrado.name} paid in advance ${dAd === 0 ? "today" : dAd === 1 ? "1 day ago" : `${dAd} days ago`}: ${usd(adN.monto)} on ${fecha(adN.fecha, lang)}. Today they have ${usd(nombrado.credit)} of credit left.`,
      };
    }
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
    // Preguntado si el cliente tiene crédito O deuda, el
    // veredicto trae las dos cuentas de su ficha: responder
    // solo por el crédito esconde su deuda (cacería 2,
    // clase 6: el vetado Diego Luna debe $240 detrás de un
    // «su crédito es $0»).
    if ((hasPhrase(toks, "credito o deuda") || hasPhrase(toks, "credit or debt") ||
         (toks.includes("o") && (toks.includes("credito") || toks.includes("credit")) && (toks.includes("deuda") || toks.includes("debt")) && (toks.includes("tiene") || toks.includes("has") || toks.includes("have")))) &&
        (toks.includes("credito") || toks.includes("credit")) && (toks.includes("deuda") || toks.includes("debt"))) {
      const tieneCred = nombrado.credit > 0, tieneDeu = (nombrado.balance ?? 0) > 0;
      const notaVet = nombrado.blacklisted ? (es ? " Está en lista negra: su saldo vive solo en su ficha." : " They are blacklisted: their balance lives only on their file.") : "";
      return {
        familia: "planes", ...puenteFicha(nombrado, lang),
        texto: tieneCred && tieneDeu
          ? (es ? `${nombrado.name} tiene las dos: debe ${usd(nombrado.balance)}${nombrado.unpaidSince ? ` desde el ${fecha(nombrado.unpaidSince, lang)}` : ""} y guarda ${usd(nombrado.credit)} de crédito a su favor.${notaVet}` : `${nombrado.name} has both: they owe ${usd(nombrado.balance)}${nombrado.unpaidSince ? ` since ${fecha(nombrado.unpaidSince, lang)}` : ""} and hold ${usd(nombrado.credit)} of credit.${notaVet}`)
          : tieneDeu
            ? (es ? `${nombrado.name} tiene deuda, no crédito: debe ${usd(nombrado.balance)}${nombrado.unpaidSince ? ` desde el ${fecha(nombrado.unpaidSince, lang)}` : ""} y su crédito a favor es $0.${notaVet}` : `${nombrado.name} has debt, not credit: they owe ${usd(nombrado.balance)}${nombrado.unpaidSince ? ` since ${fecha(nombrado.unpaidSince, lang)}` : ""} and their credit is $0.${notaVet}`)
            : tieneCred
              ? (es ? `${nombrado.name} tiene crédito, no deuda: guarda ${usd(nombrado.credit)} a su favor y no debe nada.` : `${nombrado.name} has credit, not debt: they hold ${usd(nombrado.credit)} in their favor and owe nothing.`)
              : (es ? `${nombrado.name} no tiene ni crédito ni deuda: está en cero en las dos cuentas.` : `${nombrado.name} has neither credit nor debt: they are at zero on both counts.`),
      };
    }
    // Preguntado si el crédito es deuda de Oscar, la respuesta
    // es su naturaleza, sin la cifra del anticipo (L09).
    if ((toks.includes("credito") || toks.includes("credit")) && (toks.includes("deuda") || toks.includes("debt") || toks.includes("debo") || toks.includes("owe") || hasPhrase(toks, "es mia") || hasPhrase(toks, "es mio"))) {
      return {
        familia: "planes", ...puenteFicha(nombrado, lang),
        texto: es
          ? `No: el crédito de ${nombrado.name} no es deuda tuya. Hoy tiene ${usd(nombrado.credit)} a su favor: es trabajo ya pagado por hacer, no dinero que tú debas.`
          : `No: ${nombrado.name}'s credit is not a debt of yours. Today they hold ${usd(nombrado.credit)} in their favor: it is work already paid for, still to do, not money you owe.`,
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
  // El trabajo hecho de un nombrado, preguntado si cuenta como
  // hecho («¿el trabajo hecho de Jorge cuenta como hecho?»):
  // cuenta, por la doctrina del fundador — haber terminado un
  // trabajo sin cobrarlo no lo borra de lo hecho, y el estado
  // de su ficha (vetado, archivado) tampoco. Su deuda va por
  // su cuenta, aparte.
  if (nombrado && (toks.includes("cuenta") || toks.includes("cuentan") || toks.includes("count") || toks.includes("counts")) &&
      (toks.includes("hecho") || toks.includes("done") || toks.includes("completed") || toks.includes("complete"))) {
    const pcC = porCliente(L, nombrado.id);
    const hechoMesC = pcC?.hechoMes ?? 0;
    return { familia: "hecho", ...puenteFicha(nombrado, lang), texto: hechoMesC > 0
      ? (es ? `Sí: el trabajo hecho de ${nombrado.name} cuenta como hecho: este mes hizo ${usd(hechoMesC)}, dentro de los ${usd(L.totales.completedMonth)} hechos del mes. El estado de su ficha no borra lo hecho; su deuda va por su cuenta.` : `Yes: ${nombrado.name}'s completed work counts as done: this month they did ${usd(hechoMesC)}, inside the ${usd(L.totales.completedMonth)} done this month. Their file's state does not erase what was done; their debt goes on its own account.`)
      : (es ? `Contaría como hecho si lo hubiera: este mes ${nombrado.name} no hizo ningún trabajo. Lo hecho del mes suma ${usd(L.totales.completedMonth)}.` : `It would count as done if there were any: this month ${nombrado.name} did no work. The month's done work comes to ${usd(L.totales.completedMonth)}.`) };
  }
  // Los pedidos de un nombrado no se anotan: preguntado qué
  // extras pidió un cliente, se declara (L11).
  if (nombrado && anyGate(toks, GATES.extras) && (toks.includes("pidio") || toks.includes("pidieron") || toks.includes("asked") || toks.includes("ask") || toks.includes("requested"))) {
    return { familia: "desconocido", texto: es ? "Los pedidos no se anotan: el libro guarda los extras hechos, no los que un cliente pidió." : "Requests are not written down: the book keeps the extras done, not the ones a client asked for.", ejemplos: EJEMPLOS.slice(0, 4) };
  }
  // La clase del trabajo de un nombrado, preguntada contra los
  // extras («¿el patio doble cuenta como extra?», «¿en qué
  // clase cae?»): se responde de su hecho anotado, con su
  // clase y su monto, no con la ausencia de extras (L11).
  if (nombrado && (anyGate(toks, GATES.extras) || ((toks.includes("clase") || toks.includes("class")) && (toks.includes("patio") || toks.includes("trabajo") || toks.includes("work") || toks.includes("job") || toks.includes("yard")))) &&
      (toks.includes("cuenta") || toks.includes("cuentan") || toks.includes("count") || toks.includes("counts") || toks.includes("clase") || toks.includes("class") || toks.includes("cae") || toks.includes("falls"))) {
    const suyosMes = L.hechos.filter((h) => h.nombre === nombrado.name && h.fecha.slice(0, 7) === L.hoy.slice(0, 7));
    const noExtra = suyosMes.find((h) => h.clase !== "extra");
    const siExtra = suyosMes.find((h) => h.clase === "extra");
    if (siExtra) {
      return { familia: "extras", ...puenteFicha(nombrado, lang), texto: es
        ? `Sí: ${nombrado.name} trae un extra anotado este mes: ${usd(siExtra.monto)} (el ${fecha(siExtra.fecha, lang)}).`
        : `Yes: ${nombrado.name} has an extra noted this month: ${usd(siExtra.monto)} (on ${fecha(siExtra.fecha, lang)}).` };
    }
    if (noExtra) {
      const claseNom = noExtra.clase === "cut" ? (es ? "corte" : "cut") : (es ? "trabajo único" : "one-time job");
      return { familia: "extras", ...puenteFicha(nombrado, lang), texto: es
        ? `No cuenta como extra: el trabajo de ${nombrado.name} de este mes está anotado como ${claseNom}: ${usd(noExtra.monto)} (el ${fecha(noExtra.fecha, lang)}).`
        : `It does not count as an extra: ${nombrado.name}'s work this month is noted as a ${claseNom}: ${usd(noExtra.monto)} (on ${fecha(noExtra.fecha, lang)}).` };
    }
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
  // familia la declara, su ficha no. La palabra de temporada
  // que ES el apellido del cliente («Omar Verano») no cuenta
  // como evidencia: sin otra palabra de temporada en la
  // pregunta, manda su ficha (ronda 2, clase H).
  if (nombrado && !nombrado.seasonStart && !nombrado.seasonEnd && !nombrado.seasonEvery &&
      (() => {
        const partesN = tokens(nombrado.name);
        const apN = partesN[partesN.length - 1];
        const sinAp = [...toks];
        const idxAp = sinAp.indexOf(apN);
        if (idxAp >= 0) sinAp.splice(idxAp, 1);
        return anyGate(sinAp, GATES.temporada);
      })()) {
    return {
      familia: "temporada", ...puenteFicha(nombrado, lang),
      texto: es
        ? `${nombrado.name} no tiene temporada marcada: viene todo el año con su ritmo.`
        : `${nombrado.name} has no season marked: they come all year at their rhythm.`,
    };
  }
  // «¿Qué día corta Carmen?» pregunta su día de la semana: sale de
  // sus cortes hechos del libro (el día dominante de sus hechos de
  // 90 días), y es de la familia de la agenda, no de su ficha. Lo
  // fijó el sellado de huecos de la Regla (HU04); la mano del
  // Espacio Lógico lo quiso en cliente (L04-06) y su expectativa
  // se corrigió al quemar: manda el quemado más viejo (acta L04).
  if (nombrado && (hasPhrase(toks, "que dia") || hasPhrase(toks, "what day")) &&
      (toks.includes("corta") || toks.includes("cut") || toks.includes("cuts") || toks.includes("viene") || toks.includes("comes") || toks.includes("come")) &&
      !toks.includes("next") && !toks.includes("proximo") && !toks.includes("fall") && !toks.includes("falls") && !toks.includes("cae")) {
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
  if (nombrado && (toks.includes("riesgo") || toks.includes("risk") || toks.includes("perdiendo") || toks.includes("losing") || toks.includes("senal") || toks.includes("signal") || hasPhrase(toks, "en riesgo") || hasPhrase(toks, "at risk") || hasPhrase(toks, "sin corte") || hasPhrase(toks, "without a cut") || hasPhrase(toks, "sin venir"))) {
    const senal = enRiesgo(L).find((x) => x.c.id === nombrado.id);
    const nR = nombreCorto(nombrado);
    if (!senal) {
      // Sin señal de ritmo, se dice cuál es su hecho saliente si lo
      // tiene (su deuda), y quién sí trae la señal, de contraste.
      const deudaSuya = nombrado.balance > 0
        ? (es ? ` Lo que sí trae es su deuda: ${usd(nombrado.balance)} sin pagar${nombrado.unpaidSince ? ` desde el ${fecha(nombrado.unpaidSince, lang)}` : ""}${!nombrado.lastPaidDate ? ", y nunca ha pagado" : ""}.` : ` What they do carry is their debt: ${usd(nombrado.balance)} unpaid${nombrado.unpaidSince ? ` since ${fecha(nombrado.unpaidSince, lang)}` : ""}${!nombrado.lastPaidDate ? ", and they have never paid" : ""}.`)
        : "";
      const conSenal = enRiesgo(L).filter((x) => x.senal !== "stopped");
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
    // Preguntado si su riesgo es por su deuda, se corrige la
    // atribución: la señal es el tiempo sin venir; su saldo se
    // nombra para que la corrección lleve su cifra.
    const porDeuda = toks.includes("deuda") || toks.includes("debt") || hasPhrase(toks, "por su deuda") || hasPhrase(toks, "because of his debt") || hasPhrase(toks, "because of her debt");
    const correccion = porDeuda && senal.senal === "gap"
      ? (es ? ` No es por su deuda: su saldo es ${usd(nombrado.balance)}; la señal es el tiempo sin venir.` : ` It is not because of debt: their balance is ${usd(nombrado.balance)}; the signal is the time without coming.`)
      : "";
    return {
      familia: "riesgo", ...puenteFicha(nombrado, lang),
      texto: (es ? `Sí: ${nR} trae señal de riesgo: ${detalleR}` : `Yes: ${nR} carries a risk signal: ${detalleR}`) + correccion,
    };
  }
  // La antigüedad («¿quién lleva más tiempo conmigo?») no se puede
  // responder: la lectura no fecha el primer trabajo de cada
  // cliente, y la hora no es su familia.
  if ((hasPhrase(toks, "lleva mas tiempo") || hasPhrase(toks, "mas tiempo conmigo") || hasPhrase(toks, "been with me the longest") || hasPhrase(toks, "with me the longest") || hasPhrase(toks, "longest with me")) &&
      !toks.includes("sin") && !toks.includes("venir") && !toks.includes("without") && !toks.includes("pagar") && !toks.includes("paying")) {
    return { familia: "desconocido", texto: es ? "La antigüedad no la puedo ordenar: el libro no guarda la fecha del primer trabajo de cada cliente. Lo que sí ordeno es el valor de los últimos 12 meses." : "I cannot rank by time with you: the book does not keep the date of each client's first job. What I do rank is the value of the last 12 months.", ejemplos: EJEMPLOS.slice(0, 4) };
  }
  // El superlativo del hueco («¿quién lleva más tiempo sin
  // corte?») es la señal de riesgo en su forma larga: el regular
  // activo con más días desde su último corte.
  if ((hasPhrase(toks, "mas tiempo sin") || hasPhrase(toks, "mas dias sin") || hasPhrase(toks, "longest without") || hasPhrase(toks, "longest since") || hasPhrase(toks, "most days without")) &&
      (toks.includes("corte") || toks.includes("cut") || toks.includes("venir") || toks.includes("viene") || toks.includes("come"))) {
    const cands = L.clientes.filter((c) => c.isActive && !c.blacklisted && c.kind === "regular" && c.lastCutDate)
      .map((c) => ({ c, d: diasEntre(c.lastCutDate!, L.hoy) })).sort((a, b) => b.d - a.d);
    if (cands.length) {
      const top = cands[0];
      return { familia: "riesgo", texto: es ? `Quien lleva más tiempo sin corte es ${nombreCorto(top.c)}: ${top.d} días, desde el ${fecha(top.c.lastCutDate!, lang)}.` : `The one who has gone longest without a cut is ${nombreCorto(top.c)}: ${top.d} days, since ${fecha(top.c.lastCutDate!, lang)}.` };
    }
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
  if (nombrado && !toks.includes("cobrarle") && !toks.includes("cobrar") && !toks.includes("charging") && !hasPhrase(toks, "without paying") && !hasPhrase(toks, "without being paid") &&
      !(toks.includes("owed") || toks.includes("owes") || toks.includes("archived") || toks.includes("cut") || toks.includes("come") || toks.includes("paid") || toks.includes("payment")) && (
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
  // El detalle de pagos del año pasado no lo alcanza la
  // lista: preguntado por un nombrado con esa ventana, se
  // declara el alcance en vez de servir el total de siempre.
  if (nombrado && (hasPhrase(toks, "ano pasado") || hasPhrase(toks, "last year")) &&
      (toks.includes("pago") || toks.includes("pagos") || toks.includes("pagado") || toks.includes("paid") || toks.includes("pay") || toks.includes("payment") || toks.includes("payments") || toks.includes("cobro") || toks.includes("collected"))) {
    const primera = L.pagos.length ? fecha([...L.pagos].sort((a, b) => (a.fecha < b.fecha ? -1 : 1))[0].fecha, lang) : null;
    return { familia: "desconocido", texto: es
      ? `Del año pasado no llevo el detalle: los pagos anotados que leo empiezan el ${primera ?? "—"}, y el total de siempre no es la cifra del año pasado.`
      : `I do not carry last year's detail: the noted payments I read start on ${primera ?? "—"}, and the all-time total is not last year's figure.`, ejemplos: EJEMPLOS.slice(0, 4) };
  }
  // L10 · pagos: lo pagado por un nombrado dentro de una
  // ventana (un mes nombrado o este mes) es una cuenta de
  // cobrado sumada de la lista, no la ficha: la ficha abre con
  // el último pago suelto y esa cifra no es la de la ventana.
  // El detalle nombra fechas, no los montos sueltos.
  if (nombrado && (toks.includes("pago") || toks.includes("pagos") || toks.includes("pagado") || toks.includes("paid") || toks.includes("pay") || toks.includes("payment") || toks.includes("payments")) &&
      !hasPhrase(toks, "ano pasado") && !hasPhrase(toks, "last year")) {
    const mesTokV = toks.find((t) => MES_TOK[t] !== undefined);
    const esteMesV = hasPhrase(toks, "este mes") || hasPhrase(toks, "this month");
    if (mesTokV || esteMesV) {
      const mV = mesTokV ? MES_TOK[mesTokV] : Number(L.hoy.slice(5, 7)) - 1;
      // El mes nombrado se resuelve a su pasada más
      // cercana, como en la puerta de meses futuros:
      // diciembre en enero es el diciembre anterior;
      // diciembre en noviembre es el que viene y lo
      // declara la comprobación de abajo.
      const esteMV = Number(L.hoy.slice(5, 7)) - 1;
      const dFutV = mesTokV ? (mV - esteMV + 12) % 12 : 0;
      const dPasV = mesTokV ? (esteMV - mV + 12) % 12 : 0;
      const ymV = `${Number(L.hoy.slice(0, 4)) - (mesTokV && mV > esteMV && dPasV <= dFutV ? 1 : 0)}-${String(mV + 1).padStart(2, "0")}`;
      const mesNombre = es ? MESES_ES[mV] : MESES_EN[mV];
      const ventanaTxt = mesTokV ? (es ? `en ${mesNombre}` : `in ${mesNombre}`) : (es ? "este mes" : "this month");
      if (ymV > L.hoy.slice(0, 7)) {
        return { familia: "desconocido", texto: es
          ? `Todavía no llega ${mesNombre}: no hay pagos de ${nombrado.name} de un mes que no ha pasado.`
          : `${mesNombre} has not come yet: there are no payments from ${nombrado.name} for a month that has not happened.`, ejemplos: EJEMPLOS.slice(0, 4) };
      }
      const delMes = L.pagos.filter((p) => p.clienteId === nombrado.id && p.fecha.slice(0, 7) === ymV)
        .sort((a, b) => (a.fecha < b.fecha ? -1 : 1));
      if (delMes.length === 0) {
        const primeraV = L.pagos.length ? [...L.pagos].sort((a, b) => (a.fecha < b.fecha ? -1 : 1))[0].fecha : null;
        if (primeraV && ymV < primeraV.slice(0, 7)) {
          return { familia: "desconocido", texto: es
            ? `De ${mesNombre} no llevo el detalle: los pagos anotados que leo empiezan el ${fecha(primeraV, lang)}.`
            : `I do not carry ${mesNombre} in detail: the noted payments I read start on ${fecha(primeraV, lang)}.`, ejemplos: EJEMPLOS.slice(0, 4) };
        }
        return { familia: "cobrado", ...puenteFicha(nombrado, lang), texto: es
          ? `${nombrado.name} no pagó nada ${ventanaTxt}.`
          : `${nombrado.name} paid nothing ${ventanaTxt}.` };
      }
      const diasTxt = delMes.map((p) => String(Number(p.fecha.slice(8, 10)))).join(", ");
      const fechasTxt = es ? `el ${diasTxt} de ${mesNombre}` : `on ${mesNombre} ${diasTxt}`;
      const adelNota = delMes.some((p) => p.clase === "prepaid") ? (es ? " (por adelantado)" : " (in advance)") : "";
      if (toks.includes("veces") || toks.includes("times")) {
        return { familia: "cobrado", ...puenteFicha(nombrado, lang), texto: es
          ? `${nombrado.name} pagó ${delMes.length} ${delMes.length === 1 ? "vez" : "veces"} ${ventanaTxt}: ${fechasTxt}.`
          : `${nombrado.name} paid ${delMes.length} ${delMes.length === 1 ? "time" : "times"} ${ventanaTxt}: ${fechasTxt}.` };
      }
      const sumaV = delMes.reduce((t, p) => t + p.monto, 0);
      return { familia: "cobrado", ...puenteFicha(nombrado, lang), texto: es
        ? `${nombrado.name} pagó ${usd(sumaV)} ${ventanaTxt}: ${delMes.length} ${delMes.length === 1 ? "pago" : "pagos"}, ${fechasTxt}${adelNota}.`
        : `${nombrado.name} paid ${usd(sumaV)} ${ventanaTxt}: ${delMes.length} ${delMes.length === 1 ? "payment" : "payments"}, ${fechasTxt}${adelNota}.` };
    }
  }
  // L10 · pagos: los pagos de un nombrado, preguntados como
  // lista, salen de la lista de pagos con su fecha y su clase.
  if (nombrado && (toks.includes("pagos") || toks.includes("payments")) &&
      (toks.includes("hizo") || toks.includes("hecho") || toks.includes("made") || toks.includes("dio") || toks.includes("gave") || hasPhrase(toks, "que pagos") || hasPhrase(toks, "what payments"))) {
    const c = nombrado;
    const suyos = L.pagos.filter((p) => p.clienteId === c.id).sort((a, b) => (a.fecha < b.fecha ? -1 : 1));
    return { familia: "cobrado", ...puenteFicha(c, lang), texto: suyos.length === 0
      ? (es ? `${c.name} no tiene pagos anotados.` : `${c.name} has no noted payments.`)
      : (es ? `${c.name} tiene ${suyos.length} ${suyos.length === 1 ? "pago anotado" : "pagos anotados"}: ${suyos.map((p) => `${usd(p.monto)}${p.clase === "prepaid" ? " (por adelantado)" : ""} el ${fecha(p.fecha, lang)}`).join("; ")}.`
            : `${c.name} has ${suyos.length} noted ${suyos.length === 1 ? "payment" : "payments"}: ${suyos.map((p) => `${usd(p.monto)}${p.clase === "prepaid" ? " (in advance)" : ""} on ${fecha(p.fecha, lang)}`).join("; ")}.`) };
  }
  // L09 · saldos: la deuda de un nombrado, preguntada por la
  // deuda misma (los trabajos sin pagar que trae, si su saldo
  // entra en la deuda viva), es de la familia de deuda, no la
  // ficha entera. El «si alguna vez pagó» queda fuera: es de la
  // ficha (fallo CL07, asentado en el brazo de abajo).
  if (nombrado && (toks.includes("debe") || toks.includes("deben") || toks.includes("deuda") || toks.includes("saldo") || toks.includes("balance") || toks.includes("debt") || toks.includes("owe") || toks.includes("owes") || toks.includes("unpaid") || toks.includes("pago") || toks.includes("paid") || toks.includes("pagado") || toks.includes("pay") || hasPhrase(toks, "sin pagar"))) {
    const c = nombrado;
    if ((toks.includes("trabajos") || toks.includes("jobs")) && (hasPhrase(toks, "sin pagar") || toks.includes("unpaid"))) {
      return { familia: "deuda", ...puenteFicha(c, lang), texto: es
        ? `${c.name} trae ${c.unpaidJobs ?? 0} ${(c.unpaidJobs ?? 0) === 1 ? "trabajo" : "trabajos"} sin pagar: debe ${usd(c.balance)}${c.unpaidSince ? ` desde el ${fecha(c.unpaidSince, lang)}` : ""}.`
        : `${c.name} carries ${c.unpaidJobs ?? 0} unpaid ${(c.unpaidJobs ?? 0) === 1 ? "job" : "jobs"}: ${usd(c.balance)} owed${c.unpaidSince ? ` since ${fecha(c.unpaidSince, lang)}` : ""}.` };
    }
    // OJO: «¿Luis ha pagado alguna vez?» NO entra aquí: el
    // sellado quemado de cliente de la Regla (CL07) la fija en
    // la ficha (cliente), y su respuesta ya dice si pagó o no.
    if ((toks.includes("entra") || toks.includes("entran") || toks.includes("enter") || toks.includes("enters") || toks.includes("cuenta") || toks.includes("count") || toks.includes("counts")) && (toks.includes("deuda") || toks.includes("debt") || toks.includes("saldo") || toks.includes("balance"))) {
      const evD = L.evidencia.deudaViva;
      const textoEntra = c.blacklisted
        ? (es ? `No entra: el saldo de ${c.name} (${usd(c.balance)}) va declarado aparte, porque está en lista negra; no está dentro de los ${usd(evD.valor)} de deuda viva.` : `It does not count: ${c.name}'s balance (${usd(c.balance)}) is declared apart, because they are blacklisted; it is not inside the ${usd(evD.valor)} of live debt.`)
        : !c.isActive
          ? (es ? `No entra: el saldo de ${c.name} (${usd(c.balance)}) va declarado aparte, porque su ficha está archivada; no está dentro de los ${usd(evD.valor)} de deuda viva.` : `It does not count: ${c.name}'s balance (${usd(c.balance)}) is declared apart, because their file is archived; it is not inside the ${usd(evD.valor)} of live debt.`)
          : c.balance > 0
            ? (es ? `Sí entra: el saldo de ${c.name} (${usd(c.balance)}) es parte de los ${usd(evD.valor)} de deuda viva.` : `Yes, it counts: ${c.name}'s balance (${usd(c.balance)}) is part of the ${usd(evD.valor)} of live debt.`)
            : (es ? `${c.name} no trae saldo: no hay nada que entre en la deuda.` : `${c.name} carries no balance: there is nothing to count in the debt.`);
      return { familia: "deuda", ...puenteFicha(c, lang), texto: textoEntra };
    }
  }
  // L12 · esfuerzo: lo medido de un nombrado, preguntado por
  // la medida misma (cuántas visitas medidas trae, si tiene
  // hora calculada, si su hora incluye propinas), es de la
  // familia de hora, no la ficha entera. La duración y la
  // hora de un nombrado quedan en la ficha: el examen
  // fundador y la Regla las fijaron ahí.
  if (nombrado) {
    const c = nombrado;
    const pcN = porCliente(L, c.id);
    const n = c.name;
    if ((toks.includes("hora") || toks.includes("hour") || toks.includes("hourly")) &&
        (toks.includes("propina") || toks.includes("propinas") || toks.includes("tip") || toks.includes("tips")) &&
        (toks.includes("incluye") || toks.includes("incluyen") || toks.includes("include") || toks.includes("includes"))) {
      return { familia: "hora", ...puenteFicha(c, lang), texto: pcN && pcN.minutos != null
        ? (es ? `La hora de ${n} es ${usd2(c.pricePerCut / (pcN.minutos / 60))} y no incluye propinas: sale del precio del corte y los minutos medidos; la propina se anota aparte.` : `${n}'s hour is ${usd2(c.pricePerCut / (pcN.minutos / 60))} and does not include tips: it comes from the cut's price and the measured minutes; the tip is noted apart.`)
        : (es ? `De ${n} no hay hora que nombrar, y la hora, cuando se nombra, no incluye propinas: la propina se anota aparte.` : `There is no hour to name for ${n}, and the hour, when named, does not include tips: the tip is noted apart.`) };
    }
    if ((hasPhrase(toks, "visitas medidas") || hasPhrase(toks, "measured visits")) &&
        (toks.includes("cuantas") || toks.includes("cuantos") || hasPhrase(toks, "how many") || toks.includes("tiene") || toks.includes("have") || toks.includes("has"))) {
      const vm = pcN?.visitasMedidas ?? 0;
      return { familia: "hora", ...puenteFicha(c, lang), texto: vm > 0
        ? (es ? `${n} tiene ${vm} visitas medidas: de ellas salen sus ${pcN?.minutos} minutos por visita y su hora.` : `${n} has ${vm} measured visits: from them come their ${pcN?.minutos} minutes per visit and their hour.`)
        : (es ? `${n} no tiene visitas medidas: por eso no hay hora que nombrar.` : `${n} has no measured visits: that is why there is no hour to name.`) };
    }
    if ((hasPhrase(toks, "hora calculada") || hasPhrase(toks, "calculated hour") || hasPhrase(toks, "calculated hourly") || toks.includes("calculada")) &&
        (toks.includes("hora") || toks.includes("hour") || toks.includes("hourly"))) {
      return { familia: "hora", ...puenteFicha(c, lang), texto: pcN && pcN.minutos != null
        ? (es ? `Sí: ${n} tiene hora calculada: ${usd2(c.pricePerCut / (pcN.minutos / 60))} la hora (${usd(c.pricePerCut)} en unos ${pcN.minutos} minutos por visita).` : `Yes: ${n} has a calculated hour: ${usd2(c.pricePerCut / (pcN.minutos / 60))} per hour (${usd(c.pricePerCut)} in about ${pcN.minutos} minutes per visit).`)
        : (es ? `De ${n} no hay hora calculada: no tiene 3 o más visitas con el tiempo medido.` : `There is no calculated hour for ${n}: they do not have 3 or more time-measured visits.`) };
    }
    // Lo tardado en un día suelto («¿cuánto tardé ayer en su
    // corte?») lo declara la ficha con su brazo asentado (la
    // duración de ese corte no se guarda; lo medido es la
    // mediana): no entra aquí.
  }
  // El clima preguntado con un nombre («¿lloverá en la
  // temporada de Hugo?») no es la ficha: el clima no lo lleva
  // el libro, con nombre o sin él.
  if (nombrado && (toks.includes("llovera") || toks.includes("lluvia") || toks.includes("nevara") || toks.includes("nieve") || toks.includes("weather") || toks.includes("rain") || toks.includes("snow") || toks.includes("clima"))) {
    return { familia: "desconocido", texto: es
      ? "Eso no lo sé: el clima no lo llevo; respondo de tu libro, no del cielo."
      : "That I do not know: I do not carry the weather; I answer from your book, not from the sky.", ejemplos: EJEMPLOS.slice(0, 4) };
  }
  // La confirmación de un ranking con nombre («¿no es
  // cierto que Xenia es mi mejor cliente?») la responde
  // el ranking antes de que el nombre mande a la ficha:
  // la ficha no confirma ni niega el puesto.
  if (nombrado && (hasPhrase(toks, "mejor cliente") || hasPhrase(toks, "mejor clienta") || hasPhrase(toks, "best client") || hasPhrase(toks, "best customer")) &&
      (toks.includes("cierto") || toks.includes("verdad") || toks.includes("true") || toks.includes("right"))) return respFieles(L, lang, toks);
  // Lo que le falta a un nombrado, preguntado sin nombrar
  // el dato («¿qué le falta a Jorge?»), es veredicto de la
  // familia de falta: su ficha entera no es respuesta
  // (cacería extrema, clase L). Con el dato nombrado
  // (teléfono, dirección) manda el brazo de la ficha, que
  // da el valor cuando lo hay.
  if (nombrado && (toks.includes("falta") || toks.includes("faltan") || toks.includes("missing")) &&
      !toks.includes("telefono") && !toks.includes("direccion") && !toks.includes("phone") && !toks.includes("address") &&
      !toks.includes("pagar") && !toks.includes("pagos") && !toks.includes("cobrar") && !toks.includes("venir") &&
      !toks.includes("corte") && !toks.includes("cut") && !toks.includes("proximo") && !toks.includes("next") && !toks.includes("dias") && !toks.includes("days")) {
    const c = nombrado;
    const faltasN: string[] = [];
    if (!c.phone) faltasN.push(es ? "el teléfono" : "a phone");
    if (!c.address) faltasN.push(es ? "la dirección" : "an address");
    return { familia: "cliente", ...puenteFicha(c, lang), texto: faltasN.length
      ? (es ? `A ${c.name} le falta ${faltasN.join(" y ")}.` : `${c.name} is missing ${faltasN.join(" and ")}.`)
      : (es ? `A ${c.name} no le falta ni el teléfono ni la dirección: su ficha está completa.` : `${c.name} is missing neither a phone nor an address: their file is complete.`) };
  }
  // El juicio de paga sobre un nombrado («¿Carmen es
  // buena paga?») se responde con su conducta de pago en
  // veredicto, no con la ficha entera (clase L).
  if (nombrado && (((toks.includes("buena") || toks.includes("buen") || toks.includes("mala") || toks.includes("mal")) && (toks.includes("paga") || toks.includes("pagador") || toks.includes("pagadora"))) ||
      hasPhrase(toks, "good payer") || hasPhrase(toks, "bad payer") || hasPhrase(toks, "pays well") || hasPhrase(toks, "pays badly") || hasPhrase(toks, "pays on time") || hasPhrase(toks, "paga a tiempo") || hasPhrase(toks, "paga bien") || hasPhrase(toks, "paga mal"))) {
    const c = nombrado;
    const atraso = c.balance > 0
      ? (es ? `trae un atraso: debe ${usd(c.balance)}${c.unpaidSince ? ` desde el ${fecha(c.unpaidSince, lang)}` : ""}${c.unpaidJobs ? ` (${c.unpaidJobs} ${c.unpaidJobs === 1 ? "trabajo" : "trabajos"} sin pagar)` : ""}` : `is behind: owes ${usd(c.balance)}${c.unpaidSince ? ` since ${fecha(c.unpaidSince, lang)}` : ""}${c.unpaidJobs ? ` (${c.unpaidJobs} unpaid ${c.unpaidJobs === 1 ? "job" : "jobs"})` : ""}`)
      : (es ? "va al día: no debe nada" : "is up to date: owes nothing");
    const ultimoPago = c.lastPaidDate
      ? (es ? `; su último pago fue el ${fecha(c.lastPaidDate, lang)}` : `; their last payment was on ${fecha(c.lastPaidDate, lang)}`)
      : (es ? "; nunca ha pagado" : "; they have never paid");
    return { familia: "cliente", ...puenteFicha(c, lang), texto: es
      ? `En pagos, ${c.name} ${atraso}${ultimoPago}.`
      : `On payments, ${c.name} ${atraso}${ultimoPago}.` };
  }
  // El conteo de pagos de un nombrado («¿cuántas veces
  // me pagó José?», ronda 2, clase K blanda): la ficha
  // servía montos y nunca el conteo; el conteo sale de
  // sus pagos anotados, con la suma detrás.
  if (nombrado && (hasPhrase(toks, "cuantas veces") || hasPhrase(toks, "how many times")) &&
      (toks.includes("pago") || toks.includes("pagado") || toks.includes("paid") || toks.includes("pay"))) {
    const suyos = L.pagos.filter((p) => p.clienteId === nombrado.id);
    const sumaV = suyos.reduce((t, p) => t + p.monto, 0);
    return { familia: "cobrado", ...puenteFicha(nombrado, lang), texto: suyos.length
      ? (es
        ? `${nombrado.name} te ha pagado ${suyos.length} ${suyos.length === 1 ? "vez" : "veces"}: ${usd(sumaV)} en pagos anotados.`
        : `${nombrado.name} has paid you ${suyos.length} ${suyos.length === 1 ? "time" : "times"}: ${usd(sumaV)} in noted payments.`)
      : (es
        ? `${nombrado.name} no te ha pagado ninguna vez: no trae pagos anotados.`
        : `${nombrado.name} has not paid you once: there are no noted payments.`) };
  }
  // El apellido con dos dueños no se resuelve en
  // silencio: se nombran los dueños y se pide cuál
  // (cacería extrema, clase B).
  if (!nombrado) {
    const amb = apellidoMultiple(L, toks);
    if (amb) {
      const lista = amb.duenos.map((c) => c.name).join(", ");
      return { familia: "cliente", texto: es
        ? `En el libro hay ${amb.duenos.length} clientes con el apellido ${amb.apellido}: ${lista}. Dime el nombre completo y te respondo por su ficha.`
        : `The book holds ${amb.duenos.length} clients with the surname ${amb.apellido}: ${lista}. Give me the full name and I will answer from their file.` };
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
  // Los ayudantes no están en el libro: va antes de capacidades,
  // cuya puerta en inglés oye «help» y se roba la pregunta.
  if ((toks.includes("quien") || toks.includes("who")) && (toks.includes("viene") || toks.includes("coming") || toks.includes("comes")) && (toks.includes("ayudarme") || toks.includes("ayuda") || toks.includes("help"))) {
    return { familia: "desconocido", texto: es ? "El libro no lleva ayudantes: lleva tus clientes y sus trabajos, no quién viene a ayudarte." : "The book does not keep helpers: it carries your clients and their jobs, not who is coming to help you.", ejemplos: EJEMPLOS.slice(0, 4) };
  }
  // 3) Capacidades.
  if (anyGate(toks, GATES.capacidades)) return respCapacidades(lang);
  // «¿Quién cae el 5 de diciembre?»: el próximo corte que cae en
  // una fecha exacta se lee de la agenda de próximos cortes, y
  // la respuesta es de la ficha del día, familia cliente.
  if (!nombrado && (toks.includes("cae") || toks.includes("caen") || toks.includes("falls") || toks.includes("fall"))) {
    const mesTokF = toks.find((t) => MES_TOK[t] !== undefined);
    const diaTokF = toks.find((t) => /^\d{1,2}$/.test(t) && Number(t) >= 1 && Number(t) <= 31);
    if (mesTokF !== undefined && diaTokF !== undefined) {
      const anioF = Number(L.hoy.slice(0, 4)) + (MES_TOK[mesTokF] + 1 < Number(L.hoy.slice(5, 7)) || (MES_TOK[mesTokF] + 1 === Number(L.hoy.slice(5, 7)) && Number(diaTokF) < Number(L.hoy.slice(8, 10))) ? 1 : 0);
      const isoF = `${anioF}-${String(MES_TOK[mesTokF] + 1).padStart(2, "0")}-${diaTokF.padStart(2, "0")}`;
      const deEsaFecha = L.clientes.filter((c) => c.isActive && !c.blacklisted && c.nextCutDate === isoF);
      return {
        familia: "cliente",
        texto: deEsaFecha.length
          ? (es ? `El ${fecha(isoF, lang)} cae el corte de ${deEsaFecha.map((c) => `${nombreCorto(c)} (por ${usd(c.pricePerCut)})`).join(" y ")}.` : `On ${fecha(isoF, lang)} falls the cut of ${deEsaFecha.map((c) => `${nombreCorto(c)} (for ${usd(c.pricePerCut)})`).join(" and ")}.`)
          : (es ? `El ${fecha(isoF, lang)} no cae ningún corte anotado.` : `On ${fecha(isoF, lang)} no noted cut falls.`),
      };
    }
  }
  // El rango de dos fechas es su propia ventana: se suma
  // día a día antes de que los brazos del día suelto
  // respondan por su último día (cacería extrema, clase C).
  {
    const rR = respRangoFechas(L, lang, toks);
    if (rR) return rR;
  }
  // La búsqueda por fecha exacta no es una ventana: «¿quién pagó el
  // 10 de noviembre?» se responde desde la lista de pagos, que trae
  // sus fechas; un día sin pagos se declara, no se sustituye por la
  // cifra del mes. (Una comparación entre fechas sigue siendo tramo.)
  const MESES_TXT = ["enero", "febrero", "marzo", "abril", "mayo", "junio", "julio", "agosto", "septiembre", "octubre", "noviembre", "diciembre", "january", "february", "march", "april", "may", "june", "july", "august", "september", "october", "november", "december"];
  const mesIdx = toks.findIndex((t) => MESES_TXT.includes(t));
  if (mesIdx >= 0 && !nombrado && !toks.includes("nota") && !toks.includes("notas") && !toks.includes("note") && !toks.includes("notes") && anyGate(toks, GATES.cobrado) &&
      !toks.includes("versus") && !hasPhrase(toks, "mas que") && !hasPhrase(toks, "more than")) {
    const mesNum = (MESES_TXT.indexOf(toks[mesIdx]) % 12) + 1;
    const diaTok = [toks[mesIdx - 1], toks[mesIdx - 2], toks[mesIdx + 1], toks[mesIdx + 2]].find((t) => t && /^\d{1,2}$/.test(t));
    if (diaTok) {
      const dia = parseInt(diaTok, 10);
      if (dia >= 1 && dia <= 31) {
        const anioHoy = parseInt(L.hoy.slice(0, 4), 10);
        const mesHoy = parseInt(L.hoy.slice(5, 7), 10);
        // Nombrado «el año pasado», la fecha se corre un
        // año más atrás: sin este corrimiento, el brazo
        // respondía el mismo día y mes de este año.
        const anio = (mesNum > mesHoy ? anioHoy - 1 : anioHoy) - ((hasPhrase(toks, "ano pasado") || hasPhrase(toks, "last year")) ? 1 : 0);
        const f = `${anio}-${String(mesNum).padStart(2, "0")}-${String(dia).padStart(2, "0")}`;
        // La fecha armada tiene que existir, como en el
        // brazo del trabajo: un día que no hay no es un
        // día sin pagos.
        const chkP = new Date(Date.UTC(anio, mesNum - 1, dia));
        if (chkP.getUTCDate() !== dia || chkP.getUTCMonth() !== mesNum - 1) {
          return { familia: "desconocido", texto: es
            ? `Esa fecha no existe: ${MESES_ES[mesNum - 1]} de ${anio} no tiene un día ${dia}.`
            : `That date does not exist: ${MESES_EN[mesNum - 1]} ${anio} has no day ${dia}.`, ejemplos: EJEMPLOS.slice(0, 4) };
        }
        // Antes del alcance del libro, un día sin pagos no
        // se declara en calma: queda fuera, como en el
        // brazo del trabajo hecho con su hechosDesde.
        if (f < L.hechosDesde) {
          return {
            familia: "desconocido",
            texto: es
              ? `La lista de pagos que llevo alcanza desde el ${fecha(L.hechosDesde, lang)}: el ${fecha(f, lang)} queda fuera de ese alcance.`
              : `The list of payments I carry reaches back to ${fecha(L.hechosDesde, lang)}: ${fecha(f, lang)} is outside that reach.`,
            ejemplos: EJEMPLOS.slice(0, 4),
          };
        }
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
  if (mesIdx >= 0 && !nombrado && !toks.includes("nota") && !toks.includes("notas") && !toks.includes("note") && !toks.includes("notes") &&
      (toks.includes("trabajo") || toks.includes("trabajos") || toks.includes("hizo") || toks.includes("hecho") || toks.includes("hice") || toks.includes("hiciste") || toks.includes("hicieron") || toks.includes("did") ||
        toks.includes("work") || toks.includes("job") || toks.includes("jobs")) &&
      !toks.includes("versus") && !hasPhrase(toks, "mas que") && !hasPhrase(toks, "more than") &&
      !hasPhrase(toks, "despues del") && !hasPhrase(toks, "despues de") && !toks.includes("after") &&
      !hasPhrase(toks, "antes del") && !hasPhrase(toks, "antes de") && !toks.includes("before")) {
    const mesNumH = (MESES_TXT.indexOf(toks[mesIdx]) % 12) + 1;
    const diaTokH = [toks[mesIdx - 1], toks[mesIdx - 2], toks[mesIdx + 1], toks[mesIdx + 2]].find((t) => t && /^\d{1,2}$/.test(t));
    if (diaTokH) {
      const diaH = parseInt(diaTokH, 10);
      if (diaH >= 1 && diaH <= 31) {
        const anioHoyH = parseInt(L.hoy.slice(0, 4), 10);
        const mesHoyH = parseInt(L.hoy.slice(5, 7), 10);
        const anioH = (mesNumH > mesHoyH ? anioHoyH - 1 : anioHoyH) - ((hasPhrase(toks, "ano pasado") || hasPhrase(toks, "last year")) ? 1 : 0);
        const fH = `${anioH}-${String(mesNumH).padStart(2, "0")}-${String(diaH).padStart(2, "0")}`;
        // La fecha armada tiene que existir: el 30 de
        // febrero no es un día sin trabajo, es un día que
        // no hay, y se declara como tal.
        const chkH = new Date(Date.UTC(anioH, mesNumH - 1, diaH));
        if (chkH.getUTCDate() !== diaH || chkH.getUTCMonth() !== mesNumH - 1) {
          return { familia: "desconocido", texto: es
            ? `Esa fecha no existe: ${MESES_ES[mesNumH - 1]} de ${anioH} no tiene un día ${diaH}.`
            : `That date does not exist: ${MESES_EN[mesNumH - 1]} ${anioH} has no day ${diaH}.`, ejemplos: EJEMPLOS.slice(0, 4) };
        }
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
  // Un mes futuro no tiene cobrado ni hecho: preguntado el
  // dinero de un mes que no ha llegado, se declara en vez de
  // servir la cifra de este mes (L10). El mes nombrado se
  // resuelve a su pasada MÁS CERCANA: diciembre preguntado
  // en noviembre es el que viene (un mes adelante contra
  // once atrás: lo declara esta puerta, caso quemado
  // L10-14), y diciembre preguntado en enero es el que
  // acaba de pasar (un mes atrás contra once adelante: lo
  // responde mesRelativo). A igual distancia manda el
  // pasado, que es el tiempo de la pregunta.
  {
    const mesTokF = toks.find((t) => MES_TOK[t] !== undefined);
    const esteMF = Number(L.hoy.slice(5, 7)) - 1;
    const dFutF = mesTokF ? (MES_TOK[mesTokF] - esteMF + 12) % 12 : 0;
    const dPasF = mesTokF ? (esteMF - MES_TOK[mesTokF] + 12) % 12 : 0;
    if (mesTokF && (anyGate(toks, GATES.cobrado) || anyGate(toks, GATES.hecho)) &&
        dFutF !== 0 && dFutF < dPasF) {
      const mesF = es ? MESES_ES[MES_TOK[mesTokF]] : MESES_EN[MES_TOK[mesTokF]];
      return { familia: "desconocido", texto: es
        ? `Todavía no llega ${mesF}: no hay cuentas de un mes que no ha pasado.`
        : `${mesF} has not come yet: there are no figures for a month that has not happened.`, ejemplos: EJEMPLOS.slice(0, 4) };
    }
  }
  // El trabajo de otra casa (el vecino, otro jardinero) no es
  // de este libro: se declara antes de que una familia lo
  // responda con cifras propias (L11).
  if (toks.includes("vecino") || toks.includes("vecina") || toks.includes("neighbor") || toks.includes("neighbour")) {
    return { familia: "desconocido", texto: es
      ? "Ese trabajo no es de tu libro: yo llevo el trabajo y los clientes de tu negocio, no los de otra casa."
      : "That work is not from your book: I carry your business's work and clients, not another house's.", ejemplos: EJEMPLOS.slice(0, 4) };
  }
  // Quién NO vino no es una lista del libro: lleva los
  // trabajos hechos y los anotados, no las ausencias. Sin
  // esta declaración, la agenda de la semana se servía
  // como si fuera la respuesta, y el inglés «come in» del
  // dinero se robaba la pregunta.
  if ((toks.includes("quien") || toks.includes("quienes") || toks.includes("who")) &&
      (hasPhrase(toks, "no vino") || hasPhrase(toks, "no vinieron") || hasPhrase(toks, "didn t come") || hasPhrase(toks, "did not come") || hasPhrase(toks, "didn t show") || hasPhrase(toks, "no se presento") || hasPhrase(toks, "no se presentaron"))) {
    return { familia: "desconocido", texto: es
      ? "Eso no lo llevo: el libro trae los trabajos hechos y los anotados, no quién faltó o no se presentó."
      : "That I do not keep: the book carries the jobs done and the ones noted, not who missed or did not show up.", ejemplos: EJEMPLOS.slice(0, 4) };
  }
  // Lo que NO se hizo tampoco se lleva: responder con lo
  // hecho a «¿qué no hice?» sería contestar otra pregunta.
  if ((hasPhrase(toks, "no hice") || hasPhrase(toks, "no he hecho") || hasPhrase(toks, "didn t do") || hasPhrase(toks, "did not do") || hasPhrase(toks, "didn t i do") || hasPhrase(toks, "haven t done")) &&
      !toks.includes("pago") && !toks.includes("pagos") && !toks.includes("hoy") && !toks.includes("today")) {
    return { familia: "desconocido", texto: es
      ? "Lo que no hiciste no lo llevo: el libro trae el trabajo hecho, no el que quedó sin hacer."
      : "What you did not do is not something I keep: the book carries the work done, not the work left undone.", ejemplos: EJEMPLOS.slice(0, 4) };
  }
  // Las clases de trabajo que el libro no parte (podas,
  // fertilización, mulch…) se declaran con las que sí lleva:
  // servir el hecho entero por una clase ajena sería inventar
  // su parte (L11).
  if ((toks.includes("poda") || toks.includes("podas") || toks.includes("pruning") || toks.includes("mulch") || toks.includes("fertilizacion") || toks.includes("fertilization") || toks.includes("fertilizing") || toks.includes("limpieza") || toks.includes("cleanup") || toks.includes("siembra") || toks.includes("planting") || toks.includes("hojas") || toks.includes("leaves") || toks.includes("nieve") || toks.includes("snow") || toks.includes("arbustos") || toks.includes("hedges")) &&
      (toks.includes("cuanto") || toks.includes("cuanta") || toks.includes("cuantos") || hasPhrase(toks, "how much") || hasPhrase(toks, "how many"))) {
    return { familia: "desconocido", texto: es
      ? "Esa clase de trabajo no la llevo: el libro parte lo hecho en cortes, trabajos únicos y extras, y no anota esa clase por separado."
      : "That class of work is not one I keep: the book splits work done into cuts, one-time jobs and extras, and does not note that class apart.", ejemplos: EJEMPLOS.slice(0, 4) };
  }
  // El conteo de lo AGENDADO se pregunta antes que el de
  // lo hecho: «¿cuántos cortes tengo agendados?» nombra el
  // futuro anotado, y el brazo de clases lo robaba con el
  // conteo de los hechos del mes («se hicieron 16» no es
  // respuesta a cuántos vienen).
  if ((toks.includes("agendados") || toks.includes("agendado") || toks.includes("agendadas") || toks.includes("booked") || toks.includes("scheduled")) &&
      (toks.includes("cuantos") || toks.includes("cuantas") || hasPhrase(toks, "how many")) &&
      // Con un día nombrado, el conteo es el de ese
      // día, no el de los 14 días (cacerías 3AT/3AU).
      !toks.includes("hoy") && !toks.includes("today") && !toks.includes("manana") && !toks.includes("tomorrow") && !toks.some((t) => DIA_TOK[t] !== undefined)) return respAgendados(L, lang);
  // L11 · clases: el hecho partido por clase (cortes, único)
  // en su ventana sale de la lista de hechos.
  {
    // El conteo de únicos como clase de clientes
    // (cacería 3AQ) no es esta puerta: sin palabra de
    // trabajo ni de mes, «únicos» nombra a los
    // clientes de una vez, y su conteo vive en el
    // censo por clase.
    const conteoUnicosCliente = (toks.includes("unico") || toks.includes("unicos")) &&
      (toks.includes("conteo") || toks.includes("cuenta")) &&
      !toks.includes("hice") && !toks.includes("trabajos") && !toks.includes("trabajo") && !toks.includes("mes") && !toks.includes("month") && !toks.includes("jobs");
    // El conteo puesto de hoy (cacería 3AT) tampoco
    // es esta puerta: «¿cuántos cortes tengo hoy?»
    // cuenta lo agendado del día, no lo hecho del
    // mes; su lectura vive en la agenda de hoy.
    const conteoPuestoHoy = (toks.includes("hoy") || toks.includes("today") || toks.includes("manana") || toks.includes("tomorrow") || toks.some((t) => DIA_TOK[t] !== undefined)) &&
      (toks.includes("cuantos") || toks.includes("cuantas") || toks.includes("conteo") || toks.includes("cuenta") || hasPhrase(toks, "how many")) &&
      (toks.includes("tengo") || toks.includes("hay") || toks.includes("have") || ((toks.includes("conteo") || toks.includes("cuenta")) && toks.includes("cortes"))) &&
      !toks.includes("hice") && !toks.includes("hiciste") && !toks.includes("hizo") && !toks.includes("done") && !toks.includes("made");
    const rC = (conteoUnicosCliente || conteoPuestoHoy) ? null : respClaseHecho(L, lang, toks);
    if (rC) return rC;
  }
  // El libro lleva dólares: preguntado el dinero en otra
  // moneda, se declara en vez de servir la cifra en dólares.
  if ((toks.includes("euros") || toks.includes("euro") || toks.includes("pesos") || toks.includes("peso") || toks.includes("cordobas") || toks.includes("pounds") || toks.includes("pound") || toks.includes("libras") || toks.includes("yen")) &&
      (anyGate(toks, GATES.cobrado) || anyGate(toks, GATES.hecho) || anyGate(toks, GATES.deuda) || toks.includes("pago") || toks.includes("pagaron") || toks.includes("paid") || toks.includes("debe") || toks.includes("owe"))) {
    return { familia: "desconocido", texto: es
      ? "Tu libro lleva dólares: no anota pagos ni deudas en otra moneda, y no convierto la cifra."
      : "Your book runs in dollars: it notes no payments or debts in another currency, and I do not convert the figure.", ejemplos: EJEMPLOS.slice(0, 4) };
  }
  // El medio de pago no se guarda: el libro anota cuánto entró
  // y cuándo, no con qué. Se declara con su texto, no con el
  // desconocido genérico (L10).
  if ((toks.includes("tarjeta") || toks.includes("card") || toks.includes("efectivo") || toks.includes("cash") || toks.includes("zelle") || toks.includes("venmo") || toks.includes("cheque") || toks.includes("check") || toks.includes("transferencia") || toks.includes("transfer")) &&
      (toks.includes("pago") || toks.includes("pagos") || toks.includes("pagaron") || toks.includes("pagado") || toks.includes("paid") || toks.includes("pay") || toks.includes("payment") || toks.includes("payments"))) {
    return { familia: "desconocido", texto: es
      ? "El libro no guarda el medio de pago: anota cuánto entró y cuándo, no si fue tarjeta, efectivo o transferencia."
      : "The book does not keep the payment method: it notes how much came in and when, not whether it was card, cash or a transfer.", ejemplos: EJEMPLOS.slice(0, 4) };
  }
  // L10 · pagos: el detalle de los pagos (el pago suelto
  // extremo, las veces, los días, el primero) sale de la lista.
  {
    const rP = respPagosDetalle(L, lang, toks);
    if (rP) return rP;
  }
  // LA REGLA DE TIEMPO: el día suelto, el mes pasado y la semana
  // antepasada se resuelven contra el hoy verdadero antes de
  // declarar ventana ajena (respTiempoRelativo).
  if (anyGate(toks, GATES.cobrado) || anyGate(toks, GATES.hecho) || anyGate(toks, GATES.tramos) ||
      toks.includes("ayer") || toks.includes("yesterday") || toks.includes("antier") || toks.includes("anteayer") ||
      hasPhrase(toks, "mes pasado") || hasPhrase(toks, "last month") || toks.includes("antepasada") || toks.includes("antepasado") ||
      toks.includes("prepaid") || toks.includes("adelantado") ||
      // Los que vinieron en un mes (cacería 3AO): sin
      // verbo de cuenta, la llamada también se abre
      // para esa forma, cercada como en su función.
      ((toks.includes("quien") || toks.includes("quienes") || toks.includes("who")) &&
        !hasPhrase(toks, "mas trabajo") && !hasPhrase(toks, "most work") && !hasPhrase(toks, "more work") &&
        !toks.includes("pago") && !toks.includes("pagaron") && !toks.includes("paid") && !toks.includes("propina") && !toks.includes("propinas") && !toks.includes("tip") && !toks.includes("tips") &&
        !toks.includes("debe") && !toks.includes("deben") && !toks.includes("owe") && !toks.includes("owes") && !toks.includes("owed") && !toks.includes("owing") &&
        !toks.includes("vendra") && !toks.includes("vendran") && !toks.includes("viene") && !toks.includes("vienen") && !toks.includes("comes") && !toks.includes("come") && !toks.includes("agendado") && !toks.includes("booked") && !toks.includes("tiene") && !toks.includes("tienen") &&
        (toks.includes("vinieron") || toks.includes("pasaron") || toks.includes("atendi") || toks.includes("atendidos") || toks.includes("came") || toks.includes("vino") ||
          toks.some((t) => MES_TOK[t] !== undefined) || hasPhrase(toks, "mes pasado") || hasPhrase(toks, "last month")))) {
    const rT = respTiempoRelativo(L, lang, toks);
    if (rT) return rT;
  }
  // Las ventanas que ni con la Regla de tiempo la lectura trae se
  // declaran, nunca se sustituyen por otra: el año pasado no tiene
  // cifra propia en la lectura, y responder con la de este año
  // sería inventar.
  const diaSuelto = ["lunes", "martes", "miercoles", "jueves", "viernes", "sabado", "domingo", "monday", "tuesday", "wednesday", "thursday", "friday", "saturday", "sunday"]
    .some((d) => { const i = toks.indexOf(d); return i > 0 && ["el", "este", "on", "this"].includes(toks[i - 1]); }) &&
    !toks.some((t) => ["hoy", "semana", "mes", "ano", "pasada", "pasado", "today", "week", "month", "year"].includes(t));
  const ventanaAjena =
    hasPhrase(toks, "ano pasado") || hasPhrase(toks, "el pasado") ||
    hasPhrase(toks, "last year") ||
    hasPhrase(toks, "primera semana") || hasPhrase(toks, "segunda semana") || hasPhrase(toks, "tercera semana") || hasPhrase(toks, "cuarta semana") ||
    hasPhrase(toks, "first week") || hasPhrase(toks, "second week") || hasPhrase(toks, "third week") || hasPhrase(toks, "fourth week") ||
    hasPhrase(toks, "fin de semana") || toks.includes("weekend") ||
    mesNombrado(L, toks) === "otro" || diaSuelto;
  if (ventanaAjena && (anyGate(toks, GATES.cobrado) || anyGate(toks, GATES.hecho) || anyGate(toks, GATES.tramos)) &&
      !toks.includes("hueco") && !toks.includes("huecos") && !toks.includes("espacio") && !toks.includes("room") && !toks.includes("opening")) {
    return {
      familia: "desconocido",
      texto: es
        ? "Esa ventana no la llevo suelta en la lectura: te puedo decir hoy, ayer y los días que las listas alcanzan, esta semana, la pasada y la antepasada, este mes, el mes pasado y este año, cada una con su cifra. La de otra ventana no te la doy como si fuera esa."
        : "I do not carry that window on its own in the reading: I can tell you today, yesterday and the days the lists reach, this week, last week and the week before last, this month, last month and this year, each with its own figure. I will not hand you a different window's figure as if it were that one.",
      ejemplos: EJEMPLOS.slice(0, 4),
    };
  }
  // El «qué pasaría si» no está en el libro: las consecuencias de
  // lo que no ha pasado no se inventan ni se sustituyen por la
  // agenda del día (sellado de L08).
  if (hasPhrase(toks, "que pasara si") || hasPhrase(toks, "que pasa si") || hasPhrase(toks, "que pasaria si") || hasPhrase(toks, "what will happen if") || hasPhrase(toks, "what happens if") || hasPhrase(toks, "what would happen if") || hasPhrase(toks, "what if")) {
    return { familia: "desconocido", texto: es
      ? "Eso no lo sé desde el libro: las consecuencias de lo que no ha pasado no están escritas. El libro trae lo anotado y lo hecho, no lo que pasaría."
      : "That one I cannot answer from the book: the consequences of what has not happened are not written. The book holds what is noted and what is done, not what would happen.", ejemplos: EJEMPLOS.slice(0, 4) };
  }
  // L08 · semana: la semana como unidad (progreso, serie,
  // promedios, rachas, carga) se resuelve antes de las puertas de
  // dinero, que oyen «semana» y sirven su ventana por defecto.
  const rSemana = respSemana(L, lang, toks);
  if (rSemana) return rSemana;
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
  // La cuenta de un año con nombre no es una ventana
  // del libro (los totales van por semana y por mes):
  // sin esta declaración, la pregunta caía en lo
  // cobrado de la semana.
  if (toks.some((t) => /^\d{4}$/.test(t) && t !== L.hoy.slice(0, 4) && Number(t) >= 1950 && Number(t) <= 2099 && !cifrasConSigno.has(t)) &&
      (anyGate(toks, GATES.cobrado) || anyGate(toks, GATES.hecho) || anyGate(toks, GATES.deuda))) {
    return {
      familia: "desconocido",
      texto: es
        ? "La cuenta de un año con nombre no la llevo: lo cobrado, lo hecho y la deuda van por semana y por mes, y las listas llegan hasta donde llegan."
        : "I do not keep the account of a named year: collected, done and debt go by week and by month, and the lists reach as far as they reach.",
      ejemplos: EJEMPLOS.slice(0, 4),
    };
  }
  // Los días que faltan para que termine el año no son
  // un dato del libro: la palabra «faltan» se lo llevaba
  // al censo de datos que faltan en las fichas.
  if ((toks.includes("ano") || toks.includes("year")) &&
      (toks.includes("termina") || toks.includes("termine") || toks.includes("terminar") || toks.includes("ends") || toks.includes("end")) &&
      (toks.includes("faltan") || toks.includes("falta") || toks.includes("quedan") || toks.includes("left"))) {
    return {
      familia: "desconocido",
      texto: es
        ? "Eso no lo cuento: el libro lleva clientes, trabajos y pagos, no la cuenta de días del año."
        : "I do not count that: the book carries clients, jobs and payments, not the day count of the year.",
      ejemplos: EJEMPLOS.slice(0, 4),
    };
  }
  if ((anyGate(toks, GATES.cobrado) || anyGate(toks, GATES.hecho) || toks.includes("cobro") || toks.includes("cobras") || toks.includes("cobra") || toks.includes("cobrar")) &&
      (hasPhrase(toks, "en la manana") || hasPhrase(toks, "por la manana") || hasPhrase(toks, "en la tarde") ||
        hasPhrase(toks, "in the morning") || hasPhrase(toks, "in the afternoon") ||
        ((hasPhrase(toks, "que dia") || hasPhrase(toks, "which day") || hasPhrase(toks, "what day")) &&
          (toks.includes("mas") || toks.includes("most")) && !toks.includes("trabajo") && !toks.includes("trabajos") && !toks.includes("work") && !toks.includes("jobs")))) {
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
        hasPhrase(toks, "ano pasado") || hasPhrase(toks, "last year") || toks.includes("era") ||
        (toks.includes("before") && (toks.includes("charge") || toks.includes("charged") || toks.includes("charging"))))) {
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
  // trabajos, no su duración sumada. Preguntado el dinero puesto
  // («how much is booked for today?»), la lectura es la suma de
  // la agenda, no esta frontera (cacería 3AT).
  if ((toks.includes("ocupado") || toks.includes("booked") || toks.includes("busy")) && (toks.includes("hoy") || toks.includes("today")) &&
      !(((toks.includes("cuanto") || hasPhrase(toks, "how much")) && !toks.includes("horas") && !toks.includes("hours") && !toks.includes("tiempo") && !toks.includes("time") && !toks.includes("ocupado") && !toks.includes("busy")))) {
    return {
      familia: "desconocido",
      texto: es
        ? "Eso no lo sé: el día trae los trabajos de hoy, no las horas que ocupan sumadas."
        : "That I do not know: the day carries today's jobs, not the hours they take added up.",
      ejemplos: EJEMPLOS.slice(0, 4),
    };
  }
  // Si hoy debo llamar a alguien es consejo de acción, no cifra.
  // Con «primero» es la pregunta de acción, que tiene su
  // puerta en el orden de cobro (cacería 3, clase 4).
  if ((toks.includes("llamar") || toks.includes("call")) && (toks.includes("debo") || toks.includes("deberia") || toks.includes("should") || hasPhrase(toks, "tengo que")) && !toks.includes("primero") && !toks.includes("first")) {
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
  if (toks.includes("weather") || toks.includes("clima") || hasPhrase(toks, "que tiempo hara") || hasPhrase(toks, "tiempo hara") || hasPhrase(toks, "tiempo va a hacer") || hasPhrase(toks, "que tiempo va a hacer") || toks.includes("llovera") || toks.includes("llover") || toks.includes("lluvia") || toks.includes("rain") || toks.includes("nevar") || toks.includes("nevara") || toks.includes("nieve") || toks.includes("snow") || toks.includes("snowing") || toks.includes("nevada")) {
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
  if (toks.includes("lejos") || toks.includes("cerca") || toks.includes("closest") || toks.includes("nearest") || (toks.includes("far") && (toks.includes("today") || toks.includes("hoy") || toks.includes("job") || toks.includes("trabajo")))) {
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
  // responde con el total de otra ventana. El rato suelto («hace
  // una hora», «hace quince minutos») es la misma frontera.
  if ((((hasPhrase(toks, "esta manana") || hasPhrase(toks, "this morning") || hasPhrase(toks, "por la manana") || hasPhrase(toks, "in the morning") || hasPhrase(toks, "esta tarde") || hasPhrase(toks, "this afternoon")) ||
      ((toks.includes("temprano") || toks.includes("early")) && (toks.includes("hice") || toks.includes("trabaje") || toks.includes("did") || toks.includes("done") || toks.includes("worked")))) ||
      (((toks.includes("hace") && (toks.includes("hora") || toks.includes("horas") || toks.includes("minuto") || toks.includes("minutos") || toks.includes("momento") || toks.includes("rato"))) ||
        ((toks.includes("hour") || toks.includes("hours") || toks.includes("minute") || toks.includes("minutes")) && toks.includes("ago"))) &&
        (anyGate(toks, GATES.cobrado) || anyGate(toks, GATES.hecho)))) &&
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
    if (((hasPhrase(toks, "trabajos unicos") || hasPhrase(toks, "trabajo unico") || hasPhrase(toks, "one-time") || hasPhrase(toks, "one time")) &&
        !hasPhrase(toks, "por el trabajo unico") && !hasPhrase(toks, "por el unico") && !hasPhrase(toks, "for the one-time") && !hasPhrase(toks, "for the one time")) ||
        ((toks.includes("cortes") || toks.includes("cuts")) && (toks.includes("por") || toks.includes("for")) &&
         (toks.includes("cobre") || toks.includes("cobrado") || toks.includes("collected") || toks.includes("collect") || toks.includes("got")))) {
      return {
        familia: "desconocido",
        texto: es
          ? "Lo cobrado no se reparte por clase de trabajo: los pagos llevan monto y fecha, no si pagaron un corte o un trabajo único. Lo hecho sí se reparte por clase; lo cobrado, no."
          : "Collections are not split by kind of job: payments carry amount and date, not whether they paid for a cut or a one-time job. Work done is split by kind; collections are not.",
        ejemplos: EJEMPLOS.slice(0, 4),
      };
    }
    if ((hasPhrase(toks, "me pagaron todos") || hasPhrase(toks, "pagaron todos") || hasPhrase(toks, "did everyone") || hasPhrase(toks, "has everyone paid") || hasPhrase(toks, "everyone paid")) &&
        !hasPhrase(toks, "if everyone") && !hasPhrase(toks, "si todos") && !hasPhrase(toks, "if they all")) {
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
  // El nacimiento de ayer no es la deuda de otra
  // fecha: «¿quién me debe de ayer?» pregunta quién
  // empezó a deber ayer, y su fecha sí está en el
  // libro (cacería 3V). La cerca guarda su lectura
  // solo sin esa forma: con el «de» de origen y sin
  // el pasado «debía».
  const idxAyerF = toks.indexOf("ayer") >= 0 ? toks.indexOf("ayer") : toks.indexOf("yesterday");
  const nacimientoAyer = idxAyerF > 0 && (toks[idxAyerF - 1] === "de" || toks[idxAyerF - 1] === "from") && !toks.includes("debia") && !toks.includes("debian") && !toks.includes("owed");
  const deudaPasada =
    !nacimientoAyer &&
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
    ((toks.includes("contra") || toks.includes("against")) && (toks.includes("semana") || toks.includes("week") || toks.includes("mes") || toks.includes("month"))) ||
    hasPhrase(toks, "de una semana a la otra") || hasPhrase(toks, "from one week to the other") ||
    ((toks.includes("cayo") || toks.includes("fall") || toks.includes("fell")) && (toks.includes("semana") || toks.includes("week")));
  const esTramo = formaComparacion &&
    (anyGate(toks, GATES.cobrado) || anyGate(toks, GATES.hecho) ||
      (anyGate(toks, WINDOWS.semanaPasada) && anyGate(toks, WINDOWS.estaSemana)) ||
      anyGate(toks, WINDOWS.semanaPasada) || toks.includes("pasada") ||
      ((toks.includes("contra") || toks.includes("against")) && (toks.includes("semana") || toks.includes("week") || toks.includes("mes") || toks.includes("month"))) ||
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
  // El conteo de clase con «ser» («¿cuántos de mis clientes son
  // regulares?») es un censo sobre el libro entero, no el ranking
  // de los fieles ni su lista.
  if ((toks.includes("cuantos") || toks.includes("cuantas") || hasPhrase(toks, "how many")) &&
      ((toks.includes("regulares") && toks.includes("son")) || (toks.includes("regulars") && toks.includes("are")))) return respConteo(L, lang, toks);
  // El conteo por estado sin la palabra «clientes» («¿cuántos
  // vetados tengo?») es el mismo censo: el brazo de conteo ya
  // parte por estado; lo que no puede pasar es que la deuda
  // pierda una pregunta de dinero contra este atajo.
  if ((toks.includes("cuantos") || toks.includes("cuantas") || hasPhrase(toks, "how many")) &&
      !toks.includes("debe") && !toks.includes("deben") && !toks.includes("owe") && !toks.includes("owes") && !toks.includes("saldo") && !toks.includes("balance") &&
      (toks.includes("vetados") || toks.includes("vetado") || toks.includes("vetadas") || toks.includes("archivados") || toks.includes("archivado") || toks.includes("archivadas") || toks.includes("archivada") || toks.includes("pausados") || toks.includes("pausado") || toks.includes("pausadas") || toks.includes("pausada") || toks.includes("blacklisted") || toks.includes("archived") || toks.includes("paused") || hasPhrase(toks, "lista negra") || hasPhrase(toks, "black list"))) return respConteo(L, lang, toks);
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
  // «¿Cuánto más cobré esta semana que la pasada?»: la
  // diferencia sola. La cifra de esta semana no se nombra porque
  // es también la de lo hecho la pasada, y mezclarla confunde
  // las dos cuentas.
  if ((toks.includes("cuanto") || hasPhrase(toks, "how much")) && (toks.includes("mas") || toks.includes("more")) &&
      (toks.includes("cobre") || toks.includes("cobro") || toks.includes("collect") || toks.includes("collected")) &&
      (hasPhrase(toks, "esta semana") || hasPhrase(toks, "this week")) && (toks.includes("pasada") || hasPhrase(toks, "last week"))) {
    const serie = L.cifras.weekSeries;
    const esta = serie[serie.length - 1]?.collected ?? L.totales.collectedWeek;
    const pasada = serie[serie.length - 2]?.collected ?? 0;
    const dif = r2(esta - pasada);
    return {
      familia: "tramos",
      texto: dif >= 0
        ? (es ? `Esta semana cobraste ${usd(dif)} más que la pasada.` : `You collected ${usd(dif)} more this week than last week.`)
        : (es ? `Esta semana cobraste ${usd(-dif)} menos que la pasada.` : `You collected ${usd(-dif)} less this week than last week.`),
    };
  }
  // Comparada la semana con el mes en curso («¿cobré más
  // esta semana o en lo que va del mes?»), la respuesta es
  // de tramos y trae las dos cifras de la cuenta pedida.
  // Va antes que el frente a frente de cuentas del mes,
  // cuyo «did» auxiliar se llevaba la forma inglesa.
  if ((toks.includes("semana") || toks.includes("week")) && (toks.includes("mes") || toks.includes("month")) &&
      (toks.includes("mas") || toks.includes("more")) && (anyGate(toks, GATES.cobrado) || anyGate(toks, GATES.hecho))) {
    const esC = anyGate(toks, GATES.cobrado);
    const vS = esC ? L.totales.collectedWeek : L.totales.completedWeek;
    const vM = esC ? L.totales.collectedMonth : L.totales.completedMonth;
    return { familia: "tramos", texto: es
      ? `${esC ? "Cobrado" : "Trabajo hecho"}: ${usd(vM)} en lo que va del mes contra ${usd(vS)} esta semana. El mes lleva más, y dentro de él va esta semana.`
      : `${esC ? "Collected" : "Work completed"}: ${usd(vM)} so far this month against ${usd(vS)} this week. The month carries more, and this week goes inside it.` };
  }
  // «¿Qué es mayor este mes, lo cobrado o lo hecho?»: las dos
  // cuentas del mes frente a frente, cada una con su nombre.
  if ((toks.includes("mayor") || toks.includes("bigger") || toks.includes("mas") || toks.includes("more")) &&
      (toks.includes("cobrado") || toks.includes("cobre") || toks.includes("collected") || toks.includes("collect")) &&
      (toks.includes("hecho") || toks.includes("hice") || toks.includes("did") || toks.includes("done")) &&
      (hasPhrase(toks, "este mes") || hasPhrase(toks, "this month") || toks.includes("mes") || toks.includes("month"))) {
    const hechoM = L.totales.completedMonth;
    const cobradoM = L.totales.collectedMonth;
    return {
      familia: "tramos",
      texto: hechoM >= cobradoM
        ? (es ? `Este mes es mayor lo hecho: ${usd(hechoM)} de trabajo hecho contra ${usd(cobradoM)} cobrado. Son dos cuentas distintas: hecho no es cobrado.` : `This month the bigger one is the work done: ${usd(hechoM)} done against ${usd(cobradoM)} collected. They are two different counts: done is not collected.`)
        : (es ? `Este mes es mayor lo cobrado: ${usd(cobradoM)} cobrado contra ${usd(hechoM)} de trabajo hecho. Son dos cuentas distintas: cobrado no es hecho.` : `This month the bigger one is the collected: ${usd(cobradoM)} collected against ${usd(hechoM)} of work done. They are two different counts: collected is not done.`),
    };
  }
  // «¿Puedes comparar semanas?» pide la comparación misma: es la
  // forma de tramos aunque no nombre las dos ventanas.
  if ((toks.includes("comparar") || toks.includes("compare") || toks.includes("compares") || toks.includes("comparas")) &&
      (toks.includes("semanas") || toks.includes("semana") || toks.includes("weeks") || toks.includes("week") || toks.includes("meses") || toks.includes("mes") || toks.includes("months") || toks.includes("month"))) return respTramos(L, lang, toks);
  if (esTramo) return respTramos(L, lang, toks);
  // Los días para el cumpleaños del dueño no se cuentan: su
  // fecha no está en el libro, y «faltan» no es la familia de lo
  // que falta en las fichas.
  if ((toks.includes("cumpleanos") || toks.includes("birthday")) && (toks.includes("faltan") || toks.includes("quedan") || toks.includes("until") || toks.includes("faltan"))) {
    return { familia: "desconocido", texto: lang === "es" ? "El libro no guarda tu cumpleaños: no tengo la fecha para contar los días que faltan." : "The book does not keep your birthday: I have no date to count the days from.", ejemplos: EJEMPLOS.slice(0, 4) };
  }
  // El calendario desde hoy («¿cuántos días faltan para…?»).
  const rCal = respCalendario(L, lang, toks);
  if (rCal) return rCal;
  // El conteo de cortes ANOTADOS en un mes nombrado es
  // de la agenda: va antes de las listas por rango, que
  // lo leían como trabajo ya hecho.
  if ((toks.includes("cuantos") || toks.includes("cuantas") || hasPhrase(toks, "how many")) &&
      (toks.includes("cortes") || toks.includes("cuts")) &&
      toks.some((t) => MES_TOK[t] !== undefined) &&
      (toks.includes("tengo") || toks.includes("hay") || toks.includes("have")) &&
      !toks.includes("hice") && !toks.includes("hicieron") && !toks.includes("did")) {
    const rAg8 = respAgenda(L, lang, toks);
    if (rAg8) return rAg8;
  }
  // Los pagos de una fecha exacta y los trabajos de un rango de
  // fechas: dos listas que salen de la lectura tal como viene.
  const rPF = respPagosFecha(L, lang, toks);
  if (rPF) return rPF;
  const rHR = respHechosRango(L, lang, toks);
  if (rHR) return rHR;
  // «¿Qué se hizo la semana pasada?» pregunta lo hecho de la
  // ventana, sin cuánto: va a hecho con su ventana.
  if ((hasPhrase(toks, "que se hizo") || hasPhrase(toks, "que hice") || hasPhrase(toks, "what was done") || hasPhrase(toks, "what did i do") || hasPhrase(toks, "what got done") || hasPhrase(toks, "que dice el asesor") || hasPhrase(toks, "what does the advisor say")) &&
      (toks.includes("semana") || toks.includes("week") || toks.includes("mes") || toks.includes("month") || toks.includes("hoy") || toks.includes("today") || toks.includes("ayer") || toks.includes("yesterday") || toks.includes("ano") || toks.includes("year"))) {
    return respHecho(L, lang, toks);
  }
  // El tiempo que hará es pronóstico: lo declara la guarda del
  // clima más abajo, como desconocido (así lo fijan el examen
  // fundador y el banco de frontera de la Regla).
  // Los superlativos de la cartera (el ritmo extremo, el mensual
  // extremo, las veces del mes, lo pagado en total).
  const rSup = respSuperlativo(L, lang, toks);
  if (rSup) return rSup;
  // Los conjuntos («¿qué clientes cumplen dos filtros a la vez?»):
  // la composición manda sobre la familia de un solo filtro.
  if (hasPhrase(toks, "que clientes") || hasPhrase(toks, "which clients") || hasPhrase(toks, "what clients")) {
    const rConj = respConjuntos(L, lang, toks);
    if (rConj) return rConj;
  }
  // El conteo de los que nunca pagaron es un censo, no la lista de
  // la deuda: cuenta los tres estados (activo, archivada, vetado).
  // La forma con «deben» sí es de la deuda y no entra aquí.
  if ((toks.includes("cuantos") || toks.includes("cuantas") || hasPhrase(toks, "how many")) &&
      !toks.includes("deben") && !toks.includes("debe") && !toks.includes("owe") && !toks.includes("owes") &&
      ((toks.includes("nunca") && (toks.includes("pagado") || toks.includes("pagaron") || toks.includes("pago"))) || hasPhrase(toks, "never paid") || hasPhrase(toks, "never pay"))) return respConteo(L, lang, toks);
  // L09 · saldos: las formas del saldo que la puerta de deuda no
  // oye (el saldo más viejo, los apartados, la suma de los más
  // grandes, el total si todos pagaran) van a respDeuda por su
  // nombre, sin ensanchar la puerta para las demás familias.
  if (((toks.includes("saldo") || toks.includes("saldos") || toks.includes("balance") || toks.includes("balances")) &&
        (toks.includes("viejo") || toks.includes("vieja") || toks.includes("oldest") || toks.includes("apartados") || toks.includes("apartadas") || toks.includes("written") || hasPhrase(toks, "set aside") || hasPhrase(toks, "written off") ||
         ((toks.includes("quien") || toks.includes("who") || toks.includes("tiene") || toks.includes("has")) && (toks.includes("grande") || toks.includes("biggest") || toks.includes("mayor"))) ||
         ((toks.includes("suman") || toks.includes("suma") || toks.includes("sum") || hasPhrase(toks, "add up")) && (toks.includes("grandes") || toks.includes("biggest") || toks.includes("largest") || toks.includes("mayores"))))) ||
      ((hasPhrase(toks, "si todos") || hasPhrase(toks, "if everyone") || hasPhrase(toks, "if they all") || hasPhrase(toks, "si me pagaran")) && (toks.includes("pagaran") || toks.includes("paid")) &&
        !toks.includes("adelantarian") && !toks.includes("adelantaran") && !toks.includes("adelantado") && !toks.includes("adelanto") && !toks.includes("ahead") && !hasPhrase(toks, "pagaran antes") && !hasPhrase(toks, "paid ahead") && !hasPhrase(toks, "paid early")) ||
      ((toks.includes("gobierno") || toks.includes("government") || toks.includes("banco") || toks.includes("bank") || toks.includes("condado") || toks.includes("county")) && anyGate(toks, GATES.deuda)) ||
      ((toks.includes("competencia") || toks.includes("competition") || toks.includes("competitors")) && (toks.includes("saldo") || toks.includes("saldos") || toks.includes("balance") || toks.includes("balances")) && !toks.includes("precio") && !toks.includes("price") && !toks.includes("cobra") && !toks.includes("charge"))) {
    if (toks.includes("gobierno") || toks.includes("government") || toks.includes("banco") || toks.includes("bank") || toks.includes("condado") || toks.includes("county") ||
        toks.includes("competencia") || toks.includes("competition") || toks.includes("competitors")) {
      return { familia: "desconocido", texto: es
        ? "Ese saldo no es de tu libro: yo llevo los saldos de tus clientes, no los de otra gente ni los de otra casa."
        : "That balance is not from your book: I carry your clients' balances, not other people's or another house's.", ejemplos: EJEMPLOS.slice(0, 4) };
    }
    return respDeuda(L, lang, toks);
  }
  // La pregunta de acción (cacería 2, clase 3) se cerca
  // antes de las familias de conteo: pedir un orden de
  // cobro no es pedir el total de la deuda, y «cobro
  // primero» no es lo cobrado de la semana.
  if ((toks.includes("primero") || toks.includes("first")) &&
      (toks.includes("cobro") || toks.includes("cobre") || toks.includes("cobrar") || toks.includes("collect") || toks.includes("llamo") || toks.includes("llamar") || toks.includes("call")) &&
      !hasPhrase(toks, "call me")) return respPrioridad(L, lang, toks);
  // La urgencia y el empezar son la misma pregunta de
  // acción con otras palabras (cacería 3, clase 4): el
  // orden es el de la antigüedad, declarado.
  if ((toks.includes("urge") || toks.includes("urgen") || toks.includes("urgente") || toks.includes("urgentes") || toks.includes("urgent") || toks.includes("urges")) &&
      (toks.includes("quien") || toks.includes("who") || toks.includes("mas") || toks.includes("most") || toks.includes("cobrar") || toks.includes("collect") || toks.includes("llamar") || toks.includes("call"))) return respPrioridad(L, lang, toks);
  if ((toks.includes("empiezo") || toks.includes("empezar") || toks.includes("empieza") || toks.includes("start") || toks.includes("begin")) &&
      (toks.includes("cobrar") || toks.includes("cobro") || toks.includes("collect") || toks.includes("llamar") || toks.includes("call"))) return respPrioridad(L, lang, toks);
  if ((toks.includes("llamo") || toks.includes("llamar") || toks.includes("llame") || toks.includes("call") || toks.includes("calling")) &&
      (toks.includes("quien") || toks.includes("quienes") || toks.includes("who")) &&
      !toks.includes("no") && !toks.includes("not") && !hasPhrase(toks, "no puedo") && !hasPhrase(toks, "can t") && !toks.includes("cannot") &&
      !hasPhrase(toks, "call me") && !toks.includes("llamarme") && !(toks.includes("me") && (toks.includes("llama") || toks.includes("llaman")))) return respPrioridad(L, lang, toks);
  if (hasPhrase(toks, "orden de cobro") || hasPhrase(toks, "collection order")) return respPrioridad(L, lang, toks);
  if ((toks.includes("preocupa") || toks.includes("preocupan") || toks.includes("worried") || toks.includes("worries")) &&
      (toks.includes("deudor") || toks.includes("debtor") || toks.includes("cliente") || toks.includes("client") || toks.includes("mas") || toks.includes("most"))) return respPrioridad(L, lang, toks);
  if (((toks.includes("riesgo") || toks.includes("risk") || toks.includes("peligro") || toks.includes("danger")) &&
       (toks.includes("pierda") || toks.includes("pierde") || toks.includes("perder") || toks.includes("perderlo") || toks.includes("perderla") || toks.includes("lose"))) ||
      (hasPhrase(toks, "sin pagar") && (toks.includes("ir") || toks.includes("irse") || toks.includes("vaya") || toks.includes("leave") || toks.includes("go")))) return respRiesgo(L, lang, toks);
  if (hasPhrase(toks, "siempre tarde") || hasPhrase(toks, "always late") || hasPhrase(toks, "paga tarde") || hasPhrase(toks, "pays late")) return respDeuda(L, lang, toks);
  // «¿Al vetado vale la pena insistirle?» pide un juicio
  // que no es del libro: se declara y se dan los hechos
  // de la lista negra (su deuda sigue anotada aparte).
  if ((hasPhrase(toks, "vale la pena") || toks.includes("worth")) &&
      (toks.includes("vetado") || toks.includes("vetados") || toks.includes("vetada") || toks.includes("blacklisted") || hasPhrase(toks, "lista negra") || hasPhrase(toks, "black list"))) {
    const vetDeuda = L.clientes.filter((c) => c.blacklisted && c.balance > 0).sort((a, b) => b.balance - a.balance);
    const totalVet = vetDeuda.reduce((t, c) => t + c.balance, 0);
    return { familia: "riesgo", texto: vetDeuda.length
      ? (es
        ? `Si vale la pena insistir lo decides tú; el libro dice esto: ${vetDeuda.length} ${vetDeuda.length === 1 ? "cliente en lista negra te debe" : "clientes en lista negra te deben"} ${usd(totalVet)} en total, y el que más debe de ellos es ${nombreCorto(vetDeuda[0])}: ${usd(vetDeuda[0].balance)}. La lista marca el servicio, no el cobro: esa deuda sigue anotada.`
        : `Whether it is worth insisting is your call; the book says this: ${vetDeuda.length} blacklisted ${vetDeuda.length === 1 ? "client owes" : "clients owe"} you ${usd(totalVet)} in total, and the one who owes most among them is ${nombreCorto(vetDeuda[0])}: ${usd(vetDeuda[0].balance)}. The list marks the service, not the collection: that debt stays noted.`)
      : (es ? "Ningún cliente en lista negra te debe: no hay deuda de vetados que cobrar." : "No blacklisted client owes you: there is no blacklisted debt to collect.") };
  }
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
  // La suma que entró de los pagos adelantados, nombrados
  // como pagos («entró de pagos adelantados», «came in from
  // advance payments»), es de lo cobrado, no del crédito: la
  // puerta de planes responde el quién, el conteo y el
  // crédito vivo, y esas formas suyas no se tocan — «me
  // pagaron por adelantado», «¿cuántos clientes pagan por
  // adelantado?» y «¿cuántos pagos fueron por adelantado?»
  // son de planes por bancos asentados (cacería 2, clase 4).
  if (!nombrado && (hasPhrase(toks, "pagos adelantados") || hasPhrase(toks, "advance payments")) &&
      (toks.includes("entro") || toks.includes("entraron") || toks.includes("cuanto") || hasPhrase(toks, "how much") || hasPhrase(toks, "came in")) &&
      !toks.includes("quien") && !toks.includes("quienes") && !toks.includes("who")) return respCobrado(L, lang, toks);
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
  // La lista de clientes desnuda («¿qué clientes
  // tengo?») la responde el inventario del libro. Las
  // frases van cercadas por largo: «¿cuáles son mis
  // clientes estrella?» contiene una y es del ranking.
  if (((hasPhrase(toks, "que clientes tengo") && toks.length <= 4) || (hasPhrase(toks, "what clients do i have") && toks.length <= 6) || (hasPhrase(toks, "cuales son mis clientes") && toks.length <= 4) || (hasPhrase(toks, "who are my clients") && toks.length <= 5) || (hasPhrase(toks, "que clientes hay") && toks.length <= 4)) &&
      // Con su clase nombrada (cacería 3AQ), la lista
      // es la de la clase, no el inventario entero.
      !toks.includes("fijos") && !toks.includes("fijo") && !toks.includes("regulares") && !toks.includes("regulars") && !toks.includes("regular")) return respInventario(L, lang);
  // Lo cobrado POR EXTRAS una semana dada es de la familia de
  // extras: su ventana trae ese conteo, no el cobrado entero.
  if (anyGate(toks, GATES.extras) && (hasPhrase(toks, "semana pasada") || hasPhrase(toks, "last week"))) return respExtras(L, lang, toks);
  // «Entró» a secas es puerta de lo cobrado (el dinero que
  // entró), pero «entró a deber» es deuda nacida y «entró
  // como cliente nuevo» es un alta: cada forma va a su
  // familia antes de que la puerta ancha la capture
  // (cacería 2, clase 1). El tramo de tardanza preguntado
  // por su mayor, con o sin verbo de deuda, es de la deuda.
  if (toks.includes("entro") || toks.includes("entraron")) {
    if (toks.includes("deber") || toks.includes("debiendo")) return respDeuda(L, lang, toks);
    if ((toks.includes("cliente") || toks.includes("clientes") || toks.includes("client")) &&
        (toks.includes("nuevo") || toks.includes("nuevos") || toks.includes("nueva") || toks.includes("nuevas") || toks.includes("new"))) { const ra = respAltas(L, lang, toks); if (ra) return ra; }
  }
  if ((toks.includes("viejo") || toks.includes("vieja") || toks.includes("antiguo") || toks.includes("antigua") || toks.includes("oldest")) &&
      (toks.includes("cliente") || toks.includes("client"))) { const ra = respAltas(L, lang, toks); if (ra) return ra; }
  // Las rutas de altas que faltaban (cacería 3, clase
  // 8): el más nuevo, el que entró último y los
  // conteos por cohorte van a respAltas antes de que
  // el «entró» ancho o el censo los capturen.
  if (((toks.includes("nuevo") || toks.includes("nueva")) && (toks.includes("mas") || toks.includes("most"))) || toks.includes("newest")) { const ra = respAltas(L, lang, toks); if (ra) return ra; }
  if ((toks.includes("entro") || toks.includes("entraron")) && (toks.includes("ultimo") || toks.includes("ultima") || toks.includes("last")) && !toks.includes("pago") && !toks.includes("pagos") && !toks.includes("payment") && !toks.includes("payments")) { const ra = respAltas(L, lang, toks); if (ra) return ra; }
  if ((toks.includes("entraron") || toks.includes("entro") || toks.includes("clientes") || toks.includes("clients") || toks.includes("son")) &&
      !toks.includes("cortes") && !toks.includes("corte") && !toks.includes("trabajos") && !toks.includes("pagos") && !toks.includes("extras") &&
      (toks.some((t) => /^(19|20)\d\d$/.test(t)) || hasPhrase(toks, "ano pasado") || hasPhrase(toks, "last year") || hasPhrase(toks, "este ano") || hasPhrase(toks, "this year"))) { const ra = respAltas(L, lang, toks); if (ra) return ra; }
  if ((toks.includes("tramo") || toks.includes("tardanza") || toks.includes("bracket")) && (toks.includes("mas") || toks.includes("most"))) return respDeuda(L, lang, toks);
  if (anyGate(toks, GATES.cobrado)) return respCobrado(L, lang, toks);
  // La pregunta por el día manda sobre las familias del dinero
  // cuando la ventana es hoy y solo hoy: «¿qué hice hoy?» es del
  // día, no del hecho suelto, y «¿lo de hoy es un extra o un
  // corte?» es del día, no de los extras del mes.
  if ((toks.includes("hoy") || toks.includes("today")) &&
      !toks.includes("semana") && !toks.includes("mes") && !toks.includes("week") && !toks.includes("month") &&
      !anyGate(toks, GATES.deuda) && !anyGate(toks, GATES.metas) && !anyGate(toks, GATES.hecho) &&
      // Los pagos del día por su lista son de lo
      // cobrado, no del día (cacería 3AT).
      !((toks.includes("pagos") || toks.includes("pago") || toks.includes("payments") || toks.includes("payment")) &&
        (toks.includes("entraron") || toks.includes("entro") || toks.includes("recibi") || toks.includes("recibidos") || toks.includes("cuales") || toks.includes("vinieron") || toks.includes("came") || toks.includes("received"))) &&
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
  // Los eventos futuros de otros («¿quién me llamará la semana
  // que viene?») son frontera de futuro, no la agenda: la agenda
  // dice qué cortes hay, no quién llamará.
  if (toks.includes("llamara") || toks.includes("llamaran") || hasPhrase(toks, "will call") || toks.includes("pasara") || hasPhrase(toks, "will happen") ||
      ((toks.includes("vendra") || toks.includes("vendran") || hasPhrase(toks, "will come")) && !clienteNombrado(L, toks))) {
    return respFrontera(L, "futuro", lang);
  }
  // Los pagos de hoy por su lista (cacería 3AT):
  // «¿qué pagos entraron hoy?» caía en los
  // trabajos pendientes del día, porque «entraron»
  // no abre la puerta de lo cobrado; su despacho
  // va a lo cobrado, como su forma inglesa, y va
  // antes que la agenda.
  if (!nombrado && (toks.includes("pagos") || toks.includes("pago") || toks.includes("payments") || toks.includes("payment")) &&
      (toks.includes("hoy") || toks.includes("today")) &&
      (toks.includes("entraron") || toks.includes("entro") || toks.includes("recibi") || toks.includes("recibidos") || toks.includes("cuales") || toks.includes("vinieron") || toks.includes("came") || toks.includes("received"))) return respCobrado(L, lang, toks);
  // La agenda que viene (mañana, el día nombrado, la semana, la
  // que viene, quién sigue, quién está atrasado) se lee de los
  // próximos cortes antes que las familias del dinero.
  const rAgenda = respAgenda(L, lang, toks);
  if (rAgenda) return rAgenda;
  // Lo pendiente de hoy, preguntado en los dos idiomas
  // («todo sigue pendiente» / «everything still
  // pending»), es de hoy: va antes que la puerta de
  // hecho, cuya palabra «done» se lo llevaba y respondía
  // solo el total hecho, sin lo pendiente.
  if ((toks.includes("pendiente") || toks.includes("pendientes") || toks.includes("pending")) &&
      (toks.includes("hoy") || toks.includes("today"))) return respHoyPregunta(L, lang, toks);
  // El avance de la semana sin la palabra meta («¿cuántos cortes
  // llevo esta semana?», «¿cómo voy esta semana?») es del hecho.
  if ((toks.includes("llevo") || toks.includes("voy") || hasPhrase(toks, "do i have") || hasPhrase(toks, "am i doing")) &&
      (toks.includes("semana") || toks.includes("week")) && !anyGate(toks, GATES.metas)) return respHecho(L, lang, toks);
  // El mes nombrado con palabras de trabajo («¿cuántos trabajos se
  // hicieron en noviembre?») es del hecho, contado de su lista.
  if (toks.some((t) => MES_TOK[t] !== undefined) &&
      (toks.includes("trabajos") || toks.includes("trabajo") || toks.includes("jobs") || toks.includes("job") || toks.includes("cortes") || toks.includes("cuts") || toks.includes("hicieron") || toks.includes("hice"))) return respHecho(L, lang, toks);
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
  // El superlativo de semana («¿qué semana tengo más libre?»,
  // «which week am I most free?») se abstiene aunque la puerta
  // de huecos no lo oiga entero: la carga es por día de semana,
  // no comparando semanas (reg-c3bu2, HU30/HU30e).
  if ((hasPhrase(toks, "que semana") || hasPhrase(toks, "which week")) &&
      (toks.includes("libre") || toks.includes("libres") || toks.includes("free"))) {
    return { familia: "desconocido", texto: es ? "La carga la llevo por día de la semana, no comparando semanas entre sí: no sé qué semana viene más libre." : "I keep the load by weekday, not comparing weeks against each other: I do not know which coming week is freest.", ejemplos: EJEMPLOS.slice(0, 4) };
  }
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
  // Una duración cuyo sujeto no vive en el libro (la aplicación,
  // el invierno, la lluvia, el dueño anterior) no es la hora
  // medida: la hora del libro es la de las visitas de trabajo.
  if (!nombrado && (hasPhrase(toks, "cuanto tiempo") || hasPhrase(toks, "how long")) &&
      (toks.includes("aplicacion") || toks.includes("app") || toks.includes("invierno") || toks.includes("winter") || toks.includes("llueve") || toks.includes("lluvia") || toks.includes("rain") || toks.includes("rained") || hasPhrase(toks, "dueno anterior") || hasPhrase(toks, "previous owner"))) {
    return { familia: "desconocido", texto: lang === "es" ? "Eso no es una cuenta del libro: mi tiempo medido es el de las visitas de trabajo, el que sale de los cortes con la hora anotada." : "That is not an account of the book: my measured time is that of work visits, the kind that comes from cuts with their time noted.", ejemplos: EJEMPLOS.slice(0, 4) };
  }
  // 9-18) El resto de las familias, en el orden del mapa. La hora va
  // antes que precios: «¿cuánto cobro por hora?» pregunta la hora,
  // no el precio del corte, y sus puertas no se pisan con las de
  // precios en ninguna otra forma.
  if (anyGate(toks, GATES.hora)) return respHora(L, lang, toks);
  if (anyGate(toks, GATES.precios)) return respPrecios(L, lang, toks);
  // El conteo de pausados es un censo, no una señal de riesgo: la
  // forma contada («¿cuántos están pausados?», «do I have any
  // paused») va al conteo; el «quién» sigue siendo de riesgo.
  if ((toks.includes("pausados") || toks.includes("pausado") || toks.includes("pausada") || toks.includes("paused")) &&
      (toks.includes("cuantos") || toks.includes("cuantas") || hasPhrase(toks, "how many") || toks.includes("tengo") || toks.includes("hay") || toks.includes("have") || toks.includes("any"))) return respConteo(L, lang, toks);
  if (anyGate(toks, GATES.riesgo)) return respRiesgo(L, lang, toks);
  // El conteo de a cuántos les falta un dato es de la familia de
  // lo que falta, no del conteo de clientes.
  if ((hasPhrase(toks, "cuantos clientes") || hasPhrase(toks, "how many clients") || (toks.includes("how") && toks.includes("many") && toks.includes("clients")) || (toks.includes("cuantos") && toks.includes("clientes"))) && anyGate(toks, GATES.falta)) return respFalta(L, lang);
  // El censo no responde por lo que el libro no lleva: el medio de
  // pago, la ciudad, la lista de espera, los cumpleaños, el origen
  // de cada cliente y lo de otra aplicación se declaran, no se
  // contestan con el censo de clientes.
  if (hasPhrase(toks, "cuantos clientes") || hasPhrase(toks, "how many clients") || (toks.includes("how") && toks.includes("many") && toks.includes("clients")) || (toks.includes("cuantos") && toks.includes("clientes"))) {
    const noLleva = (texto: string): Respuesta => ({ familia: "desconocido", texto, ejemplos: EJEMPLOS.slice(0, 4) });
    if (toks.includes("efectivo") || toks.includes("cash") || toks.includes("tarjeta") || toks.includes("card") || toks.includes("zelle") || toks.includes("venmo") || toks.includes("cheque") || toks.includes("check"))
      return noLleva(es ? "El libro no anota el medio de pago: llevo cuánto entró y cuándo, no si fue efectivo o tarjeta." : "The book does not note the payment method: I keep how much came in and when, not whether it was cash or card.");
    if (toks.includes("miami") || toks.includes("ciudad") || toks.includes("city") || hasPhrase(toks, "live in") || hasPhrase(toks, "viven en"))
      return noLleva(es ? "El libro no lleva la ciudad como dato: la dirección queda tal como está escrita en cada ficha." : "The book does not carry the city as a datum: the address stays as written on each file.");
    if (hasPhrase(toks, "lista de espera") || hasPhrase(toks, "waiting list"))
      return noLleva(es ? "No llevas lista de espera en el libro: un cliente entra cuando se anota, no antes." : "You keep no waiting list in the book: a client enters when they are noted, not before.");
    if (toks.includes("cumplen") || toks.includes("cumpleanos") || toks.includes("cumple") || toks.includes("birthday") || toks.includes("birthdays"))
      return noLleva(es ? "El libro no anota cumpleaños: de cada cliente llevo su trabajo, sus pagos y su contacto." : "The book does not note birthdays: for each client I keep their work, their payments and their contact.");
    if (toks.includes("internet") || toks.includes("online") || toks.includes("encontraron") || toks.includes("encontro") || hasPhrase(toks, "found me") || toks.includes("referencia") || toks.includes("referral"))
      return noLleva(es ? "El libro no anota cómo llegó cada cliente: anota su trabajo y sus pagos, no su origen." : "The book does not note how each client found you: it notes their work and their payments, not their origin.");
    if (hasPhrase(toks, "otra aplicacion") || hasPhrase(toks, "other app") || hasPhrase(toks, "otra app"))
      return noLleva(es ? "Eso está fuera de este libro: yo respondo solo por los clientes anotados aquí." : "That is outside this book: I answer only for the clients noted here.");
  }
  // La forma sí/no del pausado («¿tengo clientes pausados?») cae al
  // mismo brazo del conteo: la pausa se declara, traiga o no traiga.
  if ((toks.includes("pausados") || toks.includes("pausado") || toks.includes("pausada") || toks.includes("paused")) &&
      (toks.includes("tengo") || toks.includes("hay") || toks.includes("have") || toks.includes("any") || toks.includes("algun") || toks.includes("alguna"))) return respConteo(L, lang, toks);
  // El conteo del censo por su palabra (cacería
  // 3AT): «¿el conteo de activos es cuántos?» y
  // «¿el conteo de fijos es cuántos?» no tenían
  // puerta; su despacho va al conteo por clase.
  if (!nombrado && (toks.includes("conteo") || toks.includes("cuenta")) &&
      (toks.includes("activos") || toks.includes("active") || toks.includes("fijos") || toks.includes("fijo") || toks.includes("regulares") || toks.includes("regular"))) return respConteo(L, lang, toks);
  // Los fijos por su lista y el conteo de únicos sin
  // la palabra «clientes» (cacería 3AQ): su despacho
  // al conteo por clase.
  const rutaFijos = (toks.includes("fijos") || toks.includes("fijo") || toks.includes("regulares") || toks.includes("regular")) &&
    (toks.includes("quien") || toks.includes("quienes") || toks.includes("who") || toks.includes("lista") || toks.includes("list") || toks.includes("tengo") || toks.includes("hay"));
  const rutaSiempre = hasPhrase(toks, "de siempre") && !toks.includes("clientes") && !toks.includes("clients");
  if (!nombrado && (rutaFijos || rutaSiempre)) return respConteo(L, lang, toks);
  if (!nombrado && (toks.includes("unico") || toks.includes("unicos")) &&
      (toks.includes("conteo") || toks.includes("cuenta")) &&
      !toks.includes("hice") && !toks.includes("trabajos") && !toks.includes("trabajo") && !toks.includes("mes") && !toks.includes("month") && !toks.includes("jobs")) return respConteo(L, lang, toks);
  // Quién no es regular, y los clientes de una vez
  // contados solos: dos censos de clase con su brazo.
  if ((toks.includes("quien") || toks.includes("quienes") || toks.includes("who")) &&
      (toks.includes("no") || toks.includes("not")) &&
      (toks.includes("regular") || toks.includes("regulares") || toks.includes("regulars"))) return respConteo(L, lang, toks);
  if (!nombrado && (toks.includes("clientes") || toks.includes("clients")) &&
      (hasPhrase(toks, "de una vez") || hasPhrase(toks, "one time"))) return respConteo(L, lang, toks);
  // Las visitas medidas preguntadas por su dueño («¿nadie
  // tiene visitas medidas?»): sin la palabra «hora», la
  // puerta de la hora no se abría.
  if ((hasPhrase(toks, "visitas medidas") || hasPhrase(toks, "measured visits")) &&
      (toks.includes("quien") || toks.includes("nadie") || toks.includes("who") || toks.includes("nobody") || toks.includes("alguien") || toks.includes("anyone") || toks.includes("tiene") || toks.includes("tienen") || toks.includes("has") || toks.includes("have") || toks.includes("hay"))) return respHora(L, lang, toks);
  // El inventario del libro («¿qué tengo en el libro?») y el conteo
  // de lo agendado: dos preguntas del espacio entero del programa
  // que la campaña del Espacio Lógico abrió (L01 y L07).
  if (hasPhrase(toks, "que tengo en el libro") || hasPhrase(toks, "que hay en el libro") || hasPhrase(toks, "what is in my book") || hasPhrase(toks, "what s in my book") || hasPhrase(toks, "what do i have in the book") || hasPhrase(toks, "que trae el libro")) return respInventario(L, lang);
  if ((toks.includes("agendados") || toks.includes("agendado") || toks.includes("booked") || toks.includes("scheduled")) &&
      (toks.includes("cuantos") || toks.includes("cuantas") || hasPhrase(toks, "how many"))) return respAgendados(L, lang);
  // La comparación de conteos del censo (activos contra
  // archivados y vetados juntos) es del conteo, no de la
  // deuda apartada: su despacho va antes que el mapa de
  // familias, que la robaba para la deuda.
  if ((toks.includes("activos") || toks.includes("active")) && (toks.includes("mas") || toks.includes("more")) &&
      (toks.includes("archivados") || toks.includes("archivado") || toks.includes("archived") || toks.includes("vetados") || toks.includes("vetado") || toks.includes("blacklisted"))) return respConteo(L, lang, toks);

  // El conteo de correos no existe: el libro no guarda correos de
  // nadie, y el censo de clientes no responde por un dato ausente.
  if ((hasPhrase(toks, "cuantos clientes") || hasPhrase(toks, "how many clients") || (toks.includes("how") && toks.includes("many") && toks.includes("clients")) || (toks.includes("cuantos") && toks.includes("clientes"))) &&
      (toks.includes("correo") || toks.includes("correos") || toks.includes("email") || toks.includes("emails") || toks.includes("mail"))) {
    return { familia: "desconocido", texto: es ? "El libro no guarda correos: de cada cliente llevo su teléfono y su dirección, no su correo." : "The book does not keep emails: for each client I carry their phone and their address, not their email.", ejemplos: EJEMPLOS.slice(0, 4) };
  }
  // Las clases de clientes («¿qué clases de clientes tengo?») son el
  // censo por clase, aunque la pregunta no traiga «cuántos».
  if ((toks.includes("clases") || toks.includes("kinds") || toks.includes("types")) && (toks.includes("clientes") || toks.includes("clients"))) return respConteo(L, lang, toks);
  if (hasPhrase(toks, "cuantos clientes") || hasPhrase(toks, "how many clients") || (toks.includes("how") && toks.includes("many") && toks.includes("clients")) || (toks.includes("cuantos") && toks.includes("clientes"))) return respConteo(L, lang, toks);
  // El día de más trabajo es la carga de la agenda
  // (familia huecos), no el ranking de clientes: la
  // frase «mas trabajo» de las puertas de fieles se lo
  // robaba y la respuesta nombraba clientes.
  if ((toks.includes("dia") || toks.includes("day")) && (toks.includes("mas") || toks.includes("most")) &&
      (toks.includes("trabajo") || toks.includes("trabajos") || toks.includes("work") || toks.includes("jobs"))) return respHuecos(L, lang, toks);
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
    // Las cercas de la palabra «falta» (cacería extrema,
    // clase H): ninguna palabra sola decide la familia.
    // «¿A quién le faltan pagos?» pregunta quién debe: es
    // deuda, no datos de contacto.
    if ((toks.includes("pagos") || toks.includes("payments")) && (toks.includes("faltan") || toks.includes("falta") || toks.includes("missing")) &&
        (toks.includes("quien") || toks.includes("quienes") || toks.includes("who") || toks.includes("whom"))) {
      return respDeuda(L, lang, toks);
    }
    // «¿Quién nunca falta?» pregunta asistencia, que el
    // libro no lleva: se declara, no se sirve el teléfono
    // de nadie.
    if ((toks.includes("nunca") || toks.includes("never")) && (toks.includes("falta") || toks.includes("faltan") || toks.includes("miss") || toks.includes("misses")) &&
        (toks.includes("quien") || toks.includes("quienes") || toks.includes("who"))) {
      return { familia: "desconocido", texto: es ? "El libro no lleva asistencia: anota los trabajos hechos y los pagos, no quién faltó a una visita. Por eso no puedo decirte quién nunca falta." : "The book does not keep attendance: it notes work done and payments, not who missed a visit. So I cannot tell you who never misses.", ejemplos: EJEMPLOS.slice(0, 4) };
    }
    // «¿Cuánto falta para cerrar el mes?» pregunta el
    // calendario: los días que quedan del mes, desde hoy.
    if ((toks.includes("cuanto") || toks.includes("cuanta") || toks.includes("cuantos") || hasPhrase(toks, "how much") || hasPhrase(toks, "how many") || toks.includes("queda") || toks.includes("quedan")) &&
        (toks.includes("cerrar") || toks.includes("cierre") || toks.includes("termina") || toks.includes("termine") || toks.includes("terminar") || toks.includes("acaba") || toks.includes("acabe") || toks.includes("ends") || toks.includes("end"))) {
      const y = Number(L.hoy.slice(0, 4));
      const m = Number(L.hoy.slice(5, 7));
      const ultimo = new Date(Date.UTC(y, m, 0)).getUTCDate();
      const finMes = `${y}-${String(m).padStart(2, "0")}-${String(ultimo).padStart(2, "0")}`;
      const dias = diasEntre(L.hoy, finMes);
      return { familia: "hoy", texto: es
        ? (dias === 0 ? `El mes cierra hoy, ${fecha(L.hoy, lang)}.` : `Para cerrar el mes ${dias === 1 ? "falta 1 día" : `faltan ${dias} días`}: el mes termina el ${fecha(finMes, lang)}.`)
        : (dias === 0 ? `The month closes today, ${fecha(L.hoy, lang)}.` : `${dias === 1 ? "1 day is" : `${dias} days are`} left in the month: it ends on ${fecha(finMes, lang)}.`) };
    }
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
  // «¿Quiénes son de todo el año?» es la lista sin temporada:
  // la puerta de temporada no oye esa forma, y es suya.
  if (hasPhrase(toks, "todo el ano") || (toks.includes("year") && toks.includes("round"))) return respTemporada(L, lang, toks);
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
  // La reparación de la palabra partida (anexo E1 de
  // la cacería de 3 horas): el dictado parte palabras
  // («kua nto me de ben en to tal», «kuantos clientes
  // me de ven») y a veces deja el esqueleto de
  // consonantes («cuanto me dbn»). Solo se intenta
  // aquí, donde la pregunta ya cayó en desconocido:
  // se busca una relectura entera con el vocabulario
  // cerrado de la casa (las palabras de las puertas,
  // las de función, los meses y los nombres del
  // libro), juntando piezas contiguas o leyendo un
  // esqueleto sin vocales, y la pregunta releída se
  // responde solo si resuelve. Sin relectura entera
  // no se toca nada: el desconocido honesto manda.
  if (!reparandoOrtografia) {
    const VOCAB = new Set<string>();
    for (const g of Object.values(GATES)) for (const lista of [g.es, g.en]) for (const f of lista) for (const w of f.split(" ")) VOCAB.add(w);
    for (const g of Object.values(WINDOWS)) for (const lista of [g.es, g.en]) for (const f of lista) for (const w of f.split(" ")) VOCAB.add(w);
    for (const w of ["me", "te", "se", "el", "la", "los", "las", "un", "una", "de", "del", "en", "con", "por", "para", "que", "es", "son", "hay", "sin", "sobre", "entre", "desde", "hasta", "ya", "si", "no", "y", "o", "a", "al", "lo", "como", "cuando", "donde", "quien", "quienes", "este", "esta", "esto", "ese", "esa", "clientes", "cliente", "personas", "persona", "gente", "dolares", "pesos", "total", "cuanto", "cuanta", "cuantos", "cuantas", "the", "a", "an", "of", "to", "in", "on", "is", "are", "was", "do", "does", "did", "have", "has", "my", "your", "and", "or", "if", "so", "me", "him", "them", "us", "we", "you", "he", "she", "they", "at", "by", "for", "with", "from", "not", "this", "that", "it", "its", "people", "person"]) VOCAB.add(w);
    for (const m of [...MESES_ES, ...MESES_EN]) VOCAB.add(norm(m));
    for (const c of L.clientes) for (const w of tokens(c.name)) VOCAB.add(w);
    const buena = (t: string): boolean => {
      if (VOCAB.has(t) || /^\d+$/.test(t)) return true;
      if (t.length < 4) return false;
      for (const w of VOCAB) if (w.length >= 4 && Math.abs(w.length - t.length) <= 1 && distancia1(t, w)) return true;
      return false;
    };
    const esqueleto = (t: string) => t.replace(/[aeiou]/g, "");
    const porEsqueleto = (t: string): string | null => {
      if (/[aeiou]/.test(t) || t.length < 3 || t.length > 5) return null;
      const halladas = [...VOCAB].filter((w) => w.length >= 4 && esqueleto(w) === t);
      return halladas.length === 1 ? halladas[0] : null;
    };
    // Programación dinámica sobre las posiciones: en
    // cada paso se conserva la pieza, se juntan dos o
    // tres, o se lee el esqueleto. El costo prefiere la
    // palabra exacta del vocabulario sobre la que solo
    // queda a distancia 1: sin ese peso, «de benen» (una
    // junta borrosa) le ganaba a «deben» (la junta
    // exacta) por costar menos cambios. Cada posición
    // guarda un haz de hasta tres relecturas: con una
    // sola, el prefijo barato y muerto («kobra» + «do»,
    // palabra inglesa suelta) desplazaba al camino que
    // sí completa («kobrado»), y la ventana partida de
    // la mutación sellada 2 no se releía.
    const exacta = (t: string): boolean => VOCAB.has(t) || /^\d+$/.test(t);
    const n = toks.length;
    type Camino = { toks: string[]; costo: number };
    const haz: Camino[][] = Array.from({ length: n + 1 }, () => []);
    const mete = (celda: Camino[], c: Camino) => {
      if (celda.some((x) => x.toks.join(" ") === c.toks.join(" "))) return;
      celda.push(c);
      celda.sort((a, b) => a.costo - b.costo);
      if (celda.length > 3) celda.length = 3;
    };
    haz[0] = [{ toks: [], costo: 0 }];
    for (let i = 0; i < n; i++) {
      for (const base of haz[i]) {
        if (buena(toks[i])) mete(haz[i + 1], { toks: [...base.toks, toks[i]], costo: base.costo + (exacta(toks[i]) ? 0 : 2) });
        const sk = porEsqueleto(toks[i]);
        if (sk) mete(haz[i + 1], { toks: [...base.toks, sk], costo: base.costo + 1 });
        if (i + 1 < n) {
          const j2 = toks[i] + toks[i + 1];
          if (buena(j2)) mete(haz[i + 2], { toks: [...base.toks, j2], costo: base.costo + (exacta(j2) ? 1 : 3) });
          if (i + 2 < n) {
            const j3 = j2 + toks[i + 2];
            if (buena(j3)) mete(haz[i + 3], { toks: [...base.toks, j3], costo: base.costo + (exacta(j3) ? 1 : 3) });
          }
        }
      }
    }
    for (const cand of haz[n]) {
      if (cand.costo === 0 || cand.costo > 6 || cand.toks.join(" ") === toks.join(" ")) continue;
      reparandoOrtografia = true;
      const r2 = preguntarCrudo(L, cand.toks.join(" "), lang);
      reparandoOrtografia = false;
      if (r2.familia !== "desconocido") return r2;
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
