import { execFile } from "node:child_process";
import { promisify } from "node:util";

const execFileAsync = promisify(execFile);

export async function getGitHead(rootPath: string): Promise<string> {
  const { stdout } = await execFileAsync("git", ["rev-parse", "HEAD"], {
    cwd: rootPath,
    windowsHide: true,
  });
  return stdout.trim();
}

export async function isGitAncestor(
  rootPath: string,
  possibleAncestor: string,
  commit: string,
): Promise<boolean | undefined> {
  try {
    await execFileAsync("git", ["merge-base", "--is-ancestor", possibleAncestor, commit], {
      cwd: rootPath,
      windowsHide: true,
    });
    return true;
  } catch (error) {
    if (hasExitCode(error, 1)) return false;
    return undefined;
  }
}

function hasExitCode(error: unknown, code: number): boolean {
  return error instanceof Error && "code" in error && (error as { code?: unknown }).code === code;
}
