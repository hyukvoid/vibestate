import type { VercelDeployment } from "./types.js";

export interface VercelProductionOriginSelection {
  productionOrigins: string[];
  primaryOrigin: string | undefined;
  aliases: string[];
}

export function selectVercelProductionOrigins(
  deployment: VercelDeployment,
  projectName?: string,
): VercelProductionOriginSelection {
  const deploymentOrigin = normalizeVercelOrigin(deployment.url);
  const assignedAliases = uniqueSorted(
    (deployment.alias ?? [])
      .map(normalizeVercelOrigin)
      .filter(isString)
      .filter((origin) => origin !== deploymentOrigin),
  );

  // A Production-target deployment can be staged without serving Production traffic.
  // Assigned aliases are the evidence that this deployment has a live Production origin.
  if (assignedAliases.length === 0) {
    return { productionOrigins: [], primaryOrigin: undefined, aliases: [] };
  }

  const customAliases = assignedAliases
    .filter((origin) => !isVercelHostname(origin))
    .sort((left, right) => left.localeCompare(right));
  const vercelAliases = assignedAliases
    .filter(isVercelHostname)
    .sort((left, right) => compareVercelAliases(left, right, projectName));
  const orderedAssignedAliases = [...customAliases, ...vercelAliases];
  const primaryOrigin = orderedAssignedAliases[0];
  const aliases = orderedAssignedAliases.slice(1);
  const productionOrigins = [
    ...orderedAssignedAliases,
    ...(deploymentOrigin ? [deploymentOrigin] : []),
  ];

  return { productionOrigins, primaryOrigin, aliases };
}

export function extractVercelProductionOrigins(deployment: VercelDeployment): string[] {
  return selectVercelProductionOrigins(deployment).productionOrigins;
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

function isVercelHostname(origin: string): boolean {
  return new URL(origin).hostname.endsWith(".vercel.app");
}

function compareVercelAliases(left: string, right: string, projectName: string | undefined): number {
  const expectedProjectOrigin = projectName
    ? normalizeVercelOrigin(`${projectName}.vercel.app`)
    : undefined;
  if (left === expectedProjectOrigin && right !== expectedProjectOrigin) return -1;
  if (right === expectedProjectOrigin && left !== expectedProjectOrigin) return 1;
  return left.localeCompare(right);
}

function uniqueSorted(values: readonly string[]): string[] {
  return [...new Set(values)].sort((left, right) => left.localeCompare(right));
}

function isString(value: string | undefined): value is string {
  return value !== undefined;
}
