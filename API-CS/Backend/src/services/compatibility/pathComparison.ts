import { addDiagnostic, addFinding } from "./comparisonContext";
import { COMPATIBILITY_RULES, HTTP_METHODS } from "./constants";
import {
  compareText,
  encodeJsonPointer,
  getRecord,
  type RecordValue,
} from "./documentUtils";
import { compareRequests } from "./requestComparison";
import { compareResponses } from "./responseComparison";
import type { ComparisonContext, HttpMethod } from "./types";

function getPathItem(
  value: unknown,
  context: ComparisonContext,
  path: string,
  side: "previous" | "updated",
): RecordValue | undefined {
  const pathItem = getRecord(value);
  if (!pathItem) {
    addDiagnostic(context, {
      code: "UNANALYZED_REQUEST_CHANGE",
      path,
      location: "operation",
      message: `The ${side} path item is malformed.`,
    });
    return undefined;
  }

  if (Object.hasOwn(pathItem, "$ref")) {
    addDiagnostic(context, {
      code: "UNSUPPORTED_PATH_ITEM_REFERENCE",
      path,
      location: "operation",
      message: `The ${side} path item uses a $ref, which is not resolved by path comparison.`,
    });
    return undefined;
  }
  return pathItem;
}

function getOperation(
  pathItem: RecordValue,
  method: HttpMethod,
  context: ComparisonContext,
  path: string,
  side: "previous" | "updated",
): RecordValue | undefined {
  const operationValue = pathItem[method];
  if (operationValue === undefined) return undefined;

  const operation = getRecord(operationValue);
  if (!operation) {
    addDiagnostic(context, {
      code: "UNANALYZED_REQUEST_CHANGE",
      path,
      method,
      location: "operation",
      message: `The ${side} '${method.toUpperCase()}' operation is malformed.`,
    });
  }
  return operation;
}

export function comparePaths(context: ComparisonContext): void {
  const oldPaths = getRecord(context.oldDocument.paths) ?? {};
  const newPaths = getRecord(context.newDocument.paths) ?? {};

  for (const oldPath of Object.keys(oldPaths).sort(compareText)) {
    if (!Object.hasOwn(newPaths, oldPath)) {
      addFinding(context, {
        code: COMPATIBILITY_RULES.PATH_REMOVED,
        path: oldPath,
        location: "path",
        oldValue: oldPath,
        newValue: null,
        sourceLocation: {
          oldJsonPointer: encodeJsonPointer(["paths", oldPath]),
        },
        description: `API path '${oldPath}' was removed.`,
      });
      continue;
    }

    const oldPathItem = getPathItem(oldPaths[oldPath], context, oldPath, "previous");
    const newPathItem = getPathItem(newPaths[oldPath], context, oldPath, "updated");
    if (!oldPathItem || !newPathItem) continue;

    for (const method of HTTP_METHODS) {
      const oldOperation = getOperation(oldPathItem, method, context, oldPath, "previous");
      if (!oldOperation) continue;

      const newOperation = getOperation(newPathItem, method, context, oldPath, "updated");
      if (!newOperation) {
        if (newPathItem[method] === undefined) {
          addFinding(context, {
            code: COMPATIBILITY_RULES.OPERATION_REMOVED,
            path: oldPath,
            method,
            location: "operation",
            oldValue: method,
            newValue: null,
            sourceLocation: {
              oldJsonPointer: encodeJsonPointer(["paths", oldPath, method]),
            },
            description: `${method.toUpperCase()} operation on '${oldPath}' was removed.`,
          });
        }
        continue;
      }

      compareRequests(
        context,
        oldPath,
        method,
        oldPathItem,
        newPathItem,
        oldOperation,
        newOperation,
      );
      compareResponses(context, oldPath, method, oldOperation, newOperation);
    }
  }
}
