import type { VercelDeployment } from "./types.js";

export function extractVercelProductionOrigins(deployment: VercelDeployment): string[] {
  const aliases = (deployment.alias ?? []).map(normalizeVercelOrigin).filter(isString);
  // A Production-target deployment can be staged without serving Production traffic.
  // Assigned aliases are the evidence that this deployment has a live Production origin.
  if (aliases.length === 0) return [];

  const customAliases = aliases.filter((origin) => !new URL(origin).hostname.endsWith(".vercel.app"));
  const vercelAliases = aliases.filter((origin) => new URL(origin).hostname.endsWith(".vercel.app"));
  const deploymentOrigin = normalizeVercelOrigin(deployment.url);

  return [...new Set([...customAliases, ...vercelAliases, ...(deploymentOrigin ? [deploymentOrigin] : [])])];
}

function normalizeVercelOrigin(value: string | undefined): string | undefined {
  if (!value) return undefined;
  try {
    const url = new URL(/^https?:\/\//i.test(value) ? value : `https://${value}`);
    if (url.protocol !== "http:" && url.protocol !== "https:") return undefined;
    return url.origin;
  } catch {
    return undefined;
  }
}

function isString(value: string | undefined): value is string {
  return value !== undefined;
}
