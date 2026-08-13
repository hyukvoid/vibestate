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
    "Production coverage",
    ...formatCoverage(report),
  ];

  if (report.providers.vercel.detected) {
    lines.push(
      "",
      "Vercel Production",
      ...productionReports.vercel.diagnostics.flatMap(formatDiagnostic),
    );
  }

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
  if (productionReports.railway) {
    lines.push(
      "",
      "Railway Production",
      ...productionReports.railway.diagnostics.flatMap(formatDiagnostic),
    );
    if (productionReports.railway.environment.length > 0) {
      lines.push(
        "",
        "Railway Environment",
        ...productionReports.railway.environment.flatMap(formatDiagnostic),
      );
    }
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

  const incompleteChecks = report.checks.filter(
    (check) => check.status === "skipped" || check.status === "failed",
  );
  if (incompleteChecks.length > 0) {
    lines.push(
      "",
      "Incomplete checks",
      ...incompleteChecks.map(
        (check) =>
          `? ${check.id}${check.reason === undefined ? "" : `: ${check.reason}`}`,
      ),
    );
  }

  if (report.issues.length > 0) {
    const count = report.issues.length;
    lines.push("", `${count} actionable Production ${count === 1 ? "issue" : "issues"} found.`);
  } else if (report.coverage.status === "local-only") {
    lines.push(
      "",
      "No supported Production provider was detected.",
      "VibeState currently supports Vercel, Railway, and Supabase.",
      "Local project checks completed. Production state was not verified.",
    );
  } else if (allRequiredChecksCompleted(report)) {
    lines.push("", "No Production state mismatches were found in the completed checks.");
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

function formatCoverage(report: VibeStateReport): string[] {
  if (report.coverage.status === "local-only") {
    return ["- No supported Production provider detected."];
  }
  const lines = report.coverage.providers.map((provider) => {
    const label = provider.id === "vercel" ? "Vercel" : provider.id === "railway" ? "Railway" : "Supabase";
    const state = provider.connected ? "connected" : "detected; checks incomplete";
    return `${provider.connected ? "+" : "?"} ${label}: ${state}`;
  });
  if (report.coverage.crossProviderCapabilities.length > 0) {
    lines.push("+ Cross-provider comparison available");
  }
  return lines;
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
