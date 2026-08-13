export type DetectionStatus = "detected" | "not_detected" | "error";

export type DetectionId = "node" | "nextjs" | "git" | "supabase" | "vercel" | "railway";

export interface DetectionResult {
  id: DetectionId;
  label: string;
  status: DetectionStatus;
  evidence: string[];
  message?: string;
}

export interface ProjectDetection {
  rootPath: string;
  project: DetectionResult[];
  providers: DetectionResult[];
}

export type PackageJson = {
  dependencies?: Record<string, unknown>;
  devDependencies?: Record<string, unknown>;
};
