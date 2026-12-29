/**
 * Structured error thrown by the HF Fig Canvas Engine.
 */
export class CanvasEngineError extends Error {
  /**
   * @param {string} code
   * @param {string} message
   * @param {Record<string, unknown>} [details]
   */
  constructor(code, message, details = {}) {
    super(message);
    this.name = 'CanvasEngineError';
    this.code = code;
    this.details = details;
  }
}
