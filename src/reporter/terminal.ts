import type { DetectionResult, ProjectDetection } from "../core/types.js";

export function formatTerminalReport(detection: ProjectDetection): string {
  return [
    "VibeState",
    "",
    `Project root: ${detection.rootPath}`,
    "",
    "Project",
    ...detection.project.flatMap(formatResult),
    "",
    "Providers",
    ...detection.providers.flatMap(formatResult),
    "",
    "Production checks",
    "Not configured yet",
  ].join("\n");
}

function formatResult(result: DetectionResult): string[] {
  if (result.status === "detected") {
    const lines = [`+ ${result.label}`];
    if (result.evidence.length > 0) lines.push(`  Evidence: ${result.evidence.join(", ")}`);
    return lines;
  }
  const marker = result.status === "error" ? "!" : "-";
  return [`${marker} ${result.message ?? `${result.label} not detected.`}`];
}
