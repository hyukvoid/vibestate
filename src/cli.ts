#!/usr/bin/env node

import path from "node:path";
import { pathToFileURL } from "node:url";

import { parseCliArgs } from "./cli-options.js";
import { inspectVibeState } from "./core/inspect.js";
import { formatAgentReport } from "./reporter/agent.js";
import { formatJsonReport } from "./reporter/json.js";
import { renderHumanReport } from "./reporter/terminal.js";
import {
  installVibeStateSkill,
  SKILL_ALREADY_INSTALLED_MESSAGE,
  type SkillInstallTarget,
} from "./skill/installer.js";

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
  let options;
  try {
    options = parseCliArgs(args);
  } catch (error) {
    const heading =
      args[0] === "skill"
        ? "VibeState skill command is invalid."
        : "VibeState could not inspect this project.";
    io.stderr(`${heading}\n${userFacingError(error)}\n`);
    return 1;
  }

  if (options.command === "skill_help") {
    io.stdout(`${skillInstallHelp()}\n`);
    return 0;
  }

  if (options.command === "skill_install") {
    try {
      const result = await installVibeStateSkill({
        projectRoot: rootPath,
        target: options.target,
        force: options.force,
      });
      io.stdout(
        `${result.status === "unchanged" ? SKILL_ALREADY_INSTALLED_MESSAGE : installedMessage(options.target)}\n`,
      );
      return 0;
    } catch (error) {
      io.stderr(`${userFacingError(error)}\n`);
      return 1;
    }
  }

  try {
    const report = await inspectVibeState(rootPath, environment);
    const output =
      options.mode === "json"
        ? formatJsonReport(report)
        : options.mode === "agent"
          ? formatAgentReport(report)
          : renderHumanReport(report);
    io.stdout(`${output}\n`);
    return 0;
  } catch {
    io.stderr("VibeState could not inspect this project.\n");
    return 1;
  }
}

function skillInstallHelp(): string {
  return [
    "Install the VibeState Agent Skill into the current project.",
    "",
    "Usage:",
    "  vibestate skill install --target codex|claude|all [--force]",
    "  vibestate skill install --help",
    "",
    "Targets:",
    "  codex   Install into .agents/skills/vibestate",
    "  claude  Install into .claude/skills/vibestate",
    "  all     Install into both project-scoped locations",
  ].join("\n");
}

function installedMessage(target: SkillInstallTarget): string {
  if (target === "all") return "VibeState skill installed for Codex and Claude.";
  return `VibeState skill installed for ${target === "codex" ? "Codex" : "Claude"}.`;
}

function userFacingError(error: unknown): string {
  return error instanceof Error ? error.message : "VibeState skill installation failed.";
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
