import mongoose, { Schema } from "mongoose";
import type {
  AnalysisAiDiagnostic,
  AnalysisAiStatus,
  AnalysisPersistenceInput,
  AnalysisSpecificationMetadata,
  AnalysisSummary,
} from "../services/analysis/analysisTypes";

const MAX_STORED_FINDINGS = 20_000;
const MAX_STORED_DIAGNOSTICS = 20_000;

export interface AnalysisDocument extends AnalysisPersistenceInput {
  createdAt: Date;
  updatedAt: Date;
}

function isRecord(value: unknown): value is Record<string, unknown> {
  return value !== null && typeof value === "object" && !Array.isArray(value);
}

function hasCountSummary(value: unknown, fields: readonly string[]): boolean {
  if (!isRecord(value)) return false;
  const summaryValue = value.summary;
  if (!isRecord(summaryValue)) return false;
  return fields.every((field) => {
    const count = summaryValue[field];
    return typeof count === "number" && Number.isInteger(count) && count >= 0;
  });
}

function isCompatibilityReport(value: unknown): boolean {
  if (!isRecord(value) || !Array.isArray(value.findings) || !Array.isArray(value.diagnostics)) {
    return false;
  }
  if (
    value.findings.length > MAX_STORED_FINDINGS ||
    value.diagnostics.length > MAX_STORED_DIAGNOSTICS
  ) return false;
  if (!hasCountSummary(value, ["totalFindings", "breakingChanges", "nonBreakingChanges"])) {
    return false;
  }
  if (!isRecord(value.summary)) return false;
  const summary = value.summary;
  const breaking = value.findings.filter(
    (finding) => isRecord(finding) && finding.severity === "BREAKING",
  ).length;
  return (
    summary.totalFindings === value.findings.length &&
    summary.breakingChanges === breaking &&
    summary.nonBreakingChanges === value.findings.length - breaking
  );
}

function isConsumerImpactReport(value: unknown): boolean {
  if (!isRecord(value) || !Array.isArray(value.impacts) || !Array.isArray(value.diagnostics)) {
    return false;
  }
  if (value.impacts.length > 200 || value.diagnostics.length > MAX_STORED_DIAGNOSTICS) {
    return false;
  }
  if (!hasCountSummary(value, [
    "totalConsumers",
    "directlyImpacted",
    "possiblyImpacted",
    "noKnownImpact",
  ])) {
    return false;
  }
  if (!isRecord(value.summary)) return false;
  const summary = value.summary;
  const counts = {
    directlyImpacted: 0,
    possiblyImpacted: 0,
    noKnownImpact: 0,
  };
  for (const impact of value.impacts) {
    if (!isRecord(impact)) return false;
    if (impact.impactLevel === "DIRECT_IMPACT") counts.directlyImpacted += 1;
    else if (impact.impactLevel === "POSSIBLE_IMPACT") counts.possiblyImpacted += 1;
    else if (impact.impactLevel === "NO_KNOWN_IMPACT") counts.noKnownImpact += 1;
    else return false;
  }
  return (
    summary.totalConsumers === value.impacts.length &&
    summary.directlyImpacted === counts.directlyImpacted &&
    summary.possiblyImpacted === counts.possiblyImpacted &&
    summary.noKnownImpact === counts.noKnownImpact
  );
}

function isAiExplanation(value: unknown): boolean {
  if (!isRecord(value)) return false;
  return (
    Array.isArray(value.findingExplanations) &&
    value.findingExplanations.length <= 200 &&
    Array.isArray(value.consumerExplanations) &&
    value.consumerExplanations.length <= 200 &&
    Array.isArray(value.migrationRecommendations) &&
    value.migrationRecommendations.length <= 100 &&
    Array.isArray(value.uncertainties) &&
    value.uncertainties.length <= 50 &&
    Array.isArray(value.diagnostics) &&
    value.diagnostics.length <= 100
  );
}

const specificationMetadataSchema = new Schema<AnalysisSpecificationMetadata>({
  title: { type: String, required: true, maxlength: 512 },
  version: { type: String, required: true, maxlength: 512 },
  openapiVersion: { type: String, required: true, maxlength: 32 },
  pathCount: { type: Number, required: true, min: 0, max: 100_000 },
  operationCount: { type: Number, required: true, min: 0, max: 500_000 },
}, { _id: false, strict: "throw" });

const countSummarySchema = new Schema({
  totalFindings: { type: Number, min: 0, max: MAX_STORED_FINDINGS, required: true },
  breakingChanges: { type: Number, min: 0, max: MAX_STORED_FINDINGS, required: true },
  nonBreakingChanges: { type: Number, min: 0, max: MAX_STORED_FINDINGS, required: true },
}, { _id: false, strict: "throw" });

const consumerSummarySchema = new Schema({
  totalConsumers: { type: Number, min: 0, max: 200, required: true },
  directlyImpacted: { type: Number, min: 0, max: 200, required: true },
  possiblyImpacted: { type: Number, min: 0, max: 200, required: true },
  noKnownImpact: { type: Number, min: 0, max: 200, required: true },
}, { _id: false, strict: "throw" });

const analysisSummarySchema = new Schema<AnalysisSummary>({
  oldSpecification: { type: specificationMetadataSchema, required: true },
  newSpecification: { type: specificationMetadataSchema, required: true },
  compatibility: { type: countSummarySchema, required: true },
  consumerImpact: { type: consumerSummarySchema, required: true },
}, { _id: false, strict: "throw" });

const aiDiagnosticSchema = new Schema<AnalysisAiDiagnostic>({
  code: { type: String, required: true, maxlength: 100 },
  message: { type: String, required: true, maxlength: 1_000 },
}, { _id: false, strict: "throw" });

const analysisSchema = new Schema<AnalysisDocument>({
  oldSpecification: { type: specificationMetadataSchema, required: true },
  newSpecification: { type: specificationMetadataSchema, required: true },
  compatibilityReport: {
    type: Schema.Types.Mixed,
    required: true,
    validate: { validator: isCompatibilityReport, message: "Invalid compatibility report." },
  },
  consumerImpactReport: {
    type: Schema.Types.Mixed,
    required: true,
    validate: { validator: isConsumerImpactReport, message: "Invalid consumer impact report." },
  },
  summary: { type: analysisSummarySchema, required: true },
  aiExplanation: {
    type: Schema.Types.Mixed,
    validate: {
      validator: (value: unknown) => value === undefined || isAiExplanation(value),
      message: "Invalid AI explanation report.",
    },
  },
  aiStatus: {
    type: String,
    enum: ["DISABLED", "GENERATED", "UNAVAILABLE", "FAILED"] satisfies AnalysisAiStatus[],
    required: true,
  },
  aiDiagnostics: {
    type: [aiDiagnosticSchema],
    default: [],
    validate: {
      validator: (value: AnalysisAiDiagnostic[]) => value.length <= 20,
      message: "Too many AI diagnostics.",
    },
  },
}, {
  timestamps: true,
  collection: "analyses",
  minimize: false,
  strict: "throw",
});

analysisSchema.index({ createdAt: -1, _id: -1 });

export const AnalysisModel = mongoose.model<AnalysisDocument>("Analysis", analysisSchema);
