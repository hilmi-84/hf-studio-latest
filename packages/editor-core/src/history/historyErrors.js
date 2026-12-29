/**
 * Structured error thrown by the HF Fig Stage 10 History subsystem.
 */
export class HistoryError extends Error {
  /**
   * @param {string} code
   * @param {string} message
   * @param {Record<string, unknown>} [details={}]
   */
  constructor(code, message, details = {}) {
    super(message);
    this.name = 'HistoryError';
    this.code = code;
    this.details = details;
  }
}
