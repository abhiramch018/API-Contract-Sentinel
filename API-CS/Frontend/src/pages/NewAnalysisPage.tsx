import { useState, type ChangeEvent, type FormEvent } from "react";
import { useNavigate } from "react-router-dom";
import {
  AlertCircle,
  CheckCircle2,
  FileCode2,
  Play,
  Sparkles,
  Upload,
} from "lucide-react";
import { toast } from "sonner";
import { Badge } from "@/components/ui/Badge";
import { Button } from "@/components/ui/Button";
import {
  Card,
  CardContent,
  CardDescription,
  CardHeader,
  CardTitle,
} from "@/components/ui/Card";
import { useCreateAnalysisMutation } from "@/hooks/useAnalyses";
import { validateOpenApiJson } from "@/services/analysisApi";
import { ApiClientError } from "@/services/apiClient";
import {
  DEMO_CONSUMER_MANIFESTS,
  DEMO_NEW_SPEC,
  DEMO_OLD_SPEC,
} from "@/services/demoAdapter";
import {
  parseConsumerManifestsText,
  parseSpecificationText,
} from "@/utils/specParser";

interface SpecValidationState {
  status: "idle" | "validating" | "valid" | "invalid";
  message?: string;
}

export function NewAnalysisPage() {
  const navigate = useNavigate();
  const createMutation = useCreateAnalysisMutation();

  const [oldSpecText, setOldSpecText] = useState("");
  const [newSpecText, setNewSpecText] = useState("");
  const [manifestsText, setManifestsText] = useState("[]");

  const [oldValidation, setOldValidation] = useState<SpecValidationState>({
    status: "idle",
  });
  const [newValidation, setNewValidation] = useState<SpecValidationState>({
    status: "idle",
  });
  const [formError, setFormError] = useState<string | null>(null);

  const handleFileUpload = (
    event: ChangeEvent<HTMLInputElement>,
    setter: (value: string) => void,
    resetValidation?: () => void,
  ) => {
    const file = event.target.files?.[0];
    if (!file) return;
    if (file.size > 2 * 1024 * 1024) {
      toast.error("File exceeds the 2 MB backend payload limit.");
      return;
    }
    const reader = new FileReader();
    reader.onload = () => {
      if (typeof reader.result === "string") {
        setter(reader.result);
        resetValidation?.();
        toast.success(`Loaded ${file.name}`);
      }
    };
    reader.onerror = () => {
      toast.error(`Failed to read ${file.name}`);
    };
    reader.readAsText(file);
    event.target.value = "";
  };

  const handleServerValidate = async (
    rawText: string,
    setState: (state: SpecValidationState) => void,
    label: string,
  ) => {
    const parsed = parseSpecificationText(rawText);
    if (!parsed.ok) {
      setState({ status: "invalid", message: parsed.message });
      return;
    }

    setState({ status: "validating", message: "Validating against backend..." });
    try {
      const result = await validateOpenApiJson(parsed.document);
      setState({
        status: "valid",
        message: `Valid OpenAPI ${result.openapiVersion ?? ""} (${result.title ?? "Untitled"}, ${result.operationCount ?? 0} operations)`,
      });
      toast.success(`${label} validated by backend.`);
    } catch (err) {
      const msg =
        err instanceof ApiClientError
          ? err.message
          : "Backend validation request failed.";
      setState({ status: "invalid", message: msg });
      toast.error(`${label} validation failed: ${msg}`);
    }
  };

  const handleLoadDemoFixtures = () => {
    setOldSpecText(JSON.stringify(DEMO_OLD_SPEC, null, 2));
    setNewSpecText(JSON.stringify(DEMO_NEW_SPEC, null, 2));
    setManifestsText(JSON.stringify(DEMO_CONSUMER_MANIFESTS, null, 2));
    setOldValidation({ status: "idle" });
    setNewValidation({ status: "idle" });
    setFormError(null);
    toast.info("Loaded sample OpenAPI specs & consumer manifests into form.");
  };

  const handleSubmit = async (e: FormEvent) => {
    e.preventDefault();
    if (createMutation.isPending) return;
    setFormError(null);

    const parsedOld = parseSpecificationText(oldSpecText);
    if (!parsedOld.ok) {
      setFormError(`Old Specification: ${parsedOld.message}`);
      setOldValidation({ status: "invalid", message: parsedOld.message });
      return;
    }

    const parsedNew = parseSpecificationText(newSpecText);
    if (!parsedNew.ok) {
      setFormError(`New Specification: ${parsedNew.message}`);
      setNewValidation({ status: "invalid", message: parsedNew.message });
      return;
    }

    const parsedManifests = parseConsumerManifestsText(manifestsText);
    if (!parsedManifests.ok) {
      setFormError(`Consumer Manifests: ${parsedManifests.message}`);
      return;
    }

    try {
      const response = await createMutation.mutateAsync({
        oldSpecification: parsedOld.document,
        newSpecification: parsedNew.document,
        consumerManifests: parsedManifests.manifests,
      });
      toast.success("Contract analysis completed and saved.");
      navigate(`/results/${response.analysisId}`);
    } catch (err) {
      const message =
        err instanceof ApiClientError
          ? err.details.length > 0
            ? `${err.message} (${err.details[0]?.path ? `${err.details[0].path}: ` : ""}${err.details[0]?.message})`
            : err.message
          : err instanceof Error
            ? err.message
            : "Analysis request failed.";
      setFormError(message);
      toast.error("Failed to run analysis.");
    }
  };

  return (
    <form onSubmit={handleSubmit} className="space-y-6" noValidate>
      <div className="flex flex-col justify-between gap-3 rounded-lg border border-border bg-card p-5 sm:flex-row sm:items-center">
        <div>
          <h2 className="text-base font-semibold">Run Contract Compatibility Analysis</h2>
          <p className="mt-1 text-xs text-muted-foreground">
            Provide baseline and candidate OpenAPI (3.0/3.1) documents in JSON or YAML, plus optional consumer dependency manifests.
          </p>
        </div>
        <Button
          type="button"
          variant="outline"
          size="sm"
          onClick={handleLoadDemoFixtures}
        >
          <Sparkles className="h-3.5 w-3.5 text-amber-400" />
          Load Sample Specs
        </Button>
      </div>

      {formError && (
        <div
          role="alert"
          className="flex items-start gap-2.5 rounded-lg border border-destructive/50 bg-destructive/10 p-4 text-xs text-red-200"
        >
          <AlertCircle className="mt-0.5 h-4 w-4 shrink-0 text-red-400" />
          <div>
            <div className="font-semibold">Validation / Submission Error</div>
            <div className="mt-0.5">{formError}</div>
          </div>
        </div>
      )}

      {/* Two-Column Spec Inputs */}
      <div className="grid gap-6 lg:grid-cols-2">
        {/* Old Specification */}
        <Card>
          <CardHeader className="flex flex-row items-start justify-between gap-2 space-y-0">
            <div>
              <CardTitle className="flex items-center gap-2">
                <FileCode2 className="h-4 w-4 text-muted-foreground" />
                Old Specification (Baseline)
              </CardTitle>
              <CardDescription className="mt-1">
                JSON or YAML OpenAPI document.
              </CardDescription>
            </div>
            <div className="flex items-center gap-2">
              <label className="inline-flex cursor-pointer items-center gap-1.5 rounded-md border border-border bg-secondary px-2.5 py-1.5 text-xs font-medium hover:bg-secondary/80">
                <Upload className="h-3.5 w-3.5" />
                Upload
                <input
                  type="file"
                  accept=".json,.yaml,.yml"
                  className="sr-only"
                  onChange={(e) =>
                    handleFileUpload(e, setOldSpecText, () =>
                      setOldValidation({ status: "idle" }),
                    )
                  }
                />
              </label>
              <Button
                type="button"
                variant="outline"
                size="sm"
                disabled={oldValidation.status === "validating"}
                onClick={() =>
                  void handleServerValidate(
                    oldSpecText,
                    setOldValidation,
                    "Old Specification",
                  )
                }
              >
                Validate
              </Button>
            </div>
          </CardHeader>
          <CardContent className="space-y-2">
            <textarea
              value={oldSpecText}
              onChange={(e) => {
                setOldSpecText(e.target.value);
                setOldValidation({ status: "idle" });
              }}
              rows={14}
              spellCheck={false}
              aria-label="Old OpenAPI specification"
              placeholder={`{\n  "openapi": "3.1.0",\n  "info": { "title": "Accounts", "version": "1.0.0" },\n  "paths": {}\n}`}
              className="w-full rounded-md border border-input bg-background p-3 font-mono text-xs text-foreground placeholder:text-muted-foreground/50 focus:outline-none focus:ring-2 focus:ring-ring"
            />
            {oldValidation.status !== "idle" && (
              <div
                className={`flex items-center gap-1.5 text-xs ${
                  oldValidation.status === "valid"
                    ? "text-emerald-400"
                    : oldValidation.status === "invalid"
                      ? "text-red-400"
                      : "text-muted-foreground"
                }`}
              >
                {oldValidation.status === "valid" ? (
                  <CheckCircle2 className="h-3.5 w-3.5 shrink-0" />
                ) : (
                  <AlertCircle className="h-3.5 w-3.5 shrink-0" />
                )}
                <span>{oldValidation.message}</span>
              </div>
            )}
          </CardContent>
        </Card>

        {/* New Specification */}
        <Card>
          <CardHeader className="flex flex-row items-start justify-between gap-2 space-y-0">
            <div>
              <CardTitle className="flex items-center gap-2">
                <FileCode2 className="h-4 w-4 text-primary" />
                New Specification (Candidate)
              </CardTitle>
              <CardDescription className="mt-1">
                JSON or YAML OpenAPI document.
              </CardDescription>
            </div>
            <div className="flex items-center gap-2">
              <label className="inline-flex cursor-pointer items-center gap-1.5 rounded-md border border-border bg-secondary px-2.5 py-1.5 text-xs font-medium hover:bg-secondary/80">
                <Upload className="h-3.5 w-3.5" />
                Upload
                <input
                  type="file"
                  accept=".json,.yaml,.yml"
                  className="sr-only"
                  onChange={(e) =>
                    handleFileUpload(e, setNewSpecText, () =>
                      setNewValidation({ status: "idle" }),
                    )
                  }
                />
              </label>
              <Button
                type="button"
                variant="outline"
                size="sm"
                disabled={newValidation.status === "validating"}
                onClick={() =>
                  void handleServerValidate(
                    newSpecText,
                    setNewValidation,
                    "New Specification",
                  )
                }
              >
                Validate
              </Button>
            </div>
          </CardHeader>
          <CardContent className="space-y-2">
            <textarea
              value={newSpecText}
              onChange={(e) => {
                setNewSpecText(e.target.value);
                setNewValidation({ status: "idle" });
              }}
              rows={14}
              spellCheck={false}
              aria-label="New OpenAPI specification"
              placeholder={`{\n  "openapi": "3.1.0",\n  "info": { "title": "Accounts", "version": "2.0.0" },\n  "paths": {}\n}`}
              className="w-full rounded-md border border-input bg-background p-3 font-mono text-xs text-foreground placeholder:text-muted-foreground/50 focus:outline-none focus:ring-2 focus:ring-ring"
            />
            {newValidation.status !== "idle" && (
              <div
                className={`flex items-center gap-1.5 text-xs ${
                  newValidation.status === "valid"
                    ? "text-emerald-400"
                    : newValidation.status === "invalid"
                      ? "text-red-400"
                      : "text-muted-foreground"
                }`}
              >
                {newValidation.status === "valid" ? (
                  <CheckCircle2 className="h-3.5 w-3.5 shrink-0" />
                ) : (
                  <AlertCircle className="h-3.5 w-3.5 shrink-0" />
                )}
                <span>{newValidation.message}</span>
              </div>
            )}
          </CardContent>
        </Card>
      </div>

      {/* Consumer Manifests */}
      <Card>
        <CardHeader className="flex flex-row items-start justify-between gap-2 space-y-0">
          <div>
            <div className="flex items-center gap-2">
              <CardTitle>Consumer Manifests</CardTitle>
              <Badge variant="outline">JSON / YAML Array</Badge>
            </div>
            <CardDescription className="mt-1">
              Each manifest requires <code className="font-mono">consumerId</code>,{" "}
              <code className="font-mono">name</code>,{" "}
              <code className="font-mono">type</code> (FRONTEND, MOBILE, BACKEND, EXTERNAL_PARTNER), and{" "}
              <code className="font-mono">dependencies</code>.
            </CardDescription>
          </div>
          <label className="inline-flex cursor-pointer items-center gap-1.5 rounded-md border border-border bg-secondary px-2.5 py-1.5 text-xs font-medium hover:bg-secondary/80">
            <Upload className="h-3.5 w-3.5" />
            Upload Manifests
            <input
              type="file"
              accept=".json,.yaml,.yml"
              className="sr-only"
              onChange={(e) => handleFileUpload(e, setManifestsText)}
            />
          </label>
        </CardHeader>
        <CardContent>
          <textarea
            value={manifestsText}
            onChange={(e) => setManifestsText(e.target.value)}
            rows={8}
            spellCheck={false}
            aria-label="Consumer manifests JSON or YAML"
            className="w-full rounded-md border border-input bg-background p-3 font-mono text-xs text-foreground focus:outline-none focus:ring-2 focus:ring-ring"
          />
        </CardContent>
      </Card>

      <div className="flex items-center justify-end gap-3">
        <Button
          type="submit"
          size="lg"
          disabled={createMutation.isPending}
        >
          <Play className="h-4 w-4" />
          {createMutation.isPending ? "Running Analysis..." : "Run Contract Analysis"}
        </Button>
      </div>
    </form>
  );
}
