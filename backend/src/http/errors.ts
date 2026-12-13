import type { FastifyInstance } from "fastify";
import { Failure } from "../platform/failure.js";
import { BulkheadRejectedError, CircuitOpenError } from "../platform/resilience.js";

function describeError(statusCode: number) {
  switch (statusCode) {
    case 400:
      return { code: "validation_failed", message: "Request validation failed.", retryable: false };
    case 404:
      return { code: "not_found", message: "Route not found.", retryable: false };
    case 413:
      return { code: "payload_too_large", message: "Request payload is too large.", retryable: false };
    case 415:
      return { code: "unsupported_media_type", message: "Request content type is not supported.", retryable: false };
    case 429:
      return { code: "rate_limited", message: "Too many requests.", retryable: true };
    default:
      return statusCode >= 500
        ? { code: "internal_error", message: "An unexpected error occurred.", retryable: true }
        : { code: "request_failed", message: "The request could not be completed.", retryable: false };
  }
}

export function registerErrors(app: FastifyInstance): void {
  app.setNotFoundHandler((request, reply) => {
    return reply.code(404).send({ ...describeError(404), requestId: request.id });
  });

  app.setErrorHandler((error, request, reply) => {
    if (error instanceof CircuitOpenError) {
      reply.header("retry-after", String(error.retryAfterSeconds));
      request.log.warn({ event: "circuit_open", requestId: request.id, breaker: error.breakerName });
      return reply.code(503).send({
        code: "dependency_unavailable",
        message: "An upstream dependency is temporarily unavailable. Try again shortly.",
        retryable: true,
        requestId: request.id,
      });
    }

    if (error instanceof BulkheadRejectedError) {
      reply.header("retry-after", "2");
      request.log.warn({ event: "bulkhead_saturated", requestId: request.id, bulkhead: error.bulkheadName });
      return reply.code(503).send({
        code: "service_busy",
        message: "The service is temporarily saturated. Try again shortly.",
        retryable: true,
        requestId: request.id,
      });
    }

    const reportedStatus =
      typeof error === "object" && error !== null && "statusCode" in error
        ? error.statusCode
        : undefined;
    const statusCode =
      typeof reportedStatus === "number" &&
        Number.isInteger(reportedStatus) &&
        reportedStatus >= 400 &&
        reportedStatus <= 599
        ? reportedStatus
        : 500;

    if (statusCode >= 500) {
      request.log.error({ event: "request_failed", requestId: request.id, statusCode });
    } else request.log.warn({ event: "request_rejected", requestId: request.id, statusCode });

    return reply.code(statusCode).send({
      ...(error instanceof Failure
        ? { code: error.code, message: error.message, retryable: error.retryable }
        : describeError(statusCode)),
      requestId: request.id,
    });
  });
}
