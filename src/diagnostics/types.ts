export type DiagnosticStatus = "pass" | "warning" | "error" | "skipped";

export interface DiagnosticResult {
  id: string;
  provider: "vercel" | "supabase" | "cross-provider";
  section: "production" | "environment" | "database" | "auth";
  status: DiagnosticStatus;
  title: string;
  message?: string;
  evidence?: string[];
  fix?: string;
  problem?: boolean;
}
