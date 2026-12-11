import type {
  NextFunction,
  Request,
  RequestHandler,
  Response,
} from "express";

export type TrustedRouteMiddleware = (
  request: Request,
  response: Response,
  next: NextFunction,
) => void | Promise<void>;

export interface TrustedRouteSecurityMiddleware {
  authenticate: TrustedRouteMiddleware;
  authorize: TrustedRouteMiddleware;
}

function isTrustedRouteSecurityMiddleware(
  value: unknown,
): value is TrustedRouteSecurityMiddleware {
  if (value === null || typeof value !== "object") return false;
  const candidate = value as Partial<TrustedRouteSecurityMiddleware>;
  return (
    typeof candidate.authenticate === "function" &&
    typeof candidate.authorize === "function"
  );
}

function invokeMiddleware(middleware: TrustedRouteMiddleware): RequestHandler {
  return (request, response, next) => {
    try {
      void Promise.resolve(middleware(request, response, next)).catch(next);
    } catch (error) {
      next(error);
    }
  };
}

export function getTrustedRouteSecurityHandlers(
  value: unknown,
  disabledError: { code: string; message: string },
): readonly RequestHandler[] {
  if (!isTrustedRouteSecurityMiddleware(value)) {
    return [
      (_request, response) => {
        response.status(503).json({
          success: false,
          error: disabledError,
        });
      },
    ];
  }
  return [
    invokeMiddleware(value.authenticate),
    invokeMiddleware(value.authorize),
  ];
}
