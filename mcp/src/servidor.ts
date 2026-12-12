#!/usr/bin/env node
/**
 * Punto de entrada: arranca el servidor MCP por stdio.
 * Claude Code lo lanza solo a partir de .mcp.json; no hace falta arrancarlo a mano.
 * Todo lo que no sea el protocolo va a stderr, porque stdout es el canal con Claude Code.
 */
import { StdioServerTransport } from "@modelcontextprotocol/sdk/server/stdio.js";
import { rutas } from "./config.ts";
import { crearServidor } from "./herramientas.ts";

const servidor = crearServidor(rutas());
await servidor.connect(new StdioServerTransport());
console.error("[triaje-incidencias] servidor MCP listo (stdio)");
