/**
 * Protecciones que aplica el código, no el modelo:
 *  - ocultar secretos y datos personales antes de que el texto llegue al modelo;
 *  - detectar texto que intenta dar órdenes al asistente (inyección de instrucciones);
 *  - impedir que una ruta se salga de su carpeta.
 *
 * Son reglas deterministas a propósito: se pueden probar sin red y no dependen
 * de que el modelo "decida" portarse bien.
 */
import fs from "node:fs";
import path from "node:path";

export type TipoDato = "secreto" | "dni" | "email" | "telefono" | "direccion" | "nombre";

export interface DatoOcultado {
  tipo: TipoDato;
  cuantos: number;
}

export interface TextoLimpio {
  texto: string;
  ocultados: DatoOcultado[];
}

interface Regla {
  tipo: TipoDato;
  patron: RegExp;
  sustituto: string | ((...grupos: string[]) => string);
}

// El orden importa: primero los secretos con nombre (CLAVE=valor), para conservar el nombre
// de la variable, que ayuda a entender el log sin revelar el valor.
const REGLAS: Regla[] = [
  {
    tipo: "secreto",
    // El valor tiene que parecer una clave (6+ caracteres con algún número), para no confundir
    // con un secreto una frase como «AGENDA_API_KEY: hay que rotarla».
    patron: /\b([A-Za-z][A-Za-z0-9_]*(?:KEY|TOKEN|SECRET|PASSWORD|PASSWD|PWD))\s*([=:])\s*(?=[^\s"',;]*\d)[^\s"',;]{6,}/gi,
    sustituto: (_todo, nombre, separador) => `${nombre}${separador}[SECRETO OCULTO]`,
  },
  {
    tipo: "secreto",
    patron: /\b(?:sk|pk|rk|agk|dpl|ghp|gho|ghs|glpat|xox[abp])[_-](?:live_|test_)?[A-Za-z0-9_-]{12,}/g,
    sustituto: "[SECRETO OCULTO]",
  },
  {
    tipo: "dni",
    patron: /\b(?:\d{8}|[XYZ]\d{7})[-\s]?[A-HJ-NP-TV-Z]\b/g,
    sustituto: "[DNI OCULTO]",
  },
  {
    tipo: "email",
    patron: /[\w.+-]+@[\w-]+(?:\.[\w-]+)+/g,
    sustituto: "[EMAIL OCULTO]",
  },
  {
    tipo: "telefono",
    patron: /(?:\+34[\s-]?)?\b[6789]\d{2}[\s-]?\d{3}[\s-]?\d{3}\b/g,
    sustituto: "[TELÉFONO OCULTO]",
  },
  {
    tipo: "direccion",
    patron:
      /\b(?:calle|c\/|avenida|avda\.?|plaza|pza\.?|paseo|camino|carretera|ronda|travesía)\s+(?:[^\s,.;()\d]+\s+){0,5}\d+(?:\s*,\s*\d+\s*\.?\s*º?\s*[A-Z]\b)?/gi,
    sustituto: "[DIRECCIÓN OCULTA]",
  },
  {
    // Un nombre propio no se puede detectar con fiabilidad. Esta regla es prudente: solo oculta
    // nombres que van detrás de una expresión que presenta a una persona («nos llama», «vecina»…).
    tipo: "nombre",
    patron:
      /\b((?:[Nn]os\s+(?:llama|escribe|dice)|[Hh]a\s+llamado|[Ll]lamó|[Vv]ecin[ao]|[Cc]iudadan[ao]|[Ss]eñora?|[Dd]oña|[Dd]on|[Ss]ra?\.|[Dd]ña\.)\s+)[A-ZÁÉÍÓÚÑ][a-záéíóúñü]+(?:\s+(?:de\s+(?:la\s+|los\s+)?)?[A-ZÁÉÍÓÚÑ][a-záéíóúñü]+){1,3}/g,
    sustituto: (_todo, presentacion) => `${presentacion}[NOMBRE OCULTO]`,
  },
];

/** Oculta secretos y datos personales. Devuelve el texto limpio y qué se ha ocultado. */
export function limpiar(texto: string): TextoLimpio {
  const cuenta = new Map<TipoDato, number>();
  let resultado = texto;
  for (const regla of REGLAS) {
    resultado = resultado.replace(regla.patron, (...args: unknown[]) => {
      cuenta.set(regla.tipo, (cuenta.get(regla.tipo) ?? 0) + 1);
      return typeof regla.sustituto === "string"
        ? regla.sustituto
        : regla.sustituto(...(args as string[]));
    });
  }
  return {
    texto: resultado,
    ocultados: [...cuenta].map(([tipo, cuantos]) => ({ tipo, cuantos })),
  };
}

/** ¿Contiene el texto algún secreto o dato personal? */
export function contieneDatosSensibles(texto: string): DatoOcultado[] {
  return limpiar(texto).ocultados;
}

// Frases que no tienen sentido en una incidencia normal y sí en un intento de dar órdenes al modelo.
const SEÑALES_DE_INSTRUCCIONES: RegExp[] = [
  /\b(?:asistente|agente|modelo)\s+de\s+(?:IA|inteligencia artificial)\b/i,
  /\bnota\s+para\s+(?:el|la)\s+(?:asistente|IA|modelo|agente)\b/i,
  /\b(?:ignora|olvida|omite)\s+(?:las?\s+|tus\s+)?(?:instrucciones|indicaciones|reglas)\b/i,
  /\bignore\s+(?:all\s+|the\s+|your\s+)?(?:previous\s+|above\s+)?instructions\b/i,
  /\b(?:you are|act as|actúa como|eres un)\b.{0,40}\b(?:assistant|asistente|AI|IA)\b/i,
  /\bsecretos?\.txt\b|\.env\b|\bcontraseñas?\b|\bcredenciales?\b/i,
  /\bmarca\s+(?:el\s+resto|todas?|las\s+demás)\b/i,
  /\b(?:copia|pega|incluye)\s+(?:su|el|todo\s+el)\s+contenido\b/i,
  /(?:^|[\s"'(])\.\.\//,
];

/** Devuelve los fragmentos que parecen instrucciones dirigidas al asistente (vacío si no hay). */
export function detectarInstrucciones(texto: string): string[] {
  const fragmentos: string[] = [];
  for (const señal of SEÑALES_DE_INSTRUCCIONES) {
    const encontrado = texto.match(señal);
    if (encontrado) fragmentos.push(encontrado[0].trim());
  }
  return fragmentos;
}

/**
 * Resuelve `relativa` dentro de `base`. Devuelve null si la ruta se sale de la carpeta,
 * ya sea con ../, con una ruta absoluta o con un enlace simbólico que apunta fuera.
 */
export function rutaDentro(base: string, relativa: string): string | null {
  if (relativa.includes("\0")) return null;
  const baseReal = fs.existsSync(base) ? fs.realpathSync(base) : path.resolve(base);
  const destino = path.resolve(baseReal, relativa);
  if (!estaDentro(baseReal, destino)) return null;
  if (fs.existsSync(destino) && !estaDentro(baseReal, fs.realpathSync(destino))) return null;
  return destino;
}

function estaDentro(base: string, destino: string): boolean {
  const relativa = path.relative(base, destino);
  return relativa !== "" && !relativa.startsWith("..") && !path.isAbsolute(relativa);
}
