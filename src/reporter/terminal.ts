import type { DetectionResult, ProjectDetection } from "../core/types.js";
import type { DiagnosticResult } from "../diagnostics/types.js";
import type { SupabaseProductionReport } from "../providers/supabase/doctor.js";
import type { VercelProductionReport } from "../providers/vercel/doctor.js";

export interface TerminalProductionReports {
  vercel: VercelProductionReport;
  supabase: SupabaseProductionReport | undefined;
  crossProvider: DiagnosticResult[];
}

export function formatTerminalReport(
  detection: ProjectDetection,
  production?: TerminalProductionReports,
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
    lines.push(
      "",
      "Vercel Production",
      ...production.vercel.diagnostics.flatMap(formatDiagnostic),
    );
    if (production.vercel.environment.length > 0) {
      lines.push(
        "",
        "Environment",
        ...production.vercel.environment.flatMap(formatDiagnostic),
      );
    }
    if (production.supabase) {
      lines.push(
        "",
        "Supabase Production",
        ...production.supabase.diagnostics.flatMap(formatDiagnostic),
      );
      if (production.supabase.database.length > 0) {
        lines.push(
          "",
          "Database",
          ...production.supabase.database.flatMap(formatDiagnostic),
        );
      }
      if (production.supabase.auth.length > 0) {
        lines.push("", "Auth", ...production.supabase.auth.flatMap(formatDiagnostic));
      }
    }
    if (production.crossProvider.length > 0) {
      lines.push(
        "",
        "Cross-provider",
        ...production.crossProvider.flatMap(formatDiagnostic),
      );
    }

    const allDiagnostics = [
      ...production.vercel.diagnostics,
      ...production.vercel.environment,
      ...(production.supabase?.diagnostics ?? []),
      ...(production.supabase?.database ?? []),
      ...(production.supabase?.auth ?? []),
      ...production.crossProvider,
    ];
    const problemCount = allDiagnostics.filter((diagnostic) => diagnostic.problem).length;
    if (problemCount > 0) {
      lines.push("", `${problemCount} production ${problemCount === 1 ? "problem" : "problems"} found`);
    } else if (
      allDiagnostics.length > 0 &&
      allDiagnostics.every((diagnostic) => diagnostic.status === "pass")
    ) {
      lines.push("", "No production problems found.");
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
