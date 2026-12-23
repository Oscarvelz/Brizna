/**
 * Escáner de cuadernos: la medida de las fotos del lote.
 * Toda foto se guarda y viaja reducida a este techo: la foto cruda del
 * teléfono (cuatro mil píxeles, varios megas) tardaba una exageración en
 * subir y en leerse, y no aportaba nada que el lector use (medido el
 * 2026-12-23 contra la función viva: una mitad de 900 px vuelve en
 * 16-19 s; la de Oscar se quedó colgada en la primera foto).
 * Módulo puro, sin navegador ni red, para que su medida se pruebe sola.
 */
export const ANCHO_MAX = 2000;
export const ALTO_MAX = 2600;

/** El tamaño destino de una foto de ancho × alto: nunca crece, guarda la proporción. */
export function dimensionDestino(ancho: number, alto: number): { ancho: number; alto: number } {
  if (!(ancho > 0) || !(alto > 0)) return { ancho: 1, alto: 1 };
  const escala = Math.min(1, ANCHO_MAX / ancho, ALTO_MAX / alto);
  return {
    ancho: Math.max(1, Math.round(ancho * escala)),
    alto: Math.max(1, Math.round(alto * escala)),
  };
}
