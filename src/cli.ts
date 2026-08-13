#!/usr/bin/env node

import path from "node:path";
import { pathToFileURL } from "node:url";

import { parseCliArgs } from "./cli-options.js";
import { inspectVibeState } from "./core/inspect.js";
import { formatAgentReport } from "./reporter/agent.js";
import { formatJsonReport } from "./reporter/json.js";
import { renderHumanReport } from "./reporter/terminal.js";

export interface CliIo {
  stdout: (value: string) => void;
  stderr: (value: string) => void;
}

const processIo: CliIo = {
  stdout: (value) => process.stdout.write(value),
  stderr: (value) => process.stderr.write(value),
};

export async function main(
  args: readonly string[] = process.argv.slice(2),
  rootPath = process.cwd(),
  environment: NodeJS.ProcessEnv = process.env,
  io: CliIo = processIo,
): Promise<number> {
  try {
    const { mode } = parseCliArgs(args);
    const report = await inspectVibeState(rootPath, environment);
    const output =
      mode === "json"
        ? formatJsonReport(report)
        : mode === "agent"
          ? formatAgentReport(report)
          : renderHumanReport(report);
    io.stdout(`${output}\n`);
    return 0;
  } catch {
    io.stderr("VibeState could not inspect this project.\n");
    return 1;
  }
}

function isDirectExecution(): boolean {
  const entry = process.argv[1];
  if (!entry) return false;
  return import.meta.url === pathToFileURL(path.resolve(entry)).href;
}

if (isDirectExecution()) {
  void main().then((exitCode) => {
    process.exitCode = exitCode;
  });
}
