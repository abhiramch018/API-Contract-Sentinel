import type { RequestHandler } from "express";
import type { AiExplanationRunOptions } from "../services/ai-explanations/explanationService";
import { generateAiExplanation } from "../services/ai-explanations/explanationService";
import { AiExplanationError } from "../services/ai-explanations/aiErrors";
import { validateAiExplanationInput } from "../services/ai-explanations/validationSchema";

export function createAiExplanationController(
  options: Omit<AiExplanationRunOptions, "signal"> = {},
): RequestHandler {
  return async (request, response, next) => {
    const abortController = new AbortController();
    const abortRequest = (): void => abortController.abort();
    const abortResponse = (): void => {
      if (!response.writableEnded) abortController.abort();
    };
    request.once("aborted", abortRequest);
    response.once("close", abortResponse);
    let deterministicReports: ReturnType<typeof validateAiExplanationInput> | undefined;

    try {
      deterministicReports = validateAiExplanationInput(request.body);
      const explanation = await generateAiExplanation(deterministicReports, {
        ...options,
        signal: abortController.signal,
      });
      return response.status(200).json({
        success: true,
        deterministicReports,
        explanation,
      });
    } catch (error) {
      if (error instanceof AiExplanationError) {
        if (response.destroyed || response.headersSent) return;
        return response.status(error.statusCode).json({
          success: false,
          error: {
            code: error.code,
            message: error.message,
            ...(error.diagnostics.length > 0 ? { diagnostics: error.diagnostics } : {}),
          },
          ...(deterministicReports ? { deterministicReports } : {}),
        });
      }
      return next(error);
    } finally {
      request.removeListener("aborted", abortRequest);
      response.removeListener("close", abortResponse);
    }
  };
}
