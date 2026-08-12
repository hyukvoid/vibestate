import type { DetectionResult, ProjectDetection } from "../core/types.js";
import type { DiagnosticResult } from "../diagnostics/types.js";
import type { VercelProductionReport } from "../providers/vercel/doctor.js";

export function formatTerminalReport(
  detection: ProjectDetection,
  production?: VercelProductionReport,
): string {
  const lines = [
    "VibeState",
    "",
    `Project root: ${detection.rootPath}`,
    "",
    "Project",
    ...detection.project.flatMap(formatResult),
    "",
    "Providers",
    ...detection.providers.flatMap(formatResult),
  ];

  if (!production) {
    lines.push("", "Production checks", "Not configured yet");
  } else {
    lines.push("", "Vercel Production", ...production.diagnostics.flatMap(formatDiagnostic));
    if (production.environment.length > 0) {
      lines.push("", "Environment", ...production.environment.flatMap(formatDiagnostic));
    }
    const problemCount = [...production.diagnostics, ...production.environment].filter(
      (diagnostic) => diagnostic.problem,
    ).length;
    if (problemCount > 0) {
      lines.push("", `${problemCount} production ${problemCount === 1 ? "problem" : "problems"} found`);
    }
  }
  return lines.join("\n");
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

function formatDiagnostic(diagnostic: DiagnosticResult): string[] {
  const marker =
    diagnostic.status === "pass" ? "+" : diagnostic.status === "skipped" ? "-" : "!";
  const lines = [`${marker} ${diagnostic.title}`];
  if (diagnostic.message) lines.push(`  ${diagnostic.message}`);
  for (const evidence of diagnostic.evidence ?? []) lines.push(`  ${evidence}`);
  if (diagnostic.fix) lines.push(`  ${diagnostic.fix}`);
  return lines;
}
