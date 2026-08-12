import { mkdir, mkdtemp, writeFile } from "node:fs/promises";
import { tmpdir } from "node:os";
import path from "node:path";

import { afterEach, describe, expect, it } from "vitest";

import { detectGit } from "../src/detectors/git.js";
import { detectNextJs } from "../src/detectors/nextjs.js";
import { detectNode } from "../src/detectors/node.js";
import { detectSupabase } from "../src/detectors/supabase.js";
import { detectVercel } from "../src/detectors/vercel.js";

const fixtures: string[] = [];

afterEach(async () => {
  const { rm } = await import("node:fs/promises");
  await Promise.all(fixtures.splice(0).map((fixture) => rm(fixture, { recursive: true, force: true })));
});

async function fixture(packageJson?: object): Promise<string> {
  const root = await mkdtemp(path.join(tmpdir(), "vibestate-test-"));
  fixtures.push(root);
  if (packageJson) await writeFile(path.join(root, "package.json"), JSON.stringify(packageJson));
  return root;
}

describe("local project detectors", () => {
  it("detects Node.js without assuming Next.js", async () => {
    const root = await fixture({ dependencies: { express: "latest" } });
    await expect(detectNode(root)).resolves.toMatchObject({ status: "detected" });
    await expect(detectNextJs(root)).resolves.toMatchObject({ status: "not_detected" });
  });

  it("detects Next.js from dependencies", async () => {
    const root = await fixture({ dependencies: { next: "latest" } });
    await expect(detectNextJs(root)).resolves.toMatchObject({
      status: "detected",
      evidence: ["next dependency"],
    });
  });

  it("detects Supabase from package metadata and local files", async () => {
    const root = await fixture({ dependencies: { "@supabase/supabase-js": "latest" } });
    await mkdir(path.join(root, "supabase"));
    await writeFile(path.join(root, "supabase", "config.toml"), "project_id = \"fixture\"");
    const result = await detectSupabase(root);
    expect(result.status).toBe("detected");
    expect(result.evidence).toEqual([
      "@supabase/supabase-js dependency",
      "supabase",
      "supabase/config.toml",
    ]);
  });

  it.each([".vercel", "vercel.json"])("detects Vercel from %s", async (entry) => {
    const root = await fixture();
    if (entry.endsWith(".json")) await writeFile(path.join(root, entry), "{}");
    else await mkdir(path.join(root, entry));
    await expect(detectVercel(root)).resolves.toMatchObject({ status: "detected" });
  });

  it("reports invalid package.json without throwing", async () => {
    const root = await fixture();
    await writeFile(path.join(root, "package.json"), "{");
    await expect(detectNode(root)).resolves.toMatchObject({ status: "error" });
  });

  it("tests Git detection without relying on the host repository", async () => {
    await expect(detectGit("ignored", async () => "true")).resolves.toMatchObject({
      status: "detected",
    });
    await expect(
      detectGit("ignored", async () => {
        throw new Error("not a repository");
      }),
    ).resolves.toMatchObject({ status: "not_detected" });
  });
});
