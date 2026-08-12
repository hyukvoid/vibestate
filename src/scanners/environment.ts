import { readdir, readFile, stat } from "node:fs/promises";
import path from "node:path";

const sourceExtensions = new Set([".ts", ".tsx", ".js", ".jsx", ".mjs", ".cjs"]);
const excludedDirectories = new Set([
  "node_modules",
  ".next",
  "dist",
  "build",
  ".git",
  ".vercel",
  "coverage",
]);
const maxSourceFileBytes = 1024 * 1024;

const systemEnvironmentKeys = new Set([
  "NODE_ENV",
  "CI",
  "VERCEL",
  "VERCEL_ENV",
  "VERCEL_TARGET_ENV",
  "VERCEL_URL",
  "VERCEL_BRANCH_URL",
  "VERCEL_PROJECT_PRODUCTION_URL",
  "VERCEL_DEPLOYMENT_ID",
  "VERCEL_SKEW_PROTECTION_ENABLED",
  "VERCEL_AUTOMATION_BYPASS_SECRET",
  "VERCEL_GIT_PROVIDER",
  "VERCEL_GIT_REPO_SLUG",
  "VERCEL_GIT_REPO_OWNER",
  "VERCEL_GIT_REPO_ID",
  "VERCEL_GIT_COMMIT_REF",
  "VERCEL_GIT_COMMIT_SHA",
  "VERCEL_GIT_COMMIT_MESSAGE",
  "VERCEL_GIT_COMMIT_AUTHOR_LOGIN",
  "VERCEL_GIT_COMMIT_AUTHOR_NAME",
  "VERCEL_GIT_PREVIOUS_SHA",
  "VERCEL_GIT_PULL_REQUEST_ID",
]);

export async function scanEnvironmentUsage(rootPath: string): Promise<string[]> {
  const keys = new Set<string>();
  await scanDirectory(path.resolve(rootPath), keys, true);
  return [...keys].sort();
}

export function extractEnvironmentKeys(source: string): string[] {
  const keys = new Set<string>();
  const pattern =
    /process\s*\.\s*env\s*(?:\.\s*([A-Za-z_][A-Za-z0-9_]*)|\[\s*(["'])([A-Za-z_][A-Za-z0-9_]*)\2\s*\])/g;

  for (const match of source.matchAll(pattern)) {
    const key = match[1] ?? match[3];
    if (key) keys.add(key);
  }
  return [...keys].sort();
}

export function isSystemEnvironmentKey(key: string): boolean {
  return systemEnvironmentKeys.has(key);
}

async function scanDirectory(
  directoryPath: string,
  keys: Set<string>,
  isRoot = false,
): Promise<void> {
  let entries;
  try {
    entries = await readdir(directoryPath, { withFileTypes: true });
  } catch (error) {
    if (isRoot) throw error;
    return;
  }

  await Promise.all(
    entries.map(async (entry) => {
      const entryPath = path.join(directoryPath, entry.name);
      if (entry.isDirectory()) {
        if (!excludedDirectories.has(entry.name)) await scanDirectory(entryPath, keys);
        return;
      }
      if (!entry.isFile() || entry.name.startsWith(".env")) return;
      if (!sourceExtensions.has(path.extname(entry.name).toLowerCase())) return;

      try {
        const metadata = await stat(entryPath);
        if (metadata.size > maxSourceFileBytes) return;
        const source = await readFile(entryPath, "utf8");
        for (const key of extractEnvironmentKeys(source)) keys.add(key);
      } catch {
        // One unreadable source file must not stop the rest of the scan.
      }
    }),
  );
}
