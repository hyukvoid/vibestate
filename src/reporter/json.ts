import type { CheckResult, VibeStateReport } from "../core/report.js";
import type {
  IssueDiagnostic,
  IssueId,
  IssueObservedById,
} from "../diagnostics/types.js";
import { VIBESTATE_VERSION } from "../version.js";
import type {
  CoverageStatus,
  ProviderCoverage,
} from "../core/report.js";
import type { CrossProviderCapabilityId } from "../core/provider-capabilities.js";

export interface JsonReportV1 {
  schemaVersion: "1";
  vibestateVersion: string;
  projectRoot: string;
  summary: {
    issueCount: number;
    errorCount: number;
    warningCount: number;
  };
  coverage: {
    status: CoverageStatus;
    providers: ProviderCoverage[];
    crossProviderCapabilities: CrossProviderCapabilityId[];
  };
  providers: {
    vercel: {
      detected: boolean;
      connected: boolean;
      detectionStatus: "detected" | "not_detected" | "error";
    };
    railway: {
      detected: boolean;
      connected: boolean;
      detectionStatus: "detected" | "not_detected" | "error";
    };
    supabase: {
      detected: boolean;
      connected: boolean;
      detectionStatus: "detected" | "not_detected" | "error";
    };
  };
  production: {
    vercel: {
      primaryOrigin: string | null;
      aliases: string[];
    };
  };
  checks: JsonCheckV1[];
  issues: JsonIssueV1[];
}

export type JsonCheckV1 = Pick<CheckResult, "id" | "provider" | "status"> & {
  reason?: CheckResult["reason"];
};

export type JsonIssueV1 = Pick<
  IssueDiagnostic,
  | "id"
  | "provider"
  | "severity"
  | "confidence"
  | "title"
  | "explanation"
  | "recommendedAction"
  | "requiresProductionWrite"
> & {
  observed: IssueObservedById[IssueId];
  verification: {
    type: "rerun_vibestate";
    expectedIssueToDisappear: IssueId;
    requiredCheckId: IssueDiagnostic["checkId"];
    requiredCheckStatus: "completed";
  };
};

/**
 * Projects the internal report onto the public v1 JSON contract. Keep this a
 * whitelist: provider responses, diagnostic evidence, and secret-bearing
 * internal state must never be spread into machine output.
 */
export function toJsonReportV1(report: VibeStateReport): JsonReportV1 {
  const issues = report.issues.map(toJsonIssueV1);

  return {
    schemaVersion: "1",
    vibestateVersion: VIBESTATE_VERSION,
    projectRoot: report.projectRoot,
    summary: {
      issueCount: issues.length,
      errorCount: issues.filter((issue) => issue.severity === "error").length,
      warningCount: issues.filter((issue) => issue.severity === "warning").length,
    },
    coverage: {
      status: report.coverage.status,
      providers: report.coverage.providers.map((provider) => ({
        id: provider.id,
        detected: true,
        connected: provider.connected,
        capabilities: [...provider.capabilities],
      })),
      crossProviderCapabilities: [...report.coverage.crossProviderCapabilities],
    },
    providers: {
      vercel: {
        detected: report.providers.vercel.detected,
        connected: report.providers.vercel.connected,
        detectionStatus: report.providers.vercel.detectionStatus,
      },
      railway: {
        detected: report.providers.railway.detected,
        connected: report.providers.railway.connected,
        detectionStatus: report.providers.railway.detectionStatus,
      },
      supabase: {
        detected: report.providers.supabase.detected,
        connected: report.providers.supabase.connected,
        detectionStatus: report.providers.supabase.detectionStatus,
      },
    },
    production: {
      vercel: {
        primaryOrigin: report.production.vercel.primaryOrigin ?? null,
        aliases: uniqueSorted(report.production.vercel.aliases),
      },
    },
    checks: report.checks.map(toJsonCheck),
    issues,
  };
}

export function formatJsonReport(report: VibeStateReport): string {
  return JSON.stringify(toJsonReportV1(report), null, 2);
}

function toJsonCheck(check: CheckResult): JsonCheckV1 {
  const projected: JsonCheckV1 = {
    id: check.id,
    provider: check.provider,
    status: check.status,
  };
  if (check.reason !== undefined) projected.reason = check.reason;
  return projected;
}

export function toJsonIssueV1(issue: IssueDiagnostic): JsonIssueV1 {
  return {
    id: issue.id,
    provider: issue.provider,
    severity: issue.severity,
    confidence: issue.confidence,
    title: issue.title,
    explanation: issue.explanation,
    observed: projectObserved(issue),
    recommendedAction: issue.recommendedAction,
    requiresProductionWrite: issue.requiresProductionWrite,
    verification: {
      type: "rerun_vibestate",
      expectedIssueToDisappear: issue.verification.expectedIssueToDisappear,
      requiredCheckId: issue.verification.requiredCheckId,
      requiredCheckStatus: "completed",
    },
  };
}

function projectObserved(issue: IssueDiagnostic): IssueObservedById[IssueId] {
  switch (issue.id) {
    case "vercel-production-deployment-missing":
      return {
        readyProductionDeploymentFound: false,
        target: "production",
      };
    case "vercel-production-commit-different":
      return {
        localCommit: issue.observed.localCommit,
        productionCommit: issue.observed.productionCommit,
        relationship: issue.observed.relationship,
      };
    case "vercel-env-missing":
      return {
        missingEnvironmentVariables: issue.observed.missingEnvironmentVariables
          .map((variable) => ({
            environmentVariable: variable.environmentVariable,
            usedByRepository: true as const,
            configuredForProduction: false as const,
          }))
          .sort((left, right) =>
            left.environmentVariable.localeCompare(right.environmentVariable),
          ),
      };
    case "supabase-migration-local-only":
      return {
        localMigrations: issue.observed.localMigrations
          .map((migration) => ({
            version: migration.version,
            file: migration.file,
            remotePresent: false as const,
          }))
          .sort(compareLocalMigrations),
      };
    case "supabase-migration-remote-only":
      return {
        remoteMigrations: issue.observed.remoteMigrations
          .map((migration) => ({
            version: migration.version,
            name: migration.name,
            localPresent: false as const,
          }))
          .sort(compareRemoteMigrations),
      };
    case "supabase-migration-history-diverged":
      return {
        localOnlyMigrations: issue.observed.localOnlyMigrations
          .map((migration) => ({
            version: migration.version,
            file: migration.file,
            remotePresent: false as const,
          }))
          .sort(compareLocalMigrations),
        remoteOnlyMigrations: issue.observed.remoteOnlyMigrations
          .map((migration) => ({
            version: migration.version,
            name: migration.name,
            localPresent: false as const,
          }))
          .sort(compareRemoteMigrations),
      };
    case "supabase-auth-site-url-invalid":
      return {
        supabaseSiteUrlPresent: true,
        parseableHttpOrigin: false,
      };
    case "supabase-auth-localhost":
      return {
        vercelProductionOrigin: issue.observed.vercelProductionOrigin,
        supabaseSiteUrl: issue.observed.supabaseSiteUrl,
      };
    case "supabase-auth-production-origin-mismatch":
      return {
        vercelProductionOrigin: issue.observed.vercelProductionOrigin,
        supabaseSiteUrl: issue.observed.supabaseSiteUrl,
        productionOriginInRedirectAllowList:
          issue.observed.productionOriginInRedirectAllowList,
      };
    case "railway-project-token-mismatch":
      return {
        localProjectId: issue.observed.localProjectId,
        tokenProjectId: issue.observed.tokenProjectId,
        localEnvironmentId: issue.observed.localEnvironmentId,
        tokenEnvironmentId: issue.observed.tokenEnvironmentId,
      };
    case "railway-production-deployment-failed":
      return { deploymentId: issue.observed.deploymentId, status: issue.observed.status };
    case "railway-env-missing":
      return {
        missingEnvironmentVariables: issue.observed.missingEnvironmentVariables
          .map((variable) => ({
            environmentVariable: variable.environmentVariable,
            usedByRepository: true as const,
            configuredForProduction: false as const,
          }))
          .sort((left, right) => left.environmentVariable.localeCompare(right.environmentVariable)),
      };
    case "railway-production-commit-different":
      return {
        localCommit: issue.observed.localCommit,
        productionCommit: issue.observed.productionCommit,
        relationship: issue.observed.relationship,
      };
  }
}

function compareLocalMigrations(
  left: { version: string; file: string },
  right: { version: string; file: string },
): number {
  return left.version.localeCompare(right.version) || left.file.localeCompare(right.file);
}

function compareRemoteMigrations(
  left: { version: string; name: string },
  right: { version: string; name: string },
): number {
  return left.version.localeCompare(right.version) || left.name.localeCompare(right.name);
}

function uniqueSorted(values: readonly string[]): string[] {
  return [...new Set(values)].sort((left, right) => left.localeCompare(right));
}
