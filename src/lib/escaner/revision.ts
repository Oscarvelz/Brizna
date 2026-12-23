/**
 * Escáner de cuadernos (1.9.0): la cola de revisión y el plan de asentamiento.
 * Reglas de la casa (decisiones de Oscar, 2026-12-23):
 * - El lote declara su modo antes de escanear: clientes nuevos o establecidos.
 * - Red de seguridad por fila: en un lote de nuevos, un nombre que coincide
 *   fuerte con el libro se trata como establecido (nunca se duplica); en un
 *   lote de establecidos, un nombre sin coincidencia recibe el cuidado de
 *   cliente nuevo.
 * - Nada se asienta sin aceptación del revisor, fila por fila.
 * - La tachada NUNCA se asienta: se muestra para que se vea, y se descarta.
 * - La cola se ordena por duda: primero lo que la máquina no supo leer.
 */
import { nameMatch } from "../dup-match.ts";
import type { EntradaLeida, FilaRevision, ModoLote, PaginaLeida } from "./tipos";

export interface ClienteLibro {
  id: number;
  name: string;
  price: number;
}

/** El precio del lote para un nombre nuevo: el importe limpio que más se repite entre sus entradas. */
export function precioDelLote(filas: FilaRevision[], nombre: string): number | null {
  const conteo = new Map<number, number>();
  for (const f of filas) {
    if (f.entrada.nombre !== nombre) continue;
    if (f.entrada.importe === null) continue;
    conteo.set(f.entrada.importe, (conteo.get(f.entrada.importe) ?? 0) + 1);
  }
  let mejor: number | null = null;
  let veces = 0;
  for (const [importe, n] of conteo) {
    if (n > veces) { mejor = importe; veces = n; }
  }
  return mejor;
}

/** El último número suelto del texto ("Alfa 60 pg" → 60), si lo hay. */
function numeroSuelto(texto: string): number | null {
  const todos = texto.match(/\d+(?:\.\d+)?/g);
  if (!todos || todos.length !== 1) return null;
  return parseFloat(todos[0]);
}

export function construirFilas(paginas: PaginaLeida[], clientes: ClienteLibro[], modo: ModoLote): FilaRevision[] {
  const filas: FilaRevision[] = [];
  let seq = 0;
  for (const pagina of paginas) {
    for (const celda of pagina.celdas) {
      for (const entrada of celda.entradas) {
        let clienteId: number | null = null;
        let clienteNombre: string | null = null;
        let precioLibro: number | null = null;
        if (entrada.nombre) {
          for (const c of clientes) {
            const m = nameMatch(entrada.nombre, c.name);
            if (m === "same" || m === "near") {
              clienteId = c.id;
              clienteNombre = c.name;
              precioLibro = c.price;
              break;
            }
          }
        }
        // Un número suelto no es dinero por sí solo (puede ser un conteo).
        // Se declara importe solo cuando una referencia lo confirma: el
        // precio del cliente en el libro (o un múltiplo cuerdo de él).
        if (entrada.importe === null && entrada.marca !== "nota" && entrada.marca !== "tachada") {
          const n = numeroSuelto(entrada.texto);
          if (n !== null && precioLibro !== null && precioLibro > 0) {
            if (n === precioLibro || (n % precioLibro === 0 && n / precioLibro <= 6)) {
              entrada.importe = n;
              entrada.importeNota = "precio-libro";
            }
          }
        }
        filas.push({
          id: `f${seq++}`,
          fecha: celda.fecha,
          dia: celda.dia,
          entrada,
          clienteId,
          clienteNombre,
          decision: "pendiente",
        });
      }
    }
  }
  // Segunda pasada: el precio del lote. Un nombre nuevo que repite el mismo
  // número suelto con pg dos o más veces declara su precio por repetición, y
  // esas entradas toman el importe con su nota.
  const porNombre = new Map<string, FilaRevision[]>();
  for (const f of filas) {
    if (f.clienteId !== null || !f.entrada.nombre) continue;
    const lista = porNombre.get(f.entrada.nombre) ?? [];
    lista.push(f);
    porNombre.set(f.entrada.nombre, lista);
  }
  for (const lista of porNombre.values()) {
    const conteo = new Map<number, FilaRevision[]>();
    for (const f of lista) {
      if (f.entrada.importe !== null || f.entrada.marca === "nota" || f.entrada.marca === "tachada") continue;
      const n = numeroSuelto(f.entrada.texto);
      if (n === null) continue;
      const g = conteo.get(n) ?? [];
      g.push(f);
      conteo.set(n, g);
    }
    for (const [n, grupo] of conteo) {
      if (grupo.length < 2) continue;
      for (const f of grupo) {
        f.entrada.importe = n;
        f.entrada.importeNota = "precio-lote";
      }
    }
  }
  void modo; // El modo manda el menú por defecto en la pantalla; la red de
  // seguridad vive en planAsentamiento, que decide por coincidencia real.
  return filas;
}

/** Orden de la cola: tachadas primero (se ven y se descartan), luego dudas, luego NP, luego el resto. Estable por fecha. */
export function ordenRevision(filas: FilaRevision[]): FilaRevision[] {
  const rango = (f: FilaRevision): number => {
    if (f.entrada.marca === "tachada") return 0;
    if (f.entrada.duda) return 1;
    if (f.entrada.marca === "np") return 2;
    return 3;
  };
  return [...filas].sort((a, b) => {
    const r = rango(a) - rango(b);
    if (r !== 0) return r;
    return (a.fecha ?? "").localeCompare(b.fecha ?? "") || a.dia - b.dia;
  });
}

export type Asentamiento =
  | { tipo: "cliente-nuevo"; nombre: string; filas: FilaRevision[] }
  | { tipo: "pago"; fila: FilaRevision; clientId: number; amount: number }
  | { tipo: "nota"; fila: FilaRevision; clientId: number | null };

/**
 * El plan de asentamiento de las filas ACEPTADAS. Las tachadas y las
 * descartadas nunca entran. Un nombre sin cliente en el libro se agrupa como
 * cliente nuevo (una sola alta por nombre); un nombre con cliente asienta
 * pago cuando trae pg e importe limpio, y nota en cualquier otro caso.
 */
export function planAsentamiento(filas: FilaRevision[]): Asentamiento[] {
  const aceptadas = filas.filter((f) => f.decision === "aceptada" && f.entrada.marca !== "tachada");
  const plan: Asentamiento[] = [];
  const nuevos = new Map<string, FilaRevision[]>();
  for (const f of aceptadas) {
    if (f.clienteId === null) {
      if (!f.entrada.nombre) {
        plan.push({ tipo: "nota", fila: f, clientId: null });
        continue;
      }
      const lista = nuevos.get(f.entrada.nombre) ?? [];
      lista.push(f);
      nuevos.set(f.entrada.nombre, lista);
      continue;
    }
    if (f.entrada.marca === "pagado" && f.entrada.importe !== null && f.entrada.importe > 0) {
      plan.push({ tipo: "pago", fila: f, clientId: f.clienteId, amount: f.entrada.importe });
    } else {
      plan.push({ tipo: "nota", fila: f, clientId: f.clienteId });
    }
  }
  for (const [nombre, lista] of nuevos) {
    plan.push({ tipo: "cliente-nuevo", nombre, filas: lista });
  }
  return plan;
}
