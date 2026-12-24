// Escáner de cuadernos (1.9.04): el olfato de formatos contra las firmas
// reales de cada formato. Solo bytes: ningún nombre ni foto de nadie.
import { test } from "node:test";
import assert from "node:assert/strict";
import { conLimite, sniffFormat } from "./formatos.ts";

const bytes = (...xs: number[]) => new Uint8Array(xs);
const texto = (s: string) => new Uint8Array([...s].map((c) => c.charCodeAt(0)));
const junto = (...partes: Uint8Array[]) => {
  const out = new Uint8Array(partes.reduce((a, p) => a + p.length, 0));
  let at = 0;
  for (const p of partes) { out.set(p, at); at += p.length; }
  return out;
};

test("jpeg por su firma FF D8 FF", () => {
  assert.equal(sniffFormat(bytes(0xff, 0xd8, 0xff, 0xe0, 0, 0)), "jpeg");
});

test("png por su firma 89 50 4E 47", () => {
  assert.equal(sniffFormat(bytes(0x89, 0x50, 0x4e, 0x47, 0x0d, 0x0a)), "png");
});

test("webp por RIFF....WEBP", () => {
  assert.equal(sniffFormat(junto(texto("RIFF"), bytes(0, 0, 0, 0), texto("WEBP"))), "webp");
});

test("tiff en sus dos órdenes de bytes", () => {
  assert.equal(sniffFormat(bytes(0x49, 0x49, 0x2a, 0x00)), "tiff");
  assert.equal(sniffFormat(bytes(0x4d, 0x4d, 0x00, 0x2a)), "tiff");
});

test("heic por su marca ftyp: heic y mif1 entran; avif va por su nombre", () => {
  const ftyp = (marca: string) => junto(bytes(0, 0, 0, 24), texto("ftyp"), texto(marca), bytes(0, 0, 0, 0));
  assert.equal(sniffFormat(ftyp("heic")), "heic");
  assert.equal(sniffFormat(ftyp("mif1")), "heic");
  assert.equal(sniffFormat(ftyp("mif3")), "heic");
  assert.equal(sniffFormat(ftyp("heif")), "heic");
  assert.equal(sniffFormat(ftyp("avif")), "avif");
  assert.equal(sniffFormat(ftyp("mp42")), "unknown");
});

test("lo que no se conoce se dice unknown, y lo corto no rompe", () => {
  assert.equal(sniffFormat(texto("esto no es una foto")), "unknown");
  assert.equal(sniffFormat(bytes(0xff)), "unknown");
  assert.equal(sniffFormat(new Uint8Array(0)), "unknown");
});

test("conLimite deja pasar lo que llega a tiempo y corta lo que no", async () => {
  assert.equal(await conLimite(Promise.resolve(7), 1000), 7);
  await assert.rejects(conLimite(new Promise(() => {}), 20), /conversion-tardo/);
  await assert.rejects(conLimite(Promise.reject(new Error("propio")), 1000), /propio/);
});
