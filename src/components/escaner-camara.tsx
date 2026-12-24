/**
 * El visor del escáner de cuadernos: fotografiar todas las páginas de una vez, sin salir de la app y viendo el lote.
 * Las fotos son del escáner (viven en su estado): cerrar el visor, salir a otra app o perder la cámara no toca ninguna.
 */
import { useEffect, useRef, useState } from "react";
import { Camera, ImagePlus, X } from "lucide-react";
import { Button } from "@/components/ui/button";
import { useBackClose } from "@/lib/back-close";
import { type CamWhy, camWhy, openRear, stopStream } from "@/lib/camara";
import { dimensionDestino } from "@/lib/escaner/imagen";
import { useTx } from "@/lib/i18n";
import { native } from "@/spa/native";

export function CamaraEscaner({ fotos, max, onFoto, onQuitar, onSalir, onGaleria }: {
  fotos: string[];
  max: number;
  onFoto: (url: string) => void;
  onQuitar: (i: number) => void;
  onSalir: () => void;
  onGaleria: () => void;
}) {
  const tx = useTx();
  const videoRef = useRef<HTMLVideoElement>(null);
  const tiraRef = useRef<HTMLDivElement>(null);
  const [cam, setCam] = useState<"starting" | "live" | CamWhy>("starting");
  const [tries, setTries] = useState(0);
  const shell = native();
  // Atrás vuelve al lote con sus fotos; antes salía de la pantalla y se las llevaba.
  useBackClose(true, onSalir);

  useEffect(() => {
    // La app de Android anterior a la 22 niega siempre la cámara a la página: se dice, en vez de intentar.
    if (shell && typeof shell.cameraState !== "function") { setCam("old-app"); return; }
    let dead = false, asking = false;
    let stream: MediaStream | null = null;
    const rest = () => { stopStream(stream); stream = null; if (videoRef.current) videoRef.current.srcObject = null; };
    const start = async () => {
      if (dead || asking || stream) return;
      asking = true;
      setCam("starting");
      try {
        const s = await openRear(navigator.mediaDevices);
        if (dead || document.hidden) { stopStream(s); return; }
        stream = s;
        // Otra app o el sistema pueden quitar la cámara a media sesión: se suelta y se vuelve a pedir.
        s.getVideoTracks()[0].onended = () => { rest(); if (!document.hidden) void start(); };
        const v = videoRef.current;
        if (v) { v.srcObject = s; void v.play().catch(() => {}); }
      } catch (e) {
        if (!dead) setCam(camWhy(e));
      } finally { asking = false; }
    };
    // Fuera de la vista la cámara se apaga; al volver se enciende sola, también tras dar el permiso en los ajustes.
    const seen = () => { if (document.hidden) rest(); else void start(); };
    void start();
    document.addEventListener("visibilitychange", seen);
    return () => { dead = true; document.removeEventListener("visibilitychange", seen); rest(); };
    // eslint-disable-next-line react-hooks/exhaustive-deps
  }, [tries]);

  // La última página tomada queda siempre a la vista en la tira.
  useEffect(() => { const t = tiraRef.current; if (t) t.scrollLeft = t.scrollWidth; }, [fotos.length]);

  const capturar = () => {
    const v = videoRef.current;
    // Sin cuadro vivo no hay foto: nunca una página negra en el lote.
    if (!v || cam !== "live" || !v.videoWidth || v.readyState < 2 || fotos.length >= max) return;
    const { ancho, alto } = dimensionDestino(v.videoWidth, v.videoHeight);
    const c = document.createElement("canvas");
    c.width = ancho;
    c.height = alto;
    const ctx = c.getContext("2d");
    if (!ctx) return;
    ctx.drawImage(v, 0, 0, ancho, alto);
    onFoto(c.toDataURL("image/jpeg", 0.85));
    c.width = c.height = 0; // devuelve la memoria ya: doce páginas grandes pesan
  };

  const off = cam !== "live" && cam !== "starting";
  const reintenta = cam === "denied" || cam === "busy";
  const aviso = {
    "old-app": tx("La cámara del escáner necesita la app de Android más nueva; Brizna te la ofrecerá al abrirse. Mientras tanto, fotografía las páginas con la cámara del teléfono y tráelas juntas desde la galería.", "The scanner's camera needs the newest Android app; Brizna will offer it when it opens. Until then, photograph the pages with your phone's camera and bring them together from the gallery."),
    denied: tx("Brizna no tiene permiso para usar la cámara. Permítelo y se abrirá aquí mismo.", "Brizna doesn't have permission to use the camera. Allow it and it will open right here."),
    busy: tx("La cámara no respondió. Puede que otra app la esté usando.", "The camera didn't answer. Another app may be using it."),
    none: tx("La cámara no está disponible aquí. Puedes traer las fotos desde la galería.", "The camera is not available here. You can bring the photos from the gallery."),
  };

  return (
    <div data-camara={cam}>
      {off ? (
        <div className="space-y-3 rounded-xl border border-border bg-surface p-4 text-sm shadow-card" role="status">
          <p>{aviso[cam as CamWhy]}</p>
          <div className="flex flex-wrap gap-2">
            {reintenta && <Button onClick={() => setTries((n) => n + 1)}><Camera />{tx("Abrir la cámara", "Open the camera")}</Button>}
            {cam === "denied" && shell?.openAppSettings && <Button variant="outline" onClick={() => shell.openAppSettings?.()}>{tx("Permisos del teléfono", "Phone permissions")}</Button>}
            <Button variant={reintenta ? "outline" : undefined} onClick={onGaleria}><ImagePlus />{tx("Galería", "Gallery")}</Button>
          </div>
        </div>
      ) : (
        <div className="relative aspect-[3/4] max-h-[58dvh] w-full overflow-hidden rounded-xl bg-black">
          {/* object-contain: lo que se ve es exactamente lo que entra al lote. Oculto hasta tener imagen. */}
          <video
            ref={videoRef}
            autoPlay
            playsInline
            muted
            onLoadedData={() => setCam("live")}
            aria-label={tx("Visor de la cámara", "Camera viewfinder")}
            className={`h-full w-full object-contain ${cam === "live" ? "" : "opacity-0"}`}
          />
          {cam === "starting" && <p className="absolute inset-0 grid place-items-center text-sm text-white/80">{tx("Abriendo la cámara…", "Opening the camera…")}</p>}
        </div>
      )}
      {fotos.length > 0 && (
        <div ref={tiraRef} className="mt-2 flex gap-2 overflow-x-auto pb-1">
          {fotos.map((f, i) => (
            <span key={i} className="relative shrink-0">
              <img src={f} alt={`${tx("Página", "Page")} ${i + 1}`} className="h-20 w-15 rounded-md border border-border object-cover" />
              <button
                type="button"
                aria-label={tx(`Quitar la página ${i + 1}`, `Remove page ${i + 1}`)}
                onClick={() => onQuitar(i)}
                className="absolute right-0 top-0 grid h-8 w-8 place-items-center"
              >
                <span className="rounded-full bg-black/65 p-1 text-white"><X className="h-3.5 w-3.5" /></span>
              </button>
            </span>
          ))}
        </div>
      )}
      <div className="mt-3 flex items-center justify-between gap-2">
        <Button variant="outline" className="w-24" onClick={onSalir}>{tx("Terminar", "Done")}</Button>
        {!off && <button
          type="button"
          onClick={capturar}
          disabled={cam !== "live" || fotos.length >= max}
          aria-label={tx("Fotografiar esta página", "Photograph this page")}
          className="h-16 w-16 shrink-0 rounded-full border-4 border-fg/60 bg-surface shadow-card disabled:opacity-40"
        />}
        <p className="w-24 text-right text-sm text-muted" role="status">{tx(`${fotos.length} de ${max}`, `${fotos.length} of ${max}`)}</p>
      </div>
      {!off && <p className="mt-2 text-center text-sm text-muted">
        {fotos.length >= max
          ? tx("El lote está lleno. Toca Terminar para leerlo.", "The batch is full. Tap Done to read it.")
          : tx("Fotografía todas las páginas seguidas; al terminar se leen juntas.", "Photograph all the pages in a row; when you're done they are read together.")}
      </p>}
    </div>
  );
}
