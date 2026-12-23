/**
 * Escáner de cuadernos (1.9.0): los tipos de la lectura.
 * La unidad real del cuaderno de papel es la CELDA DEL DÍA de la agenda
 * mensual, no la línea de cuaderno (medido el 2026-12-23 sobre las fotos
 * reales: agenda mensual impresa, cada día en su celda, en clave propia).
 */

export type MarcaEntrada = "pagado" | "np" | "tachada" | "nota";

/** Una entrada tal como la devuelve el lector, antes de parsear. */
export interface EntradaCruda {
  texto: string;
  /** El lector marca duda cuando la tinta no se lee con seguridad. */
  duda: boolean;
  /** El lector marca tachada cuando la entrada está cruzada por una raya. */
  tachada: boolean;
}

export interface CeldaCruda {
  /** Día del mes (1-31) según la celda impresa. */
  dia: number;
  entradas: EntradaCruda[];
}

/** Lo que el lector devuelve por página (o por mitad de página). */
export interface LecturaCruda {
  mes: number | null;
  anio: number | null;
  celdas: CeldaCruda[];
  margenes: EntradaCruda[];
}

/** Una entrada ya parseada contra la clave del jardinero. */
export interface EntradaLeida {
  texto: string;
  /** Nombre del cliente tal como quedó escrito (puede ser alias del libro). */
  nombre: string;
  /** La cadena de importe tal como está escrita ("90+60+2x30=210"), si la hay. */
  importeTexto: string | null;
  /** El importe en dólares cuando la cadena se puede sumar sin adivinar. */
  importe: number | null;
  marca: MarcaEntrada;
  duda: boolean;
  /** Razones de duda propias del parseo, para la cola de revisión. */
  dudas: string[];
  /**
   * Cuando el importe no viene de la cadena escrita sino de una referencia
   * que lo confirma (el precio del cliente en el libro, o el precio que el
   * propio lote repite), aquí se dice cuál. Un número suelto sin referencia
   * NUNCA se declara importe: puede ser un conteo.
   */
  importeNota?: "precio-libro" | "precio-lote";
}

export interface CeldaLeida {
  /** Fecha ISO de la celda (aaaa-mm-dd) cuando mes y año se conocen. */
  fecha: string | null;
  dia: number;
  entradas: EntradaLeida[];
}

export interface PaginaLeida {
  mes: number | null;
  anio: number | null;
  celdas: CeldaLeida[];
  margenes: EntradaLeida[];
}

/** Modo del lote, declarado por el usuario antes de escanear (decisión de Oscar, 2026-12-23). */
export type ModoLote = "nuevos" | "establecidos";

/** La decisión del revisor sobre una entrada. */
export type DecisionEntrada = "pendiente" | "aceptada" | "descartada";

export interface FilaRevision {
  id: string;
  fecha: string | null;
  dia: number;
  entrada: EntradaLeida;
  /** Cliente del libro que coincide con el nombre leído, si lo hay. */
  clienteId: number | null;
  clienteNombre: string | null;
  decision: DecisionEntrada;
}
