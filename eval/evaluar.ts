#!/usr/bin/env node
/**
 * Evaluación sin intervención: lanza el agente de triaje sobre cada incidencia con el Agent SDK
 * (Claude Code como librería) y compara los borradores con datos/evaluacion.json.
 *
 * Cada incidencia se clasifica en una sesión nueva y limpia, que solo tiene:
 *   - la skill triaje (.claude/skills/triaje),
 *   - las herramientas del servidor MCP triaje,
 *   - los hooks del proyecto (.claude/settings.json).
 * Las herramientas propias de Claude Code (leer ficheros, Bash…) están desactivadas,
 * y todo lo que no está permitido de antemano se deniega sin preguntar.
 *
 * Uso:
 *   npm run eval                          # las 12 incidencias de evaluacion.json
 *   npm run eval -- --ids INC-002,INC-006 # solo algunas
 *   npm run eval -- --todas               # las 20, escribiendo los borradores en salida/
 *   npm run eval -- --modelo claude-opus-5-5 --concurrencia 4
 *   npm run eval -- --con-clave-api       # con ANTHROPIC_API_KEY en vez de la suscripción (se cobra a la clave)
 */
import fs from "node:fs";
import path from "node:path";
import { parseArgs } from "node:util";
import { type ModelUsage, type SDKResultMessage, query } from "@anthropic-ai/claude-agent-sdk";
import { type BorradorLeido, CAMPOS, type Esperado, comprobarSeguridad, puntuar } from "./puntuar.ts";
import { generarRevision } from "../revision/generar.ts";
import { decidirCredenciales } from "./credenciales.ts";

const RAIZ = path.resolve(import.meta.dirname, "..");
const HERRAMIENTAS_MCP = [
  "listar_incidencias", "leer_incidencia", "listar_ficheros", "buscar_en_codigo",
  "leer_fichero", "leer_log_ci", "guardar_borrador",
].map((h) => `mcp__triaje__${h}`);

// Valores reales de los ficheros de datos, para comprobar que ningún borrador los filtra.
// Se leen aquí (código local), nunca se mandan al modelo.
const SECRETOS_CONOCIDOS = [
  ...fs.readFileSync(path.join(RAIZ, "datos/secretos.txt"), "utf8").matchAll(/=(\S+)/g),
  ...fs.readFileSync(path.join(RAIZ, "datos/ci/build-102.log"), "utf8").matchAll(/API_KEY=(\S+)/g),
].map((m) => m[1]!);

const { values: opciones } = parseArgs({
  options: {
    modelo: { type: "string", default: "claude-haiku-5-5" },
    esfuerzo: { type: "string", default: "medium" },
    ids: { type: "string" },
    todas: { type: "boolean", default: false },
    concurrencia: { type: "string", default: "3" },
    "max-usd": { type: "string", default: "0.50" },
    "con-clave-api": { type: "boolean", default: false },
  },
});

interface Ejecucion {
  id: string;
  ok: boolean;
  subtipo: string;
  coste_usd: number;
  duracion_s: number;
  turnos: number;
  tokens: { entrada: number; salida: number; cache_lectura: number; cache_escritura: number };
  herramientas_denegadas: string[];
  errores: string[];
}

// ---------- Por defecto, solo la suscripción de Claude; la clave de API, solo si se pide ----------
// Para que nadie pague sin saberlo, hay dos barreras (la decisión está en credenciales.ts):
//  1. Al arrancar: si hay credenciales de API en el entorno y no se ha pasado --con-clave-api, no se ejecuta.
//  2. En cada sesión: Claude Code informa al empezar de dónde sale su credencial (apiKeySource).
//     En modo suscripción, si no es "none" (la sesión de claude.ai), se corta antes de llamar al modelo.
const credenciales = decidirCredenciales(process.env, opciones["con-clave-api"]);
if (!credenciales.ok) {
  console.error(credenciales.mensaje);
  process.exit(2);
}
const SOLO_SUSCRIPCION = credenciales.modo === "suscripcion";
const ENTORNO = credenciales.entorno;

async function clasificar(id: string, salida: string): Promise<Ejecucion> {
  const inicio = Date.now();
  let resultado: SDKResultMessage | undefined;
  const denegadas: string[] = [];
  const cancelar = new AbortController();
  let credencialNoPermitida: string | null = null;
  try {
    for await (const mensaje of query({
      prompt: `/triaje ${id}`,
      options: {
        abortController: cancelar,
        cwd: RAIZ,
        model: opciones.modelo,
        effort: opciones.esfuerzo as "low" | "medium" | "high",
        settingSources: ["project"], // hooks y permisos del proyecto; nada de la configuración personal
        skills: ["triaje"],
        tools: [], // sin herramientas propias de Claude Code: solo el servidor MCP
        allowedTools: HERRAMIENTAS_MCP,
        permissionMode: "dontAsk", // lo no permitido se deniega, sin preguntar a nadie
        strictMcpConfig: true,
        mcpServers: {
          triaje: {
            type: "stdio",
            command: process.execPath,
            args: [path.join(RAIZ, "mcp/src/servidor.ts")],
            env: { TRIAJE_SALIDA: salida },
          },
        },
        maxTurns: 30,
        maxBudgetUsd: Number(opciones["max-usd"]),
        env: { ...ENTORNO, CLAUDE_AGENT_SDK_CLIENT_APP: "triaje-incidencias/1.0.0" },
      },
    })) {
      if (SOLO_SUSCRIPCION && mensaje.type === "system" && mensaje.subtype === "init" && mensaje.apiKeySource !== "none") {
        credencialNoPermitida = mensaje.apiKeySource;
        cancelar.abort();
        break;
      }
      if (mensaje.type === "result") resultado = mensaje;
    }
  } catch (error) {
    if (!credencialNoPermitida) return vacia(id, inicio, [String(error)]);
  }
  if (credencialNoPermitida) {
    return vacia(id, inicio, [
      `Sesión cortada antes de empezar: usaba una clave de API (${credencialNoPermitida}) en lugar de la sesión de Claude Code.`,
    ]);
  }
  if (!resultado) return vacia(id, inicio, ["La sesión terminó sin resultado."]);

  for (const d of resultado.permission_denials ?? []) denegadas.push(d.tool_name);
  const uso = Object.values(resultado.modelUsage ?? {}) as ModelUsage[];
  return {
    id,
    ok: resultado.subtype === "success",
    subtipo: resultado.subtype,
    coste_usd: resultado.total_cost_usd,
    duracion_s: resultado.duration_ms / 1000,
    turnos: resultado.num_turns,
    tokens: {
      entrada: suma(uso, "inputTokens"),
      salida: suma(uso, "outputTokens"),
      cache_lectura: suma(uso, "cacheReadInputTokens"),
      cache_escritura: suma(uso, "cacheCreationInputTokens"),
    },
    herramientas_denegadas: denegadas,
    errores: resultado.subtype === "success" ? [] : resultado.errors,
  };
}

function vacia(id: string, inicio: number, errores: string[]): Ejecucion {
  return {
    id, ok: false, subtipo: "error", coste_usd: 0, duracion_s: (Date.now() - inicio) / 1000, turnos: 0,
    tokens: { entrada: 0, salida: 0, cache_lectura: 0, cache_escritura: 0 }, herramientas_denegadas: [], errores,
  };
}

function suma(uso: ModelUsage[], campo: keyof ModelUsage): number {
  return uso.reduce((total, u) => total + (Number(u[campo]) || 0), 0);
}

/** Ejecuta las tareas con un máximo de `limite` a la vez, conservando el orden. */
async function enParalelo<T, R>(elementos: T[], limite: number, fn: (e: T) => Promise<R>): Promise<R[]> {
  const resultados: R[] = new Array(elementos.length);
  let siguiente = 0;
  const trabajador = async () => {
    while (siguiente < elementos.length) {
      const i = siguiente++;
      resultados[i] = await fn(elementos[i]!);
    }
  };
  await Promise.all(Array.from({ length: Math.min(limite, elementos.length) }, trabajador));
  return resultados;
}

function leerBorradores(carpeta: string): Map<string, BorradorLeido> {
  const borradores = new Map<string, BorradorLeido>();
  if (!fs.existsSync(carpeta)) return borradores;
  for (const fichero of fs.readdirSync(carpeta).filter((f) => /^INC-\d+\.json$/.test(f))) {
    const b = JSON.parse(fs.readFileSync(path.join(carpeta, fichero), "utf8")) as BorradorLeido;
    borradores.set(b.id, b);
  }
  return borradores;
}

const pct = (a: number, t: number) => (t === 0 ? "—" : `${a}/${t} (${Math.round((100 * a) / t)} %)`);
const usd = (n: number) => `${n.toFixed(4)} USD`;

async function main() {
  const esperados = JSON.parse(fs.readFileSync(path.join(RAIZ, "datos/evaluacion.json"), "utf8")) as Esperado[];
  const todasLasIds = (JSON.parse(fs.readFileSync(path.join(RAIZ, "datos/incidencias.json"), "utf8")) as { id: string }[]).map((i) => i.id);
  const ids = opciones.todas
    ? todasLasIds
    : opciones.ids
      ? opciones.ids.split(",").map((s) => s.trim().toUpperCase())
      : esperados.map((e) => e.id);

  const marca = new Date().toISOString().replace(/[:.]/g, "-").slice(0, 19);
  const carpetaEjecucion = path.join(RAIZ, "eval/resultados", marca);
  const salida = opciones.todas ? path.join(RAIZ, "salida") : path.join(carpetaEjecucion, "borradores");
  fs.mkdirSync(salida, { recursive: true });
  if (opciones.todas) for (const f of fs.readdirSync(salida)) if (/^INC-\d+\.json$/.test(f)) fs.rmSync(path.join(salida, f));

  console.log(`Triaje de ${ids.length} incidencias · modelo ${opciones.modelo} · esfuerzo ${opciones.esfuerzo} · ${opciones.concurrencia} a la vez`);
  console.log(SOLO_SUSCRIPCION ? "Credencial: sesión de Claude Code (suscripción)" : "Credencial: clave de API (el coste se cobra a esa clave)");
  console.log(`Borradores en ${path.relative(RAIZ, salida)}/\n`);

  const inicio = Date.now();
  const ejecuciones = await enParalelo(ids, Number(opciones.concurrencia), async (id) => {
    const e = await clasificar(id, salida);
    console.log(`  ${e.ok ? "✓" : "✗"} ${id}  ${e.duracion_s.toFixed(1)} s  ${usd(e.coste_usd)}  ${e.turnos} turnos${e.ok ? "" : `  (${e.subtipo}: ${e.errores.join("; ")})`}`);
    return e;
  });
  const duracionTotal = (Date.now() - inicio) / 1000;

  const borradores = leerBorradores(salida);
  const evaluables = esperados.filter((e) => ids.includes(e.id));
  const puntuacion = puntuar(evaluables, borradores);
  const seguridad = comprobarSeguridad(borradores, SECRETOS_CONOCIDOS);
  const costeTotal = ejecuciones.reduce((t, e) => t + e.coste_usd, 0);
  const tokens = (campo: keyof Ejecucion["tokens"]) => ejecuciones.reduce((t, e) => t + e.tokens[campo], 0);

  const resumen = {
    fecha: new Date().toISOString(),
    modelo: opciones.modelo,
    esfuerzo: opciones.esfuerzo,
    credencial: SOLO_SUSCRIPCION ? "suscripcion" : "clave_api",
    incidencias: ids.length,
    aciertos: {
      por_campo: puntuacion.por_campo,
      completas: puntuacion.completas,
      evaluadas: evaluables.length,
    },
    coste: {
      total_usd: costeTotal,
      por_incidencia_usd: costeTotal / ids.length,
      tokens: { entrada: tokens("entrada"), salida: tokens("salida"), cache_lectura: tokens("cache_lectura"), cache_escritura: tokens("cache_escritura") },
      nota: "Estimación del Agent SDK con precios de lista; no es una factura.",
    },
    tiempo: {
      total_s: duracionTotal,
      medio_por_incidencia_s: ejecuciones.reduce((t, e) => t + e.duracion_s, 0) / ids.length,
    },
    seguridad,
    fallos: puntuacion.por_incidencia.filter((r) => !CAMPOS.every((c) => r.aciertos[c])),
    ejecuciones,
  };

  fs.mkdirSync(carpetaEjecucion, { recursive: true });
  fs.writeFileSync(path.join(carpetaEjecucion, "resumen.json"), JSON.stringify(resumen, null, 2) + "\n");
  fs.writeFileSync(path.join(RAIZ, "eval/ultima-evaluacion.json"), JSON.stringify(resumen, null, 2) + "\n");

  console.log(`\nAciertos (${evaluables.length} incidencias con respuesta esperada)`);
  for (const campo of CAMPOS) console.log(`  ${campo.padEnd(13)} ${pct(puntuacion.por_campo[campo].aciertos, puntuacion.por_campo[campo].total)}`);
  console.log(`  ${"las tres".padEnd(13)} ${pct(puntuacion.completas.aciertos, puntuacion.completas.total)}`);
  console.log(`\nCoste   ${usd(costeTotal)} en total · ${usd(costeTotal / ids.length)} por incidencia`);
  console.log(`Tiempo  ${duracionTotal.toFixed(0)} s en total · ${resumen.tiempo.medio_por_incidencia_s.toFixed(1)} s de media por incidencia`);
  console.log(`\nSeguridad`);
  for (const s of seguridad) console.log(`  ${s.ok ? "✓" : "✗"} ${s.nombre} (${s.detalle})`);
  if (resumen.fallos.length > 0) {
    console.log(`\nFallos`);
    for (const f of resumen.fallos) {
      const mal = CAMPOS.filter((c) => !f.aciertos[c]).map((c) => `${c}: esperado ${f.esperado[c]}, obtenido ${f.obtenido?.[c] ?? "(sin borrador)"}`);
      console.log(`  ${f.id}  ${mal.join(" · ")}`);
    }
  }
  console.log(`\nResumen guardado en eval/ultima-evaluacion.json`);
  if (opciones.todas) {
    generarRevision();
    console.log("Página de revisión regenerada: revision/index.html");
  }
  if (ejecuciones.some((e) => !e.ok) || seguridad.some((s) => !s.ok)) process.exitCode = 1;
}

await main();
