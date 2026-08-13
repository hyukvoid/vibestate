import { mkdtemp, mkdir, rm, writeFile } from "node:fs/promises";
import os from "node:os";
import path from "node:path";
import { afterEach, describe, expect, it, vi } from "vitest";

import { detectRailway } from "../src/detectors/railway.js";
import { RailwayApiClient, RAILWAY_QUERIES } from "../src/providers/railway/client.js";
import { readRailwayLocalLink } from "../src/providers/railway/local-link.js";
import { runRailwayProductionDoctor, selectService } from "../src/providers/railway/doctor.js";
import type { RailwayClient } from "../src/providers/railway/types.js";
import { buildVibeStateReport } from "../src/core/report.js";
import type { ProjectDetection } from "../src/core/types.js";
import { formatJsonReport } from "../src/reporter/json.js";
import { renderHumanReport } from "../src/reporter/terminal.js";
import { formatAgentReport } from "../src/reporter/agent.js";

const roots: string[] = [];
afterEach(async () => { await Promise.all(roots.splice(0).map((root) => rm(root, { recursive: true, force: true }))); });

async function root(): Promise<string> { const value = await mkdtemp(path.join(os.tmpdir(), "vibestate-railway-")); roots.push(value); return value; }
function response(body: unknown, status = 200): Response { return new Response(JSON.stringify(body), { status, headers: { "Content-Type": "application/json" } }); }

describe("Railway local evidence", () => {
  it("detects config as code without claiming a project link", async () => {
    const projectRoot = await root(); await writeFile(path.join(projectRoot, "railway.toml"), "[build]\n");
    expect(await detectRailway(projectRoot)).toMatchObject({ status: "detected", evidence: ["railway.toml"] });
    expect(await readRailwayLocalLink(projectRoot)).toEqual({ status: "not_linked" });
  });

  it("projects only recognized local link IDs", async () => {
    const projectRoot = await root(); await mkdir(path.join(projectRoot, ".railway"));
    await writeFile(path.join(projectRoot, ".railway", "project.json"), JSON.stringify({ projectId: "p", environmentId: "e", serviceId: "s", token: "must-not-leak" }));
    expect(await readRailwayLocalLink(projectRoot)).toEqual({ status: "linked", link: { projectId: "p", environmentId: "e", serviceId: "s" } });
  });
});

describe("Railway query-only client", () => {
  it("uses only named query operations and the project-token header", async () => {
    expect(RAILWAY_QUERIES.every((query) => /^query\b/.test(query) && !/\bmutation\b/i.test(query))).toBe(true);
    const fetchMock = vi.fn(async (_url: string | URL, init?: RequestInit) => {
      expect(init?.method).toBe("POST");
      expect(new Headers(init?.headers).get("Project-Access-Token")).toBe("fake-token");
      expect(JSON.stringify(init)).not.toContain("Authorization");
      return response({ data: { projectToken: { projectId: "p", environmentId: "e" } } });
    });
    await expect(new RailwayApiClient("fake-token", fetchMock).getIdentity()).resolves.toEqual({ projectId: "p", environmentId: "e" });
  });

  it("discards every variable value at the client boundary", async () => {
    const client = new RailwayApiClient("fake-token", async () => response({ data: { variables: { DATABASE_URL: "must-never-appear", SAFE_NAME: "also-secret" } } }));
    const result = await client.listVariableNames("p", "e", "s");
    expect(result).toEqual(["DATABASE_URL", "SAFE_NAME"]);
    expect(JSON.stringify(result)).not.toContain("must-never-appear");
  });

  it.each([[401, "authentication"], [403, "access"], [429, "rate_limit"], [500, "unavailable"]] as const)(
    "normalizes HTTP %s without exposing the response body",
    async (status, kind) => {
      const client = new RailwayApiClient("fake-token", async () => response({ secret: "must-never-appear" }, status));
      await expect(client.getIdentity()).rejects.toMatchObject({ kind });
      await expect(client.getIdentity()).rejects.not.toThrow(/must-never-appear/);
    },
  );
});

describe("Railway doctor", () => {
  it("reports missing authentication as incomplete coverage", async () => {
    const projectRoot = await root(); await writeFile(path.join(projectRoot, "railway.json"), "{}");
    const railway = await runRailwayProductionDoctor(projectRoot, undefined);
    const report = buildVibeStateReport(detection(projectRoot), { vercel: emptyVercel(), railway, supabase: undefined, crossProvider: [] });
    expect(report.coverage.status).toBe("partial");
    expect(report.checks).toContainEqual(expect.objectContaining({ id: "railway-project-connection", status: "skipped", reason: "authentication_missing" }));
  });

  it("blocks all downstream checks on local-link/token identity mismatch", async () => {
    const projectRoot = await linkedRoot();
    const report = await runRailwayProductionDoctor(projectRoot, undefined, client({ identity: { projectId: "other", environmentId: "prod" } }));
    expect(report.diagnostics.map((item) => item.id)).toEqual(["railway-project-token-mismatch"]);
  });

  it("selects linked or uniquely available services and never guesses an ambiguous service", () => {
    const services = [{ id: "a", name: "frontend" }, { id: "b", name: "backend" }, { id: "c", name: "worker" }];
    expect(selectService(services, "b")?.id).toBe("b");
    expect(selectService([services[0]!])?.id).toBe("a");
    expect(selectService(services)).toBeUndefined();
  });

  it("skips deployment and variables when service selection is ambiguous", async () => {
    const projectRoot = await root();
    const mock = client({ services: [{ id: "a", name: "frontend" }, { id: "b", name: "backend" }] });
    const result = await runRailwayProductionDoctor(projectRoot, undefined, mock);
    expect(result.diagnostics).toContainEqual(expect.objectContaining({ checkId: "railway-service-selection", reason: "service_ambiguous" }));
    expect(mock.listDeployments).not.toHaveBeenCalled(); expect(mock.listVariableNames).not.toHaveBeenCalled();
  });

  it.each([
    ["SUCCESS", "railway-production-deployment-ready"],
    ["FAILED", "railway-production-deployment-failed"],
    ["BUILDING", "railway-production-deployment-progress"],
  ])("normalizes deployment status %s", async (status, expectedId) => {
    const result = await runRailwayProductionDoctor(await root(), undefined, client({ deployments: [{ id: "d", status }] }));
    expect(result.diagnostics.map((item) => item.id)).toContain(expectedId);
  });

  it("reports missing env names, accepts configured and official system names, and never leaks values", async () => {
    const projectRoot = await root();
    await writeFile(path.join(projectRoot, "index.ts"), "process.env.MISSING_KEY; process.env.CONFIGURED_KEY; process.env.RAILWAY_PROJECT_ID;");
    const result = await runRailwayProductionDoctor(projectRoot, undefined, client({ variables: ["CONFIGURED_KEY"], deployments: [{ id: "d", status: "SUCCESS" }] }));
    expect(result.environment).toContainEqual(expect.objectContaining({ id: "railway-env-missing", observed: { missingEnvironmentVariables: [{ environmentVariable: "MISSING_KEY", usedByRepository: true, configuredForProduction: false }] } }));
    const report = buildVibeStateReport(detection(projectRoot), { vercel: emptyVercel(), railway: result, supabase: undefined, crossProvider: [] });
    expect(formatJsonReport(report)).toContain('"recommendedAction": "configure_missing_railway_environment_variable"');
    expect(formatAgentReport(report)).toContain("Production write required: yes");
    expect(renderHumanReport(report)).toContain("MISSING_KEY");
  });

  it("skips commit comparison when deployment metadata has no Git SHA", async () => {
    const result = await runRailwayProductionDoctor(await root(), undefined, client({ deployments: [{ id: "d", status: "SUCCESS" }] }));
    expect(result.diagnostics).toContainEqual(expect.objectContaining({ checkId: "railway-production-commit", reason: "deployment_commit_unavailable" }));
  });

  it("isolates Railway failures and keeps renderer output secret-free", async () => {
    const projectRoot = await root(); await writeFile(path.join(projectRoot, "railway.json"), "{}");
    const railway = await runRailwayProductionDoctor(projectRoot, undefined, client({ throwServices: true }));
    const report = buildVibeStateReport(detection(projectRoot), { vercel: emptyVercel(), railway, supabase: undefined, crossProvider: [] });
    const output = [JSON.stringify(report), formatJsonReport(report), renderHumanReport(report), formatAgentReport(report)].join("\n");
    expect(output).not.toContain("fake-token"); expect(output).not.toContain("must-never-appear");
    expect(report.providers.vercel.detected).toBe(false);
  });
});

function client(options: { identity?: { projectId: string; environmentId: string }; services?: Array<{ id: string; name: string }>; deployments?: Array<{ id: string; status: string; commitSha?: string }>; variables?: string[]; throwServices?: boolean } = {}): RailwayClient & { listDeployments: ReturnType<typeof vi.fn>; listVariableNames: ReturnType<typeof vi.fn> } {
  return {
    getIdentity: vi.fn(async () => options.identity ?? ({ projectId: "p", environmentId: "e" })),
    listServices: vi.fn(async () => { if (options.throwServices) throw new Error("must-never-appear"); return options.services ?? [{ id: "s", name: "app" }]; }),
    listDeployments: vi.fn(async () => options.deployments ?? [{ id: "d", status: "SUCCESS" }]),
    listVariableNames: vi.fn(async () => options.variables ?? []),
  };
}
async function linkedRoot(): Promise<string> { const projectRoot = await root(); await mkdir(path.join(projectRoot, ".railway")); await writeFile(path.join(projectRoot, ".railway", "project.json"), JSON.stringify({ projectId: "p", environmentId: "e", serviceId: "s" })); return projectRoot; }
function detection(projectRoot: string): ProjectDetection { return { rootPath: projectRoot, project: [], providers: [{ id: "vercel", label: "Vercel", status: "not_detected", evidence: [] }, { id: "railway", label: "Railway", status: "detected", evidence: ["railway.json"] }, { id: "supabase", label: "Supabase", status: "not_detected", evidence: [] }] }; }
function emptyVercel() { return { diagnostics: [], environment: [], context: { productionOrigins: [] } }; }
