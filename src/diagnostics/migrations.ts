import { issueVerification, type DiagnosticResult } from "./types.js";

export interface LocalMigration {
  version: string;
  name: string;
  fileName: string;
}

export interface RemoteMigration {
  version: string;
  name: string;
}

const CHECK_ID = "supabase-production-migrations" as const;

export function compareMigrations(
  localMigrations: readonly LocalMigration[],
  remoteMigrations: readonly RemoteMigration[],
  invalidFileNames: readonly string[] = [],
): DiagnosticResult[] {
  const diagnostics = diagnoseInvalidMigrationFilenames(invalidFileNames);
  const localByVersion = migrationsByVersion(localMigrations);
  const remoteByVersion = migrationsByVersion(remoteMigrations);
  const localOnly = [...localByVersion.values()]
    .filter((migration) => !remoteByVersion.has(migration.version))
    .sort(compareVersion);
  const remoteOnly = [...remoteByVersion.values()]
    .filter((migration) => !localByVersion.has(migration.version))
    .sort(compareVersion);

  if (localOnly.length === 0 && remoteOnly.length === 0) {
    diagnostics.push({
      id: "supabase-production-migrations-match",
      checkId: CHECK_ID,
      provider: "supabase",
      section: "database",
      status: "pass",
      title:
        invalidFileNames.length === 0
          ? "Local migration versions match Supabase Production history."
          : "All understood migration versions match Supabase Production history.",
    });
    return diagnostics;
  }

  if (localOnly.length > 0 && remoteOnly.length > 0) {
    diagnostics.push(divergedDiagnostic(localOnly, remoteOnly));
  } else if (localOnly.length > 0) {
    diagnostics.push(localOnlyDiagnostic(localOnly));
  } else {
    diagnostics.push(remoteOnlyDiagnostic(remoteOnly));
  }
  return diagnostics;
}

export function diagnoseInvalidMigrationFilenames(
  invalidFileNames: readonly string[],
): DiagnosticResult[] {
  const files = uniqueSorted(invalidFileNames);
  if (files.length === 0) {
    return [
      {
        id: "supabase-local-migration-filenames-valid",
        checkId: "supabase-local-migration-filenames",
        provider: "supabase",
        section: "database",
        status: "pass",
        title: "Local Supabase migration filenames were understood.",
      },
    ];
  }
  const count = files.length;
  return [
    {
      id: "supabase-migration-filenames-unrecognized",
      checkId: "supabase-local-migration-filenames",
      provider: "supabase",
      section: "database",
      status: "warning",
      reason: "migration_filename_unrecognized",
      title: `${count} local migration ${count === 1 ? "filename was" : "filenames were"} not understood.`,
      message: "These files were skipped, but understood migration versions were still compared.",
      evidence: files.map((file) => `Skipped local file: ${file}`),
      fix: "Use a migration version, an underscore, and a name in each SQL filename.",
    },
  ];
}

function migrationsByVersion<T extends { version: string }>(
  migrations: readonly T[],
): Map<string, T> {
  const result = new Map<string, T>();
  for (const migration of migrations) {
    if (!result.has(migration.version)) result.set(migration.version, migration);
  }
  return result;
}

function localOnlyDiagnostic(migrations: readonly LocalMigration[]): DiagnosticResult {
  const count = migrations.length;
  return {
    id: "supabase-migration-local-only",
    checkId: CHECK_ID,
    provider: "supabase",
    section: "database",
    status: "error",
    severity: "error",
    confidence: "high",
    title: `Supabase Production migration history is missing ${count} local ${count === 1 ? "migration" : "migrations"}.`,
    explanation:
      "Supabase's recorded Production migration history does not include these repository migrations. The app may expect their database changes.",
    message:
      "VibeState compared migration history entries only; it did not inspect SQL or verify the live schema.",
    evidence: migrations.map((migration) => `Local migration: ${migration.fileName}`),
    observed: {
      localMigrations: migrations.map((migration) => ({
        version: migration.version,
        file: migration.fileName,
        remotePresent: false,
      })),
    },
    recommendedAction: "review_and_apply_missing_migration",
    requiresProductionWrite: true,
    verification: issueVerification("supabase-migration-local-only", CHECK_ID),
    problem: true,
  };
}

function remoteOnlyDiagnostic(migrations: readonly RemoteMigration[]): DiagnosticResult {
  const count = migrations.length;
  return {
    id: "supabase-migration-remote-only",
    checkId: CHECK_ID,
    provider: "supabase",
    section: "database",
    status: "warning",
    severity: "warning",
    confidence: "high",
    title: `Supabase Production history has ${count} ${count === 1 ? "migration" : "migrations"} not found in this repository.`,
    explanation:
      "The current branch, repository, or linked Supabase project may be out of sync with Production migration history.",
    message: "Review the repository, branch, and linked project before applying another migration.",
    evidence: migrations.map((migration) => `Production migration: ${migrationLabel(migration)}`),
    observed: {
      remoteMigrations: migrations.map((migration) => ({
        version: migration.version,
        name: migration.name,
        localPresent: false,
      })),
    },
    recommendedAction: "review_remote_only_migration",
    requiresProductionWrite: false,
    verification: issueVerification("supabase-migration-remote-only", CHECK_ID),
    problem: true,
  };
}

function divergedDiagnostic(
  localMigrations: readonly LocalMigration[],
  remoteMigrations: readonly RemoteMigration[],
): DiagnosticResult {
  return {
    id: "supabase-migration-history-diverged",
    checkId: CHECK_ID,
    provider: "supabase",
    section: "database",
    status: "error",
    severity: "error",
    confidence: "high",
    title: "Local and Supabase Production migration histories differ in both directions.",
    explanation:
      "Some repository migration versions are absent from Production history, and some Production versions are absent from this repository.",
    message: "Review both histories before applying another migration.",
    evidence: [
      ...localMigrations.map((migration) => `Local only: ${migration.fileName}`),
      ...remoteMigrations.map((migration) => `Production only: ${migrationLabel(migration)}`),
    ],
    observed: {
      localOnlyMigrations: localMigrations.map((migration) => ({
        version: migration.version,
        file: migration.fileName,
        remotePresent: false,
      })),
      remoteOnlyMigrations: remoteMigrations.map((migration) => ({
        version: migration.version,
        name: migration.name,
        localPresent: false,
      })),
    },
    recommendedAction: "review_diverged_migration_history",
    requiresProductionWrite: true,
    verification: issueVerification("supabase-migration-history-diverged", CHECK_ID),
    problem: true,
  };
}

function migrationLabel(migration: { version: string; name: string }): string {
  return migration.name.length > 0 ? `${migration.version}_${migration.name}` : migration.version;
}

function compareVersion(left: { version: string }, right: { version: string }): number {
  return left.version.localeCompare(right.version);
}

function uniqueSorted(values: readonly string[]): string[] {
  return [...new Set(values)].sort((left, right) => left.localeCompare(right));
}
