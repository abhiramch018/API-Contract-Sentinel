
import express from "express";
import cors from "cors";
import helmet from "helmet";
import openApiRoutes from "./routes/openApiRoutes";
import liveValidationRoutes from "./routes/liveValidationRoutes";
import aiExplanationRoutes from "./routes/aiExplanationRoutes";
import { createAnalysisRouter } from "./routes/analysisRoutes";
import requestErrorHandler from "./middleware/requestErrorHandler";
import { mongoConnection } from "./database/mongoConnection";
import type { createAnalysisService } from "./services/analysis/analysisService";
import { logInfo } from "./utils/logger";

export interface AppOptions {
  isDatabaseConnected?: () => boolean;
  analysisService?: ReturnType<typeof createAnalysisService>;
}

export function createApp(options: AppOptions = {}) {
  const app = express();
  const isDatabaseConnected = options.isDatabaseConnected ?? mongoConnection.isConnected;

  app.use(helmet());
  app.use((req, res, next) => {
    const startedAt = Date.now();
    res.on("finish", () => {
      logInfo("http.request", {
        method: req.method,
        path: req.path,
        statusCode: res.statusCode,
        durationMs: Date.now() - startedAt,
      });
    });
    next();
  });
  app.use("/api/live-validation", liveValidationRoutes);
  app.use("/api/ai-explanations", aiExplanationRoutes);
  app.use("/api/analyses", createAnalysisRouter(options.analysisService));
  app.use(cors());
  app.use(express.json({ limit: "2mb" }));

  app.get("/api/health", (_req, res) => {
    const databaseConnected = isDatabaseConnected();
    return res.status(databaseConnected ? 200 : 503).json({
      success: databaseConnected,
      server: { status: "available" },
      database: { status: databaseConnected ? "connected" : "disconnected" },
      timestamp: new Date().toISOString(),
    });
  });

  app.use("/api/openapi", openApiRoutes);
  app.use(requestErrorHandler);

  return app;
}

export default createApp();
