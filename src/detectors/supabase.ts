import { hasPackage, pathExists, readPackageJson } from "../core/files.js";
import type { DetectionResult } from "../core/types.js";

const supabasePackages = ["@supabase/supabase-js", "@supabase/ssr"] as const;
const localPaths = ["supabase", "supabase/config.toml", "supabase/migrations"] as const;

export async function detectSupabase(rootPath: string): Promise<DetectionResult> {
  const [packageJson, pathMatches] = await Promise.all([
    readPackageJson(rootPath),
    Promise.all(localPaths.map(async (entry) => ((await pathExists(rootPath, entry)) ? entry : undefined))),
  ]);
  const evidence: string[] = pathMatches.filter((entry) => entry !== undefined);

  if (packageJson.status === "valid") {
    const dependency = hasPackage(packageJson.value, supabasePackages);
    if (dependency) evidence.unshift(`${dependency} dependency`);
  }
  if (evidence.length > 0) return result("detected", evidence);
  if (packageJson.status === "invalid") {
    return result("error", [], "Could not inspect Supabase dependencies because package.json is invalid.");
  }
  return result("not_detected", [], "Supabase not detected.");
}

function result(status: DetectionResult["status"], evidence: string[], message?: string): DetectionResult {
  return { id: "supabase", label: "Supabase", status, evidence, ...(message ? { message } : {}) };
}
