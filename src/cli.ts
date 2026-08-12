#!/usr/bin/env node

import { detectProject } from "./core/detect-project.js";
import { formatTerminalReport } from "./reporter/terminal.js";

export async function run(rootPath = process.cwd()): Promise<void> {
  const detection = await detectProject(rootPath);
  console.log(formatTerminalReport(detection));
}

run().catch(() => {
  console.error("VibeState could not inspect this project.");
  process.exitCode = 1;
});
