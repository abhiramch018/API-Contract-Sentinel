import type { RequestHandler } from "express";
import type { createAnalysisService } from "../services/analysis/analysisService";

type AnalysisService = ReturnType<typeof createAnalysisService>;

export function createAnalysisController(service: AnalysisService): {
  create: RequestHandler;
  getById: RequestHandler;
  list: RequestHandler;
} {
  return {
    create: async (request, response, next) => {
      try {
        const analysis = await service.create(request.body);
        return response.status(201).json({ success: true, ...analysis });
      } catch (error) {
        return next(error);
      }
    },

    getById: async (request, response, next) => {
      try {
        const analysis = await service.getById(request.params.id);
        return response.status(200).json({ success: true, analysis });
      } catch (error) {
        return next(error);
      }
    },

    list: async (request, response, next) => {
      try {
        const result = await service.list(request.query);
        return response.status(200).json({ success: true, ...result });
      } catch (error) {
        return next(error);
      }
    },
  };
}
