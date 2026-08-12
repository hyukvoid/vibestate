import { isSystemEnvironmentKey } from "../scanners/environment.js";
import type { VercelEnvironmentVariable } from "../providers/vercel/types.js";
import type { DiagnosticResult } from "./types.js";

export function compareProductionEnvironment(
  requiredKeys: readonly string[],
  configuredVariables: readonly VercelEnvironmentVariable[],
): DiagnosticResult[] {
  const required = [...new Set(requiredKeys)]
    .filter((key) => !isSystemEnvironmentKey(key))
    .sort();
  if (required.length === 0) {
    return [
      {
        id: "vercel-environment-none",
        provider: "vercel",
        section: "environment",
        status: "skipped",
        title: "No user-configured environment variables were found in source files.",
      },
    ];
  }

  const productionKeys = new Set(
    configuredVariables.filter(isProductionVariable).map((variable) => variable.key),
  );

  return required.map((key) => {
    if (productionKeys.has(key)) {
      return {
        id: `vercel-environment-${key}`,
        provider: "vercel",
        section: "environment",
        status: "pass",
        title: `${key} is configured for Vercel Production.`,
      };
    }
    return {
      id: `vercel-environment-${key}`,
      provider: "vercel",
      section: "environment",
      status: "warning",
      title: `${key} is missing from Vercel Production.`,
      message: `${key} is used by your app but is not configured for Vercel Production.`,
      fix: `Add ${key} to the Production environment in Vercel Project Settings, then redeploy if needed.`,
      problem: true,
    };
  });
}

function isProductionVariable(variable: VercelEnvironmentVariable): boolean {
  if (Array.isArray(variable.target)) return variable.target.includes("production");
  return variable.target === "production";
}
