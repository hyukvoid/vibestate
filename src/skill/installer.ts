import { randomUUID } from "node:crypto";
import {
  lstat,
  mkdir,
  readdir,
  readFile,
  realpath,
  rename,
  rm,
  writeFile,
} from "node:fs/promises";
import path from "node:path";
import { fileURLToPath } from "node:url";

export type SkillTarget = "codex" | "claude";
export type SkillInstallTarget = SkillTarget | "all";

export interface InstallVibeStateSkillOptions {
  projectRoot: string;
  target: SkillInstallTarget;
  force?: boolean;
  sourceRoot?: string;
}

export interface InstallVibeStateSkillResult {
  status: "installed" | "unchanged";
  targets: SkillTarget[];
}

export const SKILL_ALREADY_INSTALLED_MESSAGE =
  "VibeState skill is already installed.";
export const SKILL_CONFLICT_MESSAGE =
  "A VibeState skill already exists and differs from this version.";

const TARGET_PATHS: Record<SkillTarget, readonly string[]> = {
  codex: [".agents", "skills", "vibestate"],
  claude: [".claude", "skills", "vibestate"],
};

type TargetState = "missing" | "identical" | "different";

interface PreparedInstallation {
  destination: string;
  state: Exclude<TargetState, "identical">;
  stagingPath: string;
  backupPath: string;
  stagingPresent: boolean;
  backupPresent: boolean;
  replacementPresent: boolean;
}

export async function installVibeStateSkill(
  options: InstallVibeStateSkillOptions,
): Promise<InstallVibeStateSkillResult> {
  const projectRoot = await resolveProjectRoot(options.projectRoot);
  const sourceRoot = path.resolve(options.sourceRoot ?? canonicalSkillRoot());
  await assertDirectory(sourceRoot, "VibeState skill source could not be found.");
  await assertCopyableTree(sourceRoot);

  const targets = expandTargets(options.target);
  const installations = await Promise.all(
    targets.map(async (target) => {
      const destination = path.join(projectRoot, ...TARGET_PATHS[target]);
      await assertSafeDestinationParents(projectRoot, destination);
      return {
        destination,
        state: await compareTrees(sourceRoot, destination),
      };
    }),
  );

  if (!options.force && installations.some(({ state }) => state === "different")) {
    throw new Error(SKILL_CONFLICT_MESSAGE);
  }

  const changes = installations.filter(({ state }) => state !== "identical");
  const prepared: PreparedInstallation[] = [];
  try {
    for (const change of changes) {
      const installation = await prepareInstallation(
        sourceRoot,
        projectRoot,
        change.destination,
        change.state as Exclude<TargetState, "identical">,
      );
      prepared.push(installation);
    }
  } catch (error) {
    await cleanupStagingTrees(prepared);
    throw error;
  }

  try {
    for (const installation of prepared) {
      await swapInstallation(installation);
    }
  } catch (error) {
    await rollbackInstallations(prepared);
    await cleanupStagingTrees(prepared);
    throw error;
  }

  await cleanupSuccessfulTransaction(prepared);

  return {
    status: changes.length === 0 ? "unchanged" : "installed",
    targets,
  };
}

async function prepareInstallation(
  sourceRoot: string,
  projectRoot: string,
  destination: string,
  state: Exclude<TargetState, "identical">,
): Promise<PreparedInstallation> {
  await mkdir(path.dirname(destination), { recursive: true });
  await assertSafeDestinationParents(projectRoot, destination);

  const stagingPath = await createUniqueStagingDirectory(destination);
  const installation: PreparedInstallation = {
    destination,
    state,
    stagingPath,
    backupPath: uniqueSiblingPath(destination, "backup"),
    stagingPresent: true,
    backupPresent: false,
    replacementPresent: false,
  };

  try {
    await copyTree(sourceRoot, stagingPath);
    if (!(await directoriesEqual(sourceRoot, stagingPath))) {
      throw new Error("The staged VibeState skill copy could not be validated.");
    }
    return installation;
  } catch (error) {
    try {
      await removeExactPath(stagingPath);
      installation.stagingPresent = false;
    } catch {
      // Preserve the original preparation error; cleanup is best effort.
    }
    throw error;
  }
}

async function createUniqueStagingDirectory(destination: string): Promise<string> {
  for (;;) {
    const candidate = uniqueSiblingPath(destination, "staging");
    try {
      await mkdir(candidate);
      return candidate;
    } catch (error) {
      if (isPathExistsError(error)) continue;
      throw error;
    }
  }
}

function uniqueSiblingPath(destination: string, purpose: "staging" | "backup"): string {
  return path.join(
    path.dirname(destination),
    `.${path.basename(destination)}-${purpose}-${randomUUID()}`,
  );
}

async function swapInstallation(installation: PreparedInstallation): Promise<void> {
  if (installation.state === "different") {
    await rename(installation.destination, installation.backupPath);
    installation.backupPresent = true;
  }

  await rename(installation.stagingPath, installation.destination);
  installation.stagingPresent = false;
  installation.replacementPresent = true;
}

async function rollbackInstallations(
  installations: readonly PreparedInstallation[],
): Promise<void> {
  for (const installation of [...installations].reverse()) {
    if (installation.replacementPresent) {
      try {
        await rm(installation.destination, { recursive: true, force: true });
        installation.replacementPresent = false;
      } catch {
        // Keep the backup if the replacement cannot be removed safely.
      }
    }

    if (installation.backupPresent && !installation.replacementPresent) {
      try {
        await rename(installation.backupPath, installation.destination);
        installation.backupPresent = false;
      } catch {
        // Best effort: leave the uniquely named backup intact for recovery.
      }
    }
  }
}

async function cleanupStagingTrees(
  installations: readonly PreparedInstallation[],
): Promise<void> {
  for (const installation of installations) {
    if (!installation.stagingPresent) continue;
    try {
      await removeExactPath(installation.stagingPath);
      installation.stagingPresent = false;
    } catch {
      // A unique staging path is safer to leave than to clean a broader path.
    }
  }
}

async function cleanupSuccessfulTransaction(
  installations: readonly PreparedInstallation[],
): Promise<void> {
  await cleanupStagingTrees(installations);
  for (const installation of installations) {
    if (!installation.backupPresent) continue;
    try {
      await removeExactPath(installation.backupPath);
      installation.backupPresent = false;
    } catch {
      // The replacement is committed; do not report failure or undo other targets.
    }
  }
}

async function removeExactPath(value: string): Promise<void> {
  await rm(value, { recursive: true, force: true });
}

function canonicalSkillRoot(): string {
  return path.resolve(
    path.dirname(fileURLToPath(import.meta.url)),
    "..",
    "..",
    "skills",
    "vibestate",
  );
}

async function resolveProjectRoot(value: string): Promise<string> {
  try {
    return await realpath(path.resolve(value));
  } catch {
    throw new Error("The current project directory could not be found.");
  }
}

function expandTargets(target: SkillInstallTarget): SkillTarget[] {
  return target === "all" ? ["codex", "claude"] : [target];
}

async function assertDirectory(value: string, message: string): Promise<void> {
  try {
    const stats = await lstat(value);
    if (!stats.isDirectory() || stats.isSymbolicLink()) throw new Error(message);
  } catch (error) {
    if (error instanceof Error && error.message === message) throw error;
    throw new Error(message);
  }
}

async function assertCopyableTree(directory: string): Promise<void> {
  for (const entry of await readdir(directory, { withFileTypes: true })) {
    const entryPath = path.join(directory, entry.name);
    if (entry.isSymbolicLink()) {
      throw new Error("VibeState skill source contains an unsupported symbolic link.");
    }
    if (entry.isDirectory()) {
      await assertCopyableTree(entryPath);
      continue;
    }
    if (!entry.isFile()) {
      throw new Error("VibeState skill source contains an unsupported file type.");
    }
  }
}

async function assertSafeDestinationParents(
  projectRoot: string,
  destination: string,
): Promise<void> {
  const relative = path.relative(projectRoot, destination);
  if (relative.startsWith("..") || path.isAbsolute(relative)) {
    throw new Error("The VibeState skill target must be inside the current project.");
  }

  const parts = relative.split(path.sep);
  let current = projectRoot;
  for (const part of parts.slice(0, -1)) {
    current = path.join(current, part);
    try {
      const stats = await lstat(current);
      if (stats.isSymbolicLink()) {
        throw new Error("The VibeState skill target has a symbolic-link parent.");
      }
      if (!stats.isDirectory()) {
        throw new Error("The VibeState skill target parent is not a directory.");
      }
    } catch (error) {
      if (isMissingPathError(error)) return;
      throw error;
    }
  }
}

async function compareTrees(source: string, destination: string): Promise<TargetState> {
  let destinationStats;
  try {
    destinationStats = await lstat(destination);
  } catch (error) {
    if (isMissingPathError(error)) return "missing";
    throw error;
  }
  if (!destinationStats.isDirectory() || destinationStats.isSymbolicLink()) return "different";
  return (await directoriesEqual(source, destination)) ? "identical" : "different";
}

async function directoriesEqual(left: string, right: string): Promise<boolean> {
  const [leftEntries, rightEntries] = await Promise.all([
    readdir(left, { withFileTypes: true }),
    readdir(right, { withFileTypes: true }),
  ]);
  const sortByName = (a: { name: string }, b: { name: string }): number =>
    a.name.localeCompare(b.name);
  leftEntries.sort(sortByName);
  rightEntries.sort(sortByName);
  if (leftEntries.length !== rightEntries.length) return false;

  for (let index = 0; index < leftEntries.length; index += 1) {
    const leftEntry = leftEntries[index];
    const rightEntry = rightEntries[index];
    if (!leftEntry || !rightEntry || leftEntry.name !== rightEntry.name) return false;
    if (leftEntry.isSymbolicLink() || rightEntry.isSymbolicLink()) return false;
    if (leftEntry.isDirectory() !== rightEntry.isDirectory()) return false;
    if (leftEntry.isFile() !== rightEntry.isFile()) return false;

    const leftPath = path.join(left, leftEntry.name);
    const rightPath = path.join(right, rightEntry.name);
    if (leftEntry.isDirectory()) {
      if (!(await directoriesEqual(leftPath, rightPath))) return false;
    } else if (leftEntry.isFile()) {
      const [leftContents, rightContents] = await Promise.all([
        readFile(leftPath),
        readFile(rightPath),
      ]);
      if (!fileContentsEqual(leftPath, leftContents, rightContents)) return false;
    } else {
      return false;
    }
  }
  return true;
}

function fileContentsEqual(
  filePath: string,
  leftContents: Buffer,
  rightContents: Buffer,
): boolean {
  if (!hasPortableNewlines(filePath)) return leftContents.equals(rightContents);
  return normalizeNewlines(leftContents) === normalizeNewlines(rightContents);
}

function hasPortableNewlines(filePath: string): boolean {
  return [".md", ".yaml", ".yml"].includes(path.extname(filePath).toLowerCase());
}

function normalizeNewlines(contents: Buffer): string {
  return contents.toString("utf8").replace(/\r\n/g, "\n");
}

async function copyTree(source: string, destination: string): Promise<void> {
  await mkdir(destination, { recursive: true });
  for (const entry of await readdir(source, { withFileTypes: true })) {
    const sourcePath = path.join(source, entry.name);
    const destinationPath = path.join(destination, entry.name);
    if (entry.isDirectory()) {
      await copyTree(sourcePath, destinationPath);
    } else if (entry.isFile()) {
      await writeFile(destinationPath, await readFile(sourcePath), { flag: "wx" });
    } else {
      throw new Error("VibeState skill source contains an unsupported file type.");
    }
  }
}

function isMissingPathError(error: unknown): boolean {
  return (
    error instanceof Error &&
    "code" in error &&
    (error as NodeJS.ErrnoException).code === "ENOENT"
  );
}

function isPathExistsError(error: unknown): boolean {
  return (
    error instanceof Error &&
    "code" in error &&
    (error as NodeJS.ErrnoException).code === "EEXIST"
  );
}
