/**
 * Escáner de cuadernos (1.9.0): la clave del jardinero.
 * Parsea una entrada cruda de la agenda ("Poncho 90+60+2x30=210",
 * "Belinda $30 Q + 1 pg + 30", "Juan Noa 1 NP") a nombre, importe y marca.
 * Regla de la casa: ante la duda NO se inventa el importe; se marca duda.
 * Formas medidas sobre las fotos reales el 2026-12-23.
 */
import type { EntradaCruda, EntradaLeida, LecturaCruda, PaginaLeida } from "./tipos";

/** Un término de una cadena de importe: número, producto (2x30) o resta entre paréntesis. */
function termino(tok: string): number | null {
  const t = tok.replace(/[$,]/g, "");
  const prod = /^(\d+(?:\.\d+)?)x(\d+(?:\.\d+)?)$/i.exec(t);
  if (prod) return parseFloat(prod[1]) * parseFloat(prod[2]);
  if (/^\d+(?:\.\d+)?$/.test(t)) return parseFloat(t);
  return null;
}

/**
 * Busca la cadena de importe en el texto y la suma sin adivinar.
 * Devuelve el tramo encontrado, el total y si la cadena trae letra mezclada
 * (como "17C"), caso en el que el total NO se declara.
 */
export function parseImporte(texto: string): { importeTexto: string | null; importe: number | null; sucio: boolean } {
  // Corrección escrita a mano: "(42→45)" o "(435-150)=305" — la resta entre
  // paréntesis seguida de =total sí declara su total; la corrección suelta no.
  const conResta = /\(\s*\d+(?:\.\d+)?\s*-\s*\d+(?:\.\d+)?\s*\)\s*=\s*(\d+(?:\.\d+)?)/.exec(texto);
  if (conResta) {
    return { importeTexto: conResta[0], importe: parseFloat(conResta[1]), sucio: false };
  }
  if (/\(\s*\d+(?:\.\d+)?\s*(?:→|->|a)\s*\d+(?:\.\d+)?\s*\)/.test(texto)) {
    return { importeTexto: null, importe: null, sucio: true };
  }
  // La región del importe va del primer $ o dígito al último dígito.
  const ini = texto.search(/\$|\d/);
  if (ini === -1) return { importeTexto: null, importe: null, sucio: false };
  const fin = texto.length - [...texto].reverse().findIndex((c) => /\d/.test(c));
  const region = texto.slice(ini, fin).trim();
  // Las marcas de pago sueltas (pg, np) no son contenido: se quitan de la
  // región antes de juzgarla. Si tras quitarlas queda una cadena pura de
  // números, signos y $, se suma. Si quedan OTRAS letras ("$30 Q + 1 pg + 30"
  // deja la Q; "150 limpia + 3 cerca" deja palabras), la cadena es MIXTA: un
  // término puede ser conteo y no dinero, NO se suma jamás, vuelve como
  // texto con duda y la decide el revisor.
  const sinMarcas = region.replace(/\b(?:pg|np)\b/gi, " ");
  if (!/^[\d\s.,+x=$]+$/i.test(sinMarcas)) {
    return { importeTexto: region, importe: null, sucio: true };
  }
  const cadena = /\$?\d[\d.,]*(?:\s*x\s*\d+(?:\.\d+)?)?(?:\s*\+\s*\$?\d[\d.,]*(?:\s*x\s*\d+(?:\.\d+)?)?)+(?:\s*=\s*\$?\d+(?:\.\d+)?)?/.exec(sinMarcas);
  const simple = cadena ? null : /\$(\d+(?:\.\d+)?)/.exec(sinMarcas);
  const tramo = cadena?.[0] ?? simple?.[0] ?? null;
  if (!tramo) return { importeTexto: null, importe: null, sucio: false };
  const sucio = /\d[a-zA-Z]/.test(tramo.replace(/\s/g, "")) && !/x/i.test(tramo);
  if (sucio) return { importeTexto: tramo, importe: null, sucio: true };
  const eq = /=\s*\$?(\d+(?:\.\d+)?)\s*$/.exec(tramo);
  if (eq) return { importeTexto: tramo, importe: parseFloat(eq[1]), sucio: false };
  const partes = tramo.split("+").map((p) => termino(p.trim()));
  if (partes.some((p) => p === null)) return { importeTexto: tramo, importe: null, sucio: true };
  const total = partes.reduce((a, b) => (a ?? 0) + (b ?? 0), 0);
  return { importeTexto: tramo, importe: Math.round((total ?? 0) * 100) / 100, sucio: false };
}

const MARCA_PG = /(^|\s)pg\.?($|\s)/i;
const MARCA_NP = /(^|\s)np\.?($|\s)/i;

/** El nombre es lo que va antes del primer número, del primer $ o de la primera marca. */
function nombreDe(texto: string): string {
  const corte = texto.search(/\$|\d|\bpg\b|\bnp\b/i);
  const bruto = (corte === -1 ? texto : texto.slice(0, corte)).trim();
  return bruto.replace(/[/;:,]+$/, "").trim();
}

export function parseEntrada(cruda: EntradaCruda): EntradaLeida {
  const texto = cruda.texto.trim();
  const dudas: string[] = [];
  if (cruda.duda) dudas.push("lector");
  const { importeTexto, importe, sucio } = parseImporte(texto);
  if (sucio) dudas.push("importe-sucio");
  if (importeTexto && importe === null && !sucio) dudas.push("importe-no-suma");
  let marca: EntradaLeida["marca"] = "nota";
  if (cruda.tachada) marca = "tachada";
  else if (MARCA_NP.test(texto)) marca = "np";
  else if (MARCA_PG.test(texto)) marca = "pagado";
  const nombre = nombreDe(texto);
  if (!nombre && marca === "nota" && !importeTexto) dudas.push("sin-nombre");
  return {
    texto,
    nombre,
    importeTexto,
    importe,
    marca,
    duda: dudas.length > 0,
    dudas,
  };
}

const MESES: Record<string, number> = {
  january: 1, february: 2, march: 3, april: 4, may: 5, june: 6,
  july: 7, august: 8, september: 9, october: 10, november: 11, december: 12,
  enero: 1, febrero: 2, marzo: 3, abril: 4, mayo: 5, junio: 6,
  julio: 7, agosto: 8, septiembre: 9, octubre: 10, noviembre: 11, diciembre: 12,
};

/** "DECEMBER 2026" / "Diciembre 2026" → { mes, anio }. El año impreso salió mal leído en mitades: se valida contra un rango cuerdo. */
export function parseMesAnio(texto: string | null | undefined): { mes: number | null; anio: number | null } {
  if (!texto) return { mes: null, anio: null };
  const bajo = texto.toLowerCase();
  let mes: number | null = null;
  for (const [nombre, n] of Object.entries(MESES)) {
    if (bajo.includes(nombre)) { mes = n; break; }
  }
  const anioM = /(20\d{2})/.exec(texto);
  const anio = anioM ? parseInt(anioM[1], 10) : null;
  return { mes, anio: anio !== null && anio >= 2020 && anio <= 2035 ? anio : null };
}

function fechaISO(anio: number | null, mes: number | null, dia: number): string | null {
  if (!anio || !mes || dia < 1 || dia > 31) return null;
  return `${anio}-${String(mes).padStart(2, "0")}-${String(dia).padStart(2, "0")}`;
}

/** Junta las lecturas de las mitades de una página: une celdas por día y quita entradas repetidas en el traslape. */
export function unirLecturas(partes: LecturaCruda[]): PaginaLeida {
  let mes: number | null = null;
  let anio: number | null = null;
  const porDia = new Map<number, EntradaCruda[]>();
  const margenes: EntradaCruda[] = [];
  const vistos = new Set<string>();
  const claveEntrada = (e: EntradaCruda) =>
    e.texto.toLowerCase().normalize("NFD").replace(/\p{M}/gu, "").replace(/[^a-z0-9]+/g, " ").trim();
  // El mismo nombre el mismo día en dos trozos puede ser la misma línea leída
  // dos veces con otra letra: entra con duda, para no cobrarla doble a ciegas.
  const parteDe = new Map<string, number>();
  for (const [n, parte] of partes.entries()) {
    if (mes === null && parte.mes !== null) mes = parte.mes;
    if (anio === null && parte.anio !== null) anio = parte.anio;
    for (const celda of parte.celdas) {
      const lista = porDia.get(celda.dia) ?? [];
      for (const e of celda.entradas) {
        const k = `${celda.dia}|${claveEntrada(e)}`;
        if (vistos.has(k)) continue;
        vistos.add(k);
        const quien = `${celda.dia}|${claveEntrada({ ...e, texto: nombreDe(e.texto) })}`;
        const antes = parteDe.get(quien);
        if (antes === undefined) parteDe.set(quien, n);
        lista.push(antes !== undefined && antes !== n ? { ...e, duda: true } : e);
      }
      porDia.set(celda.dia, lista);
    }
    for (const m of parte.margenes) {
      const k = `m|${claveEntrada(m)}`;
      if (vistos.has(k)) continue;
      vistos.add(k);
      margenes.push(m);
    }
  }
  const celdas = [...porDia.entries()]
    .sort((a, b) => a[0] - b[0])
    .map(([dia, entradas]) => ({
      fecha: fechaISO(anio, mes, dia),
      dia,
      entradas: entradas.map(parseEntrada),
    }));
  return { mes, anio, celdas, margenes: margenes.map(parseEntrada) };
}

/**
 * Da forma de LecturaCruda al JSON crudo que devuelve el lector (la función
 * de la casa en Supabase): mes y año por parseMesAnio (el año impreso sale
 * mal leído en mitades y se valida contra su rango), celdas con día 1-31 y
 * entradas con texto; lo que no trae esa forma se descarta, no se inventa.
 */
export function normalizarLecturaCruda(cruda: unknown): LecturaCruda {
  const o = (cruda ?? {}) as { mes?: unknown; celdas?: unknown; margenes?: unknown };
  const { mes, anio } = parseMesAnio(typeof o.mes === "string" ? o.mes : null);
  const normEntrada = (e: unknown): EntradaCruda => {
    const x = (e ?? {}) as { texto?: unknown; duda?: unknown; tachada?: unknown };
    return {
      texto: typeof x.texto === "string" ? x.texto : "",
      duda: x.duda === true,
      tachada: x.tachada === true,
    };
  };
  const celdas = Array.isArray(o.celdas) ? o.celdas : [];
  const margenes = Array.isArray(o.margenes) ? o.margenes : [];
  return {
    mes,
    anio,
    celdas: celdas
      .map((c) => {
        const x = (c ?? {}) as { dia?: unknown; entradas?: unknown };
        return {
          dia: typeof x.dia === "number" ? x.dia : Number(x.dia) || 0,
          entradas: Array.isArray(x.entradas) ? x.entradas.map(normEntrada).filter((e) => e.texto) : [],
        };
      })
      .filter((c) => c.dia >= 1 && c.dia <= 31),
    margenes: margenes.map(normEntrada).filter((e) => e.texto),
  };
}
