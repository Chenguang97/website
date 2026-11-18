export class ProductError extends Error {
  constructor(status, code, message, details) {
    super(message);
    this.name = "ProductError";
    this.status = status;
    this.code = code;
    if (details !== undefined) this.details = details;
  }
}
export function requireCondition(condition, status, code, message) {
  if (!condition) throw new ProductError(status, code, message);
}
