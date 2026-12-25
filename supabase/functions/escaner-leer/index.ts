// Escáner de cuadernos de Brizna: la mitad de página se lee aquí, en el
// servidor de la casa (Supabase Edge Function), nunca en la app.
// La llave de Gemini vive SOLO como secreto de esta función
// (GEMINI_API_KEY); no está en la app, ni en el repo, ni sale en ninguna
// respuesta. Sin secreto configurado la función lo dice
// (configurado: false) y la app lo muestra tal cual: cero lecturas falsas.
// La lectura va por MITADES de página: medido el 2026-12-23 sobre las
// fotos reales, la página mensual completa revienta la salida del modelo
// (texto truncado, JSON roto); cada mitad vuelve entera.
// Despliegue: función «escaner-leer» en el proyecto Supabase compartido,
// con verificación JWT activa (la app llama con su sesión o con la llave
// publicable del proyecto) y el secreto GEMINI_API_KEY puesto a mano.

const PROMPT_MITAD = `This photo shows PART of a printed MONTHLY planner page filled with dense handwriting in blue ink. Each day cell holds short entries in the gardener's own shorthand: a client name, counts, the marks "pg" or "NP", amounts written as arithmetic strings (like 90+60+2x30=210), circled letters, and short notes.
Read the printed month and year if they are visible in this part.
Transcribe EVERY day cell that has handwriting, in calendar order. For each cell return the day number and each entry exactly as written, one string per entry, preserving the shorthand, the numbers and the marks as written. Do not interpret, expand or correct anything.
If an entry is CROSSED OUT with a line through it, set its tachada to true.
If a word or number is not clearly readable, write your best reading and set that entry's duda to true.
Return ONLY a JSON object, no prose:
{"mes":"month and year as printed, or null","celdas":[{"dia":3,"entradas":[{"texto":"...","duda":false,"tachada":false}]}],"margenes":[{"texto":"...","duda":false,"tachada":false}]}
Margenes are handwritten notes outside the day cells.`;

const CORS = {
  "Access-Control-Allow-Origin": "*",
  "Access-Control-Allow-Headers": "authorization, apikey, content-type",
  "Access-Control-Allow-Methods": "POST, OPTIONS",
};

/** Edición de esta función: la app la usa para saber si habla con una vieja. */
const EDICION = 2;

function json(body: Record<string, unknown>, status = 200): Response {
  return new Response(JSON.stringify({ ...body, edicion: EDICION }), {
    status,
    headers: { ...CORS, "Content-Type": "application/json" },
  });
}

Deno.serve(async (req: Request): Promise<Response> => {
  if (req.method === "OPTIONS") return new Response("ok", { headers: CORS });
  if (req.method !== "POST") return json({ configurado: false, cruda: null, error: "metodo" }, 405);

  const key = Deno.env.get("GEMINI_API_KEY")?.trim();
  if (!key) return json({ configurado: false, cruda: null, error: null });

  let imagen: unknown;
  let mime: unknown;
  try {
    const body = (await req.json()) as { imagen?: unknown; mime?: unknown };
    imagen = body.imagen;
    mime = body.mime;
  } catch {
    return json({ configurado: true, cruda: null, error: "json" }, 400);
  }
  if (typeof imagen !== "string" || imagen.length < 100 || imagen.length > 4_000_000) {
    return json({ configurado: true, cruda: null, error: "imagen" }, 400);
  }
  const mimeOk = mime === "image/png" ? "image/png" : "image/jpeg";
  const modelo = Deno.env.get("ESCANER_MODELO")?.trim() || "gemini-3-flash-preview";

  // Transcribir no es razonar: sin este ajuste Gemini 3 Flash piensa al
  // nivel MÁXIMO en cada mitad, y ese es el grueso de la espera. Se cambia
  // sin tocar código con el secreto ESCANER_PENSAR (MINIMAL, LOW, MEDIUM, HIGH).
  const pensar = Deno.env.get("ESCANER_PENSAR")?.trim().toUpperCase() || "LOW";
  // Solo la familia 3 acepta niveles; las anteriores responden con un error.
  // Y con la familia 3 no se toca la temperatura: Google avisa de que por
  // debajo de 1 puede entrar en bucle. Con temperatura 0, las páginas llenas
  // de Oscar volvían tras un minuto con el JSON roto (2026-12-25).
  const ajuste = modelo.startsWith("gemini-3") ? { thinkingConfig: { thinkingLevel: pensar } } : { temperature: 0 };
  const inicio = Date.now();

  let resp: Response;
  try {
    resp = await fetch(`https://generativelanguage.googleapis.com/v1beta/models/${modelo}:generateContent`, {
      method: "POST",
      headers: { "Content-Type": "application/json", "x-goog-api-key": key },
      body: JSON.stringify({
        contents: [{ parts: [{ text: PROMPT_MITAD }, { inline_data: { mime_type: mimeOk, data: imagen } }] }],
        generationConfig: { responseMimeType: "application/json", maxOutputTokens: 32768, ...ajuste },
      }),
      signal: AbortSignal.timeout(110_000),
    });
  } catch (e) {
    const tardo = (e as { name?: string }).name === "TimeoutError";
    return json({ configurado: true, cruda: null, error: tardo ? "tardo" : "sin-conexion" });
  }
  if (resp.status === 429) return json({ configurado: true, cruda: null, error: "limite" });
  if (!resp.ok) {
    console.error("gemini", modelo, resp.status, (await resp.text().catch(() => "")).slice(0, 300));
    return json({ configurado: true, cruda: null, error: `http-${resp.status}` });
  }

  let out: {
    candidates?: { finishReason?: string; content?: { parts?: { text?: string; thought?: boolean }[] } }[];
    usageMetadata?: { thoughtsTokenCount?: number; candidatesTokenCount?: number };
  };
  try {
    out = await resp.json();
  } catch {
    return json({ configurado: true, cruda: null, error: "sin-conexion" });
  }
  const cand = out.candidates?.[0];
  // Solo medidas, nunca lo que dice el cuaderno.
  console.log("lectura", modelo, pensar, `${Date.now() - inicio}ms`, "piensa", out.usageMetadata?.thoughtsTokenCount ?? 0, "escribe", out.usageMetadata?.candidatesTokenCount ?? 0, cand?.finishReason ?? "");
  const texto = cand?.content?.parts?.filter((p) => !p.thought).map((p) => p.text ?? "").join("");
  if (!texto) return json({ configurado: true, cruda: null, error: "vacia" });
  try {
    const cruda = JSON.parse(texto) as unknown;
    return json({ configurado: true, cruda, error: null });
  } catch {
    return json({ configurado: true, cruda: null, error: "json" });
  }
});
