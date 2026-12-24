/**
 * Brizna manual: the single source of truth for every (?) hint and every manual entry.
 *
 * Two layers, never the same words:
 *  - `what` is the (?) bubble: one or two short, plain sentences (what it is). The manual never shows it.
 *  - The manual page adds what a bubble can't: `how` (step by step), `calc` (how the numbers are made,
 *    read from the real code), `example` (realistic numbers), `cases` (what happens if…), `mistake`,
 *    and `related` topics. Big idea first (`sum`), detail below.
 * A (?) whose topic had nothing more to say lives in HINT_ONLY: its bubble keeps its own sentence and
 * "Más en el manual" opens the richer topic it was merged into (`into`).
 * `npm run lint:manual` (src/lib/manual/manual-lint.test.ts) fails if a page repeats its hint or is thin.
 *
 * Writing rules: plain, short sentences. Never name other apps. Each pair is [español, English].
 * In `how` and `cases`, one line per step or case ("\n"). A case reads "Si pasa esto: lo que hace Brizna".
 * `[[Término]]` inside a text is an explicit link to that place in the app (see name-jump).
 */

export type L = readonly [string, string];

export type ManualPath =
  | "/"
  | "/agenda"
  | "/clientes"
  | "/cobros"
  | "/estadisticas"
  | "/ajustes"
  | "/notas"
  | "/fichero"
  | "/nuevo"
  | "/clima";

export type Go = {
  to: ManualPath;
  search?: Record<string, string>;
  /** Element id on that screen to open (a fold) and glow, when the topic's own (?) is not on screen. */
  focus?: string;
  /** Estudio screen view to show first. */
  view?: "estudio" | "asesor";
  /** Where it is, said plainly ("Cobros, arriba"). */
  where: L;
};

export type Topic = {
  id: string;
  title: L;
  /** One line: the big idea. Read first. */
  sum: L;
  /** The (?) bubble: one or two short sentences. Never shown in the manual. */
  what: L;
  /** Second bubble text, when the same (?) changes with the state (e.g. paused / not paused). */
  whatAlt?: L;
  /** Cómo funciona: one step per line. */
  how: L;
  /** Cómo se calcula: how the figure is made (from the real code). */
  calc?: L;
  /** Ejemplo: a concrete case with realistic numbers. */
  example: L;
  /** Si pasa…: one case per line, "Situación: resultado". */
  cases?: L;
  /** Error común. */
  mistake?: L;
  /** Related topic ids. */
  related?: string[];
  go?: Go;
  /** Extra words for the alphabetical index and the manual search. The title is always indexed. */
  terms?: L[];
};

/** A (?) with its own sentence whose manual page is another, richer topic. */
export type HintOnly = { id: string; what: L; whatAlt?: L; into: string };

export type Chapter = {
  id: string;
  title: L;
  intro: L;
  topics: Topic[];
};

export const MANUAL_CHAPTERS: Chapter[] = [
  /* ------------------------------------------------------------------ 1 */
  {
    id: "dia",
    title: ["El día de trabajo", "The work day"],
    intro: ["Hoy, Hecho y el cierre del día.", "Today, Done, and closing the day."],
    topics: [
      {
        id: "hoy",
        title: ["Hoy", "Today"],
        sum: ["Tu ruta de hoy y de los seis días que siguen.", "Today's route and the next six days."],
        what: [
          "Tu día de trabajo: hoy primero y luego los seis días siguientes. Lo atrasado se queda arriba hasta que lo resuelvas.",
          "Your work day: today first, then the next six days. Late yards stay on top until you clear them.",
        ],
        how: [
          "Arriba sale Atrasados (en rojo) si algún patio pendiente tenía fecha anterior a hoy.\nDebajo va el bloque Hoy y después un bloque por cada uno de los seis días siguientes.\nToca un patio para abrirlo; arrastra los de hoy para ordenar tu ruta.\nMarca Hecho al terminar; el patio baja a Hechos hoy, al final de la pantalla.\nDesplegar todo abre o cierra todos los bloques de una vez.\nLa dirección no se ve en la tarjeta: mantén presionado el botón del mapa para verla; un toque normal abre el mapa.\nLa pastilla de estado va en la fila de los botones de contacto de las tarjetas grandes y medianas, y dice los días (Tarde · 2 días). Tócala y se abre una tarjetita con los demás detalles: cuándo debió hacerse, el día original y el motivo si se pospuso, y el precio.",
          "Late (in red) shows on top when a pending yard had a date before today.\nBelow comes the Today block, then one block for each of the next six days.\nTap a yard to open it; drag today's yards to order your route.\nMark Done when you finish; the yard drops to Done today, at the bottom.\nExpand all opens or closes every block at once.\nThe address is not shown on the card: press and hold the map button to see it; a normal tap opens the map.\nThe status pill sits in the contact-buttons row on large and medium cards, and it tells the days (Late · 2 days). Tap it and a small card opens with the rest: when it was due, the original day and the reason if it was postponed, and the price.",
        ],
        calc: [
          "Un patio es atrasado cuando sigue pendiente y su fecha ya pasó. No se borra ni se cobra solo: sigue en Atrasados hasta que lo marques Hecho, lo pases a otro día o lo canceles.",
          "A yard is late when it is still pending and its date has passed. It is never deleted or charged on its own: it stays in Late until you mark it Done, move it, or cancel it.",
        ],
        example: [
          "Es martes. El lunes llovió y no fuiste a casa de los Pérez. Hoy abres Brizna: los Pérez salen arriba en rojo, en Atrasados, y debajo tus 9 patios del martes. Los haces primero o usas Pasar los de hoy para moverlos al jueves.",
          "It is Tuesday. Monday it rained and you skipped the Pérez yard. Today you open Brizna: the Pérez yard sits on top in red, under Late, with your 9 Tuesday yards below. Do it first, or move it to Thursday.",
        ],
        cases: [
          "Marcaste Hecho por error: abre Hechos hoy, toca el patio y usa Deshacer Hecho; el cobro de ese corte también se revierte.\nNo vas a hacer un patio: toca Posponer y elige la razón Cancelado; la app te pregunta si es no volverlo a hacer (se cancela del todo, no se cobra y el cliente no se borra) o solo posponerlo a otro día.\nUn día de la semana no tiene patios: su bloque dice Sin patios este día.\nUn cliente está en pausa o archivado: sus cortes pendientes se quitaron y no salen aquí.",
          "You marked Done by mistake: open Done today, tap the yard, and use Undo Done; that cut's payment is reversed too.\nYou will not do a yard: tap Postpone and pick the reason Canceled; the app asks whether it means never doing it again (canceled for good, not charged, and the client is not deleted) or just postponing it to another day.\nA day has no yards: its block says No yards this day.\nA client is paused or archived: their pending cuts were removed and do not show here.",
        ],
        related: ["hecho", "todos", "pasar-pendientes", "vistas"],
        go: { to: "/", where: ["Hoy", "Today"] },
        terms: [["Atrasados", "Late"], ["Ruta", "Route"], ["Desplegar todo", "Expand all"], ["Hechos hoy", "Done today"]],
      },
      {
        id: "vistas",
        title: ["Vistas", "Views"],
        sum: ["Cuánto detalle ves en cada tarjeta.", "How much detail each card shows."],
        what: [
          "Grande, Media, Lista y Malla cambian cuánto ves de cada patio. Cada pantalla recuerda la suya.",
          "Large, Medium, List, and Grid change how much you see of each yard. Each screen remembers its own.",
        ],
        how: [
          "Toca el botón de vista arriba de la lista y elige.\nMalla empieza en 2 columnas; en el teléfono, otro toque pone 3, luego 4 y vuelve a 2. En tableta y computadora la Malla es siempre de 2 columnas.\nHoy, Clientes, Agenda, Cobros, la ficha y el Fichero guardan cada uno su vista: cambiar una no cambia las otras.",
          "Tap the view button above the list and pick one.\nGrid starts at 2 columns; on the phone, another tap gives 3, then 4, then back to 2. On a tablet or computer the Grid is always 2 columns.\nToday, Clients, Schedule, Payments, the file, and the cabinet each keep their own view: changing one does not change the others.",
        ],
        example: [
          "Viernes por la tarde, 12 personas te deben. En Cobros pones Lista: ves nombre y monto en una línea y cobras rápido. Para revisar a Don Rafa, que debe tres cortes, cambias a Grande y ves el corte, el atraso y Perdonar.",
          "Friday afternoon, 12 people owe you. In Payments you pick List: name and amount on one line, so you collect fast. To review Don Rafa, who owes three cuts, you switch to Large and see the cut, the lateness, and Forgive.",
        ],
        cases: [
          "Malla en 4 columnas: solo cabe el nombre; toca la tarjeta para ver el resto.\nMalla en 2 columnas: hay detalle y algunas acciones.\nEn Clientes, Lista pone el precio junto al nombre.",
          "Grid at 4 columns: only the name fits; tap the card for the rest.\nGrid at 2 columns: some detail and a few actions.\nIn Clients, List puts the price next to the name.",
        ],
        mistake: [
          "Pensar que se perdió información en Malla o Lista: solo está escondida. Los datos no cambian con la vista.",
          "Thinking information was lost in Grid or List: it is only hidden. The data does not change with the view.",
        ],
        related: ["hoy", "por-cobrar", "lista-clientes"],
        go: { to: "/", where: ["Hoy, arriba de la lista", "Today, above the list"] },
        terms: [["Malla", "Grid"], ["Grande", "Large"], ["Media", "Medium"], ["Lista", "List"]],
      },
      {
        id: "hecho",
        title: ["Hecho", "Done"],
        sum: ["Cierra un patio y dice si pagaron.", "Closes a yard and says whether they paid."],
        what: [
          "Hecho cierra un patio por uno de tres caminos: cobrado (verde), pendiente (rojo) o abonado (amarillo).",
          "Done closes a yard by one of three paths: paid (green), unpaid (red), or partial (yellow).",
        ],
        how: [
          "Toca Hecho en el patio y elige el camino.\nBrizna pide confirmar. Si marcas Sin confirmación extra por hoy y haces click en Hecho, no te pedirá confirmación adicional: cada cliente de hoy se marca al instante y queda cobrado si paga el mismo día, o pendiente (sumado a su cuenta) si se le acumula. No anota propina ni abono; para eso desmarca la casilla. Vale solo hoy y en este equipo; al día siguiente Hecho vuelve a pedir confirmación.\nPuedes anotar el método (efectivo, tarjeta…) y una propina.\nEl patio pasa a Hechos hoy y la cuenta del cliente se actualiza al momento.",
          "Tap Done on the yard and pick the path.\nBrizna asks you to confirm. If you check No extra confirmation for today and tap Done, it won't ask for extra confirmation: each of today's clients is marked right away and paid if they pay the same day, or unpaid (added to their balance) if it adds up. It records no tip or partial payment; for that, untick the box. It lasts only today, on this device; the next day Done asks for confirmation again.\nYou can note the method (cash, card…) and a tip.\nThe yard moves to Done today and the client's account updates at once.",
        ],
        calc: [
          "Cobrado: anota un pago por el precio de ese corte. No toca la deuda vieja.\nPendiente: suma el precio a la deuda. Si el cliente tenía adelanto, se usa primero.\nAbonado: suma el precio a la deuda y resta lo que te dieron. Si te dan más que toda la deuda, lo que sobra queda como adelanto.",
          "Paid: records a payment for that cut's price. It does not touch older debt.\nUnpaid: adds the price to the debt. If the client had an advance, it is used first.\nPartial: adds the price to the debt and subtracts what they gave you. If they give more than the whole debt, the extra becomes an advance.",
        ],
        example: [
          "Doña Marta ya debía $30. Hoy el corte es $40 y te da $50. Eliges Hecho y abonado con 50: la deuda sube a $70 y baja a $20. En Cobrado entran $50.",
          "Doña Marta already owed $30. Today's cut is $40 and she gives you $50. You pick Done with a partial payment of 50: the debt goes up to $70 and down to $20. Collected gets $50.",
        ],
        cases: [
          "Te equivocaste de camino: usa Deshacer Hecho en Hechos hoy; el pago o la deuda de ese corte se revierten y el patio vuelve a pendiente.\nEl cliente tenía $40 de adelanto y eliges pendiente: el adelanto paga el corte y la deuda no sube.\nTe dan $5 de más por buen trabajo: anótalo como propina, no como abono.\nSin internet: Hecho funciona igual y se sube a la nube al volver la conexión.",
          "You picked the wrong path: use Undo Done in Done today; that cut's payment or debt is reversed and the yard goes back to pending.\nThe client had a $40 advance and you pick unpaid: the advance pays the cut and the debt does not grow.\nThey hand you $5 extra for good work: record it as a tip, not as a partial.\nOffline: Done works the same and uploads when the connection returns.",
        ],
        mistake: [
          "Usar Hecho y cobrado cuando además te pagaron deuda vieja: solo entra el precio de hoy. Usa abonado con el total que te dieron.",
          "Using Done and paid when they also paid older debt: only today's price goes in. Use partial with the full amount they gave you.",
        ],
        related: ["todos", "ficha-deuda", "propina", "por-cobrar"],
        go: { to: "/", where: ["Hoy, en cada patio", "Today, on each yard"] },
        terms: [
          ["Hecho y cobrado", "Done and paid"],
          ["Hecho y pendiente", "Done and unpaid"],
          ["Hecho y abonado", "Done with a partial payment"],
          ["Deshacer Hecho", "Undo Done"],
          ["Sin confirmación extra", "No extra confirmation"],
        ],
      },
      {
        id: "todos",
        title: ["Todos: cerrar el día", "All: close the day"],
        sum: ["Al final del día, marca quién pagó en un solo paso.", "At day's end, mark who paid in one step."],
        what: [
          "Cierra todos los patios de hoy de una vez: eliges quién pagó o abonó y el resto queda pendiente.",
          "Closes all of today's yards at once: you choose who paid or left a partial, and the rest stay unpaid.",
        ],
        how: [
          "Toca Todos en el bloque Hoy (sale cuando quedan 2 o más patios pendientes).\nSe abre ¿Quién pagó hoy? con cada patio y su precio.\nCada patio empieza como Pagó si paga el mismo día, o como Pendiente si se le acumula; cámbialo si hace falta. Abonó pide el monto.\nConfirma: cada patio se marca Hecho con su camino y suena un ding.",
          "Tap All in the Today block (it shows when 2 or more yards are pending).\nWho paid today? opens with each yard and its price.\nEach yard starts as Paid if they pay the same day, or Unpaid if it adds up; change it if needed. Partial asks for the amount.\nConfirm: each yard is marked Done by its path and a ding plays.",
        ],
        calc: [
          "Al cerrar: un patio en Pagó cobra su precio entero; en Abonó cobra el abono y el resto (precio menos abono) pasa a su deuda; en Pendiente, el precio entero pasa a su deuda.\nLo que pasa a deuda al cerrar es lo que después suma Por cobrar.",
          "At the close: a yard on Paid collects its full price; on Partial it collects the part payment and the rest (price minus part payment) goes to their debt; on Unpaid, the full price goes to their debt.\nWhat moves into debt at the close is what later adds up in To collect.",
        ],
        example: [
          "Terminas 8 patios. Seis pagaron en efectivo, Kevin abonó $20 de $50 y Luis paga a fin de mes. En Todos revisas: seis en Pagó, Kevin en Abonó con 20, y Luis en Pendiente. Un toque y el día queda cerrado: los $40 de Luis y los $30 que le faltan a Kevin pasan a Por cobrar.",
          "You finish 8 yards. Six paid cash, Kevin gave $20 of $50, and Luis pays at month end. In All you check: six on Paid, Kevin on Partial with 20, and Luis on Unpaid. One tap and the day is closed: Luis's $40 and the $30 Kevin still owes go to To collect.",
        ],
        cases: [
          "Dejaste Abonó sin monto: Brizna te pide escribirlo antes de cerrar.\nUn patio no se hizo: no uses Todos para él; pásalo a otro día primero.\nTe equivocaste en uno: abre Hechos hoy y usa Deshacer Hecho solo en ese patio.\nEl ding molesta: en Ajustes, Sonidos, se baja o se apaga. Cada Hecho suena más bajito que el cierre.",
          "You left Partial without an amount: Brizna asks for it before closing.\nA yard was not done: do not use All for it; move it first.\nYou got one wrong: open Done today and use Undo Done on that yard only.\nThe ding bothers you: lower it or turn it off in Settings, Sounds. Each Done plays softer than the close.",
        ],
        mistake: [
          "Cerrar con Todos antes de pasar los patios que no hiciste: quedarían marcados Hecho y sumarían deuda.",
          "Closing with All before moving the yards you skipped: they would be marked Done and add debt.",
        ],
        related: ["hecho", "pasar-pendientes", "por-cobrar"],
        go: { to: "/", where: ["Hoy", "Today"] },
        terms: [["¿Quién pagó hoy?", "Who paid today?"], ["Sonidos", "Sounds"], ["Ding", "Ding"]],
      },
      {
        id: "deshacer",
        title: ["Deshacer y Rehacer", "Undo and Redo"],
        sum: ["Volver atrás un cambio reciente, sin cazarlo por la app.", "Taking back a recent change, without hunting through the app."],
        what: [
          "Las flechas de Deshacer y Rehacer, arriba, vuelven atrás el cambio más reciente y lo reaplican. Brizna guarda los últimos 20 cambios de la sesión.",
          "The Undo and Redo arrows, at the top, take back the most recent change and apply it again. Brizna keeps the last 20 changes of the session.",
        ],
        how: [
          "Haz un cambio: un pago, un cliente nuevo o editado, unir dos duplicados.\nToca la flecha de Deshacer, arriba: la ventana nombra el cambio que se va a deshacer.\nConfirma y el cambio se revierte.\nCon la otra flecha, Rehacer, el cambio vuelve tal como estaba.",
          "Make a change: a payment, a new or edited client, merging two duplicates.\nTap the Undo arrow, at the top: the window names the change about to be undone.\nConfirm and the change is reversed.\nWith the other arrow, Redo, the change comes back just as it was.",
        ],
        calc: [
          "La pila guarda 20 cambios y vive solo en la memoria de la sesión: si cierras la app, amanece vacía. Deshacer pregunta antes de actuar, salvo en Bloc y Fichero, donde las flechas actúan directo. Perdonar tiene su propio Deshacer en Cobros, aparte de esta pila.",
          "The stack keeps 20 changes and lives only in the session's memory: close the app and it wakes up empty. Undo asks before acting, except in Notepad and File cabinet, where the arrows act directly. Forgive has its own Undo in Payments, apart from this stack.",
        ],
        example: [
          "Registras un pago de $50 en el cliente equivocado. Tocas Deshacer, confirmas, y el pago se quita: la deuda vuelve a como estaba, sin abrir ninguna ficha. Si el equivocado eras tú al deshacer, Rehacer lo pone otra vez.",
          "You record a $50 payment on the wrong client. You tap Undo, confirm, and the payment is removed: the debt goes back to how it was, without opening any file. If undoing was the mistake, Redo puts it back.",
        ],
        cases: [
          "Cierras la app y la reabres: la pila está vacía; lo guardado se corrige en su sitio, no desde aquí.\nLo que dice «para siempre» (Eliminar, Vaciar papelera) no entra en la pila: no tiene vuelta.\nUn toque sin querer en Bloc: Deshacer actúa sin preguntar, para no estorbar la escritura.",
          "You close the app and reopen it: the stack is empty; saved things get fixed in their place, not from here.\nAnything that says “forever” (Delete, Empty trash) never enters the stack: there is no way back.\nAn accidental tap in Notepad: Undo acts without asking, so it never gets in the way of writing.",
        ],
        mistake: [
          "Creer que Deshacer es un historial eterno: son 20 cambios y solo de esta sesión; el rastro largo vive en Cambios hechos, en la ficha.",
          "Thinking Undo is an eternal history: it is 20 changes and only from this session; the long trail lives in Changes made, on the file.",
        ],
        related: ["cambios-hechos", "perdonado", "movimientos"],
        go: { to: "/", where: ["Arriba, junto al título", "At the top, next to the title"] },
        terms: [["Deshacer", "Undo"], ["Rehacer", "Redo"]],
      },
      {
        id: "parar-dia",
        title: ["Parar el día y sus razones", "Stopping and reasons"],
        sum: ["Lluvia u otra razón: lo pendiente pasa al siguiente día abierto.", "Rain or another reason: what is pending moves to the next open day."],
        what: [
          "Para el trabajo de hoy por lluvia u otra razón. Lo pendiente pasa al siguiente día abierto.",
          "Stops today's work for rain or another reason. What is pending moves to the next open day.",
        ],
        how: [
          "En Hoy toca Parar y elige la razón: lluvia, médico, dentista u otra escrita a mano.\nLos patios de hoy que siguen pendientes pasan al siguiente día abierto (salta días libres y los días que casi nunca se trabajan).\nTu salida queda a la hora exacta en que paraste.\nSale Mensajes listos por la lluvia: un texto para cada cliente movido. Tú envías cada mensaje.\nLa razón queda en esa fecha de la Agenda y en Estudio.",
          "On Today tap Stop and pick the reason: rain, doctor, dentist, or one you type.\nToday's still-pending yards move to the next open day (skipping days off and almost-never days).\nYour clock-out is set to the exact time you stopped.\nMessages ready for the rain appears: a text for each moved client. You send each message.\nThe reason stays on that date in the Schedule and in Stats.",
        ],
        calc: [
          "Días parados (Estudio) cuenta este año los días con una razón de parada, agrupados por razón.\nPor qué se pospuso (Estudio) cuenta, en los últimos 90 días, los patios movidos con una razón: lluvia, día libre o la que escribiste al pasarlos.",
          "Stopped days (Stats) counts this year's days with a stop reason, grouped by reason.\nWhy it was postponed (Stats) counts, over the last 90 days, the yards moved with a reason: rain, day off, or the one you typed when moving them.",
        ],
        example: [
          "Miércoles, 1:40 de la tarde: cae un aguacero y te quedan 4 patios. Tocas Parar, Lluvia. Los 4 pasan al jueves, tu salida queda a la 1:40 y tus horas del día cuentan solo hasta ahí. En la Agenda, el miércoles dice ¿Por qué no se trabajó? Lluvia, con los 4 nombres.",
          "Wednesday, 1:40 pm: a downpour hits with 4 yards left. You tap Stop, Rain. The 4 move to Thursday, your clock-out is 1:40, and the day's hours count only up to then. In the Schedule, Wednesday shows Why was this day not worked? Rain, with the 4 names.",
        ],
        cases: [
          "El jueves es día libre: los patios saltan al viernes.\nYa marcaste Hecho a algunos: esos se quedan en hoy; solo se mueven los pendientes.\nUn cliente en pausa: no se mueve porque no tiene cortes.\nEl día se trabajó normal: la fecha no muestra ningún reporte.",
          "Thursday is a day off: the yards jump to Friday.\nYou already marked some Done: those stay today; only pending yards move.\nA paused client: nothing moves because they have no cuts.\nThe day was worked as usual: the date shows no report.",
        ],
        mistake: [
          "Usar Parar para mover a una fecha concreta: Parar siempre elige el siguiente día abierto. Para elegir el día, usa Pasar los de hoy.",
          "Using Stop to move to a specific date: Stop always picks the next open day. To choose the day, use Move today's jobs.",
        ],
        related: ["pasar-pendientes", "dias-libres", "horas", "clima"],
        go: { to: "/", where: ["Hoy", "Today"] },
        terms: [
          ["Parar por lluvia", "Stop for rain"],
          ["Lluvia", "Rain"],
          ["Días parados", "Stopped days"],
          ["Por qué se pospuso", "Why it was postponed"],
          ["¿Por qué no se trabajó?", "Why was this day not worked?"],
        ],
      },
      {
        id: "pasar-pendientes",
        title: ["Pasar trabajo a otro día", "Move work to another day"],
        sum: ["Mueve lo que falta de hoy, o lo atrasado, al día que elijas.", "Moves what is left today, or the late work, to a day you choose."],
        what: [
          "Pasa los patios de hoy que siguen pendientes al día que elijas. No se cobra nada al moverlos.",
          "Moves today's still-pending yards to the day you choose. Nothing is collected by moving them.",
        ],
        how: [
          "Pasar los de hoy: mueve solo los pendientes con fecha de hoy.\nPasar el trabajo atrasado: mueve todos los pendientes con fecha anterior a hoy.\nElige el día y, si quieres, escribe una razón (hasta 80 letras).\nCada patio recuerda su fecha original, así puedes usar Deshacer pospuesto en su tarjeta.",
          "Move today's jobs: moves only the pending yards dated today.\nMove the late work: moves every pending yard dated before today.\nPick the day and, if you like, type a reason (up to 80 letters).\nEach yard remembers its original date, so you can use Undo postpone on its card.",
        ],
        calc: [
          "Si un cliente ya tiene un corte en el día elegido, ese patio pasa al día siguiente libre para él (hasta 21 días). La razón cuenta en Estudio, Por qué se pospuso.",
          "If a client already has a cut on the chosen day, that yard goes to their next free day (up to 21 days). The reason counts in Stats, Why it was postponed.",
        ],
        example: [
          "Sábado: cortaste medio día porque se rompió la cuchilla. Quedan 5 patios. Pasar los de hoy al lunes con la razón Cuchilla rota: los 5 salen el lunes y el sábado queda limpio. Si la próxima semana ves a uno que no iba ahí, Deshacer pospuesto lo devuelve.",
          "Saturday: you cut half a day because the blade broke. 5 yards are left. Move today's jobs to Monday with the reason Broken blade: the 5 show on Monday and Saturday is clear. If one didn't belong there, Undo postpone sends it back.",
        ],
        cases: [
          "Ya marcaste Hecho a algunos: no se mueven.\nEliges un domingo o un día libre: la app pregunta antes, y si lo confirmas se respeta tu elección; el día libre solo bloquea la agenda automática.\nUn corte movido no se vuelve a crear en su fecha original.",
          "Some are already Done: they do not move.\nYou pick a Sunday or a day off: the app asks first, and if you confirm, your choice is kept; a day off only blocks the automatic schedule.\nA moved cut is not created again on its original date.",
        ],
        mistake: [
          "Usar Todos para cerrar el día antes de pasar lo que no hiciste: quedaría como hecho y con deuda.",
          "Using All to close the day before moving what you skipped: it would end up done and owed.",
        ],
        related: ["parar-dia", "hoy", "agenda", "vacaciones"],
        go: { to: "/", where: ["Hoy", "Today"] },
        terms: [["Pasar los de hoy", "Move today's jobs"], ["Trabajo atrasado", "Late work"], ["Trabajo acumulado", "Accumulated work"], ["Deshacer pospuesto", "Undo postpone"]],
      },
      {
        id: "horas",
        title: ["Horas de trabajo", "Work hours"],
        sum: ["Tu entrada y salida, para saber cuánto ganas por hora.", "Your clock-in and clock-out, to know what you earn per hour."],
        what: ["Si no cambias la hora, queda el horario de Ajustes.", "If you do not change the time, the hours from Settings are used."],
        how: [
          "El horario de siempre es 8:00 a 5:30; se cambia en Ajustes, Horas de trabajo.\nEn Hoy puedes marcar entrada o salida: elige ahora o el horario de siempre.\nAl final del día, Sí, las trabajé confirma el día.\nParar el día pone la salida a la hora en que paraste.",
          "The usual hours are 8:00 to 5:30; change them in Settings, Work hours.\nOn Today you can clock in or out: choose now or the usual hours.\nAt day's end, Yes, I worked them confirms the day.\nStop the day sets clock-out to the time you stopped.",
        ],
        calc: [
          "$ por hora usa solo días confirmados. Un día sin confirmar de antes de ayer se confirma solo con el horario de Ajustes. Un turno de 18 horas o más no cuenta.",
          "$ per hour uses confirmed days only. An unconfirmed day from before yesterday is confirmed on its own with the Settings hours. A shift of 18 hours or more does not count.",
        ],
        example: [
          "Entras a las 7:15 en vez de 8:00 y sales a las 4:00. Marcas entrada ahora a las 7:15 y salida ahora a las 4:00: son 8 h 45 min. Si ese día cobraste $350, tu día dejó unos $40 por hora.",
          "You start at 7:15 instead of 8:00 and finish at 4:00. You clock in now at 7:15 and out now at 4:00: 8 h 45 min. If you collected $350 that day, it paid about $40 an hour.",
        ],
        cases: [
          "Olvidaste confirmar ayer: hoy todavía puedes; pasado mañana se toma el horario de Ajustes.\nNo abriste la app un día: ese día no tiene horas.\nCambias el horario en Ajustes: vale para los días que no tocaste a mano.",
          "You forgot to confirm yesterday: you still can today; the day after, the Settings hours are used.\nYou did not open the app one day: that day has no hours.\nYou change the hours in Settings: it applies to days you did not set by hand.",
        ],
        related: ["por-hora", "parar-dia", "ajustes-usuales"],
        go: { to: "/ajustes", focus: "aj-horas", where: ["Ajustes, Horas de trabajo", "Settings, Work hours"] },
        terms: [["Entrada", "Clock-in"], ["Salida", "Clock-out"]],
      },
      {
        id: "ejemplo",
        title: ["Datos de ejemplo", "Sample data"],
        sum: ["Un negocio de ejemplo para ver la app en acción.", "A sample business to see the app in action."],
        what: [
          "Carga un negocio de ejemplo para probar la app. Al quitarlo, lo tuyo se queda.",
          "Loads a sample business to try the app. When you remove it, your own data stays.",
        ],
        how: [
          "En Ajustes, Datos de ejemplo, toca Cargar ejemplo y confirma.\nSe crean 14 clientes de Miami con dos meses de cortes, pagos, abonos, adelantos, una deuda perdonada, una parada por lluvia, horas, notas y metas.\nArriba aparece Ejemplo mientras está cargado.\nQuitar ejemplo borra exactamente lo que se creó.",
          "In Settings, Sample data, tap Load sample and confirm.\n14 Miami clients are created with two months of cuts, payments, partials, advances, one forgiven debt, a rain stop, hours, notes, and goals.\nSample shows at the top while it is loaded.\nRemove sample deletes exactly what was created.",
        ],
        calc: [
          "Cada cliente de ejemplo lleva una marca interna; al quitar, se borran esos clientes con sus cortes, pagos y notas, y las horas, notas del día y metas que el ejemplo añadió, solo si siguen tal como se crearon.",
          "Each sample client carries an internal mark; removing deletes those clients with their cuts, payments, and notes, plus the hours, day notes, and goals the sample added, only if they are still as created.",
        ],
        example: [
          "Quieres ver cómo luce Cobros con gente que debe. Cargas el ejemplo: Robert Miller debe dos semanas por Zelle, Luis Hernández paga a fin de mes y María González paga en efectivo con propina. Juegas, marcas Hecho, y al terminar tocas Quitar ejemplo.",
          "You want to see Payments with people who owe. You load the sample: Robert Miller owes two weeks by Zelle, Luis Hernández pays at month end, and María González pays cash with tips. You play, mark Done, and when finished tap Remove sample.",
        ],
        cases: [
          "Marcaste Hecho o cobraste a un cliente de ejemplo: eso se va con él al quitar.\nCambiaste a mano las horas de un día del ejemplo: ese día se queda, porque ya es tuyo.\nTocas Cargar ejemplo otra vez: dice que ya está cargado y no duplica nada.",
          "You marked Done or collected on a sample client: it goes with them on removal.\nYou changed a sample day's hours by hand: that day stays, because it is now yours.\nYou tap Load sample again: it says it is already loaded and duplicates nothing.",
        ],
        mistake: [
          "Mezclar clientes reales con el ejemplo y luego quitarlo esperando que se queden los cobros hechos a clientes de ejemplo.",
          "Mixing real clients with the sample and then removing it, expecting payments on sample clients to stay.",
        ],
        related: ["copia", "por-cobrar", "estudio"],
        go: { to: "/ajustes", focus: "aj-ejemplo", where: ["Ajustes, Datos de ejemplo", "Settings, Sample data"] },
        terms: [["Ejemplo", "Sample"], ["Cargar ejemplo", "Load sample"], ["Quitar ejemplo", "Remove sample"]],
      },
    ],
  },

  /* ------------------------------------------------------------------ 2 */
  {
    id: "clientes",
    title: ["Clientes", "Clients"],
    intro: ["La lista, la ficha y cómo se cobra a cada uno.", "The list, the file, and how each one pays."],
    topics: [
      {
        id: "clientes-filtros",
        title: ["Filtros y conteo", "Filters and counts"],
        sum: ["Muestra un solo tipo de cliente y cuántos hay.", "Shows one kind of client and how many there are."],
        what: [
          "Sirven para ver un tipo de cliente: los de la ruta, los que deben, los casos aparte o el archivo.",
          "They show one kind of client: the route, people who owe, special cases, or the archive.",
        ],
        how: [
          "Toca el embudo y elige un filtro; cada uno trae su propia explicación.\nArriba, el conteo muestra Permanentes, Una vez, Juntos y Archivos; cada número abre esa lista.\nLa lupa busca por nombre, teléfono, dirección o pista dentro del filtro que elegiste.",
          "Tap the funnel and pick a filter; each one has its own explanation.\nOn top, the counts show Regular, One-time, Together, and Archive; each number opens that list.\nThe magnifying glass searches by name, phone, address, or cue inside the filter you chose.",
        ],
        calc: [
          "Activos y Juntos: todos los que siguen en la ruta (regulares y de una vez).\nCon saldo: clientes activos que deben más de $0 (el archivado no sale aquí: su deuda vive en Archivos y en su ficha).\nCasos especiales: 3 o más cortes este mes, o un trabajo extra este mes.\nAlto riesgo: pasaron alguno de tus límites de Ajustes (días, monto o cortes sin pagar).\nLista negra: no entran en la agenda automática.",
          "Active and Together: everyone still on the route (regular and one-time).\nWith a balance: active clients who owe more than $0 (an archived client does not show here: their debt lives in Archive and on their file).\nSpecial cases: 3 or more cuts this month, or an extra job this month.\nHigh risk: they passed one of your Settings limits (days, amount, or unpaid cuts).\nBlacklist: they never enter the automatic schedule.",
        ],
        example: [
          "Tienes 38 clientes: 31 permanentes, 7 de una vez y 4 en el archivo. El lunes por la mañana eliges Con saldo: salen 6 nombres, ordenados por lo que deben, y llamas primero al de arriba.",
          "You have 38 clients: 31 regular, 7 one-time, and 4 archived. Monday morning you pick With a balance: 6 names show, sorted by what they owe, and you call the top one first.",
        ],
        cases: [
          "Un cliente archivado todavía debe: su deuda sale de Por cobrar y de Con saldo mientras esté de baja; la encuentras en Archivos y en su ficha, y todo vuelve al reactivarlo.\nPones a alguien en la lista negra: sus trabajos pendientes se quitan y no vuelven solos.",
          "An archived client still owes: their debt leaves To collect and With a balance while they are off; you find it in Archive and on their file, and it all comes back when you reactivate them.\nYou blacklist someone: their pending jobs are removed and do not come back on their own.",
        ],
        related: ["lista-clientes", "archivo", "espera", "tipo-cliente"],
        go: { to: "/clientes", where: ["Clientes, el embudo", "Clients, the funnel"] },
        terms: [["Activos", "Active"], ["Embudo", "Funnel"], ["Inventario", "Inventory"], ["Permanentes", "Regular"], ["Juntos", "Together"], ["Casos especiales", "Special cases"], ["Lista negra", "Blacklist"], ["Con saldo", "With a balance"]],
      },
      {
        id: "clientes-repetidos",
        title: ["Clientes repetidos", "Duplicate clients"],
        sum: ["Antes de guardar a alguien que ya tienes, Brizna te los muestra lado a lado.", "Before you save someone you already have, Brizna shows both side by side."],
        what: [
          "Se parecen en el nombre, el teléfono o la dirección. Compara y elige Usar existente, Es otro cliente o Unir; nada se une solo.",
          "They look alike in name, phone or address. Compare and choose Use existing, Another client or Merge; nothing merges by itself.",
        ],
        how: [
          "Al guardar un cliente nuevo, al editar el nombre, el teléfono o la dirección, al importar contactos y en cada fila de Añadir varios, Brizna busca parecidos entre todos tus clientes, también los de Archivos.\nSi hay uno, sale ¿Es el mismo cliente?: el tuyo a la izquierda y el que ya existe a la derecha, con teléfono, dirección, precio, cortes y deuda; lo que coincide va marcado con un visto.\nToca Usar existente para no crear otro, Es otro cliente para seguir, o Unir para juntar los dos.\nEn Clientes, abre Inventario de clientes: si hay posibles repetidos sale una línea; toca Revisar para verlos por parejas.",
          "When you save a new client, edit the name, phone or address, import contacts, and on each row of Add several, Brizna looks for look-alikes among all your clients, archived ones too.\nIf there is one, Is it the same client? opens: yours on the left and the existing one on the right, with phone, address, price, cuts and debt; what matches carries a check.\nTap Use existing to not make another, Another client to go on, or Merge to join both.\nIn Clients, open Client inventory: if there are possible duplicates a line shows; tap Review to see them in pairs.",
        ],
        calc: [
          "Nombre: igual sin contar acentos, mayúsculas, espacios ni signos; o casi igual (las mismas palabras en otro orden, o una letra distinta en nombres largos).\nTeléfono: los últimos 10 dígitos.\nDirección: el número y la calle, con St, Ave, SW y demás abreviaturas igualadas.\nUnir: antes se guarda una copia de seguridad. Cortes hechos, pagos, fotos y notas enlazadas pasan al que queda; los cortes pendientes del otro se quitan como al archivar; si los dos tienen un corte el mismo día, ese queda con el archivado. Su deuda y su crédito se suman al que queda, y el teléfono o la dirección que faltaban se copian.\nDeshacer: en el aviso o en Cambios hechos de cualquiera de los dos; todo vuelve a su cliente por su número.",
          "Name: equal ignoring accents, capitals, spaces and signs; or almost equal (the same words in another order, or one letter off on long names).\nPhone: the last 10 digits.\nAddress: the number and the street, with St, Ave, SW and other abbreviations matched.\nMerge: a backup is saved first. Done cuts, payments, photos and linked notes move to the one that stays; the other's pending cuts are cleared as archiving does; if both have a cut on the same day, that one stays with the archived client. Its debt and credit are added to the one that stays, and a missing phone or address is copied.\nUndo: in the notice or in Changes made of either one; everything goes back to its client by its number.",
        ],
        example: [
          "Escribes Jose Perez para un patio nuevo. Ya tienes a José Pérez con el (305) 555-0142 y 40 cortes. Sale ¿Es el mismo cliente? con los dos teléfonos lado a lado; es él, tocas Usar existente y se abre su ficha.",
          "You type Jose Perez for a new yard. You already have José Pérez at (305) 555-0142 with 40 cuts. Is it the same client? shows both phones side by side; it is him, you tap Use existing and his file opens.",
        ],
        cases: [
          "Dos patios del mismo dueño (mismo teléfono): toca Es otro cliente; la revisión ya no los vuelve a juntar.\nUniste por error: toca Deshacer en el aviso, o Deshacer unión en Cambios hechos.\nEn Añadir varios un nombre sale dos veces: la fila repetida dice Repetido en esta lista y Quitar la saca.",
          "Two yards of the same owner (same phone): tap Another client; the review no longer pairs them.\nYou merged by mistake: tap Undo in the notice, or Undo merge in Changes made.\nIn Add several a name shows twice: the repeated row says Repeated in this list and Remove takes it out.",
        ],
        mistake: [
          "Unir dos patios distintos de un mismo dueño: sus cortes quedan en una sola ficha. Si cada patio tiene su precio y su día, son dos clientes.",
          "Merging two different yards of one owner: their cuts end up in one file. If each yard has its own price and day, they are two clients.",
        ],
        related: ["lista-clientes", "archivo", "cambios-hechos"],
        go: { to: "/clientes", focus: "inventario", where: ["Clientes, Inventario de clientes", "Clients, Client inventory"] },
        terms: [["Repetidos", "Duplicates"], ["Unir", "Merge"], ["Usar existente", "Use existing"], ["Es otro cliente", "Another client"]],
      },
      {
        id: "anadir-varios",
        title: ["Añadir varios", "Add several"],
        sum: ["Dar de alta muchos clientes de una vez, nombre por nombre.", "Adding many clients at once, name by name."],
        what: [
          "Añadir varios da de alta hasta 40 clientes de una sentada: pegas los nombres, uno por línea, y luego completas los datos de cada uno en la lista.",
          "Add several enters up to 40 clients in one sitting: you paste the names, one per line, then fill in each one's details in the list.",
        ],
        how: [
          "En Cliente nuevo, toca Añadir varios.\nEscribe o pega un nombre por línea, hasta 40.\nToca Continuar: Brizna arma una lista con todos; cada fila nace con precio $30 e inicio hoy.\nCompleta cada fila: teléfono, dirección, precio, cortes al mes y deuda anterior si trae.\nAl guardar, entran todos de una vez y la agenda los siembra como a cualquier cliente nuevo.",
          "In New client, tap Add several.\nType or paste one name per line, up to 40.\nTap Continue: Brizna builds a list with all of them; each row starts with a $30 price and today as the start.\nFill in each row: phone, address, price, cuts per month, and earlier debt if they bring any.\nOn save, they all go in at once and the schedule seeds them like any new client.",
        ],
        calc: [
          "El tope es 40 por tanda para que la lista se pueda revisar nombre a nombre. Los nombres repetidos dentro de lo pegado entran una sola vez. La lista revisa cada fila contra tus clientes, igual que el alta de uno solo.",
          "The cap is 40 per batch so the list can be checked name by name. Repeated names inside what you paste go in only once. The list checks every row against your clients, just like a single sign-up.",
        ],
        example: [
          "Te pasan 12 vecinos nuevos en un mensaje. Los pegas en Añadir varios, tocas Continuar, ajustas el precio de tres que no son $30 y guardas: los 12 quedan dados de alta y su primer corte ya tiene día.",
          "Someone sends you 12 new neighbors in a message. You paste them into Add several, tap Continue, adjust the price on three that are not $30, and save: all 12 are entered and their first cut already has a day.",
        ],
        cases: [
          "Pegas 45 nombres: entran los primeros 40 y el aviso dice que el resto quedó fuera; añádelos en otra tanda.\nUna fila se parece a un cliente que ya tienes: Brizna lo marca como posible repetido para que decidas tú.\nSales a mitad de la tanda: Brizna pregunta si sales sin guardar; lo no guardado se pierde.",
          "You paste 45 names: the first 40 go in and a notice says the rest were left out; add them in another batch.\nA row looks like a client you already have: Brizna flags it as a possible duplicate so you decide.\nYou leave in the middle of the batch: Brizna asks if you are leaving without saving; unsaved work is lost.",
        ],
        mistake: [
          "Pegar nombre, teléfono y dirección en la misma línea: la caja es solo de nombres, uno por línea; lo demás va en cada fila de la lista.",
          "Pasting name, phone, and address on the same line: the box is for names only, one per line; the rest goes in each row of the list.",
        ],
        related: ["clientes-repetidos", "tipo-cliente", "frecuencia"],
        go: { to: "/nuevo", where: ["Cliente nuevo, Añadir varios", "New client, Add several"] },
        terms: [["Añadir varios", "Add several"], ["En baches", "In batches"], ["Importar clientes", "Import clients"]],
      },
      {
        id: "escaner",
        title: ["Escanear cuaderno", "Scan notebook"],
        sum: ["Fotografía las páginas de tu cuaderno de papel y Brizna las lee: tú aceptas fila por fila antes de que nada se asiente.", "Photograph your paper notebook pages and Brizna reads them: you accept row by row before anything settles."],
        what: [
          "Escanear cuaderno lee las fotos de tu agenda de papel, día por día, con tu propia clave: pg, NP y las sumas tal como las escribes. Cada entrada leída llega a una cola de revisión y solo se asienta lo que tú aceptas.",
          "Scan notebook reads photos of your paper planner, day by day, in your own shorthand: pg, NP and the sums just as you write them. Every entry read lands in a review queue and only what you accept settles.",
        ],
        how: [
          "En Cliente nuevo, arriba, toca Escanear cuaderno.\\nDi qué traen las páginas: trabajo de clientes que ya tienes, o clientes nuevos.\\nFotografía las páginas en orden con la cámara de la app, sin salir de ella, tráelas desde la galería, o abre un cuaderno digital en PDF desde Archivos y cada página entra como una foto; hasta 10 por lote, y las fotos se quedan visibles mientras sigues: toca una para verla en grande.\\nToca Leer páginas: cada página se lee por mitades para no perder ninguna celda.\\nRevisa la cola: la duda va primero. Corrige el texto si hace falta, acepta o descarta cada fila.\\nToca Asentar: los pagos aceptados entran como pagos, los nombres nuevos se dan de alta y el resto queda como nota en la libreta.\\nLas fotos se convierten al entrar al lote y se reducen a la medida de lectura; también las del formato de tu teléfono (HEIC) y las TIFF, que se convierten en el aparato. La conversión se ve en pantalla mientras corre, cada foto entra al terminar la suya, y la que pasa del límite se detiene y te avisa. Lo que no se reconoce a la primera se intenta convertir igual antes de rendirse. La que ni aun así se puede abrir no entra, y el aviso nombra su formato. Al leer, la pantalla cuenta las fotos, las mitades y los segundos mientras trabaja, lee dos fotos a la vez y reintenta cada mitad que se cae.\\nCada lectura tiene un límite de tiempo: si una página tarda demasiado, la lectura se detiene con aviso y las fotos se quedan en el lote.",
          "In New client, at the top, tap Scan notebook.\\nSay what the pages hold: work for clients you already have, or new clients.\\nPhotograph the pages in order with the app's own camera, without leaving it, bring them from the gallery, or open a digital notebook as a PDF from Files and each page comes in as a photo; up to 10 per batch, and the photos stay visible while you keep going: tap one to see it large.\\nTap Read pages: each page is read in halves so no day cell is lost.\\nWork the queue: doubts come first. Fix the text if needed, accept or discard each row.\\nTap Settle: accepted payments go in as payments, new names are signed up, and the rest lands as a note in the notebook.\\nPhotos are converted as they enter the batch and shrunk to reading size; your phone's own format (HEIC) and TIFF too, converted on the device. The conversion shows on screen while it runs, each photo enters as its own finishes, and one that passes the limit stops and tells you. What is not recognized at first is tried for conversion anyway before giving up. One that still cannot be opened does not enter, and the notice names its format. While reading, the screen counts the photos, the halves and the seconds as it works, reads two photos at a time and retries each half that falls.\\nEach reading has a time limit: if a page takes too long, the reading stops with a notice and the photos stay in the batch.",
        ],
        calc: [
          "Una cadena de sumas limpia (90+60+2x30=210) se suma sola. Una cadena con palabras en medio no se suma nunca: vuelve como texto con marca de duda y la decides tú. Un número suelto solo se toma como importe cuando el precio del cliente en el libro, o el precio que el propio lote repite, lo confirma.",
          "A clean sum string (90+60+2x30=210) adds itself. A string with words in between is never summed: it comes back as text flagged unsure and you decide it. A lone number only counts as an amount when the client's price in the book, or the price the batch itself repeats, confirms it.",
        ],
        example: [
          "Tu papá trae el mes en la agenda de papel. Fotografías las cuatro páginas, eliges trabajo de clientes establecidos y lees: la cola trae cada día con sus pg y sus NP. Aceptas los pagos, corriges un nombre que se leyó distinto y descartas una línea tachada: los pagos quedan asentados y la nota del mes queda en la libreta.",
          "Your father keeps the month in a paper planner. You photograph the four pages, choose work for established clients and read: the queue brings every day with its pg and NP marks. You accept the payments, fix one name that read differently and discard a crossed-out line: the payments settle and the month's note lands in the notebook.",
        ],
        cases: [
          "Una entrada está tachada en el papel: llega marcada como tachada y nunca se asienta, aunque la aceptes.\\nUn nombre leído ya está en tu libro: la fila lo dice (En el libro) y asienta sobre esa ficha; nunca se crea un duplicado.\\nEl lector aún no está configurado: la pantalla lo dice tal cual y las fotos no salen del teléfono.",
          "An entry is crossed out on paper: it arrives flagged crossed out and never settles, even if you accept it.\\nA name read is already in your book: the row says so (In the book) and settles onto that file; a duplicate is never created.\\nThe reader is not set up yet: the screen says so plainly and the photos never leave the phone.",
        ],
        mistake: [
          "Fotografiar dos meses mezclados en un lote: la fecha de cada celda sale de la página fotografiada; un lote por mes se revisa mejor y no mezcla precios.",
          "Photographing two months mixed in one batch: each cell's date comes from the page photographed; one batch per month reviews better and does not mix prices.",
        ],
        related: ["anadir-varios", "clientes-repetidos", "notas-cliente"],
        go: { to: "/nuevo", where: ["Cliente nuevo, Escanear cuaderno", "New client, Scan notebook"] },
        terms: [["Escanear cuaderno", "Scan notebook"], ["Cuaderno de papel", "Paper notebook"], ["Leer la agenda", "Read the planner"]],
      },
      {
        id: "lista-clientes",
        title: ["La lista de clientes", "The client list"],
        sum: ["Llamar, escribir o ir con un toque.", "Call, text, or go there in one tap."],
        what: [
          "Los iconos llaman, escriben o abren el mapa. Desliza a la izquierda para dar de baja o borrar.",
          "The icons call, text, or open the map. Swipe left to take them off or delete.",
        ],
        how: [
          "Toca el nombre para abrir la ficha.\nEl teléfono llama, el globo de mensaje escribe y el pin abre el mapa con la dirección.\nDesliza a la izquierda: Dar de baja lo manda al archivo; Borrar lo quita para siempre (siempre pregunta).\nLa pista sale junto al nombre, para distinguir dos patios iguales sin abrir la ficha.",
          "Tap the name to open the file.\nThe phone calls, the bubble writes a message, and the pin opens the map at the address.\nSwipe left: Take off sends them to the archive; Delete removes them forever (it always asks).\nThe cue shows next to the name, to tell two similar yards apart without opening the file.",
        ],
        example: [
          "Tienes dos clientes llamados José. A uno le pones la pista Casa amarilla y al otro Esquina del parque. En la lista ves José · Casa amarilla y José · Esquina del parque, y tocas el pin del correcto para llegar.",
          "You have two clients named José. You give one the cue Yellow house and the other Park corner. The list shows José · Yellow house and José · Park corner, and you tap the right pin to get there.",
        ],
        cases: [
          "No hay dirección: el pin no lleva a ningún lado; añádela en la ficha.\nNo hay teléfono: llamar y escribir no aparecen.\nBorraste a alguien por error: antes de borrar se guarda una copia; puedes recuperarlo desde Copia de seguridad.",
          "No address: the pin goes nowhere; add it on the file.\nNo phone: call and text do not show.\nYou deleted someone by mistake: a copy is saved right before deleting; you can get them back from Backup.",
        ],
        mistake: [
          "Borrar en vez de dar de baja: borrar quita también su historial y sus cifras. Dar de baja los guarda.",
          "Deleting instead of taking off: deleting also removes their history and figures. Taking off keeps them.",
        ],
        related: ["archivo", "clientes-filtros", "notas-cliente"],
        go: { to: "/clientes", focus: "lista-clientes", where: ["Clientes", "Clients"] },
        terms: [["Pista", "Cue"], ["Referencia", "Reference"], ["Dirección", "Address"], ["Mapa", "Map"]],
      },
      {
        id: "archivo",
        title: ["Archivo, altas y bajas", "Archive, new and gone"],
        sum: ["Clientes que ya no atiendes, guardados aparte.", "Clients you no longer serve, kept apart."],
        what: [
          "Los clientes dados de baja, con todos sus datos. Reactivar los vuelve a la agenda; Borrar es para siempre.",
          "Clients taken off the route, with all their data. Reactivate puts them back on the schedule; Delete is forever.",
        ],
        how: [
          "Busca, ordena y selecciona uno o todos.\nReactivar lo devuelve a la ruta y la agenda le arma los cortes desde hoy.\nBorrar pregunta antes y guarda una copia de seguridad justo antes de borrar.",
          "Search, sort, and select one or all.\nReactivate puts them back on the route and the schedule builds their cuts from today.\nDelete asks first and saves a backup right before deleting.",
        ],
        calc: [
          "Al dar de baja se quitan sus cortes pendientes (también los atrasados). Lo que deba sale de Por cobrar mientras esté de baja: su deuda queda guardada en su ficha.\nEn Estudio, Clientes nuevos y bajas: altas son los clientes creados ese mes; bajas, los dados de baja ese mes. Si reactivas a alguien, deja de contar como baja.",
          "Taking someone off removes their pending cuts (late ones too). What they owe leaves To collect while they are off: their debt stays saved on their file.\nIn Stats, New clients and departures: new are clients created that month; departures, those taken off that month. If you reactivate someone, they stop counting as a departure.",
        ],
        example: [
          "En octubre la señora Díaz se muda y te debe $45. La das de baja: desaparecen sus cortes y los $45 salen de Por cobrar (quedan en su ficha y en Archivos; en Con saldo no sale mientras esté de baja). En Estudio, octubre cuenta 1 baja. En marzo vuelve: Reactivar, sus cortes regresan y los $45 vuelven a Por cobrar.",
          "In October Mrs. Díaz moves away owing $45. You take her off: her cuts disappear and the $45 leaves To collect (it stays on her file and in Archive; she does not show under With a balance while she is off). In Stats, October counts 1 departure. In March she returns: Reactivate, her cuts come back and the $45 returns to To collect.",
        ],
        cases: [
          "Reactivas a un cliente con temporada: sus cortes siguen la temporada desde hoy.\nBorras a alguien: antes de borrar, Brizna te dice en voz alta cuánto debe, cuánto tiene a favor y cuántos pagos y visitas se borrarán — incluido el dinero que te prepagó. Para dejar constancia, mejor usa Perdonar y luego dale de baja.",
          "You reactivate a client with a season: their cuts follow the season from today.\nYou delete someone: before deleting, Brizna tells you out loud how much they owe, how much they hold in advance, and how many payments and visits will be deleted — including money they prepaid you. To keep a record, Forgive first, then take them off.",
        ],
        related: ["lista-clientes", "perdonado", "clientes-filtros"],
        go: { to: "/clientes", search: { filter: "inactive" }, where: ["Clientes, filtro Archivos", "Clients, Archive filter"] },
        terms: [["Reactivar", "Reactivate"], ["Dar de baja", "Take off"], ["Altas", "New"], ["Bajas", "Departures"], ["Clientes nuevos y bajas", "New clients and departures"]],
      },
      {
        id: "tipo-cliente",
        title: ["Regular o de una vez", "Regular or one-time"],
        sum: ["Si el patio se repite o es un trabajo suelto.", "Whether the yard repeats or is a single job."],
        what: [
          "Regular: se corta cada cierto tiempo. De una vez: un trabajo suelto que no se repite.",
          "Regular: it is cut on a schedule. One-time: a single job that does not repeat.",
        ],
        how: [
          "En Nuevo cliente elige Tipo.\nRegular: eliges frecuencia y día de inicio, y la agenda arma los cortes sola.\nDe una vez: eliges la fecha y escribes qué hay que hacer; las opciones frecuentes (un corte, una limpieza…) llenan el texto con un toque.\nSe crea un solo trabajo, con el precio que pusiste.",
          "In New client pick Type.\nRegular: choose a frequency and start day, and the schedule builds the cuts itself.\nOne-time: pick the date and type what needs doing; the frequent options (a cut, a cleanup…) fill the text in one tap.\nA single job is created, at the price you set.",
        ],
        example: [
          "Un vecino te pide limpiar su patio lleno de hojas antes de una fiesta el sábado: $120. Lo creas de una vez, para el sábado, con Limpieza. Sale en Hoy ese día, y al marcar Hecho cuenta como trabajo de una vez en Estudio.",
          "A neighbor asks you to clear a leaf-covered yard before a Saturday party: $120. You create it as one-time, for Saturday, with Cleanup. It shows on Today that day, and when marked Done it counts as a one-time job in Stats.",
        ],
        cases: [
          "Sin fecha: el trabajo de una vez queda para hoy.\nEl cliente de una vez quiere repetir: edita la ficha y cámbialo a regular — sus cortes pendientes de antes se quitan y nace la agenda; y si un regular pasa a de una vez, sus cortes futuros se quitan y nace su único trabajo.\nCuando el trabajo de una vez termina y la cuenta queda en cero (sin deuda ni adelanto), el cliente se archiva solo: deja de contar como activo, y lo reactivas cuando quieras.\nAsesor sugiere pasar a los clientes de una vez recientes a un plan cada 2 semanas, con lo que valdría al año.",
          "No date: the one-time job is set for today.\nThe one-time client wants to repeat: edit the file and switch to regular — their old pending cuts are removed and the schedule is born; and if a regular becomes one-time, their future cuts are removed and their single job is born.\nWhen the one-time job ends and the account sits at zero (no debt, no advance), the client archives itself: it stops counting as active, and you can reactivate it any time.\nAdvisor suggests moving recent one-time clients to an every-2-weeks plan, with what it would be worth a year.",
        ],
        related: ["frecuencia", "cobro-cliente", "asesor-pasos"],
        go: { to: "/nuevo", where: ["Nuevo cliente, Tipo", "New client, Type"] },
        terms: [["De una vez", "One-time"], ["¿Qué hay que hacer?", "What needs doing?"], ["Trabajo suelto", "Single job"]],
      },
      {
        id: "deuda-anterior",
        title: ["Deuda anterior", "Earlier debt"],
        sum: ["Lo que ya te debía antes de usar la app.", "What they owed you before the app."],
        what: [
          "Lo que ya te debía antes de entrar en la app. Si no debe nada, déjalo vacío.",
          "What they already owed you before joining the app. If they owe nothing, leave it empty.",
        ],
        how: [
          "Al crear el cliente, escribe el monto en Deuda anterior.\nEse monto pasa a Por cobrar desde el primer día.\nSe cobra como cualquier deuda: Pagado, abono o Perdonar.",
          "When you create the client, type the amount in Earlier debt.\nThat amount goes to To collect from day one.\nIt is collected like any debt: Paid, partial, or Forgive.",
        ],
        calc: [
          "No cuenta como dinero cobrado ni como trabajo hecho. En Estudio, Quién te debe, la parte que no cubren sus cortes anotados sale aparte como Saldo inicial.",
          "It does not count as money collected or work done. In Stats, Who owes you, the part not covered by recorded cuts shows apart as Opening balance.",
        ],
        example: [
          "Empiezas con Brizna y el señor Ortiz te debe $80 de dos cortes de agosto. Lo creas con Deuda anterior 80. En Por cobrar sale con $80, y en Quién te debe esos $80 van en Saldo inicial, no en 0–30 días.",
          "You start with Brizna and Mr. Ortiz owes $80 from two August cuts. You create him with Earlier debt 80. He shows with $80 in To collect, and in Who owes you those $80 sit in Opening balance, not 0–30 days.",
        ],
        mistake: [
          "Anotar la deuda vieja como un corte de hoy: inflaría el trabajo hecho y el ingreso del mes.",
          "Entering old debt as today's cut: it would inflate work done and the month's income.",
        ],
        related: ["ficha-deuda", "quien-debe", "por-cobrar"],
        go: { to: "/nuevo", where: ["Nuevo cliente", "New client"] },
        terms: [["Saldo inicial", "Opening balance"]],
      },
      {
        id: "frecuencia",
        title: ["Frecuencia y día de inicio", "Frequency and start day"],
        sum: ["Cada cuánto se corta; la agenda se arma sola.", "How often it is cut; the schedule builds itself."],
        what: [
          "Cada cuánto se corta este patio. A partir del día de inicio, la app arma sola los siguientes cortes.",
          "How often this yard is cut. From the start day, the app builds the next cuts on its own.",
        ],
        how: [
          "Elige una frecuencia: 1 vez al mes, cada 2 semanas, 3 veces al mes, cada semana, 2 veces por semana o Personalizada (cada cuántos días).\nElige el día de inicio: ese es el primer corte y fija el día de la semana.\nLa agenda crea los cortes hasta los Meses por delante de Ajustes (12 de siempre).",
          "Pick a frequency: once a month, every 2 weeks, 3 times a month, every week, twice a week, or Custom (every so many days).\nPick the start day: that is the first cut and it sets the weekday.\nThe schedule creates cuts up to Months ahead in Settings (12 by default).",
        ],
        calc: [
          "Cada semana: cada 7 días. Cada 2 semanas: cada 14. 3 veces al mes: cada 10. 1 vez al mes: el mismo día de cada mes. 2 veces por semana: los dos días que elijas. Personalizada: cada N días desde el inicio.\nSi un corte cae en un día libre o en uno que casi nunca se trabaja, pasa al siguiente día abierto.",
          "Every week: every 7 days. Every 2 weeks: every 14. 3 times a month: every 10. Once a month: the same day each month. Twice a week: the two days you pick. Custom: every N days from the start.\nIf a cut falls on a day off or an almost-never day, it moves to the next open day.",
        ],
        example: [
          "Nuevo cliente, cada 2 semanas, inicio jueves 6 de noviembre. Cortes: 6 y 20 de noviembre, 4 y 18 de diciembre… Si el 20 marcas día libre, ese corte pasa al viernes 21.",
          "New client, every 2 weeks, start Thursday November 6. Cuts: November 6 and 20, December 4 and 18… If you mark the 20th as a day off, that cut moves to Friday the 21st.",
        ],
        cases: [
          "Cambias la frecuencia o el día después: los cortes pendientes desde hoy se rehacen con el nuevo ritmo; los ya hechos no cambian.\nMoviste un corte a mano: se queda donde lo pusiste, salvo que luego cambies la frecuencia o el día; entonces se rehace con los demás.\nHay temporada activa: dentro de esas fechas manda la temporada.",
          "You change the frequency or day later: pending cuts from today are rebuilt with the new pace; finished ones do not change.\nYou moved a cut by hand: it stays where you put it, unless you later change the frequency or day; then it is rebuilt with the rest.\nA season is on: inside those dates the season rules.",
        ],
        mistake: [
          "Poner como inicio una fecha vieja esperando cortes atrasados: la agenda solo crea cortes desde hoy.",
          "Setting an old start date expecting late cuts: the schedule only creates cuts from today.",
        ],
        related: ["temporada", "dias-libres", "tipo-cliente"],
        go: { to: "/nuevo", where: ["Nuevo cliente, Frecuencia", "New client, Frequency"] },
        terms: [["Cada cuántos días", "Every how many days"], ["Día de inicio", "Start day"], ["Personalizada", "Custom"]],
      },
      {
        id: "cobro-cliente",
        title: ["Cómo paga el cliente", "How the client pays"],
        sum: ["Se acumula, o paga el mismo día.", "It adds up, or they pay the same day."],
        what: [
          "Si no paga el mismo día, el precio se suma a su cuenta hasta que marques Pagado o Perdonar.\nUn trabajo extra que nace ya hecho sigue la misma regla: si paga el mismo día, nace cobrado; si se acumula, va a su cuenta.",
          "If they do not pay the same day, the price is added to their account until you mark Paid or Forgive.\nAn extra born already done follows the same rule: same-day pay means born paid; if it adds up, it goes to their account.",
        ],
        how: [
          "En la ficha o en Nuevo cliente elige Se acumula o Paga el mismo día.\nSe acumula: cada corte hecho suma su precio a la deuda; tú marcas Pagado cuando te pague.\nPaga el mismo día: en Todos su patio sale ya en Pagó, y con Sin confirmación extra un toque en Hecho lo da por cobrado.\nEl cambio queda anotado en el historial de la ficha.",
          "On the file or in New client choose It adds up or Pays the same day.\nIt adds up: each finished cut adds its price to the debt; you mark Paid when they pay.\nPays the same day: in All their yard starts on Paid, and with No extra confirmation one tap on Done counts it as paid.\nThe change is noted in the file's history.",
        ],
        calc: [
          "La cuenta de cada cliente: suma el precio de cada corte hecho y no pagado, más su deuda anterior si la trae; resta cada pago y cada perdón.\nCon Paga el mismo día el corte nace cobrado y no suma nada.\nSi un pago pasa de lo que debe, lo que sobra queda a favor para el próximo corte.",
          "Each client's account: it adds the price of every finished, unpaid cut, plus their earlier debt if they carry any; it subtracts each payment and each forgiveness.\nWith Pays the same day the cut is born paid and adds nothing.\nIf a payment is more than they owe, the extra stays as credit toward the next cut.",
        ],
        example: [
          "María paga en efectivo al terminar: Paga el mismo día. Robert paga por transferencia cada dos semanas: Se acumula. Tras dos cortes de $60, Robert debe $120; cuando llega su pago, Pagado en la ficha y su deuda vuelve a $0.",
          "María pays cash when you finish: Pays the same day. Robert pays by transfer every two weeks: It adds up. After two $60 cuts, Robert owes $120; when his payment comes, Paid on the file and his debt is back to $0.",
        ],
        cases: [
          "Un cliente que paga el mismo día un día no paga: marca Hecho y pendiente; ese corte sí se suma.\nCambias a Paga el mismo día con deuda vieja: la deuda no se borra; sigue en Por cobrar.\nAgregas varios clientes a la vez: la casilla Paga el mismo día vale para todos los de esa tanda.",
          "A same-day client doesn't pay one day: mark Done and unpaid; that cut is added.\nYou switch to Pays the same day with old debt: the debt is not erased; it stays in To collect.\nYou add several clients at once: the Pays the same day box applies to that whole batch.",
        ],
        related: ["hecho", "ficha-deuda", "todos"],
        go: { to: "/nuevo", where: ["Nuevo cliente, Cobro", "New client, Payment"] },
        terms: [["Se acumula", "It adds up"], ["Paga el mismo día", "Pays the same day"]],
      },
      {
        id: "notas-cliente",
        title: ["Notas y en cada visita", "Notes and every visit"],
        sum: ["Portón, perro, llave: lo que hay que recordar.", "Gate, dog, key: what to remember."],
        what: [
          "Un bloc guardado con el contacto: portón, perro, llave o lo que haya que recordar.",
          "A pad saved with the contact: a gate, a dog, a key, or anything to remember.",
        ],
        how: [
          "Notas del cliente: texto libre, se abre desde la ficha y viaja con la copia de seguridad.\nEn cada visita: frases cortas que salen en la tarjeta de cada corte (orilla, soplado, perro suelto). No crean trabajos ni cambian el precio.\nEn el Bloc, escribe @ y el nombre: esa nota también queda en su ficha.",
          "Client notes: free text, opened from the file, travels with the backup.\nOn each visit: short phrases shown on every cut card (edging, blowing, loose dog). They create no jobs and do not change the price.\nIn the Pad, type @ and the name: that note also lands on their file.",
        ],
        example: [
          "En la ficha de Kevin escribes: Llave bajo la maceta roja, perro Max muerde. En En cada visita pones Orilla y Sacar ramas. Cada vez que su patio sale en Hoy, la tarjeta te recuerda Orilla · Sacar ramas sin abrir nada.",
          "On Kevin's file you write: Key under the red pot, dog Max bites. In On each visit you add Edging and Haul branches. Every time his yard shows on Today, the card reminds you Edging · Haul branches without opening anything.",
        ],
        cases: [
          "Quieres cobrar algo extra una vez: no uses En cada visita; añade un trabajo extra con su precio.\nCambias de teléfono: las notas vuelven al entrar con tu cuenta.",
          "You want to charge something extra once: don't use On each visit; add an extra job with its price.\nYou change phones: the notes come back when you sign in.",
        ],
        related: ["notas", "lista-clientes", "precio"],
        go: { to: "/nuevo", where: ["Nuevo cliente, al final", "New client, at the end"] },
        terms: [["En cada visita", "On each visit"], ["Notas del cliente", "Client notes"]],
      },
      {
        id: "mensajes",
        title: ["Mensajes al cliente", "Messages to the client"],
        sum: ["La caja para escribirle a un cliente: texto listo, traducción y envío en dos pasos.", "The box for writing to a client: ready text, translation, and a two-step send."],
        what: [
          "La caja de mensaje de cada cliente: escribes o eliges un mensaje listo, y al enviar se abre WhatsApp o Mensajes con el texto puesto. Brizna nunca envía por ti.",
          "Each client's message box: you type or pick a ready message, and on send WhatsApp or Messages opens with the text in place. Brizna never sends for you.",
        ],
        how: [
          "Toca el botón de mensaje (WA o el globo) en la tarjeta o en la ficha del cliente.\nEscribe en la caja, elige un Mensaje listo o dicta con Dictar.\nCon A inglés traduces lo escrito; bajo la caja queda el nombre del motor que tradujo.\nCorregir revisa ortografía y acentos y te dice cuántos arreglos hizo; la goma de borrar vacía la caja de un toque.\nToca Enviar: Brizna pregunta primero (la doble puerta) y después abre WhatsApp o la app de mensajes con el texto listo. El envío final es tu toque allí.",
          "Tap the message button (WA or the bubble) on the client's card or file.\nType in the box, pick a Ready message, or dictate with Dictate.\nWith To English you translate what you wrote; under the box stays the name of the engine that translated.\nFix checks spelling and accents and tells you how many fixes it made; the eraser empties the box in one tap.\nTap Send: Brizna asks first (the double door) and then opens WhatsApp or the messages app with the text ready. The final send is your tap there.",
        ],
        calc: [
          "A inglés prueba en orden: Microsoft (sin llave ni cuenta, con un pase anónimo), el traductor afinado de Brizna, Google y el motor del teléfono. El primero que responde pone su nombre bajo la caja. Sin conexión solo queda el motor del teléfono, y la caja lo dice igual.",
          "To English tries in order: Microsoft (no key, no account, with an anonymous pass), Brizna's tuned translator, Google, and the phone's engine. The first that answers puts its name under the box. With no connection only the phone's engine remains, and the box says so just the same.",
        ],
        example: [
          "Dictas: «Hoy no llego por la lluvia, paso mañana». Tocas A inglés y sale en inglés natural, con la nota «Traducido con Microsoft». Tocas Enviar, Brizna pregunta «¿Abrir WhatsApp de Luis?» y al decir que sí, WhatsApp abre con el texto listo para tu toque final.",
          "You dictate in Spanish: “Hoy no llego por la lluvia, paso mañana.” You tap To English and out comes natural English — “I won't be able to arrive today because of the rain, but I may arrive tomorrow” — with the note “Translated with Microsoft.” You tap Send, Brizna asks “Open WhatsApp for Luis?” and when you say yes, WhatsApp opens with the text ready for your final tap.",
        ],
        cases: [
          "El cliente no tiene un número válido: el botón de mensaje ni siquiera aparece.\nLe escribes por WhatsApp a quien no usa WhatsApp: el mensaje no llega; usa el globo para SMS.\nLos Mensajes listos se editan en la propia caja (Editar): hasta 12 textos tuyos, y sirven para todos los clientes.",
          "The client has no valid number: the message button does not even appear.\nYou WhatsApp someone who does not use WhatsApp: the message never arrives; use the bubble for SMS.\nReady messages are edited in the box itself (Edit): up to 12 texts of your own, and they work for every client.",
        ],
        mistake: [
          "Creer que el mensaje ya se envió al tocar Enviar en Brizna: falta tu toque dentro de WhatsApp o Mensajes.",
          "Thinking the message is sent when you tap Send in Brizna: your tap inside WhatsApp or Messages is still missing.",
        ],
        related: ["dictado", "recordatorios", "notas-cliente"],
        go: { to: "/clientes", where: ["La tarjeta y la ficha del cliente, botón de mensaje", "The client card and file, message button"] },
        terms: [["Mensaje", "Message"], ["Mensajes listos", "Ready messages"], ["Traducir", "Translate"], ["WhatsApp", "WhatsApp"]],
      },
      {
        id: "dictado",
        title: ["Dictar", "Dictation"],
        sum: ["Hablar en vez de escribir, con servicios de voz que se relevan solos.", "Speaking instead of typing, with voice services that relieve each other on their own."],
        what: [
          "Dictar escucha tu voz y escribe lo que dices, con sus puntos y signos. Si un servicio de voz falla, Brizna prueba el siguiente sin que hagas nada.",
          "Dictation hears your voice and writes what you say, with its punctuation. If one voice service fails, Brizna tries the next one without you doing anything.",
        ],
        how: [
          "Toca Dictar en la caja de mensaje o en una nota y habla cerca del teléfono.\nAl terminar, el texto entra ya ordenado: mayúscula inicial, punto final, y los ¿? y ¡! si preguntaste o exclamaste.\nSi dictas en la caja de mensaje, A inglés traduce lo dictado como cualquier texto escrito.",
          "Tap Dictate in the message box or in a note and speak close to the phone.\nWhen you finish, the text comes in already tidied: a capital at the start, a period at the end, and the ¿? and ¡! if you asked or exclaimed.\nIf you dictate in the message box, To English translates what you dictated like any typed text.",
        ],
        calc: [
          "La escalera de servicios, en orden: el servicio de voz del teléfono sin conexión, el mismo servicio con conexión y, al final, la pantalla de voz del sistema. Si un paso falla porque el idioma no está descargado, la escalera no lo repite: salta a los pasos con conexión. Si todo falla, el aviso trae los códigos de cada intento.",
          "The ladder of services, in order: the phone's voice service offline, the same service online, and, at the end, the system's own voice screen. If a step fails because the language is not downloaded, the ladder does not repeat it: it skips to the online steps. If everything fails, the notice carries the codes of every attempt.",
        ],
        example: [
          "Dictas «mañana llego a las once» y entra «Mañana llego a las once». Dictas preguntando y entra con sus signos: «¿Puedo pasar el jueves?». No tocaste ni una tecla.",
          "You dictate “I'll arrive tomorrow at eleven” and in comes “I'll arrive tomorrow at eleven.” You dictate a question and it comes in with its marks: “Can I come by on Thursday?” You did not touch a single key.",
        ],
        cases: [
          "Sin internet y sin el idioma descargado: los pasos sin conexión fallan y se abre la pantalla de voz del sistema.\nEl aviso dice «No se pudo dictar» con números entre paréntesis: son los códigos de error de cada servicio que lo intentó.\nEn el navegador, sin la app de Android: dicta el micrófono del navegador, sin escalera.",
          "No internet and the language not downloaded: the offline steps fail and the system's voice screen opens.\nThe notice says “Could not dictate” with numbers in parentheses: they are the error codes of each service that tried.\nIn the browser, without the Android app: the browser's microphone dictates, with no ladder.",
        ],
        mistake: [
          "Dictar lejos del teléfono o con ruido de fondo: el texto sale con huecos o palabras cambiadas. Acércate, habla claro y revisa antes de enviar.",
          "Dictating far from the phone or over background noise: the text comes out with gaps or changed words. Get closer, speak clearly, and check before sending.",
        ],
        related: ["mensajes", "notas"],
        go: { to: "/clientes", where: ["La caja de mensaje, Dictar", "The message box, Dictate"] },
        terms: [["Dictar", "Dictate"], ["Voz", "Voice"], ["Micrófono", "Microphone"]],
      },
      {
        id: "ficha-deuda",
        title: ["Deuda, abono y adelanto", "Debt, partial, and advance"],
        sum: ["Lo que debe un cliente, y cómo lo baja.", "What a client owes, and how it goes down."],
        what: [
          "Deuda es lo que te deben. Abono es un pago parcial; adelanto es dinero pagado antes del corte.",
          "Debt is what they owe you. A partial is part of the debt paid; an advance is money paid before the cut.",
        ],
        how: [
          "En la ficha, Pagado propone la deuda completa; puedes cambiar el monto.\nSi pagan menos que la deuda, es un abono: la deuda baja y el resto sigue.\nSi pagan más que la deuda, lo que sobra queda como adelanto.\nEl próximo corte se paga primero con el adelanto: al marcar Hecho no se cobra otra vez.",
          "On the file, Paid suggests the whole debt; you can change the amount.\nIf they pay less than the debt, it is a partial: the debt drops and the rest remains.\nIf they pay more than the debt, the extra becomes an advance.\nThe next cut is paid first from the advance: marking Done does not charge again.",
        ],
        calc: [
          "Un pago va primero a la deuda; solo lo que sobra se vuelve adelanto. Abonos y adelantos cuentan en Cobrado el día que entran. Un adelanto que no alcanza para el corte se usa entero y el resto pasa a deuda.",
          "A payment goes to the debt first; only what is left becomes an advance. Partials and advances count in Collected the day they come in. An advance too small for the cut is used up and the rest becomes debt.",
        ],
        example: [
          "Ana debe $90. Te da $150. La deuda queda en $0 y le quedan $60 de adelanto. Su próximo corte de $45 se paga solo con el adelanto (le quedan $15). El siguiente usa los $15 y $30 pasan a deuda.",
          "Ana owes $90. She gives you $150. The debt goes to $0 and she has a $60 advance. Her next $45 cut is paid from the advance ($15 left). The one after uses the $15 and $30 becomes debt.",
        ],
        cases: [
          "Registraste un pago por error: Deshacer lo revierte y la deuda o el adelanto vuelven a como estaban.\nQuieres que deje de acumular: toca Se acumula para cambiarlo a Paga el mismo día.\nEl corte se cobra con adelanto y luego lo deshaces: el adelanto vuelve a su cuenta.",
          "You recorded a payment by mistake: Undo reverses it and the debt or advance goes back to how it was.\nYou want it to stop adding up: tap It adds up to switch to Pays the same day.\nA cut is paid from the advance and then undone: the advance goes back to their account.",
        ],
        mistake: [
          "Anotar un adelanto como propina: la propina no paga cortes y no entra en Cobrado.",
          "Recording an advance as a tip: a tip pays no cuts and does not count in Collected.",
        ],
        related: ["por-cobrar", "hecho", "propina", "perdonado"],
        go: { to: "/clientes", where: ["La ficha del cliente, Deuda", "The client file, Debt"] },
        terms: [["Abono", "Partial"], ["Adelanto", "Advance"], ["Ficha", "Client file"], ["Pagado", "Paid"]],
      },
      {
        id: "precio",
        title: ["Precio y cambios de precio", "Price and price changes"],
        sum: ["Corrige un corte ya hecho, o sube el precio desde hoy.", "Fix a finished cut, or raise the price from today."],
        what: [
          "Corrige el precio de un corte ya hecho desde el historial del cliente. La cuenta se ajusta sola.",
          "Fix the price of a finished cut from the client's history. The account adjusts itself.",
        ],
        how: [
          "Corte ya hecho: en la ficha, Historial, toca el precio, escribe el nuevo y guarda.\nPrecio desde hoy: edita el precio de la ficha y guarda.",
          "Finished cut: on the file, History, tap the price, type the new one, and save.\nPrice from today: edit the file's price and save.",
        ],
        calc: [
          "En un corte hecho, la diferencia se suma o resta a la deuda, aunque ya estuviera pagado. Si la deuda quedaría bajo cero, lo que sobra pasa a adelanto.\nAl cambiar el precio de la ficha, solo los cortes pendientes de HOY en adelante toman el precio nuevo; un corte atrasado pendiente conserva el precio acordado, y los hechos el suyo.",
          "On a finished cut, the difference is added to or taken from the debt, even if it was already paid. If the debt would go below zero, the extra becomes an advance.\nWhen you change the file's price, only pending cuts from TODAY on take the new price; a late pending cut keeps the price it was agreed at, and finished ones keep theirs.",
        ],
        example: [
          "El corte de los Rivera decía $40 pero el pasto estaba altísimo y cobraste $55. En Historial cambias 40 por 55: su cuenta sube $15. En enero subes su precio a $45: desde ese momento todos sus cortes pendientes valen $45, y los de diciembre siguen en $40.",
          "The Rivera cut said $40 but the grass was huge and you charged $55. In History you change 40 to 55: their account goes up $15. In January you raise their price to $45: from then on all pending cuts are $45, and December's stay at $40.",
        ],
        cases: [
          "Bajas el precio de un corte ya pagado: la diferencia queda como adelanto para el próximo.\nUn corte atrasado de antes del cambio: conserva el precio acordado, aunque siga pendiente.\nUn corte de $0 (cortesía): no cuenta para el precio promedio en Estudio.",
          "You lower the price of a paid cut: the difference becomes an advance for the next one.\nA late cut from before the change: it keeps the agreed price, even though it is still pending.\nA $0 cut (courtesy): it does not count toward the average price in Stats.",
        ],
        related: ["ficha-deuda", "precio-trabajo", "asesor-pasos"],
        go: { to: "/clientes", where: ["La ficha del cliente, Historial", "The client file, History"] },
        terms: [["Historial", "History"], ["Precio después de hecho", "Price after done"], ["Subir precio", "Raise price"]],
      },
      {
        id: "pausa",
        title: ["Pausa y Continuar", "Pause and Play"],
        sum: ["Deja quieto un patio mientras pagan.", "Holds a yard while they pay."],
        what: [
          "Pausa deja el patio quieto mientras pagan la deuda. No se agenda hasta que decidas Continuar.",
          "Pause holds the yard while they pay the debt. It is not scheduled until you choose Play.",
        ],
        whatAlt: [
          "En pausa: no hay cortes hasta que decidas Continuar. El caso vive en En espera.",
          "Paused: no cuts until you tap Play. The case lives in Waiting.",
        ],
        how: [
          "Toca las dos rayitas en Por cobrar (vistas Grande y Media) o en la ficha.\nConfirma en la ventana que aparece.\nSus cortes pendientes se quitan y el caso pasa a En espera. Sus extras y trabajos de una vez pendientes se CANCELAN a la vista — quedan en el historial como cancelados, no se borran, y Continuar no los devuelve.\nContinuar vuelve a armar sus cortes desde hoy, con su frecuencia de siempre.",
          "Tap the two bars in To collect (Large and Medium views) or on the file.\nConfirm in the window that appears.\nTheir pending cuts are removed and the case moves to Waiting. Their pending extras and one-time jobs are CANCELLED in plain sight — they stay in the history as cancelled, they are not deleted, and Play does not bring them back.\nPlay rebuilds their cuts from today, at their usual frequency.",
        ],
        calc: [
          "La deuda no cambia con la pausa: sigue en Por cobrar y sigue contando para En espera y Alto riesgo. En Estudio no entra en el Ingreso fijo mientras está en pausa, y Asesor lo cuenta en En riesgo (o en Morosos si su deuda ya va atrasada).",
          "The debt does not change with a pause: it stays in To collect and keeps counting toward Waiting and High risk. In Stats it leaves Steady income while paused, and Advisor counts it under At risk (or Late payers if the debt is already overdue).",
        ],
        example: [
          "El señor Gómez debe $180 de cuatro cortes. Lo pausas: no vas más a su casa, pero los $180 siguen en Por cobrar. Te paga $100 el viernes y $80 la semana siguiente; tocas Continuar y su próximo corte aparece en la agenda.",
          "Mr. Gómez owes $180 from four cuts. You pause him: no more visits, but the $180 stays in To collect. He pays $100 Friday and $80 the next week; you tap Play and his next cut appears on the schedule.",
        ],
        cases: [
          "Tenía un corte atrasado: también se quita al pausar.\nPausas a alguien que no debe nada: igual se detienen sus cortes; útil si se va de viaje.\nTodos y Parar el día no tocan a clientes en pausa.",
          "They had a late cut: it is removed too when paused.\nYou pause someone who owes nothing: their cuts still stop; handy if they travel.\nAll and Stop the day never touch paused clients.",
        ],
        mistake: [
          "Pausar pensando que perdona la deuda: solo Perdonar la borra.",
          "Pausing thinking it forgives the debt: only Forgive clears it.",
        ],
        related: ["espera", "perdonado", "asesor-grupos"],
        go: { to: "/cobros", search: { view: "espera" }, where: ["Cobros, En espera", "Payments, Waiting"] },
        terms: [["Pausa", "Pause"], ["Continuar", "Play"]],
      },
      {
        id: "lista-negra",
        title: ["Lista negra", "Blacklist"],
        sum: ["El castigo completo: sin agenda, sin totales, con la deuda guardada en su ficha.", "The full penalty: no schedule, no totals, with the debt kept on their file."],
        what: [
          "Lista negra apaga a un cliente por completo: se borran sus cortes futuros, su deuda sale de todos los totales y no se agenda solo. Su ficha guarda la deuda.",
          "The blacklist shuts a client off completely: their future cuts are deleted, their debt leaves every total, and they are not scheduled on their own. Their file keeps the debt.",
        ],
        how: [
          "Abre la ficha del cliente.\nBaja hasta Pasar a lista negra y tócalo.\nSus cortes de hoy en adelante se borran; los atrasados quedan cancelados a la vista, con la razón «Lista negra».\nPara revertirlo: en su ficha, Quitar de la lista negra. La agenda vuelve a armar sus cortes desde hoy.",
          "Open the client's file.\nGo down to Add to the blacklist and tap it.\nTheir cuts from today on are deleted; late ones are cancelled in plain sight, with the reason “Blacklist.”\nTo reverse it: on their file, Remove from the blacklist. The schedule builds their cuts again from today.",
        ],
        calc: [
          "La regla de totales de Brizna cuenta la deuda solo de clientes activos y fuera de la lista negra. Por eso su deuda desaparece de Por cobrar, de En espera y de Estudio sin borrarse: sigue escrita en su ficha y en el filtro Lista negra de Clientes.",
          "Brizna's totals rule counts debt only from active clients who are not blacklisted. That is why their debt disappears from To collect, Waiting, and Stats without being erased: it stays written on their file and in the Blacklist filter in Clients.",
        ],
        example: [
          "Un cliente te debe $120 y dejó de responder hace meses. Lo pasas a lista negra: Por cobrar baja $120 ese mismo día y sus cortes dejan de salir. Un año después aparece y paga: lo quitas de la lista, su agenda vuelve, y su ficha había guardado los $120 todo ese tiempo.",
          "A client owes you $120 and stopped answering months ago. You blacklist them: To collect drops $120 that same day and their cuts stop appearing. A year later they show up and pay: you remove them from the list, their schedule returns, and their file had kept the $120 all that time.",
        ],
        cases: [
          "Dudas entre Pausa y lista negra: con Pausa la deuda sigue en Por cobrar y el caso en En espera; con lista negra sale de todos los totales.\nTenía un corte atrasado: queda cancelado a la vista con su razón, no desaparece del historial.\nNo sale en Con saldo: búscalo en el filtro Lista negra de Clientes.",
          "Choosing between Pause and the blacklist: with Pause the debt stays in To collect and the case in Waiting; with the blacklist it leaves every total.\nThey had a late cut: it is cancelled in plain sight with its reason, it does not vanish from the history.\nThey do not show under With balance: look in the Blacklist filter in Clients.",
        ],
        mistake: [
          "Pasar a lista negra para «perdonar» una deuda: la deuda no se borra, solo sale de los totales; para borrarla está Perdonar.",
          "Blacklisting to “forgive” a debt: the debt is not erased, it only leaves the totals; to erase it there is Forgive.",
        ],
        related: ["pausa", "perdonado", "archivo", "por-cobrar"],
        go: { to: "/clientes", where: ["La ficha del cliente, abajo", "The client file, at the bottom"] },
        terms: [["Lista negra", "Blacklist"]],
      },
      {
        id: "movimientos",
        title: ["Movimientos del cliente", "Client activity"],
        sum: ["La lista del dinero de un cliente, fila por fila.", "A client's money, row by row."],
        what: [
          "Cada movimiento de dinero de este cliente: pagos, abonos, adelantos, propinas, lo perdonado y la deuda anterior.",
          "Every money movement for this client: payments, partials, advances, tips, what was forgiven, and earlier debt.",
        ],
        how: [
          "Toca Movimientos para abrirlo o cerrarlo; cada cliente recuerda cómo lo dejaste.\nCada fila dice qué fue, la fecha, el método si lo anotaste (Efectivo, Zelle) y el monto.\nLa cajita del título cuenta las filas y suma el dinero que entró.\nLas filas nacen de Pagado, Abono, Adelanto y Perdonar en la ficha, y de Hecho en Hoy.",
          "Tap Activity to open or close it; each client remembers how you left it.\nEach row says what it was, the date, the method if you noted one (Cash, Zelle), and the amount.\nThe little box by the title counts the rows and adds up the money that came in.\nRows come from Paid, Partial, Advance, and Forgive on the file, and from Done on Today.",
        ],
        calc: [
          "La suma de la cajita junta Pagado, Abono y Adelanto. La propina se guarda aparte: su fila la muestra en verde y no entra en esa suma ni toca la deuda. Perdonado sale tachado porque no es dinero cobrado. Deuda anterior es lo que ya debía cuando lo diste de alta.",
          "The box's total adds Paid, Partial, and Advance. A tip is kept apart: its row shows it in green and it does not enter that total or touch the debt. Forgiven is struck through because it is not money collected. Earlier debt is what they already owed when you added them.",
        ],
        example: [
          "María paga $45 en efectivo el 3 nov al marcar Hecho, y el 28 oct te dejó solo $5 de propina. Movimientos muestra Pagado · 3 nov · Efectivo $45 y Propina · 28 oct · Efectivo $5. La cajita dice 2 · $45: la propina no suma porque no es un cobro.",
          "María pays $45 cash on Nov 3 when you mark Done, and on Oct 28 she left only a $5 tip. Activity shows Paid · Nov 3 · Cash $45 and Tip · Oct 28 · Cash $5. The box says 2 · $45: the tip does not add because it is not a payment.",
        ],
        cases: [
          "Ves una fila de $0 de una versión anterior: era una propina sola, sin pago; ahora dice Propina y muestra su monto.\nUn corte se paga con el adelanto: no sale fila nueva, porque ese dinero ya entró el día del Adelanto.\nPagan más que la deuda: salen dos filas del mismo día, el pago a la deuda y el Adelanto con lo que sobra.\nRegistraste un pago por error: Deshacer lo quita de la lista y la deuda vuelve a como estaba.\nDeshaces un Hecho que se cobró: su fila de Pagado o de Abono desaparece.\nLa lista enseña los 200 movimientos más recientes: si hay más, al final dice cuántos más antiguos quedan.\nSi el saldo guardado de un cliente no cuadra con sus movimientos, su ficha lo avisa con la diferencia; Brizna no cambia ese saldo sola, el aviso es para que lo revises tú.",
          "You see a $0 row from an earlier version: it was a tip on its own, with no payment; it now says Tip and shows its amount.\nA cut is paid from the advance: no new row appears, because that money came in on the Advance day.\nThey pay more than the debt: two rows on the same day, the payment to the debt and the Advance with the rest.\nYou recorded a payment by mistake: Undo takes it off the list and the debt goes back to how it was.\nYou undo a Done that was collected: its Paid or Partial row disappears.\nThe list shows the 200 most recent movements: if there are more, the end of the list says how many older ones remain.\nIf a client's saved balance does not match their activity, their file warns you with the difference; Brizna never changes that balance on its own, the warning is for you to check.",
        ],
        related: ["ficha-deuda", "propina", "perdonado", "hecho", "deuda-anterior"],
        go: { to: "/clientes", where: ["La ficha del cliente, Movimientos", "The client file, Activity"] },
        terms: [["Movimientos", "Activity"], ["Abono", "Partial"], ["Propina", "Tip"], ["Perdonado", "Forgiven"], ["Deuda anterior", "Earlier debt"]],
      },
      {
        id: "cambios-hechos",
        title: ["Cambios hechos en la ficha", "Changes made to the file"],
        sum: ["Un registro de cada versión de la ficha, para volver atrás.", "A record of each version of the file, to go back."],
        what: [
          "Lo que cambiaste en la ficha, con su fecha. Restaurar deja la ficha como quedó con ese cambio.",
          "What you changed on the file, with its date. Restore sets the file back to how that change left it.",
        ],
        how: [
          "Toca Cambios hechos para ver la lista; la cajita dice cuántos hay.\nCada fila resume el cambio: Datos del cliente actualizados, Paga el mismo día, La deuda se acumula o Cambio restaurado.\nToca Restaurar en una fila y confirma.\nLa vuelta atrás también se anota, así puedes deshacerla con otra fila.",
          "Tap Changes made to see the list; the little box says how many there are.\nEach row sums up the change: Client data updated, Pays the same day, Debt adds up, or Change restored.\nTap Restore on a row and confirm.\nGoing back is recorded too, so another row can undo it.",
        ],
        calc: [
          "Al guardar la ficha o al cambiar cómo paga, Brizna guarda los datos como quedaron: nombre, teléfono, dirección, precio, frecuencia, día, inicio y forma de pago. Restaurar copia esos datos encima de los de ahora y vuelve a armar sus cortes pendientes. Los cortes hechos, los pagos y Movimientos no cambian.",
          "When you save the file or change how they pay, Brizna keeps the data as it was left: name, phone, address, price, frequency, day, start, and how they pay. Restore copies that data over today's and rebuilds their pending cuts. Finished cuts, payments, and Activity do not change.",
        ],
        example: [
          "El 2 nov subes a los Rivera de $40 a $50 y pasas su día a jueves. El 4 nov te arrepientes: en Cambios hechos tocas Restaurar en la fila del 28 oct. Vuelven a $40 los martes, y una fila nueva, Cambio restaurado, guarda la vuelta.",
          "On Nov 2 you raise the Riveras from $40 to $50 and move them to Thursday. On Nov 4 you change your mind: in Changes made you tap Restore on the Oct 28 row. They are back at $40 on Tuesdays, and a new row, Change restored, records it.",
        ],
        cases: [
          "La lista está vacía: todavía no guardaste cambios en esta ficha.\nRestauras un precio viejo: los cortes pendientes toman ese precio; los hechos conservan el suyo.\nRestauras por error: toca Restaurar en la fila de antes para volver.",
          "The list is empty: you have not saved changes on this file yet.\nYou restore an old price: pending cuts take that price; finished ones keep theirs.\nYou restore by mistake: tap Restore on the row before to go back.",
        ],
        related: ["precio", "cobro-cliente", "copia"],
        go: { to: "/clientes", where: ["La ficha del cliente, Cambios hechos", "The client file, Changes made"] },
        terms: [["Cambios hechos", "Changes made"], ["Restaurar", "Restore"]],
      },
    ],
  },

  /* ------------------------------------------------------------------ 3 */
  {
    id: "agenda",
    title: ["Agenda", "Schedule"],
    intro: ["Qué toca, cuándo, y qué se movió.", "What is due, when, and what moved."],
    topics: [
      {
        id: "agenda",
        title: ["Agenda y calendario", "Schedule and calendar"],
        sum: ["Arriba eliges el período; abajo, el estado.", "Pick the period on top; the state below."],
        what: [
          "Arriba eliges el período (Calendario, Semana, Mes o Todo) y abajo el estado. Los dos filtran juntos.",
          "On top you pick the period (Calendar, Week, Month, or All) and below the state. Both filter together.",
        ],
        how: [
          "Elige el período: Semana (lunes a domingo), Mes, Todo o Calendario (el mes en cuadros).\nElige el estado: Pendiente, Tarde, Realizado, Pospuesto o Cancelado.\nLa lista muestra solo lo que cumple las dos cosas.\nToca un día del calendario para ver sus patios y, si no se trabajó normal, la razón.",
          "Pick the period: Week (Monday to Sunday), Month, All, or Calendar (the month in squares).\nPick the state: Pending, Late, Done, Postponed, or Canceled.\nThe list shows only what matches both.\nTap a calendar day to see its yards and, if it was not a normal day, the reason.",
        ],
        calc: [
          "Pendiente: por hacer desde hoy. Tarde: pendiente con fecha pasada (no sale en Pendiente). Realizado: marcado Hecho. Pospuesto: movido de su fecha original, con la razón. Cancelado: lo cancelaste con Posponer y la razón Cancelado.",
          "Pending: to do from today. Late: pending with a past date (it does not show under Pending). Done: marked Done. Postponed: moved from its original date, with the reason. Canceled: you canceled it with Postpone and the reason Canceled.",
        ],
        example: [
          "Quieres saber cuánto hiciste en octubre: Mes + Realizado (estando en octubre). Para ver qué se movió por la lluvia esta semana: Semana + Pospuesto; cada patio dice de qué día venía y por qué.",
          "You want to know what you did in October: Month + Done (while in October). To see what rain moved this week: Week + Postponed; each yard says which day it came from and why.",
        ],
        cases: [
          "No encuentras un patio atrasado en Pendiente: está en Tarde.\nUn patio pospuesto: Deshacer pospuesto lo devuelve a su fecha original.\nCancelaste un corte: no se vuelve a crear en esa fecha.",
          "You can't find a late yard under Pending: it is under Late.\nA postponed yard: Undo postpone sends it back to its original date.\nYou canceled a cut: it is not created again on that date.",
        ],
        related: ["agenda-todo", "pasar-pendientes", "parar-dia", "dias-libres"],
        go: { to: "/agenda", focus: "agenda-controles", where: ["Agenda, arriba", "Schedule, at the top"] },
        terms: [["Calendario", "Calendar"], ["Pospuesto", "Postponed"], ["Realizado", "Done"], ["Tarde", "Late"], ["Cancelado", "Canceled"]],
      },
      {
        id: "agenda-todo",
        title: ["Todo, con Pendiente", "All, with Pending"],
        sum: ["Lo que falta por hacer y lo que valdría.", "What is left to do and what it would be worth."],
        what: [
          "Los patios pendientes de toda la agenda y lo que valdrían si se hacen. No es dinero cobrado.",
          "The pending yards on the whole schedule and what they would be worth once done. It is not money collected.",
        ],
        how: [
          "En Agenda elige Todo y luego Pendiente.\nArriba sale cuántos patios quedan y la suma de sus precios.\nLa lista llega hasta donde se arma la agenda (Meses por delante, en Ajustes).",
          "In Schedule pick All, then Pending.\nOn top you see how many yards are left and the sum of their prices.\nThe list reaches as far as the schedule is built (Months ahead, in Settings).",
        ],
        calc: [
          "Suma el precio de cada patio pendiente desde hoy. No incluye los atrasados (están en Tarde) ni lo que ya te deben.",
          "Adds up the price of each pending yard from today. It leaves out late yards (they are under Late) and what you are already owed.",
        ],
        example: [
          "Con 30 clientes semanales a $45 y la agenda armada a 12 meses, Todo + Pendiente puede mostrar más de 1.500 patios y unos $70.000. No es una promesa: es lo que valdría si todo sigue igual y lo haces todo.",
          "With 30 weekly clients at $45 and the schedule built 12 months out, All + Pending may show over 1,500 yards and about $70,000. It is not a promise: it is what it would be worth if nothing changes and you do it all.",
        ],
        cases: [
          "Bajas Meses por delante a 4: la suma baja, porque la agenda llega menos lejos.\nUna temporada espacia los cortes: también baja la suma.",
          "You lower Months ahead to 4: the sum drops, because the schedule reaches less far.\nA season spaces cuts out: the sum drops too.",
        ],
        mistake: [
          "Leerlo como lo que vas a ganar este mes: para el mes mira Estudio, Este mes, o el Ingreso fijo.",
          "Reading it as what you will earn this month: for the month see Stats, This month, or Steady income.",
        ],
        related: ["agenda", "ingreso-fijo", "este-mes", "clientes-filtros"],
        go: { to: "/agenda", where: ["Agenda, Todo + Pendiente", "Schedule, All + Pending"] },
      },
      {
        id: "dias-libres",
        title: ["Días libres", "Days off"],
        sum: ["Marca un día libre; sus patios se mueven solos.", "Mark a day off; its yards move on their own."],
        what: [
          "Marca un día concreto como libre. Sus patios pasan solos al siguiente día abierto.",
          "Marks a specific day as off. Its yards move on their own to the next open day.",
        ],
        how: [
          "En Agenda, Días libres, toca una fecha de esta semana.\nEscribe la razón o deja Día libre.\nLos patios pendientes de esa fecha pasan al siguiente día abierto, con esa razón.\nAl abrir el bloque también eliges los días que casi nunca se trabajan (normalmente el domingo).",
          "In Schedule, Days off, tap a date this week.\nType the reason or leave Day off.\nThat date's pending yards move to the next open day, with that reason.\nWhen open, the block also lets you pick the days that are almost never worked (usually Sunday).",
        ],
        calc: [
          "Siguiente día abierto: el primer día después que no sea libre ni de los que casi nunca se trabajan. Un día que casi nunca se trabaja no recibe cortes regulares de la agenda automática; un patio pospuesto a mano o un trabajo extra o de una vez sí puede caer ahí y cuenta en las cifras. En Estudio, los días libres no suman a la Meta del mes.",
          "Next open day: the first day after that is neither off nor an almost-never day. An almost-never day gets no regular cuts from the automatic schedule; a yard moved by hand or an extra or one-time job can still land there and counts in the figures. In Stats, days off do not add to the Month goal.",
        ],
        example: [
          "El viernes es la graduación de tu hija. Tocas el viernes y escribes Graduación. Sus 7 patios pasan al sábado. Si el domingo es día de descanso, nada cae ahí; si el sábado también fuera libre, irían al lunes.",
          "Friday is your daughter's graduation. You tap Friday and type Graduation. Its 7 yards move to Saturday. If Sunday is a rest day, nothing lands there; if Saturday were also off, they would go to Monday.",
        ],
        cases: [
          "Quitas el día libre: la fecha vuelve a estar abierta, pero los patios ya movidos se quedan donde están.\nAgregas un trabajo de una vez en domingo: se queda, aunque sea tu día de descanso.",
          "You remove the day off: the date is open again, but the yards already moved stay where they are.\nYou add a one-time job on Sunday: it stays, even on your rest day.",
        ],
        related: ["vacaciones", "parar-dia", "frecuencia", "meta-mes"],
        go: { to: "/agenda", focus: "ag-libres", where: ["Agenda, Días libres", "Schedule, Days off"] },
        terms: [["Domingo", "Sunday"], ["Días que casi nunca se trabajan", "Days almost never worked"], ["Día libre", "Day off"]],
      },
      {
        id: "temporada",
        title: ["Temporadas", "Seasons"],
        sum: ["En invierno, los cortes más espaciados, para todos o para uno.", "In winter, cuts spaced out, for everyone or for one."],
        what: [
          "Un tramo del año en que todos los cortes regulares se espacian más, sin editar cada ficha.",
          "A stretch of the year when every regular cut is spaced further apart, without editing each file.",
        ],
        how: [
          "Para todos: en Ajustes, Temporada para todos, pon inicio y fin (mes-día, como 11-01 y 02-28) y cada cuántos días. La temporada necesita las fechas Y el ritmo: las fechas solas no cambian nada.\nPara un cliente: en su ficha, Temporada, pon sus propias fechas y su número; si lo dejas apagado, sigue la de todos.\nLa agenda se rehace sola al guardar — también si solo cambias la fecha de fin.",
          "For everyone: in Settings, Season for everyone, set start and end (month-day, like 11-01 and 02-28) and every how many days. A season needs the dates AND the pace: dates alone change nothing.\nFor one client: on their file, Season, set their own dates and number; if you leave it off, they follow everyone's.\nThe schedule rebuilds itself when you save — even if you only change the end date.",
        ],
        calc: [
          "Dentro de las fechas, cada cliente regular se corta cada N días (de 7 a 60), contando desde su día de inicio. Fuera, vuelve su frecuencia normal. El tramo puede cruzar el año (de noviembre a febrero). Los patios que moviste a mano no vuelven atrás.",
          "Inside the dates, each regular client is cut every N days (7 to 60), counted from their start day. Outside, their usual frequency returns. The stretch can cross the new year (November to February). Yards you moved by hand do not jump back.",
        ],
        example: [
          "En Miami el pasto crece menos en invierno. Pones Temporada para todos del 11-01 al 02-28 cada 21 días: un cliente semanal pasa de unos 17 cortes a unos 6 en esos cuatro meses. La señora Lee quiere cada 14: le pones su propia temporada con 14.",
          "In Miami grass grows slower in winter. You set Season for everyone from 11-01 to 02-28 every 21 days: a weekly client goes from about 17 cuts to about 6 in those four months. Mrs. Lee wants every 14: you give her her own season with 14.",
        ],
        cases: [
          "Apagas la temporada: los cortes pendientes vuelven al ritmo normal.\nIngreso fijo (Estudio) no cuenta temporadas: es tu mes normal.\nAsesor puede sugerir ajustar la temporada si tus inviernos dejan bastante menos.",
          "You turn the season off: pending cuts go back to the usual pace.\nSteady income (Stats) ignores seasons: it is your normal month.\nAdvisor may suggest setting the season if your winters bring in much less.",
        ],
        related: ["frecuencia", "ajustes-usuales", "asesor-pasos", "ingreso-fijo"],
        go: { to: "/ajustes", focus: "aj-temporada", where: ["Ajustes, Temporada para todos", "Settings, Season for everyone"] },
        terms: [["Invierno", "Winter"], ["Meses por delante", "Months ahead"], ["Temporada de un cliente", "A client's season"], ["Temporada para todos", "Season for everyone"]],
      },
      {
        id: "vacaciones",
        title: ["Vacaciones", "Time off"],
        sum: ["Te vas unos días; la agenda se reacomoda.", "You leave for a few days; the schedule rearranges."],
        what: [
          "Elige ida y vuelta: lo pendiente de esas fechas y lo atrasado se corren para después del regreso.",
          "Choose departure and return: what is pending on those dates, and what is late, shifts to after you come back.",
        ],
        how: [
          "En Ajustes, Vacaciones, elige el primer y el último día fuera.\nGuarda: Brizna dice cuántos patios movió.\nSi cambias las fechas, primero deshace el corrimiento anterior y luego aplica el nuevo.\nQuitar vacaciones devuelve a sus días solo los patios que el viaje corrió.",
          "In Settings, Time off, pick the first and last day away.\nSave: Brizna says how many yards it moved.\nIf you change the dates, it first undoes the earlier shift and then applies the new one.\nRemoving time off sends back only the yards the trip itself shifted.",
        ],
        calc: [
          "Cada patio pendiente dentro de las fechas se corre tantos días como dura el viaje, así conserva su orden. Lo atrasado de antes de irte pasa al día del regreso. Mientras las vacaciones están puestas, tampoco nace ninguna visita nueva dentro de esas fechas: la primera visita de un cliente nuevo cae después del regreso. Los días de vacaciones no cuentan para la Meta del mes.",
          "Each pending yard inside the dates shifts by as many days as the trip lasts, so it keeps its order. Late work from before you leave goes to the return day. While the time off stands, no new visit is born inside those dates either: a new client's first visit lands after you return. Vacation days do not count toward the Month goal.",
        ],
        example: [
          "Te vas a Managua del 20 al 26 de diciembre (7 días). El corte de los Pérez del 20 pasa al 27 y el de Ana del 23 pasa al 30. Un patio que iba atrasado desde el 18 sale el 27, el día que vuelves.",
          "You fly out December 20 to 26 (7 days). The Pérez cut on the 20th moves to the 27th and Ana's on the 23rd moves to the 30th. A yard late since the 18th shows on the 27th, the day you return.",
        ],
        cases: [
          "Vuelves antes: acorta la fecha de regreso y los patios se reacomodan.\nUn cliente ya tenía corte el día al que se corre otro: ese patio pasa a su siguiente día libre.\nEl regreso cae en domingo: los patios llegan ahí igual; muévelos con Pasar los de hoy si hace falta.\nUn viaje puede durar hasta 180 días; si eliges más, Brizna lo dice y no mueve nada: pártelo en dos viajes.\nEl fin del viaje tiene que caber en el calendario: si cae en un año de cinco dígitos, Brizna lo dice y no mueve nada.\nSi un patio no puede correrse (sus días están llenos), las vacaciones no se ponen y todo queda como estaba: Brizna te avisa.\nCambias las fechas de un viaje ya puesto y un patio no cabe en las nuevas: el viaje anterior ya se quitó para hacer sitio, así que el libro queda sin vacaciones: Brizna te lo dice tal cual.\nMueves un patio a mano durante el viaje: ese patio sale del viaje — al quitar las vacaciones, ya no vuelve con los demás.",
          "You come back early: shorten the return date and the yards rearrange.\nA client already had a cut on the day another shifts to: that yard goes to their next free day.\nThe return lands on a Sunday: the yards still land there; move them with Move today's jobs if needed.\nA trip can last up to 180 days; if you pick more, Brizna says so and moves nothing: split it into two trips.\nThe trip's end has to fit the calendar: if it lands in a five-digit year, Brizna says so and moves nothing.\nIf a yard cannot be shifted (its days are full), the time off is not set and everything stays as it was: Brizna tells you.\nYou change the dates of a trip already set and a yard does not fit the new ones: the previous trip was already removed to make room, so the book is left with no time off: Brizna tells you just that.\nYou move a yard by hand during the trip: that yard leaves the trip — when the time off is removed, it no longer comes back with the rest.",
        ],
        related: ["dias-libres", "pasar-pendientes", "meta-mes"],
        go: { to: "/ajustes", focus: "aj-vacaciones", where: ["Ajustes, Vacaciones", "Settings, Time off"] },
        terms: [["Viaje", "Trip"], ["Regreso", "Return"]],
      },
    ],
  },

  /* ------------------------------------------------------------------ 4 */
  {
    id: "cobros",
    title: ["Cobros", "Payments"],
    intro: ["Quién debe, quién pagó y qué hacer con cada caso.", "Who owes, who paid, and what to do with each case."],
    topics: [
      {
        id: "por-cobrar",
        title: ["Por cobrar y Abonado", "To collect and Partial paid"],
        sum: ["El dinero que todavía te deben, y quién ya dejó una parte.", "The money still owed to you, and who already paid part."],
        what: [
          "El saldo que todavía te deben. Si se retrasan siguen aquí: no se perdonan solos.",
          "The balance still owed to you. If they fall behind they stay here: nothing is forgiven on its own.",
        ],
        how: [
          "Toca el monto para ver la lista de quienes deben, de mayor a menor.\nDebajo, Abonado: toca el número de personas para ver a quienes dejaron una parte y aún deben.\nDesde cada fila: Pagado, abono, Perdonar o Pausa.\nCada persona lleva su estado: al corriente con saldo, En espera o Alto riesgo (naranja).",
          "Tap the amount to see who owes, largest first.\nBelow, Partial paid: tap the number of people to see who left part and still owes.\nFrom each row: Paid, partial, Forgive, or Pause.\nEach person carries a state: current with a balance, Waiting, or High risk (orange).",
        ],
        calc: [
          "Por cobrar suma la deuda de tus clientes activos, fuera de la lista negra. Sube con cada corte que no se paga y con la deuda anterior; baja con pagos, abonos y Perdonar.\nAbonado suma los abonos de este año de las personas que todavía deben. Cuando alguien paga todo, sale de Abonado.",
          "To collect adds the debt of your active clients, off the blacklist. It grows with each unpaid cut and with earlier debt; it drops with payments, partials, and Forgive.\nPartial paid adds this year's partials from people who still owe. When someone pays in full, they leave Partial paid.",
        ],
        example: [
          "Por cobrar: $415, 6 personas. Kevin debía $100 y te dio $40: sale en Abonado con $40 y sigue debiendo $60. El viernes te paga los $60: sale de Abonado y Por cobrar baja a $355.",
          "To collect: $415, 6 people. Kevin owed $100 and gave you $40: he shows in Partial paid with $40 and still owes $60. Friday he pays the $60: he leaves Partial paid and To collect drops to $355.",
        ],
        cases: [
          "Alguien con adelanto: no aparece aquí; el adelanto no es deuda.\nDas de baja o pones en lista negra a quien debe: su deuda YA NO suma en Por cobrar (queda en su ficha); cada dólar del total tiene dueño visible en esta lista.\nDeshaces un pago: la deuda vuelve a subir.",
          "Someone with an advance: they do not show here; an advance is not debt.\nYou take off or blacklist someone who owes: their debt NO LONGER counts in To collect (it stays on their file); every dollar of the total has a visible owner in this list.\nYou undo a payment: the debt goes back up.",
        ],
        mistake: [
          "Esperar que una deuda vieja desaparezca sola: solo un pago o Perdonar la quitan.",
          "Expecting old debt to vanish on its own: only a payment or Forgive removes it.",
        ],
        related: ["ficha-deuda", "espera", "perdonado", "quien-debe"],
        go: { to: "/cobros", where: ["Cobros, arriba a la izquierda", "Payments, top left"] },
        terms: [["Saldo", "Balance"], ["Al corriente", "Current"], ["Deuda", "Debt"], ["Abonado", "Partial paid"], ["Abono", "Partial"]],
      },
      {
        id: "cobrado",
        title: ["Cobrado y trabajo hecho", "Collected and work done"],
        sum: ["Lo que ya entró, al lado de lo que vale lo terminado.", "What came in, next to what finished work is worth."],
        what: [
          "Dinero que ya te pagaron: esta semana, este mes y este año. Toca una fila para ver la lista.",
          "Money already paid to you: this week, this month, and this year. Tap a row to see the list.",
        ],
        how: [
          "Cobrado (arriba a la derecha) tiene tres filas: semana, mes y año. Cada una abre los pagos de ese tramo.\nTrabajo ya hecho muestra lo que vale lo terminado en los mismos tramos, haya pagado o no.\nCompáralos: si el trabajo hecho va muy por encima de lo cobrado, se está acumulando deuda.",
          "Collected (top right) has three rows: week, month, and year. Each opens that stretch's payments.\nWork already done shows what finished work is worth over the same stretches, paid or not.\nCompare them: if work done runs far above collected, debt is piling up.",
        ],
        calc: [
          "Cobrado: suma de pagos, abonos y adelantos por el día en que entraron. La semana va de lunes a domingo. No incluye propinas, deuda anterior ni lo perdonado.\nTrabajo ya hecho: suma del precio de los patios marcados Hecho, por la fecha del patio.",
          "Collected: sum of payments, partials, and advances by the day they came in. The week runs Monday to Sunday. It leaves out tips, earlier debt, and forgiven amounts.\nWork already done: sum of the prices of yards marked Done, by the yard's date.",
        ],
        example: [
          "Esta semana hiciste 40 patios a $45: trabajo hecho $1.800. Pero te faltan $90 de esta semana y Robert te pagó $240 de dos semanas atrasadas: Cobrado = 1.800 − 90 + 240 = $1.950. Por eso Cobrado puede ser mayor o menor que el trabajo hecho.",
          "This week you did 40 yards at $45: work done $1,800. But $90 from this week is still owed and Robert paid $240 for two past weeks: Collected = 1,800 − 90 + 240 = $1,950. That's why Collected can be above or below work done.",
        ],
        cases: [
          "Un adelanto que entra hoy: cuenta en Cobrado hoy, aunque el corte sea la semana que viene.\nDeshaces un Hecho y cobrado: sale de las dos cifras.\nUn patio movido a la semana que viene y hecho allí: cuenta en esa semana.\nLas listas del año enseñan hasta 2.500 filas: si tu año tiene más, el final de la lista lo dice con «+N más»; los totales de arriba siempre cuentan todo el año.\nLos adelantos también salen en las listas de Cobrado, cada uno con la marca «Adelanto» y su método: la lista y el total de arriba cuentan lo mismo.",
          "An advance that comes in today: counts in Collected today, even if the cut is next week.\nYou undo a Done and paid: it leaves both figures.\nA yard moved to next week and done there: counts in that week.\nThe year lists show up to 2,500 rows: if your year has more, the end of the list says so with “+N more”; the totals at the top always count the whole year.\nAdvances also appear in the Collected lists, each labeled “Advance” with its method: the list and the total above tell the same story.",
        ],
        related: ["por-cobrar", "ingresos-mes", "propina", "este-mes"],
        go: { to: "/cobros", where: ["Cobros, arriba a la derecha", "Payments, top right"] },
        terms: [["Trabajo ya hecho", "Work already done"], ["Cobrado", "Collected"]],
      },
      {
        id: "espera",
        title: ["En espera y alto riesgo", "Waiting and high risk"],
        sum: ["Cuándo un atraso pasa a esperar, y cuándo a naranja.", "When a late payment becomes Waiting, and when it turns orange."],
        what: [
          "En espera: se atrasó pero va a pagar. Alto riesgo: pasó tus límites de días, monto o cortes sin pagar.",
          "Waiting: late, but they will pay. High risk: they passed your limits for days, amount, or unpaid cuts.",
        ],
        how: [
          "En Ajustes, Espera y alto riesgo, pon: Días para En espera, Días para alto riesgo (después de En espera), Monto y Cortes sin pagar.\nCobros muestra cada caso con su color y En espera agrupa a los atrasados y a los pausados.\nEl dinero nunca sale de Por cobrar por cambiar de estado.\nCambiar estos límites reclasifica a todos al instante.\nUn caso en serio (alto riesgo) deja de recibir visitas NUEVAS — la próxima ya puesta queda clavada en Hoy como aviso — hasta que pague, se le perdone o marques Seguir atendiendo en su ficha.",
          "In Settings, Waiting and high risk, set: Days for Waiting, Days for high risk (after Waiting), Amount, and Unpaid cuts.\nPayments shows each case with its color, and Waiting groups late payers and paused clients.\nThe money never leaves To collect by changing state.\nChanging these limits reclassifies everyone instantly.\nA serious (high-risk) case stops receiving NEW visits — the next one already placed stays pinned on Today as a warning — until they pay, are forgiven, or you mark Keep serving on their file.",
        ],
        calc: [
          "Los días cuentan desde el último pago — o desde el último perdón — o desde el último corte si nunca pagó ni se le perdonó.\nEn espera: debe y pasaron los Días para En espera (45 de siempre).\nAlto riesgo: pasaron además los días de alto riesgo (21 más, o sea 66), o la deuda llegó al monto ($200), o tiene esos cortes sin pagar (3). Basta con uno.\nCortes sin pagar: los cortes más recientes que cubre su deuda (un abono paga primero lo más viejo).",
          "Days count from the last payment — or from the last forgiveness — or from the last cut if they never paid and were never forgiven.\nWaiting: they owe and the Days for Waiting passed (45 by default).\nHigh risk: the high-risk days passed too (21 more, so 66), or the debt reached the amount ($200), or they have that many unpaid cuts (3). Any one is enough.\nUnpaid cuts: the most recent cuts their debt covers (a partial pays the oldest first).",
        ],
        example: [
          "Luis pagó por última vez el 1 de septiembre y debe $80 de dos cortes. El 16 de octubre (45 días) pasa a En espera. Si nada cambia, el 6 de noviembre (66 días) pasa a Alto riesgo, en naranja. Si antes le haces un tercer corte sin pago, pasa a naranja ese mismo día.",
          "Luis last paid on September 1 and owes $80 for two cuts. On October 16 (45 days) he becomes Waiting. If nothing changes, on November 6 (66 days) he turns High risk, in orange. If you do a third unpaid cut before then, he turns orange that same day.",
        ],
        cases: [
          "Te paga una parte: los días vuelven a contar desde ese pago.\nUsas Cobro corto en Ajustes rápidos: En espera a los 21 días y alto riesgo 10 días después, con $100 o 2 cortes.\nUn cliente en alto riesgo sale en Clientes, filtro Alto riesgo, y Asesor lo pone en Morosos.",
          "They pay part: days start counting again from that payment.\nYou use Short collection in Quick settings: Waiting at 21 days and high risk 10 days later, at $100 or 2 cuts.\nA high-risk client shows in Clients, High risk filter, and Advisor puts them under Late payers.",
        ],
        mistake: [
          "Creer que En espera significa perdonado: el dinero sigue en Por cobrar hasta que pagan o usas Perdonar.",
          "Thinking Waiting means forgiven: the money stays in To collect until they pay or you use Forgive.",
        ],
        related: ["pausa", "por-cobrar", "perdonado", "ajustes-usuales"],
        go: { to: "/ajustes", focus: "aj-espera", where: ["Ajustes, Espera y alto riesgo", "Settings, Waiting and high risk"] },
        terms: [["Alto riesgo", "High risk"], ["En espera", "Waiting"], ["Atraso", "Late payment"], ["Cortes sin pagar", "Unpaid cuts"]],
      },
      {
        id: "perdonado",
        title: ["Perdonar", "Forgive"],
        sum: ["Dinero que decidiste no cobrar.", "Money you chose not to collect."],
        what: [
          "Dinero que decidiste no cobrar. Sale de Por cobrar y queda anotado como perdonado.",
          "Money you decided not to collect. It leaves To collect and is recorded as forgiven.",
        ],
        how: [
          "En Cobros (vista Grande) o en la ficha, toca Perdonar.\nBrizna siempre pregunta antes.\nEscribe la cantidad a perdonar: vacío perdona todo el saldo; una parte deja el resto debiendo.\nEl perdón se puede deshacer arriba, como un pago.\nEn Cobros, Perdonado este mes muestra cuánto perdonaste en el mes.",
          "In Payments (Large view) or on the file, tap Forgive.\nBrizna always asks first.\nType the amount to forgive: empty forgives the whole balance; part leaves the rest owed.\nA forgiveness can be undone above, like a payment.\nIn Payments, Forgiven this month shows how much you forgave this month.",
        ],
        calc: [
          "Perdonar es lo único que borra una deuda sin un pago. No cuenta como cobrado ni como propina, y no toca el adelanto del cliente.\nPerdonar también reinicia su reloj: si después se atrasa otra vez, los días cuentan desde el perdón, no desde el último pago viejo.",
          "Forgive is the only way to clear a debt without a payment. It does not count as collected or as a tip, and it does not touch the client's advance.\nForgiving also restarts their clock: if they fall behind again, the days count from the forgiveness, not from the old last payment.",
        ],
        example: [
          "Doña Carmen, de 82 años, te debe $35 de un corte de agosto y se le hace difícil pagar. Tocas Perdonar: Por cobrar baja $35 y Perdonado este mes sube $35. Su próximo corte se cobra normal.",
          "Doña Carmen, 82, owes $35 for an August cut and is struggling to pay. You tap Forgive: To collect drops $35 and Forgiven this month rises $35. Her next cut is charged as usual.",
        ],
        cases: [
          "Te equivocaste de cliente: Deshacer devuelve la deuda completa.\nSolo quieres perdonar una parte: escribe solo esa cantidad al perdonar; el resto se queda debiendo.\nQuieres darlo de baja: perdona primero si no vas a cobrar; así su deuda no queda colgando en Por cobrar.\nSi después te paga lo que le perdonaste: en su ficha toca Adelanto (o escribe la cantidad y toca Pagado). Ese dinero queda a su favor para sus próximos cortes y aparece en Cobrado con la marca «Adelanto»: ya no se esconde en el total.",
          "Wrong client: Undo brings the whole debt back.\nYou only want to forgive part: type just that amount when forgiving; the rest stays owed.\nYou want to take them off: forgive first if you won't collect, so the debt does not linger in To collect.\nIf they later pay what you forgave: on their file tap Advance (or type the amount and tap Paid). That money stays in their favor for their next cuts and appears in Collected labeled “Advance”: it no longer hides in the total.",
        ],
        mistake: [
          "Confundir perdonar con esperar: un atraso que sí vas a cobrar se queda en En espera, no se perdona.",
          "Confusing forgive with wait: a late payment you will still collect stays in Waiting, not forgiven.",
        ],
        related: ["por-cobrar", "espera", "archivo"],
        go: { to: "/cobros", focus: "cob-perdonado", where: ["Cobros, Perdonado este mes", "Payments, Forgiven this month"] },
        terms: [["Perdonado este mes", "Forgiven this month"], ["Perdonado", "Forgiven"]],
      },
      {
        id: "propina",
        title: ["Propinas", "Tips"],
        sum: ["Dinero de más que no toca la deuda, sumado mes a mes.", "Extra money that does not touch the debt, added up month by month."],
        what: [
          "Dinero de más que te dan. No baja ni sube la deuda y no entra en Cobrado.",
          "Extra money they give you. It does not change the debt and does not count in Collected.",
        ],
        how: [
          "Al marcar Hecho o al registrar un pago, escribe la propina en su casilla.\nSi solo te dan propina, se anota sola, sin pago.\nEn Estudio, Propinas: lo del año, cuántas veces, el promedio, quién da más y una barra por cada uno de los últimos 12 meses.",
          "When you mark Done or record a payment, type the tip in its box.\nIf they only give a tip, it is recorded on its own, with no payment.\nIn Stats, Tips: the year's total, how many times, the average, who tips most, and a bar for each of the last 12 months.",
        ],
        calc: [
          "La propina se guarda aparte del pago. Por eso no cambia la deuda, no cuenta en Cobrado ni en $ por hora, y en Cada año va aparte del dinero cobrado.",
          "A tip is stored apart from the payment. So it does not change the debt, does not count in Collected or $ per hour, and in Each year it sits apart from money collected.",
        ],
        example: [
          "María paga su corte de $45 con un billete de $50 y te dice quédate el cambio. Hecho y cobrado, propina 5: Cobrado sube $45 y Propinas $5. En diciembre ves que este año María te dejó $60 en propinas, la que más.",
          "María pays her $45 cut with a $50 bill and says keep the change. Done and paid, tip 5: Collected rises $45 and Tips $5. In December you see María left you $60 in tips this year, the most of anyone.",
        ],
        cases: [
          "Te dan de más porque deben: no es propina; anótalo como pago o abono.\nDeshaces el Hecho: la propina de ese Hecho no se borra sola; revísala en sus pagos.",
          "They give extra because they owe: it is not a tip; record it as a payment or partial.\nYou undo the Done: that Done's tip is not removed on its own; check it in their payments.",
        ],
        mistake: [
          "Anotar un adelanto como propina: no pagaría el próximo corte.",
          "Recording an advance as a tip: it would not pay the next cut.",
        ],
        related: ["hecho", "ficha-deuda", "cobrado", "cada-anio"],
        go: { to: "/", where: ["Hoy, al marcar Hecho", "Today, when you mark Done"] },
        terms: [["Propina", "Tip"]],
      },
    ],
  },

  /* ------------------------------------------------------------------ 5 */
  {
    id: "estudio",
    title: ["Estudio y Asesor", "Stats and Advisor"],
    intro: ["Tus cifras en el tiempo, y un consejo claro.", "Your figures over time, and plain advice."],
    topics: [
      {
        id: "estudio",
        title: ["Estudio | Asesor", "Stats | Advisor"],
        sum: ["Dos vistas: tus cifras, o qué hacer con ellas.", "Two views: your figures, or what to do with them."],
        what: [
          "Estudio son tus cifras en el tiempo. Asesor te dice en palabras simples cómo va el negocio.",
          "Stats is your figures over time. Advisor tells you in plain words how the business is doing.",
        ],
        how: [
          "Arriba eliges Estudio o Asesor; la pantalla recuerda tu elección.\nLa brújula de la barra de arriba te lleva directo al Asesor desde cualquier pantalla.\nCada bloque empieza con su cifra grande y una frase; el detalle va debajo.\nCada bloque se pliega; el pin lo deja abierto. Desplegar abre todo.\nLa lupa deja solo los bloques que tienen esa palabra.\nEl botón de orden, junto al título, sube o baja cada bloque; Guardar pregunta antes y Orden de siempre lo devuelve.",
          "On top you pick Stats or Advisor; the screen remembers your choice.\nThe compass in the top bar takes you straight to the Advisor from any screen.\nEach block starts with its big figure and one sentence; detail goes below.\nEach block folds; the pin keeps it open. Expand opens everything.\nThe magnifying glass leaves only the blocks with that word.\nThe order button, next to the title, moves each block up or down; Save asks first and Usual order puts it back.",
        ],
        calc: [
          "Todo sale de lo que marcas en la app: patios hechos (por su fecha), pagos (por el día en que entran), horas confirmadas y metas. Nada se adivina: si algo no se anotó, no cuenta.",
          "Everything comes from what you mark in the app: finished yards (by their date), payments (by the day they come in), confirmed hours, and goals. Nothing is guessed: if it was not recorded, it does not count.",
        ],
        example: [
          "Lo que más miras es cuánto te deben y tu $ por hora. Abres el orden, subes Quién te debe y $ por hora arriba del todo, y Guardar. Desde ese día Estudio abre con esas dos cifras.",
          "What you check most is what you are owed and your $ per hour. You open the order, move Who owes you and $ per hour to the very top, and Save. From then on Stats opens with those two.",
        ],
        cases: [
          "Empiezas de cero: los bloques dicen qué falta para mostrar algo (marcar cortes, confirmar horas, poner metas).\nCancelas el orden: no cambia nada.",
          "Starting from zero: blocks say what is missing to show something (mark cuts, confirm hours, set goals).\nYou cancel the order: nothing changes.",
        ],
        related: ["este-mes", "asesor", "meta-mes", "por-hora"],
        go: { to: "/estadisticas", view: "estudio", where: ["Estudio", "Stats"] },
        terms: [["Cifras", "Figures"], ["Estudio", "Stats"], ["Orden de las cifras", "Order of the figures"], ["Orden de siempre", "Usual order"]],
      },
      {
        id: "este-mes",
        title: ["Este mes", "This month"],
        sum: ["Cobrado y hecho, contra lo esperado del mes.", "Collected and done, against the month's expected."],
        what: [
          "El anillo grande es lo cobrado este mes; el de adentro, el trabajo ya hecho. Los dos se miden contra lo esperado.",
          "The big ring is what you collected this month; the inner one, the work already done. Both are measured against expected.",
        ],
        how: [
          "Mira el anillo grande: cuánto del mes ya entró en dinero.\nMira el de adentro: cuánto del trabajo del mes ya está hecho.\nDebajo: Te deben, la comparación con el mes pasado a esta misma fecha y la tasa de cobro de 90 días.",
          "Look at the big ring: how much of the month already came in as money.\nLook at the inner one: how much of the month's work is done.\nBelow: Owed to you, the comparison with last month to the same date, and the 90-day collection rate.",
        ],
        calc: [
          "Esperado = trabajo hecho este mes + lo pendiente desde hoy hasta fin de mes + lo atrasado de este mes.\nCobrado = pagos, abonos y adelantos desde el día 1 hasta hoy.\nTasa de cobro = lo cobrado ÷ el trabajo hecho en los últimos 90 días. Puede pasar de 100% porque los adelantos cuentan cuando entran.",
          "Expected = work done this month + what is pending from today to month end + this month's late work.\nCollected = payments, partials, and advances from the 1st to today.\nCollection rate = collected ÷ work done over the last 90 days. It can pass 100% because advances count when they come in.",
        ],
        example: [
          "Día 15. Esperado del mes: $4.000 (hecho $2.100, por hacer $1.800, atrasado $100). Cobraste $1.700. El anillo grande es lo cobrado de lo esperado: 1.700 de 4.000 = 43%. El de adentro, el trabajo hecho: 2.100 de 4.000 = 53%. La brecha de $400 entre hecho y cobrado es deuda nueva del mes.",
          "The 15th. Expected this month: $4,000 (done $2,100, to do $1,800, late $100). You collected $1,700. The big ring is collected out of expected: 1,700 of 4,000 = 43%. The inner one is work done: 2,100 of 4,000 = 53%. The $400 gap between done and collected is new debt this month.",
        ],
        cases: [
          "Un día de lluvia mueve patios al mes siguiente: lo esperado de este mes baja.\nCobras deuda vieja este mes: el anillo de cobrado puede adelantarse al de trabajo.",
          "A rain day pushes yards into next month: this month's expected drops.\nYou collect old debt this month: the collected ring can pass the work ring.",
        ],
        related: ["meta-mes", "cobrado", "ingresos-mes", "agenda-todo"],
        go: { to: "/estadisticas", view: "estudio", focus: "cif-pulso", where: ["Estudio, Este mes", "Stats, This month"] },
        terms: [["Anillo", "Ring"], ["Esperado", "Expected"], ["Tasa de cobro", "Collection rate"]],
      },
      {
        id: "meta-mes",
        title: ["Metas de patios", "Yard goals"],
        sum: ["Tu meta diaria, y cuántos patios por día faltan para el mes.", "Your daily goal, and how many yards a day are left for the month."],
        what: [
          "La meta del mes suma la meta de patios de cada día de trabajo. La rayita marca dónde deberías ir hoy.",
          "The month goal adds up the yard goal of each working day. The tick shows where you should be today.",
        ],
        how: [
          "En Esfuerzo de la semana toca un día y pon su meta de patios (empieza en 8, o en lo que ya cortaste ese día); las mismas metas se ponen todas juntas en Ajustes, El trabajo, Metas de la semana.\nEsa meta queda también para ese día de la semana en las semanas siguientes.\nMeta del mes junta todo: lo hecho, la rayita de hoy y cuántos patios por día te faltan.\nCada barra de Esfuerzo es verde si llegaste, roja si un día pasado quedó corto y amarilla mientras hoy sigue en curso.",
          "In This week's effort tap a day and set its yard goal (it starts at 8, or at what you already cut that day); the same goals can all be set together in Settings, The work, Weekly goals.\nThat goal also stays for that weekday in later weeks.\nMonth goal pulls it together: what is done, today's tick, and how many yards a day are left.\nEach Effort bar is green if you reached it, red if a past day fell short, and yellow while today is in progress.",
        ],
        calc: [
          "Meta del mes = suma, día por día, de la meta de esa fecha (o la de ese día de la semana). No suman los días libres, los días que casi nunca se trabajan ni las vacaciones.\nHecho = todos los trabajos hechos del mes (cortes, extras y de una vez).\nRayita = la meta de los días ya pasados.\nPor día = lo que falta ÷ los días de trabajo que quedan, contando hoy, redondeado hacia arriba.",
          "Month goal = sum, day by day, of that date's goal (or that weekday's). Days off, almost-never days, and vacation do not add.\nDone = every job done this month (cuts, extras, and one-time).\nTick = the goal of the days already past.\nPer day = what is left ÷ the working days left, counting today, rounded up.",
        ],
        example: [
          "Meta de 10 patios de lunes a sábado. Noviembre tiene 25 días de trabajo: meta del mes 250. Día 17, llevas 140 y la rayita marca 150: vas 10 atrás. Quedan 11 días contando hoy: 110 ÷ 11 = 10 por día. Contratas ayuda el sábado y le pones 16: la meta sube y ese número también.",
          "A 10-yard goal Monday to Saturday. November has 25 working days: month goal 250. On the 17th you have 140 and the tick is at 150: 10 behind. 11 days left counting today: 110 ÷ 11 = 10 a day. You hire help Saturday and set 16: the goal rises and so does that number.",
        ],
        cases: [
          "Quitas la meta de una fecha: esa fecha vuelve a la meta de su día de la semana.\nMarcas un día libre: su meta deja de contar y el por día se reparte en los demás.\nSin metas: el bloque te pide tocar un día para poner la primera.",
          "You clear a date's goal: that date goes back to its weekday's goal.\nYou mark a day off: its goal stops counting and the per-day spreads over the rest.\nNo goals: the block asks you to tap a day to set the first one.",
        ],
        related: ["este-mes", "dias-libres", "vacaciones", "asesor-chequeos"],
        go: { to: "/estadisticas", view: "estudio", focus: "cif-meta", where: ["Estudio, Meta del mes", "Stats, Month goal"] },
        terms: [["Meta", "Goal"], ["Meta del mes", "Month goal"], ["Esfuerzo de la semana", "This week's effort"]],
      },
      {
        id: "ingreso-fijo",
        title: ["Ingreso fijo del mes", "Steady monthly income"],
        sum: ["Tu piso: lo que entra si todo sigue igual.", "Your floor: what comes in if nothing changes."],
        what: [
          "Lo que dejan tus clientes fijos activos en un mes normal. Es tu piso: lo que entra si todo sigue igual.",
          "What your active regular clients bring in a normal month. It is your floor: what comes in if nothing changes.",
        ],
        how: [
          "Mira la cifra grande: tu mes normal.\nDebajo, los clientes que más aportan y cuántas visitas suman al mes.\nCompáralo con Este mes para ver si el mes va por encima o por debajo de tu piso.",
          "Look at the big figure: your normal month.\nBelow, the clients who bring the most and how many visits they add up to a month.\nCompare it with This month to see whether the month runs above or below your floor.",
        ],
        calc: [
          "Por cada cliente regular activo: visitas al mes × precio. Las visitas salen del ritmo de su ficha, el mismo con que se siembra su agenda: cada semana, unas 4,35; cada 2 semanas, unas 2,17; cada 10 días, unas 3; dos veces por semana, unas 8,7; 1 vez al mes, 1. Solo si la ficha trae una frecuencia personalizada en días se divide 30,44 entre esos días. No cuentan extras, trabajos de una vez, clientes en pausa, la lista negra ni las temporadas.",
          "For each active regular client: visits a month × price. The visits come from the rhythm on his file, the same one his schedule is seeded with: weekly, about 4.35; every 2 weeks, about 2.17; every 10 days, about 3; twice a week, about 8.7; once a month, 1. Only when the file carries a custom frequency in days is 30.44 divided by those days. Extras, one-time jobs, paused clients, the blacklist, and seasons do not count.",
        ],
        example: [
          "20 clientes semanales a $45 (unas 4,35 visitas: $196 cada uno) y 10 cada 2 semanas a $55 (unas 2,17 visitas: $120 cada uno): 20 × 196 + 10 × 120 = $5.120 al mes. Si pausas a un semanal, el piso baja $196.",
          "20 weekly clients at $45 (about 4.35 visits: $196 each) and 10 every 2 weeks at $55 (about 2.17 visits: $120 each): 20 × 196 + 10 × 120 = $5,120 a month. Pause one weekly client and the floor drops $196.",
        ],
        cases: [
          "Subes un precio: el piso sube en el acto.\nUn mes con 5 semanas: dejas más que el piso, porque el piso cuenta el promedio (unas 4,35 visitas), no las 5 de ese mes.\nEn invierno con temporada: entras por debajo del piso; es normal.",
          "You raise a price: the floor rises at once.\nA 5-week month: you bring in more than the floor, because the floor counts the average (about 4.35 visits), not that month's 5.\nIn winter with a season on: you come in under the floor; that is normal.",
        ],
        related: ["este-mes", "pausa", "asesor-chequeos", "temporada"],
        go: { to: "/estadisticas", view: "estudio", focus: "cif-fijo", where: ["Estudio, Ingreso fijo del mes", "Stats, Steady monthly income"] },
        terms: [["Ingreso fijo", "Fixed income"], ["Piso", "Floor"]],
      },
      {
        id: "por-hora",
        title: ["$ por hora", "$ per hour"],
        sum: ["Cuánto ganas por cada hora trabajada.", "What you earn for each hour worked."],
        what: [
          "Lo cobrado dividido entre tus horas confirmadas, en la semana y en el mes. El anillo compara la semana con el mes.",
          "What you collected divided by your confirmed hours, for the week and the month. The ring compares the week with the month.",
        ],
        how: [
          "La cifra grande es tu $ por hora de esta semana (o del mes si esta semana aún no tiene horas).\nDebajo van las horas y el dinero de cada tramo.\nConfirma tus horas al final del día para que la cifra sea real.",
          "The big figure is this week's $ per hour (or the month's if this week has no hours yet).\nBelow are each stretch's hours and money.\nConfirm your hours at day's end so the figure is real.",
        ],
        calc: [
          "$ por hora = lo cobrado ÷ horas confirmadas. Las dos cosas cuentan hasta el último día confirmado: hoy entra solo cuando confirmas hoy. Anillo = $ por hora de la semana ÷ el del mes; lleno es igual o mejor.",
          "$ per hour = collected ÷ confirmed hours. Both count up to the last confirmed day: today joins only once you confirm today. Ring = this week's $ per hour ÷ the month's; full means as good or better.",
        ],
        example: [
          "Semana: cobraste $1.260 en 31 h 30 min confirmadas: $40 por hora. Mes: $3.900 en 108 h: $36 por hora. El anillo va lleno porque la semana va mejor que el mes.",
          "Week: you collected $1,260 over 31 hr 30 min confirmed: $40 an hour. Month: $3,900 over 108 hr: $36 an hour. The ring is full because the week beats the month.",
        ],
        cases: [
          "Cobras una deuda grande un día: el $ por hora de esa semana sube, aunque no trabajaste más.\nNo confirmas varios días: a los dos días se toma el horario de Ajustes.\nLas propinas no cuentan.",
          "You collect a big debt one day: that week's $ per hour jumps, though you did not work more.\nYou skip confirming for days: after two days the Settings hours are used.\nTips do not count.",
        ],
        related: ["horas", "cobrado", "semana-vs"],
        go: { to: "/estadisticas", view: "estudio", focus: "cif-hora", where: ["Estudio, $ por hora", "Stats, $ per hour"] },
      },
      {
        id: "ingresos-mes",
        title: ["Ingresos, mes a mes", "Income, month by month"],
        sum: ["Lo cobrado cada mes contra lo trabajado.", "Collected each month against work done."],
        what: [
          "Verde: lo cobrado cada mes. Línea punteada: lo que valió el trabajo hecho ese mes.",
          "Green: collected each month. Dotted line: what that month's work was worth.",
        ],
        how: [
          "Son los últimos 12 meses; el último va en curso.\nToca un mes para ver su detalle: cortes, extras, trabajos de una vez y propinas.\nSi la línea va por encima del verde, ese mes quedó dinero por cobrar.",
          "It shows the last 12 months; the last one is in progress.\nTap a month for its detail: cuts, extras, one-time jobs, and tips.\nWhen the line runs above the green, money was left to collect that month.",
        ],
        calc: [
          "Verde = pagos, abonos y adelantos por el mes en que entraron. Línea = precio de los trabajos hechos por el mes de su fecha. Las propinas van aparte.",
          "Green = payments, partials, and advances by the month they came in. Line = price of finished jobs by the month of their date. Tips are kept apart.",
        ],
        example: [
          "Julio: trabajaste $5.200 y cobraste $4.600: la línea va $600 por encima. Agosto: trabajaste $4.900 y cobraste $5.300 porque entró parte de lo de julio. Mirando los dos meses juntos, ves que la gente paga con un mes de atraso.",
          "July: $5,200 of work and $4,600 collected: the line runs $600 above. August: $4,900 of work and $5,300 collected because part of July came in. Looking at both, you see people pay a month late.",
        ],
        related: ["este-mes", "cobrado", "semana-vs", "cada-anio"],
        go: { to: "/estadisticas", view: "estudio", focus: "cif-mes", where: ["Estudio, Ingresos mes a mes", "Stats, Income month by month"] },
      },
      {
        id: "quien-debe",
        title: ["Quién te debe", "Who owes you"],
        sum: ["Lo que te deben, por antigüedad.", "What you are owed, by age."],
        what: [
          "Lo que te deben, repartido por la edad de cada trabajo sin pagar.",
          "What you are owed, split by the age of each unpaid job.",
        ],
        how: [
          "Arriba, el total y las franjas: 0–30, 31–60, 61–90 y más de 90 días, más Saldo inicial.\nDebajo, quién debe más, con su trabajo sin pagar más viejo y su estado (al corriente, En espera, Alto riesgo).\nToca un nombre para abrir su ficha.",
          "On top, the total and the bands: 0–30, 31–60, 61–90, and over 90 days, plus Opening balance.\nBelow, who owes the most, with their oldest unpaid job and their state (current, Waiting, High risk).\nTap a name to open their file.",
        ],
        calc: [
          "Un pago cubre primero lo más viejo. Por eso la deuda que queda se reparte en los trabajos más recientes, del más nuevo al más viejo, hasta cubrir el saldo. Lo que sobra (deuda de antes del primer corte anotado) va a Saldo inicial. Fiabilidad de pago mide si pagan a tiempo; no es el mismo número que Por cobrar.",
          "A payment covers the oldest first. So the remaining debt is spread over the most recent jobs, newest to oldest, until the balance is covered. Anything left (debt from before the first recorded cut) goes to Opening balance. Payment reliability measures whether they pay on time; it is not the same number as To collect.",
        ],
        example: [
          "Pedro debe $135. Sus últimos cortes: hoy hace 10 días ($45), hace 24 ($45) y hace 38 ($45). Los $135 se reparten: $90 en 0–30 y $45 en 31–60. Si te debía $50 de antes de la app y nunca los pagó, esos van en Saldo inicial.",
          "Pedro owes $135. His last cuts: 10 days ago ($45), 24 days ago ($45), and 38 days ago ($45). The $135 splits into $90 in 0–30 and $45 in 31–60. If he owed $50 from before the app and never paid it, that sits in Opening balance.",
        ],
        cases: [
          "Te paga una parte: se cubren los trabajos más viejos y la franja de 31–60 se vacía antes que la de 0–30.\nUn cliente archivado que debe: no aparece aquí; su deuda se ve en su tarjeta, en el Fichero.",
          "They pay part: the oldest jobs are covered and the 31–60 band empties before 0–30.\nAn archived client who owes: not listed here; their debt shows on their card, in the File.",
        ],
        related: ["por-cobrar", "espera", "deuda-anterior", "asesor-grupos"],
        go: { to: "/estadisticas", view: "estudio", focus: "cif-fiabilidad", where: ["Estudio, Quién debe", "Stats, Who owes"] },
        terms: [["Fiabilidad de pago", "Payment reliability"], ["Antigüedad de la deuda", "Debt age"], ["Saldo inicial", "Opening balance"]],
      },
      {
        id: "dias-temporadas",
        title: ["Días y temporadas", "Days and seasons"],
        sum: ["Qué días y qué meses rinden más.", "Which days and months pay best."],
        what: [
          "Cada fila es un mes y cada columna un día de la semana. Más verde, más trabajos hechos.",
          "Each row is a month and each column a weekday. Greener means more jobs done.",
        ],
        how: [
          "Toca un cuadro para ver cuántos trabajos y cuánto valieron.\nDebajo, cada día de la semana con lo que dejó en los últimos 12 meses y cuántos días se trabajó.\nAsí ves qué ruta vale más y qué meses aflojan.",
          "Tap a square to see how many jobs and what they were worth.\nBelow, each weekday with what it brought in over the last 12 months and how many days were worked.\nThat way you see which route is worth more and which months slow down.",
        ],
        calc: [
          "Cuenta los trabajos hechos de los últimos 12 meses por mes y día de la semana. El valor de cada día de la semana es la suma de sus precios; los días trabajados son las fechas distintas con algo hecho.",
          "Counts the finished jobs of the last 12 months by month and weekday. Each weekday's value is the sum of its prices; days worked are the distinct dates with something done.",
        ],
        example: [
          "Ves que tus martes dejaron $14.000 en 48 días ($290 por día) y tus sábados $9.000 en 46 ($195 por día). Si quieres sumar clientes, los sábados tienen espacio; y enero y febrero salen más pálidos: menos patios en invierno.",
          "You see your Tuesdays brought $14,000 over 48 days ($290 a day) and your Saturdays $9,000 over 46 ($195 a day). If you want more clients, Saturdays have room; and January and February look paler: fewer yards in winter.",
        ],
        related: ["temporada", "asesor-pasos", "semana-vs"],
        go: { to: "/estadisticas", view: "estudio", focus: "cif-calendario", where: ["Estudio, Días y temporadas", "Stats, Days and seasons"] },
        terms: [["Mapa de calor", "Heat map"]],
      },
      {
        id: "mejores-clientes",
        title: ["Mejores clientes", "Best clients"],
        sum: ["Quién te dejó más en un año.", "Who brought you the most in a year."],
        what: [
          "Lo que valió el trabajo hecho para cada cliente en los últimos 12 meses. La barra compara con el primero.",
          "What the work done for each client was worth over the last 12 months. The bar compares with the first one.",
        ],
        how: [
          "Salen los 8 que más dejaron, con trabajos, cortes y promedio por trabajo.\nToca un nombre para abrir su ficha.\nUn cliente archivado puede salir si trabajaste para él este año.",
          "The top 8 show, with jobs, cuts, and average per job.\nTap a name to open their file.\nAn archived client can show if you worked for them this year.",
        ],
        calc: [
          "Suma el precio de todos los trabajos hechos (cortes, extras y de una vez) por cliente en los últimos 12 meses, pagados o no. La barra = su total ÷ el total del primero.",
          "Adds the price of every finished job (cuts, extras, and one-time) per client over the last 12 months, paid or not. The bar = their total ÷ the top client's total.",
        ],
        example: [
          "Robert: 50 cortes a $60 más dos podas de $150: $3.300. María: 52 cortes a $45: $2.340. La barra de María llega al 71% de la de Robert, aunque María fue más veces.",
          "Robert: 50 cuts at $60 plus two $150 trims: $3,300. María: 52 cuts at $45: $2,340. María's bar reaches 71% of Robert's, even though María had more visits.",
        ],
        mistake: [
          "Leerlo como quién paga mejor: aquí cuenta el trabajo, no el pago. Para el pago mira Quién te debe.",
          "Reading it as who pays best: this counts work, not payment. For payment see Who owes you.",
        ],
        related: ["asesor-grupos", "quien-debe", "precio-trabajo"],
        go: { to: "/estadisticas", view: "estudio", focus: "cif-mejores", where: ["Estudio, Mejores clientes", "Stats, Best clients"] },
      },
      {
        id: "precio-trabajo",
        title: ["Precio por trabajo", "Price per job"],
        sum: ["Cuánto vale en promedio cada trabajo.", "What each job is worth on average."],
        what: [
          "El promedio de lo que valió cada trabajo hecho en los últimos 12 meses, separado por tipo.",
          "The average value of each job done over the last 12 months, by kind.",
        ],
        how: [
          "Arriba, el promedio de cortes, extras y trabajos de una vez.\nLa línea muestra el precio medio de un corte, mes a mes.\nSi la línea sube, tus subidas de precio están llegando.",
          "On top, the average for cuts, extras, and one-time jobs.\nThe line shows a cut's average price, month by month.\nIf the line rises, your price increases are landing.",
        ],
        calc: [
          "Promedio = suma de precios ÷ número de trabajos, por tipo. Los trabajos de $0 (cortesías) no cuentan. La línea mensual = valor de los cortes del mes ÷ cortes con precio de ese mes.",
          "Average = sum of prices ÷ number of jobs, by kind. $0 jobs (courtesies) do not count. The monthly line = the month's cut value ÷ priced cuts that month.",
        ],
        example: [
          "En marzo tienes 10 cortes: 6 a $40 y 4 a $50. La suma es $440 y el promedio, $44. En abril subes los de $40 a $45: la suma pasa a $470 y el promedio a $47. Le regalas un corte a un vecino ($0): el promedio no baja, porque las cortesías no cuentan.",
          "In March you have 10 cuts: 6 at $40 and 4 at $50. The sum is $440 and the average $44. In April you raise the $40 ones to $45: the sum goes to $470 and the average to $47. You give a neighbor a free cut ($0): the average does not drop, because courtesy cuts don't count.",
        ],
        related: ["precio", "asesor-chequeos", "mejores-clientes"],
        go: { to: "/estadisticas", view: "estudio", focus: "cif-precio", where: ["Estudio, Precio por trabajo", "Stats, Price per job"] },
        terms: [["Ticket promedio", "Average ticket"], ["Cortesía", "Courtesy"]],
      },
      {
        id: "semana-vs",
        title: ["Esta semana y la pasada", "This week vs. last"],
        sum: ["¿Vas mejor o peor que la semana pasada?", "Are you ahead of or behind last week?"],
        what: [
          "Esta semana hasta hoy contra la semana pasada hasta el mismo día. Abajo, las últimas 8 semanas.",
          "This week so far against last week up to the same day. Below, the last 8 weeks.",
        ],
        how: [
          "Arriba: trabajos, cortes y cobrado de esta semana, con la diferencia contra la pasada.\nAbajo: 8 semanas; verde es lo cobrado y la barra de al lado lo que valió el trabajo hecho, por tipo.\nLa semana va de lunes a domingo.",
          "On top: this week's jobs, cuts, and collected, with the difference against last week.\nBelow: 8 weeks; green is collected and the bar beside it what the work was worth, by kind.\nThe week runs Monday to Sunday.",
        ],
        calc: [
          "Si hoy es jueves, compara lunes a jueves de esta semana contra lunes a jueves de la pasada (hoy menos 7 días). Así un lunes no se ve mal contra una semana completa.",
          "If today is Thursday, it compares Monday to Thursday this week against Monday to Thursday last week (today minus 7 days). So a Monday never looks bad against a full week.",
        ],
        example: [
          "Jueves: llevas 31 patios y $1.150 cobrados. La semana pasada a esta altura llevabas 36 y $1.300: −5 patios. Fue el martes de lluvia; con Pasar los de hoy los recuperas el sábado.",
          "Thursday: 31 yards and $1,150 collected so far. Last week by now you had 36 and $1,300: −5 yards. It was Tuesday's rain; you catch up Saturday.",
        ],
        related: ["por-hora", "ingresos-mes", "parar-dia"],
        go: { to: "/estadisticas", view: "estudio", focus: "cif-semana", where: ["Estudio, Esta semana", "Stats, This week"] },
      },
      {
        id: "cada-anio",
        title: ["Cada año y de por vida", "Each year and lifetime"],
        sum: ["Lo cobrado y los cortes, año por año.", "Collected money and cuts, year by year."],
        what: [
          "Cuánto cobraste y cuántos cortes hiciste cada año, y arriba el total de por vida.",
          "How much you collected and how many cuts you made each year, with the lifetime total on top.",
        ],
        how: [
          "Arriba, De por vida: todo lo cobrado desde el primer pago y todos los cortes hechos.\nDebajo, una fila por año con su dinero, sus cortes y sus horas de trabajo.\nEl conteo no se reinicia al cambiar de año.",
          "On top, Lifetime: everything collected since the first payment and every cut done.\nBelow, one row per year with its money, its cuts, and its work hours.\nThe count does not reset when the year changes.",
        ],
        calc: [
          "Son dos cuentas distintas: dinero (pagos, abonos y adelantos, sin propinas) y cortes (patios marcados Hecho, pagados o no). Un corte sin pagar cuenta como corte pero no como dinero.",
          "They are two separate counts: money (payments, partials, and advances, tips apart) and cuts (yards marked Done, paid or not). An unpaid cut counts as a cut but not as money.",
        ],
        example: [
          "2025: $41.000 y 880 cortes. 2026 hasta noviembre: $46.500 y 905 cortes. De por vida: $87.500 y 1.785 cortes. Ya pasaste el año anterior antes de diciembre.",
          "2025: $41,000 and 880 cuts. 2026 through November: $46,500 and 905 cuts. Lifetime: $87,500 and 1,785 cuts. You already beat last year before December.",
        ],
        related: ["ingresos-mes", "propina", "horas"],
        go: { to: "/estadisticas", view: "estudio", focus: "cif-anio", where: ["Estudio, Cada año", "Stats, Each year"] },
        terms: [["De por vida", "Lifetime"]],
      },
      {
        id: "asesor",
        title: ["Asesor: el puntaje", "Advisor: the score"],
        sum: ["De 0 a 100, cómo va tu negocio.", "From 0 to 100, how your business is doing."],
        what: [
          "Un puntaje de 0 a 100 de cómo va el negocio. Con 75 o más, va bien.",
          "A 0 to 100 score of how the business is doing. At 75 or more, it is doing well.",
        ],
        how: [
          "Arriba, el puntaje y una frase, en verde (75 o más), amarillo (50 a 74) o rojo (menos de 50).\nDebajo: lo que te deben, tu ingreso fijo al mes y tus clientes activos.\nLuego vienen Lo que yo haría ahora, tus grupos de clientes y los Cinco chequeos que forman el puntaje.",
          "On top, the score and a sentence, in green (75 or more), yellow (50 to 74), or red (under 50).\nBelow: what you are owed, your fixed monthly income, and your active clients.\nThen come What I'd do now, your client groups, and the Five checks that make the score.",
        ],
        calc: [
          "El puntaje pesa los Cinco chequeos: Cobras a tiempo 30%, Clientes que se van 25%, Tus precios 15%, Semana llena 15% e Ingreso fijo 15%. Cada chequeo da de 0 a 1 y se suma con su peso.",
          "The score weighs the Five checks: Paid on time 30%, Clients leaving 25%, Your prices 15%, Full week 15%, and Fixed income 15%. Each check gives 0 to 1 and is added with its weight.",
        ],
        example: [
          "Un mes bueno: Cobras a tiempo 0,8, Clientes que se van 1, Tus precios 0,8, Semana llena 0,8 e Ingreso fijo 0,6. Cada chequeo suma con su peso: 24 + 25 + 12 + 12 + 9 = 82. Si tres clientes se atrasan y Cobras a tiempo cae a 0,4, ese chequeo da 12 en vez de 24 y el puntaje baja a 70.",
          "A good month: Paid on time 0.8, Clients leaving 1, Your prices 0.8, Full week 0.8, and Fixed income 0.6. Each check adds up with its weight: 24 + 25 + 12 + 12 + 9 = 82. If three clients fall behind and Paid on time drops to 0.4, that check gives 12 instead of 24 and the score falls to 70.",
        ],
        cases: [
          "Sin trabajos hechos todavía: Asesor espera a tener datos.\nUn cliente en la lista negra: no cuenta en nada del Asesor.",
          "No finished jobs yet: Advisor waits for data.\nA blacklisted client: does not count anywhere in Advisor.",
        ],
        related: ["asesor-preguntas", "asesor-chequeos", "asesor-pasos", "asesor-grupos", "estudio"],
        go: { to: "/estadisticas", view: "asesor", where: ["Estudio, botón Asesor", "Stats, Advisor button"] },
        terms: [["Puntaje", "Score"], ["Asesor", "Advisor"]],
      },
      {
        id: "asesor-preguntas",
        title: ["Asesor: pregúntale a tu libro", "Advisor: ask your book"],
        sum: ["Preguntas con respuesta desde tus propios datos.", "Questions answered from your own data."],
        what: [
          "Una puerta en la vista Asesor donde escribes o dictas una pregunta sobre tu negocio, y el Asesor responde solo con lo que tu libro trae: tus cifras, tus nombres y tus fechas.",
          "A gate on the Advisor view where you type or dictate a question about your business, and the Advisor answers only with what your book holds: your figures, your names and your dates.",
        ],
        how: [
          "Escribe la pregunta y toca la flecha, o pulsa Enter.\\nCon el micrófono la dictas: es el mismo dictado de las notas, pensado para las manos ocupadas; cuando termina de oír, la pregunta se hace sola y la respuesta enseña la pregunta tal como la oyó.\\nLa respuesta trae su base (quién entra en la cuenta) y lo que quedó fuera, declarado aparte.\\nCasi cada respuesta trae además su Puente: un botón que te lleva al lugar exacto donde esa cifra vive (la ficha del cliente, Cobros, la Agenda), para verla o actuar sobre ella.\\nSi la pregunta no se puede responder desde el libro, el Asesor lo dice tal cual y ofrece ejemplos de lo que sí sabe.",
          "Type the question and tap the arrow, or press Enter.\\nWith the microphone you dictate it: it is the same dictation the notes use, made for busy hands; when it finishes listening, the question is asked on its own and the answer shows the question as it was heard.\\nThe answer carries its basis (who enters the count) and what was left out, declared apart.\\nMost answers also carry their Bridge: a button that takes you to the exact place where that figure lives (the client's file, Payments, the Schedule), to see it or act on it.\\nIf the question cannot be answered from the book, the Advisor says so plainly and offers examples of what it does know.",
        ],
        calc: [
          "Cada respuesta sale de una sola lectura de tu libro, la misma que alimenta Estudio y Cobros: la cifra de la respuesta es la cifra de las demás pantallas.\\nLa deuda cuenta solo clientes activos, no vetados, con saldo mayor que cero; la deuda de los archivados recientes y la de los vetados se declaran aparte, nunca dentro.\\nCobrado y hecho nunca se mezclan: son dos cuentas distintas, cada una con su nombre, y ninguna respuesta disfraza una con la otra.\\nLa hora solo se nombra con 3 o más visitas medidas de ese cliente; sin tiempo medido no hay hora.",
          "Every answer comes from a single reading of your book, the same one that feeds Studio and Payments: the answer's figure is the figure on the other screens.\\nDebt counts only active, non-blacklisted clients with a balance above zero; the debt of recently archived clients and of blacklisted clients is declared apart, never inside.\\nCollected and completed are never mixed: they are two separate accounts, each under its own name, and no answer dresses one up as the other.\\nThe hour is only named with 3 or more measured visits for that client; without measured time there is no hour.",
        ],
        example: [
          "«¿Quién me debe?» lista cada cliente con su saldo y desde cuándo, el total y su base.\\n«¿Cuánto cobré esta semana?» da lo cobrado y, aparte, el trabajo hecho de la semana.\\n«¿Cuánto gané neto este mes?» no tiene respuesta en el libro: Brizna no lleva tus gastos, y el Asesor lo declara en vez de inventar un neto.",
          "\"Who owes me?\" lists each client with their balance and since when, the total and its basis.\\n\"How much did I collect this week?\" gives the collected and, apart, the week's completed work.\\n\"What was my net this month?\" has no answer in the book: Brizna does not track your expenses, and the Advisor declares that instead of inventing a net.",
        ],
        cases: [
          "Un nombre que no está en el libro: el Asesor lo declara y no lo acomoda a otro cliente ni inventa su cifra.\\nUna pregunta que el libro no puede responder: lo dice y ofrece ejemplos, sin inventar nada.\\nSi le preguntas por sus reglas («¿cuál es la regla para contar la deuda?», «¿con cuántas visitas medidas se nombra la hora?»), te las dice: son las de esta página.\\nSí lee las notas, el aviso y los extras permanentes de la ficha de un cliente que nombres; no busca texto libre en todas las notas a la vez ni lee el contenido de tus ajustes, fuera del nombre de tu negocio y tus metas.\\nTampoco hace acciones: cobrarle a alguien, cambiar un precio o sacar a un cliente del archivo se hace en su pantalla, y el Asesor te dice en cuál.\nSi excluyes a alguien («sin contar a Luis», «excepto Ana»), la cuenta sale sin esa persona y lo dice.\nUn apellido solo también encuentra a su cliente cuando es el único con ese apellido; si dos lo comparten, te nombra a los dos.\nPuedes preguntar por un tramo de días («entre el 11 y el 13 de noviembre», «la primera quincena», «la semana del 16») y por dos partes juntas («la semana pasada y la antepasada juntas»): responde con el total y sus partes.\nSi te corriges dentro de la pregunta («no, mejor…»), manda la última forma.\nUna pregunta doble se responde en sus dos mitades; la mitad que el libro no puede responder se declara, no se pierde.\nTambién puedes comparar o sumar dos meses nombrados («¿cobré más en agosto que en octubre?», «agosto y octubre juntos») y preguntar por la última semana de un mes: responde con las dos cifras y su diferencia, o con el total y sus partes.\nLa exclusión también vale por descripción («sin contar a la que más me debe», «si quito a los dos que más me deben») y por apellido entero («sin las Salvar» saca a las dos).\nLos empates se declaran con sus nombres: si dos clientes pagan lo mismo o tardan lo mismo, la respuesta los nombra a todos.\nLos saldos apartados se pueden sumar entre sí o con la deuda viva cuando lo preguntas («¿cuánto suman los archivados y el vetado juntos?», «¿cuánto me deberían si el vetado también contara?»), siempre declarados aparte.\nSi preguntas cuánto tardas en el corte de un cliente, responde de su tiempo medido, o declara que no tiene visitas medidas: nunca responde con la fecha de su último corte.\nUn fragmento suelto también pregunta: en «cobrado mes» manda la palabra del mes, y la ventana no cae en la semana.\nSi una parte de tu pregunta trae un pronombre sin un nombre que le calce («¿y ella cuánto cobra?» después de preguntar por un cliente), esa parte se declara: el Asesor no lo acomoda en silencio al último nombre.\nTambién responde por un tramo de meses («de agosto a octubre», «entre agosto y octubre»): sirve el tramo entero, y el mes sin movimiento dentro del tramo suma cero, no corta la cuenta en el primer mes.\\nSi el dictado parte una palabra («kua nto me de ben») o la deja en consonantes («cuanto me dbn»), el Asesor la relee con las palabras de sus preguntas y responde la pregunta releída; si no la puede releer entera, lo dice como con cualquier pregunta que no sabe.\\nLa ventana también manda pegada: «estemes» pregunta por el mes, no por la semana, y «elmespasado» por el mes pasado.\\nUn pronombre sin ningún nombre en la pregunta («¿cuánto me debe él?») se declara igual que en la pregunta doble: dame el nombre y te respondo.\\nUn apellido con su artículo («¿cuánto me deben los Sosa?») pregunta por el grupo: la deuda de los dos se suma con sus partes, igual que si los nombras a los dos; «sin contar a los Sosa» los saca a los dos de la cuenta, y «los Sosa sin contar a Bruno» cuenta solo al resto del grupo.\\nLa deuda también se filtra por su nacimiento: «¿cuánto me deben desde diciembre?» cuenta solo las deudas que nacieron de ese mes en adelante, y lo declara en la respuesta.\nLa deuda también se recorta por grupo y por tramo: «¿cuánto me deben los pausados?», «¿cuánto suma la deuda de más de un mes?», «¿qué tramo de tardanza tiene más deuda?» y «¿quiénes deben 3 o más trabajos?» se responden sobre ese grupo solo, nombrando el recorte; «¿cuántos clientes están al día?» cuenta los activos sin saldo, y «¿cuántos tengo en lista negra?» cuenta los vetados.\nTambién sabe de altas: «¿cuál es mi cliente más viejo?» y «¿quién entró este mes como cliente nuevo?» se responden con la fecha de alta de cada ficha.\nTambién pregunta por la clase de los pagos: «¿quiénes me pagaron parcial?», «¿cuánto entró de pagos adelantados?», «¿cuántos pagos fueron completos?» y «¿quién pagó sin deber nada?» se responden desde la lista de pagos del mes, con su base declarada (un pago es parcial cuando no llega al precio del corte de su cliente, y completo cuando lo cubre).\nLa propina se lee de su pago: «¿cuánto cobré en propinas en el año?» suma la ventana que nombres, y «¿quién dejó la propina más grande?» nombra a su dueño.\nCuando una respuesta nombra de quién vino lo cobrado, el total que encabeza es la suma de esos mismos pagos.\n«¿Cuánto cobré contra lo que hice este mes?» pone las dos cuentas del mes frente a frente, cada una con su nombre y su diferencia.\n«¿Cuánto me falta por cobrar de lo hecho?» se declara: los pagos no vienen atados a un trabajo, así que esa resta no es limpia, y el Asesor te da en cambio la deuda viva de hoy.\nQuién pagó por adelantado y quién tiene crédito son dos preguntas distintas: la primera sale de la lista de pagos del mes, con nombre, monto y fecha; la segunda sale de las fichas, con el crédito que cada uno guarda hoy. Un cliente puede estar en una lista y no en la otra.\nSi preguntas a quién cobrarle o llamarle primero, el Asesor ordena por antigüedad de la deuda (la más vieja primero, porque es la que más riesgo corre de no cobrarse) y te dice esa base; el orden de cobro de los que más deben usa ese mismo orden dentro del grupo. El riesgo de perder a alguien sin cobrar se lee de la deuda vieja, no de la pausa. Si preguntas quién paga siempre tarde, el Asesor declara que el libro no guarda ese historial y te da los que más llevan debiendo hoy. Y si preguntas si vale la pena insistirle a un vetado, el juicio es tuyo: el Asesor te da la deuda que los de la lista negra guardan, porque la lista marca el servicio, no el cobro.\nSi preguntas por un cliente con una pregunta de veredicto, el Asesor te da el veredicto y no solo su tarjeta: si está al día lo dice con su deuda o su cero; cuántas veces le cortaste se cuenta de los trabajos anotados, con la fecha hasta donde la lista llega; si dejó propina lo dice con el total y la mayor; y si te ha pagado siempre, la respuesta mira sus trabajos sin pagar antes de decir que sí. Si preguntas si un cliente tiene crédito o deuda, la respuesta trae las dos cuentas de su ficha. Y la ficha entera de un cliente trae también su teléfono y su dirección, o declara que no están anotados.\nLos nombres se leen completos: si preguntas por un nombre completo que no está en el libro, el Asesor lo declara en vez de acomodarlo al cliente que se llama parecido, en cualquier familia. Y si preguntas por un nombre de pila que tienen varios clientes, el Asesor declara cuántos son y te responde por cada uno, o te pide el nombre completo cuando son muchos; nunca elige uno en silencio.\nLos supuestos con base en el libro sí se componen: si todos pagan entra la deuda viva de hoy; si paga un cliente, queda la deuda del resto; la semana que viene se suma de la agenda puesta, con su ventana dicha; el mes que viene al ritmo de este se dice como proyección de lo cobrado; y para llegar a una meta se resta lo que ya cobraste. El supuesto sin base en el libro sigue sin respuesta: lo que no ha pasado no está escrito.\nY las exclusiones componen: sin contar a un grupo (los pausados, los vetados, los de temporada, los adelantados), la cuenta de cada familia sale ya recortada, con el recorte nombrado; las propinas de los pagos parciales se leen de quienes pagaron a medias; y a quién llamar se puede acotar por monto, con la lista en orden de antigüedad.\nLos grupos también se preguntan por ritmo y por precio: quiénes son los de corte semanal, los quincenales o los mensuales, cuántos cobran menos de una cifra o pagan una cifra o más, y cuántos activos no tienen próximo corte puesto; todo sobre tus clientes activos, con la base dicha.\nEl dato de contacto compone: el teléfono o la dirección salen también pegados al conjunto que preguntes (los de mañana, los de hoy, los que deben más de un mes, el que más debe, la ruta de un día), y puedes preguntar a quién no le tienes el teléfono o la dirección; si un cliente cambió de dato, el libro guarda solo el actual y así lo dice.\nLo dado y lo hecho no se confunden: cuánto te ha dado un cliente en el año se suma de sus pagos, y el trabajo hecho para él se nombra aparte como la cuenta distinta que es; también puedes comparar lo dado entre dos clientes.\nCuando dos clientes comparten nombre o apellido y preguntas cuánto te deben entre los dos, la suma sale con la parte de cada uno, también cuando uno de los dos no debe nada.\nLa agenda de un día trae todos los cortes puestos para ese día, también los de los clientes de una vez: si una clienta de una vez tiene su corte puesto mañana, sale en la lista de mañana y en su suma.\nEl supuesto con día suma la agenda de ese día: si preguntas cuánto juntas hoy si te pagan todos, la cuenta es la de los cortes pendientes de hoy, y la deuda viva entera se nombra aparte como la otra cuenta que es; sin día, el supuesto sigue siendo la deuda viva.\nLo cobrado con propinas se suma cuando lo pides junto: cuánto cobraste con todo y propinas responde el total con sus dos partes, lo de trabajo y lo de propinas; la propina sola se sigue declarando aparte cuando preguntas solo por ella.\nEl contraste de un cliente pone sus dos cuentas juntas: cuánto le hiciste contra cuánto te pagó, sobre el alcance de los trabajos anotados, con la diferencia dicha; y sin nombre también: quién te pagó por encima de lo hecho, quién va parejo y a quién le hiciste trabajo sin que te pague nada.\nLos comandos de escritura reciben su falta en cualquier redacción: anotar un pago, poner en pausa, subir un precio, cambiar un ritmo o archivar se declara que no se hace desde aquí, con la pantalla donde sí se hace.\nY las preguntas de uso reciben su pantalla con el gesto: cómo se anota un pago, cómo se pone la pausa, cómo se marca un corte hecho, dónde se ven los números y cómo se archiva un cliente.\nDonde el libro guarda la fecha de alta, también se lee la antigüedad: tu cliente más nuevo y el más viejo, quiénes entraron en un año y cuándo entró un cliente nombrado; donde no la guarda, esa falta se declara.\nLa deuda también se recorta por el ritmo y por la banda de precio: cuánto deben los de cada 7 días o los que cobran entre 40 y 60, quiénes están en una banda y cuál es el precio que más se repite.\\nLa deuda por ritmo cruza en todas sus redacciones: con «cada» y su cifra sin la palabra «días», con el ritmo en palabras (los quincenales, los de cada dos semanas) y con el ciclo en inglés; la cifra pegada a «cada» es el ritmo del grupo, nunca un saldo exacto.\\nLo puesto de hoy también se suma y se cuenta, como lo de mañana: su total y su conteo salen de los pendientes del día, y los pagos de hoy se listan por lo cobrado en los dos idiomas. El censo da su conteo pelado de activos y de fijos cuando se le pregunta por su palabra.\\nLo puesto de un día nombrado también se suma y se cuenta: el total y el conteo de ese día salen de su agenda, y el conteo de mañana se lee en el suyo.\\nEl tiempo medido se suma y se cuenta sobre el libro entero: la suma da los minutos de todos los medidos y el conteo los nombra a todos, también al de una vez; la hora sigue saliendo de los fijos. El cliente más lento se nombra como el más rápido, y un trabajo vale en promedio lo que el hecho anotado da entre sus trabajos.\\nLos conteos de la semana se piden también por su nombre: el conteo o la cuenta de pagos de esta semana o de la pasada sale del cobrado con sus pagos contados, y el de trabajos de la semana pasada sale del hecho con sus trabajos contados.\\nLa semana también se lee por sus días extremos: el día con más puesto y el de menos se nombran con su suma y su conteo, y lo puesto de hoy y de mañana se suma junto con su desglose. El conteo de temporada que deben sale de la deuda con su filtro, y el de deudores que pasan de una cifra sale del umbral de saldo.\\nEl año también se cuenta por su clase: los cortes, los trabajos, los únicos y los extras del año salen de los trabajos anotados, con su base dicha. El umbral de saldo también lee por abajo, y los fijos entran en el filtro de la deuda por su nombre. Los pagos con propina de una ventana se cuentan, con su total al lado.\\nLos extremos de un mes se piden también en redacción suelta: qué trabajo fue el más caro o el más barato de un mes nombrado sale de ese mes, con su empate declarado cuando lo hay.\\nLos bordes del libro también se leen: el primer trabajo anotado sale con su cliente, su monto y su fecha, y el día con más pagos de un mes se nombra con su conteo, con el empate declarado cuando dos días comparten la cabeza.\\nLa diferencia de un mes también se lee: lo hecho menos lo cobrado de ese mes, con las dos cifras a la vista, y los pagos de un mes nombrado se cuentan por su nombre de conteo.\\nLos días de un mes nombrado también se cuentan: en cuántos días entraron pagos y en cuántos días se hizo trabajo, cada cuenta con su cifra.\\nEl cliente más antiguo también se nombra: por la fecha de su primer trabajo anotado, con el año dicho cuando no es el del año en curso.\\nEl cliente con más trabajo de un mes nombrado también se nombra, en cualquier mes: sale de la suma de sus trabajos de ese mes.\\nLas cabezas de cada alcance también se nombran: quien más pagó en un mes pasado sale de los pagos de ese mes, quien más trabajo hizo en el año sale de su valor del año, y los trabajos de hoy se cuentan por su nombre de conteo sin mezclarse con lo pendiente.\\nLas caras de menos también se nombran: quien menos trabajo hizo en un mes sale de la suma de sus trabajos, el deudor más chico sale por su nombre, y la propina más grande declara su empate con todas sus dueñas cuando la comparten.\\nCada alcance tiene su cara de menos: quien menos pagó en un mes sale de los pagos de ese mes, quien menos trabajo hizo en el año sale de su valor del año, la propina de un mes se promedia entre sus pagos con propina, y los clientes de un mes se cuentan por los que tuvieron trabajo ese mes.\\nUn día nombrado también se cuenta por su fecha exacta: cuántos trabajos se hicieron y cuántos pagos entraron ese día, sin mezclarlo con su lista ni con el total de su mes.\\nEl año también se cuenta y se promedia: los clientes del año se cuentan por los que tuvieron trabajo ese año, la propina del año se promedia entre sus pagos con propina, y la deuda de un grupo nombrado, como los de una vez, sale por su puerta de deuda y no por los trabajos de su clase.\\nLa deuda más antigua se lee por su dueña: el saldo más viejo sale con su nombre, su monto y su fecha, y no se mezcla con el cliente más antiguo por su primer trabajo, que es otra lectura.\\nLas semanas con nombre propio también se leen por su cuenta: las propinas de la semana antepasada salen con su total y su conteo de pagos, el que más propina dejó en un mes sale con su empate declarado, y los clientes que pagaron en un mes se cuentan por los que dejaron pagos ese mes.\\nLos que dejaron propina también se cuentan: en un mes y en el año, los propinantes se cuentan por su nombre entre los pagos con propina de ese alcance, aparte del total de la propina y del conteo de sus pagos.\\nEl ritmo de un cliente se lee por su nombre: preguntado por su ritmo o su frecuencia, el cliente contesta con su ritmo por delante, junto a su precio por corte.\\nLa deuda con filtro de monto trae su total: los que deben más o menos de una cifra, dicha en dígito o en palabra, salen con su suma y su conteo junto a su lista.\\nLa fecha de una deuda se lee por su nombre completo: preguntada por su desde cuándo, la deuda contesta con su monto y su fecha por delante, con su año.\\nLos huecos de contacto se cuentan por su dato: cuántos clientes no tienen teléfono y cuántos no tienen dirección salen contados y nombrados, aparte de la lista entera de lo que falta.\\nLa deuda se acota también por su edad: los que deben hace más o menos de tantos días, o entre dos edades, salen con su total y su conteo por los días de su fecha, no por un monto. Y los trabajos sin pagar cuentan a sus clientes: cuántos tienen trabajos sin pagar y cuántos deben uno, dos o tres o más, cada uno con los suyos.\\nEl orden dentro del día se declara: el libro trae los cortes del día sin orden, así que quién va primero y quién cierra se contesta con esa falta declarada y el día entero nombrado. Y la deuda de dos pide dos nombres: un cliente nombrado entero contesta solo, sin sumarse con su tocayo; el nombre corto solo guarda la pareja que declara a los dos.\\nEl día libre se pregunta en todas sus formas: qué día no hay nada, cuándo se está libre y si hay un día sin cortes leen la carga de la semana y nombran los días sin carga, o dicen que no hay un día vacío; la semana que viene se lee con su alcance declarado, solo por los cortes puestos. Y un cliente se distingue por su calle: nombrado entero y distinguido por su dirección, contesta él, sin que la calle se lea como otro cliente.\\nLas listas de un mes salen enteras: los cortes y los únicos de un mes nombrado o del mes en curso se listan como los extras, con su total, y los pagos de un mes y los de la semana pasada salen por su lista con su total, no solo con la cifra.\\nLa conducta de pago se contesta con lo que el libro sí mide: «quién paga mejor» declara el precio más alto por corte y también quién más ha pagado en total; el mejor pagador no se inventa sin historial de puntualidad, y quien paga tarde o a quién hay que perseguir baja a la deuda viva más antigua, con su monto, su fecha y sus días. «Cuánto cobro como máximo» es el precio más alto, no lo cobrado de la semana.\\nEl día también se lee entero: quién quedó sin fecha sale nombrado y agrupado por pausa, temporada o sin razón anotada; una calle nombrada nombra a tus clientes activos en ella, y los de hoy se comparan por su dirección sin inventar distancia ni manejo. Si preguntas si cabe otro corte, el Asesor da la carga y las llegadas y declara la duración o el fin de jornada que faltan; un movimiento hipotético se simula sin escribir nada, con los dos días antes y después. La ficha de un cliente lee sus notas, su aviso y lo que siempre se hace, y el pedido concreto de un trabajo pasado se declara ausente sin disfrazar la nota permanente. La temporada dice su próxima apertura con año, separada de la primera cita.\\nEl atraso se lee contra el ritmo con su base declarada: los pendientes vencidos van aparte de los regulares pasados de su ritmo, tengan o no fecha, y quien lleva más sin corte no esconde su pausa. La deuda sin fecha cruza las dos cosas, y quién nunca ha pagado cuenta a todos los activos sin pago anotado, con los que además deben distinguidos. Lo que queda puesto del mes es la agenda escrita con su último día, nunca una proyección; un crédito sin cita no da ningún corte por pagado. Los que no tienen trabajo desde un mes salen por su último trabajo, y el trabajo sin agendar dice su dinero por vuelta sin llamarlo ingreso perdido.\\nLa ficha se lee entera: la hora de llegada de cada casa y la primera y la última del día, el día fijo de cada cliente y quiénes son de cada día, la forma de pago con su día del mes, quién está en serio o en espera por la regla de riesgo de la app y la confiabilidad con su empate declarado. La ruta se ordena por hora de llegada y el orden guardado de los trabajos se declara fuera de esta lectura; las llamadas del día salen con criterio, deuda más vieja, riesgo y ritmo, sin fingir una prioridad guardada. El clima no se sabe, y lo que la lluvia movería sí.\\nLas decisiones se contestan con números y criterio, sin decidir por ti: aceptar un cliente con la carga y el límite de capacidad dicho, soltar a quien no paga con su ficha y los caminos de la app, el domingo con lo ya puesto, el extra nuevo sin tarifa pero con el rango anotado, el día que se corta por ritmo, cuánto cobrar sin inventar una meta y la recomendación del día por deuda, ritmo y fechas. El dictado se lee como se dicta: la cifra en palabra vale su número, la mezcla de idiomas de la calle no apaga la pregunta y dos preguntas en una se contestan las dos. El cierre de año declara desde cuándo hay libro y los taxes salen con los números sin prepararlos; lo que le dices a tu gente lleva cifras exactas y la puerta de la ficha; la ausencia nombra lo puesto por tramo sin proyectar ingreso; y armar un día propone candidatos con criterio sin fingir capacidad. También lee la salud del libro con sus huecos, los extras con compradores y fijos sin inventar el servicio, las calles en clientes y dinero, el dinero de la casa sin meta fingida y el descanso con tus días excluidos y vacaciones guardados. También convierte al de una vez con criterio, da el calendario de cobro por día fijo, ordena a quién medir, cruza señales sin inventar causas, lee fiestas y el choque del descanso, sube por tandas, calcula la demanda de ficha, prepara marzo y mañana puerta a puerta, y dice lo urgente y lo que no cuadra.\nLo que se pregunta en un idioma se responde igual en el otro: la exclusión de un grupo y la pregunta por lo que pasaría componen en español y en inglés con la misma cuenta.\nEl trabajo también se cuenta por su clase: cuántos trabajos de una vez o de una sola vez se hicieron en el mes, y cuánto suman los extras con su conteo.\nLos períodos se comparan entre sí, este mes contra el pasado y un mes nombrado contra otro; el movimiento de la deuda no se lee, porque el libro guarda la deuda de hoy y no cómo estaba antes, y así se declara.\nLa proyección se sirve en sus formas declaradas: la semana que viene se suma de la agenda puesta, también al preguntar cuánto se junta, y el mes que viene se proyecta al ritmo de este mes; la pregunta pelada por el futuro queda en su frontera.\nLa pregunta de acción también se hace por la urgencia y por el empezar: quién urge más y por quién empezar a cobrar reciben el mismo orden de cobro por antigüedad.\nEl precio de antes de un cliente se lee de sus trabajos anotados: si su corte cambió de precio en ese alcance, se dice el cambio con sus fechas; si no cambió, se declara que en los trabajos anotados siempre costó lo mismo.\nPreguntado por el estado de un cliente, se responde el estado que se pregunta: si sigue pausada, si es de temporada, si es de una vez o si es fija, cada uno con su verdad de la ficha.\nEl precio de un corte de un mes nombrado o de una fecha se lee del trabajo anotado de ese mes, no del precio de la ficha, y el último corte de un cliente se lee de sus trabajos anotados: su fecha y su monto son los del hecho.\nLa frontera del futuro no calcula cifras, y la agenda que nombra se cuenta solo con lo que la lectura trae: ningún número sale vacío.\nEl orden de cobro asentado va por antigüedad de la deuda, y si se pide el orden por monto, se sirve ese orden con su base declarada: el primero por monto, el segundo, las deudas más grandes o quién sigue de un cliente en ese orden.\nCuando la lectura no trae el conteo de trabajos agendados, la cuenta de la agenda se saca de las fechas próximas anotadas en la ventana de 14 días, no de un cero.\nLa deuda también se recorta por el día en que nació: los que entraron a deber esta semana o ayer, y lo de antes de un mes nombrado se lee en su ventana, distinta de la de «desde» ese mes.\nQuien más propina deja se lee de lo acumulado del año por cliente, y la propina más grande de una ventana se lee de la propina suelta: son dos preguntas distintas. El séquito de ese ranking también se lee: el segundo puesto, el que sigue a un nombre y la lista en orden.\\nPreguntado quién pagó en la semana, la respuesta nombra a los que pagaron, con su monto y su fecha, y cierra con el total de la ventana.\\nEl trabajo suelto se lee de la lista de hechos: el de un cliente en un día nombrado, con lo que se le hizo ese día, y el último trabajo del libro, con su día y sus trabajos.\\nUn rango de dos días también contesta por su conteo: preguntado cuántos trabajos entraron en el rango, la respuesta abre con el número y su plata; el rango sin mes cae en el mes en curso o en el pasado.\\nEl ranking de pagadores se lee de lo acumulado del año por cliente, como el de propinas: su cabeza, su menor, su segundo puesto, el que sigue a un nombre y su lista en orden; con una ventana nombrada, quien más pagó se lee dentro de esa ventana.\\nLos extremos de un mes nombrado se leen dentro de ese mes: su propina más grande y su pago más grande salen de los pagos de ese mes, con su dueño y su fecha, no del total del mes ni del mes en curso, y si el extremo está empatado se declara con todas sus entradas; el trabajo más caro y el más barato de un mes también se leen dentro de ese mes, con su empate declarado.\\nLa deuda también se recorta por el precio exacto de la tarjeta: preguntado cuánto deben los que pagan una cifra, o quiénes de ellos deben, la respuesta suma solo a los deudores de ese precio y los nombra.\\nLa semana que viene se lee entera en su forma llana: quiénes vienen y cuánto hay puesto, y el total puesto de esta semana tiene la misma lectura, cada una desde la agenda puesta de su ventana y con sus nombres.\\nLa propina de un día se lee en su propia cuenta: preguntada por hoy, por ayer o por un día con nombre, se suma de los pagos de esa fecha y se declara con su cero propio cuando no entró ninguna, sin tomar la respuesta del cobrado del día.\\nPreguntado quiénes vienen un día con nombre, la respuesta es la agenda de ese día que viene, entera, con los de una vez incluidos; el patrón de un día de semana se lee solo en su forma genérica, con «los».\\nLos extras del mes en curso también se listan: preguntados por cuáles son, salen de los hechos del mes con su dueño, su monto y su fecha, como los de un mes nombrado; el conteo conserva su respuesta corta.\\nLa propina de un mes nombrado tiene su propio total: se suma de los pagos de ese mes y se declara aparte del cobrado del mes, con su cero propio cuando no entró ninguna.\\nLas lecturas de extras son del mes que la pregunta nombra: preguntadas por otro mes, la lista, el conteo y la suma salen de los hechos de ese mes, nunca de los del mes en curso.\\nUn mes pasado nombrado nunca se niega desde la agenda: las formas de lo hecho de ese mes se leen de sus trabajos hechos, y la puerta de la agenda queda para el mes por delante.\\nLos que vinieron en un mes nombrado también se leen: la respuesta nombra a los clientes distintos con trabajo en ese mes, tomados de sus hechos.\\nLas listas por clase cruzan enteras: la deuda de los únicos se filtra también por la palabra «únicos», y el censo por un precio exacto entra con el verbo cobrar, con la cifra en palabras y en la forma de la lista.\\nLos fijos también se listan por su nombre, el censo por precio da su conteo cuando se le pregunta cuántos, y el conteo de únicos sin palabra de trabajo es el de los clientes de una vez.\nCuánto dura un corte se lee como la hora: la del medio de los clientes con tiempo medido, y con cliente nombrado, su hora con sus minutos por visita.\\nEl promedio por semana respeta el tramo que nombras: el de las últimas dos o cuatro semanas promedia solo esas semanas de la serie, y sin tramo, la serie entera.",
          "A name that is not in the book: the Advisor declares it and does not fit it to another client or invent their figure.\\nA question the book cannot answer: it says so and offers examples, without inventing anything.\\nIf you ask it for its rules (\"what is the rule for counting debt?\", \"how many measured visits name an hourly rate?\"), it tells you: they are the ones on this page.\\nIt does read the notes, cue and standing extras on the file of a client you name; it does not search free text across every note at once or read the contents of your settings, apart from your business name and your goals.\\nIt does not take actions either: charging someone, changing a price or taking a client out of the archive is done on its own screen, and the Advisor tells you which one.\nIf you leave someone out (\"not counting Luis\", \"except Ana\"), the count leaves that person out and says so.\nA surname on its own also finds its client when only one client carries it; when two share it, it names them both.\nYou can ask about a stretch of days (\"between November 11 and 13\", \"the first half of the month\", \"the week of the 16th\") and about two parts together (\"last week and the week before, together\"): it answers with the total and its parts.\nIf you correct yourself inside the question (\"no, I mean…\"), the last form rules.\nA double question is answered in both halves; the half the book cannot answer is declared, not dropped.\nYou can also compare or add two named months (\"did I collect more in August than in October?\", \"August and October together\") and ask for the last week of a month: it answers with both figures and their difference, or with the total and its parts.\nLeaving someone out also works by description (\"not counting the one who owes me the most\", \"if I take out the two who owe me the most\") and by a whole surname (\"without the Salvars\" leaves both out).\nTies are declared with their names: when two clients pay the same or take the same time, the answer names them all.\nSet-aside balances can be added to each other or to the live debt when you ask (\"how much do the archived and the blacklisted add up to together?\", \"how much would I be owed if the blacklisted one also counted?\"), always declared apart.\nIf you ask how long a client's cut takes you, it answers from their measured time, or declares they have no measured visits: it never answers with the date of their last cut.\nA bare fragment asks too: in \"collected month\" the month word rules, and the window does not fall back to the week.\nIf one part of your question carries a pronoun with no name that fits it (\"and how much does she charge?\" after asking about a client), that part is declared: the Advisor does not quietly fit it to the last name.\nIt also answers over a stretch of months (\"from August to October\", \"between August and October\"): it serves the whole stretch, and a month with no movement inside the stretch adds zero instead of cutting the count at the first month.\\nIf dictation splits a word (\"how much did i col lect this month\") or leaves it in consonants, the Advisor re-reads it with the words of its own questions and answers the re-read question; if it cannot re-read the whole thing, it says so, as with any question it does not know.\\nThe window also rules when glued: \"thismonth\" asks about the month, not the week, and \"lastmonth\" about last month.\\nA pronoun with no name anywhere in the question (\"how much does he owe me?\") is declared just as in a double question: give me the name and I will answer.\\nA surname with its article (\"how much do the Sosas owe me?\") asks about the group: the two debts are added with their parts, just as if you named them both; \"not counting the Sosas\" leaves both of them out of the count, and \"the Sosas without Bruno\" counts only the rest of the group.\\nDebt is also filtered by when it started: \"how much have I been owed since December?\" counts only the debts that started from that month on, and says so in the answer.\nDebt is also cut by group and by bracket: \"how much do the paused owe me?\", \"how much is the debt over a month old?\", \"which lateness bracket holds the most debt?\" and \"who owes 3 or more jobs?\" are answered over that group alone, naming the cut; \"how many clients are up to date?\" counts the active clients with no balance, and \"how many do I have on the blacklist?\" counts the blacklisted.\nIt also knows start dates: \"who is my oldest client?\" and \"who came in this month as a new client?\" are answered from each file's start date.\nYou can also ask by the kind of payment: \"who paid me partial?\", \"how much came in from advance payments?\", \"how many payments were complete?\" and \"who paid owing nothing?\" are answered from the month's payment list, with their basis declared (a payment is partial when it falls short of its client's cut price, and complete when it covers it).\nTips are read from their payment: \"how much did I get in tips this year?\" adds up the window you name, and \"who left the biggest tip?\" names its owner.\nWhen an answer names who the collected came from, the total at its head is the sum of those same payments.\n\"How much did I collect against what I did this month?\" sets the month's two counts face to face, each under its own name, with their difference.\n\"What is left to collect on the work done?\" is declared: payments are not tied to a job, so that subtraction is not clean, and the Advisor gives you today's live debt instead.\nWho paid in advance and who holds credit are two different questions: the first comes from the month's payment list, with name, amount and date; the second comes from the files, with the credit each one holds today. A client can be on one list and not the other.\nIf you ask who to collect from or call first, the Advisor orders by age of the debt (the oldest first, because it is the one most at risk of never being collected) and tells you that basis; the collection order of those who owe most uses that same order inside the group. The risk of losing someone uncollected is read from the old debt, not from the pause. If you ask who always pays late, the Advisor states that the book does not keep that history and gives you those who have owed the longest today. And if you ask whether it is worth insisting with a blacklisted client, the judgment is yours: the Advisor gives you the debt the blacklisted still hold, because the list marks the service, not the collection.\nIf you ask about a client with a verdict question, the Advisor gives you the verdict and not just their card: whether they are up to date is stated with their debt or their zero; how many times you cut them is counted from the jobs on record, with the date that list reaches back to; whether they left a tip is stated with the total and the largest; and whether they have always paid you, the answer looks at their unpaid jobs before saying yes. If you ask whether a client holds credit or debt, the answer carries both counts from their file. And a client's full record also carries their phone and address, or states that they are not on file.\nNames are read whole: if you ask about a full name that is not in the book, the Advisor states so instead of fitting it to the client with a similar name, in any family. And if you ask by a first name that several clients share, the Advisor states how many there are and answers for each one, or asks for the full name when there are many; it never picks one in silence.\nSuppositions with a base in the book do get composed: if everyone pays, today's live debt comes in; if one client pays, the rest's debt remains; next week is added up from the set schedule, with its window stated; next month at this month's rate is given as a projection of what was collected; and reaching a goal subtracts what you already collected. A supposition with no base in the book still gets no answer: what has not happened is not written.\nAnd exclusions compose: not counting a group (the paused, the blacklisted, the seasonal, the advance payers), each family's count comes out already cut, with the cut named; tips from partial payments are read from those who paid in part; and who to call can be narrowed by amount, with the list in age order.\nGroups can also be asked by rhythm and by price: who the weekly, biweekly or monthly clients are, how many charge less than a figure or pay a figure or more, and how many active clients have no next cut set; all over your active clients, with the base stated.\nContact data composes: the phone or the address also comes attached to the set you ask about (tomorrow's, today's, those owing over a month, the one who owes the most, a day's route), and you can ask who is missing a phone or an address; if a client changed a detail, the book keeps only the current one and says so.\nWhat was given and what was done are not confused: how much a client has given you this year is added up from their payments, and the work done for them is named apart as the different account it is; you can also compare what two clients have given.\nWhen two clients share a first or last name and you ask how much they owe you together, the sum comes with each one's part, also when one of them owes nothing.\nA day's agenda brings every cut booked for that day, also one-time clients' cuts: if a one-time client has her cut booked tomorrow, she is in tomorrow's list and in its sum.\nA what-if with a day adds up that day's agenda: if you ask how much you gather today if everyone pays, the account is today's pending cuts, and the whole live debt is named apart as the different account it is; with no day, the what-if stays the live debt.\nCollected with tips is added up when you ask for them together: how much you collected including tips answers the total with its two parts, work and tips; tips alone are still declared apart when you ask only about them.\nA client's contrast puts their two accounts together: how much work you did for them against how much they paid you, within the reach of the jobs on record, with the difference stated; and with no name too: who paid you above the work done, who stands even, and who you did work for without any payment.\nWrite commands get their refusal in any wording: noting a payment, pausing, raising a price, changing a rhythm or archiving is declared as not done from here, with the screen where it is done.\nAnd how-to questions get their screen with the gesture: how a payment is noted, how pause is set, how a cut is marked done, where the numbers are seen and how a client is archived.\nWhere the book keeps the start date, tenure is read too: your newest and oldest client, who came in during a year, and when a named client came in; where it does not keep it, that gap is declared.\nDebt also cuts by rhythm and by price band: how much the every-7-days clients owe or those charging between 40 and 60, who sits in a band, and which price repeats the most.\\nThe debt by rhythm crosses in all its wordings: with \"every\" and its figure without the word \"days\", with the rhythm in words (the biweekly clients, the every-two-weeks ones) and with the cycle in English; the figure glued to \"every\" is the group's rhythm, never an exact balance.\\nWhat is booked for today also sums and counts, like tomorrow's: its total and its count come from the day's pending jobs, and today's payments list under collected in both languages. The census gives its bare count of active and regular clients when asked by its word.\\nWhat is booked for a named day also sums and counts: that day's total and count come from its schedule, and tomorrow's count reads in its own.\\nMeasured time sums and counts over the whole book: the sum gives the minutes of all the measured and the count names them all, the one-time one too; the hour still comes from the regulars. The slowest client is named like the fastest, and a job is worth on average what the noted work gives across its jobs.\\nThe week's counts are also asked by name: the count of payments of this week or last comes from the collected with its payments counted, and the count of last week's jobs comes from the work done with its jobs counted.\\nThe week also reads by its extreme days: the day with the most booked and the one with the least are named with their sum and count, and what is booked today and tomorrow sums together with its breakdown. The count of season clients who owe comes from the debt with its filter, and the count of debtors over a figure comes from the balance threshold.\\nThe year also counts by kind: the year's cuts, jobs, one-time jobs and extras come from the noted jobs, with their base stated. The balance threshold also reads from below, and regulars enter the debt filter by their name. A window's payments with a tip are counted, with their total beside.\\nA month's extremes are also asked in loose wording: what job was the most expensive or the cheapest in a named month comes from that month, with its tie declared when there is one.\\nThe book's edges also read: the first noted job comes out with its client, its amount and its date, and the day with the most payments in a month is named with its count, with the tie declared when two days share the lead.\\nA month's difference also reads: what was done minus what was collected in that month, with both figures in view, and a named month's payments are counted by their count noun.\\nA named month's days are also counted: on how many days payments came in and on how many days work was done, each account with its figure.\\nThe oldest client is also named: by the date of their first noted job, with the year stated when it is not the current one.\\nThe client with the most work in a named month is also named, in any month: they come from the sum of their jobs in that month.\\nEach scope's head is also named: who paid the most in a past month comes from that month's payments, who did the most work in the year comes from their year value, and today's jobs are counted by their count noun without mixing with what is pending.\\nThe least faces are also named: who did the least work in a month comes from the sum of their jobs, the smallest debtor is named, and the biggest tip declares its tie with all its owners when it is shared.\\nEach scope has its least face: who paid the least in a month comes from that month's payments, who did the least work in the year comes from their year value, a month's tip is averaged across its payments with a tip, and a month's clients are counted by those who had work that month.\\nA named day is also counted by its exact date: how many jobs were done and how many payments came in that day, without mixing it with its list or with its month's total.\\nThe year is also counted and averaged: the year's clients are counted by those who had work that year, the year's tip is averaged across its payments with a tip, and a named group's debt, such as the one-time clients', comes through its debt door and not through the jobs of its kind.\\nThe oldest debt is read by its owner: the oldest balance comes out with its name, its amount and its date, and is not mixed with the oldest client by their first job, which is a different reading.\\nNamed weeks are also read by their own account: the tips of the week before last come out with their total and their count of payments, who left the biggest tip in a month comes out with its tie declared, and the clients who paid in a month are counted by those who left payments that month.\\nThose who left a tip are also counted: in a month and in the year, tippers are counted by name among the payments with a tip in that scope, apart from the tip's total and the count of its payments.\\nA client's rhythm is read by their name: asked by their rhythm or their frequency, the client answers with their rhythm up front, next to their price per cut.\\nDebt filtered by an amount carries its total: those who owe over or under a figure, said in digits or in words, come out with their sum and their count next to their list.\\nA debt's date is read by the full name: asked since when, the debt answers with its amount and its date up front, with its year.\\nContact gaps are counted by their datum: how many clients have no phone and how many have no address come out counted and named, apart from the whole list of what is missing.\\nDebt is also bounded by its age: those who have owed for over or under so many days, or between two ages, come out with their total and their count by the days of their date, not by an amount. And unpaid jobs count their clients: how many have unpaid jobs and how many owe one, two or three or more, each with their own.\\nThe order within the day is declared: the book carries the day's cuts with no order, so who goes first and who closes is answered with that lack declared and the whole day named. And the debt of two asks for two names: a client named in full answers alone, without being summed with their namesake; the short name alone keeps the pair that declares both.\\nThe day off is asked in all its forms: what day has nothing, when one is free and whether there is a day with no cuts read the week's load and name the days with no load, or say there is no empty day; next week is read with its scope declared, only from the booked cuts. And a client is told apart by their street: named in full and distinguished by their address, they answer themselves, without the street being read as another client.\\nA month's lists come out whole: the cuts and the one-time jobs of a named month or of the current month are listed like the extras, with their total, and a month's payments and last week's come out as their list with their total, not only as the figure.\\nPayment behavior is answered with what the book does measure: \"who pays best\" declares the highest per-cut price and also who has paid the most in total; a best payer is not invented without a punctuality history, and who pays late or who to chase comes down to the oldest live debt, with its amount, its date and its days. \"How much do I charge at most\" is the highest price, not the week's collections.\\nThe day is also read whole: who was left without a date comes out named and grouped by pause, season or no reason noted; a named street names your active clients on it, and today's clients are compared by their addresses without inventing distance or driving time. If you ask whether another cut fits, the Advisor gives the load and arrival times and declares the missing duration or end of workday; a hypothetical move is simulated without writing anything, with both days before and after. A client's file reads its notes, its cue and what is always done, and the specific request from a past job is declared missing without dressing up the standing note. A season states its next opening with its year, apart from the first appointment.\\nBeing overdue is read against the rhythm with its base declared: overdue pending jobs go apart from regulars past their rhythm, booked or not, and whoever has gone longest without a cut does not hide their pause. Debt without a date crosses both things, and who has never paid counts every active client with no payment noted, with those who also owe distinguished. What is still booked this month is the written schedule with its last day, never a projection; credit without an appointment calls no cut paid. Those with no work since a month come out by their last job, and unbooked work states its money per round without calling it lost income.\\nThe file is read whole: each house's arrival time and the first and last of the day, each client's fixed day and who belongs to each day, the payment form with its day of the month, who is high risk or waiting by the app's risk rule, and reliability with its tie declared. The route is ordered by arrival time and the saved order of the jobs is declared outside this reading; the day's calls come out with a criterion, oldest debt, risk and rhythm, without pretending a saved priority. Weather is not known, and what rain would move is.\\nDecisions are answered with numbers and a criterion, without deciding for you: taking a new client with the load and the capacity limit stated, dropping whoever does not pay with their file and the app's paths, Sunday with what is already booked, a new extra with no rate but with the noted range, a day cut short by rhythm, how much to collect without inventing a goal, and the day's recommendation by debt, rhythm and dates. Dictation is read as it is dictated: a figure in words is worth its number, the street's mix of languages does not switch the question off, and two questions in one are both answered. The year close declares how far back the book goes and taxes come with the numbers without preparing them; what you tell your people carries exact figures and the file's door; an absence names booked work by stretch without projecting income; and building a day proposes candidates with a criterion without faking capacity. It also reads the book's health with its gaps, extras with buyers and standing ones without inventing the service, streets in clients and money, the house money with no faked goal, and rest with your saved excluded days and vacation. It also converts one-time clients with a criterion, gives the collection calendar by fixed day, orders who to time, crosses signals without inventing causes, reads holidays and the rest clash, raises in batches, computes file demand, prepares March and tomorrow door to door, and says what is urgent and what does not add up.\nWhat is asked in one language is answered the same in the other: excluding a group and asking what would happen compose in Spanish and in English with the same count.\nWork also counts by its class: how many one-time jobs were done in the month, and how much the extras add up to with their count.\nPeriods compare against each other, this month against last and one named month against another; the debt's movement cannot be read, because the book keeps today's debt and not what it was before, and so it is declared.\nA projection is served in its declared shapes: next week adds up from the set schedule, also when asking how much you will gather, and next month is projected at this month's rate; the bare question about the future stays at its frontier.\nThe action question is also asked by urgency and by starting point: who is most urgent and who to start collecting from get the same collection order by age.\nA client's earlier price is read from their noted jobs: if their cut changed price in that reach, the change is told with its dates; if it did not change, it is declared that in the noted jobs it always cost the same.\nAsked about a client's state, the state asked is the one answered: whether they are still paused, seasonal, one-time or a year-round regular, each with its truth from the file.\nThe price of a cut in a named month or on a date is read from the noted job of that month, not from the file's price, and a client's last cut is read from their noted jobs: its date and amount are the job's.\nThe future border computes no figures, and the schedule it names is counted only from what the reading carries: no number comes out empty.\nThe settled collection order runs by age of the debt, and if the order by amount is asked for, that order is served with its basis declared: the first by amount, the second, the largest debts or who follows a client in that order.\nWhen the reading does not carry the booked-jobs count, the schedule count is taken from the noted next dates inside the 14-day window, not from a zero.\nDebt is also cut by the day it was born: those who started owing this week or yesterday, and what is from before a named month is read in its own window, different from the «since» that month one.\nWho tips the most is read from the year's accumulated tips per client, and the largest tip of a window is read from the single tip: they are two different questions. That ranking's followers also read: the second place, the one who comes after a name, and the list in order.\\nAsked who paid in the week, the answer names the payers, with their amount and their date, and closes with the window's total.\\nA single job reads from the jobs list: a client's job on a named day, with what was done for them that day, and the book's last job, with its day and its jobs.\\nA two-day range also answers by its count: asked how many jobs fell in the range, the answer opens with the number and its money; a range with no month falls in the current month or the past one.\\nThe payers ranking reads from the year's accumulated payments per client, like the tips one: its head, its least, its second place, the one who follows a name, and its list in order; with a named window, who paid the most reads inside that window.\\nThe extremes of a named month read inside that month: its biggest tip and its biggest payment come from that month's payments, with their owner and their date, not from the month's total or the current month, and a tied extreme is declared with all its entries; a month's most expensive and cheapest jobs also read inside that month, with their tie declared.\\nDebt also cuts by the exact card price: asked how much those who pay a figure owe, or which of them owe, the answer sums only the debtors at that price and names them.\\nNext week reads whole in its plain form: who is coming and how much is booked, and this week's booked total has the same reading, each from the set schedule of its window and with its names.\\nA day's tip reads in its own account: asked for today, for yesterday or for a named day, it sums from that date's payments and declares its own zero when none came in, without taking the day's collected answer.\\nAsked who is coming on a named day, the answer is that coming day's schedule, whole, one-time clients included; a weekday's pattern reads only in its generic form, with the plural.\\nThe current month's extras also list: asked which ones they are, they come from the month's done jobs with their owner, their amount and their date, like a named month's; the count keeps its short answer.\\nA named month's tip has its own total: it sums from that month's payments and declares itself apart from the month's collected, with its own zero when none came in.\\nThe extras readings belong to the month the question names: asked for another month, the list, the count and the sum come from that month's done jobs, never from the current month's.\\nA named past month is never denied from the schedule: that month's done-work forms read from its done jobs, and the schedule door stays for the month ahead.\\nWho came in a named month also reads: the answer names the distinct clients with work in that month, taken from its done jobs.\\nThe lists by kind cross whole: the one-time clients' debt also filters by the word \"one-time\", and the census at an exact price enters with the verb charge, with the figure in words and in the list form.\\nThe regulars also list by name, the price census gives its count when asked how many, and the one-time count with no work word is the count of one-time clients.\nHow long a cut takes is read as the hour: the middle one of the clients with measured time, and with a named client, their hour with their minutes per visit.\\nThe per-week average respects the span you name: the one over the last two or four weeks averages only those weeks of the series, and with no span named, the whole series.",
        ],
        related: ["asesor", "este-mes", "por-hora", "ficha-deuda"],
        go: { to: "/estadisticas", view: "asesor", where: ["Estudio, botón Asesor, bajo el puntaje", "Stats, Advisor button, below the score"] },
        terms: [["Lectura", "Reading"], ["Asesor", "Advisor"]],
      },
      {
        id: "asesor-pasos",
        title: ["Lo que yo haría ahora", "What I'd do now"],
        sum: ["Las jugadas que más dinero valen, primero.", "The moves worth the most money, first."],
        what: [
          "Tarjetas con lo más importante que hacer ahora y lo que vale cada una en dinero. Salen tres; Ver más muestra el resto.",
          "Cards with the most important things to do now and what each is worth in money. Three show; See more shows the rest.",
        ],
        how: [
          "Cada tarjeta dice qué hacer, a quién, el número que lo respalda y cuánto vale.\nSu botón lo hace de un toque: escribirle al cliente, abrir Cobros, ver la agenda, ver clientes o ajustar la temporada.\nVer a quién abre la lista, con el dato de cada uno.\nSi dice Nada urgente, todo está en orden.",
          "Each card says what to do, with whom, the number behind it, and what it is worth.\nIts button does it in one tap: message the client, open Payments, see the schedule, see clients, or set the season.\nSee who opens the list, with each one's figure.\nIf it says Nothing urgent, everything is in order.",
        ],
        calc: [
          "Cobrar: deuda atrasada (si pasa de $20); va primero quien debe más, con un empujón por antigüedad. Dice quién nunca te ha pagado (2 cortes o más, ningún pago) y cuántos cortes tienes agendados con ellos en 2 semanas.\nSubir precios: clientes de más de un año que pagan 90% o menos del precio usual de su frecuencia; sugiere cerca de +15% al múltiplo de $5, sin pasar el usual ni +20%, y al menos +$5 (sale si suma $60 al año o más).\nRecuperar: lo que dejan al año los que se están yendo.\nAgendar: clientes fijos activos sin ninguna visita en las próximas 4 semanas (o 1,5 veces su ritmo).\nLlenar: un día con 3 o más patios de espacio, por tu precio medio; el espacio sale de tu meta diaria o, sin meta, de lo más que hiciste ese día de la semana al menos 2 veces en 90 días (un día raro no cuenta). También cuenta los días de trabajo sin ningún patio en 2 semanas.\nTus semanas bajaron: las últimas 4 semanas contra las 4 de antes, si bajan 15% o más.\nTu hora: precio ÷ minutos por visita (entre un Hecho y el anterior de ese día); si un patio paga menos del 70% de tu hora del medio, sugiere subirlo hasta +25%. Necesita 5 patios medidos.\nPlanes: pasar a cada 2 semanas a los de una vez de los últimos 12 meses.\nTemporada: si tus inviernos dejan 12% menos o más.\nVan primero las de más peso.",
          "Collect: overdue debt (if over $20); the biggest debt first, nudged by age. It says who never paid you (2 cuts or more, no payment) and how many cuts you have booked with them in 2 weeks.\nRaise prices: clients over a year who pay 90% or less of the usual price for their frequency; suggests about +15% to the nearest $5, never past the usual or +20%, and at least +$5 (shows if it adds $60 a year or more).\nWin back: what the ones drifting away bring in a year.\nBook: active regulars with no visit in the next 4 weeks (or 1.5 times their pace).\nFill: a day with room for 3 or more yards, at your average price; room comes from your daily goal or, without one, from the most yards you did on that weekday at least twice in 90 days (one odd day does not count). It also counts work days with no yard at all in 2 weeks.\nYour weeks dropped: the last 4 weeks against the 4 before, when 15% or more lower.\nYour hour: price ÷ minutes per visit (between one Done and the one before it that day); if a yard pays under 70% of your middle hour, it suggests raising it up to +25%. Needs 5 measured yards.\nPlans: moving one-time clients from the last 12 months to every 2 weeks.\nSeason: if your winters bring in 12% less or more.\nThe heaviest come first.",
        ],
        example: [
          "Asesor dice Subir precios: 4 clientes, +$1.040 al año. Uno es la señora Lee: paga $35 cada semana y lo usual es $45. Sugiere $40 (+15%, al múltiplo de $5): $5 × 4 visitas × 12 meses = $240 al año solo con ella.",
          "Advisor says Raise prices: 4 clients, +$1,040 a year. One is Mrs. Lee: she pays $35 weekly and the usual is $45. It suggests $40 (+15%, to the nearest $5): $5 × 4 visits × 12 months = $240 a year from her alone.",
        ],
        cases: [
          "Un cliente debe con atraso: no le sugiere subir precio; primero cobrar.\nCliente de menos de un año: no entra en Subir precios.\nMarcas todos los Hecho juntos al final del día: no hay tiempos que medir y Tu hora no sale.\nBrizna no guarda tus gastos: ningún consejo los adivina.",
          "A client owes and is overdue: no price raise is suggested; collect first.\nA client under a year: not included in Raise prices.\nYou mark every Done at once at the end of the day: there are no times to measure and Your hour does not show.\nBrizna does not keep your expenses: no tip guesses them.",
        ],
        related: ["asesor", "asesor-grupos", "precio", "temporada"],
        go: { to: "/estadisticas", view: "asesor", where: ["Asesor", "Advisor"] },
      },
      {
        id: "asesor-grupos",
        title: ["Tus clientes, en grupos", "Your clients, in groups"],
        sum: ["Estrellas, Fieles, En riesgo, Morosos y Ocasionales.", "Stars, Loyal, At risk, Late payers, and One-time."],
        what: [
          "Tus clientes en cinco grupos. Toca uno para ver quiénes son y qué hacer con cada uno.",
          "Your clients in five groups. Tap one to see who is in it and what to do with each.",
        ],
        how: [
          "Cada grupo muestra cuántos son y su dinero: lo que deben (Morosos), lo que dejaron (Ocasionales) o lo que dejan al mes (los demás).\nToca un grupo para ver la lista y el consejo de cada uno: cobrar, llamar, ofrecer un plan, subir precio o agradecer.",
          "Each group shows how many and their money: what they owe (Late payers), what they brought (One-time), or what they bring a month (the rest).\nTap a group to see the list and each one's tip: collect, call, offer a plan, raise the price, or thank them.",
        ],
        calc: [
          "Cada cliente cae en el primer grupo que le toca, en este orden:\nMorosos: debe y ya está En espera o Alto riesgo.\nEn riesgo: dado de baja hace menos de 120 días, en pausa, sin corte hace mucho más que su ritmo, o con 3 o más cortes movidos o cancelados en 90 días.\nOcasionales: clientes de una vez.\nEstrellas: el 25% de regulares que más dejaron en 12 meses.\nFieles: el resto.",
          "Each client lands in the first group that fits, in this order:\nLate payers: owes and is already Waiting or High risk.\nAt risk: taken off under 120 days ago, paused, no cut for well past their pace, or 3 or more cuts moved or canceled in 90 days.\nOne-time: one-time clients.\nStars: the top 25% of regulars by 12-month value.\nLoyal: the rest.",
        ],
        example: [
          "Kevin es de tus mejores clientes, pero debe $150 desde hace 50 días: aparece en Morosos, no en Estrellas, porque Morosos va primero. Cuando paga, vuelve a Estrellas.",
          "Kevin is one of your best clients, but has owed $150 for 50 days: he shows under Late payers, not Stars, because Late payers comes first. Once he pays, he is back in Stars.",
        ],
        related: ["asesor", "asesor-pasos", "espera", "mejores-clientes"],
        go: { to: "/estadisticas", view: "asesor", where: ["Asesor, grupos", "Advisor, groups"] },
        terms: [["Estrellas", "Stars"], ["Fieles", "Loyal"], ["En riesgo", "At risk"], ["Morosos", "Late payers"], ["Ocasionales", "One-time"]],
      },
      {
        id: "asesor-chequeos",
        title: ["Cinco chequeos y Palabras claras", "Five checks and Plain words"],
        sum: ["Cinco revisiones del negocio y un glosario corto.", "Five business checks and a short glossary."],
        what: [
          "Cinco revisiones del negocio, cada una en verde, amarillo o rojo. Palabras claras explica cada término.",
          "Five business checks, each green, yellow, or red. Plain words explains each term.",
        ],
        how: [
          "Toca un chequeo para leer por qué está así y qué lo mejora; abajo, un botón te lleva a arreglarlo.\nPalabras claras, al final, explica cada término del Asesor.",
          "Tap a check to read why it is that way and what improves it; below, a button takes you to fix it.\nPlain words, at the end, explains each Advisor term.",
        ],
        calc: [
          "Cobras a tiempo: lo cobrado ÷ el trabajo de 90 días; verde con 92% o más y 10% o menos de clientes morosos.\nTus precios: los mismos clientes que nombra Subir precios (más de un año, pagan 90% o menos de lo usual, sin atraso ni pausa); verde si son 10% o menos.\nClientes que se van: los En riesgo ÷ los regulares activos; verde con 6% o menos.\nSemana llena: patios agendados en las próximas 4 semanas contra tu meta diaria (sin meta, contra lo más que hiciste ese día de la semana al menos 2 veces en 90 días); verde al 85%.\nIngreso fijo: tu piso ÷ el promedio de los últimos 3 meses; verde con 75% y si ningún cliente pasa del 25% de lo que dejas.",
          "Paid on time: collected ÷ work over 90 days; green at 92% or more with 10% or fewer late payers.\nYour prices: the same clients Raise prices names (over a year, paying 90% or less of the usual, not late or paused); green if 10% or fewer.\nClients leaving: At risk ÷ active regulars; green at 6% or less.\nFull week: yards booked over the next 4 weeks against your daily goal (without one, against the most you did on that weekday at least twice in 90 days); green at 85%.\nFixed income: your floor ÷ the last 3 months' average; green at 75% and if no client is over 25% of what you bring in.",
        ],
        example: [
          "En 90 días hiciste $12.000 de trabajo y cobraste $10.400 (87%), con 3 morosos de 35 clientes (9%): Cobras a tiempo queda en amarillo. Cobras $700 de lo atrasado y pasa a 92%: verde.",
          "Over 90 days you did $12,000 of work and collected $10,400 (87%), with 3 late payers out of 35 clients (9%): Paid on time is yellow. You collect $700 of the overdue and it reaches 92%: green.",
        ],
        related: ["asesor", "meta-mes", "ingreso-fijo", "espera"],
        go: { to: "/estadisticas", view: "asesor", where: ["Asesor, al final", "Advisor, at the end"] },
        terms: [["Chequeos", "Checks"], ["Glosario", "Glossary"], ["Palabras claras", "Plain words"]],
      },
    ],
  },

  /* ------------------------------------------------------------------ 6 */
  {
    id: "notas",
    title: ["Bloc de notas", "Notepad"],
    intro: ["Recordatorios, materiales y recados.", "Reminders, materials, and errands."],
    topics: [
      {
        id: "notas",
        title: ["Bloc de notas", "Notepad"],
        sum: ["Escribe, y toca Guardar.", "Write, then tap Save."],
        what: ["Recordatorios, materiales y recados.", "Reminders, materials, and errands."],
        how: [
          "Escribe y toca Guardar: el texto no se guarda solo.\nEl más abre una nota en blanco; no se crea nada hasta que guardas.\nSi sales con algo sin guardar, pregunta qué hacer.\nEscribe @ y elige un cliente: la nota queda también en su ficha.\nLa calculadora, junto al pin, saca una cuenta y En la nota la escribe donde estás; se mueve por el asa y se achica por la esquina.\nAbajo, Esta semana: toca un día para ver sus patios (hoy primero y luego seis días).\nEn tableta y computadora la lista de notas queda abierta a la izquierda (Nota nueva arriba, buscar, fichero) y, con la tableta acostada, la calculadora queda fija a la derecha sobre Esta semana.\nArrastra la barrita entre dos paneles para darles ancho, con el dedo o el lápiz; doble toque la deja como venía. Llévala hasta el borde, o toca el botón de plegar, y el panel se recoge en una franja con sus iconos. Los anchos se recuerdan en ese aparato.",
          "Write and tap Save: text does not save itself.\nThe plus opens a blank note; nothing is created until you save.\nIf you leave with unsaved text, it asks what to do.\nType @ and pick a client: the note also lands on their file.\nThe calculator, next to the pin, works out a sum and Into note writes it where you are; drag it by the handle and shrink it from the corner.\nBelow, This week: tap a day to see its yards (today first, then six days).\nOn a tablet or computer the notes list stays open on the left (New note on top, search, cabinet) and, with the tablet in landscape, the calculator stays docked on the right above This week.\nDrag the small bar between two panels to resize them, with a finger or the pen; double-tap puts it back as it came. Drag it to the edge, or tap the fold button, and the panel tucks into a strip with its icons. Widths are remembered on that device.",
        ],
        calc: [
          "La calculadora hace la cuenta tal como la escribes: suma, resta, multiplica y divide, y acepta la coma o el punto en los decimales (18,50 y 18.50 valen lo mismo).\nEn la nota escribe solo el resultado, donde está el cursor; la cuenta en sí no se guarda en la nota.",
          "The calculator works out the sum just as you type it: add, subtract, multiply and divide, and it takes a comma or a dot for decimals (18,50 and 18.50 are worth the same).\nInto note writes only the result, where the cursor is; the sum itself is not kept in the note.",
        ],
        example: [
          "En la tienda anotas: 2 cuchillas, 1 galón de mezcla, hilo 0.095. Con la calculadora sumas 2 × 18,50 + 24 + 12 = 73 y En la nota escribe 73. Debajo pones @Kevin cambiar la llave del portón: esa línea aparece también en la ficha de Kevin.",
          "At the store you note: 2 blades, 1 gallon of mix, 0.095 line. With the calculator you add 2 × 18.50 + 24 + 12 = 73 and Into note writes 73. Below you add @Kevin new gate key: that line also shows on Kevin's file.",
        ],
        cases: [
          "Cierras la app sin guardar: el borrador se recupera al volver al bloc.\nSin internet: guardas igual; se sube a la nube después.",
          "You close the app without saving: the draft comes back when you return to the pad.\nOffline: you still save; it uploads later.",
        ],
        related: ["fichero", "notas-cliente"],
        go: { to: "/notas", where: ["Bloc de notas", "Notepad"] },
        terms: [["Bloc", "Pad"], ["Guardar", "Save"], ["@Nombre", "@Name"], ["Calculadora", "Calculator"], ["Esta semana", "This week"]],
      },
      {
        id: "fichero",
        title: ["Fichero, carpetas y fijar", "Cabinet, folders, and pins"],
        sum: ["Donde se guardan y se leen las notas.", "Where notes are kept and read."],
        what: [
          "Toda nota entra en una carpeta. El Fichero se abre con doble toque en el icono de notas.",
          "Every note goes into a folder. Double-tap the notes icon to open the cabinet.",
        ],
        how: [
          "Carpetas de siempre: Trabajo por hacer, Materiales, Recordatorios y No especificada; crea las tuyas con el engranaje (también renombrar y borrar).\nDesliza una nota a la derecha para cambiarla de carpeta y a la izquierda para mandarla a la papelera.\nDentro de la nota, «Mover a…» la cambia de carpeta sin deslizar.\nDoble toque abre el editor.\nFijar marca la nota y la muestra en Hoy; fuera de las carpetas solo se ven las fijadas.",
          "Default folders: To do, Materials, Reminders, and Unspecified; make your own with the gear (rename and delete too).\nSwipe a note right to change its folder and left to send it to the trash.\nInside the note, “Move to…” changes its folder without swiping.\nDouble-tap opens the editor.\nPin marks the note and shows it on Today; outside the folders only pinned notes show.",
        ],
        example: [
          "Fijas Pagar el seguro del trailer el 15. Cada mañana sale en Hoy, arriba de tus patios. El 15 lo pagas, desfijas la nota y la mueves a Recordatorios para el año que viene.",
          "You pin Pay the trailer insurance on the 15th. Every morning it shows on Today, above your yards. On the 15th you pay it, unpin the note, and move it to Reminders for next year.",
        ],
        cases: [
          "Borras una carpeta: Brizna pregunta antes de borrarla.\nMandaste una nota a la papelera por error: sácala de la papelera.\nPara borrar la papelera del todo: en el engranaje, «Vaciar papelera» — pregunta antes, dice cuántas notas se borran y no se puede deshacer.",
          "You delete a folder: Brizna asks before deleting it.\nYou trashed a note by mistake: take it out of the trash.\nTo clear the trash for good: in the gear, “Empty trash” — it asks first, says how many notes go, and cannot be undone.",
        ],
        related: ["notas", "hoy"],
        go: { to: "/fichero", where: ["Fichero", "Cabinet"] },
        terms: [["Carpetas", "Folders"], ["Papelera", "Trash"], ["Fichero", "Cabinet"], ["Fijar", "Pin"]],
      },
    ],
  },

  /* ------------------------------------------------------------------ 7 */
  {
    id: "clima",
    title: ["Clima", "Weather"],
    intro: ["¿Se puede cortar hoy?", "Can you cut today?"],
    topics: [
      {
        id: "clima",
        title: ["Clima y el cielo", "Weather and the sky"],
        sum: ["Un veredicto claro: cortar, esperar o alerta.", "A clear verdict: cut, wait, or alert."],
        what: [
          "Dice si conviene cortar ahora, con la lluvia, el viento y el calor de las próximas horas.",
          "Says whether to cut now, with the rain, wind, and heat for the next hours.",
        ],
        how: [
          "Toca el clima arriba para abrirlo.\nArriba sale el veredicto; debajo, las próximas 12 horas, el radar y el día de mañana.\nEn Tu zona usa tu ubicación o escribe un código postal o una ciudad.\nSe actualiza solo cada 10 minutos.\nDetrás de cada pantalla, el cielo de fondo muestra el tiempo de ahora (nubes, lluvia, tormenta, niebla o despejado); es solo decoración.",
          "Tap the weather on top to open it.\nThe verdict is on top; below, the next 12 hours, the radar, and tomorrow.\nIn Your area use your location or type a ZIP code or a city.\nIt refreshes itself every 10 minutes.\nBehind every screen, the sky shows the weather now (clouds, rain, storm, fog, or clear); it is only decoration.",
        ],
        calc: [
          "Alerta: hay tormenta ahora o en las próximas 8 horas, o ya está lloviendo.\nEsperar: lluvia probable (50% o más) en las próximas 8 horas, o viento de 30 km/h o más.\nCortar: las próximas 4 horas se ven secas (menos de 30% de lluvia).\nCalor: aviso con 32 °C (90 °F) o más, sensación de 34 °C, o UV de 8.",
          "Alert: a storm now or in the next 8 hours, or it is already raining.\nWait: likely rain (50% or more) in the next 8 hours, or wind of 30 km/h or more.\nCut: the next 4 hours look dry (under 30% rain).\nHeat: a warning at 32 °C (90 °F) or more, feels-like 34 °C, or UV 8.",
        ],
        example: [
          "10 de la mañana, despejado, pero a las 2 hay 60% de lluvia: dice Lluvia cerca. Corta lo urgente y deja el soplado para después. Haces primero los patios grandes y, si a las 2 llueve, usas Parar el día.",
          "10 am, clear, but 60% rain at 2: it says Rain is close. Cut what is urgent and leave the blowing for later. You do the big yards first and, if it rains at 2, use Stop the day.",
        ],
        cases: [
          "Sin internet: muestra el último clima guardado, y debajo del veredicto dice de qué hora es esa lectura («Datos de las…»); si no pudo actualizar, dice «Sin conexión» junto a la hora.\nSin permiso de ubicación: escribe tu código postal en Tu zona.",
          "Offline: it shows the last saved weather, and under the verdict it says what time that reading is from (“Data from…”); if it could not refresh, it says “Offline” next to the time.\nNo location permission: type your ZIP code in Your area.",
        ],
        related: ["parar-dia", "hoy"],
        go: { to: "/clima", where: ["Clima", "Weather"] },
        terms: [["Radar", "Radar"], ["Código postal", "ZIP code"], ["Lluvia", "Rain"], ["Cielo", "Sky"], ["Tormenta", "Storm"]],
      },
    ],
  },

  /* ------------------------------------------------------------------ 8 */
  {
    id: "ajustes",
    title: ["Ajustes", "Settings"],
    intro: ["Tu horario, tus límites, tus copias y tu cuenta.", "Your hours, your limits, your copies, and your account."],
    topics: [
      {
        id: "busca",
        title: ["Buscar y plegar ajustes", "Search and fold settings"],
        sum: ["La lupa deja solo el ajuste que buscas.", "The magnifying glass leaves only the setting you want."],
        what: [
          "La lupa deja solo el ajuste que buscas; lo demás se esconde.",
          "The magnifying glass leaves only the setting you want; the rest hides.",
        ],
        how: [
          "Toca la lupa en la línea de Ajustes y escribe unas letras.\nSolo quedan los ajustes que tienen esa palabra (también palabras parecidas o sin acentos).\nCada ajuste se pliega solo; el pin lo deja abierto la próxima vez.\nDesplegar todo abre o cierra todos los de la página de una vez.",
          "Tap the magnifying glass on the Settings line and type a few letters.\nOnly settings with that word stay (similar words and words without accents too).\nEach setting folds on its own; the pin keeps it open next time.\nExpand all opens or closes every setting on the page at once.",
        ],
        example: [
          "Quieres cambiar la hora de salida. Escribes hor: queda solo Horas de trabajo, ya abierto. Lo cambias a 6:00 y borras la búsqueda: vuelven todos los ajustes.",
          "You want to change your clock-out. You type hor: only Work hours stays, already open. You change it to 6:00 and clear the search: every setting comes back.",
        ],
        cases: [
          "No sale nada: prueba otra palabra, como cobro, copia o huella.\nEl manual tiene su propia lupa, que busca solo en el manual.",
          "Nothing shows: try another word, like payment, backup, or fingerprint.\nThe manual has its own magnifying glass, which searches only the manual.",
        ],
        related: ["manual-uso", "ajustes-usuales"],
        go: { to: "/ajustes", where: ["Ajustes, la lupa", "Settings, the magnifying glass"] },
        terms: [["Lupa", "Magnifying glass"], ["Desplegar todo", "Expand all"], ["Pin", "Pin"], ["Plegar", "Fold"]],
      },
      {
        id: "nombre-negocio",
        title: ["Nombre del negocio", "Business name"],
        sum: ["El nombre que sale arriba y en los reportes.", "The name shown at the top and on reports."],
        what: [
          "El nombre de tu empresa. Sale arriba en Brizna y en lo que exportas o imprimes.",
          "Your business name. It shows at the top of Brizna and on what you export or print.",
        ],
        how: [
          "Toca el título de arriba, o cámbialo en Ajustes, Nombre del negocio.\nPulsa Guardar nombre.\nSi te equivocas, Deshacer lo devuelve.",
          "Tap the title at the top, or change it in Settings, Business name.\nPress Save name.\nIf you get it wrong, Undo brings it back.",
        ],
        calc: [
          "Se usa en: la parte de arriba de cada pantalla, el título de los avisos de Recordatorios, la frase del Asesor y la portada de cada PDF, hoja o impresión. Si lo dejas vacío, se usa el nombre de siempre.",
          "It is used on: the top of every screen, the title of Reminders alerts, Advisor's headline, and the cover of every PDF, sheet, or printout. Leave it empty and the default name is used.",
        ],
        example: [
          "Escribes Velásquez Lawn Care. Tu resumen del mes para el contador sale con ese nombre en la portada, y el aviso de las 8:30 dice Velásquez Lawn Care: Hay 2 cortes atrasados por hacer.",
          "You type Velásquez Lawn Care. Your month summary for the CPA carries that name on its cover, and the 8:30 alert reads Velásquez Lawn Care: 2 late cuts to do.",
        ],
        related: ["exportar", "recordatorios"],
        go: { to: "/ajustes", focus: "aj-nombre", where: ["Ajustes, Nombre del negocio", "Settings, Business name"] },
        terms: [["Empresa", "Business"]],
      },
      {
        id: "manual-uso",
        title: ["Manual", "Manual"],
        sum: ["Todo lo que hace Brizna, explicado con detalle.", "Everything Brizna does, explained in detail."],
        what: [
          "La guía de Brizna. Cada (?) abre aquí su tema, y atrás te regresa adonde estabas.",
          "Brizna's guide. Every (?) opens its topic here, and back returns you to where you were.",
        ],
        how: [
          "El (?) da la idea en una o dos frases; Más en el manual abre aquí el detalle.\nCada tema tiene: Cómo funciona, un Ejemplo y temas relacionados. Los temas con cuentas tienen además su Cómo se calcula, y muchos traen Si pasa… con casos reales.\nLa lupa busca en todo el texto del manual.\nVolver, la flecha del teléfono o Esc te regresan a la pantalla de antes.\nVer en la app te lleva al lugar exacto y lo enmarca con una luz unos segundos; un toque o un desliz la quitan antes.\nImprimir todo o un capítulo, y el Índice A–Z, están arriba.\nNingún botón se queda sin explicación: cada tarjeta lleva su (?) y cada cifra lleva su cuenta en el Cómo se calcula de su tema.\nY cada botón hace lo que su nombre dice: si alguna vez uno no lo hace, eso es un defecto de la app, no un error tuyo.",
          "The (?) gives the idea in one or two sentences; More in the manual opens the detail here.\nEach topic has: How it works, an Example, and related topics. Topics with figures also carry their How it's counted, and many bring What if… with real cases.\nThe magnifying glass searches the whole manual text.\nBack, the phone's back arrow, or Esc returns you to the screen you came from.\nSee it in the app takes you to the exact spot and frames it with a light for a few seconds; a tap or a scroll clears it sooner.\nPrint all or one chapter, and the A–Z index, are on top.\nNo button is left unexplained: every card carries its (?) and every figure carries its count in its topic's How it's counted.\nAnd every button does what its name says: if one ever does not, that is a defect in the app, not a mistake of yours.",
        ],
        example: [
          "En Ajustes no entiendes cuándo alguien pasa a naranja. Tocas el (?) de Espera y alto riesgo y luego Más en el manual: el ejemplo explica los 45 + 21 días. Tocas Volver y estás otra vez en Ajustes, donde estabas.",
          "In Settings you don't get when someone turns orange. You tap the Waiting and high risk (?), then More in the manual: the example explains the 45 + 21 days. You tap Back and you're in Settings again, right where you were.",
        ],
        related: ["busca", "ajustes-usuales"],
        go: { to: "/ajustes", focus: "aj-manual", where: ["Ajustes, Manual", "Settings, Manual"] },
        terms: [["Ayuda", "Help"], ["Guía", "Guide"], ["Índice A–Z", "A–Z index"]],
      },
      {
        id: "tema",
        title: ["Tema", "Theme"],
        sum: ["Los colores de día y de noche.", "Day and night colors."],
        what: [
          "El tema de día y el de noche se quedan como los dejes, aunque refresques la pantalla.",
          "The day theme and the night theme stay as you left them, even if you refresh.",
        ],
        how: [
          "En Ajustes, Pantalla, elige un tema de día y uno de noche.\nAutomático cambia según la hora: noche antes de las 6:30 de la mañana y desde las 6:30 de la tarde.\nEl botón sol/luna de arriba cambia a mano entre los dos.",
          "In Settings, Screen, pick a day theme and a night theme.\nAutomatic follows the hour: night before 6:30 in the morning and from 6:30 in the evening.\nThe sun/moon button on top switches between them by hand.",
        ],
        calc: [
          "De día: Jardín, Costa, Barro, Pino, Cielo, Lima, Arena y Flor. De noche: Noche clara, Medianoche, Ciruela, Grafito, Luciérnaga y AMOLED (negro puro, ahorra batería en pantallas OLED).",
          "Day: Garden, Coast, Clay, Pine, Sky, Lime, Sand, and Bloom. Night: Clear night, Midnight, Plum, Graphite, Firefly, and AMOLED (pure black, saves battery on OLED screens).",
        ],
        example: [
          "Trabajas al sol de 8 a 5: Arena de día se lee bien con brillo alto. De noche, revisando cobros en la cama, AMOLED no te encandila. Con Automático no tocas nada: a las 6:30 de la tarde cambia solo.",
          "You work in the sun 8 to 5: Sand by day reads well at high brightness. At night, checking payments in bed, AMOLED won't glare. With Automatic you touch nothing: at 6:30 pm it switches itself.",
        ],
        cases: [
          "AMOLED es negro puro: ahorra batería solo en pantallas OLED; en una pantalla común se ve igual de negro, pero no ahorra.",
          "AMOLED is pure black: it saves battery only on OLED screens; on a regular screen it looks just as black but saves nothing.",
        ],
        related: ["clima", "busca", "idioma"],
        go: { to: "/ajustes", focus: "aj-pantalla", where: ["Ajustes, Pantalla", "Settings, Screen"] },
        terms: [["Automático", "Automatic"], ["AMOLED", "AMOLED"], ["Colores", "Colors"]],
      },
      {
        id: "idioma",
        title: ["Idioma", "Language"],
        sum: ["La app en español o en inglés, tú eliges.", "The app in Spanish or in English, your choice."],
        what: [
          "Español es el idioma de siempre. English cambia los textos de la app y el corrector del bloc.",
          "Spanish is the default. English changes the app text and the notepad spellcheck.",
        ],
        how: [
          "En Ajustes, la tarjeta Idioma trae dos botones: Español y English. El cambio es al instante y no cierra nada.\nEl idioma vive en este aparato: cada teléfono o tableta guarda el suyo, y cambiarlo aquí no cambia el de otro aparato.\nCambiar el idioma no toca tu libro: clientes, notas y cifras quedan como están; solo cambian los textos de la app.",
          "In Settings, the Language card carries two buttons: Español and English. The change is instant and closes nothing.\nThe language lives on this device: each phone or tablet keeps its own, and changing it here does not change another device's.\nChanging the language does not touch your book: clients, notes and figures stay as they are; only the app's own text changes.",
        ],
        example: [
          "Tu hijo te ayuda los sábados y lee mejor en inglés: en su tableta pones English y tu teléfono sigue en Español. El libro que ven los dos es el mismo.",
          "Your son helps you on Saturdays and reads English better: on his tablet you set English and your phone stays on Spanish. The book you both see is the same.",
        ],
        cases: [
          "El corrector del Bloc sigue el idioma de la app: con English, subraya según el inglés.\nLos nombres de tus clientes y lo que escribes en tus notas no se traducen nunca: eso es tuyo y queda como lo escribiste.",
          "The Pad's spellcheck follows the app's language: with English, it checks by English.\nYour clients' names and what you write in your notes are never translated: that is yours and stays as you wrote it.",
        ],
        related: ["tema", "busca", "ajustes-usuales"],
        go: { to: "/ajustes", focus: "aj-idioma", where: ["Ajustes, Idioma", "Settings, Language"] },
        terms: [["Idioma", "Language"], ["Corrector", "Spellcheck"]],
      },
      {
        id: "tableta",
        title: ["Modo tableta", "Tablet mode"],
        sum: ["Dos pantallas a la vez y una ventana flotante.", "Two screens at once and a floating window."],
        what: [
          "Parte la pantalla en dos y añade una ventana flotante. Lo que hagas en una se ve al momento en las otras.",
          "Splits the screen in two and adds a floating window. What you do in one shows up at once in the others.",
        ],
        how: [
          "Actívalo en Ajustes, Modo tableta.\nEn tableta o computadora, el botón Vista de la barra izquierda (justo antes de Ajustes) elige 1 pantalla, Lado a lado o Arriba y abajo.\nLa barra del medio reparte el espacio; doble toque la centra.\nLas pestañas de la izquierda cambian la pantalla que tocaste por última vez.\nLa ventana flotante se mueve, se agranda y se pliega en una burbuja.",
          "Turn it on in Settings, Tablet mode.\nOn a tablet or computer, the View button in the left rail (just before Settings) picks 1 screen, Side by side, or Top and bottom.\nThe middle bar shares the space; double-tap centers it.\nThe tabs on the left change the screen you touched last.\nThe floating window moves, resizes, and folds into a bubble.",
        ],
        example: [
          "Cobrando el viernes: a la izquierda Cobros, a la derecha la ficha del cliente. Marcas Pagado en la ficha y Por cobrar baja al instante en la otra mitad. La calculadora flotante queda arriba para sumar los billetes.",
          "Collecting Friday: Payments on the left, the client file on the right. You mark Paid on the file and To collect drops at once in the other half. The floating calculator stays on top to add up the bills.",
        ],
        cases: [
          "Apagado: las pantallas siguen de una en una.\nEn el teléfono: se parte arriba y abajo.\nCambiar de lugar intercambia las dos mitades.",
          "Off: screens show one at a time.\nOn a phone: it splits top and bottom.\nSwap places switches the two halves.",
        ],
        related: ["vistas", "notas"],
        go: { to: "/ajustes", focus: "aj-tableta", where: ["Ajustes, Modo tableta", "Settings, Tablet mode"] },
        terms: [["Ventana flotante", "Floating window"], ["Vista", "View"], ["Lado a lado", "Side by side"]],
      },
      {
        id: "recordatorios",
        title: ["Recordatorios", "Reminders"],
        sum: ["Avisos al abrir la app.", "Alerts when you open the app."],
        what: [
          "Avisos cuando abres la app: cortes atrasados y la hora de llegada de cada patio.",
          "Alerts when you open the app: late cuts and each yard's arrival time.",
        ],
        how: [
          "Actívalos en Ajustes, Recordatorios, y acepta el permiso de avisos del teléfono.\nElige con cuánto tiempo antes avisar (1 hora de siempre).\nLos avisos salen mientras Brizna está abierta.",
          "Turn them on in Settings, Reminders, and accept the phone's notification permission.\nChoose how long before to alert (1 hour by default).\nAlerts show while Brizna is open.",
        ],
        calc: [
          "Atrasados: un aviso por día con cuántos cortes van tarde (vuelve a avisar si el número cambia).\nPatios de hoy: cada uno avisa una vez, desde su hora de llegada menos el tiempo elegido hasta 15 minutos después. Un patio sin hora avisa al abrir.",
          "Late: one alert a day with how many cuts are late (it alerts again if the number changes).\nToday's yards: each alerts once, from its arrival time minus the chosen lead until 15 minutes after. A yard with no time alerts on open.",
        ],
        example: [
          "El patio de Carmen tiene llegada a las 12:00 y avisas 1 hora antes. Abres Brizna a las 11:10: sale Carmen, Llegada 12:00 y su dirección. A las 11:40 no vuelve a salir, ya avisó.",
          "Carmen's yard has a 12:00 arrival and you alert 1 hour ahead. You open Brizna at 11:10: Carmen, Arrival 12:00, and her address appear. At 11:40 it does not repeat; it already alerted.",
        ],
        cases: [
          "Negaste el permiso: no sale nada; actívalo en los ajustes del teléfono.\nBrizna cerrada: no hay aviso hasta que la abras.",
          "You denied permission: nothing shows; turn it on in the phone's settings.\nBrizna closed: no alert until you open it.",
        ],
        related: ["hoy", "nombre-negocio"],
        go: { to: "/ajustes", focus: "aj-recordatorios", where: ["Ajustes, Recordatorios", "Settings, Reminders"] },
        terms: [["Avisos", "Alerts"]],
      },
      {
        id: "notificaciones",
        title: ["Notificaciones", "Notifications"],
        sum: ["Avisos de la app de Android, aunque Brizna esté cerrada.", "Alerts from the Android app, even with Brizna closed."],
        what: [
          "Solo en la app de Android: avisos de cortes, pagos, atrasos y lluvia que llegan con Brizna cerrada.",
          "Android app only: alerts for cuts, payments, late work, and rain that arrive with Brizna closed.",
        ],
        how: [
          "Toca Permitir en Avisos del teléfono.\nToca Proteger en Ahorro de batería, para que Android no los frene.\nEnciende o apaga cada tipo y elige la hora del aviso de la noche.\nProbar manda un aviso en 5 segundos: cierra la app y espera.\nEl widget Hoy (cortes de hoy, el próximo cliente y Por cobrar) se pone desde la pantalla de inicio: mantén pulsado, Widgets, Brizna.",
          "Tap Allow on Phone alerts.\nTap Protect on Battery saving, so Android does not hold them back.\nTurn each kind on or off and pick the evening alert time.\nTest sends an alert in 5 seconds: close the app and wait.\nThe Hoy widget (today's cuts, the next client, and To collect) goes on the home screen: press and hold, Widgets, Brizna.",
        ],
        calc: [
          "Cortes de mañana: la noche antes, a tu hora (7:00 p. m. de siempre), con los nombres en el orden de la ruta. Tócalo y Agenda se abre justo en los cortes de ese día.\nDías de pago: 7:30 a. m. del día del mes en que paga cada cliente; quien paga el 31 avisa el último día del mes.\nAtrasados y Alto riesgo: 7:30 a. m., con los cortes que siguen abiertos y los clientes en riesgo.\nParada por lluvia: 7:30 a. m. del día al que pasaron esos patios.\nBrizna rehace la lista cada vez que la abres o cambias algo, y el teléfono la guarda aunque se reinicie.",
          "Tomorrow's cuts: the night before, at your time (7:00 PM by default), with the names in route order. Tap it and Agenda opens right on that day's cuts.\nPay days: 7:30 AM on the day of the month each client pays; someone who pays on the 31st is reminded on the month's last day.\nLate and high risk: 7:30 AM, with the cuts still open and the clients at risk.\nRain stop: 7:30 AM on the day those yards moved to.\nBrizna rebuilds the list each time you open it or change something, and the phone keeps it even after a restart.",
        ],
        example: [
          "El jueves paras por lluvia y los patios pasan al viernes. Esa noche a las 7:00 llega Mañana: 6 cortes, con 3 que vienen de la lluvia. El viernes a las 7:30 a. m. llega otro con esos tres nombres, sin abrir Brizna.",
          "On Thursday you stop for rain and the yards move to Friday. That night at 7:00 comes Tomorrow: 6 cuts, with 3 coming from the rain. Friday at 7:30 AM another one lists those three names, without opening Brizna.",
        ],
        cases: [
          "No llegan: revisa Permitir y Proteger; en Samsung añade Brizna a las apps que nunca se suspenden.\nCambias un corte después del aviso: el aviso ya salió, el de mañana usa lo nuevo.\nEn la computadora o en el navegador no hay este apartado.",
          "They don't arrive: check Allow and Protect; on Samsung add Brizna to the never sleeping apps.\nYou change a cut after the alert: that alert already went out, tomorrow's uses the change.\nOn a computer or in the browser this section does not exist.",
        ],
        related: ["recordatorios", "hoy"],
        go: { to: "/ajustes", focus: "aj-notificaciones", where: ["Ajustes, Notificaciones", "Settings, Notifications"] },
        terms: [["Notificaciones", "Notifications"], ["Widget", "Widget"]],
      },
      {
        id: "exportar",
        title: ["Exportar e imprimir", "Export and print"],
        sum: ["Un informe en PDF, hoja de cálculo o papel.", "A report as a PDF, a worksheet, or on paper."],
        what: [
          "Elige qué entra, de qué fechas y de qué clientes. Sale en PDF, en hoja de cálculo o a la impresora.",
          "Choose what goes in, which dates, and which clients. It comes out as a PDF, a worksheet, or to the printer.",
        ],
        how: [
          "Empieza con un atajo (también desde el icono de exportar, la cajita con flecha hacia arriba, arriba a la derecha o en la barra izquierda en tableta).\nElige fechas: esta semana, este mes, mes pasado, este año, año pasado, todo o fechas a mano.\nMarca las secciones y los clientes.\nEn Privacidad: oculta teléfonos, deja solo iniciales o quita los montos.\nSaca PDF, Hoja (XLSX), Imprimir o Compartir.",
          "Start with a shortcut (also from the export icon, the little box with an up arrow, at the top right or in the left rail on a tablet).\nPick dates: this week, this month, last month, this year, last year, all, or your own dates.\nCheck the sections and clients.\nIn Privacy: hide phone numbers, show initials only, or drop the amounts.\nGet a PDF, Sheet (XLSX), Print, or Share.",
        ],
        calc: [
          "Todo: cada sección y cada cliente, todas las fechas.\nCobros y deudas: resumen, quién debe y pagos del mes.\nAgenda semanal: la ruta de la semana y los 7 días siguientes, con notas.\nResumen del mes: cifras, pagos, trabajos, horas, propinas, pospuestos y Asesor, sin teléfonos.\nClientes: directorio con precios, sin archivados.\nPara el contador: el año pasado, con pagos, propinas y trabajos, sin teléfonos.\nSi cambias una casilla, el atajo pasa a A medida.",
          "Everything: every section and client, all dates.\nPayments & debts: summary, who owes, and the month's payments.\nThis week's route: the week's route and the next 7 days, with notes.\nMonth summary: figures, payments, jobs, hours, tips, postponed, and Advisor, without phones.\nClients: a directory with prices, no archived clients.\nFor the CPA: last year, with payments, tips, and jobs, without phones.\nChange any box and the shortcut becomes Custom.",
        ],
        example: [
          "En febrero tu contador pide los números del año: Para el contador, Hoja (XLSX). En la hoja filtra y suma ingresos por mes y propinas aparte. Para tu ayudante sacas Agenda semanal con Quitar montos: ve la ruta pero no cuánto cobras.",
          "In February your CPA asks for the year's numbers: For the CPA, Sheet (XLSX). In the sheet they filter and sum income by month with tips apart. For your helper you print This week's route with amounts off: the route, not what you charge.",
        ],
        related: ["copia", "nombre-negocio", "propina"],
        go: { to: "/ajustes", focus: "aj-exportar", where: ["Ajustes, Exportar e imprimir", "Settings, Export and print"] },
        terms: [["PDF", "PDF"], ["XLSX", "XLSX"], ["Hoja de cálculo", "Worksheet"], ["Privacidad", "Privacy"], ["Para el contador", "For the CPA"], ["Compartir", "Share"], ["Informe", "Report"], ["A medida", "Custom"]],
      },
      {
        id: "copia",
        title: ["Copia de seguridad", "Backup"],
        sum: ["Un respaldo de tus clientes y trabajos.", "A backup of your clients and jobs."],
        what: [
          "Guarda un respaldo de tus clientes, trabajos y pagos. Restaurar reemplaza lo de ahora por esa copia.",
          "Keeps a backup of your clients, jobs, and payments. Restore replaces what is there now with that copy.",
        ],
        how: [
          "Se guarda sola cuando cambias datos y antes de cosas delicadas (borrar un cliente, restaurar).\nGuardar copia hace una al momento.\nGuardar archivo descarga una copia al teléfono o la computadora.\nElegir carpeta guarda ahí las copias y deja las 5 más recientes.\nRestaurar pide confirmar y primero guarda lo que hay ahora.\nSi nada cambió desde la última copia, no se guarda otra igual: la automática nace cuando cambió el libro o tu capa de este equipo (carpetas, apariencia, órdenes).\nRestaurar cambia todo de una vez o no cambia nada: si algo falla a mitad, lo que tenías queda entero, nunca a medias.",
          "It saves itself when data changes and before delicate actions (deleting a client, restoring).\nSave copy makes one right now.\nSave file downloads a copy to the phone or computer.\nChoose folder saves copies there and keeps the 5 most recent.\nRestore asks to confirm and first saves what is there now.\nIf nothing changed since the last copy, no identical one is saved: the automatic copy is born when the book changed or this device's layer did (folders, look, orderings).\nRestore changes everything at once or nothing at all: if something fails halfway, what you had stays whole, never half-restored.",
        ],
        calc: [
          "Una copia automática como mucho cada 10 minutos, y solo si el libro o tu capa de este equipo cambió. Se conservan las 8 más recientes, una por día de la última semana y una por semana del último mes. Las copias llevan una suma de control: si un archivo se dañó, Brizna lo nota antes de usarlo.\nCuando este equipo y la nube cambian a la vez, la versión de la nube también se guarda en esta lista, marcada «Nube · conflicto», con su propio botón Restaurar: ninguna de las dos versiones se pierde en silencio.\nLa sección también dice cuánto pesan todas tus copias juntas y cuántas hay («Tus respaldos pesan…»). Ese peso crece con los años de historial: si sube sin parar, guarda también un archivo fuera del teléfono.",
          "At most one automatic copy every 10 minutes, and only if the book or this device's layer changed. It keeps the 8 most recent, one per day for the last week, and one per week for the last month. Copies carry a checksum: if a file got damaged, Brizna notices before using it.\nWhen this device and the cloud change at the same time, the cloud version is also saved in this list, labelled “Cloud · conflict”, with its own Restore button: neither version is lost in silence.\nThe section also says how much all your copies weigh together and how many there are (“Your backups weigh…”). That weight grows with years of history: if it keeps climbing, also keep a file outside the phone.",
        ],
        example: [
          "El martes borras sin querer a los Rivera, con dos años de historial. Abres Copia de seguridad, eliges la copia de justo antes de las 3:12 y Restaurar: los Rivera vuelven con todo, y lo que había a las 3:15 también quedó guardado por si acaso.",
          "Tuesday you accidentally delete the Riveras, with two years of history. You open Backup, pick the copy from right before 3:12, and Restore: the Riveras are back with everything, and what you had at 3:15 was saved too, just in case.",
        ],
        cases: [
          "Restauras una copia vieja: lo hecho después se pierde de la app, pero queda en la copia que se guardó antes de restaurar. La copia restaurada también reemplaza la de la Nube y llega a tus otros equipos.\nCambios en dos equipos a la vez: las dos versiones se guardan aquí y eliges cuál queda.\nSi el equipo no acepta un guardado (por ejemplo, se llenó el espacio), un aviso fijo arriba dice «No se pudo guardar en este equipo» y no se quita hasta que un guardado pase: no cierres la app mientras tanto, porque lo último vive solo en memoria.\nUn archivo que no es una copia de verdad (vacío, dañado o sin su suma de control) se rechaza y no cambia nada: una copia sin clientes nunca vacía un libro que sí tiene.\nUna copia guardada por una Brizna más nueva que esta pide actualizar la app antes de restaurarse.\nLas notas del Bloc viajan completas en la copia: al restaurar, cada nota vuelve a su carpeta y las de la papelera siguen en la papelera.\nLa copia también guarda la capa de este equipo: las carpetas del Fichero con sus colores, tu apariencia, tus frecuencias, los avisos y los órdenes — al restaurar en otro equipo, la app se recarga y amanece como la dejaste. Lo que nunca viaja en una copia: tu sesión (entras tú), la credencial de la huella de este equipo, la cola sin señal de este equipo y el estado de la sincronización.\nSi algún dato muy grande de este equipo no cabe en una copia, la copia lo declara dentro de sí misma y el aviso lo dice al guardarla y al restaurarla: nada falta en silencio.",
          "You restore an old copy: what happened after is gone from the app, but it stays in the copy saved before restoring. The restored copy also replaces the cloud one and reaches your other devices.\nChanges on two devices at once: both versions are saved here and you pick which one stays.\nIf the device refuses a save (for example, its storage filled up), a fixed notice at the top says “Could not save on this device” and stays until a save goes through: do not close the app meanwhile, because your latest work lives only in memory.\nA file that is not a real copy (empty, damaged, or missing its checksum) is refused and changes nothing: a copy with no clients never empties a book that has them.\nA copy saved by a newer Brizna than this one asks you to update the app before restoring.\nNotepad notes travel whole in the copy: on restore, each note returns to its folder and trashed notes stay in the trash.\nThe copy also saves this device's layer: the Cabinet's folders with their colors, your look, your frequencies, notifications and orderings — restore on another device and the app reloads and wakes up as you left it. What never travels in a copy: your session (you sign in yourself), this device's fingerprint credential, its offline queue, and the sync state.\nIf some very large item from this device does not fit in a copy, the copy declares it inside itself and the notice says so when saving and when restoring: nothing goes missing in silence.",
        ],
        mistake: [
          "Restaurar para deshacer un solo toque: para eso usa Deshacer; restaurar cambia todo.",
          "Restoring to undo a single tap: use Undo for that; restoring changes everything.",
        ],
        related: ["nube", "ejemplo", "exportar"],
        go: { to: "/ajustes", focus: "aj-copia", where: ["Ajustes, Copia de seguridad", "Settings, Backup"] },
        terms: [["Restaurar", "Restore"], ["Respaldo", "Backup"]],
      },
      {
        id: "nube",
        title: ["Nube y sesión", "Cloud and session"],
        sum: ["Tus datos también fuera del teléfono, y cómo sigues dentro.", "Your data also off the phone, and how you stay signed in."],
        what: [
          "Tu cuenta y tus clientes quedan en la nube y en este equipo. Sin internet, los cambios se suben al volver la conexión.",
          "Your account and clients stay in the cloud and on this device. Offline, changes upload when the connection returns.",
        ],
        how: [
          "Todo se guarda primero en el equipo, así la app va rápida y funciona sin internet.\nUnos segundos después de un cambio, se sube a la nube.\nEl recuadro Nube dice si todo está guardado y tiene Sincronizar ahora.\nAl cambiar de teléfono, entra con tu cuenta y todo vuelve.\nEn Entrar, Mantener sesión abierta te deja dentro hasta que cierres sesión; sin marcar, la sesión acaba al salir de la app.",
          "Everything saves on the device first, so the app is fast and works offline.\nA few seconds after a change, it uploads to the cloud.\nThe Cloud card says whether everything is saved and has Sync now.\nWhen you change phones, sign in with your account and everything comes back.\nOn Sign in, Keep me signed in keeps you in until you sign out; without it, you are signed out each time you leave the app.",
        ],
        calc: [
          "Si este equipo y la nube cambiaron a la vez (por ejemplo, tableta sin internet y teléfono con internet), Brizna no pisa nada: guarda las dos versiones en Copia de seguridad y pregunta Cambios en dos lugares. Eliges Quedarme con este equipo o Usar lo de la nube. Si cierras el aviso, vuelve en 10 minutos y nada se sobrescribe mientras tanto.\nSi tu otro equipo tiene una Brizna más nueva, pide actualizar antes de recibir sus cambios.",
          "If this device and the cloud both changed (say, a tablet offline and a phone online), Brizna overwrites nothing: it saves both versions in Backup and asks Changes in two places. You choose Keep this device's or Use the cloud's. Close the notice and it returns in 10 minutes, with nothing overwritten meanwhile.\nIf your other device runs a newer Brizna, it asks you to update before taking its changes.",
        ],
        example: [
          "Sábado en un barrio sin señal: marcas 9 Hecho en el teléfono. Al llegar a casa, con wifi, se suben solos. El domingo abres la tableta y los 9 ya están ahí.",
          "Saturday in an area with no signal: you mark 9 Done on the phone. At home, on wifi, they upload on their own. Sunday you open the tablet and the 9 are already there.",
        ],
        cases: [
          "Cierras sesión: tus datos siguen en la nube; entras otra vez con el mismo correo.\nUn equipo nuevo con datos y una nube vacía: Brizna no borra el equipo; sube lo suyo.\nSin señal, lo que marques queda en la cola de ESTA cuenta en este equipo: al volver la señal sube solo, y si algo no pudo subirse, un aviso lo cuenta y se queda hasta que lo descartes — nada se pierde en silencio.\nSi restauras una copia, lo que estuviera en esa cola ya no corresponde al libro nuevo: pasa al mismo aviso, no se aplica.\nSi la base de este equipo no se puede abrir, Brizna ofrece empezar con una base vacía en este equipo: la dañada no se borra, y la nube o una copia rellenan el libro.\nSin sesión recordada (por ejemplo, sin marcar Mantener sesión abierta), la app abre igual el libro que ya vive en este equipo, sin pedir internet: trabajas normal y Ajustes ofrece Entrar de nuevo. Al entrar, la sincronización mira primero qué hay en los dos lados antes de escribir nada; si los dos cambiaron, guarda ambas versiones y pregunta (Cambios en dos lugares).",
          "You sign out: your data stays in the cloud; sign in again with the same email.\nA new device with data and an empty cloud: Brizna never wipes the device; it uploads its own.\nWith no signal, what you mark waits in THIS account's queue on this device: when the signal returns it uploads on its own, and if something could not upload, a notice counts it and stays until you dismiss it — nothing is lost in silence.\nIf you restore a backup, anything still in that queue no longer belongs to the new book: it moves to the same notice instead of being applied.\nIf this device's database cannot open, Brizna offers to start with an empty database on this device: the damaged one is not deleted, and the cloud or a backup refills the book.\nWith no remembered session (say, Keep me signed in off), the app still opens the book that already lives on this device, without asking for internet: you work as usual and Settings offers Sign in again. When you sign in, sync first looks at what is on both sides before writing anything; if both changed, it keeps both versions and asks (Changes in two places).",
        ],
        related: ["copia", "huella"],
        go: { to: "/ajustes", focus: "aj-nube", where: ["Ajustes, al final", "Settings, at the end"] },
        terms: [["Sincronizar", "Sync"], ["Sin internet", "Offline"], ["Sesión", "Session"], ["Cerrar sesión", "Sign out"], ["Mantener sesión abierta", "Keep me signed in"], ["Cambios en dos lugares", "Changes in two places"]],
      },
      {
        id: "huella",
        title: ["Huella", "Fingerprint"],
        sum: ["Pide tu huella o tu cara al abrir.", "Asks for your fingerprint or face when opening."],
        what: [
          "Pide tu huella o tu cara al abrir Brizna en este equipo. Funciona sin internet.",
          "Asks for your fingerprint or face when you open Brizna on this device. It works offline.",
        ],
        how: [
          "Actívala en Ajustes, Huella; el teléfono te pide la huella una vez para registrarla.\nElige cuándo pedirla otra vez: Al instante (cada vez que vuelves a Brizna), o tras 5 min, 30 min o 1 h fuera.\nPara apagarla, desactívala en el mismo lugar.",
          "Turn it on in Settings, Fingerprint; the phone asks for your fingerprint once to register it.\nChoose when it asks again: Right away (every time you come back to Brizna), or after 5 min, 30 min, or 1 hr away.\nTo turn it off, switch it off in the same place.",
        ],
        calc: [
          "Cuenta el tiempo desde la última vez que usaste Brizna desbloqueada. Si pasaste fuera menos que el tiempo elegido (1 h de siempre), no la pide. La comprobación ocurre en el teléfono; nada se envía.",
          "It counts from the last time you used Brizna unlocked. If you were away for less than the chosen time (1 hour by default), it does not ask. The check happens on the phone; nothing is sent.",
        ],
        example: [
          "Con 1 h: contestas una llamada de 20 minutos y vuelves: entra directo. Dejas el teléfono en la camioneta toda la mañana: al abrir, pide la huella, así nadie ve tus cobros.",
          "With 1 hour: you take a 20-minute call and come back: straight in. You leave the phone in the truck all morning: on opening it asks for your fingerprint, so nobody sees your payments.",
        ],
        cases: [
          "Tu teléfono no tiene huella ni cara: no se puede activar.\nEs por equipo: en la tableta se activa aparte.",
          "Your phone has no fingerprint or face unlock: it cannot be turned on.\nIt is per device: on the tablet you turn it on separately.",
        ],
        related: ["nube"],
        go: { to: "/ajustes", focus: "aj-huella", where: ["Ajustes, Huella", "Settings, Fingerprint"] },
        terms: [["Desbloqueo", "Unlock"], ["Bloqueo", "Lock"]],
      },
      {
        id: "ajustes-usuales",
        title: ["Ajustes rápidos", "Quick settings"],
        sum: ["Tres atajos para dejar todo listo.", "Three shortcuts to set things up."],
        what: [
          "Tres atajos que dejan varios ajustes listos de un toque: Semana normal, Cobro corto e Invierno lento.",
          "Three shortcuts that set several settings in one tap: Normal week, Short collection, and Slow winter.",
        ],
        how: [
          "En Ajustes, Manual, debajo de Abrir el manual.\nUn toque guarda los valores al momento.\nDespués puedes ajustar cada número a mano en su lugar.",
          "In Settings, Manual, below Open the manual.\nOne tap saves the values at once.\nAfterwards you can tune each number by hand in its own place.",
        ],
        calc: [
          "Semana normal: entrada 8:00, salida 5:30, En espera a los 45 días, alto riesgo 21 días después, o con $200, o 3 cortes sin pagar.\nCobro corto: En espera a los 21 días, alto riesgo 10 días después, o con $100, o 2 cortes sin pagar.\nInvierno lento: temporada del 11-01 al 02-28 cada 21 días y la agenda armada a 12 meses.",
          "Normal week: clock-in 8:00, clock-out 5:30, Waiting at 45 days, high risk 21 days later, or at $200, or 3 unpaid cuts.\nShort collection: Waiting at 21 days, high risk 10 days later, or at $100, or 2 unpaid cuts.\nSlow winter: season from 11-01 to 02-28 every 21 days and the schedule built 12 months out.",
        ],
        example: [
          "Tienes clientes que se estiran mucho. Tocas Cobro corto: quien no paga en 21 días pasa a En espera, y a los 31 o al llegar a $100 se pone naranja. Llega noviembre y tocas Invierno lento: tus semanales pasan a cada 21 días hasta marzo.",
          "Some clients stretch it out. You tap Short collection: anyone unpaid for 21 days becomes Waiting, and at 31 days or $100 they turn orange. November comes and you tap Slow winter: weekly clients go to every 21 days until March.",
        ],
        related: ["espera", "temporada", "horas"],
        go: { to: "/ajustes", focus: "aj-manual", where: ["Ajustes, Manual", "Settings, Manual"] },
        terms: [["Semana normal", "Normal week"], ["Cobro corto", "Short collection"], ["Invierno lento", "Slow winter"]],
      },
    ],
  },
];

/* ------------------------------------------------------------------ hint-only (?) bubbles */

/**
 * Bubbles whose topic had nothing more to say on its own page. Each keeps its own short sentence;
 * "Más en el manual" opens the richer topic named in `into`, where its detail now lives.
 */
export const HINT_ONLY: HintOnly[] = [
  {
    id: "cobrar-varios",
    into: "por-cobrar",
    what: [
      "Marca la casilla de cada cliente que paga junto con otros y luego toca Cobrar elegidos (o Perdonar elegidos).",
      "Check the box on each client who pays together with others, then tap Collect selected (or Forgive selected).",
    ],
  },
  {
    id: "desplegar-hoy",
    into: "hoy",
    what: ["Abre o cierra de una vez los bloques de Hoy, atrasados y los días que siguen.", "Opens or closes Today, late jobs, and the coming days all at once."],
  },
  {
    id: "sin-confirmacion",
    into: "hecho",
    what: [
      "En Hoy, si marcas esta casilla y haces click en Hecho, no te pedirá confirmación adicional. Mañana vuelve a funcionar normal.",
      "On Today, if you check this box and tap Done, it won't ask for extra confirmation. Tomorrow it works normally again.",
    ],
  },
  {
    id: "sonidos",
    into: "todos",
    what: ["Un ding corto al cerrar el día y uno más bajito en cada Hecho. Se apagan o se bajan aquí.", "A short ding when the day closes and a softer one on each Done. Turn them off or down here."],
  },
  {
    id: "agenda-dia",
    into: "parar-dia",
    what: ["La razón por la que no se siguió trabajando en esta fecha. Si el día fue normal, no aparece.", "Why work stopped on this date: the reason shows here. If the day was normal, it does not show."],
  },
  {
    id: "dias-parados",
    into: "parar-dia",
    what: ["Días en los que paraste el trabajo y la razón que quedó guardada.", "Days you stopped work and the reason that was saved."],
  },
  {
    id: "pospuesto",
    into: "parar-dia",
    what: ["Últimos 90 días. Cuenta los patios movidos con una razón.", "Last 90 days. Counts yards moved with a reason."],
  },
  {
    id: "pasar-atrasado",
    into: "pasar-pendientes",
    what: [
      "Pasa los patios que ya iban tarde al día que elijas. No se marcan Hecho ni se cobra nada.",
      "Moves the yards that were already late to the day you choose. They are not marked Done and nothing is collected.",
    ],
  },
  {
    id: "trabajo-acumulado",
    into: "pasar-pendientes",
    what: ["Lo que quedó sin hacer, para pasarlo junto a mañana o a otra fecha.", "What was left undone, to move it together to tomorrow or another date."],
  },
  {
    id: "inventario",
    into: "clientes-filtros",
    what: [
      "[[Permanentes]] cada semana, [[Una vez]] no se repite, [[Juntos]] los dos y [[Archivos]] dados de baja.",
      "[[Regular]] every week, [[One-time]] does not repeat, [[Together]] both, and [[Archive]] taken off.",
    ],
  },
  {
    id: "pista",
    into: "lista-clientes",
    what: ["Algo corto para distinguir este patio si hay otro con el mismo nombre. Se ve en la lista.", "Something short to tell this yard apart from another with the same name. It shows on the list."],
  },
  {
    id: "direccion",
    into: "lista-clientes",
    what: ["Si hay dirección, un toque abre el mapa para llegar al patio.", "If there is an address, one tap opens the map to reach the yard."],
  },
  {
    id: "altas-bajas",
    into: "archivo",
    what: ["Altas: patios que añadiste ese mes. Bajas: clientes que diste de baja ese mes.", "New: yards you added that month. Departures: clients you took off that month."],
  },
  {
    id: "historial",
    into: "precio",
    what: ["Los cortes ya hechos de este cliente, del más nuevo al más viejo. Toca un precio para corregirlo.", "This client's finished cuts, newest first. Tap a price to fix it."],
  },
  {
    id: "una-vez",
    into: "tipo-cliente",
    what: ["Toca una opción frecuente para llenar el texto, o escribe otra.", "Tap a frequent option to fill the text, or type another."],
  },
  {
    id: "cada-cuantos",
    into: "frecuencia",
    what: ["Un ritmo a tu medida: la app arma los cortes con este intervalo desde el día de inicio.", "A pace of your own: the app builds cuts at this interval from the start day."],
  },
  {
    id: "dia-inicio",
    into: "frecuencia",
    what: ["El primer corte es este día. El resto cae solo, según la frecuencia.", "The first cut is this day. The rest follow on their own, by the frequency."],
  },
  {
    id: "paga-mismo-dia",
    into: "cobro-cliente",
    what: [
      "Vacía: cada corte suma el precio a lo que debe. Marcada: cobras al marcar Hecho y ese corte no se suma.",
      "Empty: each cut adds its price to what they owe. Checked: you collect on Done and that cut is not added.",
    ],
  },
  {
    id: "en-cada-visita",
    into: "notas-cliente",
    what: ["Sale en la tarjeta de cada corte, sin crear un trabajo extra. Ejemplo: orilla, soplado, perro suelto.", "It shows on each cut card without creating an extra job. Example: edging, blowing, loose dog."],
  },
  {
    id: "temporada-cliente",
    into: "temporada",
    what: [
      "Otro ritmo para este patio en una parte del año. Si lo dejas apagado, vale la temporada de todos.",
      "A different pace for this yard in part of the year. If you leave it off, everyone's season applies.",
    ],
  },
  {
    id: "dia-casi-nunca",
    into: "dias-libres",
    what: ["Suele ser el domingo. La agenda automática no pone cortes regulares ahí.", "Usually Sunday. The automatic schedule puts no regular cuts there."],
  },
  {
    id: "abonado",
    into: "por-cobrar",
    what: ["Quien dejó una parte y todavía debe. Si paga toda la deuda, sale de aquí.", "Someone who paid part and still owes. If they pay the whole debt, they leave this list."],
  },
  {
    id: "trabajo-hecho",
    into: "cobrado",
    what: [
      "Suma el precio de los patios ya terminados, hayan pagado o no. El dinero en mano está en Cobrado.",
      "Adds up the price of finished yards, paid or not. Cash in hand is under Collected.",
    ],
  },
  {
    id: "en-espera",
    into: "espera",
    what: [
      "Quien se atrasó y va a pagar, o a quien pausaste mientras baja la deuda. El dinero no sale de Por cobrar.",
      "Someone who fell behind and will pay, or someone you paused while the debt goes down. The money stays in To collect.",
    ],
  },
  {
    id: "propinas",
    into: "propina",
    what: ["Dinero de más que no cambia la deuda. Arriba, lo de este año; las barras, los últimos 12 meses.", "Extra money that does not change the debt. On top, this year; the bars, the last 12 months."],
  },
  {
    id: "esfuerzo",
    into: "meta-mes",
    what: ["Pon la meta de patios de cada día — tocando el día en el Estudio, o en Ajustes, en El trabajo — y se mantiene ese día en las semanas siguientes.", "Set each day's yard goal — by tapping the day in Stats, or in Settings, under The work — and it stays for that weekday in later weeks."],
  },
  {
    id: "orden-cifras",
    into: "estudio",
    what: ["Sube o baja cada bloque. Guardar pregunta antes; Cancelar no cambia nada.", "Moves each block up or down. Save asks first; Cancel changes nothing."],
  },
  {
    id: "esta-semana",
    into: "notas",
    what: ["Toca un día para ver sus patios. Hoy va primero y después los seis días siguientes.", "Tap a day to see its yards. Today comes first, then the next six days."],
  },
  {
    id: "calculadora",
    into: "notas",
    what: ["Saca la cuenta sola. En la nota la escribe en la nota.", "Works out the amount on its own. Into note writes it into the note."],
  },
  {
    id: "fijar",
    into: "fichero",
    what: ["Fijar muestra la nota en Hoy como recordatorio.", "Pin shows the note on Today as a reminder."],
  },
  {
    id: "cielo",
    into: "clima",
    what: ["El fondo muestra el tiempo de ahora. Es solo un fondo; no cambia tus datos.", "The background shows the weather now. It is only a background; it does not change your data."],
  },
  {
    id: "ajustes",
    into: "busca",
    what: ["Abre o cierra de una vez todos los ajustes de esta página.", "Opens or closes every setting on this page at once."],
  },
  {
    id: "sesion",
    into: "nube",
    what: [
      "Mantener sesión abierta te deja dentro hasta que cierres sesión. Vacía, la sesión acaba al salir de la app.",
      "Keep me signed in keeps you in until you sign out. Unchecked, the session ends when you leave the app.",
    ],
  },
];

/* ------------------------------------------------------------------ lookups */

export type Numbered = Topic & { num: string; chapter: Chapter; chapterNum: number };

export const MANUAL_TOPICS: Numbered[] = MANUAL_CHAPTERS.flatMap((chapter, ci) =>
  chapter.topics.map((topic, ti) => ({ ...topic, num: `${ci + 1}.${ti + 1}`, chapter, chapterNum: ci + 1 })),
);

const BY_ID = new Map(MANUAL_TOPICS.map((t) => [t.id, t]));
const HINT_BY_ID = new Map(HINT_ONLY.map((h) => [h.id, h]));

/** Older manual ids (links saved before 1.4.2) and their entry now. */
const ALIASES: Record<string, string> = {
  "cobros-por-cobrar": "por-cobrar",
  "cobros-abonado": "abonado",
  "cobros-perdonar": "perdonado",
  "cobros-corriente": "por-cobrar",
  cobros: "por-cobrar",
  fiabilidad: "quien-debe",
  "alto-riesgo": "espera",
  "propina-anio": "propinas",
  "propina-mes": "propinas",
  "cifras-vida-dinero": "cada-anio",
  "cifras-vida-patios": "cada-anio",
  "cifras-asesor": "asesor",
  "cifras-orden": "orden-cifras",
  cifras: "estudio",
  lluvia: "parar-dia",
  "notas-etiquetas": "fichero",
  "notas-agenda": "fijar",
  clientes: "clientes-filtros",
  ritmo: "estudio",
};

/** The manual page for an id: a topic, a merged (?) id, or an old alias. */
export function findTopic(id: string | undefined | null): Numbered | null {
  if (!id) return null;
  const key = BY_ID.has(id) || HINT_BY_ID.has(id) ? id : (ALIASES[id] ?? id);
  return BY_ID.get(key) ?? BY_ID.get(HINT_BY_ID.get(key)?.into ?? "") ?? null;
}

export type HintEntry = {
  /** The (?) id itself (stays on the element, for focus). */
  id: string;
  what: L;
  whatAlt?: L;
  /** The manual topic "Más en el manual" opens. */
  topic: Numbered;
};

/** What a (?) shows: its own sentence, and the manual page it leads to. */
export function findHint(id: string | undefined | null): HintEntry | null {
  if (!id) return null;
  const key = BY_ID.has(id) || HINT_BY_ID.has(id) ? id : (ALIASES[id] ?? id);
  const own = BY_ID.get(key);
  if (own) return { id: key, what: own.what, whatAlt: own.whatAlt, topic: own };
  const hint = HINT_BY_ID.get(key);
  const topic = hint ? BY_ID.get(hint.into) : undefined;
  return hint && topic ? { id: key, what: hint.what, whatAlt: hint.whatAlt, topic } : null;
}

export function pick(locale: string, pair: L): string {
  return locale === "en" ? pair[1] : pair[0];
}

/** The manual body of a topic (everything the page shows under its one-line summary), in order. */
export function topicBody(topic: Topic): L[] {
  return [topic.how, topic.calc, topic.example, topic.cases, topic.mistake].filter(Boolean) as L[];
}

/** Plain text of a topic for search: title, summary, body, words, and the bubble texts that lead here. */
export function topicText(topic: Topic, locale: string): string {
  const bubbles = HINT_ONLY.filter((h) => h.into === topic.id).flatMap((h) => [h.what, h.whatAlt]);
  const parts = [topic.title, topic.sum, ...topicBody(topic), topic.what, topic.whatAlt, ...bubbles, ...(topic.terms ?? [])]
    .filter(Boolean)
    .map((pair) => pick(locale, pair as L));
  return parts.join(" ").replace(/\[\[|\]\]/g, "");
}

export type IndexTerm = { term: string; topics: Numbered[] };

/** Alphabetical index: every title and every listed term, one line per word, sorted the Spanish way. */
export function alphaIndex(locale: string): { letter: string; items: IndexTerm[] }[] {
  const byTerm = new Map<string, IndexTerm>();
  for (const topic of MANUAL_TOPICS) {
    const title = pick(locale, topic.title);
    for (const pair of [topic.title, ...(topic.terms ?? [])]) {
      const term = pick(locale, pair);
      // a word that only repeats the start of its own title adds nothing
      if (pair !== topic.title && title.toLowerCase().startsWith(term.toLowerCase())) continue;
      const key = term.toLowerCase();
      const row = byTerm.get(key) ?? { term, topics: [] };
      if (!row.topics.includes(topic)) row.topics.push(topic);
      byTerm.set(key, row);
    }
  }
  const all = [...byTerm.values()];
  for (const row of all) row.topics.sort((a, b) => a.num.localeCompare(b.num, undefined, { numeric: true }));
  const coll = new Intl.Collator(locale === "en" ? "en" : "es", { sensitivity: "base", ignorePunctuation: true });
  const lead = (s: string) => s.replace(/^[¿¡$@"'(\s]+/, "");
  all.sort((a, b) => coll.compare(lead(a.term), lead(b.term)));
  const groups: { letter: string; items: IndexTerm[] }[] = [];
  for (const item of all) {
    const first = lead(item.term).charAt(0).toLocaleUpperCase(locale === "en" ? "en" : "es");
    const letter = /[0-9]/.test(first) ? "#" : first === "Ñ" ? "Ñ" : first.normalize("NFD").replace(/[\u0300-\u036f]/g, "") || "#";
    const last = groups[groups.length - 1];
    if (last && last.letter === letter) last.items.push(item);
    else groups.push({ letter, items: [item] });
  }
  return groups;
}
