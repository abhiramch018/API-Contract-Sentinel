import { getTrustedRouteSecurityHandlers } from "./trustedRouteSecurity";
import type {
  TrustedRouteMiddleware,
  TrustedRouteSecurityMiddleware,
} from "./trustedRouteSecurity";

export type TrustedLiveValidationMiddleware = TrustedRouteMiddleware;
export type LiveValidationSecurityMiddleware = TrustedRouteSecurityMiddleware;

export function getLiveValidationSecurityHandlers(
  value: unknown,
): ReturnType<typeof getTrustedRouteSecurityHandlers> {
  return getTrustedRouteSecurityHandlers(value, {
    code: "LIVE_VALIDATION_SECURITY_NOT_CONFIGURED",
    message: "Live validation is disabled because trusted access controls are not configured.",
  });
}
