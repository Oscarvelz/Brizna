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
    es: ["neto", "neta", "ganancia", "ganancias", "gastos", "gasto", "utilidad", "me queda", "queda limpio", "gano o pierdo", "pierdo dinero", "gaste", "gastaste", "gastado", "cuesta la gasolina"],
    en: ["net", "profit", "expenses", "expense", "take home", "bottom line", "does gas cost", "gas cost", "lose money", "make or lose", "did i spend", "have i spent", "spent", "didn t spend", "didn t i spend", "did not spend"],
  },
  mercado: {
    es: ["competencia", "competidores", "cuesta un corte en", "otros cobran", "cobra la competencia", "precios de otros", "el mercado", "cobra un jardinero", "cobran los jardineros", "altos o bajos", "muy altos", "muy bajos", "hora de un jardinero", "de un jardinero", "otro jardinero", "deberia cobrar por", "debo cobrar por", "cobran otros", "otros jardineros", "del mercado"],
    en: ["competitors", "competition", "competitor", "does a cut cost in", "others charge", "market price", "going rate", "usually charge", "gardeners charge", "other gardeners", "other landscapers", "high or low", "too high", "too low", "of a gardener", "a gardener s", "gardener s hour", "another gardener", "in the market", "the market", "charge to", "charge for a new"],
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
    es: ["impuestos", "impuesto", "hacienda", "declaracion", "deducir", "deduccion"],
    en: ["taxes", "tax", "irs", "deduct", "deduction"],
  },
  borrado: {
    es: ["borraste", "borrado", "borrada", "borre", "borraron", "eliminaste", "eliminado", "elimine", "eliminaron", "se borro", "que quite", "cliente que quite"],
    en: ["deleted", "you deleted", "was deleted", "erased", "i removed", "client i removed", "eliminated", "i eliminated", "eliminate", "didn t delete", "did not delete", "didn t i delete"],
  },
  futuro: {
    es: ["cobrares", "voy a cobrar", "cuanto cobrare", "el mes que viene cuanto", "proximo mes cuanto", "ganare", "cuanto ganare", "predecir", "adivinar", "volvera a ser", "va a volver", "seguira la proxima"],
    en: ["will i collect", "next month will", "going to collect", "will i earn", "will i be paid", "predict", "the future", "be a client again", "will come back", "will come", "will return", "will charge", "will it cost", "won t come"],
  },
};

export const GATES: Record<Exclude<Familia, "frontera" | "desconocido" | "cliente">, { es: string[]; en: string[] }> = {
  capacidades: {
    es: ["que te puedo preguntar", "que puedo preguntarte", "que sabes hacer", "que puedes hacer", "que preguntas", "para que sirves", "ayuda", "que me puedes decir", "que puedes decirme", "que me puedes contar", "que no puedes hacer", "que datos llevas", "que mas sabes", "que no sabes", "que temas cubres", "que informacion no tienes", "capacidades", "que sabes", "que no puedes responder", "que no llevas", "que puede decirme", "que sabe el asesor", "que lleva el asesor"],
    en: ["what can i ask", "what can i ask you", "what do you know", "what can you do", "what questions", "help", "what can you not do", "what data do you keep", "what else do you know", "what do you not know", "what topics do you cover", "what information do you not have", "capabilities", "what are you for", "what happens if i ask", "what can you tell me", "everything you can do", "can t you answer", "what can t you answer", "what do you not carry", "what can the advisor tell", "what does the advisor know", "what does the advisor keep"],
  },
  hoy: {
    es: ["hoy", "para hoy", "de hoy", "tengo hoy", "hay hoy"],
    en: ["today", "for today", "do i have today"],
  },
  deuda: {
    es: ["debe", "deben", "deuda", "deudas", "deudor", "deudores", "me debe", "me deben", "debiendo", "sin pagar", "no ha pagado", "nunca ha pagado", "nunca me ha pagado", "ha pagado nunca", "no me ha pagado", "me ha pagado nunca", "nunca han pagado", "nunca me han pagado", "no me han pagado", "han pagado nunca", "me han pagado nunca", "mas tiempo sin pagar", "quien debe", "anda debiendome", "andan debiendome", "anda debiendo", "andan debiendo", "cuanto me deben", "debe en total", "dejo de pagar", "dejaron de pagar", "los que no pagan", "que no pagan", "fallando con la paga", "falla con la paga", "fallan con la paga"],
    en: ["owe", "owes", "owed", "debt", "debts", "debtor", "debtors", "owes me", "owe me", "unpaid", "never paid", "hasnt paid", "has not paid", "longest without paying", "who owes", "owes in total", "stopped paying", "stop paying", "don t pay"],
  },
  cobrado: {
    es: ["cobre", "cobrado", "cobrados", "cobramos", "me pagaron", "pagaron", "me pago", "quien me pago", "quien pago", "entro", "ha entrado", "propina", "propinas", "de propina", "gane", "ganaste", "cuantos pagos", "numero de pagos", "ultimo pago", "llevo ganado", "llevo cobrado", "lana cobrada"],
    en: ["collect", "collected", "colect", "colected", "did i collect", "got paid", "get paid", "paid me", "pay me", "came in", "come in", "who paid", "who paid me", "tips", "tip", "in tips", "earned", "earn", "collections", "collection", "how many payments", "number of payments", "last payment", "was i paid", "paid for"],
  },
  hecho: {
    es: ["hice", "hecho", "hechos", "trabajo hice", "cuanto trabajo", "cuanto hice", "trabaje", "cortes hice", "trabajos hice", "trabajo del", "trabajo de la", "trabajo de este", "como va el mes", "mes en trabajo", "que tal el mes", "como va la semana", "semana en trabajo", "trabajo unico", "unico", "produje", "cuenta los", "contar", "cuanto se hizo", "que se hizo", "cuanto se ha hecho", "llevo trabajado", "llevo hecho"],
    en: ["did i do", "how much i did", "work did i do", "how much work", "jobs did i do", "cuts did i do", "did this week", "did this month", "work done", "month going", "going in work", "how is the month", "work this month", "work in the month", "did i work", "have i done", "month s work", "week s work", "one time job", "one time jobs", "didn t do", "did not do", "didn t i do", "produce", "count", "was done", "got done", "has been done", "did i make", "i made", "have i made"],
  },
  tramos: {
    es: ["contra", "comparado", "comparada", "comparacion", "compara", "comparar", "semana pasada contra", "esta contra", "diferencia entre", "mejor o peor", "mas o menos que", "cuanto mas", "cuanto menos"],
    en: ["versus", "vs", "compared", "compare", "compares", "last week versus", "difference between", "better or worse", "how much more", "or last", "up or down"],
  },
  precios: {
    es: ["precio", "precios", "subir el precio", "subirle", "subir", "precio normal", "precio usual", "cuanto cobro por", "cobra por corte", "cobro por corte", "caro", "cara", "barato", "barata", "vale un corte", "vale el corte", "cuanto vale", "pagan igual", "pagan lo mismo"],
    en: ["price", "prices", "raise", "usual price", "normal price", "charge per", "charge for a cut", "charges", "charge less than", "charge more than", "expensive", "cheap", "cheapest", "lowest", "highest", "worth", "pay the same", "pay equally"],
  },
  hora: {
    es: ["por hora", "la hora", "mi hora", "gano por hora", "cobro por hora", "hora me deja", "mejor la hora", "paga mejor la hora", "mejor por hora", "tardo", "tarda", "dura", "duran", "duracion", "toma mas tiempo", "tarda mas", "mas tiempo", "cuanto tardo", "cuanto tarda", "rapido", "rapida", "minutos", "medido", "cuanto tiempo", "cuanto me toma", "tiempo medido", "mismo tiempo", "tarden lo mismo", "tarda lo mismo", "tardan lo mismo", "lo mismo por corte"],
    en: ["per hour", "hourly", "an hour", "make per hour", "best per hour", "pays best per hour", "how long", "takes", "longest", "takes the longest", "fastest", "quickest", "minutes", "measured", "my hour", "hour worth", "best hour", "lowest hour", "s hour", "how much time", "hour", "measured time", "same time"],
  },
  riesgo: {
    es: ["perdiendo", "perder", "en riesgo", "riesgo", "no ha venido", "dejo de venir", "estoy perdiendo", "voy a perder", "se me va", "sin venir", "pausa", "en pausa", "se fue", "se fueron", "dejo el servicio", "a punto de irse", "cancelo", "sin cortar", "no le he cortado", "mueve mucho", "mueven mucho", "en peligro", "peligro de irse", "no he visto", "se me esta yendo", "se esta yendo", "pausado", "pausada", "pausados", "pausadas", "sin corte", "dejara de venir", "cliente problema"],
    en: ["losing", "at risk", "risk", "hasn t come", "has not come", "stopped coming", "stop coming", "am i losing", "paused", "on pause", "left the service", "quit", "about to leave", "cancelled", "canceled", "not cut in", "moves their", "move their", "has not been coming", "not been coming", "in danger", "danger of leaving", "not seen", "have not seen", "slipping away", "slipping", "without a cut", "risks", "will stop coming", "will leave", "problem client"],
  },
  fieles: {
    es: ["mejores clientes", "mejores", "fieles", "estrellas", "buenos clientes", "cliente fiel", "mis mejores", "mejor cliente", "mi mejor cliente", "ha dado mas", "da mas trabajo", "dan mas trabajo", "mas valioso", "de siempre", "mis regulares", "mejor clienta", "mas fiel", "cliente mas fiel", "peor cliente", "peor clienta", "mas me deja", "me da mas", "mas me da"],
    en: ["best clients", "best customers", "loyal", "stars", "top clients", "faithful", "best client", "best customer", "most work", "most valuable", "star", "given me the most", "regulars", "most loyal", "worst client", "worst customer", "leaves me the most", "gives me the most"],
  },
  huecos: {
    es: ["hueco", "huecos", "dia libre", "esta libre", "que dia puedo", "que dia tengo libre", "meter a alguien", "espacio para", "dia tengo hueco", "cabe alguien", "tengo espacio", "hay espacio", "mas cargado", "dias libres", "dia vacio", "vacio", "no trabajo", "mas ligero", "agenda llena", "mas trabajos", "donde puedo poner", "ocupado", "libres", "dias trabajo", "carga"],
    en: ["opening", "openings", "free day", "which day has room", "room for", "fit someone", "has room", "open day", "have room", "room on", "is free", "which day", "most loaded", "busiest", "free days", "empty day", "never work", "lightest", "schedule full", "full schedule", "most jobs", "where can i put", "free", "days do i work", "load"],
  },
  planes: {
    es: ["adelantado", "por adelantado", "adelanto", "adelantos", "prepago", "paga antes", "pagan antes", "credito a favor", "tiene credito", "con credito", "credito", "anticipo", "saldo a favor", "creditos"],
    en: ["in advance", "advance", "prepaid", "prepay", "pays ahead", "pay in advance", "has credit", "credit with me", "credit", "prepayment", "pay me ahead", "pay ahead", "balance in their favor", "credits"],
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
    es: ["falta", "faltan", "le falta", "sin telefono", "sin direccion", "no tiene telefono", "no tiene direccion", "datos le faltan", "incompleto", "incompletos", "tienen telefono", "tienen direccion", "todos tienen", "no puedo llamar", "ubicar", "no puedo ubicar"],
    en: ["missing", "no phone", "no address", "doesnt have a phone", "doesnt have an address", "incomplete", "is missing", "has a phone", "have a phone", "has an address", "not call", "can t call", "not locate", "can t locate", "whose phone", "whose address"],
  },
};

/** Ventanas de tiempo que cobrado, hecho y tramos comparten. */
export const WINDOWS = {
  semanaPasada: { es: ["semana pasada", "la semana pasada", "la pasada"], en: ["last week"] },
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
