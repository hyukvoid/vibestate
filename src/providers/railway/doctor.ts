import { getGitHead, isGitAncestor } from "../../core/git.js";
import { issueVerification, type DiagnosticResult } from "../../diagnostics/types.js";
import { scanEnvironmentUsage } from "../../scanners/environment.js";
import { RailwayApiClient, RailwayApiError } from "./client.js";
import { readRailwayLocalLink } from "./local-link.js";
import type { RailwayClient, RailwayDeployment, RailwayIdentity, RailwayService } from "./types.js";

export interface RailwayProductionReport {
  diagnostics: DiagnosticResult[];
  environment: DiagnosticResult[];
}

const RAILWAY_SYSTEM_VARIABLES = new Set([
  "RAILWAY_PUBLIC_DOMAIN", "RAILWAY_PRIVATE_DOMAIN", "RAILWAY_TCP_PROXY_DOMAIN",
  "RAILWAY_TCP_PROXY_PORT", "RAILWAY_TCP_APPLICATION_PORT", "RAILWAY_PROJECT_NAME",
  "RAILWAY_PROJECT_ID", "RAILWAY_ENVIRONMENT_NAME", "RAILWAY_ENVIRONMENT_ID",
  "RAILWAY_SERVICE_NAME", "RAILWAY_SERVICE_ID", "RAILWAY_REPLICA_ID",
  "RAILWAY_REPLICA_REGION", "RAILWAY_DEPLOYMENT_ID", "RAILWAY_SNAPSHOT_ID",
  "RAILWAY_VOLUME_NAME", "RAILWAY_VOLUME_MOUNT_PATH", "RAILWAY_GIT_COMMIT_SHA",
  "RAILWAY_GIT_AUTHOR", "RAILWAY_GIT_BRANCH", "RAILWAY_GIT_REPO_NAME",
  "RAILWAY_GIT_REPO_OWNER", "RAILWAY_GIT_COMMIT_MESSAGE",
]);

export async function runRailwayProductionDoctor(
  rootPath: string,
  token: string | undefined,
  clientOverride?: RailwayClient,
): Promise<RailwayProductionReport> {
  const link = await readRailwayLocalLink(rootPath);
  if (!token && !clientOverride) return report(authenticationMissing());
  const client = clientOverride ?? new RailwayApiClient(token as string);
  let identity: RailwayIdentity;
  try { identity = await client.getIdentity(); }
  catch (error) { return report(apiFailure("railway-project-connection", error)); }

  if (link.status === "linked" &&
      (link.link.projectId !== identity.projectId || link.link.environmentId !== identity.environmentId)) {
    return report({
      id: "railway-project-token-mismatch", checkId: "railway-project-identity", provider: "railway",
      section: "production", status: "error", severity: "error", confidence: "high", problem: true,
      title: "The Railway project token does not match the local Railway link.",
      explanation: "VibeState will not guess which Railway project or environment is Production.",
      observed: { localProjectId: link.link.projectId, tokenProjectId: identity.projectId,
        localEnvironmentId: link.link.environmentId, tokenEnvironmentId: identity.environmentId },
      recommendedAction: "review_railway_project_token_mismatch", requiresProductionWrite: false,
      verification: issueVerification("railway-project-token-mismatch", "railway-project-identity"),
    });
  }

  const diagnostics: DiagnosticResult[] = [{
    id: "railway-project-connected", checkId: "railway-project-connection", provider: "railway",
    section: "production", status: "pass", title: "Connected to the Railway Production project.",
  }, {
    id: "railway-project-identity-confirmed", checkId: "railway-project-identity", provider: "railway",
    section: "production", status: "pass", title: "Railway project and environment identity were confirmed.",
  }];

  let services: RailwayService[];
  try { services = await client.listServices(identity.projectId); }
  catch (error) { diagnostics.push(apiFailure("railway-service-selection", error)); return { diagnostics, environment: [] }; }
  const selected = selectService(services, link.status === "linked" ? link.link.serviceId : undefined);
  if (!selected) {
    diagnostics.push({ id: "railway-service-selection", checkId: "railway-service-selection", provider: "railway",
      section: "production", status: "skipped", reason: "service_ambiguous",
      title: "Railway service selection is ambiguous.", message: "No service was selected automatically." });
    return { diagnostics, environment: [] };
  }
  diagnostics.push({ id: "railway-service-selected", checkId: "railway-service-selection", provider: "railway",
    section: "production", status: "pass", title: `Selected Railway service "${safeLabel(selected.name)}".` });

  const [deploymentResult, environment] = await Promise.all([
    diagnoseDeployment(rootPath, client, identity, selected.id),
    diagnoseEnvironment(rootPath, client, identity, selected.id),
  ]);
  return { diagnostics: [...diagnostics, ...deploymentResult], environment };
}

export function selectService(services: RailwayService[], linkedServiceId?: string): RailwayService | undefined {
  if (linkedServiceId) return services.find((service) => service.id === linkedServiceId);
  return services.length === 1 ? services[0] : undefined;
}

async function diagnoseDeployment(rootPath: string, client: RailwayClient, identity: RailwayIdentity, serviceId: string): Promise<DiagnosticResult[]> {
  let deployments: RailwayDeployment[];
  try { deployments = await client.listDeployments(identity.projectId, identity.environmentId, serviceId); }
  catch (error) { return [apiFailure("railway-production-deployment", error)]; }
  const latest = deployments[0];
  if (!latest) return [{ id: "railway-production-deployment-unavailable", checkId: "railway-production-deployment", provider: "railway", section: "production", status: "skipped", reason: "production_deployment_unavailable", title: "No Railway deployment was found." }];
  const normalized = normalizeStatus(latest.status);
  if (normalized === "failed") return [{
    id: "railway-production-deployment-failed", checkId: "railway-production-deployment", provider: "railway",
    section: "production", status: "error", severity: "error", confidence: "high", problem: true,
    title: "The latest Railway deployment failed.", explanation: "Railway reports the selected service deployment as failed.",
    observed: { deploymentId: safeValue(latest.id), status: safeValue(latest.status) },
    recommendedAction: "review_failed_railway_deployment", requiresProductionWrite: true,
    verification: issueVerification("railway-production-deployment-failed", "railway-production-deployment"),
  }];
  if (normalized === "building") return [{ id: "railway-production-deployment-progress", checkId: "railway-production-deployment", provider: "railway", section: "production", status: "skipped", reason: "deployment_in_progress", title: "The latest Railway deployment is still in progress." }];
  if (normalized === "unknown") return [{ id: "railway-production-deployment-unknown", checkId: "railway-production-deployment", provider: "railway", section: "production", status: "skipped", reason: "provider_context_unavailable", title: "The latest Railway deployment status is not recognized." }];
  const results: DiagnosticResult[] = [{ id: "railway-production-deployment-ready", checkId: "railway-production-deployment", provider: "railway", section: "production", status: "pass", title: "The latest Railway deployment is running." }];
  if (!latest.commitSha) { results.push({ id: "railway-production-commit-unavailable", checkId: "railway-production-commit", provider: "railway", section: "production", status: "skipped", reason: "deployment_commit_unavailable", title: "The Railway deployment Git commit could not be determined." }); return results; }
  try {
    const local = await getGitHead(rootPath);
    if (local === latest.commitSha) results.push({ id: "railway-production-commit-match", checkId: "railway-production-commit", provider: "railway", section: "production", status: "pass", title: "Railway Production is running the local Git commit." });
    else {
      let behind = false;
      try { behind = (await isGitAncestor(rootPath, latest.commitSha, local)) === true; } catch { /* uncertain */ }
      results.push({ id: "railway-production-commit-different", checkId: "railway-production-commit", provider: "railway", section: "production", status: "warning", severity: "warning", confidence: behind ? "high" : "medium", problem: true, title: "Railway Production is running a different commit.", explanation: behind ? "The Production commit is an ancestor of local HEAD." : "Commit ancestry could not be confirmed.", observed: { localCommit: local, productionCommit: latest.commitSha, relationship: behind ? "production_ancestor_of_local" : "different_unconfirmed" }, recommendedAction: "review_railway_commit_difference", requiresProductionWrite: true, verification: issueVerification("railway-production-commit-different", "railway-production-commit") });
    }
  } catch { results.push({ id: "railway-local-commit-unavailable", checkId: "railway-production-commit", provider: "railway", section: "production", status: "skipped", reason: "local_git_head_unavailable", title: "Local Git HEAD could not be determined." }); }
  return results;
}

async function diagnoseEnvironment(rootPath: string, client: RailwayClient, identity: RailwayIdentity, serviceId: string): Promise<DiagnosticResult[]> {
  try {
    const [used, configured] = await Promise.all([scanEnvironmentUsage(rootPath), client.listVariableNames(identity.projectId, identity.environmentId, serviceId)]);
    const available = new Set([...configured, ...RAILWAY_SYSTEM_VARIABLES]);
    const missing = used.filter((key) => !available.has(key)).sort();
    if (missing.length === 0) return [{ id: "railway-environment-match", checkId: "railway-production-environment", provider: "railway", section: "environment", status: "pass", title: "Repository environment variable names are configured for Railway Production." }];
    return [{ id: "railway-env-missing", checkId: "railway-production-environment", provider: "railway", section: "environment", status: "error", severity: "error", confidence: "high", problem: true, title: `Railway Production is missing ${missing.length} environment variable${missing.length === 1 ? "" : "s"} used by this app.`, explanation: "VibeState found these names in source code but not in the selected Railway service and environment.", evidence: missing.map((key) => `Missing: ${key}`), observed: { missingEnvironmentVariables: missing.map((environmentVariable) => ({ environmentVariable, usedByRepository: true as const, configuredForProduction: false as const })) }, recommendedAction: "configure_missing_railway_environment_variable", requiresProductionWrite: true, verification: issueVerification("railway-env-missing", "railway-production-environment") }];
  } catch (error) { return [apiFailure("railway-production-environment", error)]; }
}

function normalizeStatus(status: string): "ready" | "failed" | "building" | "unknown" { const value = status.toUpperCase(); if (["SUCCESS", "SLEEPING"].includes(value)) return "ready"; if (["FAILED", "CRASHED"].includes(value)) return "failed"; if (["BUILDING", "DEPLOYING", "WAITING", "QUEUED"].includes(value)) return "building"; return "unknown"; }
function authenticationMissing(): DiagnosticResult { return { id: "railway-authentication", checkId: "railway-project-connection", provider: "railway", section: "production", status: "skipped", reason: "authentication_missing", title: "Railway was detected, but Production access was not configured.", fix: "Set RAILWAY_TOKEN and run VibeState again." }; }
function apiFailure(checkId: "railway-project-connection" | "railway-service-selection" | "railway-production-deployment" | "railway-production-environment", error: unknown): DiagnosticResult { const reason = error instanceof RailwayApiError ? error.kind === "authentication" ? "authentication_failed" : error.kind === "access" ? "access_denied" : "provider_unavailable" : "provider_unavailable"; return { id: `${checkId}-read`, checkId, provider: "railway", section: checkId === "railway-production-environment" ? "environment" : "production", status: "error", reason, title: "Railway Production checks could not be completed." }; }
function report(diagnostic: DiagnosticResult): RailwayProductionReport { return { diagnostics: [diagnostic], environment: [] }; }
function safeLabel(value: string): string { return value.replace(/[\r\n\x00-\x1f\x7f\x1b]/g, " ").slice(0, 100); }
function safeValue(value: string): string { return safeLabel(value); }
