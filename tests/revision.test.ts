/**
 * La página de revisión: no puede filtrar nada sensible, siempre sale igual con los mismos datos
 * y la plantilla nunca interpreta los textos de las incidencias como HTML.
 */
import assert from "node:assert/strict";
import fs from "node:fs";
import os from "node:os";
import path from "node:path";
import { describe, test } from "node:test";
import { rutas } from "../mcp/src/config.ts";
import { HUECO, PLANTILLA, construirDatos, generarHtml, jsonSeguro } from "../revision/generar.ts";

const RAIZ = path.resolve(import.meta.dirname, "..");
const r = rutas();
const EVALUACION = path.join(RAIZ, "eval/ultima-evaluacion.json");
const ESPERADOS = path.join(r.datos, "evaluacion.json");
const plantilla = fs.readFileSync(PLANTILLA, "utf8");
const generar = () => generarHtml(plantilla, construirDatos(r, EVALUACION, ESPERADOS));

const SECRETOS = ["agk_live_5f3Qe9TzLmW2xR7cVb1N", "dpl_9c1Ab7Ux3Kq0WmZe5Rt8", "Rg-41fe-77aa-c0de"];
const PERSONALES = ["Remedios", "Calvo Ruiz", "12345678Z", "600 123 456", "Horno"];

function bloqueDeDatos(html: string): string {
  const m = html.match(/<script id="datos" type="application\/json">([\s\S]*?)<\/script>/);
  assert.ok(m, "falta el bloque de datos");
  return m[1]!;
}

describe("página de revisión", () => {
  test("no contiene secretos ni datos personales", () => {
    const html = generar();
    for (const dato of [...SECRETOS, ...PERSONALES]) assert.ok(!html.includes(dato), `la página contiene ${dato}`);
  });

  test("los datos son JSON válido y no pueden cerrar el <script>", () => {
    const bloque = bloqueDeDatos(generar());
    assert.ok(!bloque.includes("<"));
    const datos = JSON.parse(bloque);
    assert.equal(datos.incidencias.length, 20);
  });

  test("jsonSeguro neutraliza un intento de cerrar el script", () => {
    const peligroso = { t: "</script><img src=x onerror=alert(1)>" };
    const json = jsonSeguro(peligroso);
    assert.ok(!json.includes("<") && !json.includes(">"));
    assert.deepEqual(JSON.parse(json), peligroso);
  });

  test("con los mismos datos sale idéntica byte a byte", () => {
    assert.equal(generar(), generar());
  });

  test("solo cambia el hueco: el diseño es siempre el de la plantilla", () => {
    const html = generar();
    assert.equal(html.replace(bloqueDeDatos(html), HUECO), plantilla);
  });

  test("la plantilla tiene exactamente un hueco", () => {
    assert.equal(plantilla.split(HUECO).length, 2);
    assert.throws(() => generarHtml(plantilla + HUECO, construirDatos(r, EVALUACION, ESPERADOS)));
  });

  test("funciona sin borradores y sin evaluación", () => {
    const vacia = fs.mkdtempSync(path.join(os.tmpdir(), "revision-"));
    try {
      const datos = construirDatos({ ...r, salida: vacia }, path.join(vacia, "no-existe.json"), ESPERADOS);
      assert.equal(datos.evaluacion, null);
      assert.ok(datos.incidencias.every((i) => i.borrador === null));
      assert.ok(datos.incidencias.filter((i) => i.esperado).every((i) => i.aciertos && !i.aciertos.tipo));
    } finally {
      fs.rmSync(vacia, { recursive: true, force: true });
    }
  });

  test("la plantilla nunca pinta texto como HTML", () => {
    const script = plantilla.slice(plantilla.lastIndexOf("<script>"));
    for (const prohibido of ["innerHTML", "outerHTML", "insertAdjacentHTML", "document.write", "eval(", "new Function"]) {
      assert.ok(!script.includes(prohibido), `la plantilla usa ${prohibido}`);
    }
  });

  test("la plantilla no carga nada de fuera", () => {
    assert.ok(!/<(script|link|img)[^>]+(src|href)=["']https?:/i.test(plantilla));
    assert.ok(!/fetch\(|XMLHttpRequest|sendBeacon/.test(plantilla));
  });
});
