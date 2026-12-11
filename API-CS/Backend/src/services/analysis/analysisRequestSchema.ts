import { z } from "zod";
import { consumerManifestSchema } from "../consumer-impact/consumerManifestSchema";
import { AnalysisError } from "./analysisErrors";

const requiredValue = z.unknown().refine((value) => value !== undefined, "Required.");

export const analysisCreateRequestSchema = z.object({
  oldSpecification: requiredValue,
  newSpecification: requiredValue,
  consumerManifests: z.array(consumerManifestSchema).max(200),
}).strict();

export const analysisIdSchema = z.string().regex(/^[a-f\d]{24}$/i);

const positiveIntegerQuery = (maximum: number) =>
  z.string()
    .regex(/^[1-9]\d{0,8}$/)
    .transform(Number)
    .refine((value) => Number.isSafeInteger(value) && value <= maximum);

export const analysisListQuerySchema = z.object({
  page: positiveIntegerQuery(1_000_000).optional().transform((value) => value ?? 1),
  limit: positiveIntegerQuery(100).optional().transform((value) => value ?? 20),
}).strict();

export function parseAnalysisCreateRequest(input: unknown) {
  const parsed = analysisCreateRequestSchema.safeParse(input);
  if (!parsed.success) {
    throw new AnalysisError(
      "INVALID_ANALYSIS_REQUEST",
      parsed.error.issues.map((issue) => ({
        path: issue.path.map(String).join("."),
        code: issue.code,
        message: issue.message.slice(0, 300),
      })),
    );
  }
  return parsed.data;
}

export function parseAnalysisId(input: unknown): string {
  const parsed = analysisIdSchema.safeParse(input);
  if (!parsed.success) throw new AnalysisError("INVALID_ANALYSIS_ID");
  return parsed.data;
}

export function parseAnalysisListQuery(input: unknown): { page: number; limit: number } {
  const parsed = analysisListQuerySchema.safeParse(input);
  if (!parsed.success) {
    throw new AnalysisError(
      "INVALID_PAGINATION",
      parsed.error.issues.map((issue) => ({
        path: issue.path.map(String).join("."),
        code: issue.code,
        message: issue.message.slice(0, 300),
      })),
    );
  }
  return parsed.data;
}
