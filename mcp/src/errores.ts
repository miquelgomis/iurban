/**
 * Error pensado para el modelo: explica qué ha fallado y qué puede hacer a continuación.
 * El servidor lo devuelve como resultado con isError: true, para que el agente lo lea y se corrija,
 * en vez de cortar la conversación con un fallo del protocolo.
 */
export class ErrorParaElModelo extends Error {
  override name = "ErrorParaElModelo";
}
