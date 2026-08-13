import { pathExists } from "../core/files.js";
import type { DetectionResult } from "../core/types.js";

const evidencePaths = ["railway.toml", "railway.json", ".railway/project.json"] as const;

export async function detectRailway(rootPath: string): Promise<DetectionResult> {
  const matches = await Promise.all(
    evidencePaths.map(async (entry) => ((await pathExists(rootPath, entry)) ? entry : undefined)),
  );
  const evidence = matches.filter(
    (entry): entry is (typeof evidencePaths)[number] => entry !== undefined,
  );
  return {
    id: "railway",
    label: "Railway",
    status: evidence.length > 0 ? "detected" : "not_detected",
    evidence,
    ...(evidence.length === 0 ? { message: "Railway not detected." } : {}),
  };
}
