// La cámara del escáner fallaba porque la app de Android negaba siempre la imagen a la página (solo daba el micrófono).
// Estas cercas guardan las dos mitades: la respuesta del teléfono y la conducta de la página.
import test from "node:test";
import assert from "node:assert/strict";
import { readFileSync } from "node:fs";
import { camWhy, openRear } from "./camara.ts";

const read = (p: string) => readFileSync(new URL(`../../${p}`, import.meta.url), "utf8");
const main = read("android/app/src/main/java/com/oscarvelz/brizna/MainActivity.kt");
const manifest = read("android/app/src/main/AndroidManifest.xml");
const visor = read("src/components/escaner-camara.tsx");
const escaner = read("src/components/escaner.tsx");
const err = (name: string) => Object.assign(new Error(name), { name });
const stream = { getVideoTracks: () => [{}], getTracks: () => [] } as unknown as MediaStream;

test("la app declara la cámara y la concede solo a la página de Brizna", () => {
  assert.match(manifest, /<uses-permission android:name="android\.permission\.CAMERA" \/>/);
  assert.match(manifest, /android\.hardware\.camera" android:required="false"/);
  assert.match(main, /if \(own && req\.resources\.contentEquals\(arrayOf\(PermissionRequest\.RESOURCE_VIDEO_CAPTURE\)\)\)/);
  assert.match(main, /fun cameraState\(\): String/);
  assert.ok(Number(read("android/version.txt")) >= 22);
});

test("la cámara del teléfono también pide el permiso antes de abrirse", () => {
  assert.match(main, /if \(camGranted\(\)\) takePhoto\(\) else requestPermissions/);
  assert.equal(main.split("MediaStore.ACTION_IMAGE_CAPTURE").length - 1, 1);
});

test("pide tamaño de leer, y cede si el aparato no puede", async () => {
  const asked: MediaTrackConstraints[] = [];
  const md = { getUserMedia: async (c?: MediaStreamConstraints) => { asked.push(c!.video as MediaTrackConstraints); if (asked.length === 1) throw err("NotReadableError"); return stream; } };
  assert.equal(await openRear(md), stream);
  assert.ok((asked[0].width as ConstrainULongRange).ideal! >= 1920);
  assert.equal(asked[1].width, undefined);
});

test("una negativa no se vuelve a preguntar y cada fallo dice su causa", async () => {
  let n = 0;
  await assert.rejects(openRear({ getUserMedia: async () => { n++; throw err("NotAllowedError"); } }));
  assert.equal(n, 1);
  assert.deepEqual(["NotAllowedError", "NotReadableError", "NotFoundError"].map((x) => camWhy(err(x))), ["denied", "busy", "none"]);
  await assert.rejects(openRear(undefined), (e) => camWhy(e) === "none");
});

test("doce páginas por lote; ni la X ni Atrás se llevan las fotos con la cámara abierta", () => {
  assert.ok(escaner.includes("const MAX_FOTOS = 12;") && !/hasta 10|up to 10/.test(escaner));
  assert.ok(escaner.includes("onClick={camara ? () => setCamara(false) : cerrar}"));
  assert.ok(visor.includes("useBackClose(true, onSalir)") && visor.includes('setCam("old-app")'));
});
