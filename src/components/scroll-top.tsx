import { ChevronUp } from "lucide-react";
import { useLayoutEffect, useState } from "react";
import { useTx } from "@/lib/i18n";
import { usePane } from "@/lib/pane-context";
import { cn } from "@/lib/utils";

export function ScrollTop() {
  const tx = useTx();
  const pane = usePane();
  // 1.6.70: el asiento de Subir depende de si Vista está montado en este momento.
  // Vista solo vive en las pantallas del escritorio con el modo tableta encendido;
  // donde no está (Ajustes, modo tableta apagado), Subir toma su esquina y no deja
  // un hueco fantasma. Se lee del DOM antes de pintar y se sigue el evento del modo.
  const [vistaSeat, setVistaSeat] = useState(false);
  useLayoutEffect(() => {
    const sync = () => setVistaSeat(Boolean(document.querySelector('[data-present="vista-menu"]')));
    sync();
    window.addEventListener("ols-tablet", sync);
    return () => window.removeEventListener("ols-tablet", sync);
  }, []);
  // Dentro de un panel (pantalla dividida o ventana flotante) la ventana no se mueve:
  // el botón es de la pantalla principal y ahí no pinta nada, como antes.
  if (pane) return null;
  return (
    <button
      type="button"
      aria-label={tx("Subir", "Go up")}
      onClick={() => window.scrollTo({ top: 0, behavior: "smooth" })}
      // 1.6.70 (Oscar, traído de Faro): Subir deja la derecha y vive JUNTO a Vista, en el
      // rincón izquierdo — la pareja permanente de flotantes. Ambos comparten la misma
      // cuenta de fondo, que resta --bz-dock-drop: cuando el escritorio inferior se
      // oculta, los dos bajan juntos a su esquina; cuando vuelve, suben con él. El tamaño
      // (−10%) vive en .bz-roundfab, la medida única de la pareja. Antes vivía a la
      // derecha, aparecía solo al bajar 48px y tenía variantes (lift/aboveFab) para
      // esquivar el + de la derecha; en el rincón izquierdo no hay nada que esquivar.
      className={cn(
        "bz-roundfab bz-scrolltop fixed z-30 bottom-[calc(5.875rem+var(--bz-chin)-var(--bz-dock-drop,0px))]",
        vistaSeat ? "left-[calc(0.75rem+2.025rem+0.5rem)]" : "left-3",
      )}
    >
      <ChevronUp />
    </button>
  );
}
