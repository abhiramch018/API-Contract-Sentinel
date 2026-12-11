import { RefreshCw, Server, Shield, Wrench } from "lucide-react";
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
import { useBackendHealth } from "@/hooks/useAnalyses";
import { useDemoMode } from "@/hooks/useDemoMode";
import { API_BASE_URL } from "@/services/apiClient";

export function SettingsPage() {
  const { demoMode, setDemoMode } = useDemoMode();
  const { data: health, isFetching, refetch, isError } = useBackendHealth();

  return (
    <div className="space-y-6">
      <Card>
        <CardHeader>
          <div className="flex items-center gap-2">
            <Server className="h-4 w-4 text-primary" />
            <CardTitle>Backend Connection</CardTitle>
          </div>
          <CardDescription>
            Configured via <code className="font-mono">VITE_API_BASE_URL</code>. No secrets or AI keys are stored in the frontend.
          </CardDescription>
        </CardHeader>
        <CardContent className="space-y-4">
          <div className="grid gap-4 sm:grid-cols-3">
            <div className="rounded-md border border-border bg-background/60 p-3">
              <div className="text-xs text-muted-foreground">API Base URL</div>
              <div className="mt-1 font-mono text-xs text-foreground">
                {API_BASE_URL}
              </div>
            </div>
            <div className="rounded-md border border-border bg-background/60 p-3">
              <div className="text-xs text-muted-foreground">Server Status</div>
              <div className="mt-1 flex items-center gap-2">
                <Badge variant={health?.server?.status === "available" ? "success" : "destructive"}>
                  {health?.server?.status ?? (isError ? "unreachable" : "checking")}
                </Badge>
              </div>
            </div>
            <div className="rounded-md border border-border bg-background/60 p-3">
              <div className="text-xs text-muted-foreground">MongoDB Readiness</div>
              <div className="mt-1">
                <Badge
                  variant={
                    health?.database?.status === "connected" ? "success" : "warning"
                  }
                >
                  {health?.database?.status ?? "unknown"}
                </Badge>
              </div>
            </div>
          </div>

          <Button
            variant="outline"
            size="sm"
            disabled={isFetching}
            onClick={async () => {
              await refetch();
              toast.success("Backend health check refreshed.");
            }}
          >
            <RefreshCw className={`h-3.5 w-3.5 ${isFetching ? "animate-spin" : ""}`} />
            Test Connection
          </Button>
        </CardContent>
      </Card>

      <Card>
        <CardHeader>
          <div className="flex items-center gap-2">
            <Wrench className="h-4 w-4 text-amber-400" />
            <CardTitle>Development Demo Mode</CardTitle>
          </div>
          <CardDescription>
            Use isolated demo fixtures to preview the Analysis Results dashboard when the backend or MongoDB is offline.
          </CardDescription>
        </CardHeader>
        <CardContent className="flex flex-col justify-between gap-4 sm:flex-row sm:items-center">
          <div className="text-xs text-muted-foreground">
            Current state:{" "}
            <span className="font-semibold text-foreground">
              {demoMode ? "Demo Mode Enabled" : "Live Backend Mode"}
            </span>
            . Demo data is never mixed with persisted analyses.
          </div>
          <Button
            variant={demoMode ? "outline" : "secondary"}
            size="sm"
            onClick={() => {
              setDemoMode(!demoMode);
              toast.info(!demoMode ? "Demo Mode enabled." : "Switched to Live Mode.");
            }}
          >
            {demoMode ? "Disable Demo Mode" : "Enable Demo Mode"}
          </Button>
        </CardContent>
      </Card>

      <Card>
        <CardHeader>
          <div className="flex items-center gap-2">
            <Shield className="h-4 w-4 text-emerald-400" />
            <CardTitle>Security & Architecture Boundaries</CardTitle>
          </div>
        </CardHeader>
        <CardContent className="space-y-2 text-xs text-muted-foreground">
          <p>
            • OpenRouter / Azure AI credentials and MongoDB connection strings remain strictly server-side in <code className="font-mono">API-CS/Backend</code>.
          </p>
          <p>
            • Deterministic compatibility and consumer impact reports are computed on the backend; AI explanations are strictly isolated as non-deterministic advisory context.
          </p>
        </CardContent>
      </Card>
    </div>
  );
}
