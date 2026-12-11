import type {
  NextFunction,
  Request,
  RequestHandler,
  Response,
} from "express";

export type TrustedLiveValidationMiddleware = (
  request: Request,
  response: Response,
  next: NextFunction,
) => void | Promise<void>;

export interface LiveValidationSecurityMiddleware {
  authenticate: TrustedLiveValidationMiddleware;
  authorize: TrustedLiveValidationMiddleware;
}

function isSecurityMiddleware(
  value: unknown,
): value is LiveValidationSecurityMiddleware {
  if (value === null || typeof value !== "object") return false;
  const candidate = value as Partial<LiveValidationSecurityMiddleware>;
  return (
    typeof candidate.authenticate === "function" &&
    typeof candidate.authorize === "function"
  );
}

function invokeTrustedMiddleware(
  middleware: TrustedLiveValidationMiddleware,
): RequestHandler {
  return (request, response, next) => {
    try {
      const result = middleware(request, response, next);
      void Promise.resolve(result).catch(next);
    } catch (error) {
      next(error);
    }
  };
}

const securityUnavailable: RequestHandler = (_request, response) => {
  response.status(503).json({
    success: false,
    error: {
      code: "LIVE_VALIDATION_SECURITY_NOT_CONFIGURED",
      message: "Live validation is disabled because trusted access controls are not configured.",
    },
  });
};

export function getLiveValidationSecurityHandlers(
  value: unknown,
): readonly RequestHandler[] {
  if (!isSecurityMiddleware(value)) return [securityUnavailable];
  return [
    invokeTrustedMiddleware(value.authenticate),
    invokeTrustedMiddleware(value.authorize),
  ];
}
