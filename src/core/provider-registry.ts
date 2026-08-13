import type { ProjectDetection } from "./types.js";
import type { ProviderId } from "./provider-capabilities.js";
import type { DiagnosticResult } from "../diagnostics/types.js";
import { compareAuthUrls } from "../diagnostics/auth-url.js";
import {
  runSupabaseProductionDoctor,
  type SupabaseProductionReport,
} from "../providers/supabase/doctor.js";
import {
  runVercelProductionDoctor,
  type VercelProductionReport,
} from "../providers/vercel/doctor.js";
import {
  runRailwayProductionDoctor,
  type RailwayProductionReport,
} from "../providers/railway/doctor.js";

export interface ProviderExecutionResult {
  vercel: VercelProductionReport;
  railway: RailwayProductionReport | undefined;
  supabase: SupabaseProductionReport | undefined;
  crossProvider: DiagnosticResult[];
}

export async function runProviderRegistry(
  detection: ProjectDetection,
  environment: NodeJS.ProcessEnv,
): Promise<ProviderExecutionResult> {
  const vercelDetected = detected(detection, "vercel");
  const railwayDetected = detected(detection, "railway");
  const explicitSupabaseRef = environment.SUPABASE_PROJECT_REF?.trim();
  const supabaseDetected = detected(detection, "supabase") || Boolean(explicitSupabaseRef);

  const [vercel, railway, supabase] = await Promise.all([
    vercelDetected
      ? runVercelSafely(detection.rootPath, environment.VERCEL_TOKEN)
      : Promise.resolve(emptyVercelReport()),
    railwayDetected
      ? runRailwaySafely(detection.rootPath, environment.RAILWAY_TOKEN)
      : Promise.resolve(undefined),
    supabaseDetected
      ? runSupabaseSafely(
          detection.rootPath,
          explicitSupabaseRef,
          environment.SUPABASE_ACCESS_TOKEN,
        )
      : Promise.resolve(undefined),
  ]);

  return {
    vercel,
    railway,
    supabase,
    crossProvider:
      vercelDetected && supabaseDetected && supabase
        ? compareProvidersSafely(vercel, supabase)
        : [],
  };
}

async function runRailwaySafely(
  rootPath: string,
  token: string | undefined,
): Promise<RailwayProductionReport> {
  try {
    return await runRailwayProductionDoctor(rootPath, token);
  } catch {
    return { diagnostics: [unexpectedProviderFailure("railway")], environment: [] };
  }
}

function detected(detection: ProjectDetection, id: ProviderId): boolean {
  return detection.providers.some((provider) => provider.id === id && provider.status === "detected");
}

async function runVercelSafely(
  rootPath: string,
  token: string | undefined,
): Promise<VercelProductionReport> {
  try {
    return await runVercelProductionDoctor(rootPath, token);
  } catch {
    return {
      diagnostics: [unexpectedProviderFailure("vercel")],
      environment: [],
      context: { productionOrigins: [] },
    };
  }
}

async function runSupabaseSafely(
  rootPath: string,
  projectRef: string | undefined,
  token: string | undefined,
): Promise<SupabaseProductionReport> {
  try {
    return await runSupabaseProductionDoctor(rootPath, projectRef, token);
  } catch {
    return {
      diagnostics: [unexpectedProviderFailure("supabase")],
      database: [],
      auth: [],
      context: { siteUrl: undefined, redirectUrls: [] },
    };
  }
}

function compareProvidersSafely(
  vercel: VercelProductionReport,
  supabase: SupabaseProductionReport,
): DiagnosticResult[] {
  try {
    return compareAuthUrls({ vercel: vercel.context, supabase: supabase.context });
  } catch {
    return [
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

function unexpectedProviderFailure(provider: ProviderId): DiagnosticResult {
  return {
    id: `${provider}-production-unexpected`,
    checkId:
      provider === "vercel"
        ? "vercel-project-connection"
        : provider === "railway"
          ? "railway-project-connection"
          : "supabase-production-doctor",
    provider,
    section: "production",
    status: "error",
    reason: "provider_unavailable",
    title: `${provider === "vercel" ? "Vercel" : provider === "railway" ? "Railway" : "Supabase"} Production checks could not be completed.`,
    message: "Other provider and local results are still available.",
  };
}

function emptyVercelReport(): VercelProductionReport {
  return { diagnostics: [], environment: [], context: { productionOrigins: [] } };
}
