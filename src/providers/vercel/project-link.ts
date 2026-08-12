import { readFile } from "node:fs/promises";
import path from "node:path";

import type { VercelProjectLinkResult } from "./types.js";

export async function readVercelProjectLink(rootPath: string): Promise<VercelProjectLinkResult> {
  try {
    const contents = await readFile(path.join(rootPath, ".vercel", "project.json"), "utf8");
    const value: unknown = JSON.parse(contents);
    if (!isRecord(value) || !isNonEmptyString(value.projectId) || !isNonEmptyString(value.orgId)) {
      return { status: "error" };
    }
    return {
      status: "linked",
      link: { projectId: value.projectId, orgId: value.orgId },
    };
  } catch (error) {
    if (isNodeError(error) && error.code === "ENOENT") return { status: "not_linked" };
    return { status: "error" };
  }
}

function isRecord(value: unknown): value is Record<string, unknown> {
  return typeof value === "object" && value !== null && !Array.isArray(value);
}

function isNonEmptyString(value: unknown): value is string {
  return typeof value === "string" && value.length > 0;
}

function isNodeError(error: unknown): error is NodeJS.ErrnoException {
  return error instanceof Error && "code" in error;
}
