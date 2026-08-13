import { detectProject } from "./detect-project.js";
import { buildVibeStateReport, type VibeStateReport } from "./report.js";
import { compareAuthUrls } from "../diagnostics/auth-url.js";
import type { DiagnosticResult } from "../diagnostics/types.js";
import {
  runSupabaseProductionDoctor,
  type SupabaseProductionReport,
} from "../providers/supabase/doctor.js";
import { runVercelProductionDoctor } from "../providers/vercel/doctor.js";

export async function inspectVibeState(
  rootPath: string,
  environment: NodeJS.ProcessEnv = process.env,
): Promise<VibeStateReport> {
  const [detection, vercel] = await Promise.all([
    detectProject(rootPath),
    runVercelProductionDoctor(rootPath, environment.VERCEL_TOKEN),
  ]);

  const supabaseDetected = detection.providers.some(
    (result) => result.id === "supabase" && result.status === "detected",
  );
  const explicitSupabaseRef = environment.SUPABASE_PROJECT_REF;
  const shouldRunSupabase = supabaseDetected || Boolean(explicitSupabaseRef?.trim());
  let supabase: SupabaseProductionReport | undefined;
  if (shouldRunSupabase) {
    try {
      supabase = await runSupabaseProductionDoctor(
        rootPath,
        explicitSupabaseRef,
        environment.SUPABASE_ACCESS_TOKEN,
      );
    } catch {
      supabase = unexpectedSupabaseFailure();
    }
  }

  let crossProvider: DiagnosticResult[] = [];
  if (supabase) {
    try {
      crossProvider = compareAuthUrls({ vercel: vercel.context, supabase: supabase.context });
    } catch {
      crossProvider = [
        {
          id: "supabase-auth-production-origin-check",
          checkId: "supabase-auth-production-origin",
          provider: "cross-provider",
          section: "auth",
          status: "skipped",
          reason: "comparison_unavailable",
          title: "Auth URL comparison was skipped.",
          message: "Production URL information could not be compared.",
        },
      ];
    }
  }

  return buildVibeStateReport(detection, { vercel, supabase, crossProvider });
}

function unexpectedSupabaseFailure(): SupabaseProductionReport {
  return {
    diagnostics: [
      {
        id: "supabase-production-unexpected",
        checkId: "supabase-production-doctor",
        provider: "supabase",
        section: "production",
        status: "error",
        reason: "provider_unavailable",
        title: "Supabase Production checks could not be completed.",
        message: "Local and Vercel results are still available.",
      },
    ],
    database: [],
    auth: [],
    context: { siteUrl: undefined, redirectUrls: [] },
  };
}
