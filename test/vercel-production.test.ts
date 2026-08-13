import { mkdir, mkdtemp, rm, writeFile } from "node:fs/promises";
import { tmpdir } from "node:os";
import path from "node:path";

import { afterEach, describe, expect, it } from "vitest";

import { compareProductionEnvironment } from "../src/diagnostics/environment.js";
import { compareGitCommits } from "../src/diagnostics/git-commit.js";
import { VercelApiClient, VercelApiError } from "../src/providers/vercel/client.js";
import { runVercelProductionDoctor } from "../src/providers/vercel/doctor.js";
import { readVercelProjectLink } from "../src/providers/vercel/project-link.js";
import type { VercelClient } from "../src/providers/vercel/types.js";
import {
  extractEnvironmentKeys,
  scanEnvironmentUsage,
} from "../src/scanners/environment.js";

const fixtures: string[] = [];

afterEach(async () => {
  await Promise.all(fixtures.splice(0).map((fixture) => rm(fixture, { recursive: true, force: true })));
});

async function fixture(): Promise<string> {
  const root = await mkdtemp(path.join(tmpdir(), "vibestate-vercel-test-"));
  fixtures.push(root);
  return root;
}

async function linkFixture(root: string): Promise<void> {
  await mkdir(path.join(root, ".vercel"));
  await writeFile(
    path.join(root, ".vercel", "project.json"),
    JSON.stringify({ projectId: "project-fixture", orgId: "team-fixture" }),
  );
}

describe("Vercel project linking", () => {
  it("reads projectId and orgId from .vercel/project.json", async () => {
    const root = await fixture();
    await linkFixture(root);
    await expect(readVercelProjectLink(root)).resolves.toEqual({
      status: "linked",
      link: { projectId: "project-fixture", orgId: "team-fixture" },
    });
  });

  it("returns not linked when project.json is absent", async () => {
    await expect(readVercelProjectLink(await fixture())).resolves.toEqual({ status: "not_linked" });
  });
});

describe("required environment variable scanning", () => {
  it("extracts static keys but does not infer dynamic access", () => {
    const source = `
      process.env.OPENAI_API_KEY;
      process.env["RESEND_API_KEY"];
      process.env['NEXT_PUBLIC_SUPABASE_URL'];
      process.env[key];
    `;
    expect(extractEnvironmentKeys(source)).toEqual([
      "NEXT_PUBLIC_SUPABASE_URL",
      "OPENAI_API_KEY",
      "RESEND_API_KEY",
    ]);
  });

  it("scans source files while excluding build, dependency, Vercel, and env files", async () => {
    const root = await fixture();
    await mkdir(path.join(root, "src"));
    await writeFile(path.join(root, "src", "app.ts"), "process.env.APP_KEY");
    for (const directory of ["node_modules", ".next", "dist", "build", ".git", ".vercel", "coverage"]) {
      await mkdir(path.join(root, directory));
      await writeFile(path.join(root, directory, "ignored.js"), "process.env.IGNORED_KEY");
    }
    await writeFile(path.join(root, ".env.js"), "process.env.ENV_FILE_KEY");
    await expect(scanEnvironmentUsage(root)).resolves.toEqual(["APP_KEY"]);
  });
});

describe("Vercel Production environment comparison", () => {
  it("reports only missing Production keys and ignores system keys", () => {
    const diagnostics = compareProductionEnvironment(["A", "B", "C", "NODE_ENV"], [
      { key: "A", target: ["production"] },
      { key: "B", target: ["preview"] },
      { key: "C", target: "production" },
    ]);
    expect(diagnostics).toEqual([
      expect.objectContaining({
        id: "vercel-env-missing",
        status: "error",
        observed: {
          missingEnvironmentVariables: [
            {
              environmentVariable: "B",
              usedByRepository: true,
              configuredForProduction: false,
            },
          ],
        },
      }),
    ]);
  });
});

describe("Production commit comparison", () => {
  it("passes when Local HEAD and Production match", async () => {
    const sha = "a".repeat(40);
    await expect(compareGitCommits("ignored", sha, sha, async () => false)).resolves.toMatchObject({
      status: "pass",
    });
  });

  it("only calls Production behind when ancestry confirms it", async () => {
    const local = "b".repeat(40);
    const production = "a".repeat(40);
    await expect(compareGitCommits("ignored", local, production, async () => true)).resolves.toMatchObject({
      title: "Vercel Production is running an older Git commit.",
    });
    await expect(compareGitCommits("ignored", local, production, async () => false)).resolves.toMatchObject({
      title: "Vercel Production is running a different Git commit.",
    });
  });
});

describe("Vercel Production origin context", () => {
  it("keeps Production aliases when a deployment has no Git commit metadata", async () => {
    const root = await fixture();
    await linkFixture(root);
    const client: VercelClient = {
      getProject: async () => ({ id: "project-fixture", name: "fixture" }),
      listProductionDeployments: async () => [
        { uid: "deployment-fixture", target: "production" },
      ],
      getDeployment: async () => ({
        uid: "deployment-fixture",
        target: "production",
        url: "deployment-fixture.vercel.app",
        alias: ["fixture.vercel.app", "www.Example.com"],
      }),
      listEnvironmentVariables: async () => [],
    };

    const result = await runVercelProductionDoctor(root, undefined, client);
    expect(result.context.productionOrigins).toEqual([
      "https://www.example.com",
      "https://fixture.vercel.app",
      "https://deployment-fixture.vercel.app",
    ]);
    expect(result.diagnostics).toContainEqual(
      expect.objectContaining({
        status: "skipped",
        title: "The Production deployment Git commit could not be determined.",
      }),
    );
  });

  it("does not treat a staged deployment URL as the current Production origin", async () => {
    const root = await fixture();
    await linkFixture(root);
    const client: VercelClient = {
      getProject: async () => ({ id: "project-fixture", name: "fixture" }),
      listProductionDeployments: async () => [
        { uid: "deployment-fixture", target: "production" },
      ],
      getDeployment: async () => ({
        uid: "deployment-fixture",
        target: "production",
        url: "staged-deployment.vercel.app",
        alias: [],
      }),
      listEnvironmentVariables: async () => [],
    };

    const result = await runVercelProductionDoctor(root, undefined, client);
    expect(result.context.productionOrigins).toEqual([]);
  });
});

describe("Vercel API boundary", () => {
  it("uses only GET requests and requests Production metadata without decrypted values", async () => {
    const calls: Array<{ url: URL; init: RequestInit | undefined }> = [];
    const client = new VercelApiClient("test-token", async (input, init) => {
      const url = new URL(input);
      calls.push({ url, init });
      if (url.pathname.endsWith("/env")) return Response.json({ envs: [] });
      if (url.pathname === "/v6/deployments") return Response.json({ deployments: [] });
      if (url.pathname.startsWith("/v13/deployments/")) {
        return Response.json({ uid: "deployment-fixture", target: "production" });
      }
      return Response.json({ id: "project-fixture", name: "fixture" });
    });

    await client.getProject("project-fixture", "team-fixture");
    await client.listProductionDeployments("project-fixture", "team-fixture");
    await client.getDeployment("deployment-fixture", "team-fixture");
    await client.listEnvironmentVariables("project-fixture", "team-fixture");

    expect(calls.every((call) => call.init?.method === "GET")).toBe(true);
    expect(calls.every((call) => call.url.searchParams.get("teamId") === "team-fixture")).toBe(true);
    expect(calls[1]?.url.searchParams.get("target")).toBe("production");
    expect(calls[1]?.url.searchParams.get("state")).toBe("READY");
    expect(calls[3]?.url.searchParams.get("decrypt")).toBe("false");
  });

  it.each([
    [401, "authentication"],
    [403, "access"],
    [404, "not_found"],
    [500, "unavailable"],
  ] as const)("classifies HTTP %s failures as %s", async (status, kind) => {
    const client = new VercelApiClient("test-token", async () => new Response(null, { status }));
    await expect(client.getProject("project-fixture", "team-fixture")).rejects.toMatchObject({ kind });
  });

  it("skips Production API calls when authentication is absent", async () => {
    const root = await fixture();
    await linkFixture(root);
    const result = await runVercelProductionDoctor(root, undefined);
    expect(result.diagnostics).toEqual([
      expect.objectContaining({
        status: "skipped",
        title: "Production checks require Vercel authentication.",
      }),
    ]);
  });

  it("isolates an API failure from the doctor result", async () => {
    const root = await fixture();
    await linkFixture(root);
    const client: VercelClient = {
      getProject: async () => {
        throw new VercelApiError("unavailable");
      },
      listProductionDeployments: async () => [],
      getDeployment: async () => ({ uid: "deployment-fixture" }),
      listEnvironmentVariables: async () => [],
    };
    const result = await runVercelProductionDoctor(root, undefined, client);
    expect(result.diagnostics).toEqual([
      expect.objectContaining({ status: "error", title: "Vercel could not be reached." }),
    ]);
  });
});
