/**
 * Escáner de cuadernos: los formatos de foto que el navegador no abre.
 *
 * El mecanismo es el de Faro 1.3.927 (su escáner de recibos, probado con
 * las fotos del mismo teléfono): el Samsung de Oscar guarda sus fotos
 * como HEIC y ningún navegador de Android lo decodifica. En la 1.9.03
 * la conversión de entrada se limitaba a lo que el navegador ya sabía
 * abrir, y las cuatro fotos de su lote quedaron fuera: convertir no es
 * rechazar lo que no se abre, es abrirlo.
 *
 * El formato se huele por los primeros bytes del archivo, antes de
 * intentar nada. Lo que tiene decodificador en la casa se convierte en
 * el aparato: HEIC por libheif en WebAssembly (heic-to, ~3,2 MB,
 * 0,8 MB por la red) y TIFF por UTIF.js (~58 KB, con pako). Los
 * decodificadores viven en spa-public/decoders/, perezosos: se bajan
 * solo cuando una foto los necesita y el service worker los guarda en
 * su propia caché («brizna-decoders»), fuera del precache. Si la
 * conversión falla, el llamador sigue con el archivo original (algunos
 * navegadores sí abren HEIC) y, si ni así se abre, el formato se nombra
 * en el aviso en vez de callarlo.
 */

export type ImageFormat = "jpeg" | "png" | "webp" | "gif" | "avif" | "heic" | "tiff" | "unknown";

/** Marcas ISO-BMFF que llevan una foto fija HEIF/HEIC. */
const HEIC_BRANDS = new Set(["heic", "heix", "hevc", "hevx", "heim", "heis", "hevm", "hevs", "mif1", "mif2", "mif3", "msf1", "heif"]);

function ascii(b: Uint8Array, at: number, n: number): string {
  let s = "";
  for (let i = 0; i < n; i++) s += String.fromCharCode(b[at + i]);
  return s;
}

/** El formato que declaran los primeros bytes de un archivo. Puro:
 * los mismos bytes dan siempre la misma respuesta, en cualquier máquina. */
export function sniffFormat(b: Uint8Array): ImageFormat {
  if (b.length >= 3 && b[0] === 0xff && b[1] === 0xd8 && b[2] === 0xff) return "jpeg";
  if (b.length >= 4 && b[0] === 0x89 && b[1] === 0x50 && b[2] === 0x4e && b[3] === 0x47) return "png";
  if (b.length >= 12 && ascii(b, 0, 4) === "RIFF" && ascii(b, 8, 4) === "WEBP") return "webp";
  if (b.length >= 4 && ascii(b, 0, 4) === "GIF8") return "gif";
  if (b.length >= 4 && ((b[0] === 0x49 && b[1] === 0x49 && b[2] === 0x2a && b[3] === 0x00) || (b[0] === 0x4d && b[1] === 0x4d && b[2] === 0x00 && b[3] === 0x2a))) return "tiff";
  if (b.length >= 12 && ascii(b, 4, 4) === "ftyp") {
    const brand = ascii(b, 8, 4);
    if (brand === "avif" || brand === "avis") return "avif";
    if (HEIC_BRANDS.has(brand)) return "heic";
  }
  return "unknown";
}

/** El formato de un archivo entero, solo por sus primeros 32 bytes. */
export async function sniffBlob(blob: Blob): Promise<ImageFormat> {
  const head = new Uint8Array(await blob.slice(0, 32).arrayBuffer());
  return sniffFormat(head);
}

/** Carga un script clásico de la carpeta de decodificadores. La carpeta
 * se llama «decoders» y no «formatos» a propósito, medido en el banco de
 * Faro: el empaquetador reescribe un `new URL("./<nombre>/", import.meta.url)`
 * cuyo nombre coincide con un módulo hermano («./formatos/» resolvía al
 * propio módulo emitido); un nombre sin módulo hermano llega intacto. */
const DECODERS_BASE = new URL("./decoders/", import.meta.url).href;

function loadScript(name: string): Promise<void> {
  return new Promise<void>((ok, no) => {
    const s = document.createElement("script");
    s.src = DECODERS_BASE + name;
    s.onload = () => ok();
    s.onerror = () => no(new Error(`formatos-carga-${name}`));
    document.head.appendChild(s);
  });
}

type HeicTo = (o: { blob: Blob; type: "bitmap" }) => Promise<ImageBitmap>;

let decoderP: Promise<HeicTo> | null = null;

/** Carga el decodificador HEIC una sola vez (un script clásico que deja
 * su función en window.HeicTo). Una carga fallida se olvida, para que
 * el próximo intento vuelva a probar. El nombre lleva la versión porque
 * el service worker guarda esta carpeta para siempre: un decodificador
 * nuevo necesita un nombre nuevo para llegar al teléfono. */
function loadDecoder(): Promise<HeicTo> {
  if (!decoderP) {
    decoderP = (async () => {
      await loadScript("heic-to-1.6.7.js");
      const fn = (window as unknown as { HeicTo?: unknown }).HeicTo;
      if (typeof fn !== "function") throw new Error("heic-sin-fabrica");
      return fn as HeicTo;
    })();
    decoderP.catch(() => { decoderP = null; });
  }
  return decoderP;
}

/** Baja el decodificador mientras la persona elige sus fotos. */
export function calentarHeic(): void {
  void loadDecoder().catch(() => {});
}

/** Una foto HEIC ya abierta, en el aparato y a tamaño entero: quien llama
 * la dibuja reducida y la cierra. Hasta la 1.9.07 esto lo hacía heic2any
 * (libheif de 2023): lavaba el papel y con fotos de 10 bits devolvía una
 * imagen verde ilegible SIN lanzar error, y además grababa un JPEG a
 * tamaño entero que se volvía a abrir enseguida. */
export async function decodeHeic(file: Blob): Promise<ImageBitmap> {
  const convert = await loadDecoder();
  const bmp = await convert({ blob: file, type: "bitmap" });
  if (!bmp?.width || !bmp.height) throw new Error("heic-vacio");
  return bmp;
}

type UtifImage = { width: number; height: number };
type Utif = {
  decode: (buf: ArrayBuffer) => UtifImage[];
  decodeImage: (buf: ArrayBuffer, img: UtifImage) => void;
  toRGBA8: (img: UtifImage) => Uint8Array;
};

let tiffP: Promise<Utif> | null = null;

/** Carga el decodificador TIFF una sola vez: pako primero (UTIF lo lee
 * para sus páginas comprimidas), luego UTIF, que deja window.UTIF. */
function loadTiff(): Promise<Utif> {
  if (!tiffP) {
    tiffP = (async () => {
      await loadScript("pako.min.js");
      await loadScript("UTIF.js");
      const u = (window as unknown as { UTIF?: unknown }).UTIF;
      if (!u || typeof (u as Utif).decode !== "function") throw new Error("tiff-sin-fabrica");
      return u as Utif;
    })();
    tiffP.catch(() => { tiffP = null; });
  }
  return tiffP;
}

/** El límite de una conversión. En la 1.9.04 la conversión corría sin
 * límite y sin aviso: si el decodificador se trababa en un teléfono, la
 * pantalla quedaba muda para siempre, igual que la lectura colgada de
 * la 1.9.02. Pasado el límite, la conversión se da por fallida y el
 * llamador sigue con el archivo original y el aviso con nombre. */
export const LIMITE_CONVERSION_MS = 90_000;

/** Una promesa con límite: si no se asienta en `ms`, rechaza. La
 * promesa original puede seguir corriendo por debajo; su resultado
 * tardío se ignora. */
export function conLimite<T>(p: Promise<T>, ms: number): Promise<T> {
  return new Promise<T>((ok, no) => {
    const t = setTimeout(() => no(new Error("conversion-tardo")), ms);
    p.then(
      (v) => { clearTimeout(t); ok(v); },
      (e) => { clearTimeout(t); no(e); },
    );
  });
}

/** Una foto TIFF vuelta un JPEG ordinario, en el aparato: su primera
 * página, dibujada píxel a píxel sobre un lienzo. Lanza igual que
 * decodeHeic, y por la misma razón. */
export async function decodeTiff(file: Blob): Promise<Blob> {
  const U = await loadTiff();
  const buf = await file.arrayBuffer();
  const pages = U.decode(buf);
  if (!pages || !pages.length) throw new Error("tiff-vacio");
  const page = pages[0];
  U.decodeImage(buf, page);
  const rgba = U.toRGBA8(page);
  if (!page.width || !page.height || !rgba.length) throw new Error("tiff-vacio");
  const c = document.createElement("canvas");
  c.width = page.width;
  c.height = page.height;
  const g = c.getContext("2d")!;
  g.putImageData(new ImageData(new Uint8ClampedArray(rgba), page.width, page.height), 0, 0);
  return await new Promise<Blob>((ok, no) => c.toBlob((b) => (b ? ok(b) : no(new Error("tiff-canvas"))), "image/jpeg", 0.92));
}
