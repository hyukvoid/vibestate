#!/usr/bin/env node

import { detectProject } from "./core/detect-project.js";
import { compareAuthUrls } from "./diagnostics/auth-url.js";
import type { DiagnosticResult } from "./diagnostics/types.js";
import {
  runSupabaseProductionDoctor,
  type SupabaseProductionReport,
} from "./providers/supabase/doctor.js";
import { runVercelProductionDoctor } from "./providers/vercel/doctor.js";
import { formatTerminalReport } from "./reporter/terminal.js";

export async function run(rootPath = process.cwd()): Promise<void> {
  const [detection, vercel] = await Promise.all([
    detectProject(rootPath),
    runVercelProductionDoctor(rootPath, process.env.VERCEL_TOKEN),
  ]);

  const supabaseDetected = detection.providers.some(
    (result) => result.id === "supabase" && result.status === "detected",
  );
  const explicitSupabaseRef = process.env.SUPABASE_PROJECT_REF;
  const shouldRunSupabase = supabaseDetected || Boolean(explicitSupabaseRef?.trim());
  let supabase: SupabaseProductionReport | undefined;
  if (shouldRunSupabase) {
    try {
      supabase = await runSupabaseProductionDoctor(
        rootPath,
        explicitSupabaseRef,
        process.env.SUPABASE_ACCESS_TOKEN,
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
          id: "supabase-auth-production-url",
          provider: "cross-provider",
          section: "auth",
          status: "skipped",
          title: "Auth URL comparison was skipped.",
          message: "Production URL information could not be compared.",
        },
      ];
    }
  }

  console.log(formatTerminalReport(detection, { vercel, supabase, crossProvider }));
}

function unexpectedSupabaseFailure(): SupabaseProductionReport {
  return {
    diagnostics: [
      {
        id: "supabase-production-unexpected",
        provider: "supabase",
        section: "production",
        status: "error",
        title: "Supabase Production checks could not be completed.",
        message: "Local and Vercel results are still available.",
      },
    ],
    database: [],
    auth: [],
    context: { siteUrl: undefined, redirectUrls: [] },
  };
}

run().catch(() => {
  console.error("VibeState could not inspect this project.");
  process.exitCode = 1;
});
