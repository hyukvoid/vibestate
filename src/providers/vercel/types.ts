export interface VercelProjectLink {
  projectId: string;
  orgId: string;
}

export type VercelProjectLinkResult =
  | { status: "linked"; link: VercelProjectLink }
  | { status: "not_linked" }
  | { status: "error" };

export interface VercelProject {
  id: string;
  name: string;
}

export interface VercelDeploymentSummary {
  uid: string;
  target?: string | null;
}

export interface VercelDeployment {
  uid: string;
  target?: string | null;
  url?: string;
  alias?: string[];
  gitSource?: {
    sha?: string;
  };
  meta?: Record<string, unknown>;
}

export interface VercelEnvironmentVariable {
  key: string;
  target?: string | string[];
}

export interface VercelClient {
  getProject(projectId: string, orgId: string): Promise<VercelProject>;
  listProductionDeployments(
    projectId: string,
    orgId: string,
  ): Promise<VercelDeploymentSummary[]>;
  getDeployment(deploymentId: string, orgId: string): Promise<VercelDeployment>;
  listEnvironmentVariables(
    projectId: string,
    orgId: string,
  ): Promise<VercelEnvironmentVariable[]>;
}
