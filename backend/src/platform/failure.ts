export class Failure extends Error {
  readonly retryable: boolean;

  constructor(
    readonly statusCode: number,
    readonly code: string,
    message: string,
    retryable?: boolean,
  ) {
    super(message);
    this.retryable = retryable ?? (statusCode === 429 || statusCode === 502 || statusCode === 503 || statusCode === 504);
  }
}
