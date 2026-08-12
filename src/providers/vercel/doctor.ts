import { getGitHead, isGitAncestor } from "../../core/git.js";
import { compareProductionEnvironment } from "../../diagnostics/environment.js";
import { compareGitCommits } from "../../diagnostics/git-commit.js";
import type { DiagnosticResult } from "../../diagnostics/types.js";
import { scanEnvironmentUsage } from "../../scanners/environment.js";
import { VercelApiClient, VercelApiError } from "./client.js";
import { extractVercelProductionOrigins } from "./origins.js";
import { readVercelProjectLink } from "./project-link.js";
import type { VercelClient, VercelDeployment } from "./types.js";

export interface VercelProductionReport {
  diagnostics: DiagnosticResult[];
  environment: DiagnosticResult[];
  context: {
    productionOrigins: string[];
  };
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
    return report(apiFailureDiagnostic("vercel-project-access", error));
  }

  const connected: DiagnosticResult = {
    id: "vercel-project-connected",
    provider: "vercel",
    section: "production",
    status: "pass",
    title: `Connected to Vercel project "${projectName}".`,
    evidence: [`Project ID: ${projectId}`, `Organization ID: ${orgId}`],
  };

  const [deployment, environment] = await Promise.all([
    diagnoseDeployment(rootPath, client, projectId, orgId),
    diagnoseEnvironment(rootPath, client, projectId, orgId),
  ]);
  return {
    diagnostics: [connected, ...deployment.diagnostics],
    environment,
    context: { productionOrigins: deployment.productionOrigins },
  };
}

interface DeploymentDiagnosis {
  diagnostics: DiagnosticResult[];
  productionOrigins: string[];
}

async function diagnoseDeployment(
  rootPath: string,
  client: VercelClient,
  projectId: string,
  orgId: string,
): Promise<DeploymentDiagnosis> {
  try {
    const deployments = await client.listProductionDeployments(projectId, orgId);
    const latest = deployments.find((deployment) => deployment.target === "production");
    if (!latest) {
      return {
        diagnostics: [{
          id: "vercel-production-deployment",
          provider: "vercel",
          section: "production",
          status: "warning",
          title: "No Production deployment was found.",
          problem: true,
        }],
        productionOrigins: [],
      };
    }

    const deployment = await client.getDeployment(latest.uid, orgId);
    const productionOrigins = extractVercelProductionOrigins(deployment);
    const productionCommit = extractGitCommit(deployment);
    if (!productionCommit) {
      return {
        diagnostics: [{
          id: "vercel-production-commit",
          provider: "vercel",
          section: "production",
          status: "skipped",
          title: "Production deployment was found, but its Git commit could not be determined.",
          message: "Commit comparison was skipped.",
        }],
        productionOrigins,
      };
    }

    let localCommit: string;
    try {
      localCommit = await getGitHead(rootPath);
    } catch {
      return {
        diagnostics: [{
          id: "vercel-local-commit",
          provider: "vercel",
          section: "production",
          status: "skipped",
          title: "Local Git HEAD could not be determined.",
          message: "Commit comparison was skipped.",
        }],
        productionOrigins,
      };
    }
    return {
      diagnostics: [await compareGitCommits(rootPath, localCommit, productionCommit, isGitAncestor)],
      productionOrigins,
    };
  } catch (error) {
    return {
      diagnostics: [apiFailureDiagnostic("vercel-production-deployment", error)],
      productionOrigins: [],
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
      return [apiFailureDiagnostic("vercel-production-environment", error, "environment")];
    }
    return [
      {
        id: "vercel-environment-scan",
        provider: "vercel",
        section: "environment",
        status: "error",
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

function notLinkedDiagnostic(): DiagnosticResult {
  return {
    id: "vercel-project-link",
    provider: "vercel",
    section: "production",
    status: "skipped",
    title: "This project is not linked to Vercel.",
    fix: "Run: vercel link",
  };
}

function invalidLinkDiagnostic(): DiagnosticResult {
  return {
    id: "vercel-project-link",
    provider: "vercel",
    section: "production",
    status: "error",
    title: ".vercel/project.json could not be read.",
    fix: "Run vercel link to repair the local project connection.",
  };
}

function authenticationRequiredDiagnostic(projectId: string, orgId: string): DiagnosticResult {
  return {
    id: "vercel-authentication",
    provider: "vercel",
    section: "production",
    status: "skipped",
    title: "Production checks require Vercel authentication.",
    evidence: [`Project ID: ${projectId}`, `Organization ID: ${orgId}`],
    fix: "Set VERCEL_TOKEN and run VibeState again.",
  };
}

function apiFailureDiagnostic(
  id: string,
  error: unknown,
  section: DiagnosticResult["section"] = "production",
): DiagnosticResult {
  if (error instanceof VercelApiError) {
    if (error.kind === "authentication") {
      return {
        id,
        provider: "vercel",
        section,
        status: "error",
        title: "Vercel authentication failed.",
        fix: "Check VERCEL_TOKEN.",
      };
    }
    if (error.kind === "access") {
      return {
        id,
        provider: "vercel",
        section,
        status: "error",
        title: "VibeState cannot access this Vercel project with the current token.",
      };
    }
    if (error.kind === "not_found") {
      return {
        id,
        provider: "vercel",
        section,
        status: "error",
        title: "The linked Vercel project could not be found.",
      };
    }
  }
  return {
    id,
    provider: "vercel",
    section,
    status: "error",
    title: "Vercel could not be reached.",
    message: "Production checks were skipped.",
  };
}
