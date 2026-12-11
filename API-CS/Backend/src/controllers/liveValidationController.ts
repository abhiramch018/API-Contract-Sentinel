import type { RequestHandler } from "express";
import { runLiveValidation } from "../services/live-validation/liveValidationEngine";
import { LiveValidationError } from "../services/live-validation/types";
import type { LiveValidationRunOptions } from "../services/live-validation/liveValidationEngine";

export function createLiveValidationController(
  options: Omit<LiveValidationRunOptions, "signal"> = {},
): RequestHandler {
  return async (req, res, next) => {
    const abortController = new AbortController();
    const abortRequest = (): void => abortController.abort();
    const abortResponse = (): void => {
      if (!res.writableEnded) abortController.abort();
    };
    req.once("aborted", abortRequest);
    res.once("close", abortResponse);

    try {
      const report = await runLiveValidation(req.body, {
        ...options,
        signal: abortController.signal,
      });
      return res.status(200).json({ success: true, report });
    } catch (error) {
      if (error instanceof LiveValidationError) {
        if (res.destroyed || res.headersSent) return;
        return res.status(error.statusCode).json({
          success: false,
          error: {
            code: error.code,
            message: error.message,
            ...(error.details ? { details: error.details } : {}),
          },
        });
      }
      return next(error);
    } finally {
      req.removeListener("aborted", abortRequest);
      res.removeListener("close", abortResponse);
    }
  };
}
