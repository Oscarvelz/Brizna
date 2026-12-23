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
 */
import { normalizarLecturaCruda, unirLecturas } from "./clave";
import type { LecturaCruda, PaginaLeida } from "./tipos";
import { supabase } from "@/spa/cloud";
import { SUPABASE_KEY, SUPABASE_URL } from "@/spa/config";

export interface ResultadoLecturaFoto {
  ok: boolean;
  configurado: boolean;
  error: string | null;
  pagina: PaginaLeida | null;
}

function cargarImagen(src: string): Promise<HTMLImageElement> {
  return new Promise((resolve, reject) => {
    const img = new Image();
    img.onload = () => resolve(img);
    img.onerror = reject;
    img.src = src;
  });
}

/** Recorta la mitad pedida y la devuelve como JPEG en base64 (sin el prefijo data:). */
async function mitadBase64(img: HTMLImageElement, desde: number, hasta: number): Promise<string> {
  const y0 = Math.floor(img.height * desde);
  const y1 = Math.floor(img.height * hasta);
  const canvas = document.createElement("canvas");
  canvas.width = img.width;
  canvas.height = y1 - y0;
  const ctx = canvas.getContext("2d");
  if (!ctx) throw new Error("sin-canvas");
  ctx.drawImage(img, 0, y0, img.width, y1 - y0, 0, 0, img.width, y1 - y0);
  const dataUrl = canvas.toDataURL("image/jpeg", 0.9);
  return dataUrl.slice(dataUrl.indexOf(",") + 1);
}

interface RespuestaFuncion {
  configurado: boolean;
  lectura: LecturaCruda | null;
  error: string | null;
}

/** Pide a la función de la casa que lea UNA mitad. La llave de Gemini no pasa por aquí. */
async function leerMitad(imagen: string): Promise<RespuestaFuncion> {
  let token = SUPABASE_KEY;
  try {
    const { data } = await supabase.auth.getSession();
    if (data.session?.access_token) token = data.session.access_token;
  } catch { /* sin sesión: va la llave publicable */ }
  let resp: Response;
  try {
    resp = await fetch(`${SUPABASE_URL}/functions/v1/escaner-leer`, {
      method: "POST",
      headers: {
        "Content-Type": "application/json",
        Authorization: `Bearer ${token}`,
        apikey: SUPABASE_KEY,
      },
      body: JSON.stringify({ imagen, mime: "image/jpeg" }),
    });
  } catch {
    // Sin red de verdad, el aparato lo sabe (onLine) y se dice sin-conexion.
    // Con red y la llamada muerta, lo que falta es la función: la pasarela
    // de Supabase responde su 404 sin cabeceras CORS y el navegador lo
    // bloquea como un fallo de red (medido en banco el 2026-12-23), así que
    // ese es el rostro honesto de «lector no configurado». Ya desplegada,
    // la función responde con CORS y este camino no se toca.
    if (typeof navigator !== "undefined" && navigator.onLine === false) {
      return { configurado: true, lectura: null, error: "sin-conexion" };
    }
    return { configurado: false, lectura: null, error: null };
  }
  // La función aún no desplegada: el lector no está configurado, sin vueltas.
  if (resp.status === 404) return { configurado: false, lectura: null, error: null };
  if (!resp.ok) return { configurado: true, lectura: null, error: `http-${resp.status}` };
  const out = (await resp.json().catch(() => null)) as
    | { configurado?: unknown; cruda?: unknown; error?: unknown }
    | null;
  if (!out) return { configurado: true, lectura: null, error: "json" };
  if (out.configurado !== true) return { configurado: false, lectura: null, error: null };
  if (typeof out.error === "string" && out.error) return { configurado: true, lectura: null, error: out.error };
  if (out.cruda == null) return { configurado: true, lectura: null, error: "vacia" };
  return { configurado: true, lectura: normalizarLecturaCruda(out.cruda), error: null };
}

export async function leerFotoEscaner(dataUrl: string): Promise<ResultadoLecturaFoto> {
  // Modo banco: el banco inyecta las lecturas medidas de las fotos reales y
  // el flujo entero se prueba sin tocar la API.
  const fixture = (window as unknown as { __escanerFixture?: LecturaCruda[] }).__escanerFixture;
  if (fixture && fixture.length > 0) {
    return { ok: true, configurado: true, error: null, pagina: unirLecturas(fixture) };
  }
  const img = await cargarImagen(dataUrl);
  const partes: LecturaCruda[] = [];
  let configurado = true;
  for (const [desde, hasta] of [
    [0, 0.56],
    [0.44, 1],
  ] as const) {
    const imagen = await mitadBase64(img, desde, hasta);
    const r = await leerMitad(imagen);
    if (!r.configurado) configurado = false;
    if (r.lectura) partes.push(r.lectura);
    else if (r.error) return { ok: false, configurado, error: r.error, pagina: null };
  }
  if (!configurado) return { ok: false, configurado: false, error: null, pagina: null };
  if (partes.length === 0) return { ok: false, configurado, error: "vacia", pagina: null };
  return { ok: true, configurado, error: null, pagina: unirLecturas(partes) };
}
