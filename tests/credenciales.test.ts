/**
 * La barrera de credenciales de la evaluación: nadie paga sin pedirlo expresamente.
 */
import assert from "node:assert/strict";
import { describe, test } from "node:test";
import { decidirCredenciales } from "../eval/credenciales.ts";

const CON_CLAVE = { PATH: "/usr/bin", ANTHROPIC_API_KEY: "x" };
const SIN_CLAVE = { PATH: "/usr/bin" };

describe("credenciales de la evaluación", () => {
  test("sin clave en el entorno, usa la suscripción", () => {
    const c = decidirCredenciales(SIN_CLAVE, false);
    assert.ok(c.ok && c.modo === "suscripcion");
  });

  test("con una clave en el entorno y sin pedirlo, no arranca y explica cómo seguir", () => {
    const c = decidirCredenciales(CON_CLAVE, false);
    assert.ok(!c.ok);
    assert.match(c.mensaje, /ANTHROPIC_API_KEY/);
    assert.match(c.mensaje, /--con-clave-api/);
  });

  test("cualquier credencial de API o de la nube cuenta, no solo ANTHROPIC_API_KEY", () => {
    for (const variable of ["ANTHROPIC_AUTH_TOKEN", "CLAUDE_CODE_USE_BEDROCK", "CLAUDE_CODE_USE_VERTEX"]) {
      assert.ok(!decidirCredenciales({ [variable]: "1" }, false).ok, variable);
    }
  });

  test("con --con-clave-api y una clave, la usa y la pasa a las sesiones", () => {
    const c = decidirCredenciales(CON_CLAVE, true);
    assert.ok(c.ok && c.modo === "clave_api");
    assert.equal(c.entorno.ANTHROPIC_API_KEY, "x");
  });

  test("con --con-clave-api pero sin clave, no arranca: pedirlo sin tenerla es un error", () => {
    const c = decidirCredenciales(SIN_CLAVE, true);
    assert.ok(!c.ok);
    assert.match(c.mensaje, /export ANTHROPIC_API_KEY/);
  });

  test("una variable vacía no cuenta como credencial", () => {
    assert.ok(decidirCredenciales({ ANTHROPIC_API_KEY: "" }, false).ok);
  });
});
