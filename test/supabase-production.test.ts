import { mkdir, mkdtemp, rm, writeFile } from "node:fs/promises";
import { tmpdir } from "node:os";
import path from "node:path";

import { afterEach, describe, expect, it } from "vitest";

import type { ProductionContext } from "../src/core/production-context.js";
import { compareAuthUrls } from "../src/diagnostics/auth-url.js";
import { compareMigrations } from "../src/diagnostics/migrations.js";
import { SupabaseApiClient, SupabaseApiError } from "../src/providers/supabase/client.js";
import { runSupabaseProductionDoctor } from "../src/providers/supabase/doctor.js";
import { readLocalSupabaseMigrations } from "../src/providers/supabase/migrations.js";
import { discoverSupabaseProjectRef } from "../src/providers/supabase/project-ref.js";
import { formatTerminalReport } from "../src/reporter/terminal.js";
import type {
  LocalSupabaseMigration,
  SupabaseClient,
} from "../src/providers/supabase/types.js";

const fixtures: string[] = [];
const fakeToken = "fake-supabase-access-token-never-real";

afterEach(async () => {
  await Promise.all(fixtures.splice(0).map((root) => rm(root, { recursive: true, force: true })));
});

async function fixture(): Promise<string> {
  const root = await mkdtemp(path.join(tmpdir(), "vibestate-supabase-test-"));
  fixtures.push(root);
  return root;
}

async function writeProjectRef(root: string, ref = "cli-project-ref"): Promise<void> {
  const directory = path.join(root, "supabase", ".temp");
  await mkdir(directory, { recursive: true });
  await writeFile(path.join(directory, "project-ref"), `  ${ref}\n`);
}

function localMigration(version: string, name: string): LocalSupabaseMigration {
  return { version, name, fileName: `${version}_${name}.sql` };
}

function productionContext(
  productionOrigins: string[],
  siteUrl: string | undefined,
  redirectUrls: string[] = [],
): ProductionContext {
  return {
    vercel: { productionOrigins },
    supabase: { siteUrl, redirectUrls },
  };
}

describe("Supabase project ref discovery", () => {
  it("prefers the explicit environment ref and trims it", async () => {
    const root = await fixture();
    await writeProjectRef(root, "cli-ref-must-not-win");

    await expect(discoverSupabaseProjectRef(root, "  environment-project-ref  ")).resolves.toEqual({
      status: "linked",
      ref: "environment-project-ref",
      source: "environment",
    });
  });

  it("falls back to Supabase CLI link metadata", async () => {
    const root = await fixture();
    await writeProjectRef(root);

    await expect(discoverSupabaseProjectRef(root, undefined)).resolves.toEqual({
      status: "linked",
      ref: "cli-project-ref",
      source: "cli_link",
    });
  });

  it("reports not linked when neither source exists", async () => {
    await expect(discoverSupabaseProjectRef(await fixture(), undefined)).resolves.toEqual({
      status: "not_linked",
    });
  });
});

describe("local Supabase migrations", () => {
  it("parses and sorts valid filenames while preserving invalid SQL filenames", async () => {
    const root = await fixture();
    const directory = path.join(root, "supabase", "migrations");
    await mkdir(directory, { recursive: true });
    for (const fileName of [
      "20260813030000_third.sql",
      "20260813010000_first.sql",
      "20260813020000_second.sql",
      "20260813020000_alpha.sql",
      "create_users.sql",
      "bad.sql",
      "README.md",
    ]) {
      await writeFile(path.join(directory, fileName), "-- contents are intentionally irrelevant");
    }

    await expect(readLocalSupabaseMigrations(root)).resolves.toEqual({
      migrations: [
        {
          version: "20260813010000",
          name: "first",
          fileName: "20260813010000_first.sql",
        },
        {
          version: "20260813020000",
          name: "alpha",
          fileName: "20260813020000_alpha.sql",
        },
        {
          version: "20260813020000",
          name: "second",
          fileName: "20260813020000_second.sql",
        },
        {
          version: "20260813030000",
          name: "third",
          fileName: "20260813030000_third.sql",
        },
      ],
      invalidFileNames: ["bad.sql", "create_users.sql"],
    });
  });

  it("treats a missing migrations directory as an empty history", async () => {
    await expect(readLocalSupabaseMigrations(await fixture())).resolves.toEqual({
      migrations: [],
      invalidFileNames: [],
    });
  });
});

describe("Supabase Management API boundary", () => {
  it("uses GET only and retains only validated project and migration fields", async () => {
    const calls: Array<{ url: URL; init: RequestInit | undefined }> = [];
    const client = new SupabaseApiClient(fakeToken, async (input, init) => {
      const url = new URL(input);
      calls.push({ url, init });
      if (url.pathname.endsWith("/database/migrations")) {
        return Response.json([
          {
            version: " 20260813010000 ",
            name: " create_profiles ",
            statements: ["select 'not returned'"],
            created_by: "not-returned",
          },
        ]);
      }
      if (url.pathname.endsWith("/config/auth")) {
        return Response.json({ site_url: "", uri_allow_list: "" });
      }
      return Response.json({
        ref: "project-fixture",
        name: "Fixture",
        database: { password: "not-returned" },
      });
    });

    await expect(client.getProject("project-fixture")).resolves.toEqual({
      ref: "project-fixture",
      name: "Fixture",
    });
    await expect(client.listMigrations("project-fixture")).resolves.toEqual([
      { version: "20260813010000", name: "create_profiles" },
    ]);
    await client.getAuthConfig("project-fixture");

    expect(calls.map((call) => call.url.origin)).toEqual([
      "https://api.supabase.com",
      "https://api.supabase.com",
      "https://api.supabase.com",
    ]);
    expect(calls.map((call) => call.init?.method)).toEqual(["GET", "GET", "GET"]);
    expect(calls.map((call) => call.url.pathname)).toEqual([
      "/v1/projects/project-fixture",
      "/v1/projects/project-fixture/database/migrations",
      "/v1/projects/project-fixture/config/auth",
    ]);
  });

  it("sanitizes Auth config before it reaches client results or doctor reports", async () => {
    const root = await fixture();
    const secretMarker = "must-never-appear";
    const client = new SupabaseApiClient(fakeToken, async (input) => {
      const url = new URL(input);
      if (url.pathname.endsWith("/database/migrations")) return Response.json([]);
      if (url.pathname.endsWith("/config/auth")) {
        return Response.json({
          site_url: " https://example.com/ ",
          uri_allow_list: " https://example.com/callback, , http://localhost:3000/callback ",
          smtp_pass: secretMarker,
          external_github_secret: secretMarker,
        });
      }
      return Response.json({ ref: "project-fixture", name: "Fixture", password: secretMarker });
    });

    const auth = await client.getAuthConfig("project-fixture");
    expect(auth).toEqual({
      siteUrl: "https://example.com/",
      redirectAllowList: ["https://example.com/callback", "http://localhost:3000/callback"],
    });
    expect(JSON.stringify(auth)).not.toContain(secretMarker);

    const report = await runSupabaseProductionDoctor(
      root,
      "project-fixture",
      undefined,
      client,
    );
    const serializedReport = JSON.stringify(report);
    expect(serializedReport).not.toContain(secretMarker);
    expect(serializedReport).not.toContain(fakeToken);

    const output = formatTerminalReport(
      { rootPath: root, project: [], providers: [] },
      {
        vercel: {
          diagnostics: [],
          environment: [],
          context: { productionOrigins: ["https://example.com"] },
        },
        supabase: report,
        crossProvider: compareAuthUrls({
          vercel: { productionOrigins: ["https://example.com"] },
          supabase: report.context,
        }),
      },
    );
    expect(output).toContain("Supabase Production");
    expect(output).toContain("Database");
    expect(output).toContain("Cross-provider");
    expect(output).not.toContain(secretMarker);
    expect(output).not.toContain(fakeToken);
  });

  it.each([
    [401, "authentication"],
    [403, "access"],
    [404, "not_found"],
    [429, "rate_limit"],
    [500, "unavailable"],
  ] as const)("classifies HTTP %s failures as %s", async (status, kind) => {
    const client = new SupabaseApiClient(
      fakeToken,
      async () => new Response("response-body-must-not-be-retained", { status }),
    );

    await expect(client.getProject("project-fixture")).rejects.toMatchObject({ kind });
  });
});

describe("Supabase migration comparison", () => {
  it("passes when Local and Production versions match", () => {
    const result = compareMigrations(
      [localMigration("061", "one"), localMigration("062", "two")],
      [
        { version: "061", name: "one" },
        { version: "062", name: "two" },
      ],
    );

    expect(result).toContainEqual(
      expect.objectContaining({ id: "supabase-production-migrations-match", status: "pass" }),
    );
  });

  it("reports a Local-only migration as not applied to Production", () => {
    const result = compareMigrations(
      [localMigration("061", "one"), localMigration("062", "two")],
      [{ version: "061", name: "one" }],
    );

    expect(result).toContainEqual(
      expect.objectContaining({
        id: "supabase-migration-local-only",
        status: "error",
        title: expect.stringContaining("migration history is missing"),
      }),
    );
  });

  it("reports a Production-only migration as absent from the repository", () => {
    const result = compareMigrations(
      [localMigration("061", "one")],
      [
        { version: "061", name: "one" },
        { version: "062", name: "two" },
      ],
    );

    expect(result).toContainEqual(
      expect.objectContaining({
        id: "supabase-migration-remote-only",
        status: "warning",
        title: expect.stringContaining("not found in this repository"),
      }),
    );
  });

  it("reports both directions when migration histories differ", () => {
    const result = compareMigrations(
      [localMigration("061", "one"), localMigration("064", "local")],
      [
        { version: "061", name: "one" },
        { version: "063", name: "production" },
      ],
    );

    expect(result.filter((diagnostic) => diagnostic.problem).map((diagnostic) => diagnostic.id)).toEqual([
      "supabase-migration-history-diverged",
    ]);
    expect(result.filter((diagnostic) => diagnostic.problem).every((diagnostic) => diagnostic.problem === true)).toBe(true);
  });

  it("qualifies a match when an invalid migration filename was skipped", () => {
    const result = compareMigrations([], [], ["create_users.sql"]);
    expect(result).toContainEqual(
      expect.objectContaining({
        status: "pass",
        title: "All understood migration versions match Supabase Production history.",
      }),
    );
    expect(result).toContainEqual(
      expect.objectContaining({
        id: "supabase-migration-filenames-unrecognized",
        status: "warning",
        evidence: ["Skipped local file: create_users.sql"],
      }),
    );
  });
});

describe("Vercel and Supabase Auth URL comparison", () => {
  it.each([
    ["https://example.com", "https://example.com/"],
    ["https://EXAMPLE.COM", "https://example.com"],
    ["https://example.com:443/app", "https://example.com/login"],
  ])("matches normalized origins %s and %s", (vercelUrl, siteUrl) => {
    expect(compareAuthUrls(productionContext([vercelUrl], siteUrl))).toEqual([
      expect.objectContaining({ status: "pass", title: expect.stringContaining("matches") }),
    ]);
  });

  it.each(["http://localhost:3000", "http://127.0.0.1:3000"])(
    "warns when Supabase Auth points to %s",
    (siteUrl) => {
      expect(compareAuthUrls(productionContext(["https://example.com"], siteUrl))).toEqual([
        expect.objectContaining({
          id: "supabase-auth-localhost",
          status: "error",
          title: "Supabase Auth still points to a local development address.",
        }),
      ]);
    },
  );

  it("warns when the Site URL uses a different Production host", () => {
    expect(
      compareAuthUrls(productionContext(["https://new-app.com"], "https://old-app.vercel.app")),
    ).toEqual([
      expect.objectContaining({
        status: "warning",
        title: "Supabase Auth Site URL differs from Vercel Production.",
      }),
    ]);
  });

  it("recognizes an exact Production origin in a redirect URL", () => {
    expect(
      compareAuthUrls(
        productionContext(
          ["https://example.com"],
          "https://old.example.com",
          ["https://example.com/auth/callback"],
        ),
      ),
    ).toEqual([
      expect.objectContaining({
        status: "warning",
        observed: expect.objectContaining({ productionOriginInRedirectAllowList: true }),
      }),
    ]);
  });

  it("does not interpret wildcard redirect semantics", () => {
    const result = compareAuthUrls(
      productionContext(
        ["https://example.com"],
        "https://old.example.com",
        ["https://example.com/**"],
      ),
    );

    expect(result).toEqual([
      expect.objectContaining({
        status: "warning",
        title: "Supabase Auth Site URL differs from Vercel Production.",
      }),
    ]);
    expect(JSON.stringify(result)).not.toContain("Supabase redirect URL");
  });

  it.each([
    {
      vercel: undefined,
      supabase: { siteUrl: "https://example.com", redirectUrls: [] },
    },
    {
      vercel: { productionOrigins: ["https://example.com"] },
      supabase: undefined,
    },
  ] satisfies ProductionContext[])("skips when provider context is missing", (context) => {
    expect(compareAuthUrls(context)).toEqual([
      expect.objectContaining({ status: "skipped", title: "Auth URL comparison was skipped." }),
    ]);
  });
});

describe("Supabase Production doctor isolation", () => {
  it("keeps Auth context when migration history cannot be read", async () => {
    const root = await fixture();
    const migrationsDirectory = path.join(root, "supabase", "migrations");
    await mkdir(migrationsDirectory, { recursive: true });
    await writeFile(path.join(migrationsDirectory, "create_users.sql"), "-- not read");
    const client: SupabaseClient = {
      getProject: async () => ({ ref: "project-fixture", name: "Fixture" }),
      listMigrations: async () => {
        throw new SupabaseApiError("unavailable");
      },
      getAuthConfig: async () => ({
        siteUrl: "https://example.com",
        redirectAllowList: ["https://example.com/callback"],
      }),
    };

    const report = await runSupabaseProductionDoctor(
      root,
      "project-fixture",
      undefined,
      client,
    );
    expect(report.database).toContainEqual(
      expect.objectContaining({
        id: "supabase-production-migrations",
        status: "error",
      }),
    );
    expect(report.database).toContainEqual(
      expect.objectContaining({
        id: "supabase-migration-filenames-unrecognized",
        status: "warning",
      }),
    );
    expect(report.context).toEqual({
      siteUrl: "https://example.com",
      redirectUrls: ["https://example.com/callback"],
    });
  });

  it("keeps database diagnostics when Auth config cannot be read", async () => {
    const root = await fixture();
    const client: SupabaseClient = {
      getProject: async () => ({ ref: "project-fixture", name: "Fixture" }),
      listMigrations: async () => [],
      getAuthConfig: async () => {
        throw new SupabaseApiError("access");
      },
    };

    const report = await runSupabaseProductionDoctor(
      root,
      "project-fixture",
      undefined,
      client,
    );
    expect(report.database).toContainEqual(
      expect.objectContaining({ id: "supabase-production-migrations-match", status: "pass" }),
    );
    expect(report.auth).toContainEqual(
      expect.objectContaining({ id: "supabase-auth-config", status: "error" }),
    );
    expect(report.context).toEqual({ siteUrl: undefined, redirectUrls: [] });
  });

  it("gracefully skips remote checks when no token is configured", async () => {
    const report = await runSupabaseProductionDoctor(
      await fixture(),
      "project-fixture",
      undefined,
    );

    expect(report.diagnostics).toEqual([
      expect.objectContaining({
        id: "supabase-authentication",
        status: "skipped",
        title: "Supabase authentication is not configured.",
      }),
    ]);
    expect(report.database).toEqual([]);
    expect(report.auth).toEqual([]);
  });
});
