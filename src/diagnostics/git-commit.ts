import type { DiagnosticResult } from "./types.js";

export type AncestryChecker = (
  rootPath: string,
  possibleAncestor: string,
  commit: string,
) => Promise<boolean | undefined>;

export async function compareGitCommits(
  rootPath: string,
  localCommit: string,
  productionCommit: string,
  isAncestor: AncestryChecker,
): Promise<DiagnosticResult> {
  const evidence = [
    `Local HEAD: ${shortSha(localCommit)}`,
    `Production: ${shortSha(productionCommit)}`,
  ];

  if (localCommit === productionCommit) {
    return {
      id: "vercel-production-commit",
      provider: "vercel",
      section: "production",
      status: "pass",
      title: "Production matches your local Git commit.",
      evidence,
    };
  }

  const productionIsAncestor = await isAncestor(rootPath, productionCommit, localCommit);
  if (productionIsAncestor === true) {
    return {
      id: "vercel-production-commit",
      provider: "vercel",
      section: "production",
      status: "warning",
      title: "Production is behind your local repository.",
      message: "The Production commit is an ancestor of your local Git HEAD.",
      evidence,
      problem: true,
    };
  }

  return {
    id: "vercel-production-commit",
    provider: "vercel",
    section: "production",
    status: "warning",
    title: "Production is running a different Git commit.",
    message: "The commits differ, but VibeState could not confirm that Production is behind. Review required.",
    evidence,
    problem: true,
  };
}

function shortSha(sha: string): string {
  return sha.slice(0, 7);
}
