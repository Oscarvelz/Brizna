/**
 * Escáner de cuadernos (1.9.0): el lector, del lado del cliente.
 * Cada foto se parte en dos mitades con traslape (arriba 0-56 %, abajo
 * 44-100 %) y cada mitad se lee por separado: la página mensual completa
 * revienta la salida del modelo (medido el 2026-12-23). Las mitades se unen
 * por día y el traslape se deduplica en unirLecturas.
 * La lectura la hace la función de la casa «escaner-leer» en Supabase: la
 * llave de Gemini vive como secreto de esa función y nunca entra en la
 * app (corregido en 1.9.01: la app desplegada es estática y no tiene
 * servidor propio donde guardar una llave). La app llama con su sesión
 * de la nube, o con la llave publicable del proyecto si no hay sesión.
 * Si la función no está desplegada o no tiene la llave, la respuesta lo
 * dice (configurado: false) y la pantalla lo muestra tal cual.
 *
 * 1.9.03 (el cuelgue de Oscar en su teléfono): la foto se reduce al techo
 * de imagen.ts antes de partirla, las dos mitades se leen A LA VEZ, y cada
 * llamada lleva su límite de tiempo. Antes no había límite en ningún
 * tramo (ni app, ni función, ni Gemini) y las mitades iban en serie a
 * resolución entera del teléfono: una sola llamada trabada dejaba la
 * pantalla en «Leyendo…» para siempre. Una foto que el navegador no sabe
 * decodificar ya no revienta la lectura: vuelve como error «formato».
 *
 * 1.9.06 (la noche del 2026-12-23, medido contra la función viva): con
 * Gemini lento, las mitades a 2000 px se cortaban a mitad de camino
 * (~22-26 s, la conexión moría con la respuesta a medias) y una página
 * de Oscar cayó así. Tres curas: la mitad sale a 1400 px de ancho como
 * mucho (el corpus se leyó bien a 900), cada mitad caída se reintenta
 * una vez, y el lector avisa de cada paso (empieza, reintenta, lista)
 * para que la pantalla enseñe el trabajo mientras corre.
 */
import { normalizarLecturaCruda, unirLecturas } from "./clave";
import { dimensionDestino } from "./imagen";
import type { LecturaCruda, PaginaLeida } from "./tipos";
import { supabase } from "@/spa/cloud";
import { SUPABASE_KEY, SUPABASE_URL } from "@/spa/config";

export interface ResultadoLecturaFoto {
  ok: boolean;
  configurado: boolean;
  error: string | null;
  pagina: PaginaLeida | null;
}

/** Límite por mitad leída: medido 16-19 s con la mitad ya reducida; el
 * techo deja holgura de sobra y corta lo que antes colgaba sin fin. */
const LIMITE_MS = 120_000;

function limiteMs(): number {
  const w = (window as unknown as { __escanerLimiteMs?: unknown }).__escanerLimiteMs;
  return typeof w === "number" && w > 0 ? w : LIMITE_MS;
}

function cargarImagen(src: string): Promise<HTMLImageElement> {
  return new Promise((resolve, reject) => {
    const img = new Image();
    img.onload = () => resolve(img);
    img.onerror = reject;
    img.src = src;
  });
}

/** El ancho al que viaja cada mitad: bastante para la letra manuscrita
 * (el corpus se midió a 900) y la mitad de peso que el techo de entrada,
 * para que la llamada no se corte a mitad de camino. */
const ANCHO_LECTURA = 1400;

/** Dibuja la foto una sola vez, ya reducida al ancho de lectura; las mitades se cortan de ahí. */
function lienzoReducido(img: HTMLImageElement): HTMLCanvasElement {
  let { ancho, alto } = dimensionDestino(img.naturalWidth || img.width, img.naturalHeight || img.height);
  if (ancho > ANCHO_LECTURA) {
    alto = Math.round((alto * ANCHO_LECTURA) / ancho);
    ancho = ANCHO_LECTURA;
  }
  const canvas = document.createElement("canvas");
  canvas.width = ancho;
  canvas.height = alto;
  const ctx = canvas.getContext("2d");
  if (!ctx) throw new Error("sin-canvas");
  ctx.drawImage(img, 0, 0, ancho, alto);
  return canvas;
}

/** Recorta la mitad pedida del lienzo reducido y la devuelve como JPEG en base64 (sin el prefijo data:). */
function mitadBase64(lienzo: HTMLCanvasElement, desde: number, hasta: number): string {
  const y0 = Math.floor(lienzo.height * desde);
  const y1 = Math.floor(lienzo.height * hasta);
  const canvas = document.createElement("canvas");
  canvas.width = lienzo.width;
  canvas.height = y1 - y0;
  const ctx = canvas.getContext("2d");
  if (!ctx) throw new Error("sin-canvas");
  ctx.drawImage(lienzo, 0, y0, lienzo.width, y1 - y0, 0, 0, lienzo.width, y1 - y0);
  const dataUrl = canvas.toDataURL("image/jpeg", 0.85);
  return dataUrl.slice(dataUrl.indexOf(",") + 1);
}

interface RespuestaFuncion {
  configurado: boolean;
  lectura: LecturaCruda | null;
  error: string | null;
}

/** Una mitad ya leída: un trozo, o dos si hubo que dividirla. */
interface MitadLeida {
  configurado: boolean;
  lecturas: LecturaCruda[] | null;
  error: string | null;
}

/** Pide a la función de la casa que lea UNA mitad. La llave de Gemini no pasa por aquí. */
async function leerMitad(imagen: string): Promise<RespuestaFuncion> {
  let token = SUPABASE_KEY;
  try {
    const { data } = await supabase.auth.getSession();
    if (data.session?.access_token) token = data.session.access_token;
  } catch { /* sin sesión: va la llave publicable */ }
  const control = new AbortController();
  let expiro = false;
  const temporizador = setTimeout(() => {
    expiro = true;
    control.abort();
  }, limiteMs());
  let resp: Response;
  let out: { configurado?: unknown; cruda?: unknown; error?: unknown; edicion?: unknown } | null = null;
  try {
    resp = await fetch(`${SUPABASE_URL}/functions/v1/escaner-leer`, {
      method: "POST",
      headers: {
        "Content-Type": "application/json",
        Authorization: `Bearer ${token}`,
        apikey: SUPABASE_KEY,
      },
      body: JSON.stringify({ imagen, mime: "image/jpeg" }),
      signal: control.signal,
    });
    // El cuerpo entra en el mismo límite: hasta la 1.9.07 el reloj se
    // apagaba al llegar las cabeceras y una respuesta a medias podía colgarse.
    if (resp.ok) {
      out = await resp.json().catch((e: unknown) => {
        if (e instanceof SyntaxError) return null;
        throw e;
      });
    }
  } catch {
    // El límite manda sobre cualquier otra lectura del fallo: si el
    // temporizador cortó la llamada, lo que pasó es que tardó demasiado.
    if (expiro) return { configurado: true, lectura: null, error: "tardo" };
    // Sin red de verdad, el aparato lo sabe (onLine) y se dice sin-conexion.
    // Con red y la llamada muerta, la conexión se cortó o la pasarela
    // respondió sin CORS. Hasta la 1.9.07 esto se anunciaba como «lector no
    // configurado», que era falso con la función ya desplegada.
    if (typeof navigator !== "undefined" && navigator.onLine === false) {
      return { configurado: true, lectura: null, error: "sin-conexion" };
    }
    return { configurado: true, lectura: null, error: "corte" };
  } finally {
    clearTimeout(temporizador);
  }
  // La función aún no desplegada: el lector no está configurado, sin vueltas.
  if (resp.status === 404) return { configurado: false, lectura: null, error: null };
  if (!resp.ok) return { configurado: true, lectura: null, error: `http-${resp.status}` };
  if (!out) return { configurado: true, lectura: null, error: "json" };
  if (out.configurado !== true) return { configurado: false, lectura: null, error: null };
  lectorViejo = typeof out.edicion !== "number";
  if (typeof out.error === "string" && out.error) return { configurado: true, lectura: null, error: out.error };
  if (out.cruda == null) return { configurado: true, lectura: null, error: "vacia" };
  return { configurado: true, lectura: normalizarLecturaCruda(out.cruda), error: null };
}

/** La función del servidor se despliega aparte de la app: si contesta sin
 * su edición, es la de antes del 2026-12-25 (lenta y dada a romperse). */
let lectorViejo = false;
export const esLectorViejo = () => lectorViejo;

/** Lo que el lector cuenta mientras trabaja, para que la pantalla lo enseñe. */
export type EventoLectura = { mitad: 0 | 1; fase: "empieza" | "reintenta" | "divide" | "lista" };

/** Las mitades ya leídas de este lote, por foto. Si una falla, al volver
 * a intentarlo solo se lee lo que falta; antes se perdía el lote entero. */
const leidas = new Map<string, LecturaCruda[]>();
export const olvidarLecturas = () => leidas.clear();

const espera = (ms: number) => new Promise((r) => setTimeout(r, ms));

export async function leerFotoEscaner(
  dataUrl: string,
  alProgreso?: (e: EventoLectura) => void,
): Promise<ResultadoLecturaFoto> {
  // Modo banco: el banco inyecta las lecturas medidas de las fotos reales y
  // el flujo entero se prueba sin tocar la API.
  const fixture = (window as unknown as { __escanerFixture?: LecturaCruda[] }).__escanerFixture;
  if (fixture && fixture.length > 0) {
    return { ok: true, configurado: true, error: null, pagina: unirLecturas(fixture) };
  }
  let img: HTMLImageElement;
  try {
    img = await cargarImagen(dataUrl);
  } catch {
    // La foto no se puede ni dibujar (un formato que el navegador no
    // decodifica): error con nombre, nunca una promesa que no vuelve.
    return { ok: false, configurado: true, error: "formato", pagina: null };
  }
  let lienzo: HTMLCanvasElement;
  try {
    lienzo = lienzoReducido(img);
  } catch {
    return { ok: false, configurado: true, error: "formato", pagina: null };
  }
  const mitades: [number, number][] = [
    [0, 0.56],
    [0.44, 1],
  ];
  // Las dos mitades a la vez: son independientes y en serie duplicaban
  // la espera de cada página. Cada mitad caída se reintenta una vez: la
  // noche del 2026-12-23 la pasarela cortaba llamadas a mitad de camino
  // y el reintento es lo que separa una página perdida de una lenta.
  const leerUna = async (mitad: 0 | 1, desde: number, hasta: number): Promise<MitadLeida> => {
    const llave = `${mitad}${dataUrl}`;
    const previa = leidas.get(llave);
    if (previa) {
      alProgreso?.({ mitad, fase: "lista" });
      return { configurado: true, lecturas: previa, error: null };
    }
    alProgreso?.({ mitad, fase: "empieza" });
    // Reintentar lo que ya agotó dos minutos solo los duplica, y sin lector
    // no hay a quién preguntar. Con el límite por minuto de Google, 1,5 s
    // chocaban otra vez contra el mismo límite.
    // Y una respuesta rota con la misma imagen vuelve a romperse.
    const rota = (r: RespuestaFuncion) => r.error === "json" || r.error === "vacia";
    const insistir = async (imagen: string, r: RespuestaFuncion): Promise<RespuestaFuncion> => {
      if (r.lectura || !r.configurado || r.error === "tardo" || rota(r)) return r;
      alProgreso?.({ mitad, fase: "reintenta" });
      await espera(r.error === "limite" ? 15_000 : 1500);
      return leerMitad(imagen);
    };
    const imagen = mitadBase64(lienzo, desde, hasta);
    let r = await insistir(imagen, await leerMitad(imagen));
    let lecturas = r.lectura ? [r.lectura] : null;
    // La mitad que vuelve rota se parte en dos trozos. El traslape (16 % de la página) es del alto de una
    // fila de la agenda, para que cada celda salga entera en alguno.
    if (rota(r)) {
      alProgreso?.({ mitad, fase: "divide" });
      const centro = (desde + hasta) / 2;
      const trozos = [mitadBase64(lienzo, desde, centro + 0.08), mitadBase64(lienzo, centro - 0.08, hasta)];
      const rs = await Promise.all(trozos.map(async (z) => insistir(z, await leerMitad(z))));
      const mala = rs.find((x) => !x.lectura);
      if (mala) r = mala;
      else lecturas = rs.map((x) => x.lectura!);
    }
    if (lecturas) leidas.set(llave, lecturas);
    alProgreso?.({ mitad, fase: "lista" });
    return { configurado: r.configurado, lecturas, error: lecturas ? null : r.error };
  };
  const resultados = await Promise.all(mitades.map(([desde, hasta], i) => leerUna(i as 0 | 1, desde, hasta)));
  let configurado = true;
  const partes: LecturaCruda[] = [];
  for (const r of resultados) {
    if (!r.configurado) configurado = false;
    if (r.lecturas) partes.push(...r.lecturas);
    else if (r.error) return { ok: false, configurado, error: r.error, pagina: null };
  }
  if (!configurado) return { ok: false, configurado: false, error: null, pagina: null };
  if (partes.length === 0) return { ok: false, configurado, error: "vacia", pagina: null };
  return { ok: true, configurado, error: null, pagina: unirLecturas(partes) };
}
