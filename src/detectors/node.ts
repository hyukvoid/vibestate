import { readPackageJson } from "../core/files.js";
import type { DetectionResult } from "../core/types.js";

export async function detectNode(rootPath: string): Promise<DetectionResult> {
  const packageJson = await readPackageJson(rootPath);

  if (packageJson.status === "missing") {
    return result("not_detected", [], "Node.js project not detected.");
  }
  if (packageJson.status === "invalid") {
    return result("error", ["package.json exists"], "package.json is not valid JSON.");
  }
  return result("detected", ["package.json"]);
}

function result(
  status: DetectionResult["status"],
  evidence: string[],
  message?: string,
): DetectionResult {
  return { id: "node", label: "Node.js", status, evidence, ...(message ? { message } : {}) };
}
