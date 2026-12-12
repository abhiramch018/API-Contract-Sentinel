const isTestEnvironment = (): boolean =>
  process.env.VITEST === "true" || process.env.NODE_ENV === "test";

export function logInfo(event: string, metadata?: Record<string, unknown>): void {
  if (isTestEnvironment()) return;
  const payload = metadata ? ` ${JSON.stringify(metadata)}` : "";
  console.info(`[API-CS] ${event}${payload}`);
}

export function logWarn(event: string, metadata?: Record<string, unknown>): void {
  if (isTestEnvironment()) return;
  const payload = metadata ? ` ${JSON.stringify(metadata)}` : "";
  console.warn(`[API-CS] ${event}${payload}`);
}
