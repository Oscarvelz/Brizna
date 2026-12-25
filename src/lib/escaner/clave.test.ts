// Escáner de cuadernos (1.9.0): la clave del jardinero contra las formas
// medidas en las fotos reales del 2026-12-23, con nombres inventados y las
// mismas construcciones (sumas como texto, pg, NP, correcciones, tachadas).
import { test } from "node:test";
import assert from "node:assert/strict";
import { normalizarLecturaCruda, parseEntrada, parseImporte, parseMesAnio, unirLecturas } from "./clave.ts";

const e = (texto: string, duda = false, tachada = false) => parseEntrada({ texto, duda, tachada });

test("suma con producto y total escrito: el total manda", () => {
  const r = e("Inventado 90+60+2x30=210");
  assert.equal(r.nombre, "Inventado");
  assert.equal(r.importe, 210);
  assert.equal(r.importeTexto, "90+60+2x30=210");
});

test("suma sin total: se suman las partes", () => {
  assert.equal(e("Zulu 90+60+30").importe, 180);
  assert.equal(e("Kilo $25+4").importe, 29);
});

test("cadena mixta con marcas: NO se suma, vuelve como texto con duda", () => {
  const r = e("Bravo $30 Q + 1 pg + 30");
  assert.equal(r.importe, null);
  assert.equal(r.importeTexto, "$30 Q + 1 pg + 30");
  assert.equal(r.duda, true);
  assert.equal(r.marca, "pagado");
});

test("pg marca pagado y NP marca no pagó", () => {
  assert.equal(e("Delta 2 pg").marca, "pagado");
  assert.equal(e("Eco 1 NP").marca, "np");
  assert.equal(e("Eco 1 NP").importe, null);
});

test("la tachada manda sobre cualquier otra marca", () => {
  const r = e("Foxy (8) pg", false, true);
  assert.equal(r.marca, "tachada");
});

test("resta entre paréntesis con total: el total manda", () => {
  assert.equal(e("Golf (435-150)=305").importe, 305);
});

test("corrección suelta entre paréntesis: NO se declara importe", () => {
  const r = e("Hotel 64 + (42→45)");
  assert.equal(r.importe, null);
  assert.equal(r.duda, true);
});

test("importe con letra mezclada: se lee la cadena pero no el número", () => {
  const r = parseImporte("India $200+50Q+150 limpia + 3 cerca + 17C");
  assert.equal(r.importe, null);
  assert.equal(r.sucio, true);
  const sucio = parseImporte("Juliet 17C");
  assert.equal(sucio.importe, null);
});

test("sin importe ni marca: es nota y no pasa nada", () => {
  const r = e("lluvia fui al Dr, se me cayó corona");
  assert.equal(r.marca, "nota");
  assert.equal(r.importe, null);
});

test("la duda del lector se conserva y se nombra", () => {
  const r = e("Kilo 2 pg", true);
  assert.equal(r.duda, true);
  assert.deepEqual(r.dudas, ["lector"]);
});

test("mes y año en inglés y en español, con año fuera de rango rechazado", () => {
  assert.deepEqual(parseMesAnio("DECEMBER 2026"), { mes: 12, anio: 2026 });
  assert.deepEqual(parseMesAnio("Julio 2026"), { mes: 7, anio: 2026 });
  assert.deepEqual(parseMesAnio("December 2014"), { mes: 12, anio: null });
  assert.deepEqual(parseMesAnio("Not visible"), { mes: null, anio: null });
});

test("unirLecturas: el mismo nombre leído distinto en dos trozos entra con duda", () => {
  const parte = (...textos: string[]) => ({ mes: 7, anio: 2026, celdas: [{ dia: 7, entradas: textos.map((texto) => ({ texto, duda: false, tachada: false })) }], margenes: [] });
  const [celda] = unirLecturas([parte("Alfa 2 pg", "Beta 1 pg", "Beta 3 pg"), parte("Alfa 2pg", "Coco 1 pg")]).celdas;
  assert.deepEqual(celda.entradas.map((x) => [x.texto, x.duda]), [["Alfa 2 pg", false], ["Beta 1 pg", false], ["Beta 3 pg", false], ["Alfa 2pg", true], ["Coco 1 pg", false]]);
});

test("unirLecturas: el traslape no duplica y la fecha se compone", () => {
  const p = unirLecturas([
    { mes: 7, anio: 2026, celdas: [{ dia: 7, entradas: [{ texto: "Alfa 2 pg", duda: false, tachada: false }] }], margenes: [] },
    { mes: null, anio: null, celdas: [{ dia: 7, entradas: [{ texto: "Alfa 2 pg", duda: false, tachada: false }, { texto: "Beta 1 NP", duda: false, tachada: false }] }], margenes: [] },
  ]);
  assert.equal(p.celdas.length, 1);
  assert.equal(p.celdas[0].entradas.length, 2);
  assert.equal(p.celdas[0].fecha, "2026-07-07");
});

test("normalizarLecturaCruda: da forma a la lectura y descarta lo que no la trae", () => {
  const r = normalizarLecturaCruda({
    mes: "JULY 2026",
    celdas: [
      { dia: 5, entradas: [{ texto: "Alfa 90+60 pg", duda: false, tachada: false }, { texto: "", duda: true, tachada: false }] },
      { dia: 32, entradas: [{ texto: "Fuera de rango", duda: false, tachada: false }] },
      { dia: "7", entradas: [{ texto: "Beta 2 NP", duda: true, tachada: true }] },
      { dia: null, entradas: [] },
    ],
    margenes: [{ texto: "nota al margen", duda: false, tachada: false }, { texto: 42, duda: false, tachada: false }],
  });
  assert.equal(r.mes, 7);
  assert.equal(r.anio, 2026);
  assert.equal(r.celdas.length, 2);
  assert.equal(r.celdas[0].entradas.length, 1);
  assert.equal(r.celdas[1].dia, 7);
  assert.equal(r.celdas[1].entradas[0].tachada, true);
  assert.equal(r.margenes.length, 1);
});

test("normalizarLecturaCruda: el año fuera de rango no entra; el de dentro se queda", () => {
  const r = normalizarLecturaCruda({ mes: "Julio 2020", celdas: [], margenes: [] });
  assert.equal(r.mes, 7);
  assert.equal(r.anio, 2020);
  const malo = normalizarLecturaCruda({ mes: "Diciembre 2014", celdas: [], margenes: [] });
  assert.equal(malo.anio, null);
  const vacia = normalizarLecturaCruda(null);
  assert.deepEqual(vacia, { mes: null, anio: null, celdas: [], margenes: [] });
});
