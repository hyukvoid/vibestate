export type DiagnosticStatus = "pass" | "warning" | "error" | "skipped";

export interface DiagnosticResult {
  id: string;
  provider: "vercel";
  section: "production" | "environment";
  status: DiagnosticStatus;
  title: string;
  message?: string;
  evidence?: string[];
  fix?: string;
  problem?: boolean;
}
