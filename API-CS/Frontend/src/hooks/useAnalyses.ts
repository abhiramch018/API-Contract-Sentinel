import { useMutation, useQuery, useQueryClient } from "@tanstack/react-query";
import {
  createAnalysis,
  fetchAnalyses,
  fetchAnalysisById,
  fetchHealth,
} from "@/services/analysisApi";
import {
  DEMO_ANALYSIS_ID,
  DEMO_ANALYSIS_LIST,
  DEMO_ANALYSIS_RECORD,
} from "@/services/demoAdapter";
import type {
  AnalysisCreateRequest,
  AnalysisCreateResponse,
  AnalysisListResponse,
  AnalysisRecord,
  HealthResponse,
} from "@/types/analysis";

export function useBackendHealth() {
  return useQuery<HealthResponse>({
    queryKey: ["health"],
    queryFn: fetchHealth,
    retry: 1,
    refetchInterval: 30_000,
  });
}

export function useAnalysesList(page = 1, limit = 20, demoMode = false) {
  return useQuery<AnalysisListResponse>({
    queryKey: ["analyses", { page, limit, demoMode }],
    queryFn: async () => {
      if (demoMode) {
        return {
          success: true,
          items: DEMO_ANALYSIS_LIST,
          pagination: {
            page: 1,
            limit,
            total: DEMO_ANALYSIS_LIST.length,
            totalPages: 1,
          },
        };
      }
      return fetchAnalyses(page, limit);
    },
    retry: 1,
  });
}

export function useAnalysisDetail(analysisId: string | undefined, demoMode = false) {
  return useQuery<AnalysisRecord>({
    queryKey: ["analysis", analysisId, { demoMode }],
    enabled: Boolean(analysisId),
    queryFn: async () => {
      if (!analysisId) {
        throw new Error("Analysis ID is required.");
      }
      if (analysisId === DEMO_ANALYSIS_ID || demoMode) {
        if (analysisId === DEMO_ANALYSIS_ID) {
          return DEMO_ANALYSIS_RECORD;
        }
      }
      return fetchAnalysisById(analysisId);
    },
    retry: 1,
  });
}

export function useCreateAnalysisMutation() {
  const queryClient = useQueryClient();

  return useMutation<AnalysisCreateResponse, Error, AnalysisCreateRequest>({
    mutationFn: createAnalysis,
    onSuccess: () => {
      void queryClient.invalidateQueries({ queryKey: ["analyses"] });
    },
  });
}
