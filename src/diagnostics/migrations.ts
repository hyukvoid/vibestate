import type { DiagnosticResult } from "./types.js";

export interface LocalMigration {
  version: string;
  name: string;
  fileName: string;
}

export interface RemoteMigration {
  version: string;
  name: string;
}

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
      id: "supabase-migrations-match",
      provider: "supabase",
      section: "database",
      status: "pass",
      title:
        invalidFileNames.length === 0
          ? "Local migrations match Supabase Production."
          : "All understood migration versions match Supabase Production.",
    });
    return diagnostics;
  }

  diagnostics.push(...localOnly.map(localOnlyDiagnostic));
  diagnostics.push(...remoteOnly.map(remoteOnlyDiagnostic));
  return diagnostics;
}

export function diagnoseInvalidMigrationFilenames(
  invalidFileNames: readonly string[],
): DiagnosticResult[] {
  return uniqueSorted(invalidFileNames).map(invalidFilenameDiagnostic);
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

function invalidFilenameDiagnostic(fileName: string): DiagnosticResult {
  return {
    id: `supabase-migration-invalid-${idPart(fileName)}`,
    provider: "supabase",
    section: "database",
    status: "warning",
    title: `Migration filename could not be understood: ${fileName}`,
    message: "This file was skipped, but other migrations were still compared.",
    fix: "Rename the file so it starts with a migration version, followed by an underscore and a name.",
  };
}

function localOnlyDiagnostic(migration: LocalMigration): DiagnosticResult {
  return {
    id: `supabase-migration-local-only-${idPart(migration.version)}`,
    provider: "supabase",
    section: "database",
    status: "warning",
    title: `Migration ${migrationLabel(migration)} has not been applied to Supabase Production.`,
    message:
      "Your repository contains this migration, but Production has not applied it. Your application may expect a database schema that is not available in Production yet.",
    evidence: [`Local file: ${migration.fileName}`],
    fix: "Review the migration and apply it through your normal deployment process when ready.",
    problem: true,
  };
}

function remoteOnlyDiagnostic(migration: RemoteMigration): DiagnosticResult {
  return {
    id: `supabase-migration-remote-only-${idPart(migration.version)}`,
    provider: "supabase",
    section: "database",
    status: "warning",
    title: `Supabase Production contains migration ${migrationLabel(migration)} that is not in this repository.`,
    message: "Your local migration history may be out of sync. Review required.",
    evidence: [`Production migration version: ${migration.version}`],
    fix: "Review the Production migration history before applying more migrations.",
    problem: true,
  };
}

function migrationLabel(migration: { version: string; name: string }): string {
  return migration.name.length > 0 ? `${migration.version}_${migration.name}` : migration.version;
}

function compareVersion(
  left: { version: string },
  right: { version: string },
): number {
  return left.version.localeCompare(right.version);
}

function uniqueSorted(values: readonly string[]): string[] {
  return [...new Set(values)].sort((left, right) => left.localeCompare(right));
}

function idPart(value: string): string {
  const normalized = value.replace(/[^a-zA-Z0-9_-]+/g, "-").replace(/^-+|-+$/g, "");
  return normalized || "unknown";
}
