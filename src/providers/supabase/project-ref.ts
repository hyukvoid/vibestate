import { readFile } from "node:fs/promises";
import path from "node:path";

import type { SupabaseProjectRefResult } from "./types.js";

export async function discoverSupabaseProjectRef(
  rootPath: string,
  explicitProjectRef?: string,
): Promise<SupabaseProjectRefResult> {
  const explicitRef = explicitProjectRef?.trim();
  if (explicitRef) {
    return { status: "linked", ref: explicitRef, source: "environment" };
  }

  try {
    const contents = await readFile(
      path.join(rootPath, "supabase", ".temp", "project-ref"),
      "utf8",
    );
    const ref = contents.trim();
    if (!ref) return { status: "error" };
    return { status: "linked", ref, source: "cli_link" };
  } catch (error) {
    if (isNodeError(error) && error.code === "ENOENT") {
      return { status: "not_linked" };
    }
    return { status: "error" };
  }
}

function isNodeError(error: unknown): error is NodeJS.ErrnoException {
  return error instanceof Error && "code" in error;
}
