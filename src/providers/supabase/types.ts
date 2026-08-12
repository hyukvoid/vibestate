export interface SupabaseProject {
  ref: string;
  name: string;
}

export interface SupabaseMigration {
  version: string;
  name: string;
}

export interface SupabaseAuthConfig {
  siteUrl: string | undefined;
  redirectAllowList: string[];
}

export interface SupabaseClient {
  getProject(projectRef: string): Promise<SupabaseProject>;
  listMigrations(projectRef: string): Promise<SupabaseMigration[]>;
  getAuthConfig(projectRef: string): Promise<SupabaseAuthConfig>;
}

export type SupabaseProjectRefSource = "environment" | "cli_link";

export type SupabaseProjectRefResult =
  | {
      status: "linked";
      ref: string;
      source: SupabaseProjectRefSource;
    }
  | { status: "not_linked" }
  | { status: "error" };

export interface LocalSupabaseMigration extends SupabaseMigration {
  fileName: string;
}

export interface LocalSupabaseMigrations {
  migrations: LocalSupabaseMigration[];
  invalidFileNames: string[];
}
