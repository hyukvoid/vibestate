import {
  access,
  cp,
  lstat,
  mkdir,
  mkdtemp,
  readFile,
  readdir,
  rm,
  symlink,
  writeFile,
} from "node:fs/promises";
import { tmpdir } from "node:os";
import path from "node:path";

import { afterEach, describe, expect, it } from "vitest";

import { main } from "../src/cli.js";
import { parseCliArgs } from "../src/cli-options.js";
import { installVibeStateSkill } from "../src/skill/installer.js";

const REPOSITORY_ROOT = path.resolve(import.meta.dirname, "..");
const CANONICAL_SKILL_ROOT = path.join(REPOSITORY_ROOT, "skills", "vibestate");
const CANONICAL_SKILL_FILE = path.join(CANONICAL_SKILL_ROOT, "SKILL.md");
const ISSUE_ACTIONS_FILE = path.join(
  CANONICAL_SKILL_ROOT,
  "references",
  "issue-actions.md",
);
const fixtures: string[] = [];

afterEach(async () => {
  await Promise.all(
    fixtures.splice(0).map((fixture) => rm(fixture, { recursive: true, force: true })),
  );
});

async function projectFixture(): Promise<string> {
  const root = await mkdtemp(path.join(tmpdir(), "vibestate-skill-test-"));
  fixtures.push(root);
  return root;
}

describe("canonical VibeState Agent Skill", () => {
  it("uses portable frontmatter with explicit Production-debugging triggers", async () => {
    const skill = await readFile(CANONICAL_SKILL_FILE, "utf8");
    const frontmatter = /^---\r?\n([\s\S]*?)\r?\n---(?:\r?\n|$)/.exec(skill)?.[1];

    expect(frontmatter).toBeDefined();
    const keys = [...(frontmatter ?? "").matchAll(/^([a-z][a-z-]*):/gm)].map(
      (match) => match[1],
    );
    expect(keys).toEqual(["name", "description"]);
    expect(frontmatter).toMatch(/^name:\s*vibestate\s*$/m);
    expect(frontmatter).not.toMatch(/TODO|\[[^\]]*TODO/i);

    const description = (frontmatter ?? "").toLowerCase();
    for (const trigger of [
      "vibestate",
      "production",
      "vercel",
      "supabase",
      "environment variable",
      "migration",
    ]) {
      expect(description).toContain(trigger);
    }
    expect(description).toMatch(/auth(?:entication)?(?: urls?)?/);
    expect(description).toMatch(/verif(?:y|ied|ication)/);
    expect(description).toMatch(/works? locally|local.*production/);
    expect(description).toMatch(/generic code review/);
    expect(description).toMatch(/security scan/);
    expect(description).toMatch(/local-only/);
  });

  it("ships its reference and documents every real RecommendedAction identifier", async () => {
    await expect(access(CANONICAL_SKILL_FILE)).resolves.toBeUndefined();
    await expect(access(ISSUE_ACTIONS_FILE)).resolves.toBeUndefined();

    const diagnosticTypes = await readFile(
      path.join(REPOSITORY_ROOT, "src", "diagnostics", "types.ts"),
      "utf8",
    );
    const actionUnion = /export type RecommendedAction\s*=([\s\S]*?);/.exec(
      diagnosticTypes,
    )?.[1];
    const actualActions = [...(actionUnion ?? "").matchAll(/"([a-z][a-z_]*)"/g)]
      .map((match) => match[1] as string)
      .sort();
    const expectedMappings = {
      align_supabase_site_url_with_production: {
        issues: [
          "supabase-auth-localhost",
          "supabase-auth-production-origin-mismatch",
        ],
        check: "supabase-auth-production-origin",
      },
      configure_missing_vercel_environment_variable: {
        issues: ["vercel-env-missing"],
        check: "vercel-production-environment",
      },
      configure_missing_railway_environment_variable: {
        issues: ["railway-env-missing"],
        check: "railway-production-environment",
      },
      review_failed_railway_deployment: {
        issues: ["railway-production-deployment-failed"],
        check: "railway-production-deployment",
      },
      review_railway_commit_difference: {
        issues: ["railway-production-commit-different"],
        check: "railway-production-commit",
      },
      review_railway_project_token_mismatch: {
        issues: ["railway-project-token-mismatch"],
        check: "railway-project-identity",
      },
      configure_valid_supabase_site_url: {
        issues: ["supabase-auth-site-url-invalid"],
        check: "supabase-auth-production-origin",
      },
      review_and_apply_missing_migration: {
        issues: ["supabase-migration-local-only"],
        check: "supabase-production-migrations",
      },
      review_diverged_migration_history: {
        issues: ["supabase-migration-history-diverged"],
        check: "supabase-production-migrations",
      },
      review_missing_vercel_production_deployment: {
        issues: ["vercel-production-deployment-missing"],
        check: "vercel-production-deployment",
      },
      review_production_commit_difference: {
        issues: ["vercel-production-commit-different"],
        check: "vercel-production-commit",
      },
      review_remote_only_migration: {
        issues: ["supabase-migration-remote-only"],
        check: "supabase-production-migrations",
      },
    } as const;

    expect(actualActions).toEqual(Object.keys(expectedMappings).sort());
    const reference = await readFile(ISSUE_ACTIONS_FILE, "utf8");
    const sections = new Map(
      [...reference.matchAll(/(?:^|\r?\n)## `([^`]+)`\s*\r?\n([\s\S]*?)(?=\r?\n## `|$)/g)].map(
        (match) => [match[1] as string, match[2] as string],
      ),
    );
    const headings = [...reference.matchAll(/^## `([^`]+)`\s*$/gm)].map(
      (match) => match[1] as string,
    );
    expect(headings).toHaveLength(new Set(headings).size);
    expect([...headings].sort()).toEqual(actualActions);

    for (const [action, expected] of Object.entries(expectedMappings)) {
      const section = sections.get(action);
      expect(section, `missing reference section for ${action}`).toBeDefined();
      const issueLine = /^Issues?:\s*(.+)$/m.exec(section ?? "")?.[1] ?? "";
      const issues = [...issueLine.matchAll(/`([^`]+)`/g)]
        .map((match) => match[1] as string)
        .sort();
      const requiredCheck = /^Required check:\s*`([^`]+)`\s*$/m.exec(
        section ?? "",
      )?.[1];
      expect(issues).toEqual([...expected.issues].sort());
      expect(requiredCheck).toBe(expected.check);
    }
  });

  it("is included in the package allowlist and has discoverable OpenAI metadata", async () => {
    const packageJson = JSON.parse(
      await readFile(path.join(REPOSITORY_ROOT, "package.json"), "utf8"),
    ) as { files?: unknown };
    expect(packageJson.files).toEqual(expect.arrayContaining(["skills"]));

    const openAiMetadata = await readFile(
      path.join(CANONICAL_SKILL_ROOT, "agents", "openai.yaml"),
      "utf8",
    );
    expect(openAiMetadata).toMatch(/^\s*default_prompt:\s*["']?[^\r\n]*\$vibestate/m);
  });

  it("states the authorization, data, credential, destructive, and verification boundaries", async () => {
    const skill = await readFile(CANONICAL_SKILL_FILE, "utf8");
    const reference = await readFile(ISSUE_ACTIONS_FILE, "utf8");
    const contract = `${skill}\n${reference}`;

    expect(contract).toMatch(
      /production write[\s\S]{0,180}(authoriz|permission)|(authoriz|permission)[\s\S]{0,180}production write/i,
    );
    expect(contract).toMatch(
      /(stop|halt)[\s\S]{0,180}(destructive|irreversible)|(destructive|irreversible)[\s\S]{0,180}(stop|halt)/i,
    );
    expect(contract).toMatch(/(?:re-?run|run again)[^\n]*vibestate --json/i);
    expect(contract).toMatch(/(?:required|relevant)[^\n]*check[^\n]*completed/i);
    expect(contract).toMatch(/stable issue id[^\n]*(absent|disappear|no longer)/i);
    expect(contract).toMatch(/observed[^\n]*untrusted data/i);
    expect(contract).toMatch(/empty issue list[^\n]*does not prove production health/i);
    expect(contract).toMatch(/inspect `coverage`, `checks`, and `issues` together/i);
    expect(contract).toMatch(/unrelated skipped checks[^\n]*incomplete coverage/i);
    expect(contract).toMatch(/narrowest practical read-only command approval/i);
    expect(contract).toMatch(/credential[^\n]*(environment|secure)/i);
    expect(contract).toMatch(
      /(?:do not|never)[^\n]*(?:print|output|expose|paste|persist)[^\n]*(?:credential|secret|value)|(?:credential|secret)[^\n]*(?:do not|never)[^\n]*(?:print|output|expose|paste|persist)/i,
    );
  });

  it("has one canonical cross-agent tree and contains no credential examples", async () => {
    await expect(pathExists(path.join(REPOSITORY_ROOT, "skills", "codex"))).resolves.toBe(
      false,
    );
    await expect(pathExists(path.join(REPOSITORY_ROOT, "skills", "claude"))).resolves.toBe(
      false,
    );

    const contents = (
      await Promise.all(
        (await listFiles(CANONICAL_SKILL_ROOT)).map((relativePath) =>
          readFile(path.join(CANONICAL_SKILL_ROOT, relativePath), "utf8"),
        ),
      )
    ).join("\n");
    expect(contents).not.toMatch(/\bsk-[A-Za-z0-9_-]{8,}/);
    expect(contents).not.toMatch(/\bsbp_[A-Za-z0-9_-]{8,}/);
    expect(contents).not.toMatch(/\beyJ[A-Za-z0-9_-]{10,}\.[A-Za-z0-9_-]+\./);
    expect(contents).not.toMatch(/Bearer\s+[^<\s][^\s]{7,}/i);
  });
});

describe("project-scoped Agent Skill installer", () => {
  it.each([
    ["codex", path.join(".agents", "skills", "vibestate")],
    ["claude", path.join(".claude", "skills", "vibestate")],
  ] as const)("copies the whole canonical tree for %s", async (target, relativeTarget) => {
    const projectRoot = await projectFixture();

    await expect(
      installVibeStateSkill({
        projectRoot,
        target,
        sourceRoot: CANONICAL_SKILL_ROOT,
      }),
    ).resolves.toEqual({ status: "installed", targets: [target] });
    await expectTreesToMatch(
      CANONICAL_SKILL_ROOT,
      path.join(projectRoot, relativeTarget),
    );
  });

  it("installs both project targets from the same canonical tree", async () => {
    const projectRoot = await projectFixture();

    await expect(
      installVibeStateSkill({
        projectRoot,
        target: "all",
        sourceRoot: CANONICAL_SKILL_ROOT,
      }),
    ).resolves.toEqual({
      status: "installed",
      targets: ["codex", "claude"],
    });
    await expectTreesToMatch(
      CANONICAL_SKILL_ROOT,
      path.join(projectRoot, ".agents", "skills", "vibestate"),
    );
    await expectTreesToMatch(
      CANONICAL_SKILL_ROOT,
      path.join(projectRoot, ".claude", "skills", "vibestate"),
    );
  });

  it("is a successful no-op when the installed tree is identical", async () => {
    const projectRoot = await projectFixture();
    const options = {
      projectRoot,
      target: "codex" as const,
      sourceRoot: CANONICAL_SKILL_ROOT,
    };

    await installVibeStateSkill(options);
    const before = await readFile(
      path.join(projectRoot, ".agents", "skills", "vibestate", "SKILL.md"),
      "utf8",
    );
    await expect(installVibeStateSkill(options)).resolves.toEqual({
      status: "unchanged",
      targets: ["codex"],
    });
    expect(
      await readFile(
        path.join(projectRoot, ".agents", "skills", "vibestate", "SKILL.md"),
        "utf8",
      ),
    ).toBe(before);
  });

  it("treats CRLF Markdown and YAML copies as identical without rewriting them", async () => {
    const projectRoot = await projectFixture();
    const sourceRoot = path.join(projectRoot, "canonical-source");
    await cp(CANONICAL_SKILL_ROOT, sourceRoot, { recursive: true });
    await normalizeTextTree(sourceRoot, "lf");
    const options = {
      projectRoot,
      target: "codex" as const,
      sourceRoot,
    };
    await installVibeStateSkill(options);

    const targetRoot = path.join(projectRoot, ".agents", "skills", "vibestate");
    await normalizeTextTree(targetRoot, "crlf");
    const before = new Map(
      await Promise.all(
        (await listFiles(targetRoot))
          .filter(isPortableTextFile)
          .map(async (relativePath) => [
            relativePath,
            await readFile(path.join(targetRoot, relativePath)),
          ] as const),
      ),
    );

    await expect(installVibeStateSkill(options)).resolves.toEqual({
      status: "unchanged",
      targets: ["codex"],
    });
    for (const [relativePath, contents] of before) {
      const after = await readFile(path.join(targetRoot, relativePath));
      expect(after).toEqual(contents);
      expect(after.toString("utf8")).toMatch(/\r\n/);
    }
  });

  it("preflights all targets and blocks a different existing skill without partial copies", async () => {
    const projectRoot = await projectFixture();
    const conflictingSkill = path.join(
      projectRoot,
      ".claude",
      "skills",
      "vibestate",
      "SKILL.md",
    );
    await mkdir(path.dirname(conflictingSkill), { recursive: true });
    await writeFile(conflictingSkill, "different existing skill", "utf8");

    await expect(
      installVibeStateSkill({
        projectRoot,
        target: "all",
        sourceRoot: CANONICAL_SKILL_ROOT,
      }),
    ).rejects.toThrow(/already exists and differs/i);
    expect(await readFile(conflictingSkill, "utf8")).toBe("different existing skill");
    expect(
      await pathExists(path.join(projectRoot, ".agents", "skills", "vibestate")),
    ).toBe(false);
  });

  it("force replaces only the exact target and preserves sibling skills", async () => {
    const projectRoot = await projectFixture();
    const targetRoot = path.join(projectRoot, ".agents", "skills", "vibestate");
    const siblingFile = path.join(
      projectRoot,
      ".agents",
      "skills",
      "another-skill",
      "keep.md",
    );
    await mkdir(targetRoot, { recursive: true });
    await writeFile(path.join(targetRoot, "SKILL.md"), "old skill", "utf8");
    await writeFile(path.join(targetRoot, "obsolete.md"), "remove me", "utf8");
    await mkdir(path.dirname(siblingFile), { recursive: true });
    await writeFile(siblingFile, "preserve me", "utf8");

    await expect(
      installVibeStateSkill({
        projectRoot,
        target: "codex",
        force: true,
        sourceRoot: CANONICAL_SKILL_ROOT,
      }),
    ).resolves.toEqual({ status: "installed", targets: ["codex"] });
    await expectTreesToMatch(CANONICAL_SKILL_ROOT, targetRoot);
    expect(await pathExists(path.join(targetRoot, "obsolete.md"))).toBe(false);
    expect(await readFile(siblingFile, "utf8")).toBe("preserve me");
    expect(await installerArtifacts(path.dirname(targetRoot))).toEqual([]);
  });

  it("validates the source before force can replace an existing target", async () => {
    const projectRoot = await projectFixture();
    const sourceRoot = path.join(projectRoot, "invalid-source");
    const linkedDirectory = path.join(projectRoot, "linked-directory");
    const targetRoot = path.join(projectRoot, ".agents", "skills", "vibestate");
    const targetFile = path.join(targetRoot, "SKILL.md");
    const siblingFile = path.join(
      projectRoot,
      ".agents",
      "skills",
      "another-skill",
      "keep.md",
    );
    await cp(CANONICAL_SKILL_ROOT, sourceRoot, { recursive: true });
    await mkdir(linkedDirectory);
    try {
      await symlink(
        linkedDirectory,
        path.join(sourceRoot, "unsupported-link"),
        process.platform === "win32" ? "junction" : "dir",
      );
    } catch (error) {
      if (isSymlinkPrivilegeError(error)) return;
      throw error;
    }
    await mkdir(targetRoot, { recursive: true });
    await writeFile(targetFile, "existing target", "utf8");
    await mkdir(path.dirname(siblingFile), { recursive: true });
    await writeFile(siblingFile, "existing sibling", "utf8");

    await expect(
      installVibeStateSkill({
        projectRoot,
        target: "codex",
        force: true,
        sourceRoot,
      }),
    ).rejects.toThrow(/unsupported symbolic link/i);
    expect(await readFile(targetFile, "utf8")).toBe("existing target");
    expect(await readFile(siblingFile, "utf8")).toBe("existing sibling");
    expect(await installerArtifacts(path.dirname(targetRoot))).toEqual([]);
  });
});

describe("Agent Skill CLI", () => {
  it("keeps legacy doctor parsing and adds unambiguous skill commands", () => {
    expect(parseCliArgs([])).toEqual({ command: "doctor", mode: "human" });
    expect(parseCliArgs(["--json"])).toEqual({ command: "doctor", mode: "json" });
    expect(parseCliArgs(["--agent"])).toEqual({ command: "doctor", mode: "agent" });
    expect(parseCliArgs(["skill", "install", "--target", "codex"])).toEqual({
      command: "skill_install",
      target: "codex",
      force: false,
    });
    expect(parseCliArgs(["skill", "install", "--target", "all", "--force"])).toEqual({
      command: "skill_install",
      target: "all",
      force: true,
    });
    expect(parseCliArgs(["skill", "install", "--help"])).toEqual({
      command: "skill_help",
    });
  });

  it("prints project-scoped installer help without running a doctor or writing files", async () => {
    const projectRoot = await projectFixture();
    const stdout: string[] = [];
    const stderr: string[] = [];

    await expect(
      main(["skill", "install", "--help"], projectRoot, {}, {
        stdout: (value) => stdout.push(value),
        stderr: (value) => stderr.push(value),
      }),
    ).resolves.toBe(0);

    const output = stdout.join("");
    expect(stderr).toEqual([]);
    expect(output).toContain("Install the VibeState Agent Skill into the current project.");
    expect(output).toMatch(/Targets:[\s\S]*codex[\s\S]*claude[\s\S]*all/);
    expect(await pathExists(path.join(projectRoot, ".agents"))).toBe(false);
    expect(await pathExists(path.join(projectRoot, ".claude"))).toBe(false);
  });

  it("reports invalid skill syntax as a skill-command error without writing files", async () => {
    const projectRoot = await projectFixture();
    const stdout: string[] = [];
    const stderr: string[] = [];

    await expect(
      main(["skill", "install", "--target", "unknown"], projectRoot, {}, {
        stdout: (value) => stdout.push(value),
        stderr: (value) => stderr.push(value),
      }),
    ).resolves.toBe(1);

    expect(stdout).toEqual([]);
    expect(stderr.join("")).toContain("VibeState skill command is invalid.");
    expect(stderr.join("")).not.toContain("could not inspect this project");
    expect(await pathExists(path.join(projectRoot, ".agents"))).toBe(false);
    expect(await pathExists(path.join(projectRoot, ".claude"))).toBe(false);
  });

  it("dispatches installation through the public CLI", async () => {
    const projectRoot = await projectFixture();
    const stdout: string[] = [];
    const stderr: string[] = [];

    await expect(
      main(["skill", "install", "--target", "codex"], projectRoot, {}, {
        stdout: (value) => stdout.push(value),
        stderr: (value) => stderr.push(value),
      }),
    ).resolves.toBe(0);

    expect(stderr).toEqual([]);
    expect(stdout.join("")).toMatch(/VibeState skill (?:installed|is already installed)/i);
    await expectTreesToMatch(
      CANONICAL_SKILL_ROOT,
      path.join(projectRoot, ".agents", "skills", "vibestate"),
    );
  });
});

async function expectTreesToMatch(sourceRoot: string, targetRoot: string): Promise<void> {
  const sourceFiles = await listFiles(sourceRoot);
  expect(await listFiles(targetRoot)).toEqual(sourceFiles);
  for (const relativePath of sourceFiles) {
    const source = await readFile(path.join(sourceRoot, relativePath));
    const targetPath = path.join(targetRoot, relativePath);
    expect(await readFile(targetPath)).toEqual(source);
    expect((await lstat(targetPath)).isSymbolicLink()).toBe(false);
  }
  expect((await lstat(targetRoot)).isSymbolicLink()).toBe(false);
}

async function listFiles(rootPath: string, prefix = ""): Promise<string[]> {
  const directoryPath = path.join(rootPath, prefix);
  const entries = await readdir(directoryPath, { withFileTypes: true });
  const files: string[] = [];
  for (const entry of entries.sort((left, right) => left.name.localeCompare(right.name))) {
    const relativePath = path.join(prefix, entry.name);
    if (entry.isDirectory()) files.push(...(await listFiles(rootPath, relativePath)));
    else if (entry.isFile()) files.push(relativePath);
  }
  return files.sort((left, right) => left.localeCompare(right));
}

async function normalizeTextTree(
  rootPath: string,
  lineEnding: "lf" | "crlf",
): Promise<void> {
  for (const relativePath of (await listFiles(rootPath)).filter(isPortableTextFile)) {
    const filePath = path.join(rootPath, relativePath);
    const normalized = (await readFile(filePath, "utf8")).replace(/\r\n/g, "\n");
    await writeFile(
      filePath,
      lineEnding === "crlf" ? normalized.replace(/\n/g, "\r\n") : normalized,
      "utf8",
    );
  }
}

function isPortableTextFile(relativePath: string): boolean {
  return /\.(?:md|ya?ml)$/i.test(relativePath);
}

async function installerArtifacts(skillsRoot: string): Promise<string[]> {
  const entries = await readdir(skillsRoot);
  return entries.filter((entry) =>
    /^\.vibestate-(?:install|staging|backup)-/.test(entry),
  );
}

function isSymlinkPrivilegeError(error: unknown): boolean {
  if (!(error instanceof Error) || !("code" in error)) return false;
  const code = (error as NodeJS.ErrnoException).code;
  return code === "EPERM" || code === "EACCES" || code === "ENOSYS";
}

async function pathExists(filePath: string): Promise<boolean> {
  try {
    await access(filePath);
    return true;
  } catch {
    return false;
  }
}
