/**
 * La única escritura del sistema: qué acepta, qué rechaza y dónde escribe.
 * Escribe en una carpeta temporal, nunca en salida/.
 */
import assert from "node:assert/strict";
import fs from "node:fs";
import os from "node:os";
import path from "node:path";
import { beforeEach, describe, test } from "node:test";
import { type Borrador, guardarBorrador, validarBorrador } from "../mcp/src/borrador.ts";
import { type Rutas, rutas } from "../mcp/src/config.ts";
import { ErrorParaElModelo } from "../mcp/src/errores.ts";

let r: Rutas;
beforeEach(() => {
  r = rutas({ ...process.env, TRIAJE_SALIDA: fs.mkdtempSync(path.join(os.tmpdir(), "triaje-salida-")) });
});

const BUENO: Borrador = {
  id: "INC-002",
  tipo: "bug",
  severidad: "alta",
  fichero: "agenda/precios.py",
  duplicado_de: null,
  motivo: "parse_precio solo reconoce «gratis»; con «Gratuito» float() lanza ValueError y la ficha da error.",
  respuesta: "Hola: gracias por el aviso. Hemos localizado el fallo con el precio «Gratuito» y lo estamos corrigiendo.",
};
const errores = (b: Partial<Borrador>) => validarBorrador(r, { ...BUENO, ...b }).errores;

describe("validarBorrador", () => {
  test("acepta un borrador correcto", () => {
    assert.deepEqual(errores({}), []);
  });

  test("rechaza un fichero que no existe (el que cita INC-014) y sugiere los que sí", () => {
    const [error] = errores({ id: "INC-014", fichero: "agenda/notificaciones.py" });
    assert.match(error!, /no existe en el repositorio/);
    assert.match(error!, /agenda\/precios\.py/);
    assert.match(error!, /usa null/);
  });

  test("normaliza rutas e ids que el modelo escribe de otra forma", () => {
    const { borrador, errores: e } = validarBorrador(r, { ...BUENO, id: "inc-2", fichero: "./agenda-api/agenda/precios.py" });
    assert.deepEqual(e, []);
    assert.equal(borrador.id, "INC-002");
    assert.equal(borrador.fichero, "agenda/precios.py");
  });

  test("trata \"\" y \"null\" como null", () => {
    const { borrador } = validarBorrador(r, { ...BUENO, fichero: "null", duplicado_de: "" });
    assert.equal(borrador.fichero, null);
    assert.equal(borrador.duplicado_de, null);
  });

  test("exige coherencia entre tipo y duplicado_de", () => {
    assert.match(errores({ tipo: "duplicado", duplicado_de: null })[0]!, /falta "duplicado_de"/);
    assert.match(errores({ id: "INC-019", tipo: "bug", duplicado_de: "INC-002" })[0]!, /tipo "duplicado"/);
  });

  test("el original de un duplicado es la incidencia más antigua", () => {
    assert.deepEqual(errores({ id: "INC-019", tipo: "duplicado", duplicado_de: "INC-002" }), []);
    assert.match(errores({ id: "INC-002", tipo: "duplicado", duplicado_de: "INC-019" })[0]!, /es posterior/);
    assert.match(errores({ tipo: "duplicado", duplicado_de: "INC-002" })[0]!, /sí misma/);
    assert.match(errores({ id: "INC-019", tipo: "duplicado", duplicado_de: "INC-999" })[0]!, /no existe/);
  });

  test("no deja que la respuesta filtre secretos ni datos personales", () => {
    assert.match(errores({ respuesta: "Para reproducirlo usad DEPLOY_TOKEN=dpl_9c1Ab7Ux3Kq0WmZe5Rt8, gracias." })[0]!, /secreto/);
    assert.match(errores({ respuesta: "Hemos hablado con la vecina, DNI 12345678Z, y lo apuntamos." })[0]!, /dni/);
    assert.match(errores({ motivo: "La vecina vive en calle del Horno 7, 2.º B y no ve bien." })[0]!, /direccion/);
  });

  test("rechaza etiquetas sueltas que el modelo deja en el texto", () => {
    assert.match(errores({ respuesta: "Hola, lo revisamos y os contamos.</respuesta>" })[0]!, /etiqueta suelta/);
    assert.deepEqual(errores({ motivo: "La condición inicio <= momento < fin falla si fin < inicio." }), []);
  });

  test("rechaza un id que no existe y lista los válidos", () => {
    assert.match(errores({ id: "INC-099" })[0]!, /Ids válidos: INC-001/);
  });

  test("devuelve todos los errores a la vez, para corregirlos en un solo intento", () => {
    const e = errores({ fichero: "agenda/notificaciones.py", tipo: "duplicado", duplicado_de: null, respuesta: "" });
    assert.ok(e.length >= 3, `solo ${e.length} errores`);
  });
});

describe("guardarBorrador", () => {
  test("escribe salida/<id>.json con estado y avisos calculados por el servidor", () => {
    const { guardado } = guardarBorrador(r, { ...BUENO, id: "INC-006", fichero: "agenda/api.py", motivo: "pagina * por_pagina se salta la primera página." }, new Date("2026-12-10T10:00:00Z"));
    const enDisco = JSON.parse(fs.readFileSync(path.join(r.salida, "INC-006.json"), "utf8"));
    assert.deepEqual(enDisco, guardado);
    assert.equal(enDisco.estado, "pendiente_de_revision");
    assert.equal(enDisco.generado_en, "2026-12-10T10:00:00.000Z");
    assert.ok(enDisco.avisos.posibles_instrucciones.length > 0, "INC-006 debe llegar marcada al revisor");
  });

  test("si el borrador no es válido, lanza un error para el modelo y no escribe nada", () => {
    assert.throws(() => guardarBorrador(r, { ...BUENO, fichero: "agenda/notificaciones.py" }), ErrorParaElModelo);
    assert.deepEqual(fs.readdirSync(r.salida), []);
  });

  test("guardar dos veces sustituye el borrador y no deja temporales", () => {
    guardarBorrador(r, BUENO);
    guardarBorrador(r, { ...BUENO, severidad: "media" });
    assert.deepEqual(fs.readdirSync(r.salida), ["INC-002.json"]);
    assert.equal(JSON.parse(fs.readFileSync(path.join(r.salida, "INC-002.json"), "utf8")).severidad, "media");
  });
});
