#!/usr/bin/env node

import { detectProject } from "./core/detect-project.js";
import { runVercelProductionDoctor } from "./providers/vercel/doctor.js";
import { formatTerminalReport } from "./reporter/terminal.js";

export async function run(rootPath = process.cwd()): Promise<void> {
  const [detection, production] = await Promise.all([
    detectProject(rootPath),
    runVercelProductionDoctor(rootPath, process.env.VERCEL_TOKEN),
  ]);
  console.log(formatTerminalReport(detection, production));
}

run().catch(() => {
  console.error("VibeState could not inspect this project.");
  process.exitCode = 1;
});
