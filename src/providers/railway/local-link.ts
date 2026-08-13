import { readFile } from "node:fs/promises";
import path from "node:path";
import type { RailwayLocalLink } from "./types.js";

export type RailwayLinkResult =
  | { status: "linked"; link: RailwayLocalLink }
  | { status: "not_linked" }
  | { status: "error" };

export async function readRailwayLocalLink(rootPath: string): Promise<RailwayLinkResult> {
  const file = path.join(rootPath, ".railway", "project.json");
  try {
    const raw: unknown = JSON.parse(await readFile(file, "utf8"));
    if (!raw || typeof raw !== "object") return { status: "error" };
    const value = raw as Record<string, unknown>;
    if (!nonEmpty(value.projectId) || !nonEmpty(value.environmentId)) return { status: "error" };
    const link: RailwayLocalLink = { projectId: value.projectId, environmentId: value.environmentId };
    if (nonEmpty(value.serviceId)) link.serviceId = value.serviceId;
    return { status: "linked", link };
  } catch (error) {
    return (error as NodeJS.ErrnoException).code === "ENOENT"
      ? { status: "not_linked" }
      : { status: "error" };
  }
}

function nonEmpty(value: unknown): value is string {
  return typeof value === "string" && value.trim().length > 0;
}
