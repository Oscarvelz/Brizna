import { ChevronUp } from "lucide-react";
import { useEffect, useState } from "react";
import { useTx } from "@/lib/i18n";
import { cn } from "@/lib/utils";

export function ScrollTop({ lift = false, aboveFab = false }: { lift?: boolean; aboveFab?: boolean }) {
  const tx = useTx();
  const [show, setShow] = useState(false);
  useEffect(() => {
    const onScroll = () => setShow(window.scrollY > 48);
    onScroll();
    window.addEventListener("scroll", onScroll, { passive: true });
    return () => window.removeEventListener("scroll", onScroll);
  }, []);
  if (!show) return null;
  return (
    <button
      type="button"
      aria-label={tx("Subir", "Go up")}
      onClick={() => window.scrollTo({ top: 0, behavior: "smooth" })}
      className={cn(
        // 1.4.68 (Oscar): same round button as the View button on the left (.bz-roundfab: size, ring, icon,
        // surface), mirrored from the right edge on the same row; on Hoy/Clientes it stays centered over the +.
        // 1.6.70/1.6.71 (Oscar): cada botón CONSERVA su lugar — Vista a la izquierda, Subir
        // aquí a la derecha — y los dos responden al escritorio inferior: su fondo resta
        // --bz-dock-drop, así bajan cuando el escritorio baja y suben cuando vuelve.
        // (La 1.6.70 lo juntó a la izquierda por una mala lectura mía; la 1.6.71 lo devuelve.)
        "bz-roundfab bz-scrolltop fixed z-30",
        aboveFab && "is-above",
        aboveFab
          ? "right-[1.625rem] bottom-[calc(9.75rem+var(--bz-chin)-var(--bz-dock-drop,0px))]"
          : lift
            ? "right-3 bottom-[calc(9.125rem+var(--bz-chin)-var(--bz-dock-drop,0px))]"
            : "right-3 bottom-[calc(5.875rem+var(--bz-chin)-var(--bz-dock-drop,0px))]",
      )}
    >
      <ChevronUp />
    </button>
  );
}
