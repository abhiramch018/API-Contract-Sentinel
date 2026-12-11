import cors from "cors";
import express from "express";
import { Router } from "express";
import { createAnalysisController } from "../controllers/analysisController";
import { analysisService, createAnalysisService } from "../services/analysis/analysisService";

export function createAnalysisRouter(
  service: ReturnType<typeof createAnalysisService> = analysisService,
) {
  const routes = Router();
  const controller = createAnalysisController(service);
  routes.use(cors());
  routes.use(express.json({ limit: "2mb" }));
  routes.post("/", controller.create);
  routes.get("/", controller.list);
  routes.get("/:id", controller.getById);
  return routes;
}

export default createAnalysisRouter();
