import type { ErrorRequestHandler, RequestHandler } from "express";
import {
  OpenApiValidationError,
  type OpenApiValidationDetail,
} from "../types/openapi";
import { parseOpenApiSpecification, type OpenApiInputFormat } from "../services/openapi/openApiParser";

const errorResponse = (
  res: Parameters<RequestHandler>[1],
  statusCode: number,
  code: string,
  message: string,
  details?: OpenApiValidationDetail[],
) =>
  res.status(statusCode).json({
    success: false,
    error: {
      code,
      message,
      ...(details ? { details } : {}),
    },
  });

export const validateOpenApi: RequestHandler = async (req, res, next) => {
  try {
    let source: unknown;
    let format: OpenApiInputFormat = "json";

    if (req.file) {
      const extension = req.file.originalname.toLowerCase().split(".").pop();
      if (extension !== "json" && extension !== "yaml" && extension !== "yml") {
        return errorResponse(
          res,
          415,
          "UNSUPPORTED_FILE_TYPE",
          "Upload a .json, .yaml, or .yml OpenAPI specification.",
        );
      }

      format = extension === "json" ? "json" : "yaml";
      source = req.file.buffer.toString("utf8");
    } else {
      if (!req.is("application/json")) {
        return errorResponse(
          res,
          415,
          "UNSUPPORTED_MEDIA_TYPE",
          "Send an OpenAPI JSON object or a multipart file upload.",
        );
      }
      source = req.body;
    }

    if (
      source === undefined ||
      source === null ||
      (typeof source === "string" && source.trim().length === 0)
    ) {
      throw new OpenApiValidationError("EMPTY_INPUT", "The OpenAPI specification is empty.");
    }

    const result = await parseOpenApiSpecification(source, format);
    return res.status(200).json({ success: true, ...result });
  } catch (error) {
    if (error instanceof OpenApiValidationError) {
      return errorResponse(res, error.statusCode, error.code, error.message, error.details);
    }
    return next(error);
  }
};

export const handleOpenApiRequestError: ErrorRequestHandler = (error, _req, res, next) => {
  if (res.headersSent) {
    return next(error);
  }

  const errorType =
    error !== null && typeof error === "object" && "type" in error
      ? error.type
      : undefined;
  if (errorType === "entity.parse.failed") {
    return errorResponse(res, 400, "INVALID_JSON", "The request body contains invalid JSON.");
  }
  if (errorType === "entity.too.large") {
    return errorResponse(res, 413, "PAYLOAD_TOO_LARGE", "The request body exceeds the 2 MB limit.");
  }

  return errorResponse(res, 500, "INTERNAL_SERVER_ERROR", "An unexpected server error occurred.");
};
