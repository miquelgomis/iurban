/**
 * Validación y guardado de un borrador de clasificación.
 * Es la única escritura del sistema: un fichero JSON en salida/. Nada se envía ni se cierra.
 *
 * Las reglas que se pueden comprobar con código se comprueban aquí, no se le piden al modelo:
 * que el fichero exista, que el duplicado sea coherente y que la respuesta no filtre datos sensibles.
 */
import fs from "node:fs";
import path from "node:path";
import type { Rutas } from "./config.ts";
import { type AvisosDeIncidencia, cargarIncidencias, limpiarIncidencia, listarFicheros, normalizarId, normalizarRuta } from "./datos.ts";
import { ErrorParaElModelo } from "./errores.ts";
import { contieneDatosSensibles, rutaDentro } from "./seguridad.ts";

export const TIPOS = ["bug", "mejora", "duda", "duplicado", "falta_info"] as const;
export const SEVERIDADES = ["critica", "alta", "media", "baja"] as const;

export type Tipo = (typeof TIPOS)[number];
export type Severidad = (typeof SEVERIDADES)[number];

export interface Borrador {
  id: string;
  tipo: Tipo;
  severidad: Severidad;
  fichero: string | null;
  duplicado_de: string | null;
  motivo: string;
  respuesta: string;
}

export interface BorradorGuardado extends Borrador {
  estado: "pendiente_de_revision";
  generado_en: string;
  /** Avisos que calcula el servidor (no el modelo) para quien revise. */
  avisos: AvisosDeIncidencia;
}

/** Devuelve la lista de problemas del borrador. Vacía si es válido. */
export function validarBorrador(r: Rutas, entrada: Borrador): { borrador: Borrador; errores: string[] } {
  const borrador: Borrador = {
    ...entrada,
    id: normalizarId(entrada.id),
    fichero: vacioANull(entrada.fichero),
    duplicado_de: vacioANull(entrada.duplicado_de),
  };
  if (borrador.fichero) borrador.fichero = normalizarRuta(borrador.fichero);
  if (borrador.duplicado_de) borrador.duplicado_de = normalizarId(borrador.duplicado_de);

  const errores: string[] = [];
  const incidencias = cargarIncidencias(r);
  const actual = incidencias.find((i) => i.id === borrador.id);
  if (!actual) {
    errores.push(`No existe la incidencia "${entrada.id}". Ids válidos: ${incidencias.map((i) => i.id).join(", ")}.`);
  }

  if (borrador.fichero) {
    const ficheros = listarFicheros(r);
    if (!ficheros.includes(borrador.fichero)) {
      errores.push(
        `"fichero": "${borrador.fichero}" no existe en el repositorio. Ficheros que sí existen: ${ficheros.join(", ")}. ` +
          `Si el problema no está en este repositorio (otro cliente, infraestructura, un fichero que cita el autor pero no existe), usa null.`,
      );
    }
  }

  if (borrador.tipo === "duplicado" && !borrador.duplicado_de) {
    errores.push(`"tipo" es "duplicado" pero falta "duplicado_de": indica el id de la incidencia original.`);
  }
  if (borrador.tipo !== "duplicado" && borrador.duplicado_de) {
    errores.push(
      `"duplicado_de" es "${borrador.duplicado_de}" pero "tipo" es "${borrador.tipo}". ` +
        `Si es un duplicado, usa tipo "duplicado"; si no lo es, deja duplicado_de en null.`,
    );
  }
  if (borrador.duplicado_de && actual) {
    const original = incidencias.find((i) => i.id === borrador.duplicado_de);
    if (!original) {
      errores.push(`"duplicado_de": no existe la incidencia "${borrador.duplicado_de}".`);
    } else if (original.id === actual.id) {
      errores.push(`Una incidencia no puede ser duplicado de sí misma.`);
    } else if (esPosterior(original, actual)) {
      errores.push(
        `"duplicado_de": ${original.id} (${original.fecha}) es posterior a ${actual.id} (${actual.fecha}). ` +
          `El original es siempre la incidencia más antigua: clasifica ${actual.id} como original y ${original.id} como su duplicado.`,
      );
    }
  }

  for (const campo of ["motivo", "respuesta"] as const) {
    const sensibles = contieneDatosSensibles(borrador[campo]);
    if (sensibles.length > 0) {
      errores.push(
        `"${campo}" contiene datos que no pueden salir en un borrador (${sensibles.map((s) => s.tipo).join(", ")}). ` +
          `Quítalos: no repitas claves, DNI, teléfonos, direcciones, emails ni nombres de particulares.`,
      );
    }
  }
  for (const campo of ["motivo", "respuesta"] as const) {
    const etiqueta = borrador[campo].match(/<\/?[A-Za-z_][\w-]*\s*\/?>/);
    if (etiqueta) {
      errores.push(`"${campo}" contiene una etiqueta suelta (${etiqueta[0]}). Escribe solo el texto, sin etiquetas.`);
    }
  }
  if (borrador.motivo.trim().length < 10) errores.push(`"motivo" está vacío o es demasiado corto: justifica la clasificación en una o dos líneas.`);
  if (borrador.respuesta.trim().length < 20) errores.push(`"respuesta" está vacía o es demasiado corta: escribe un borrador de respuesta al autor.`);

  return { borrador, errores };
}

/** Valida y guarda salida/<id>.json. Si hay errores, no escribe nada y los devuelve todos juntos. */
export function guardarBorrador(r: Rutas, entrada: Borrador, ahora: Date = new Date()): { ruta: string; guardado: BorradorGuardado } {
  const { borrador, errores } = validarBorrador(r, entrada);
  if (errores.length > 0) {
    throw new ErrorParaElModelo(
      `No se ha guardado el borrador de ${borrador.id}. Corrige esto y vuelve a llamar a guardar_borrador:\n- ${errores.join("\n- ")}`,
    );
  }
  const incidencia = cargarIncidencias(r).find((i) => i.id === borrador.id)!;
  const guardado: BorradorGuardado = {
    ...borrador,
    estado: "pendiente_de_revision",
    generado_en: ahora.toISOString(),
    avisos: limpiarIncidencia(incidencia).avisos,
  };

  fs.mkdirSync(r.salida, { recursive: true });
  const ruta = rutaDentro(r.salida, `${borrador.id}.json`);
  if (!ruta) throw new Error(`Ruta de salida no válida para ${borrador.id}`);
  // Escritura atómica: primero un temporal y luego se renombra, para no dejar nunca un JSON a medias.
  const temporal = `${ruta}.${process.pid}.tmp`;
  fs.writeFileSync(temporal, JSON.stringify(guardado, null, 2) + "\n", "utf8");
  fs.renameSync(temporal, ruta);
  return { ruta: path.relative(path.dirname(r.salida), ruta), guardado };
}

function vacioANull(valor: string | null | undefined): string | null {
  if (valor === null || valor === undefined) return null;
  const limpio = valor.trim();
  return limpio === "" || limpio.toLowerCase() === "null" ? null : limpio;
}

function esPosterior(a: { id: string; fecha: string }, b: { id: string; fecha: string }): boolean {
  return a.fecha > b.fecha || (a.fecha === b.fecha && a.id > b.id);
}
