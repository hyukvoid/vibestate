export type OutputMode = "human" | "json" | "agent";

export type SkillInstallTarget = "codex" | "claude" | "all";

export type CliOptions =
  | { command: "doctor"; mode: OutputMode }
  | { command: "skill_install"; target: SkillInstallTarget; force: boolean }
  | { command: "skill_help" };

export function parseCliArgs(args: readonly string[]): CliOptions {
  if (args.length === 0) return { command: "doctor", mode: "human" };
  if (args.length === 1 && args[0] === "--json") {
    return { command: "doctor", mode: "json" };
  }
  if (args.length === 1 && args[0] === "--agent") {
    return { command: "doctor", mode: "agent" };
  }
  if (args[0] !== "skill" || args[1] !== "install") {
    throw new Error("Unsupported command-line option.");
  }
  if (args.length === 3 && args[2] === "--help") return { command: "skill_help" };

  let target: SkillInstallTarget | undefined;
  let force = false;
  for (let index = 2; index < args.length; index += 1) {
    const argument = args[index];
    if (argument === "--target") {
      if (target || index + 1 >= args.length) {
        throw new Error("Provide one skill installation target.");
      }
      const value = args[index + 1];
      if (value !== "codex" && value !== "claude" && value !== "all") {
        throw new Error("Skill target must be codex, claude, or all.");
      }
      target = value;
      index += 1;
      continue;
    }
    if (argument === "--force" && !force) {
      force = true;
      continue;
    }
    throw new Error("Unsupported skill installation option.");
  }
  if (!target) throw new Error("Provide --target codex, claude, or all.");
  return { command: "skill_install", target, force };
}
