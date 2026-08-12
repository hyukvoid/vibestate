import { execFile } from "node:child_process";
import { promisify } from "node:util";

import type { DetectionResult } from "../core/types.js";

const execFileAsync = promisify(execFile);

export type GitRunner = (rootPath: string) => Promise<string>;

const runGit: GitRunner = async (rootPath) => {
  const { stdout } = await execFileAsync("git", ["rev-parse", "--is-inside-work-tree"], {
    cwd: rootPath,
    windowsHide: true,
  });
  return stdout.trim();
};

export async function detectGit(rootPath: string, runner: GitRunner = runGit): Promise<DetectionResult> {
  try {
    const output = await runner(rootPath);
    if (output === "true") {
      return {
        id: "git",
        label: "Git",
        status: "detected",
        evidence: ["git rev-parse confirmed a work tree"],
      };
    }
    return notDetected();
  } catch (error) {
    if (isMissingCommand(error)) {
      return {
        id: "git",
        label: "Git",
        status: "error",
        evidence: [],
        message: "Git is not installed or could not be started.",
      };
    }
    return notDetected();
  }
}

function notDetected(): DetectionResult {
  return {
    id: "git",
    label: "Git",
    status: "not_detected",
    evidence: [],
    message: "Git repository not detected.",
  };
}

function isMissingCommand(error: unknown): boolean {
  return error instanceof Error && "code" in error && (error as NodeJS.ErrnoException).code === "ENOENT";
}
