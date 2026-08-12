import { hasPackage, pathExists, readPackageJson } from "../core/files.js";
import type { DetectionResult } from "../core/types.js";

const configFiles = ["next.config.js", "next.config.mjs", "next.config.ts"] as const;

export async function detectNextJs(rootPath: string): Promise<DetectionResult> {
  const [packageJson, configMatches] = await Promise.all([
    readPackageJson(rootPath),
    Promise.all(configFiles.map(async (file) => ((await pathExists(rootPath, file)) ? file : undefined))),
  ]);
  const evidence: string[] = configMatches.filter((file) => file !== undefined);

  if (packageJson.status === "valid" && hasPackage(packageJson.value, ["next"])) {
    evidence.unshift("next dependency");
  }
  if (evidence.length > 0) {
    return result("detected", evidence);
  }
  if (packageJson.status === "invalid") {
    return result("error", [], "Could not inspect Next.js dependencies because package.json is invalid.");
  }
  return result("not_detected", [], "Next.js not detected.");
}

function result(status: DetectionResult["status"], evidence: string[], message?: string): DetectionResult {
  return { id: "nextjs", label: "Next.js", status, evidence, ...(message ? { message } : {}) };
}
