import type {
  VercelClient,
  VercelDeployment,
  VercelDeploymentSummary,
  VercelEnvironmentVariable,
  VercelProject,
} from "./types.js";

type FetchImplementation = (input: string | URL, init?: RequestInit) => Promise<Response>;

export type VercelApiErrorKind = "authentication" | "access" | "not_found" | "unavailable";

export class VercelApiError extends Error {
  constructor(readonly kind: VercelApiErrorKind) {
    super(`Vercel API request failed: ${kind}`);
    this.name = "VercelApiError";
  }
}

export class VercelApiClient implements VercelClient {
  constructor(
    private readonly token: string,
    private readonly fetchImplementation: FetchImplementation = fetch,
  ) {}

  async getProject(projectId: string, orgId: string): Promise<VercelProject> {
    return this.request<VercelProject>(`/v9/projects/${encodeURIComponent(projectId)}`, {
      teamId: orgId,
    });
  }

  async listProductionDeployments(
    projectId: string,
    orgId: string,
  ): Promise<VercelDeploymentSummary[]> {
    const response = await this.request<{ deployments?: VercelDeploymentSummary[] }>(
      "/v6/deployments",
      { projectId, teamId: orgId, target: "production", state: "READY", limit: "1" },
    );
    return response.deployments ?? [];
  }

  async getDeployment(deploymentId: string, orgId: string): Promise<VercelDeployment> {
    return this.request<VercelDeployment>(`/v13/deployments/${encodeURIComponent(deploymentId)}`, {
      teamId: orgId,
    });
  }

  async listEnvironmentVariables(
    projectId: string,
    orgId: string,
  ): Promise<VercelEnvironmentVariable[]> {
    const response = await this.request<{ envs?: VercelEnvironmentVariable[] }>(
      `/v9/projects/${encodeURIComponent(projectId)}/env`,
      { teamId: orgId, decrypt: "false" },
    );
    return response.envs ?? [];
  }

  private async request<T>(pathname: string, query: Record<string, string>): Promise<T> {
    const url = new URL(pathname, "https://api.vercel.com");
    for (const [key, value] of Object.entries(query)) url.searchParams.set(key, value);

    let response: Response;
    try {
      response = await this.fetchImplementation(url, {
        method: "GET",
        headers: {
          Authorization: `Bearer ${this.token}`,
          Accept: "application/json",
        },
        signal: AbortSignal.timeout(10_000),
      });
    } catch {
      throw new VercelApiError("unavailable");
    }

    if (!response.ok) throw new VercelApiError(kindForStatus(response.status));
    try {
      return (await response.json()) as T;
    } catch {
      throw new VercelApiError("unavailable");
    }
  }
}

function kindForStatus(status: number): VercelApiErrorKind {
  if (status === 401) return "authentication";
  if (status === 403) return "access";
  if (status === 404) return "not_found";
  return "unavailable";
}
