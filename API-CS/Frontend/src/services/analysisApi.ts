import { apiRequest } from "@/services/apiClient";
import type {
  AnalysisCreateRequest,
  AnalysisCreateResponse,
  AnalysisGetResponse,
  AnalysisListResponse,
  AnalysisRecord,
  HealthResponse,
  OpenApiDocument,
  OpenApiValidationResponse,
} from "@/types/analysis";

export async function fetchHealth(): Promise<HealthResponse> {
  return apiRequest<HealthResponse>("/api/health", { method: "GET" });
}

export async function validateOpenApiJson(
  document: OpenApiDocument,
): Promise<OpenApiValidationResponse> {
  return apiRequest<OpenApiValidationResponse>("/api/openapi/validate", {
    method: "POST",
    body: JSON.stringify(document),
  });
}

export async function validateOpenApiFile(
  file: File,
): Promise<OpenApiValidationResponse> {
  const formData = new FormData();
  formData.append("file", file);
  return apiRequest<OpenApiValidationResponse>("/api/openapi/validate", {
    method: "POST",
    body: formData,
  });
}

export async function createAnalysis(
  payload: AnalysisCreateRequest,
): Promise<AnalysisCreateResponse> {
  return apiRequest<AnalysisCreateResponse>("/api/analyses", {
    method: "POST",
    body: JSON.stringify(payload),
    timeoutMs: 60_000,
  });
}

export async function fetchAnalysisById(
  analysisId: string,
): Promise<AnalysisRecord> {
  const response = await apiRequest<AnalysisGetResponse>(
    `/api/analyses/${encodeURIComponent(analysisId)}`,
    { method: "GET" },
  );
  return response.analysis;
}

export async function fetchAnalyses(
  page = 1,
  limit = 20,
): Promise<AnalysisListResponse> {
  return apiRequest<AnalysisListResponse>(
    `/api/analyses?page=${encodeURIComponent(String(page))}&limit=${encodeURIComponent(String(limit))}`,
    { method: "GET" },
  );
}
