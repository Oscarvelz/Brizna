/**
 * Escáner de cuadernos (1.9.0): el lector, del lado del servidor.
 * La llave de la API vive SOLO en el entorno del servidor (GEMINI_API_KEY);
 * nunca entra en el paquete del cliente ni en la app. Sin llave configurada
 * la función lo dice (configurado: false) y la pantalla lo muestra tal cual:
 * cero lecturas falsas.
 * La lectura va por MITADES de página: medido el 2026-12-23 sobre las fotos
 * reales, la página mensual completa revienta la salida del modelo (texto
 * truncado, JSON roto); cada mitad vuelve entera.
 */
import { createServerFn } from "@tanstack/react-start";
import { z } from "zod";
import { authMiddleware } from "@/lib/auth/middleware";
import { env } from "@/lib/env.server";
import { parseMesAnio } from "@/lib/escaner/clave";
import type { LecturaCruda } from "@/lib/escaner/tipos";

const PROMPT_MITAD = `This photo shows PART of a printed MONTHLY planner page filled with dense handwriting in blue ink. Each day cell holds short entries in the gardener's own shorthand: a client name, counts, the marks "pg" or "NP", amounts written as arithmetic strings (like 90+60+2x30=210), circled letters, and short notes.
Read the printed month and year if they are visible in this part.
Transcribe EVERY day cell that has handwriting, in calendar order. For each cell return the day number and each entry exactly as written, one string per entry, preserving the shorthand, the numbers and the marks as written. Do not interpret, expand or correct anything.
If an entry is CROSSED OUT with a line through it, set its tachada to true.
If a word or number is not clearly readable, write your best reading and set that entry's duda to true.
Return ONLY a JSON object, no prose:
{"mes":"month and year as printed, or null","celdas":[{"dia":3,"entradas":[{"texto":"...","duda":false,"tachada":false}]}],"margenes":[{"texto":"...","duda":false,"tachada":false}]}
Margenes are handwritten notes outside the day cells.`;

interface RespuestaLector {
  configurado: boolean;
  lectura: LecturaCruda | null;
  error: string | null;
}

export const leerMitadEscaner = createServerFn({ method: "POST" })
  .middleware([authMiddleware])
  .validator((data: unknown) =>
    z
      .object({
        imagen: z.string().min(100).max(4_000_000),
        mime: z.enum(["image/jpeg", "image/png"]).default("image/jpeg"),
      })
      .parse(data),
  )
  .handler(async ({ data }): Promise<RespuestaLector> => {
    const key = env("GEMINI_API_KEY");
    if (!key) return { configurado: false, lectura: null, error: null };
    const modelo = env("ESCANER_MODELO") ?? "gemini-3-flash-preview";
    const body = {
      contents: [
        {
          parts: [
            { text: PROMPT_MITAD },
            { inline_data: { mime_type: data.mime, data: data.imagen } },
          ],
        },
      ],
      generationConfig: { temperature: 0, responseMimeType: "application/json", maxOutputTokens: 32768 },
    };
    let resp: Response;
    try {
      resp = await fetch(`https://generativelanguage.googleapis.com/v1beta/models/${modelo}:generateContent`, {
        method: "POST",
        headers: { "Content-Type": "application/json", "x-goog-api-key": key },
        body: JSON.stringify(body),
      });
    } catch {
      return { configurado: true, lectura: null, error: "sin-conexion" };
    }
    if (resp.status === 429) return { configurado: true, lectura: null, error: "limite" };
    if (!resp.ok) return { configurado: true, lectura: null, error: `http-${resp.status}` };
    const out = (await resp.json()) as {
      candidates?: { content?: { parts?: { text?: string }[] } }[];
    };
    const texto = out.candidates?.[0]?.content?.parts?.[0]?.text;
    if (!texto) return { configurado: true, lectura: null, error: "vacia" };
    let cruda: { mes?: string | null; celdas?: unknown; margenes?: unknown };
    try {
      cruda = JSON.parse(texto) as typeof cruda;
    } catch {
      return { configurado: true, lectura: null, error: "json" };
    }
    const { mes, anio } = parseMesAnio(typeof cruda.mes === "string" ? cruda.mes : null);
    const celdas = Array.isArray(cruda.celdas) ? cruda.celdas : [];
    const margenes = Array.isArray(cruda.margenes) ? cruda.margenes : [];
    const normEntrada = (e: unknown): { texto: string; duda: boolean; tachada: boolean } => {
      const o = (e ?? {}) as { texto?: unknown; duda?: unknown; tachada?: unknown };
      return {
        texto: typeof o.texto === "string" ? o.texto : "",
        duda: o.duda === true,
        tachada: o.tachada === true,
      };
    };
    const lectura: LecturaCruda = {
      mes,
      anio,
      celdas: celdas
        .map((c) => {
          const o = (c ?? {}) as { dia?: unknown; entradas?: unknown };
          return {
            dia: typeof o.dia === "number" ? o.dia : Number(o.dia) || 0,
            entradas: Array.isArray(o.entradas) ? o.entradas.map(normEntrada).filter((x) => x.texto) : [],
          };
        })
        .filter((c) => c.dia >= 1 && c.dia <= 31),
      margenes: margenes.map(normEntrada).filter((x) => x.texto),
    };
    return { configurado: true, lectura, error: null };
  });
