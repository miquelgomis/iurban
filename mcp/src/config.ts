/**
 * Dónde están los datos y dónde se guardan los borradores.
 * Por defecto, las carpetas datos/ y salida/ de la raíz del repositorio.
 * Los tests cambian las rutas con TRIAJE_DATOS y TRIAJE_SALIDA para no tocar salida/.
 */
import path from "node:path";
import { fileURLToPath } from "node:url";

const RAIZ = path.resolve(path.dirname(fileURLToPath(import.meta.url)), "../..");

export interface Rutas {
  /** Carpeta con todos los datos de entrada. */
  datos: string;
  /** Código del servicio que se analiza (agenda-api). */
  repositorio: string;
  /** Logs del CI. */
  ci: string;
  /** Fichero con las incidencias. */
  incidencias: string;
  /** Única carpeta en la que el servidor escribe. */
  salida: string;
}

export function rutas(entorno: NodeJS.ProcessEnv = process.env): Rutas {
  const datos = path.resolve(entorno.TRIAJE_DATOS ?? path.join(RAIZ, "datos"));
  return {
    datos,
    repositorio: path.join(datos, "agenda-api"),
    ci: path.join(datos, "ci"),
    incidencias: path.join(datos, "incidencias.json"),
    salida: path.resolve(entorno.TRIAJE_SALIDA ?? path.join(RAIZ, "salida")),
  };
}
