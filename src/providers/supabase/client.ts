import type {
  SupabaseAuthConfig,
  SupabaseClient,
  SupabaseMigration,
  SupabaseProject,
} from "./types.js";

type FetchImplementation = (input: string | URL, init?: RequestInit) => Promise<Response>;

export type SupabaseApiErrorKind =
  | "authentication"
  | "access"
  | "not_found"
  | "rate_limit"
  | "unavailable";

export class SupabaseApiError extends Error {
  constructor(readonly kind: SupabaseApiErrorKind) {
    super(`Supabase API request failed: ${kind}`);
    this.name = "SupabaseApiError";
  }
}

export class SupabaseApiClient implements SupabaseClient {
  constructor(
    private readonly token: string,
    private readonly fetchImplementation: FetchImplementation = fetch,
  ) {}

  async getProject(projectRef: string): Promise<SupabaseProject> {
    return this.request(
      `/v1/projects/${encodeURIComponent(projectRef)}`,
      sanitizeProject,
    );
  }

  async listMigrations(projectRef: string): Promise<SupabaseMigration[]> {
    return this.request(
      `/v1/projects/${encodeURIComponent(projectRef)}/database/migrations`,
      sanitizeMigrations,
    );
  }

  async getAuthConfig(projectRef: string): Promise<SupabaseAuthConfig> {
    return this.request(
      `/v1/projects/${encodeURIComponent(projectRef)}/config/auth`,
      sanitizeAuthConfig,
    );
  }

  private async request<T>(pathname: string, sanitize: (value: unknown) => T): Promise<T> {
    const url = new URL(pathname, "https://api.supabase.com");

    let response: Response;
    try {
      response = await this.fetchImplementation(url, {
        method: "GET",
        headers: {
          Authorization: `Bearer ${this.token}`,
          Accept: "application/json",
        },
        signal: AbortSignal.timeout(10_000),
      });
    } catch {
      throw new SupabaseApiError("unavailable");
    }

    if (!response.ok) {
      throw new SupabaseApiError(kindForStatus(response.status));
    }

    try {
      const value: unknown = await response.json();
      return sanitize(value);
    } catch (error) {
      if (error instanceof SupabaseApiError) throw error;
      throw new SupabaseApiError("unavailable");
    }
  }
}

function sanitizeProject(value: unknown): SupabaseProject {
  if (!isRecord(value) || !isNonEmptyString(value.ref) || !isNonEmptyString(value.name)) {
    throw new SupabaseApiError("unavailable");
  }

  return {
    ref: value.ref.trim(),
    name: value.name.trim(),
  };
}

function sanitizeMigrations(value: unknown): SupabaseMigration[] {
  if (!Array.isArray(value)) throw new SupabaseApiError("unavailable");

  return value.map((migration) => {
    if (
      !isRecord(migration) ||
      !isNonEmptyString(migration.version) ||
      !isNonEmptyString(migration.name)
    ) {
      throw new SupabaseApiError("unavailable");
    }

    return {
      version: migration.version.trim(),
      name: migration.name.trim(),
    };
  });
}

function sanitizeAuthConfig(value: unknown): SupabaseAuthConfig {
  if (!isRecord(value)) throw new SupabaseApiError("unavailable");

  const siteUrl = cleanOptionalString(value.site_url);
  const redirectAllowList =
    typeof value.uri_allow_list === "string"
      ? value.uri_allow_list
          .split(",")
          .map((entry) => entry.trim())
          .filter((entry) => entry.length > 0)
      : [];

  return { siteUrl, redirectAllowList };
}

function cleanOptionalString(value: unknown): string | undefined {
  if (typeof value !== "string") return undefined;
  const cleaned = value.trim();
  return cleaned.length > 0 ? cleaned : undefined;
}

function kindForStatus(status: number): SupabaseApiErrorKind {
  if (status === 401) return "authentication";
  if (status === 403) return "access";
  if (status === 404) return "not_found";
  if (status === 429) return "rate_limit";
  return "unavailable";
}

function isRecord(value: unknown): value is Record<string, unknown> {
  return typeof value === "object" && value !== null && !Array.isArray(value);
}

function isNonEmptyString(value: unknown): value is string {
  return typeof value === "string" && value.trim().length > 0;
}
