import { resolveLocalObjectReference } from "./operationResolver";
import { createLiveCheck } from "./validationReport";
import type { LiveValidationCheck, ResolvedLiveOperation } from "./types";

export interface SelectedResponse {
  key: string;
  definition: Record<string, unknown>;
}

export function selectResponseDefinition(
  operation: ResolvedLiveOperation,
  actualStatus: number,
): SelectedResponse | undefined {
  const exact = String(actualStatus);
  let selectedKey = Object.hasOwn(operation.responses, exact) ? exact : undefined;
  if (!selectedKey) {
    const statusClass = `${String(actualStatus)[0]}XX`;
    selectedKey = Object.keys(operation.responses)
      .sort()
      .find((key) => key.toUpperCase() === statusClass);
  }
  if (!selectedKey) {
    selectedKey = Object.keys(operation.responses)
      .sort()
      .find((key) => key.toLowerCase() === "default");
  }
  if (!selectedKey) return undefined;
  const definition = resolveLocalObjectReference(
    operation.responses[selectedKey],
    operation.document,
    `paths.${operation.path}.${operation.method}.responses.${selectedKey}`,
  );
  return { key: selectedKey, definition };
}

export function validateStatus(
  selected: SelectedResponse | undefined,
  actualStatus: number,
): LiveValidationCheck {
  const expected = selected?.key;
  return createLiveCheck({
    category: "STATUS",
    identity: "status-code",
    status: expected ? "PASS" : "FAIL",
    severity: expected ? "INFO" : "HIGH",
    message: expected
      ? `HTTP ${actualStatus} matches a declared OpenAPI response.`
      : `HTTP ${actualStatus} does not match any declared OpenAPI response.`,
    expected: expected ?? "A declared response status or default response",
    actual: actualStatus,
  });
}
