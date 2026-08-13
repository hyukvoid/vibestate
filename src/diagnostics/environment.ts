import type { VercelEnvironmentVariable } from "../providers/vercel/types.js";
import { isSystemEnvironmentKey } from "../scanners/environment.js";
import { issueVerification, type DiagnosticResult } from "./types.js";

const CHECK_ID = "vercel-production-environment" as const;

export function compareProductionEnvironment(
  requiredKeys: readonly string[],
  configuredVariables: readonly VercelEnvironmentVariable[],
): DiagnosticResult[] {
  const required = [...new Set(requiredKeys)]
    .filter((key) => !isSystemEnvironmentKey(key))
    .sort((left, right) => left.localeCompare(right));
  if (required.length === 0) {
    return [
      {
        id: "vercel-production-environment-none",
        checkId: CHECK_ID,
        provider: "vercel",
        section: "environment",
        status: "pass",
        title: "No environment variable names were found in source files.",
      },
    ];
  }

  const productionKeys = new Set(
    configuredVariables.filter(isProductionVariable).map((variable) => variable.key),
  );
  const missingKeys = required.filter((key) => !productionKeys.has(key));

  if (missingKeys.length === 0) {
    return [
      {
        id: "vercel-production-environment-match",
        checkId: CHECK_ID,
        provider: "vercel",
        section: "environment",
        status: "pass",
        title: "Environment variable names used by this app are configured for Vercel Production.",
      },
    ];
  }

  const count = missingKeys.length;
  return [
    {
      id: "vercel-env-missing",
      checkId: CHECK_ID,
      provider: "vercel",
      section: "environment",
      status: "error",
      severity: "error",
      confidence: "high",
      title: `Vercel Production is missing ${count} environment ${count === 1 ? "variable" : "variables"} used by this app.`,
      explanation:
        "VibeState found these names in source code but not in Production-scoped Vercel settings. A code path that uses them may fail.",
      message:
        "The repository uses these names, but Vercel does not report them as configured for Production.",
      evidence: missingKeys.map((key) => `Missing from Production: ${key}`),
      observed: {
        missingEnvironmentVariables: missingKeys.map((key) => ({
          environmentVariable: key,
          usedByRepository: true,
          configuredForProduction: false,
        })),
      },
      recommendedAction: "configure_missing_vercel_environment_variable",
      requiresProductionWrite: true,
      verification: issueVerification("vercel-env-missing", CHECK_ID),
      problem: true,
    },
  ];
}

function isProductionVariable(variable: VercelEnvironmentVariable): boolean {
  if (Array.isArray(variable.target)) return variable.target.includes("production");
  return variable.target === "production";
}
