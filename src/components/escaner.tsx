/**
 * Escáner de cuadernos (1.9.0): la puerta vive en la pantalla de añadir
 * cliente, sin puertas nuevas. El flujo: modo del lote → fotos por lote
 * (hasta 10, visibles mientras se sigue fotografiando) → lectura por
 * mitades → cola de revisión con la duda primero → asentamiento solo de lo
 * aceptado. Nada se asienta en silencio: cada fila se acepta o se descarta.
 */
import { useMutation, useQuery, useQueryClient } from "@tanstack/react-query";
import { useMemo, useRef, useState } from "react";
import { createPortal } from "react-dom";
import { BookOpen, Camera, Check, ScanLine, X } from "lucide-react";
import { toast } from "sonner";
import { Button } from "@/components/ui/button";
import { invalidateLawn } from "@/components/job-card";
import { useTx } from "@/lib/i18n";
import { parseEntrada } from "@/lib/escaner/clave";
import { leerFotoEscaner } from "@/lib/escaner/lector";
import { construirFilas, ordenRevision, planAsentamiento, precioDelLote } from "@/lib/escaner/revision";
import type { FilaRevision, ModoLote, PaginaLeida } from "@/lib/escaner/tipos";
import { createClientsBulk, createPadPage, listClients, recordPayment, savePad } from "@/lib/server/lawn";
import { todayISO } from "@/lib/dates";
import { money } from "@/lib/format";
import { cn } from "@/lib/utils";

type Paso = "modo" | "fotos" | "leyendo" | "revision" | "cerrado";

const MAX_FOTOS = 10;

function fotoDataUrl(file: File): Promise<string> {
  return new Promise((resolve, reject) => {
    const r = new FileReader();
    r.onload = () => resolve(String(r.result));
    r.onerror = reject;
    r.readAsDataURL(file);
  });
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
  const fileRef = useRef<HTMLInputElement>(null);

  const clientesQ = useQuery({
    queryKey: ["clients"],
    queryFn: () => listClients(),
    enabled: open,
  });
  const libro = useMemo(
    () => (clientesQ.data ?? []).map((c) => ({ id: c.id, name: c.name, price: c.pricePerCut })),
    [clientesQ.data],
  );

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
    setFotos([]);
    setFilas([]);
    setErrorLectura(null);
    setResumen(null);
    onClose();
  };

  const agregarFotos = async (files: FileList | null) => {
    if (!files) return;
    const nuevas: string[] = [];
    for (const f of Array.from(files)) {
      if (fotos.length + nuevas.length >= MAX_FOTOS) break;
      nuevas.push(await fotoDataUrl(f));
    }
    setFotos((prev) => [...prev, ...nuevas].slice(0, MAX_FOTOS));
  };

  const leer = async () => {
    setPaso("leyendo");
    setErrorLectura(null);
    const paginas: PaginaLeida[] = [];
    for (let i = 0; i < fotos.length; i++) {
      setProgreso(i + 1);
      const r = await leerFotoEscaner(fotos[i]);
      if (!r.configurado) {
        setErrorLectura("no-configurado");
        setPaso("fotos");
        return;
      }
      if (!r.ok || !r.pagina) {
        setErrorLectura(r.error ?? "vacia");
        setPaso("fotos");
        return;
      }
      paginas.push(r.pagina);
    }
    const construidas = construirFilas(paginas, libro, modo);
    setFilas(ordenRevision(construidas));
    setPaso("revision");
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
            onClick={cerrar}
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
              className="w-full rounded-xl border border-border bg-surface p-4 text-left shadow-card"
            >
              <span className="font-display text-lg font-semibold">{tx("Trabajo de clientes que ya tengo", "Work for clients I already have")}</span>
              <span className="mt-1 block text-sm text-muted">{tx("Las páginas añaden visitas y pagos a fichas que ya existen. Si un nombre no está en el libro, se cuida como cliente nuevo.", "The pages add visits and payments to files that already exist. A name that is not in the book gets new-client care.")}</span>
            </button>
            <button
              type="button"
              onClick={() => { setModo("nuevos"); setPaso("fotos"); }}
              className="w-full rounded-xl border border-border bg-surface p-4 text-left shadow-card"
            >
              <span className="font-display text-lg font-semibold">{tx("Clientes nuevos, empiezo el libro", "New clients, starting the book")}</span>
              <span className="mt-1 block text-sm text-muted">{tx("Cada nombre es un cliente nuevo con su alta completa. Si un nombre ya está en el libro, se marca y no se duplica.", "Every name is a new client with a full sign-up. A name already in the book is flagged and never duplicated.")}</span>
            </button>
          </div>
        )}

        {paso === "fotos" && (
          <div className="mt-6">
            {errorLectura && (
              <div className="mb-3 rounded-xl border border-border bg-surface p-4 text-sm shadow-card">
                {errorLectura === "no-configurado"
                  ? tx("El lector todavía no está configurado en el servidor. Las fotos se quedan aquí; nada se envió.", "The reader is not set up on the server yet. The photos stay here; nothing was sent.")
                  : errorLectura === "limite"
                    ? tx("El lector alcanzó su límite por ahora. Espera un poco y vuelve a intentarlo.", "The reader hit its limit for now. Wait a bit and try again.")
                    : tx("Una página no se pudo leer. Revisa la foto o vuelve a intentarlo.", "A page could not be read. Check the photo or try again.")}
              </div>
            )}
            <div className="flex items-center justify-between">
              <p className="text-sm font-medium">{tx("Fotos del lote", "Batch photos")}</p>
              <p className="text-sm text-muted">{fotos.length} / {MAX_FOTOS}</p>
            </div>
            <div className="mt-3 grid grid-cols-3 gap-2">
              {fotos.map((f, i) => (
                <div key={i} className="relative overflow-hidden rounded-lg border border-border">
                  <img src={f} alt={`${tx("Página", "Page")} ${i + 1}`} className="h-28 w-full object-cover" />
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
              {fotos.length < MAX_FOTOS && (
                <button
                  type="button"
                  onClick={() => fileRef.current?.click()}
                  className="flex h-28 flex-col items-center justify-center gap-1 rounded-lg border border-dashed border-border bg-surface text-sm text-muted"
                >
                  <Camera className="h-6 w-6" />
                  {tx("Añadir foto", "Add photo")}
                </button>
              )}
            </div>
            <input
              ref={fileRef}
              type="file"
              accept="image/*"
              capture="environment"
              multiple
              className="hidden"
              onChange={(ev) => { void agregarFotos(ev.target.files); ev.target.value = ""; }}
            />
            <p className="mt-3 flex items-center gap-1.5 text-sm text-muted">
              <BookOpen className="h-4 w-4 shrink-0" />
              {tx("Fotografía las páginas en orden. Puedes seguir añadiendo mientras el lote se ve aquí.", "Photograph the pages in order. You can keep adding while the batch stays visible here.")}
            </p>
            <div className="mt-5 flex gap-2">
              <Button variant="outline" onClick={() => setPaso("modo")}>{tx("Atrás", "Back")}</Button>
              <Button className="flex-1" disabled={fotos.length === 0} onClick={() => void leer()}>
                {tx("Leer páginas", "Read pages")}
              </Button>
            </div>
          </div>
        )}

        {paso === "leyendo" && (
          <div className="mt-10 text-center">
            <ScanLine className="mx-auto h-10 w-10 animate-pulse" />
            <p className="mt-3 font-display text-lg font-semibold">
              {tx(`Leyendo la foto ${progreso} de ${fotos.length}…`, `Reading photo ${progreso} of ${fotos.length}…`)}
            </p>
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
            <Button className="mt-5" onClick={cerrar}>{tx("Terminar", "Done")}</Button>
          </div>
        )}
      </div>
    </div>,
    document.body,
  );
}
