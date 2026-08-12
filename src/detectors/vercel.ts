import { hasPackage, pathExists, readPackageJson } from "../core/files.js";
import type { DetectionResult } from "../core/types.js";

const vercelPackages = ["vercel", "@vercel/node", "@vercel/functions"] as const;
const localPaths = [".vercel", "vercel.json"] as const;

export async function detectVercel(rootPath: string): Promise<DetectionResult> {
  const [packageJson, pathMatches] = await Promise.all([
    readPackageJson(rootPath),
    Promise.all(localPaths.map(async (entry) => ((await pathExists(rootPath, entry)) ? entry : undefined))),
  ]);
  const evidence: string[] = pathMatches.filter((entry) => entry !== undefined);

  if (packageJson.status === "valid") {
    const dependency = hasPackage(packageJson.value, vercelPackages);
    if (dependency) evidence.unshift(`${dependency} dependency`);
  }
  if (evidence.length > 0) return result("detected", evidence);
  if (packageJson.status === "invalid") {
    return result("error", [], "Could not inspect Vercel dependencies because package.json is invalid.");
  }
  return result("not_detected", [], "Vercel not detected.");
}

function result(status: DetectionResult["status"], evidence: string[], message?: string): DetectionResult {
  return { id: "vercel", label: "Vercel", status, evidence, ...(message ? { message } : {}) };
}
