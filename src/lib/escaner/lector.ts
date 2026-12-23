/**
 * Escáner de cuadernos (1.9.0): el lector, del lado del cliente.
 * Cada foto se parte en dos mitades con traslape (arriba 0-56 %, abajo
 * 44-100 %) y cada mitad se lee por separado: la página mensual completa
 * revienta la salida del modelo (medido el 2026-12-23). Las mitades se unen
 * por día y el traslape se deduplica en unirLecturas.
 */
import { leerMitadEscaner } from "@/lib/server/escaner";
import { unirLecturas } from "./clave";
import type { LecturaCruda, PaginaLeida } from "./tipos";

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
    const r = await leerMitadEscaner({ data: { imagen, mime: "image/jpeg" } });
    if (!r.configurado) configurado = false;
    if (r.lectura) partes.push(r.lectura);
    else if (r.error) return { ok: false, configurado, error: r.error, pagina: null };
  }
  if (!configurado) return { ok: false, configurado: false, error: null, pagina: null };
  if (partes.length === 0) return { ok: false, configurado, error: "vacia", pagina: null };
  return { ok: true, configurado, error: null, pagina: unirLecturas(partes) };
}
