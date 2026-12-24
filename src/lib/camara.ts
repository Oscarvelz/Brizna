/**
 * La cámara propia, sin interfaz: abrir la trasera con resolución de leer, decir por qué no abrió y apagarla. Es el
 * mismo motor de Faro (src/lib/faro/camara.ts, sus recibos); la hoja que la pinta aquí es escaner-camara.tsx.
 */

/** Por qué no hay imagen: sin permiso · la tiene otra app · el aparato no tiene · la app de Android es anterior a la cámara. */
export type CamWhy = "denied" | "busy" | "none" | "old-app";

/** Una página llena de casillas necesita letra legible: sin pedir tamaño, el navegador entrega 640 × 480. «ideal» nunca impide abrir. */
const TRIES: MediaTrackConstraints[] = [
  { facingMode: { ideal: "environment" }, width: { ideal: 2560 }, height: { ideal: 1920 } },
  { facingMode: { ideal: "environment" } },
];

export function camWhy(err: unknown): CamWhy {
  const n = (err as { name?: string } | null)?.name ?? "";
  if (n === "NotAllowedError" || n === "SecurityError" || n === "PermissionDeniedError") return "denied";
  if (n === "NotFoundError" || n === "DevicesNotFoundError") return "none";
  return n ? "busy" : "none";
}

export async function openRear(md: Pick<MediaDevices, "getUserMedia"> | undefined): Promise<MediaStream> {
  if (!md?.getUserMedia) throw Object.assign(new Error("no camera API"), { name: "NotFoundError" });
  let last: unknown;
  for (const video of TRIES) {
    try {
      const s = await md.getUserMedia({ video, audio: false });
      // Enfoque continuo donde el aparato lo ofrece: la página está a dos palmos.
      const track = s.getVideoTracks()[0];
      const can = track?.getCapabilities?.() as { focusMode?: string[] } | undefined;
      if (can?.focusMode?.includes("continuous")) void track.applyConstraints({ advanced: [{ focusMode: "continuous" } as MediaTrackConstraintSet] }).catch(() => {});
      return s;
    } catch (e) {
      last = e;
      // Una negativa no se vuelve a preguntar, y sin cámara no hay segundo intento.
      if (camWhy(e) !== "busy") break;
    }
  }
  throw last;
}

export const stopStream = (s: MediaStream | null) => s?.getTracks().forEach((t) => { t.onended = null; t.stop(); });
