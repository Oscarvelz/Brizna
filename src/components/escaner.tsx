/**
 * Escáner de cuadernos (1.9.0): la puerta vive en la pantalla de añadir
 * cliente, sin puertas nuevas. El flujo: modo del lote → fotos por lote
 * (hasta 12, visibles mientras se sigue fotografiando) → lectura por
 * mitades → cola de revisión con la duda primero → asentamiento solo de lo
 * aceptado. Nada se asienta en silencio: cada fila se acepta o se descarta.
 */
import { useMutation, useQuery, useQueryClient } from "@tanstack/react-query";
import { useEffect, useMemo, useRef, useState } from "react";
import { createPortal } from "react-dom";
import { BookOpen, Camera, Check, FileText, ImagePlus, Loader2, ScanLine, Trash2, X } from "lucide-react";
import pdfWorkerUrl from "pdfjs-dist/build/pdf.worker.min.mjs?url";
import { toast } from "sonner";
import { Button } from "@/components/ui/button";
import { CamaraEscaner } from "@/components/escaner-camara";
import { invalidateLawn } from "@/components/job-card";
import { useTx } from "@/lib/i18n";
import { parseEntrada } from "@/lib/escaner/clave";
import { LIMITE_CONVERSION_MS, calentarHeic, conLimite, decodeHeic, decodeTiff, sniffBlob } from "@/lib/escaner/formatos";
import { dimensionDestino } from "@/lib/escaner/imagen";
import { esLectorViejo, leerFotoEscaner, olvidarLecturas } from "@/lib/escaner/lector";
import { construirFilas, ordenRevision, planAsentamiento, precioDelLote } from "@/lib/escaner/revision";
import type { FilaRevision, ModoLote, PaginaLeida } from "@/lib/escaner/tipos";
import { createClientsBulk, createPadPage, listClients, recordPayment, savePad } from "@/lib/server/lawn";
import { todayISO } from "@/lib/dates";
import { money } from "@/lib/format";
import { cn } from "@/lib/utils";

type Paso = "modo" | "fotos" | "leyendo" | "revision" | "cerrado";

const MAX_FOTOS = 12;

/** El límite de cada conversión, con su override de banco. */
function limiteConversion(): number {
  return (window as unknown as { __escanerConversionMs?: number }).__escanerConversionMs ?? LIMITE_CONVERSION_MS;
}

/** Dibuja una foto ya abierta como JPEG reducido al techo del lector. */
function grabarReducida(img: CanvasImageSource, w: number, h: number): string | null {
  const { ancho, alto } = dimensionDestino(w, h);
  const c = document.createElement("canvas");
  c.width = ancho;
  c.height = alto;
  const ctx = c.getContext("2d");
  if (!ctx) return null;
  ctx.imageSmoothingQuality = "high";
  ctx.drawImage(img, 0, 0, ancho, alto);
  return c.toDataURL("image/jpeg", 0.85);
}

/** Convierte un HEIC en el aparato; lanza si no se puede leer o si tarda demasiado. */
async function heicReducida(file: Blob): Promise<string | null> {
  const bmp = await conLimite(decodeHeic(file), limiteConversion());
  try {
    return grabarReducida(bmp, bmp.width, bmp.height);
  } finally {
    bmp.close();
  }
}

/** Abre un blob como foto y lo regraba como JPEG reducido al techo del
 * lector; null si este navegador no lo puede ni dibujar. */
async function decodificar(work: Blob): Promise<string | null> {
  return new Promise<string | null>((resolve) => {
    let obj: string;
    try {
      obj = URL.createObjectURL(work);
    } catch {
      resolve(null);
      return;
    }
    const img = new Image();
    img.onload = () => {
      URL.revokeObjectURL(obj);
      try {
        resolve(grabarReducida(img, img.naturalWidth || img.width, img.naturalHeight || img.height));
      } catch {
        resolve(null);
      }
    };
    img.onerror = () => {
      URL.revokeObjectURL(obj);
      resolve(null);
    };
    img.src = obj;
  });
}

/** Lo que el archivo declara ser, por su tipo o su nombre, cuando el
 * olfato no alcanza: para que el aviso nombre algo verdadero. */
function nombreDeclarado(file: File): string | null {
  const t = (file.type || "").toLowerCase();
  const n = (file.name || "").toLowerCase();
  if (t.includes("heic") || t.includes("heif") || n.endsWith(".heic") || n.endsWith(".heif")) return "HEIC";
  if (t.includes("tiff") || n.endsWith(".tif") || n.endsWith(".tiff")) return "TIFF";
  return null;
}

/**
 * Toda foto de galería entra al lote por aquí. Primero se huele su
 * formato: el que el navegador no abre (HEIC del teléfono, TIFF) se
 * convierte en el aparato con los decodificadores de la casa, el
 * mecanismo de Faro para sus recibos. Antes se prueba el archivo tal
 * cual: donde el navegador ya abre HEIC (Safari) es inmediato, y donde
 * no, falla al instante.
 * Lo que el olfato no nombra y el navegador tampoco abre se intenta
 * convertir igual, HEIC y luego TIFF, antes de rendirse: en la 1.9.05
 * dos fotos del teléfono de Oscar cayeron en el aviso genérico porque
 * el olfato no las clasificó, y la puerta se rindió sin intentarlo.
 * La que ni aun así se abre NO entra, y su formato vuelve nombrado
 * («HEIC», «TIFF») para que el aviso lo diga: en la 1.9.03 esta puerta
 * rechazó sin convertir las cuatro fotos del teléfono de Oscar.
 */
async function fotoNormalizada(file: File): Promise<{ url: string | null; formato: string | null }> {
  const fmt = await sniffBlob(file).catch(() => "unknown" as const);
  if (fmt === "heic" || fmt === "tiff") {
    const formato = fmt === "heic" ? "HEIC" : "TIFF";
    let url = await decodificar(file);
    try {
      if (!url) url = fmt === "heic" ? await heicReducida(file) : await decodificar(await conLimite(decodeTiff(file), limiteConversion()));
    } catch { /* sin conversión: el aviso nombra el formato */ }
    return { url, formato: url ? null : formato };
  }
  const directa = await decodificar(file);
  if (directa) return { url: directa, formato: null };
  for (const intento of ["heic", "tiff"] as const) {
    try {
      const url = intento === "heic" ? await heicReducida(file) : await decodificar(await conLimite(decodeTiff(file), 20_000));
      if (url) return { url, formato: null };
    } catch { /* al siguiente intento */ }
  }
  return { url: null, formato: nombreDeclarado(file) };
}

export function EscanerCuaderno({ open, onClose }: { open: boolean; onClose: () => void }) {
  const tx = useTx();
  const qc = useQueryClient();
  const [paso, setPaso] = useState<Paso>("modo");
  const [modo, setModo] = useState<ModoLote>("establecidos");
  const [fotos, setFotos] = useState<string[]>([]);
  const [progreso, setProgreso] = useState(0);
  const [errorLectura, setErrorLectura] = useState<string | null>(null);
  const [filas, setFilas] = useState<FilaRevision[]>([]);
  const [resumen, setResumen] = useState<string | null>(null);
  const [pdfCargando, setPdfCargando] = useState(false);
  const [convirtiendo, setConvirtiendo] = useState<{ van: number; de: number } | null>(null);
  const [detalleLectura, setDetalleLectura] = useState<string | null>(null);
  const [segundos, setSegundos] = useState(0);
  const [mitadesListas, setMitadesListas] = useState(0);
  /** La última lectura incompleta: sus fotos y, en el mismo orden, sus páginas (null la que no se pudo). */
  const [parcial, setParcial] = useState<{ fotos: string[]; paginas: (PaginaLeida | null)[] } | null>(null);
  /** Fotos que quedan por leer cuando se revisa solo una parte del lote. */
  const [faltan, setFaltan] = useState<string[]>([]);

  // El reloj de la lectura: mientras el paso es «leyendo», los segundos
  // corren a la vista. Una pantalla que cuenta no parece congelada.
  useEffect(() => {
    if (paso !== "leyendo") return;
    setSegundos(0);
    const t = setInterval(() => setSegundos((s) => s + 1), 1000);
    return () => clearInterval(t);
  }, [paso]);
  const fileRef = useRef<HTMLInputElement>(null);
  const pdfRef = useRef<HTMLInputElement>(null);

  const clientesQ = useQuery({
    queryKey: ["clients"],
    queryFn: () => listClients(),
    enabled: open,
  });
  const libro = useMemo(
    () => (clientesQ.data ?? []).map((c) => ({ id: c.id, name: c.name, price: c.pricePerCut })),
    [clientesQ.data],
  );
  const [camara, setCamara] = useState(false);
  const [viendo, setViendo] = useState<number | null>(null);

  // TODOS los hooks van antes del corte `if (!open)`: un hook tras el corte
  // corre solo al abrir y React lo cuenta como hook de más (error #310,
  // cazado en el banco de la 1.9.00).
  const asentarMut = useMutation({
    mutationFn: async (filasActuales: FilaRevision[]) => {
      const plan = planAsentamiento(filasActuales);
      let nuevos = 0;
      let pagos = 0;
      const notas: string[] = [];
      const contactos: {
        name: string;
        pricePerCut: number;
        cutsPerMonth: number;
        weekday?: number;
        startDate?: string;
        openingBalance: number;
      }[] = [];
      for (const item of plan) {
        if (item.tipo === "cliente-nuevo") {
          const precio = precioDelLote(item.filas, item.nombre);
          const primera = item.filas.find((f) => f.fecha)?.fecha ?? undefined;
          const deuda = item.filas
            .filter((f) => f.entrada.marca === "np" && f.entrada.importe)
            .reduce((a, f) => a + (f.entrada.importe ?? 0), 0);
          contactos.push({
            name: item.nombre,
            pricePerCut: precio ?? item.filas.find((f) => f.entrada.importe)?.entrada.importe ?? 30,
            cutsPerMonth: 2,
            weekday: primera ? new Date(`${primera}T12:00:00`).getDay() : undefined,
            startDate: primera,
            openingBalance: deuda,
          });
          nuevos++;
        } else if (item.tipo === "pago") {
          await recordPayment({
            data: { clientId: item.clientId, kind: "paid", amount: item.amount, note: `${tx("Escáner", "Scanner")}: ${item.fila.entrada.texto}` },
          });
          pagos++;
        } else {
          const quien = item.fila.clienteNombre ?? item.fila.entrada.nombre ?? tx("Sin nombre", "No name");
          notas.push(`${item.fila.fecha ?? ""} · ${quien}: ${item.fila.entrada.texto}`);
        }
      }
      for (let i = 0; i < contactos.length; i += 40) {
        await createClientsBulk({ data: { contacts: contactos.slice(i, i + 40) } });
      }
      if (notas.length) {
        const pagina = await createPadPage({ data: { title: `${tx("Escáner", "Scanner")} · ${todayISO()}` } });
        const html = notas.map((n) => `<p>${n.replace(/</g, "&lt;")}</p>`).join("");
        await savePad({ data: { pageId: pagina.id, html } });
      }
      return { nuevos, pagos, notas: notas.length };
    },
    onSuccess: async (r) => {
      await invalidateLawn(qc);
      setResumen(
        tx(
          `${r.nuevos} clientes nuevos · ${r.pagos} pagos · ${r.notas} notas en la libreta`,
          `${r.nuevos} new clients · ${r.pagos} payments · ${r.notas} notes in the notebook`,
        ),
      );
      setPaso("cerrado");
    },
    onError: () => toast.error(tx("No se pudo asentar el lote", "Could not settle the batch")),
  });

  if (!open) return null;

  const cerrar = () => {
    setPaso("modo");
    olvidarLecturas();
    setFaltan([]);
    setFotos([]);
    setFilas([]);
    setErrorLectura(null);
    setResumen(null);
    setCamara(false);
    setViendo(null);
    onClose();
  };

  const agregarFotos = async (files: FileList | null) => {
    if (!files) return;
    const lista = Array.from(files);
    let rechazadas = 0;
    let formatoRechazado: string | null = null;
    // La conversión se ve mientras corre y cada foto entra al terminar
    // la suya: en la 1.9.04 el lote solo se pintaba al final del bucle
    // entero, sin ningún aviso, y en el teléfono de Oscar la pantalla
    // parecía muerta («no pasa absolutamente nada»).
    setConvirtiendo({ van: 0, de: lista.length });
    let van = 0;
    for (const f of lista) {
      if (fotos.length + van >= MAX_FOTOS) break;
      // Ningún fallo de una foto puede matar el bucle en silencio: lo
      // que lance se cuenta como su rechazo y el resto sigue.
      const n = await fotoNormalizada(f).catch(() => ({ url: null, formato: null }));
      if (n.url) {
        van++;
        setFotos((prev) => [...prev, n.url!].slice(0, MAX_FOTOS));
      } else {
        rechazadas++;
        if (n.formato) formatoRechazado = n.formato;
      }
      setConvirtiendo({ van: van + rechazadas, de: lista.length });
    }
    setConvirtiendo(null);
    if (rechazadas > 0) {
      toast.error(
        formatoRechazado
          ? tx(
              rechazadas === 1
                ? `Una foto en formato ${formatoRechazado} no se pudo abrir ni convertir y no entró al lote.`
                : `${rechazadas} fotos en formato ${formatoRechazado} no se pudieron abrir ni convertir y no entraron al lote.`,
              rechazadas === 1
                ? `One photo in ${formatoRechazado} format could not be opened or converted and did not enter the batch.`
                : `${rechazadas} photos in ${formatoRechazado} format could not be opened or converted and did not enter the batch.`,
            )
          : tx(
              rechazadas === 1
                ? "Una foto no se pudo leer en este formato y no entró al lote."
                : `${rechazadas} fotos no se pudieron leer en este formato y no entraron al lote.`,
              rechazadas === 1
                ? "One photo could not be read in this format and did not enter the batch."
                : `${rechazadas} photos could not be read in this format and did not enter the batch.`,
            ),
      );
    }
  };

  // Tercera puerta (orden de Oscar, 1.9.02): el cuaderno digital llega
  // como PDF desde Archivos. Cada página del PDF se dibuja como una foto
  // del lote y entra en la misma lectura por mitades; el motor de PDF se
  // carga solo cuando alguien trae uno (import dinámico).
  const agregarPdf = async (file: File | undefined) => {
    if (!file) return;
    const huecos = MAX_FOTOS - fotos.length;
    if (huecos <= 0) return;
    setPdfCargando(true);
    try {
      const pdfjs = await import("pdfjs-dist");
      pdfjs.GlobalWorkerOptions.workerSrc = pdfWorkerUrl;
      const pdf = await pdfjs.getDocument({ data: new Uint8Array(await file.arrayBuffer()) }).promise;
      const entran = Math.min(pdf.numPages, huecos);
      const nuevas: string[] = [];
      for (let i = 1; i <= entran; i++) {
        const page = await pdf.getPage(i);
        const viewport = page.getViewport({ scale: 2 });
        const c = document.createElement("canvas");
        c.width = viewport.width;
        c.height = viewport.height;
        const ctx = c.getContext("2d");
        if (!ctx) continue;
        await page.render({ canvasContext: ctx, viewport }).promise;
        nuevas.push(c.toDataURL("image/jpeg", 0.85));
      }
      setFotos((prev) => [...prev, ...nuevas].slice(0, MAX_FOTOS));
      if (pdf.numPages > entran) {
        toast(tx(`El PDF tiene ${pdf.numPages} páginas; entraron las primeras ${entran} por el límite del lote.`, `The PDF has ${pdf.numPages} pages; the first ${entran} came in under the batch limit.`));
      }
    } catch {
      toast.error(tx("Ese PDF no se pudo abrir.", "That PDF could not be opened."));
    } finally {
      setPdfCargando(false);
    }
  };

  const revisar = (resultados: (PaginaLeida | null)[]) => {
    const paginas = resultados.filter((p): p is PaginaLeida => p !== null);
    setFaltan(fotos.filter((_, i) => !resultados[i]));
    setFilas(ordenRevision(construirFilas(paginas, libro, modo)));
    setPaso("revision");
  };

  // Ya asentada la parte leída, el lote se queda solo con lo que faltó.
  const seguirConLasQueFaltan = () => {
    setFotos(faltan);
    setFaltan([]);
    setFilas([]);
    setErrorLectura(null);
    setPaso("fotos");
  };

  // Con una foto añadida o quitada, lo leído ya no corresponde una a una.
  const paginasLeidas = parcial?.fotos === fotos ? parcial.paginas : [];
  const leidasYa = paginasLeidas.filter(Boolean).length;
  const fallidas = paginasLeidas.flatMap((p, i) => (p ? [] : [i + 1])).join(", ");

  const leer = async () => {
    setParcial(null);
    setPaso("leyendo");
    setErrorLectura(null);
    setProgreso(0);
    setMitadesListas(0);
    setDetalleLectura(null);
    try {
      // Dos fotos a la vez: la espera de un lote es la de su foto más
      // lenta por parejas, no la suma de todas (la palanca declarada en
      // la 1.9.04). Cada foto cuenta su paso en cuanto se asienta.
      const resultados: (PaginaLeida | null)[] = new Array(fotos.length).fill(null);
      let siguiente = 0;
      let hechas = 0;
      let noConfigurado = false;
      let primerError: string | null = null;
      const trabajador = async () => {
        while (siguiente < fotos.length) {
          const i = siguiente++;
          const r = await leerFotoEscaner(fotos[i], (e) => {
            const mitad = e.mitad === 0 ? tx("de arriba", "top") : tx("de abajo", "bottom");
            if (e.fase === "lista") setMitadesListas((c) => c + 1);
            else if (e.fase === "reintenta") setDetalleLectura(tx(`Reintentando la mitad ${mitad} de la foto ${i + 1}…`, `Retrying the ${mitad} half of photo ${i + 1}…`));
            else if (e.fase === "divide") setDetalleLectura(tx(`La mitad ${mitad} de la foto ${i + 1} viene muy llena: va en dos trozos…`, `The ${mitad} half of photo ${i + 1} is very full: reading it in two pieces…`));
            else setDetalleLectura(tx(`Leyendo la mitad ${mitad} de la foto ${i + 1}…`, `Reading the ${mitad} half of photo ${i + 1}…`));
          });
          hechas++;
          setProgreso(hechas);
          if (!r.configurado) noConfigurado = true;
          else if (!r.ok || !r.pagina) {
            if (!primerError) primerError = r.error ?? "vacia";
          } else resultados[i] = r.pagina;
        }
      };
      await Promise.all([trabajador(), trabajador()]);
      if (noConfigurado) {
        setErrorLectura("no-configurado");
        setPaso("fotos");
        return;
      }
      if (primerError) {
        setParcial({ fotos, paginas: resultados });
        setErrorLectura(primerError);
        setPaso("fotos");
        return;
      }
      revisar(resultados);
    } catch {
      // La red de la pantalla: ningún fallo de lectura deja el paso en
      // «leyendo» para siempre (el cuelgue de la 1.9.02 en el teléfono
      // de Oscar: sin límite de tiempo y sin esta red, no había salida).
      setErrorLectura("fallo");
      setPaso("fotos");
    }
  };

  const decidir = (id: string, decision: FilaRevision["decision"]) =>
    setFilas((prev) => prev.map((f) => (f.id === id ? { ...f, decision } : f)));

  const editarTexto = (id: string, texto: string) =>
    setFilas((prev) =>
      prev.map((f) => {
        if (f.id !== id) return f;
        const entrada = parseEntrada({ texto, duda: false, tachada: f.entrada.marca === "tachada" });
        return { ...f, entrada: { ...entrada, importeNota: f.entrada.importeNota } };
      }),
    );

  const aceptadas = filas.filter((f) => f.decision === "aceptada");
  const pendientes = filas.filter((f) => f.decision === "pendiente").length;

  // Portal al body, como los demás diálogos de la casa: dentro del host de
  // pestañas un ancestro con transform haría el fixed relativo a la ficha y
  // la página de atrás se transparentaría (cazado en el banco de la 1.9.00).
  return createPortal(
    <>
    <div
      className="fixed inset-0 z-[150] overflow-y-auto bg-bg"
      role="dialog"
      aria-modal="true"
      // La regla global de la casa capa todo [role=dialog] a 88dvh × 28rem
      // (pensada para hojas y tarjetas). Esta superficie es de pantalla
      // entera: se exime en línea, que manda sobre la hoja de estilos.
      style={{ maxHeight: "100dvh", maxWidth: "100%" }}
    >
      <div className="mx-auto w-full max-w-xl px-4 pb-10 pt-4">
        <div className="flex items-start justify-between gap-3">
          <div>
            <h2 className="font-display text-2xl font-semibold">{tx("Escanear cuaderno", "Scan notebook")}</h2>
            <p className="mt-1 flex items-center gap-1.5 text-sm text-muted">
              <ScanLine className="h-4 w-4 shrink-0" />
              {tx("Lee las páginas del cuaderno y propone. Tú aceptas fila por fila; nada se asienta solo.", "It reads the notebook pages and proposes. You accept row by row; nothing settles on its own.")}
            </p>
          </div>
          <button
            type="button"
            // Con la cámara abierta, la X vuelve al lote: cerrar todo se llevaría las fotos.
            onClick={camara ? () => setCamara(false) : cerrar}
            aria-label={tx("Cerrar", "Close")}
            className="rounded-full border border-border bg-surface p-2 text-foreground shadow-card"
          >
            <X className="h-5 w-5" />
          </button>
        </div>

        {paso === "modo" && (
          <div className="mt-6 space-y-3">
            <p className="text-sm font-medium">{tx("¿Qué traen estas páginas?", "What do these pages hold?")}</p>
            <button
              type="button"
              onClick={() => { setModo("establecidos"); setPaso("fotos"); }}
              className="w-full rounded-xl border border-border bg-surface px-4 py-3 text-left shadow-card"
            >
              <span className="font-display text-base font-semibold">{tx("Trabajo de clientes que ya tengo", "Work for clients I already have")}</span>
              <span className="mt-0.5 block text-[13px] leading-snug text-muted">{tx("Las páginas añaden visitas y pagos a fichas que ya existen. Si un nombre no está en el libro, se cuida como cliente nuevo.", "The pages add visits and payments to files that already exist. A name that is not in the book gets new-client care.")}</span>
            </button>
            <button
              type="button"
              onClick={() => { setModo("nuevos"); setPaso("fotos"); }}
              className="w-full rounded-xl border border-border bg-surface px-4 py-3 text-left shadow-card"
            >
              <span className="font-display text-base font-semibold">{tx("Clientes nuevos, empiezo el libro", "New clients, starting the book")}</span>
              <span className="mt-0.5 block text-[13px] leading-snug text-muted">{tx("Cada nombre es un cliente nuevo con su alta completa. Si un nombre ya está en el libro, se marca y no se duplica.", "Every name is a new client with a full sign-up. A name already in the book is flagged and never duplicated.")}</span>
            </button>
          </div>
        )}

        {paso === "fotos" && (
          <div className="mt-6">
            {errorLectura && (
              <div className="mb-3 rounded-xl border border-border bg-surface p-4 text-sm shadow-card">
                {errorLectura === "no-configurado"
                  ? tx("El lector todavía no está configurado. Las fotos se quedan aquí; nada se envió.", "The reader is not set up yet. The photos stay here; nothing was sent.")
                  : errorLectura === "limite"
                    ? tx("El lector alcanzó su límite por ahora. Espera un poco y vuelve a intentarlo.", "The reader hit its limit for now. Wait a bit and try again.")
                    : errorLectura === "tardo"
                      ? tx("La lectura tardó demasiado y se detuvo. Las fotos se quedan aquí; inténtalo de nuevo.", "The reading took too long and stopped. The photos stay here; try again.")
                      : errorLectura === "formato"
                        ? tx("Una foto del lote no se pudo leer en este formato. Quítala e inténtalo de nuevo.", "One photo in the batch could not be read in this format. Remove it and try again.")
                        : errorLectura === "corte" || errorLectura === "sin-conexion"
                          ? tx("Se cortó la conexión con el lector. Revisa el internet e inténtalo de nuevo.", "The connection to the reader dropped. Check your internet and try again.")
                          : tx(`El lector no pudo con una página (código: ${errorLectura}${esLectorViejo() ? ", lector sin actualizar" : ""}). Inténtalo de nuevo.`, `The reader could not handle a page (code: ${errorLectura}${esLectorViejo() ? ", outdated reader" : ""}). Try again.`)}
                {errorLectura !== "no-configurado" && leidasYa > 0 && (
                  <>
                    <span className="mt-1 block">
                      {tx(`${leidasYa} de ${fotos.length} fotos ya están leídas. Falta: foto ${fallidas}.`, `${leidasYa} of ${fotos.length} photos are already read. Missing: photo ${fallidas}.`)}
                    </span>
                    <Button className="mt-3 w-full" onClick={() => revisar(paginasLeidas)}>
                      {tx(leidasYa === 1 ? "Revisar la que ya se leyó" : `Revisar las ${leidasYa} que ya se leyeron`, leidasYa === 1 ? "Review the one already read" : `Review the ${leidasYa} already read`)}
                    </Button>
                  </>
                )}
              </div>
            )}
            {camara ? (
              // Cámara propia de la app (orden de Oscar, 1.9.02; motor de Faro desde la 1.9.07).
              <CamaraEscaner
                fotos={fotos}
                max={MAX_FOTOS}
                onFoto={(url) => setFotos((prev) => [...prev, url].slice(0, MAX_FOTOS))}
                onQuitar={(i) => setFotos((prev) => prev.filter((_, j) => j !== i))}
                onSalir={() => setCamara(false)}
                onGaleria={() => { setCamara(false); calentarHeic(); fileRef.current?.click(); }}
              />
            ) : (
              <>
                <div className="flex items-center justify-between">
                  <p className="text-sm font-medium">{tx("Fotos del lote", "Batch photos")}</p>
                  <p className="text-sm text-muted">{fotos.length} / {MAX_FOTOS}</p>
                </div>
                <div className="mt-3 grid grid-cols-3 gap-2">
                  <button
                    type="button"
                    onClick={() => setCamara(true)}
                    disabled={!!convirtiendo}
                    className="flex flex-col items-center gap-1 rounded-xl border border-border bg-surface px-2 py-3 shadow-card disabled:opacity-50"
                  >
                    <Camera className="h-5 w-5" />
                    <span className="text-sm font-semibold">{tx("Cámara", "Camera")}</span>
                  </button>
                  <button
                    type="button"
                    onClick={() => { calentarHeic(); fileRef.current?.click(); }}
                    disabled={!!convirtiendo}
                    className="flex flex-col items-center gap-1 rounded-xl border border-border bg-surface px-2 py-3 shadow-card disabled:opacity-50"
                  >
                    <ImagePlus className="h-5 w-5" />
                    <span className="text-sm font-semibold">{tx("Galería", "Gallery")}</span>
                  </button>
                  <button
                    type="button"
                    onClick={() => pdfRef.current?.click()}
                    disabled={pdfCargando || !!convirtiendo}
                    className="flex flex-col items-center gap-1 rounded-xl border border-border bg-surface px-2 py-3 shadow-card disabled:opacity-50"
                  >
                    <FileText className="h-5 w-5" />
                    <span className="text-sm font-semibold">{pdfCargando ? tx("Abriendo…", "Opening…") : tx("PDF", "PDF")}</span>
                  </button>
                </div>
                {convirtiendo && (
                  <p className="mt-3 flex items-center gap-1.5 text-sm text-muted">
                    <Loader2 className="h-4 w-4 shrink-0 animate-spin" />
                    {tx(
                      `Convirtiendo tus fotos… (${convirtiendo.van} de ${convirtiendo.de})`,
                      `Converting your photos… (${convirtiendo.van} of ${convirtiendo.de})`,
                    )}
                  </p>
                )}
                {fotos.length > 0 && (
                  <div className="mt-3 grid grid-cols-3 gap-2">
                    {fotos.map((f, i) => (
                      <div key={i} className="relative overflow-hidden rounded-lg border border-border">
                        <button
                          type="button"
                          onClick={() => setViendo(i)}
                          aria-label={tx(`Ver la página ${i + 1} en grande`, `See page ${i + 1} large`)}
                          className="block h-28 w-full"
                        >
                          <img src={f} alt={`${tx("Página", "Page")} ${i + 1}`} className="h-28 w-full object-cover" />
                        </button>
                        <span className="absolute left-1 top-1 rounded bg-black/60 px-1.5 text-xs font-semibold text-white">{i + 1}</span>
                        <button
                          type="button"
                          aria-label={tx("Quitar esta foto", "Remove this photo")}
                          onClick={() => setFotos((prev) => prev.filter((_, j) => j !== i))}
                          className="absolute right-1 top-1 rounded-full bg-black/60 p-1 text-white"
                        >
                          <X className="h-3.5 w-3.5" />
                        </button>
                      </div>
                    ))}
                  </div>
                )}
                <p className="mt-3 flex items-center gap-1.5 text-sm text-muted">
                  <BookOpen className="h-4 w-4 shrink-0" />
                  {tx(`Las páginas en orden, hasta ${MAX_FOTOS} por lote. Toca una foto para verla en grande.`, `Pages in order, up to ${MAX_FOTOS} per batch. Tap a photo to see it large.`)}
                </p>
                <div className="mt-5 flex gap-2">
                  <Button variant="outline" onClick={() => setPaso("modo")}>{tx("Atrás", "Back")}</Button>
                  <Button className="flex-1" disabled={fotos.length === 0 || !!convirtiendo} onClick={() => void leer()}>
                    {errorLectura && leidasYa > 0 ? tx("Leer lo que falta", "Read the rest") : tx("Leer páginas", "Read pages")}
                  </Button>
                </div>
              </>
            )}
            <input
              ref={fileRef}
              type="file"
              accept="image/*"
              multiple
              className="hidden"
              onChange={(ev) => { void agregarFotos(ev.target.files); ev.target.value = ""; }}
            />
            <input
              ref={pdfRef}
              type="file"
              accept="application/pdf"
              className="hidden"
              onChange={(ev) => { void agregarPdf(ev.target.files?.[0]); ev.target.value = ""; }}
            />
          </div>
        )}

        {paso === "leyendo" && (
          <div className="mt-10 text-center">
            <ScanLine className="mx-auto h-10 w-10 animate-pulse" />
            <p className="mt-3 font-display text-lg font-semibold">
              {tx("Leyendo tus páginas…", "Reading your pages…")}
            </p>
            <p className="mt-2 text-sm text-muted">
              {tx(
                `${progreso} de ${fotos.length} fotos · ${mitadesListas} de ${fotos.length * 2} mitades · van ${Math.floor(segundos / 60)}:${String(segundos % 60).padStart(2, "0")}`,
                `${progreso} of ${fotos.length} photos · ${mitadesListas} of ${fotos.length * 2} halves · ${Math.floor(segundos / 60)}:${String(segundos % 60).padStart(2, "0")} in`,
              )}
            </p>
            <div className="mt-3 flex items-center justify-center gap-1.5" aria-hidden>
              {Array.from({ length: fotos.length * 2 }).map((_, i) => (
                <span key={i} className={`h-2 w-2 rounded-full ${i < mitadesListas ? "bg-primary" : "bg-border"}`} />
              ))}
            </div>
            {detalleLectura && <p className="mt-3 text-sm text-muted">{detalleLectura}</p>}
            <p className="mt-1 text-sm text-muted">{tx("Cada página se lee por mitades para no perder ninguna celda.", "Each page is read in halves so no day cell is lost.")}</p>
          </div>
        )}

        {paso === "revision" && (
          <div className="mt-6">
            <p className="text-sm text-muted">
              {tx(`${filas.length} entradas leídas · ${pendientes} por revisar · la duda va primero`, `${filas.length} entries read · ${pendientes} to review · doubts come first`)}
            </p>
            <div className="mt-3 space-y-2">
              {filas.map((f) => (
                <div
                  key={f.id}
                  className={cn(
                    "rounded-xl border bg-surface p-3 shadow-card",
                    f.decision === "aceptada" && "border-emerald-600/50",
                    f.decision === "descartada" && "opacity-50",
                    f.decision === "pendiente" && "border-border",
                  )}
                >
                  <div className="flex items-center gap-2 text-xs text-muted">
                    <span>{f.fecha ?? `${tx("Día", "Day")} ${f.dia}`}</span>
                    {f.entrada.marca === "tachada" && <span className="rounded bg-red-600/15 px-1.5 py-0.5 font-semibold text-red-700">{tx("Tachada", "Crossed out")}</span>}
                    {f.entrada.marca === "np" && <span className="rounded bg-amber-500/15 px-1.5 py-0.5 font-semibold text-amber-700">{tx("No pagó", "Did not pay")}</span>}
                    {f.entrada.marca === "pagado" && <span className="rounded bg-emerald-600/15 px-1.5 py-0.5 font-semibold text-emerald-700">{tx("Pagó", "Paid")}</span>}
                    {f.entrada.duda && <span className="rounded bg-amber-500/15 px-1.5 py-0.5 font-semibold text-amber-700">{tx("Duda", "Unsure")}</span>}
                    {f.clienteNombre
                      ? <span className="rounded bg-sky-600/15 px-1.5 py-0.5 font-semibold text-sky-700">{tx(`En el libro: ${f.clienteNombre}`, `In the book: ${f.clienteNombre}`)}</span>
                      : <span className="rounded bg-surface-2 px-1.5 py-0.5 font-semibold">{tx("Nombre nuevo", "New name")}</span>}
                  </div>
                  <input
                    value={f.entrada.texto}
                    onChange={(ev) => editarTexto(f.id, ev.target.value)}
                    className="mt-2 w-full rounded-md border border-border bg-bg px-2 py-1.5 text-sm"
                    aria-label={tx("Entrada leída", "Read entry")}
                  />
                  <div className="mt-2 flex items-center justify-between gap-2">
                    <span className="text-sm font-medium">
                      {f.entrada.importe !== null
                        ? money(f.entrada.importe)
                        : f.entrada.importeTexto
                          ? `${f.entrada.importeTexto} · ${tx("sin sumar", "not summed")}`
                          : tx("Sin importe", "No amount")}
                      {f.entrada.importeNota === "precio-libro" && <span className="ml-1 text-xs font-normal text-muted">{tx("(precio del libro)", "(book price)")}</span>}
                      {f.entrada.importeNota === "precio-lote" && <span className="ml-1 text-xs font-normal text-muted">{tx("(precio del lote)", "(batch price)")}</span>}
                    </span>
                    <span className="flex gap-1.5">
                      <button
                        type="button"
                        onClick={() => decidir(f.id, "aceptada")}
                        className={cn("rounded-full border px-3 py-1 text-sm font-medium", f.decision === "aceptada" ? "border-emerald-600 bg-emerald-600 text-white" : "border-border bg-bg")}
                      >
                        <Check className="mr-1 inline h-4 w-4" />{tx("Aceptar", "Accept")}
                      </button>
                      <button
                        type="button"
                        onClick={() => decidir(f.id, "descartada")}
                        className={cn("rounded-full border px-3 py-1 text-sm font-medium", f.decision === "descartada" ? "border-red-600 bg-red-600 text-white" : "border-border bg-bg")}
                      >
                        <X className="mr-1 inline h-4 w-4" />{tx("Descartar", "Discard")}
                      </button>
                    </span>
                  </div>
                </div>
              ))}
            </div>
            <div className="mt-5 flex gap-2">
              <Button variant="outline" onClick={() => setPaso("fotos")}>{tx("Atrás", "Back")}</Button>
              <Button className="flex-1" disabled={aceptadas.length === 0 || asentarMut.isPending} onClick={() => asentarMut.mutate(filas)}>
                {tx(`Asentar ${aceptadas.length} aceptadas`, `Settle ${aceptadas.length} accepted`)}
              </Button>
            </div>
          </div>
        )}

        {paso === "cerrado" && (
          <div className="mt-10 text-center">
            <Check className="mx-auto h-10 w-10 text-emerald-600" />
            <p className="mt-3 font-display text-lg font-semibold">{tx("Lote asentado", "Batch settled")}</p>
            <p className="mt-1 text-sm text-muted">{resumen}</p>
            {faltan.length > 0 && (
              <Button className="mt-5 mr-2" onClick={seguirConLasQueFaltan}>
                {tx(faltan.length === 1 ? "Seguir con la foto que falta" : `Seguir con las ${faltan.length} fotos que faltan`, faltan.length === 1 ? "Continue with the missing photo" : `Continue with the ${faltan.length} missing photos`)}
              </Button>
            )}
            <Button className="mt-5" variant={faltan.length > 0 ? "outline" : "primary"} onClick={cerrar}>{tx("Terminar", "Done")}</Button>
          </div>
        )}
      </div>
    </div>
    {viendo !== null && fotos[viendo] && (
      <div className="fixed inset-0 z-[160] flex flex-col bg-black/95" role="dialog" aria-modal="true">
        <div className="flex items-center justify-between px-4 py-3 text-white">
          <p className="text-sm font-medium">{tx(`Página ${viendo + 1} de ${fotos.length}`, `Page ${viendo + 1} of ${fotos.length}`)}</p>
          <button
            type="button"
            onClick={() => setViendo(null)}
            aria-label={tx("Cerrar", "Close")}
            className="rounded-full bg-white/15 p-2 text-white"
          >
            <X className="h-5 w-5" />
          </button>
        </div>
        <div className="flex flex-1 items-center justify-center overflow-hidden px-3 pb-3">
          <img src={fotos[viendo]} alt={tx(`Página ${viendo + 1}`, `Page ${viendo + 1}`)} className="max-h-full max-w-full rounded-lg object-contain" />
        </div>
        <div className="flex gap-2 px-4 pb-6">
          <Button
            variant="outline"
            className="flex-1"
            onClick={() => { setFotos((prev) => prev.filter((_, j) => j !== viendo)); setViendo(null); }}
          >
            <Trash2 className="mr-1 h-4 w-4" />{tx("Quitar esta foto", "Remove this photo")}
          </Button>
          <Button className="flex-1" onClick={() => setViendo(null)}>{tx("Volver", "Back")}</Button>
        </div>
      </div>
    )}
    </>,
    document.body,
  );
}
