import type { ErrorRequestHandler } from "express";
import { handleOpenApiRequestError } from "../controllers/openApiController";
import { AnalysisError } from "../services/analysis/analysisErrors";

const requestErrorHandler: ErrorRequestHandler = (error, request, response, next) => {
  if (response.headersSent) return next(error);
  if (error instanceof AnalysisError) {
    return response.status(error.statusCode).json({
      success: false,
      error: {
        code: error.code,
        message: error.message,
        ...(error.details.length > 0 ? { details: error.details } : {}),
      },
    });
  }
  return handleOpenApiRequestError(error, request, response, next);
};

export default requestErrorHandler;
