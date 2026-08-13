import { mkdir, mkdtemp, rm, writeFile } from "node:fs/promises";
import { tmpdir } from "node:os";
import path from "node:path";

import { afterEach, describe, expect, it } from "vitest";

import { inspectVibeState } from "../src/core/inspect.js";
import {
  CROSS_PROVIDER_CAPABILITIES,
  PROVIDER_REGISTRY,
  SUPPORTED_PROVIDERS,
  capabilityOwner,
} from "../src/core/provider-capabilities.js";
import { buildVibeStateReport, type ProductionReports } from "../src/core/report.js";
import type { ProjectDetection } from "../src/core/types.js";
import { compareMigrations } from "../src/diagnostics/migrations.js";
import type { DiagnosticResult } from "../src/diagnostics/types.js";
import { toJsonReportV1 } from "../src/reporter/json.js";
import { renderHumanReport } from "../src/reporter/terminal.js";

const fixtures: string[] = [];

afterEach(async () => {
  await Promise.all(fixtures.splice(0).map((fixture) => rm(fixture, { recursive: true, force: true })));
});

describe("provider capability registry", () => {
  it("defines deterministic provider and check ownership metadata", () => {
    expect(SUPPORTED_PROVIDERS).toEqual(["vercel", "railway", "supabase"]);
    expect(PROVIDER_REGISTRY.map((provider) => provider.id)).toEqual(SUPPORTED_PROVIDERS);
    expect(capabilityOwner("vercel-production-environment")).toBe("vercel");
    expect(capabilityOwner("railway-production-environment")).toBe("railway");
    expect(capabilityOwner("supabase-production-migrations")).toBe("supabase");
    expect(capabilityOwner("supabase-auth-production-origin")).toBe("cross-provider");
    expect(CROSS_PROVIDER_CAPABILITIES.map((capability) => capability.id)).toEqual([
      "production-auth-origin-comparison",
    ]);
  });

  it.each([
    [["vercel", "supabase"], "complete", ["vercel", "supabase"], true],
    [["railway", "supabase"], "complete", ["railway", "supabase"], false],
    [["railway"], "complete", ["railway"], false],
    [["vercel", "railway"], "complete", ["vercel", "railway"], false],
    [["vercel"], "complete", ["vercel"], false],
    [["supabase"], "complete", ["supabase"], false],
    [[], "local-only", [], false],
  ] as const)(
    "reports the supported-provider matrix for %j",
    (detected, expectedStatus, expectedProviders, expectsCrossProvider) => {
      const detectedProviders: readonly ("vercel" | "railway" | "supabase")[] = detected;
      const report = buildVibeStateReport(
        detection(...detectedProviders),
        completeReports(
          detectedProviders.includes("vercel"),
          detectedProviders.includes("supabase"),
          detectedProviders.includes("railway"),
        ),
      );
      const json = toJsonReportV1(report);

      expect(json.coverage.status).toBe(expectedStatus);
      expect(json.coverage.providers.map((provider) => provider.id)).toEqual(expectedProviders);
      expect(json.coverage.crossProviderCapabilities.length > 0).toBe(expectsCrossProvider);
      expect(
        json.checks.find((check) => check.id === "supabase-auth-production-origin")?.status,
      ).toBe(expectsCrossProvider ? "completed" : "not_applicable");
    },
  );

  it("keeps Supabase coverage when Vercel fails and marks overall coverage partial", () => {
    const reports = completeReports(true, true);
    reports.vercel.diagnostics = [
      diagnostic("vercel-project-access", "vercel-project-connection", "error", "provider_unavailable"),
      diagnostic("vercel-deployment-read", "vercel-production-deployment", "error", "provider_unavailable"),
      diagnostic("vercel-commit-read", "vercel-production-commit", "skipped", "deployment_commit_unavailable"),
    ];
    reports.vercel.environment = [
      diagnostic("vercel-environment-read", "vercel-production-environment", "error", "provider_unavailable"),
    ];
    reports.crossProvider = [];

    const report = buildVibeStateReport(detection("vercel", "supabase"), reports);
    expect(report.coverage.status).toBe("partial");
    expect(report.checks.find((check) => check.id === "supabase-production-migrations")?.status).toBe("completed");
    expect(report.checks.find((check) => check.id === "supabase-auth-config")?.status).toBe("completed");
    expect(report.checks.find((check) => check.id === "vercel-production-deployment")?.status).toBe("failed");
  });

  it("separates a verified issue result from partial overall coverage", () => {
    const reports = completeReports(true, true);
    reports.vercel.diagnostics = [
      diagnostic("vercel-connected", "vercel-project-connection", "pass"),
      diagnostic("vercel-ready", "vercel-production-deployment", "pass"),
      diagnostic("vercel-commit-unavailable", "vercel-production-commit", "skipped", "deployment_commit_unavailable"),
    ];
    reports.crossProvider = [
      diagnostic("auth-match", "supabase-auth-production-origin", "pass"),
    ];
    reports.supabase!.database = compareMigrations([], []);

    const after = buildVibeStateReport(detection("vercel", "supabase"), reports);
    expect(after.issues.find((issue) => issue.id === "supabase-migration-local-only")).toBeUndefined();
    expect(after.checks.find((check) => check.id === "supabase-production-migrations")?.status).toBe("completed");
    expect(after.coverage.status).toBe("partial");
  });

  it("runs local diagnostics gracefully when no supported provider is detected", async () => {
    const root = await mkdtemp(path.join(tmpdir(), "vibestate-capability-"));
    fixtures.push(root);
    await writeFile(path.join(root, "package.json"), '{"name":"other-stack"}', "utf8");

    const report = await inspectVibeState(root, {});
    const human = renderHumanReport(report);
    expect(report.coverage).toEqual({
      status: "local-only",
      providers: [],
      crossProviderCapabilities: [],
    });
    expect(report.issues).toEqual([]);
    expect(human).toContain("No supported Production provider was detected.");
    expect(human).toContain("Production state was not verified.");
    expect(human).not.toContain("unsupported stack");
    expect(human).not.toContain("This project is not linked to Vercel");
  });

  it("executes Vercel independently without requiring Supabase", async () => {
    const root = await projectFixture("vercel-only");
    await mkdir(path.join(root, ".vercel"));
    await writeFile(
      path.join(root, ".vercel", "project.json"),
      '{"projectId":"project","orgId":"team"}',
      "utf8",
    );

    const report = await inspectVibeState(root, {});
    expect(report.coverage.providers.map((provider) => provider.id)).toEqual(["vercel"]);
    expect(report.coverage.status).toBe("partial");
    expect(report.checks.find((check) => check.id === "vercel-project-connection")).toMatchObject({
      status: "skipped",
      reason: "authentication_missing",
    });
    expect(report.checks.find((check) => check.id === "supabase-production-migrations")?.status).toBe("not_applicable");
    expect(report.checks.find((check) => check.id === "supabase-auth-production-origin")?.status).toBe("not_applicable");
  });

  it("executes Supabase independently without requiring Vercel", async () => {
    const root = await projectFixture("supabase-only");
    await mkdir(path.join(root, "supabase", ".temp"), { recursive: true });
    await writeFile(path.join(root, "supabase", ".temp", "project-ref"), "project-ref", "utf8");

    const report = await inspectVibeState(root, {});
    expect(report.coverage.providers.map((provider) => provider.id)).toEqual(["supabase"]);
    expect(report.coverage.status).toBe("partial");
    expect(report.checks.find((check) => check.id === "supabase-project-connection")).toMatchObject({
      status: "skipped",
      reason: "authentication_missing",
    });
    expect(report.checks.find((check) => check.id === "vercel-production-deployment")?.status).toBe("not_applicable");
    expect(report.checks.find((check) => check.id === "supabase-auth-production-origin")?.status).toBe("not_applicable");
  });
});

async function projectFixture(name: string): Promise<string> {
  const root = await mkdtemp(path.join(tmpdir(), `vibestate-${name}-`));
  fixtures.push(root);
  await writeFile(path.join(root, "package.json"), `{"name":"${name}"}`, "utf8");
  return root;
}

function detection(...providers: Array<"vercel" | "railway" | "supabase">): ProjectDetection {
  return {
    rootPath: "C:\\fixture",
    project: [],
    providers: (["vercel", "railway", "supabase"] as const).map((id) => ({
      id,
      label: id === "vercel" ? "Vercel" : id === "railway" ? "Railway" : "Supabase",
      status: providers.includes(id) ? "detected" as const : "not_detected" as const,
      evidence: [],
    })),
  };
}

function completeReports(vercel: boolean, supabase: boolean, railway = false): ProductionReports {
  return {
    vercel: {
      diagnostics: vercel
        ? [
            diagnostic("vercel-project-connected", "vercel-project-connection", "pass"),
            diagnostic("vercel-ready", "vercel-production-deployment", "pass"),
            diagnostic("vercel-commit-match", "vercel-production-commit", "pass"),
          ]
        : [],
      environment: vercel
        ? [diagnostic("vercel-environment-match", "vercel-production-environment", "pass")]
        : [],
      context: { productionOrigins: [] },
    },
    railway: railway
      ? {
          diagnostics: [
            diagnostic("railway-project-connected", "railway-project-connection", "pass"),
            diagnostic("railway-identity", "railway-project-identity", "pass"),
            diagnostic("railway-service", "railway-service-selection", "pass"),
            diagnostic("railway-ready", "railway-production-deployment", "pass"),
            diagnostic("railway-commit", "railway-production-commit", "pass"),
          ],
          environment: [diagnostic("railway-env", "railway-production-environment", "pass")],
        }
      : undefined,
    supabase: supabase
      ? {
          diagnostics: [
            diagnostic("supabase-project-connected", "supabase-project-connection", "pass"),
            diagnostic("supabase-auth-config-read", "supabase-auth-config", "pass"),
          ],
          database: [
            diagnostic("supabase-filenames-valid", "supabase-local-migration-filenames", "pass"),
            diagnostic("supabase-migrations-match", "supabase-production-migrations", "pass"),
          ],
          auth: [],
          context: { siteUrl: undefined, redirectUrls: [] },
        }
      : undefined,
    crossProvider: vercel && supabase
      ? [diagnostic("auth-origin-match", "supabase-auth-production-origin", "pass")]
      : [],
  };
}

function diagnostic(
  id: string,
  checkId: DiagnosticResult["checkId"],
  status: "pass" | "error" | "skipped",
  reason?: "provider_unavailable" | "deployment_commit_unavailable",
): DiagnosticResult {
  return {
    id,
    checkId,
    provider: checkId.startsWith("vercel") ? "vercel" : checkId.startsWith("railway") ? "railway" : checkId === "supabase-auth-production-origin" ? "cross-provider" : "supabase",
    section: checkId.includes("environment") ? "environment" : checkId.includes("migration") ? "database" : checkId.includes("auth") ? "auth" : "production",
    status,
    ...(reason ? { reason } : {}),
    title: id,
  };
}
