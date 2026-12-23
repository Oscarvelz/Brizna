// Escáner de cuadernos (1.9.03): el techo de las fotos del lote, contra
// las medidas reales de un teléfono. Sin nombres de clientes: solo medidas.
import { test } from "node:test";
import assert from "node:assert/strict";
import { dimensionDestino } from "./imagen.ts";

test("foto de teléfono acostada: manda el ancho y la proporción se guarda", () => {
  const d = dimensionDestino(4080, 3060);
  assert.equal(d.ancho, 2000);
  assert.equal(d.alto, 1500);
});

test("foto de agenda en vertical: manda el alto", () => {
  const d = dimensionDestino(3060, 4080);
  assert.equal(d.alto, 2600);
  assert.equal(d.ancho, 1950);
});

test("foto ya pequeña no se agranda ni se toca", () => {
  assert.deepEqual(dimensionDestino(900, 1240), { ancho: 900, alto: 1240 });
});

test("foto en el techo exacto queda igual", () => {
  assert.deepEqual(dimensionDestino(2000, 2600), { ancho: 2000, alto: 2600 });
});

test("medida rota no rompe: cae a 1×1", () => {
  assert.deepEqual(dimensionDestino(0, 0), { ancho: 1, alto: 1 });
});
