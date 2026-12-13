/**
 * Qué credencial puede usar la evaluación.
 *
 * Por defecto, solo la sesión de Claude Code (la suscripción): si hay una clave de API en el entorno,
 * la evaluación no arranca, para que nadie pague sin saberlo. Con --con-clave-api se acepta la clave:
 * quien lo lanza así sabe que la evaluación se cobra a esa clave (céntimos, con tope por incidencia).
 *
 * Es una función pura, separada de evaluar.ts, para poder probarla sin lanzar ninguna sesión.
 */
export const VARIABLES_DE_API = [
  "ANTHROPIC_API_KEY", "ANTHROPIC_AUTH_TOKEN", "CLAUDE_CODE_USE_BEDROCK", "CLAUDE_CODE_USE_VERTEX", "CLAUDE_CODE_USE_FOUNDRY",
];

export type Credenciales =
  | { ok: true; modo: "suscripcion" | "clave_api"; entorno: Record<string, string> }
  | { ok: false; mensaje: string };

export function decidirCredenciales(entorno: Record<string, string | undefined>, conClaveApi: boolean): Credenciales {
  const definidas = VARIABLES_DE_API.filter((v) => entorno[v]);
  const limpio = Object.fromEntries(Object.entries(entorno).filter((par): par is [string, string] => par[1] !== undefined));

  if (conClaveApi) {
    if (definidas.length === 0) {
      return {
        ok: false,
        mensaje:
          `Has pedido --con-clave-api, pero no hay ninguna credencial de API en el entorno (${VARIABLES_DE_API.join(", ")}). ` +
          `Defínela (por ejemplo: export ANTHROPIC_API_KEY=...) o lanza la evaluación sin --con-clave-api para usar la sesión de Claude Code.`,
      };
    }
    return { ok: true, modo: "clave_api", entorno: limpio };
  }

  if (definidas.length > 0) {
    return {
      ok: false,
      mensaje:
        `No se ejecuta: hay credenciales de API en el entorno (${definidas.join(", ")}). ` +
        `Por defecto, la evaluación usa solo la sesión de Claude Code, para no generar cargos. ` +
        `Si quieres usar esa clave y pagar la evaluación con ella (céntimos), añade --con-clave-api. ` +
        `Si no, quítala (unset ${definidas.join(" ")}) y vuelve a lanzarla.`,
    };
  }
  return { ok: true, modo: "suscripcion", entorno: limpio };
}
