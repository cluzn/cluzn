/** An error whose message is written for the person who made the request. */
export class HttpError extends Error {
  /**
   * @param {number} status
   * @param {string} code short and stable, for programs
   * @param {string} message one plain sentence, for people
   * @param {Record<string, string>} [headers]
   */
  constructor(status, code, message, headers = {}) {
    super(message);
    this.name = 'HttpError';
    this.status = status;
    this.code = code;
    this.headers = headers;
  }
}
