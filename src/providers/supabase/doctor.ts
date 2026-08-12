import type { SupabaseProductionContext } from "../../core/production-context.js";
import {
  compareMigrations,
  diagnoseInvalidMigrationFilenames,
} from "../../diagnostics/migrations.js";
import type { DiagnosticResult } from "../../diagnostics/types.js";
import { SupabaseApiClient, SupabaseApiError } from "./client.js";
import { readLocalSupabaseMigrations } from "./migrations.js";
import { discoverSupabaseProjectRef } from "./project-ref.js";
import type { SupabaseClient, SupabaseProjectRefSource } from "./types.js";

export interface SupabaseProductionReport {
  diagnostics: DiagnosticResult[];
  database: DiagnosticResult[];
  auth: DiagnosticResult[];
  context: SupabaseProductionContext;
}

export async function runSupabaseProductionDoctor(
  rootPath: string,
  explicitProjectRef: string | undefined,
  token: string | undefined,
  clientOverride?: SupabaseClient,
): Promise<SupabaseProductionReport> {
  const projectRefResult = await discoverSupabaseProjectRef(rootPath, explicitProjectRef);
  if (projectRefResult.status === "not_linked") return report(projectNotLinkedDiagnostic());
  if (projectRefResult.status === "error") return report(projectLinkErrorDiagnostic());

  const { ref: projectRef, source } = projectRefResult;
  if (!token && !clientOverride) return report(authenticationRequiredDiagnostic(projectRef, source));

  const client = clientOverride ?? new SupabaseApiClient(token as string);
  let projectName: string;
  try {
    const project = await client.getProject(projectRef);
    projectName = project.name;
  } catch (error) {
    return report(apiFailureDiagnostic("supabase-project-access", error, "production"));
  }

  const connected: DiagnosticResult = {
    id: "supabase-project-connected",
    provider: "supabase",
    section: "production",
    status: "pass",
    title: `Connected to Supabase project "${projectName}".`,
    evidence: [
      `Project ref: ${projectRef}`,
      `Project ref source: ${source === "environment" ? "SUPABASE_PROJECT_REF" : "Supabase CLI link"}`,
    ],
  };

  const [database, authResult] = await Promise.all([
    diagnoseMigrations(rootPath, client, projectRef),
    diagnoseAuth(client, projectRef),
  ]);

  return {
    diagnostics: [connected],
    database,
    auth: authResult.diagnostics,
    context: authResult.context,
  };
}

async function diagnoseMigrations(
  rootPath: string,
  client: SupabaseClient,
  projectRef: string,
): Promise<DiagnosticResult[]> {
  const [local, remote] = await Promise.allSettled([
    readLocalSupabaseMigrations(rootPath),
    client.listMigrations(projectRef),
  ]);

  const diagnostics: DiagnosticResult[] = [];
  if (local.status === "rejected") {
    diagnostics.push({
      id: "supabase-local-migrations",
      provider: "supabase",
      section: "database",
      status: "error",
      title: "Local Supabase migration filenames could not be inspected.",
    });
  }
  if (remote.status === "rejected") {
    diagnostics.push(
      apiFailureDiagnostic("supabase-production-migrations", remote.reason, "database"),
    );
    if (local.status === "fulfilled") {
      diagnostics.push(
        ...diagnoseInvalidMigrationFilenames(local.value.invalidFileNames),
      );
    }
  }
  if (local.status === "fulfilled" && remote.status === "fulfilled") {
    diagnostics.push(
      ...compareMigrations(local.value.migrations, remote.value, local.value.invalidFileNames),
    );
  }
  return diagnostics;
}

interface AuthDiagnosis {
  diagnostics: DiagnosticResult[];
  context: SupabaseProductionContext;
}

async function diagnoseAuth(
  client: SupabaseClient,
  projectRef: string,
): Promise<AuthDiagnosis> {
  try {
    const config = await client.getAuthConfig(projectRef);
    return {
      diagnostics: [],
      context: { siteUrl: config.siteUrl, redirectUrls: config.redirectAllowList },
    };
  } catch (error) {
    return {
      diagnostics: [apiFailureDiagnostic("supabase-auth-config", error, "auth")],
      context: emptyContext(),
    };
  }
}

function report(diagnostic: DiagnosticResult): SupabaseProductionReport {
  return {
    diagnostics: [diagnostic],
    database: [],
    auth: [],
    context: emptyContext(),
  };
}

function emptyContext(): SupabaseProductionContext {
  return { siteUrl: undefined, redirectUrls: [] };
}

function projectNotLinkedDiagnostic(): DiagnosticResult {
  return {
    id: "supabase-project-link",
    provider: "supabase",
    section: "production",
    status: "skipped",
    title: "Supabase Production project is not linked.",
    message: "VibeState found Supabase locally but could not determine the Production project ref.",
    fix: "Set SUPABASE_PROJECT_REF or link the project with the Supabase CLI.",
  };
}

function projectLinkErrorDiagnostic(): DiagnosticResult {
  return {
    id: "supabase-project-link",
    provider: "supabase",
    section: "production",
    status: "error",
    title: "Supabase project link metadata could not be read.",
    fix: "Set SUPABASE_PROJECT_REF or repair the existing Supabase CLI link.",
  };
}

function authenticationRequiredDiagnostic(
  projectRef: string,
  source: SupabaseProjectRefSource,
): DiagnosticResult {
  return {
    id: "supabase-authentication",
    provider: "supabase",
    section: "production",
    status: "skipped",
    title: "Supabase authentication is not configured.",
    evidence: [
      `Project ref: ${projectRef}`,
      `Project ref source: ${source === "environment" ? "SUPABASE_PROJECT_REF" : "Supabase CLI link"}`,
    ],
    fix: "Set SUPABASE_ACCESS_TOKEN to enable Production checks.",
  };
}

function apiFailureDiagnostic(
  id: string,
  error: unknown,
  section: DiagnosticResult["section"],
): DiagnosticResult {
  if (error instanceof SupabaseApiError) {
    if (error.kind === "authentication") {
      return {
        id,
        provider: "supabase",
        section,
        status: "error",
        title: "Supabase authentication failed.",
        fix: "Check SUPABASE_ACCESS_TOKEN.",
      };
    }
    if (error.kind === "access") {
      return {
        id,
        provider: "supabase",
        section,
        status: "error",
        title: "The current Supabase token cannot read this project configuration.",
        message:
          section === "database"
            ? "Migration history access may require additional Supabase Management API permissions."
            : "Review the token's project access and read permissions.",
      };
    }
    if (error.kind === "not_found") {
      return {
        id,
        provider: "supabase",
        section,
        status: "error",
        title: "The Supabase project could not be found.",
        fix: "Check SUPABASE_PROJECT_REF.",
      };
    }
    if (error.kind === "rate_limit") {
      return {
        id,
        provider: "supabase",
        section,
        status: "error",
        title: "Supabase API rate limit reached.",
        message: "Production checks were skipped.",
      };
    }
  }

  return {
    id,
    provider: "supabase",
    section,
    status: "error",
    title: "Supabase could not be reached.",
    message: "Production checks were skipped.",
  };
}
