import cors from "cors";
import express from "express";
import { Router } from "express";
import { createLiveValidationController } from "../controllers/liveValidationController";
import {
  getLiveValidationSecurityHandlers,
  type LiveValidationSecurityMiddleware,
} from "../middleware/liveValidationSecurity";
import type { LiveValidationRunOptions } from "../services/live-validation/liveValidationEngine";

export function createLiveValidationRouter(
  options: Omit<LiveValidationRunOptions, "signal"> = {},
  security?: LiveValidationSecurityMiddleware,
) {
  const liveValidationRoutes = Router();
  liveValidationRoutes.use(...getLiveValidationSecurityHandlers(security));
  liveValidationRoutes.use(cors());
  liveValidationRoutes.use(express.json({ limit: "2mb" }));
  liveValidationRoutes.post("/run", createLiveValidationController(options));
  return liveValidationRoutes;
}

export default createLiveValidationRouter();
