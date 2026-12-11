import { useState, type ReactNode } from "react";
import { Link, NavLink, useLocation } from "react-router-dom";
import {
  Activity,
  ChevronRight,
  FileDiff,
  FolderGit2,
  History,
  LayoutDashboard,
  Menu,
  PanelLeftClose,
  PanelLeftOpen,
  PlusCircle,
  Settings,
  ShieldAlert,
  Users,
  X,
} from "lucide-react";
import { Badge } from "@/components/ui/Badge";
import { Button } from "@/components/ui/Button";
import { useBackendHealth } from "@/hooks/useAnalyses";
import { useDemoMode } from "@/hooks/useDemoMode";
import { cn } from "@/utils/cn";

interface NavItem {
  to: string;
  label: string;
  icon: typeof LayoutDashboard;
  end?: boolean;
}

const NAV_ITEMS: NavItem[] = [
  { to: "/", label: "Dashboard", icon: LayoutDashboard, end: true },
  { to: "/projects", label: "API Projects", icon: FolderGit2 },
  { to: "/analyses/new", label: "New Analysis", icon: PlusCircle },
  { to: "/results", label: "Analysis Results", icon: FileDiff },
  { to: "/history", label: "Analysis History", icon: History },
  { to: "/consumers", label: "Consumer Impact", icon: Users },
  { to: "/settings", label: "Settings", icon: Settings },
];

const ROUTE_TITLES: Array<{ match: (path: string) => boolean; title: string; crumbs: Array<{ label: string; to?: string }> }> = [
  {
    match: (p) => p === "/",
    title: "Dashboard",
    crumbs: [{ label: "Overview" }],
  },
  {
    match: (p) => p === "/projects",
    title: "API Projects",
    crumbs: [{ label: "Home", to: "/" }, { label: "API Projects" }],
  },
  {
    match: (p) => p === "/analyses/new",
    title: "New Contract Analysis",
    crumbs: [{ label: "Home", to: "/" }, { label: "New Analysis" }],
  },
  {
    match: (p) => p.startsWith("/results"),
    title: "Analysis Results",
    crumbs: [
      { label: "Home", to: "/" },
      { label: "History", to: "/history" },
      { label: "Analysis Results" },
    ],
  },
  {
    match: (p) => p === "/history",
    title: "Analysis History",
    crumbs: [{ label: "Home", to: "/" }, { label: "Analysis History" }],
  },
  {
    match: (p) => p === "/consumers",
    title: "Consumer Impact",
    crumbs: [{ label: "Home", to: "/" }, { label: "Consumer Impact" }],
  },
  {
    match: (p) => p === "/settings",
    title: "Settings",
    crumbs: [{ label: "Home", to: "/" }, { label: "Settings" }],
  },
];

export function AppShell({ children }: { children: ReactNode }) {
  const [collapsed, setCollapsed] = useState(false);
  const [mobileOpen, setMobileOpen] = useState(false);
  const location = useLocation();
  const { data: health, isError: healthError } = useBackendHealth();
  const { demoMode, toggleDemoMode } = useDemoMode();

  const routeMeta =
    ROUTE_TITLES.find((item) => item.match(location.pathname)) ?? {
      title: "API Contract Sentinel",
      crumbs: [{ label: "Home", to: "/" }],
    };

  const backendConnected = Boolean(health?.success && health.database.status === "connected");
  const serverAvailable = Boolean(health?.server?.status === "available");

  const renderNavLinks = (isMobile = false) => (
    <nav aria-label="Primary navigation" className="flex-1 space-y-1 px-2.5 py-3">
      {NAV_ITEMS.map((item) => {
        const Icon = item.icon;
        return (
          <NavLink
            key={item.to}
            to={item.to}
            end={item.end}
            onClick={() => {
              if (isMobile) setMobileOpen(false);
            }}
            className={({ isActive }) =>
              cn(
                "group flex items-center gap-3 rounded-md px-3 py-2 text-sm font-medium transition-colors",
                isActive
                  ? "bg-primary/15 text-primary border border-primary/25"
                  : "text-muted-foreground hover:bg-accent hover:text-foreground border border-transparent",
                collapsed && !isMobile && "justify-center px-2",
              )
            }
            title={collapsed && !isMobile ? item.label : undefined}
          >
            <Icon className="h-4 w-4 shrink-0" aria-hidden="true" />
            {(!collapsed || isMobile) && <span className="truncate">{item.label}</span>}
          </NavLink>
        );
      })}
    </nav>
  );

  return (
    <div className="flex min-h-screen bg-background text-foreground">
      {/* Desktop Sidebar */}
      <aside
        className={cn(
          "hidden md:sticky md:top-0 md:flex md:h-screen md:flex-col md:border-r md:border-border md:bg-card/60 transition-all duration-200",
          collapsed ? "md:w-16" : "md:w-60",
        )}
      >
        <div className="flex h-14 items-center justify-between border-b border-border px-3">
          <Link
            to="/"
            className={cn(
              "flex items-center gap-2.5 overflow-hidden",
              collapsed && "justify-center",
            )}
          >
            <div className="flex h-8 w-8 shrink-0 items-center justify-center rounded-md bg-primary/15 text-primary border border-primary/30">
              <ShieldAlert className="h-4 w-4" aria-hidden="true" />
            </div>
            {!collapsed && (
              <div className="min-w-0">
                <div className="truncate text-sm font-semibold tracking-tight">
                  API-CS
                </div>
                <div className="truncate text-[10px] uppercase tracking-wider text-muted-foreground">
                  Contract Sentinel
                </div>
              </div>
            )}
          </Link>
          {!collapsed && (
            <Button
              variant="ghost"
              size="icon"
              className="h-7 w-7 text-muted-foreground"
              onClick={() => setCollapsed(true)}
              aria-label="Collapse sidebar"
            >
              <PanelLeftClose className="h-4 w-4" />
            </Button>
          )}
        </div>

        {renderNavLinks(false)}

        <div className="border-t border-border p-3">
          {collapsed ? (
            <Button
              variant="ghost"
              size="icon"
              className="w-full text-muted-foreground"
              onClick={() => setCollapsed(false)}
              aria-label="Expand sidebar"
            >
              <PanelLeftOpen className="h-4 w-4" />
            </Button>
          ) : (
            <div className="rounded-md border border-border bg-background/60 p-2.5 text-xs">
              <div className="flex items-center justify-between">
                <span className="font-medium text-muted-foreground">API Server</span>
                <span className="flex items-center gap-1.5">
                  <span
                    className={cn(
                      "h-2 w-2 rounded-full",
                      backendConnected
                        ? "bg-emerald-400"
                        : serverAvailable
                          ? "bg-amber-400"
                          : "bg-red-400",
                    )}
                  />
                  <span className="font-mono text-[11px]">
                    {backendConnected
                      ? "Ready"
                      : serverAvailable
                        ? "DB Down"
                        : healthError
                          ? "Offline"
                          : "Checking"}
                  </span>
                </span>
              </div>
            </div>
          )}
        </div>
      </aside>

      {/* Mobile Drawer */}
      {mobileOpen && (
        <div className="fixed inset-0 z-50 flex md:hidden" role="dialog" aria-modal="true">
          <div
            className="fixed inset-0 bg-black/60"
            onClick={() => setMobileOpen(false)}
          />
          <aside className="relative z-10 flex w-64 flex-col border-r border-border bg-card">
            <div className="flex h-14 items-center justify-between border-b border-border px-4">
              <div className="flex items-center gap-2">
                <ShieldAlert className="h-4 w-4 text-primary" />
                <span className="text-sm font-semibold">API-CS</span>
              </div>
              <Button
                variant="ghost"
                size="icon"
                onClick={() => setMobileOpen(false)}
                aria-label="Close navigation menu"
              >
                <X className="h-4 w-4" />
              </Button>
            </div>
            {renderNavLinks(true)}
          </aside>
        </div>
      )}

      {/* Main Content Area */}
      <div className="flex min-w-0 flex-1 flex-col">
        <header className="sticky top-0 z-30 flex h-14 items-center justify-between gap-4 border-b border-border bg-background/95 px-4 backdrop-blur sm:px-6">
          <div className="flex min-w-0 items-center gap-3">
            <Button
              variant="ghost"
              size="icon"
              className="md:hidden"
              onClick={() => setMobileOpen(true)}
              aria-label="Open navigation menu"
            >
              <Menu className="h-5 w-5" />
            </Button>

            <div className="min-w-0">
              <nav aria-label="Breadcrumb" className="hidden sm:flex items-center gap-1 text-xs text-muted-foreground">
                {routeMeta.crumbs.map((crumb, idx) => (
                  <span key={crumb.label} className="flex items-center gap-1">
                    {idx > 0 && <ChevronRight className="h-3 w-3" aria-hidden="true" />}
                    {crumb.to ? (
                      <Link to={crumb.to} className="hover:text-foreground transition-colors">
                        {crumb.label}
                      </Link>
                    ) : (
                      <span className="text-foreground/80">{crumb.label}</span>
                    )}
                  </span>
                ))}
              </nav>
              <h1 className="truncate text-base font-semibold tracking-tight">
                {routeMeta.title}
              </h1>
            </div>
          </div>

          <div className="flex items-center gap-2.5">
            <button
              type="button"
              onClick={toggleDemoMode}
              className={cn(
                "inline-flex items-center gap-1.5 rounded-md border px-2.5 py-1 text-xs font-medium transition-colors",
                demoMode
                  ? "border-amber-500/40 bg-amber-500/15 text-amber-300"
                  : "border-border bg-secondary/60 text-muted-foreground hover:text-foreground",
              )}
              title="Toggle isolated development demo fixtures"
            >
              <Activity className="h-3.5 w-3.5" aria-hidden="true" />
              <span>{demoMode ? "Demo Mode: ON" : "Live Mode"}</span>
            </button>

            <Link to="/analyses/new">
              <Button size="sm" className="hidden sm:inline-flex">
                <PlusCircle className="h-3.5 w-3.5" />
                Run Analysis
              </Button>
            </Link>

            <div
              className="hidden lg:flex items-center gap-2 rounded-md border border-border bg-card px-2.5 py-1"
              title="Local developer workspace"
            >
              <div className="flex h-6 w-6 items-center justify-center rounded-full bg-primary/20 text-xs font-semibold text-primary">
                DV
              </div>
              <span className="text-xs font-medium text-muted-foreground">
                Developer
              </span>
            </div>
          </div>
        </header>

        {demoMode && (
          <div
            role="status"
            className="flex flex-wrap items-center justify-between gap-2 border-b border-amber-500/30 bg-amber-500/10 px-4 py-2 text-xs text-amber-200 sm:px-6"
          >
            <div className="flex items-center gap-2">
              <Badge variant="warning">DEMO FIXTURE MODE</Badge>
              <span>
                Showing isolated development fixtures. Live backend analyses and persisted history are not mixed with demo data.
              </span>
            </div>
            <button
              type="button"
              onClick={toggleDemoMode}
              className="font-medium underline hover:text-amber-100"
            >
              Switch to Live Mode
            </button>
          </div>
        )}

        <main className="flex-1 p-4 sm:p-6">
          <div className="mx-auto max-w-7xl space-y-6">{children}</div>
        </main>
      </div>
    </div>
  );
}
