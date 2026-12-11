
import express from "express";
import cors from "cors";
import helmet from "helmet";
import openApiRoutes from "./routes/openApiRoutes";
import liveValidationRoutes from "./routes/liveValidationRoutes";
import requestErrorHandler from "./middleware/requestErrorHandler";

const app = express();

app.use(helmet());
app.use("/api/live-validation", liveValidationRoutes);
app.use(cors());
app.use(express.json({ limit: "2mb" }));

app.get("/api/health", (_req, res) => {
  res.status(200).json({
    success: true,
    message: "API Contract Sentinel backend is running",
    timestamp: new Date().toISOString(),
  });
});

app.use("/api/openapi", openApiRoutes);
app.use(requestErrorHandler);

export default app;
