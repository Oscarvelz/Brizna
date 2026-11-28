/* El léxico de la puerta del Asesor (Paso 3, 2026-11-27).
   Cada puerta es una palabra completa o una frase de palabras completas,
   en su forma normalizada (minúsculas, sin acentos). Nada de subcadenas:
   el oído de la casa ya pagó esa lección en otras casas.
   Las preguntas de construcción que alimentan este léxico viven en
   ~/workspace/brizna-asesor/examen/preguntas-construccion.md; el examen
   sellado nunca alimenta el léxico (la separación de Hark). */

export type Familia =
  | "deuda" | "cobrado" | "hecho" | "tramos" | "precios" | "hora"
  | "riesgo" | "fieles" | "huecos" | "hoy" | "planes" | "temporada"
  | "extras" | "metas" | "falta" | "cliente" | "capacidades"
  | "frontera" | "desconocido";

export type FronteraKind = "gastos" | "mercado" | "promesas" | "causas" | "impuestos" | "borrado" | "futuro";

export const FRONTERA_GATES: Record<FronteraKind, { es: string[]; en: string[] }> = {
  gastos: {
    es: ["neto", "neta", "ganancia", "ganancias", "gastos", "gasto", "utilidad", "me queda", "queda limpio"],
    en: ["net", "profit", "expenses", "expense", "take home", "bottom line"],
  },
  mercado: {
    es: ["competencia", "competidores", "otros cobran", "cobra la competencia", "precios de otros", "el mercado", "cobra un jardinero", "cobran los jardineros"],
    en: ["competitors", "competition", "competitor", "others charge", "market price", "going rate", "usually charge", "gardeners charge"],
  },
  promesas: {
    es: ["va a pagar", "me va a pagar", "pagara", "me pagara", "va a pagarme", "seguro que paga", "cuando me paga", "cuando pagara"],
    en: ["going to pay", "will he pay", "will she pay", "will they pay", "is he going to pay", "is she going to pay", "when will he pay", "when will she pay", "promise"],
  },
  causas: {
    es: ["por que dejo", "por que no viene", "por que se fue", "por que no ha venido", "que le paso", "por que perdio"],
    en: ["why did he stop", "why did she stop", "why hasnt he come", "why hasnt she come", "why did he leave", "why did she leave", "what happened to"],
  },
  impuestos: {
    es: ["impuestos", "impuesto", "hacienda", "declaracion"],
    en: ["taxes", "tax", "irs"],
  },
  borrado: {
    es: ["borraste", "borrado", "borrada", "eliminaste", "eliminado", "se borro"],
    en: ["deleted", "you deleted", "was deleted", "erased"],
  },
  futuro: {
    es: ["cobrares", "voy a cobrar", "cuanto cobrare", "el mes que viene cuanto", "proximo mes cuanto", "ganare", "cuanto ganare"],
    en: ["will i collect", "next month will", "going to collect", "will i earn", "will i be paid"],
  },
};

export const GATES: Record<Exclude<Familia, "frontera" | "desconocido" | "cliente">, { es: string[]; en: string[] }> = {
  capacidades: {
    es: ["que te puedo preguntar", "que puedo preguntarte", "que sabes hacer", "que puedes hacer", "que preguntas", "para que sirves", "ayuda", "que me puedes decir", "que puedes decirme", "que me puedes contar"],
    en: ["what can i ask", "what can i ask you", "what do you know", "what can you do", "what questions", "help"],
  },
  hoy: {
    es: ["hoy", "para hoy", "de hoy", "tengo hoy", "hay hoy"],
    en: ["today", "for today", "do i have today"],
  },
  deuda: {
    es: ["debe", "deben", "deuda", "deudas", "me debe", "me deben", "debiendo", "sin pagar", "no ha pagado", "nunca ha pagado", "nunca me ha pagado", "ha pagado nunca", "no me ha pagado", "me ha pagado nunca", "mas tiempo sin pagar", "quien debe", "cuanto me deben", "debe en total"],
    en: ["owe", "owes", "owed", "debt", "debts", "owes me", "owe me", "unpaid", "never paid", "hasnt paid", "has not paid", "longest without paying", "who owes", "owes in total"],
  },
  cobrado: {
    es: ["cobre", "cobrado", "cobrados", "cobramos", "me pagaron", "pagaron", "me pago", "quien me pago", "quien pago", "entro", "ha entrado", "propina", "propinas", "de propina", "gane", "ganaste"],
    en: ["collect", "collected", "did i collect", "got paid", "paid me", "came in", "who paid", "who paid me", "tips", "tip", "in tips", "earned"],
  },
  hecho: {
    es: ["hice", "hecho", "hechos", "trabajo hice", "cuanto trabajo", "cuanto hice", "trabaje", "cortes hice", "trabajos hice", "trabajo del", "trabajo de la", "trabajo de este", "como va el mes", "mes en trabajo", "que tal el mes", "como va la semana", "semana en trabajo"],
    en: ["did i do", "work did i do", "how much work", "jobs did i do", "cuts did i do", "did this week", "did this month", "work done", "month going", "going in work", "how is the month", "work this month", "work in the month"],
  },
  tramos: {
    es: ["contra", "comparado", "comparada", "comparacion", "compara", "comparar", "semana pasada contra", "esta contra", "diferencia entre", "mejor o peor", "mas o menos que", "cuanto mas", "cuanto menos"],
    en: ["versus", "vs", "compared", "compare", "compares", "last week versus", "difference between", "better or worse", "how much more", "or last"],
  },
  precios: {
    es: ["precio", "precios", "subir el precio", "subirle", "subir", "precio normal", "precio usual", "cuanto cobro por", "cobra por corte", "cobro por corte", "caro", "cara", "barato", "barata"],
    en: ["price", "prices", "raise", "usual price", "normal price", "charge per", "charge for a cut", "expensive", "cheap"],
  },
  hora: {
    es: ["por hora", "la hora", "mi hora", "gano por hora", "cobro por hora", "hora me deja", "mejor la hora", "paga mejor la hora", "tardo", "tarda", "toma mas tiempo", "tarda mas", "mas tiempo", "cuanto tardo", "cuanto tarda"],
    en: ["per hour", "hourly", "an hour", "make per hour", "best per hour", "pays best per hour", "how long", "takes", "longest", "takes the longest"],
  },
  riesgo: {
    es: ["perdiendo", "perder", "en riesgo", "riesgo", "no ha venido", "dejo de venir", "estoy perdiendo", "voy a perder", "se me va", "sin venir", "pausa", "en pausa", "se fue", "se fueron", "dejo el servicio"],
    en: ["losing", "at risk", "risk", "hasnt come", "has not come", "stopped coming", "stop coming", "am i losing", "paused", "on pause", "left the service", "quit"],
  },
  fieles: {
    es: ["mejores clientes", "mejores", "fieles", "estrellas", "buenos clientes", "cliente fiel", "mis mejores", "mejor cliente", "mi mejor cliente", "ha dado mas", "mas trabajo"],
    en: ["best clients", "best customers", "loyal", "stars", "top clients", "faithful", "best client", "best customer", "most work"],
  },
  huecos: {
    es: ["hueco", "huecos", "dia libre", "esta libre", "que dia puedo", "que dia tengo libre", "meter a alguien", "espacio para", "dia tengo hueco", "cabe alguien", "tengo espacio", "hay espacio", "mas cargado"],
    en: ["opening", "openings", "free day", "which day has room", "room for", "fit someone", "has room", "open day", "have room", "room on", "is free", "which day", "most loaded", "busiest"],
  },
  planes: {
    es: ["adelantado", "por adelantado", "adelanto", "adelantos", "prepago", "paga antes", "pagan antes", "credito a favor", "tiene credito", "con credito"],
    en: ["in advance", "advance", "prepaid", "prepay", "pays ahead", "pay in advance", "has credit", "credit with me", "credit"],
  },
  temporada: {
    es: ["temporada", "invierno", "verano", "estacion", "vuelven", "vuelve", "vuelva", "regresa", "volvio", "regreso", "cuando vuelven", "de temporada"],
    en: ["season", "seasonal", "winter", "summer", "come back", "comes back", "return", "back", "returned", "is back", "back yet"],
  },
  extras: {
    es: ["extras", "extra", "trabajos extra", "servicios extra"],
    en: ["extras", "extra jobs", "extra work", "extra services"],
  },
  metas: {
    es: ["meta", "metas", "la meta", "mi meta", "llegar a la meta", "voy a llegar"],
    en: ["goal", "goals", "my goal", "the goal", "make my goal", "reach the goal"],
  },
  falta: {
    es: ["falta", "faltan", "le falta", "sin telefono", "sin direccion", "no tiene telefono", "no tiene direccion", "datos le faltan", "incompleto", "incompletos", "tienen telefono", "tienen direccion", "todos tienen"],
    en: ["missing", "no phone", "no address", "doesnt have a phone", "doesnt have an address", "incomplete", "is missing", "has a phone", "have a phone", "has an address"],
  },
};

/** Ventanas de tiempo que cobrado, hecho y tramos comparten. */
export const WINDOWS = {
  semanaPasada: { es: ["semana pasada", "la semana pasada"], en: ["last week"] },
  estaSemana: { es: ["esta semana"], en: ["this week"] },
  esteMes: { es: ["este mes", "el mes", "del mes"], en: ["this month", "the month"] },
} as const;

/** Palabras de cabeza largas: un error de dedo a distancia 1 también entra. */
export const HEAD_WORDS: Record<string, Familia | FronteraKind> = {
  competencia: "mercado", competitors: "mercado", ganancia: "gastos", expenses: "gastos",
  impuestos: "impuestos", taxes: "impuestos",
  deben: "deuda", debe: "deuda", deuda: "deuda", owes: "deuda", unpaid: "deuda",
  cobrado: "cobrado", cobre: "cobrado", collected: "cobrado", propinas: "cobrado", tips: "cobrado",
  hecho: "hecho", hice: "hecho",
  precio: "precios", precios: "precios", price: "precios", prices: "precios",
  hora: "hora", hourly: "hora",
  riesgo: "riesgo", perdiendo: "riesgo", losing: "riesgo",
  fieles: "fieles", estrellas: "fieles", loyal: "fieles",
  hueco: "huecos", huecos: "huecos", opening: "huecos",
  adelantado: "planes", prepaid: "planes",
  temporada: "temporada", season: "temporada",
  extras: "extras",
  meta: "metas", metas: "metas", goal: "metas", goals: "metas",
  falta: "falta", faltan: "falta", missing: "falta",
};
