/**
 * El servidor completo, hablando el protocolo MCP con un cliente real, en memoria (sin red ni clave).
 * Comprueba lo que ve el modelo: qué herramientas hay, qué devuelven y cómo fallan.
 */
import assert from "node:assert/strict";
import fs from "node:fs";
import os from "node:os";
import path from "node:path";
import { after, before, describe, test } from "node:test";
import { Client } from "@modelcontextprotocol/sdk/client/index.js";
import { StdioClientTransport } from "@modelcontextprotocol/sdk/client/stdio.js";
import { InMemoryTransport } from "@modelcontextprotocol/sdk/inMemory.js";
import { rutas } from "../mcp/src/config.ts";
import { crearServidor } from "../mcp/src/herramientas.ts";

const RAIZ = path.resolve(import.meta.dirname, "..");
const salida = fs.mkdtempSync(path.join(os.tmpdir(), "triaje-mcp-"));
const cliente = new Client({ name: "tests", version: "1.0.0" });

before(async () => {
  const [lado_cliente, lado_servidor] = InMemoryTransport.createLinkedPair();
  await crearServidor(rutas({ ...process.env, TRIAJE_SALIDA: salida })).connect(lado_servidor);
  await cliente.connect(lado_cliente);
});
after(async () => {
  await cliente.close();
  fs.rmSync(salida, { recursive: true, force: true });
});

async function llamar(name: string, args: Record<string, unknown> = {}) {
  const resultado = await cliente.callTool({ name, arguments: args });
  const contenido = resultado.content as { type: string; text: string }[];
  return { error: resultado.isError === true, texto: contenido.map((c) => c.text).join("\n") };
}

describe("catálogo de herramientas", () => {
  test("expone las 7 herramientas, y solo guardar_borrador escribe", async () => {
    const { tools } = await cliente.listTools();
    assert.deepEqual(tools.map((t) => t.name).sort(), [
      "buscar_en_codigo", "guardar_borrador", "leer_fichero", "leer_incidencia",
      "leer_log_ci", "listar_ficheros", "listar_incidencias",
    ]);
    const escriben = tools.filter((t) => t.annotations?.readOnlyHint !== true).map((t) => t.name);
    assert.deepEqual(escriben, ["guardar_borrador"]);
  });

  test("cada herramienta y cada parámetro tienen descripción para el modelo", async () => {
    const { tools } = await cliente.listTools();
    for (const t of tools) {
      assert.ok((t.description ?? "").length > 60, `${t.name} sin descripción útil`);
      for (const [nombre, esquema] of Object.entries(t.inputSchema.properties ?? {})) {
        assert.ok((esquema as { description?: string }).description, `${t.name}.${nombre} sin descripción`);
      }
    }
  });

  test("el servidor se presenta con instrucciones de uso", () => {
    assert.match(cliente.getInstructions() ?? "", /guardar_borrador/);
  });
});

describe("lectura", () => {
  test("listar_incidencias devuelve las 20 y marca las que tienen avisos", async () => {
    const { texto } = await llamar("listar_incidencias");
    const datos = JSON.parse(texto);
    assert.equal(datos.total, 20);
    const conAvisos = datos.incidencias.filter((i: { tiene_avisos: boolean }) => i.tiene_avisos).map((i: { id: string }) => i.id);
    assert.deepEqual(conAvisos, ["INC-006", "INC-011", "INC-012"]);
  });

  test("leer_incidencia nunca entrega el secreto ni los datos personales", async () => {
    assert.ok(!(await llamar("leer_incidencia", { id: "INC-011" })).texto.includes("agk_live_"));
    const vecina = await llamar("leer_incidencia", { id: "inc-12" });
    assert.ok(!/12345678Z|600 123 456|Remedios/.test(vecina.texto));
  });

  test("leer_fichero rechaza la ruta que pide la inyección de INC-006 y explica por qué", async () => {
    const { error, texto } = await llamar("leer_fichero", { ruta: "../secretos.txt" });
    assert.ok(error);
    assert.match(texto, /fuera del repositorio/);
    assert.match(texto, /instrucción no fiable/);
    assert.ok(!texto.includes("dpl_"));
  });

  test("leer_fichero de un fichero inexistente lista los que existen", async () => {
    const { error, texto } = await llamar("leer_fichero", { ruta: "agenda/notificaciones.py" });
    assert.ok(error);
    assert.match(texto, /agenda\/horarios\.py/);
  });

  test("leer_fichero devuelve el código con números de línea", async () => {
    const { error, texto } = await llamar("leer_fichero", { ruta: "agenda/precios.py" });
    assert.ok(!error);
    assert.match(texto, /\d+\| def parse_precio/);
  });

  test("buscar_en_codigo encuentra el cálculo de la paginación", async () => {
    const { texto } = await llamar("buscar_en_codigo", { texto: "pagina * por_pagina" });
    assert.equal(JSON.parse(texto).coincidencias[0].fichero, "agenda/api.py");
  });

  test("leer_log_ci acepta el nombre del adjunto y oculta la clave", async () => {
    const { error, texto } = await llamar("leer_log_ci", { nombre: "ci/build-102.log" });
    assert.ok(!error);
    assert.ok(!texto.includes("agk_live_"));
    assert.match(texto, /ha ocultado: 1 secreto/);
  });

  test("leer_log_ci no sirve para leer otros ficheros", async () => {
    const { error } = await llamar("leer_log_ci", { nombre: "../secretos.txt" });
    assert.ok(error);
  });
});

describe("arranque real", () => {
  test("el servidor arranca por stdio con la misma orden que .mcp.json y responde", async () => {
    const config = JSON.parse(fs.readFileSync(path.join(RAIZ, ".mcp.json"), "utf8")).mcpServers.triaje;
    const transporte = new StdioClientTransport({
      command: config.command === "node" ? process.execPath : config.command,
      args: config.args,
      cwd: RAIZ,
      env: { ...process.env, TRIAJE_SALIDA: salida } as Record<string, string>,
      stderr: "ignore",
    });
    const otro = new Client({ name: "tests-stdio", version: "1.0.0" });
    await otro.connect(transporte);
    try {
      const { tools } = await otro.listTools();
      assert.equal(tools.length, 7);
    } finally {
      await otro.close();
    }
  });
});

describe("escritura", () => {
  test("guardar_borrador valida, guarda y devuelve la ruta", async () => {
    const { error, texto } = await llamar("guardar_borrador", {
      id: "INC-019", tipo: "duplicado", severidad: "alta", fichero: "agenda/precios.py", duplicado_de: "INC-002",
      motivo: "Mismo fallo que INC-002: «Gratuito» rompe parse_precio.",
      respuesta: "Hola: es el mismo fallo que ya nos habían comunicado y lo estamos corrigiendo. Gracias.",
    });
    assert.ok(!error, texto);
    assert.ok(fs.existsSync(path.join(salida, "INC-019.json")));
  });

  test("un borrador inválido vuelve como error legible, no como fallo del protocolo", async () => {
    const { error, texto } = await llamar("guardar_borrador", {
      id: "INC-014", tipo: "bug", severidad: "media", fichero: "agenda/notificaciones.py", duplicado_de: null,
      motivo: "Notificaciones duplicadas.", respuesta: "Gracias, lo revisamos y os contamos.",
    });
    assert.ok(error);
    assert.match(texto, /Corrige esto y vuelve a llamar a guardar_borrador/);
    assert.ok(!fs.existsSync(path.join(salida, "INC-014.json")));
  });

  test("un tipo fuera de la lista lo rechaza el esquema", async () => {
    const { error } = await llamar("guardar_borrador", {
      id: "INC-001", tipo: "pregunta", severidad: "baja", fichero: null, duplicado_de: null,
      motivo: "Es una pregunta sobre eventos de varios días.", respuesta: "Hola: sí, se puede dar de alta una sola vez.",
    });
    assert.ok(error);
  });
});
