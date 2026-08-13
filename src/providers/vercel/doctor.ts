import { getGitHead, isGitAncestor } from "../../core/git.js";
import type { VercelProductionContext } from "../../core/production-context.js";
import { compareProductionEnvironment } from "../../diagnostics/environment.js";
import { compareGitCommits } from "../../diagnostics/git-commit.js";
import {
  issueVerification,
  type CheckId,
  type CheckReason,
  type DiagnosticResult,
} from "../../diagnostics/types.js";
import { scanEnvironmentUsage } from "../../scanners/environment.js";
import { VercelApiClient, VercelApiError } from "./client.js";
import {
  selectVercelProductionOrigins,
  type VercelProductionOriginSelection,
} from "./origins.js";
import { readVercelProjectLink } from "./project-link.js";
import type { VercelClient, VercelDeployment } from "./types.js";

export interface VercelProductionReport {
  diagnostics: DiagnosticResult[];
  environment: DiagnosticResult[];
  context: VercelProductionContext;
}

export async function runVercelProductionDoctor(
  rootPath: string,
  token: string | undefined,
  clientOverride?: VercelClient,
): Promise<VercelProductionReport> {
  const linkResult = await readVercelProjectLink(rootPath);
  if (linkResult.status === "not_linked") return report(notLinkedDiagnostic());
  if (linkResult.status === "error") return report(invalidLinkDiagnostic());

  const { projectId, orgId } = linkResult.link;
  if (!token && !clientOverride) return report(authenticationRequiredDiagnostic(projectId, orgId));

  const client = clientOverride ?? new VercelApiClient(token as string);
  let projectName: string;
  try {
    const project = await client.getProject(projectId, orgId);
    projectName = project.name;
  } catch (error) {
    return report(
      apiFailureDiagnostic(
        "vercel-project-access",
        "vercel-project-connection",
        error,
        "production",
      ),
    );
  }

  const connected: DiagnosticResult = {
    id: "vercel-project-connected",
    checkId: "vercel-project-connection",
    provider: "vercel",
    section: "production",
    status: "pass",
    title: `Connected to Vercel project "${projectName}".`,
    evidence: [`Project ID: ${projectId}`, `Organization ID: ${orgId}`],
  };

  const [deployment, environment] = await Promise.all([
    diagnoseDeployment(rootPath, client, projectId, orgId, projectName),
    diagnoseEnvironment(rootPath, client, projectId, orgId),
  ]);
  return {
    diagnostics: [connected, ...deployment.diagnostics],
    environment,
    context: productionContext(deployment.origins),
  };
}

interface DeploymentDiagnosis {
  diagnostics: DiagnosticResult[];
  origins: VercelProductionOriginSelection;
}

async function diagnoseDeployment(
  rootPath: string,
  client: VercelClient,
  projectId: string,
  orgId: string,
  projectName: string,
): Promise<DeploymentDiagnosis> {
  try {
    const deployments = await client.listProductionDeployments(projectId, orgId);
    const latest = deployments.find((deployment) => deployment.target === "production");
    if (!latest) {
      return {
        diagnostics: [
          {
            id: "vercel-production-deployment-missing",
            checkId: "vercel-production-deployment",
            provider: "vercel",
            section: "production",
            status: "error",
            severity: "error",
            confidence: "high",
            title: "No ready Vercel Production deployment was found.",
            explanation:
              "Vercel returned no READY deployment targeted at Production for the linked project.",
            observed: {
              readyProductionDeploymentFound: false,
              target: "production",
            },
            recommendedAction: "review_missing_vercel_production_deployment",
            requiresProductionWrite: true,
            verification: issueVerification(
              "vercel-production-deployment-missing",
              "vercel-production-deployment",
            ),
            problem: true,
          },
        ],
        origins: emptyOrigins(),
      };
    }

    const deployment = await client.getDeployment(latest.uid, orgId);
    const origins = selectVercelProductionOrigins(deployment, projectName);
    const readyDiagnostic: DiagnosticResult = {
      id: "vercel-production-deployment-ready",
      checkId: "vercel-production-deployment",
      provider: "vercel",
      section: "production",
      status: "pass",
      title: "A ready Vercel Production deployment was found.",
    };
    const productionCommit = extractGitCommit(deployment);
    if (!productionCommit) {
      return {
        diagnostics: [
          readyDiagnostic,
          {
            id: "vercel-production-commit-unavailable",
            checkId: "vercel-production-commit",
            provider: "vercel",
            section: "production",
            status: "skipped",
            reason: "deployment_commit_unavailable",
            title: "The Production deployment Git commit could not be determined.",
            message: "Commit comparison was skipped.",
          },
        ],
        origins,
      };
    }

    let localCommit: string;
    try {
      localCommit = await getGitHead(rootPath);
    } catch {
      return {
        diagnostics: [
          readyDiagnostic,
          {
            id: "vercel-local-commit-unavailable",
            checkId: "vercel-production-commit",
            provider: "vercel",
            section: "production",
            status: "skipped",
            reason: "local_git_head_unavailable",
            title: "Local Git HEAD could not be determined.",
            message: "Commit comparison was skipped.",
          },
        ],
        origins,
      };
    }
    return {
      diagnostics: [
        readyDiagnostic,
        await compareGitCommits(rootPath, localCommit, productionCommit, isGitAncestor),
      ],
      origins,
    };
  } catch (error) {
    return {
      diagnostics: [
        apiFailureDiagnostic(
          "vercel-production-deployment-read",
          "vercel-production-deployment",
          error,
          "production",
        ),
      ],
      origins: emptyOrigins(),
    };
  }
}

async function diagnoseEnvironment(
  rootPath: string,
  client: VercelClient,
  projectId: string,
  orgId: string,
): Promise<DiagnosticResult[]> {
  try {
    const [requiredKeys, configuredVariables] = await Promise.all([
      scanEnvironmentUsage(rootPath),
      client.listEnvironmentVariables(projectId, orgId),
    ]);
    return compareProductionEnvironment(requiredKeys, configuredVariables);
  } catch (error) {
    if (error instanceof VercelApiError) {
      return [
        apiFailureDiagnostic(
          "vercel-production-environment-read",
          "vercel-production-environment",
          error,
          "environment",
        ),
      ];
    }
    return [
      {
        id: "vercel-environment-scan",
        checkId: "vercel-production-environment",
        provider: "vercel",
        section: "environment",
        status: "error",
        reason: "local_inspection_failed",
        title: "Source files could not be inspected for environment variable usage.",
      },
    ];
  }
}

export function extractGitCommit(deployment: VercelDeployment): string | undefined {
  if (isCommitSha(deployment.gitSource?.sha)) return deployment.gitSource.sha;
  const metadataKeys = ["githubCommitSha", "gitlabCommitSha", "bitbucketCommitSha"];
  for (const key of metadataKeys) {
    const value = deployment.meta?.[key];
    if (isCommitSha(value)) return value;
  }
  return undefined;
}

function isCommitSha(value: unknown): value is string {
  return typeof value === "string" && /^[a-f0-9]{7,64}$/i.test(value);
}

function report(diagnostic: DiagnosticResult): VercelProductionReport {
  return { diagnostics: [diagnostic], environment: [], context: { productionOrigins: [] } };
}

function productionContext(selection: VercelProductionOriginSelection): VercelProductionContext {
  const context: VercelProductionContext = {
    productionOrigins: selection.productionOrigins,
    aliases: selection.aliases,
  };
  if (selection.primaryOrigin) context.primaryOrigin = selection.primaryOrigin;
  return context;
}

function emptyOrigins(): VercelProductionOriginSelection {
  return { productionOrigins: [], primaryOrigin: undefined, aliases: [] };
}

function notLinkedDiagnostic(): DiagnosticResult {
  return {
    id: "vercel-project-link",
    checkId: "vercel-project-connection",
    provider: "vercel",
    section: "production",
    status: "skipped",
    reason: "project_not_linked",
    title: "This project is not linked to Vercel.",
    fix: "Run: vercel link",
  };
}

function invalidLinkDiagnostic(): DiagnosticResult {
  return {
    id: "vercel-project-link",
    checkId: "vercel-project-connection",
    provider: "vercel",
    section: "production",
    status: "error",
    reason: "project_link_invalid",
    title: ".vercel/project.json could not be read.",
    fix: "Run vercel link to repair the local project connection.",
  };
}

function authenticationRequiredDiagnostic(projectId: string, orgId: string): DiagnosticResult {
  return {
    id: "vercel-authentication",
    checkId: "vercel-project-connection",
    provider: "vercel",
    section: "production",
    status: "skipped",
    reason: "authentication_missing",
    title: "Production checks require Vercel authentication.",
    evidence: [`Project ID: ${projectId}`, `Organization ID: ${orgId}`],
    fix: "Set VERCEL_TOKEN and run VibeState again.",
  };
}

function apiFailureDiagnostic(
  id: string,
  checkId: CheckId,
  error: unknown,
  section: DiagnosticResult["section"],
): DiagnosticResult {
  if (error instanceof VercelApiError) {
    if (error.kind === "authentication") {
      return {
        id,
        checkId,
        provider: "vercel",
        section,
        status: "error",
        reason: "authentication_failed",
        title: "Vercel authentication failed.",
        fix: "Check VERCEL_TOKEN.",
      };
    }
    if (error.kind === "access") {
      return {
        id,
        checkId,
        provider: "vercel",
        section,
        status: "error",
        reason: "access_denied",
        title: "VibeState cannot access this Vercel project with the current token.",
      };
    }
    if (error.kind === "not_found") {
      return {
        id,
        checkId,
        provider: "vercel",
        section,
        status: "error",
        reason: "project_not_found",
        title: "The linked Vercel project could not be found.",
      };
    }
  }
  return {
    id,
    checkId,
    provider: "vercel",
    section,
    status: "error",
    reason: apiUnavailableReason(checkId),
    title: "Vercel could not be reached.",
    message: "Production checks were not completed.",
  };
}

function apiUnavailableReason(checkId: CheckId): CheckReason {
  return checkId === "vercel-production-deployment"
    ? "production_deployment_unavailable"
    : "provider_unavailable";
}
