export type OutputMode = "human" | "json" | "agent";

export function parseCliArgs(args: readonly string[]): { mode: OutputMode } {
  if (args.length === 0) return { mode: "human" };
  if (args.length !== 1) throw new Error("Choose only one output mode.");
  if (args[0] === "--json") return { mode: "json" };
  if (args[0] === "--agent") return { mode: "agent" };
  throw new Error("Unsupported command-line option.");
}
