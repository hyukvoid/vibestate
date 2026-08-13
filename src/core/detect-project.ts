import path from "node:path";

import { detectGit } from "../detectors/git.js";
import { detectNextJs } from "../detectors/nextjs.js";
import { detectNode } from "../detectors/node.js";
import { detectSupabase } from "../detectors/supabase.js";
import { detectVercel } from "../detectors/vercel.js";
import { detectRailway } from "../detectors/railway.js";
import type { DetectionId, DetectionResult, ProjectDetection } from "./types.js";
import { PROVIDER_REGISTRY } from "./provider-capabilities.js";

type Detector = { id: DetectionId; label: string; run: (rootPath: string) => Promise<DetectionResult> };

const projectDetectors: Detector[] = [
  { id: "node", label: "Node.js", run: detectNode },
  { id: "nextjs", label: "Next.js", run: detectNextJs },
  { id: "git", label: "Git", run: detectGit },
];

const providerRuns = { vercel: detectVercel, railway: detectRailway, supabase: detectSupabase } as const;
const providerDetectors: Detector[] = PROVIDER_REGISTRY.map((provider) => ({
  id: provider.id,
  label: provider.label,
  run: providerRuns[provider.id],
}));

export async function detectProject(rootPath: string): Promise<ProjectDetection> {
  const resolvedRoot = path.resolve(rootPath);
  const [project, providers] = await Promise.all([
    runDetectors(projectDetectors, resolvedRoot),
    runDetectors(providerDetectors, resolvedRoot),
  ]);
  return { rootPath: resolvedRoot, project, providers };
}

async function runDetectors(detectors: Detector[], rootPath: string): Promise<DetectionResult[]> {
  const settled = await Promise.allSettled(detectors.map((detector) => detector.run(rootPath)));
  return settled.map((outcome, index) => {
    if (outcome.status === "fulfilled") return outcome.value;
    const detector = detectors[index];
    if (!detector) throw new Error("Detector result was not matched to a detector.");
    return {
      id: detector.id,
      label: detector.label,
      status: "error",
      evidence: [],
      message: `${detector.label} could not be inspected.`,
    };
  });
}
