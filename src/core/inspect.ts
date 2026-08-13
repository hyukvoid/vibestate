import { detectProject } from "./detect-project.js";
import { buildVibeStateReport, type VibeStateReport } from "./report.js";
import { runProviderRegistry } from "./provider-registry.js";

export async function inspectVibeState(
  rootPath: string,
  environment: NodeJS.ProcessEnv = process.env,
): Promise<VibeStateReport> {
  const detection = await detectProject(rootPath);
  const productionReports = await runProviderRegistry(detection, environment);
  return buildVibeStateReport(detection, productionReports);
}
