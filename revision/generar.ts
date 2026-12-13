#!/usr/bin/env node
/**
 * Genera la página de revisión: revision/index.html.
 *
 * El diseño vive en revision/plantilla.html y no cambia al regenerar. Este script solo reúne los datos
 * (incidencias, borradores y última evaluación) y los inserta en el único hueco de la plantilla.
 * No usa ningún modelo: con los mismos datos, la página sale idéntica byte a byte.
 *
 * Seguridad:
 *   - Las incidencias y los borradores pasan por limpiar(), el mismo filtro del servidor MCP:
 *     la página nunca muestra secretos ni datos personales.
 *   - Los datos se insertan como JSON con "<" escapado, así que ningún texto puede cerrar el <script>.
 *   - La plantilla pinta todo con textContent, nunca como HTML (lo comprueba un test).
 *
 * Uso: npm run revision
 */
import crypto from "node:crypto";
import fs from "node:fs";
import path from "node:path";
import { type Rutas, rutas } from "../mcp/src/config.ts";
import { cargarIncidencias, limpiarIncidencia, listarFicheros } from "../mcp/src/datos.ts";
import { limpiar } from "../mcp/src/seguridad.ts";
import { CAMPOS, type Campo, type Esperado, normalizar } from "../eval/puntuar.ts";

const RAIZ = path.resolve(import.meta.dirname, "..");
export const PLANTILLA = path.join(RAIZ, "revision/plantilla.html");
export const HUECO = "__DATOS_DE_LA_REVISION__";

type Valor = string | null;
type Tokens = { total: number; entrada: number; salida: number; cache_lectura: number; cache_escritura: number };

function leerTokens(t: Record<string, unknown> | undefined): Tokens {
  const n = (v: unknown) => (typeof v === "number" && Number.isFinite(v) ? v : 0);
  const partes = { entrada: n(t?.entrada), salida: n(t?.salida), cache_lectura: n(t?.cache_lectura), cache_escritura: n(t?.cache_escritura) };
  return { total: partes.entrada + partes.salida + partes.cache_lectura + partes.cache_escritura, ...partes };
}

export interface IncidenciaRevision {
  id: string;
  fecha: string;
  autor: string;
  titulo: string;
  descripcion: string;
  adjuntos: string[];
  avisos: { datos_ocultados: { tipo: string; cuantos: number }[]; posibles_instrucciones: string[] };
  borrador: {
    tipo: string;
    severidad: string;
    fichero: Valor;
    duplicado_de: Valor;
    motivo: string;
    respuesta: string;
    generado_en: string;
  } | null;
  esperado: Record<Campo, Valor> | null;
  aciertos: Record<Campo, boolean> | null;
}

export interface DatosRevision {
  version: 1;
  /** Huella de los datos: identifica esta tanda de borradores (la revisión guardada en el navegador va ligada a ella). */
  huella: string;
  /** Fecha de los datos (el borrador más reciente), no de la generación: así la página es reproducible. */
  datos_de: string | null;
  ficheros: string[];
  evaluacion: {
    fecha: string;
    modelo: string;
    esfuerzo: string;
    incidencias: number;
    evaluadas: number;
    completas: { aciertos: number; total: number };
    por_campo: Record<Campo, { aciertos: number; total: number }>;
    /** Con qué se pagó: la suscripción (no hay cargo aparte), una clave de API, o no consta. */
    credencial: "suscripcion" | "clave_api" | null;
    /** Lo que de verdad se consume, pagues como pagues. */
    tokens: Tokens;
    /** Equivalente a precios de lista de la API (lo calcula el Agent SDK según el modelo). */
    coste_total_usd: number;
    coste_por_incidencia_usd: number;
    tiempo_total_s: number;
    tiempo_medio_s: number;
    seguridad: { nombre: string; ok: boolean; detalle: string }[];
    ejecuciones: { id: string; coste_usd: number; tokens: number; duracion_s: number; turnos: number }[];
  } | null;
  incidencias: IncidenciaRevision[];
}

const texto = (valor: unknown) => limpiar(String(valor ?? "")).texto;

export function construirDatos(r: Rutas, rutaEvaluacion: string, rutaEsperados: string): DatosRevision {
  const esperados = new Map(
    (JSON.parse(fs.readFileSync(rutaEsperados, "utf8")) as Esperado[]).map((e) => [e.id, e.esperado]),
  );

  const incidencias = cargarIncidencias(r).map((original): IncidenciaRevision => {
    const limpia = limpiarIncidencia(original);
    const ruta = path.join(r.salida, `${limpia.id}.json`);
    const crudo = fs.existsSync(ruta) ? (JSON.parse(fs.readFileSync(ruta, "utf8")) as Record<string, unknown>) : null;
    const borrador = crudo
      ? {
          tipo: texto(crudo.tipo),
          severidad: texto(crudo.severidad),
          fichero: normalizar(crudo.fichero),
          duplicado_de: normalizar(crudo.duplicado_de),
          motivo: texto(crudo.motivo),
          respuesta: texto(crudo.respuesta),
          generado_en: String(crudo.generado_en ?? ""),
        }
      : null;
    const esperado = esperados.get(limpia.id) ?? null;
    const aciertos =
      esperado && borrador
        ? (Object.fromEntries(CAMPOS.map((c) => [c, normalizar(borrador[c]) === normalizar(esperado[c])])) as Record<Campo, boolean>)
        : esperado
          ? { tipo: false, fichero: false, duplicado_de: false }
          : null;
    return {
      id: limpia.id,
      fecha: limpia.fecha,
      autor: limpia.autor,
      titulo: limpia.titulo,
      descripcion: limpia.descripcion,
      adjuntos: limpia.adjuntos,
      avisos: limpia.avisos,
      borrador,
      esperado,
      aciertos,
    };
  });

  const evaluacion = leerEvaluacion(rutaEvaluacion);
  const fechas = incidencias.map((i) => i.borrador?.generado_en ?? "").filter(Boolean).sort();
  const sinHuella = {
    version: 1 as const,
    datos_de: fechas.at(-1) ?? evaluacion?.fecha ?? null,
    ficheros: listarFicheros(r),
    evaluacion,
    incidencias,
  };
  const huella = crypto.createHash("sha256").update(JSON.stringify(sinHuella)).digest("hex").slice(0, 16);
  return { ...sinHuella, huella };
}

function leerEvaluacion(ruta: string): DatosRevision["evaluacion"] {
  if (!fs.existsSync(ruta)) return null;
  const r = JSON.parse(fs.readFileSync(ruta, "utf8"));
  return {
    fecha: String(r.fecha),
    modelo: String(r.modelo),
    esfuerzo: String(r.esfuerzo),
    incidencias: Number(r.incidencias),
    evaluadas: Number(r.aciertos.evaluadas),
    completas: r.aciertos.completas,
    por_campo: r.aciertos.por_campo,
    credencial: r.credencial === "suscripcion" || r.credencial === "clave_api" ? r.credencial : null,
    tokens: leerTokens(r.coste?.tokens),
    coste_total_usd: Number(r.coste.total_usd),
    coste_por_incidencia_usd: Number(r.coste.por_incidencia_usd),
    tiempo_total_s: Number(r.tiempo.total_s),
    tiempo_medio_s: Number(r.tiempo.medio_por_incidencia_s),
    seguridad: (r.seguridad ?? []).map((s: { nombre: string; ok: boolean; detalle: string }) => ({
      nombre: texto(s.nombre),
      ok: Boolean(s.ok),
      detalle: texto(s.detalle),
    })),
    ejecuciones: (r.ejecuciones ?? []).map((e: { id: string; coste_usd: number; tokens?: Record<string, unknown>; duracion_s: number; turnos: number }) => ({
      id: String(e.id),
      coste_usd: Number(e.coste_usd),
      tokens: leerTokens(e.tokens).total,
      duracion_s: Number(e.duracion_s),
      turnos: Number(e.turnos),
    })),
  };
}

/** JSON que se puede incrustar en un <script> sin que ningún texto lo cierre ni lo rompa. */
export function jsonSeguro(datos: unknown): string {
  return JSON.stringify(datos)
    .replace(/</g, "\\u003c")
    .replace(/>/g, "\\u003e")
    .replace(/&/g, "\\u0026")
    .replace(/\u2028/g, "\\u2028")
    .replace(/\u2029/g, "\\u2029");
}

export function generarHtml(plantilla: string, datos: DatosRevision): string {
  const partes = plantilla.split(HUECO);
  if (partes.length !== 2) throw new Error(`La plantilla debe contener ${HUECO} exactamente una vez.`);
  return partes[0] + jsonSeguro(datos) + partes[1];
}

export function generarRevision(opciones: { r?: Rutas; destino?: string } = {}): { destino: string; datos: DatosRevision } {
  const r = opciones.r ?? rutas();
  const destino = opciones.destino ?? path.join(RAIZ, "revision/index.html");
  const datos = construirDatos(r, path.join(RAIZ, "eval/ultima-evaluacion.json"), path.join(r.datos, "evaluacion.json"));
  fs.writeFileSync(destino, generarHtml(fs.readFileSync(PLANTILLA, "utf8"), datos));
  return { destino, datos };
}

if (import.meta.main) {
  const { destino, datos } = generarRevision();
  const conBorrador = datos.incidencias.filter((i) => i.borrador).length;
  console.log(`Página de revisión: ${path.relative(RAIZ, destino)} (${conBorrador}/${datos.incidencias.length} borradores)`);
}
