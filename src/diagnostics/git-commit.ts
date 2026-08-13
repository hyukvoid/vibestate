import { issueVerification, type DiagnosticResult } from "./types.js";

export type AncestryChecker = (
  rootPath: string,
  possibleAncestor: string,
  commit: string,
) => Promise<boolean | undefined>;

const CHECK_ID = "vercel-production-commit" as const;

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
      id: "vercel-production-commit-match",
      checkId: CHECK_ID,
      provider: "vercel",
      section: "production",
      status: "pass",
      title: "Production matches your local Git commit.",
      evidence,
    };
  }

  const productionIsAncestor = await isAncestor(rootPath, productionCommit, localCommit);
  const relationship =
    productionIsAncestor === true
      ? "production_ancestor_of_local" as const
      : "different_unconfirmed" as const;
  const behind = relationship === "production_ancestor_of_local";

  return {
    id: "vercel-production-commit-different",
    checkId: CHECK_ID,
    provider: "vercel",
    section: "production",
    status: "warning",
    severity: "warning",
    confidence: behind ? "high" : "medium",
    title: behind
      ? "Vercel Production is running an older Git commit."
      : "Vercel Production is running a different Git commit.",
    explanation: behind
      ? "The Production commit is an ancestor of local HEAD. Changes in the local repository may not be deployed."
      : "The commits differ, but VibeState could not determine which commit should be deployed.",
    message: behind
      ? "Local changes may not be present in Production."
      : "The commit relationship could not be confirmed. Review required.",
    evidence,
    observed: { localCommit, productionCommit, relationship },
    recommendedAction: "review_production_commit_difference",
    requiresProductionWrite: true,
    verification: issueVerification("vercel-production-commit-different", CHECK_ID),
    problem: true,
  };
}

function shortSha(sha: string): string {
  return sha.slice(0, 7);
}
