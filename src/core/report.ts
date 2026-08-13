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
import type { RailwayProductionReport } from "../providers/railway/doctor.js";
import {
  CROSS_PROVIDER_CAPABILITIES,
  PROVIDER_REGISTRY,
  type CrossProviderCapabilityId,
  type ProviderCapabilityId,
  type ProviderId,
} from "./provider-capabilities.js";

export type CheckStatus = "completed" | "skipped" | "failed" | "not_applicable";

export interface CheckResult {
  id: CheckId;
  provider: DiagnosticProvider;
  status: CheckStatus;
  reason?: CheckReason;
}

export interface ProductionReports {
  vercel: VercelProductionReport;
  railway?: RailwayProductionReport | undefined;
  supabase: SupabaseProductionReport | undefined;
  crossProvider: DiagnosticResult[];
}

export interface ProviderState {
  detected: boolean;
  connected: boolean;
  detectionStatus: "detected" | "not_detected" | "error";
}

export type CoverageStatus = "complete" | "partial" | "local-only";

export interface ProviderCoverage {
  id: ProviderId;
  detected: true;
  connected: boolean;
  capabilities: ProviderCapabilityId[];
}

export interface ProductionCoverage {
  status: CoverageStatus;
  providers: ProviderCoverage[];
  crossProviderCapabilities: CrossProviderCapabilityId[];
}

export interface VibeStateReport {
  projectRoot: string;
  detection: ProjectDetection;
  productionReports: ProductionReports;
  providers: {
    vercel: ProviderState;
    railway: ProviderState;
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
  coverage: ProductionCoverage;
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
  { id: "railway-local-detection", provider: "railway" },
  { id: "railway-project-connection", provider: "railway" },
  { id: "railway-project-identity", provider: "railway" },
  { id: "railway-service-selection", provider: "railway" },
  { id: "railway-production-deployment", provider: "railway" },
  { id: "railway-production-environment", provider: "railway" },
  { id: "railway-production-commit", provider: "railway" },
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
  const railwayDetected = isDetected(detection, "railway");
  const supabaseDetected = isDetected(detection, "supabase") || productionReports.supabase !== undefined;
  const vercelDetectionStatus = providerDetectionStatus(detection, "vercel");
  const railwayDetectionStatus = providerDetectionStatus(detection, "railway");
  const localSupabaseDetectionStatus = providerDetectionStatus(detection, "supabase");
  const supabaseDetectionStatus =
    productionReports.supabase && localSupabaseDetectionStatus === "not_detected"
      ? "detected"
      : localSupabaseDetectionStatus;
  const vercelConnected = diagnostics.some(
    (diagnostic) => diagnostic.id === "vercel-project-connected" && diagnostic.status === "pass",
  );
  const supabaseConnected = diagnostics.some(
    (diagnostic) => diagnostic.id === "supabase-project-connected" && diagnostic.status === "pass",
  );
  const railwayConnected = diagnostics.some(
    (diagnostic) => diagnostic.id === "railway-project-connected" && diagnostic.status === "pass",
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

  const checks = checkDefinitions.map((definition) =>
    buildCheck(
      definition,
      diagnostics,
      productionReports,
      vercelDetectionStatus,
      railwayDetectionStatus,
      supabaseDetectionStatus,
    ),
  );
  const providers = {
    vercel: {
      detected: vercelDetected,
      connected: vercelConnected,
      detectionStatus: vercelDetectionStatus,
    },
    railway: {
      detected: railwayDetected,
      connected: railwayConnected,
      detectionStatus: railwayDetectionStatus,
    },
    supabase: {
      detected: supabaseDetected,
      connected: supabaseConnected,
      detectionStatus: supabaseDetectionStatus,
    },
  };

  return {
    projectRoot: detection.rootPath,
    detection,
    productionReports,
    providers,
    production: {
      vercel: {
        primaryOrigin,
        aliases: [...new Set(aliases)].sort((left, right) => left.localeCompare(right)),
      },
    },
    checks,
    issues,
    coverage: buildCoverage(providers, checks),
  };
}

export function allRequiredChecksCompleted(report: VibeStateReport): boolean {
  return report.coverage.status === "complete";
}

function buildCoverage(
  providers: VibeStateReport["providers"],
  checks: readonly CheckResult[],
): ProductionCoverage {
  const detectedProviders = PROVIDER_REGISTRY.filter(
    (definition) => providers[definition.id].detected,
  ).map((definition) => ({
    id: definition.id,
    detected: true as const,
    connected: providers[definition.id].connected,
    capabilities: definition.capabilities.map((capability) => capability.id as ProviderCapabilityId),
  }));

  if (detectedProviders.length === 0) {
    return { status: "local-only", providers: [], crossProviderCapabilities: [] };
  }

  const bothDetected = providers.vercel.detected && providers.supabase.detected;
  const relevantCheckIds = new Set(
    PROVIDER_REGISTRY.filter((definition) => providers[definition.id].detected)
      .flatMap((definition) => definition.capabilities)
      .flatMap((capability) => capability.checkIds),
  );
  if (bothDetected) {
    for (const capability of CROSS_PROVIDER_CAPABILITIES) {
      for (const checkId of capability.checkIds) relevantCheckIds.add(checkId);
    }
  }
  const complete = [...relevantCheckIds].every(
    (checkId) => checks.find((check) => check.id === checkId)?.status === "completed",
  );

  return {
    status: complete ? "complete" : "partial",
    providers: detectedProviders,
    crossProviderCapabilities: bothDetected
      ? CROSS_PROVIDER_CAPABILITIES.map((capability) => capability.id as CrossProviderCapabilityId)
      : [],
  };
}

function allDiagnostics(reports: ProductionReports): DiagnosticResult[] {
  return [
    ...reports.vercel.diagnostics,
    ...reports.vercel.environment,
    ...(reports.railway?.diagnostics ?? []),
    ...(reports.railway?.environment ?? []),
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
  railwayDetectionStatus: ProviderState["detectionStatus"],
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
  if (definition.id === "railway-local-detection") {
    return railwayDetectionStatus === "error"
      ? checkWithReason(definition, "failed", "local_inspection_failed")
      : { id: definition.id, provider: definition.provider, status: "completed" };
  }
  if (definition.provider === "vercel" && vercelDetectionStatus === "not_detected") {
    return checkWithReason(definition, "not_applicable", "provider_not_detected");
  }
  if (definition.provider === "railway" && !reports.railway) {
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
    (definition.provider === "railway" && railwayDetectionStatus === "error") ||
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
      : definition.provider === "railway"
        ? "railway-project-connection"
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

function isDetected(detection: ProjectDetection, id: ProviderId): boolean {
  return detection.providers.some((result) => result.id === id && result.status === "detected");
}

function providerDetectionStatus(
  detection: ProjectDetection,
  id: ProviderId,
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
