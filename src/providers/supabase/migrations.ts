import { readdir } from "node:fs/promises";
import path from "node:path";

import type {
  LocalSupabaseMigration,
  LocalSupabaseMigrations,
} from "./types.js";

const MIGRATION_FILE_PATTERN = /^([0-9]+)_(.+)\.sql$/;

export async function readLocalSupabaseMigrations(
  rootPath: string,
): Promise<LocalSupabaseMigrations> {
  let entries;
  try {
    entries = await readdir(path.join(rootPath, "supabase", "migrations"), {
      withFileTypes: true,
    });
  } catch (error) {
    if (isNodeError(error) && error.code === "ENOENT") {
      return { migrations: [], invalidFileNames: [] };
    }
    throw error;
  }

  const migrations: LocalSupabaseMigration[] = [];
  const invalidFileNames: string[] = [];

  for (const entry of entries) {
    if (!entry.isFile() || !entry.name.endsWith(".sql")) continue;

    const match = MIGRATION_FILE_PATTERN.exec(entry.name);
    if (!match) {
      invalidFileNames.push(entry.name);
      continue;
    }

    const version = match[1];
    const name = match[2];
    if (version === undefined || name === undefined) {
      invalidFileNames.push(entry.name);
      continue;
    }

    migrations.push({ version, name, fileName: entry.name });
  }

  migrations.sort(
    (left, right) =>
      compareText(left.version, right.version) || compareText(left.fileName, right.fileName),
  );
  invalidFileNames.sort(compareText);

  return { migrations, invalidFileNames };
}

function compareText(left: string, right: string): number {
  if (left < right) return -1;
  if (left > right) return 1;
  return 0;
}

function isNodeError(error: unknown): error is NodeJS.ErrnoException {
  return error instanceof Error && "code" in error;
}
