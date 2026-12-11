import cors from "cors";
import express from "express";
import { Router } from "express";
import { createAiExplanationController } from "../controllers/aiExplanationController";
import type { AiExplanationRunOptions } from "../services/ai-explanations/explanationService";
import type { TrustedRouteSecurityMiddleware } from "../middleware/trustedRouteSecurity";
import { getTrustedRouteSecurityHandlers } from "../middleware/trustedRouteSecurity";

export function createAiExplanationRouter(
  options: Omit<AiExplanationRunOptions, "signal"> = {},
  security?: TrustedRouteSecurityMiddleware,
) {
  const routes = Router();
  routes.use(
    ...getTrustedRouteSecurityHandlers(security, {
      code: "AI_EXPLANATIONS_SECURITY_NOT_CONFIGURED",
      message: "AI explanations are disabled because trusted access controls are not configured.",
    }),
  );
  routes.use(cors());
  routes.use(express.json({ limit: "2mb" }));
  routes.post("/generate", createAiExplanationController(options));
  return routes;
}

export default createAiExplanationRouter();
