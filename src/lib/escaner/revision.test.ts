// Escáner de cuadernos (1.9.0): revisión y asentamiento, nombres inventados.
import { test } from "node:test";
import assert from "node:assert/strict";
import { construirFilas, ordenRevision, planAsentamiento, precioDelLote } from "./revision.ts";
import { parseEntrada } from "./clave.ts";
import type { PaginaLeida } from "./tipos.ts";

const pagina = (entradas: [string, boolean?, boolean?][]): PaginaLeida => ({
  mes: 7,
  anio: 2026,
  margenes: [],
  celdas: [{ fecha: "2026-07-07", dia: 7, entradas: entradas.map(([t, d, s]) => parseEntrada({ texto: t, duda: !!d, tachada: !!s })) }],
});

const libro = [
  { id: 1, name: "Alfa Romeo", price: 60 },
  { id: 2, name: "Beta Sol", price: 45 },
];

test("la coincidencia con el libro se caza por nombre plegado", () => {
  const filas = construirFilas([pagina([["alfa romeo 60 pg"], ["Zulu 50 pg"]])], libro, "establecidos");
  assert.equal(filas[0].clienteId, 1);
  assert.equal(filas[1].clienteId, null);
});

test("la cola pone primero la tachada, luego la duda, luego NP", () => {
  const filas = construirFilas(
    [pagina([["Alfa Romeo 60 pg"], ["Beta Sol 1 NP"], ["Kilo 9 pg", true], ["Vieja (8) pg", false, true]])],
    libro,
    "establecidos",
  );
  const orden = ordenRevision(filas).map((f) => f.entrada.texto);
  assert.equal(orden[0], "Vieja (8) pg");
  assert.equal(orden[1], "Kilo 9 pg");
  assert.equal(orden[2], "Beta Sol 1 NP");
  assert.equal(orden[3], "Alfa Romeo 60 pg");
});

test("asentamiento: pago con pg e importe, nota sin importe, tachada nunca", () => {
  const filas = construirFilas(
    [pagina([["Alfa Romeo 60 pg"], ["Beta Sol 1 NP"], ["Vieja (8) pg", false, true]])],
    libro,
    "establecidos",
  );
  for (const f of filas) f.decision = "aceptada";
  const plan = planAsentamiento(filas);
  assert.equal(plan.length, 2);
  assert.equal(plan[0].tipo, "pago");
  assert.equal(plan[1].tipo, "nota");
});

test("asentamiento: el nombre sin libro se agrupa como cliente nuevo una sola vez", () => {
  const filas = construirFilas([pagina([["Zulu 50 pg"], ["Zulu 50 pg"], ["Zulu 1 NP"]])], libro, "nuevos");
  for (const f of filas) f.decision = "aceptada";
  const plan = planAsentamiento(filas);
  assert.equal(plan.length, 1);
  assert.equal(plan[0].tipo, "cliente-nuevo");
  assert.equal(precioDelLote(filas, "Zulu"), 50);
});

test("sin aceptación no hay asentamiento", () => {
  const filas = construirFilas([pagina([["Alfa Romeo 60 pg"]])], libro, "establecidos");
  assert.equal(planAsentamiento(filas).length, 0);
});
