import type { RailwayClient, RailwayDeployment, RailwayIdentity, RailwayService } from "./types.js";

type FetchImplementation = (input: string | URL, init?: RequestInit) => Promise<Response>;
export type RailwayApiErrorKind = "authentication" | "access" | "rate_limit" | "unavailable";

export class RailwayApiError extends Error {
  constructor(readonly kind: RailwayApiErrorKind) {
    super(`Railway API request failed: ${kind}`);
    this.name = "RailwayApiError";
  }
}

const IDENTITY_QUERY = `query VibeStateRailwayIdentity { projectToken { projectId environmentId } }`;
const SERVICES_QUERY = `query VibeStateRailwayServices($id: String!) { project(id: $id) { services { edges { node { id name } } } } }`;
const DEPLOYMENTS_QUERY = `query VibeStateRailwayDeployments($input: DeploymentListInput!) { deployments(input: $input, first: 5) { edges { node { id status meta } } } }`;
const VARIABLES_QUERY = `query VibeStateRailwayVariables($projectId: String!, $environmentId: String!, $serviceId: String) { variables(projectId: $projectId, environmentId: $environmentId, serviceId: $serviceId) }`;
export const RAILWAY_QUERIES = [IDENTITY_QUERY, SERVICES_QUERY, DEPLOYMENTS_QUERY, VARIABLES_QUERY] as const;

export class RailwayApiClient implements RailwayClient {
  constructor(private readonly token: string, private readonly fetchImplementation: FetchImplementation = fetch) {}

  async getIdentity(): Promise<RailwayIdentity> {
    const data = await this.query(IDENTITY_QUERY, {});
    const identity = object(object(data).projectToken);
    return { projectId: text(identity.projectId), environmentId: text(identity.environmentId) };
  }

  async listServices(projectId: string): Promise<RailwayService[]> {
    const data = await this.query(SERVICES_QUERY, { id: projectId });
    const edges = array(object(object(object(data).project).services).edges);
    return edges.map((edge) => object(object(edge).node)).map((node) => ({ id: text(node.id), name: text(node.name) }));
  }

  async listDeployments(projectId: string, environmentId: string, serviceId: string): Promise<RailwayDeployment[]> {
    const data = await this.query(DEPLOYMENTS_QUERY, { input: { projectId, environmentId, serviceId } });
    const edges = array(object(object(data).deployments).edges);
    return edges.map((edge) => object(object(edge).node)).map((node) => {
      const result: RailwayDeployment = { id: text(node.id), status: text(node.status) };
      const meta = optionalObject(node.meta);
      const sha = meta && [meta.commitSha, meta.githubCommitSha].find(isSha);
      if (typeof sha === "string") result.commitSha = sha;
      return result;
    });
  }

  async listVariableNames(projectId: string, environmentId: string, serviceId: string): Promise<string[]> {
    const data = await this.query(VARIABLES_QUERY, { projectId, environmentId, serviceId });
    const variables = object(object(data).variables);
    return Object.keys(variables).sort();
  }

  private async query(query: string, variables: Record<string, unknown>): Promise<unknown> {
    if (!/^\s*query\b/.test(query) || /\bmutation\b/i.test(query)) throw new RailwayApiError("unavailable");
    let response: Response;
    try {
      response = await this.fetchImplementation("https://backboard.railway.com/graphql/v2", {
        method: "POST",
        headers: { "Content-Type": "application/json", "Project-Access-Token": this.token },
        body: JSON.stringify({ query, variables }),
        signal: AbortSignal.timeout(10_000),
      });
    } catch { throw new RailwayApiError("unavailable"); }
    if (!response.ok) throw new RailwayApiError(kind(response.status));
    try {
      const body = object(await response.json());
      if (Array.isArray(body.errors) && body.errors.length > 0) throw new RailwayApiError("access");
      return body.data;
    } catch (error) {
      if (error instanceof RailwayApiError) throw error;
      throw new RailwayApiError("unavailable");
    }
  }
}

function kind(status: number): RailwayApiErrorKind {
  if (status === 401) return "authentication";
  if (status === 403) return "access";
  if (status === 429) return "rate_limit";
  return "unavailable";
}
function object(value: unknown): Record<string, unknown> { if (!value || typeof value !== "object" || Array.isArray(value)) throw new RailwayApiError("unavailable"); return value as Record<string, unknown>; }
function optionalObject(value: unknown): Record<string, unknown> | undefined { return value && typeof value === "object" && !Array.isArray(value) ? value as Record<string, unknown> : undefined; }
function array(value: unknown): unknown[] { if (!Array.isArray(value)) throw new RailwayApiError("unavailable"); return value; }
function text(value: unknown): string { if (typeof value !== "string" || value.length === 0) throw new RailwayApiError("unavailable"); return value; }
function isSha(value: unknown): value is string { return typeof value === "string" && /^[a-f0-9]{7,64}$/i.test(value); }
