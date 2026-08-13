import {
  allRequiredChecksCompleted,
  buildVibeStateReport,
  type ProductionReports,
  type VibeStateReport,
} from "../core/report.js";
import type { DetectionResult, ProjectDetection } from "../core/types.js";
import type { DiagnosticResult } from "../diagnostics/types.js";

export type TerminalProductionReports = ProductionReports;

export function renderHumanReport(report: VibeStateReport): string {
  const { detection, productionReports } = report;
  const lines = [
    "VibeState",
    "",
    `Project root: ${singleLine(detection.rootPath)}`,
    "",
    "Project",
    ...detection.project.flatMap(formatResult),
    "",
    "Providers",
    ...detection.providers.flatMap(formatResult),
    "",
    "Vercel Production",
    ...productionReports.vercel.diagnostics.flatMap(formatDiagnostic),
  ];

  if (report.production.vercel.primaryOrigin) {
    lines.push("", `Vercel Production: ${report.production.vercel.primaryOrigin}`);
    if (report.production.vercel.aliases.length > 0) {
      lines.push(`Additional aliases: ${report.production.vercel.aliases.length}`);
    }
  }
  if (productionReports.vercel.environment.length > 0) {
    lines.push(
      "",
      "Environment",
      ...productionReports.vercel.environment.flatMap(formatDiagnostic),
    );
  }
  if (productionReports.supabase) {
    lines.push(
      "",
      "Supabase Production",
      ...productionReports.supabase.diagnostics.flatMap(formatDiagnostic),
    );
    if (productionReports.supabase.database.length > 0) {
      lines.push(
        "",
        "Database",
        ...productionReports.supabase.database.flatMap(formatDiagnostic),
      );
    }
    if (productionReports.supabase.auth.length > 0) {
      lines.push(
        "",
        "Auth",
        ...productionReports.supabase.auth.flatMap(formatDiagnostic),
      );
    }
  }
  if (productionReports.crossProvider.length > 0) {
    lines.push(
      "",
      "Cross-provider",
      ...productionReports.crossProvider.flatMap(formatDiagnostic),
    );
  }

  if (report.issues.length > 0) {
    const count = report.issues.length;
    lines.push("", `${count} actionable Production ${count === 1 ? "issue" : "issues"} found.`);
  } else if (allRequiredChecksCompleted(report)) {
    lines.push("", "VibeState found no actionable Production issues.");
  } else {
    const incompleteCount = report.checks.filter(
      (check) => check.status === "skipped" || check.status === "failed",
    ).length;
    lines.push(
      "",
      "No actionable issues were found in completed checks.",
      `${incompleteCount} Production ${incompleteCount === 1 ? "check was" : "checks were"} not completed.`,
    );
  }
  return lines.join("\n");
}

export function formatTerminalReport(
  detection: ProjectDetection,
  production?: TerminalProductionReports,
): string {
  if (production) return renderHumanReport(buildVibeStateReport(detection, production));

  return [
    "VibeState",
    "",
    `Project root: ${singleLine(detection.rootPath)}`,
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
    const lines = [`+ ${singleLine(result.label)}`];
    if (result.evidence.length > 0) {
      lines.push(`  Evidence: ${result.evidence.map(singleLine).join(", ")}`);
    }
    return lines;
  }
  const marker = result.status === "error" ? "!" : "-";
  return [`${marker} ${singleLine(result.message ?? `${result.label} not detected.`)}`];
}

function formatDiagnostic(diagnostic: DiagnosticResult): string[] {
  const marker =
    diagnostic.status === "pass" ? "+" : diagnostic.status === "skipped" ? "-" : "!";
  const lines = [`${marker} ${singleLine(diagnostic.title)}`];
  if (diagnostic.problem === true) {
    lines.push(`  ${singleLine(diagnostic.explanation)}`);
    for (const evidence of diagnostic.evidence ?? []) lines.push(`  ${singleLine(evidence)}`);
    lines.push("  Next: Give this issue to your coding agent with vibestate --agent.");
    return lines;
  }

  if (diagnostic.message) lines.push(`  ${singleLine(diagnostic.message)}`);
  for (const evidence of diagnostic.evidence ?? []) lines.push(`  ${singleLine(evidence)}`);
  if (diagnostic.fix) lines.push(`  ${singleLine(diagnostic.fix)}`);
  return lines;
}

function singleLine(value: string): string {
  return value.replace(/[\u0000-\u001f\u007f-\u009f]+/g, " ").trim().slice(0, 500);
}
