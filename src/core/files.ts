import { readFile, stat } from "node:fs/promises";
import path from "node:path";

import type { PackageJson } from "./types.js";

export async function pathExists(rootPath: string, relativePath: string): Promise<boolean> {
  try {
    await stat(path.join(rootPath, relativePath));
    return true;
  } catch (error) {
    if (isNodeError(error) && error.code === "ENOENT") {
      return false;
    }
    throw error;
  }
}

export type PackageJsonRead =
  | { status: "missing" }
  | { status: "valid"; value: PackageJson }
  | { status: "invalid" };

export async function readPackageJson(rootPath: string): Promise<PackageJsonRead> {
  try {
    const contents = await readFile(path.join(rootPath, "package.json"), "utf8");
    const parsed: unknown = JSON.parse(contents);
    if (typeof parsed !== "object" || parsed === null || Array.isArray(parsed)) {
      return { status: "invalid" };
    }
    return { status: "valid", value: parsed as PackageJson };
  } catch (error) {
    if (isNodeError(error) && error.code === "ENOENT") {
      return { status: "missing" };
    }
    if (error instanceof SyntaxError) {
      return { status: "invalid" };
    }
    throw error;
  }
}

export function hasPackage(
  packageJson: PackageJson,
  packageNames: readonly string[],
): string | undefined {
  return packageNames.find(
    (name) =>
      Object.hasOwn(packageJson.dependencies ?? {}, name) ||
      Object.hasOwn(packageJson.devDependencies ?? {}, name),
  );
}

function isNodeError(error: unknown): error is NodeJS.ErrnoException {
  return error instanceof Error && "code" in error;
}
