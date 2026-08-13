import type { ProjectDetection } from "./types.js";
import type {
  CheckId,
  CheckReason,
  DiagnosticProvider,
  DiagnosticResult,
  IssueDiagnostic,
  NonIssueDiagnostic,
} from "../diagnostics/types.js";
import type { SupabaseProductionReport } from "../providers/supabase/doctor.js";
import type { VercelProductionReport } from "../providers/vercel/doctor.js";

export type CheckStatus = "completed" | "skipped" | "failed" | "not_applicable";

export interface CheckResult {
  id: CheckId;
  provider: DiagnosticProvider;
  status: CheckStatus;
  reason?: CheckReason;
}

export interface ProductionReports {
  vercel: VercelProductionReport;
  supabase: SupabaseProductionReport | undefined;
  crossProvider: DiagnosticResult[];
}

export interface ProviderState {
  detected: boolean;
  connected: boolean;
  detectionStatus: "detected" | "not_detected" | "error";
}

export interface VibeStateReport {
  projectRoot: string;
  detection: ProjectDetection;
  productionReports: ProductionReports;
  providers: {
    vercel: ProviderState;
    supabase: ProviderState;
  };
  production: {
    vercel: {
      primaryOrigin: string | undefined;
      aliases: string[];
    };
  };
  checks: CheckResult[];
  issues: IssueDiagnostic[];
}

interface CheckDefinition {
  id: CheckId;
  provider: DiagnosticProvider;
}

const CHECK_DEFINITIONS: readonly CheckDefinition[] = [
  { id: "vercel-local-detection", provider: "vercel" },
  { id: "vercel-project-connection", provider: "vercel" },
  { id: "vercel-production-deployment", provider: "vercel" },
  { id: "vercel-production-commit", provider: "vercel" },
  { id: "vercel-production-environment", provider: "vercel" },
  { id: "supabase-local-detection", provider: "supabase" },
  { id: "supabase-project-connection", provider: "supabase" },
  { id: "supabase-local-migration-filenames", provider: "supabase" },
  { id: "supabase-production-migrations", provider: "supabase" },
  { id: "supabase-auth-config", provider: "supabase" },
  { id: "supabase-auth-production-origin", provider: "cross-provider" },
];

export function buildVibeStateReport(
  detection: ProjectDetection,
  productionReports: ProductionReports,
): VibeStateReport {
  const diagnostics = allDiagnostics(productionReports);
  const issues = diagnostics.filter(isIssue).sort(compareIssues);
  const vercelDetected = isDetected(detection, "vercel");
  const supabaseDetected = isDetected(detection, "supabase");
  const vercelDetectionStatus = providerDetectionStatus(detection, "vercel");
  const supabaseDetectionStatus = providerDetectionStatus(detection, "supabase");
  const vercelConnected = diagnostics.some(
    (diagnostic) => diagnostic.id === "vercel-project-connected" && diagnostic.status === "pass",
  );
  const supabaseConnected = diagnostics.some(
    (diagnostic) => diagnostic.id === "supabase-project-connected" && diagnostic.status === "pass",
  );
  const checkDefinitions = diagnostics.some(
    (diagnostic) => diagnostic.checkId === "supabase-production-doctor",
  )
    ? [
        ...CHECK_DEFINITIONS,
        { id: "supabase-production-doctor", provider: "supabase" } as const,
      ]
    : CHECK_DEFINITIONS;
  const vercelContext = productionReports.vercel.context;
  const primaryOrigin = vercelContext.primaryOrigin ?? vercelContext.productionOrigins[0];
  const aliases = vercelContext.aliases
    ? [...vercelContext.aliases]
    : vercelContext.productionOrigins.filter((origin) => origin !== primaryOrigin);

  return {
    projectRoot: detection.rootPath,
    detection,
    productionReports,
    providers: {
      vercel: {
        detected: vercelDetected,
        connected: vercelConnected,
        detectionStatus: vercelDetectionStatus,
      },
      supabase: {
        detected: supabaseDetected,
        connected: supabaseConnected,
        detectionStatus: supabaseDetectionStatus,
      },
    },
    production: {
      vercel: {
        primaryOrigin,
        aliases: [...new Set(aliases)].sort((left, right) => left.localeCompare(right)),
      },
    },
    checks: checkDefinitions.map((definition) =>
      buildCheck(
        definition,
        diagnostics,
        productionReports,
        vercelDetectionStatus,
        supabaseDetectionStatus,
      ),
    ),
    issues,
  };
}

export function allRequiredChecksCompleted(report: VibeStateReport): boolean {
  return report.checks.every(
    (check) => check.status === "completed" || check.status === "not_applicable",
  );
}

function allDiagnostics(reports: ProductionReports): DiagnosticResult[] {
  return [
    ...reports.vercel.diagnostics,
    ...reports.vercel.environment,
    ...(reports.supabase?.diagnostics ?? []),
    ...(reports.supabase?.database ?? []),
    ...(reports.supabase?.auth ?? []),
    ...reports.crossProvider,
  ];
}

function buildCheck(
  definition: CheckDefinition,
  diagnostics: readonly DiagnosticResult[],
  reports: ProductionReports,
  vercelDetectionStatus: ProviderState["detectionStatus"],
  supabaseDetectionStatus: ProviderState["detectionStatus"],
): CheckResult {
  if (definition.id === "vercel-local-detection") {
    return vercelDetectionStatus === "error"
      ? checkWithReason(definition, "failed", "local_inspection_failed")
      : { id: definition.id, provider: definition.provider, status: "completed" };
  }
  if (definition.id === "supabase-local-detection") {
    return supabaseDetectionStatus === "error"
      ? checkWithReason(definition, "failed", "local_inspection_failed")
      : { id: definition.id, provider: definition.provider, status: "completed" };
  }
  if (definition.provider === "vercel" && vercelDetectionStatus === "not_detected") {
    return checkWithReason(definition, "not_applicable", "provider_not_detected");
  }
  if (
    definition.provider === "cross-provider" &&
    (vercelDetectionStatus === "not_detected" || !reports.supabase)
  ) {
    return checkWithReason(definition, "not_applicable", "provider_not_detected");
  }
  if (definition.provider === "supabase" && !reports.supabase) {
    return checkWithReason(definition, "not_applicable", "provider_not_detected");
  }

  const matches = diagnostics.filter((diagnostic) => diagnostic.checkId === definition.id);
  if (matches.length > 0) {
    if (matches.some((diagnostic) => diagnostic.problem === true)) {
      return { id: definition.id, provider: definition.provider, status: "completed" };
    }
    const failed = matches.find(
      (diagnostic): diagnostic is NonIssueDiagnostic =>
        diagnostic.problem !== true && diagnostic.status === "error",
    );
    if (failed) {
      return checkWithReason(
        definition,
        "failed",
        failed.reason ?? "provider_unavailable",
      );
    }
    const incomplete = matches.find(
      (diagnostic): diagnostic is NonIssueDiagnostic =>
        diagnostic.problem !== true && diagnostic.reason !== undefined,
    );
    if (incomplete?.reason) return checkWithReason(definition, "skipped", incomplete.reason);
    if (matches.some((diagnostic) => diagnostic.status === "pass" || diagnostic.status === "warning")) {
      return { id: definition.id, provider: definition.provider, status: "completed" };
    }
    const skipped = matches.find(
      (diagnostic): diagnostic is NonIssueDiagnostic =>
        diagnostic.problem !== true && diagnostic.status === "skipped",
    );
    return checkWithReason(definition, "skipped", skipped?.reason ?? "provider_context_unavailable");
  }

  if (
    (definition.provider === "vercel" && vercelDetectionStatus === "error") ||
    (definition.provider === "supabase" && supabaseDetectionStatus === "error") ||
    (definition.provider === "cross-provider" &&
      (vercelDetectionStatus === "error" || supabaseDetectionStatus === "error"))
  ) {
    return checkWithReason(definition, "skipped", "local_inspection_failed");
  }

  const upstreamReason = upstreamUnavailableReason(definition, diagnostics);
  if (upstreamReason) return checkWithReason(definition, "skipped", upstreamReason);

  return checkWithReason(definition, "skipped", "provider_context_unavailable");
}

function upstreamUnavailableReason(
  definition: CheckDefinition,
  diagnostics: readonly DiagnosticResult[],
): CheckReason | undefined {
  if (definition.id === "vercel-production-commit") {
    const deployment = diagnostics.find(
      (diagnostic) => diagnostic.checkId === "vercel-production-deployment",
    );
    if (deployment?.problem === true) return "production_deployment_unavailable";
    if (deployment && "reason" in deployment && deployment.reason) return deployment.reason;
  }

  const connectionId =
    definition.provider === "vercel"
      ? "vercel-project-connection"
      : definition.provider === "supabase"
        ? "supabase-project-connection"
        : undefined;
  if (!connectionId || definition.id === connectionId) return undefined;
  const connection = diagnostics.find(
    (diagnostic) => diagnostic.checkId === connectionId && diagnostic.status !== "pass",
  );
  return connection && "reason" in connection ? connection.reason : undefined;
}

function checkWithReason(
  definition: CheckDefinition,
  status: Exclude<CheckStatus, "completed">,
  reason: CheckReason,
): CheckResult {
  return { id: definition.id, provider: definition.provider, status, reason };
}

function isIssue(diagnostic: DiagnosticResult): diagnostic is IssueDiagnostic {
  return diagnostic.problem === true;
}

function isDetected(detection: ProjectDetection, id: "vercel" | "supabase"): boolean {
  return detection.providers.some((result) => result.id === id && result.status === "detected");
}

function providerDetectionStatus(
  detection: ProjectDetection,
  id: "vercel" | "supabase",
): ProviderState["detectionStatus"] {
  return detection.providers.find((result) => result.id === id)?.status ?? "not_detected";
}

function compareIssues(left: IssueDiagnostic, right: IssueDiagnostic): number {
  const severityOrder = { error: 0, warning: 1, info: 2 } as const;
  return (
    severityOrder[left.severity] - severityOrder[right.severity] ||
    left.provider.localeCompare(right.provider) ||
    left.id.localeCompare(right.id)
  );
}
