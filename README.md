# VibeState

![VibeState — Production state debugger](docs/assets/readme/vibestate-hero.png)

Production debugger for vibe-coded apps.

**Works locally. Broken in production?**

VibeState compares what your repository expects with the actual state of supported Production services. It reports deterministic, actionable mismatches without changing provider state.

[![Version](https://img.shields.io/badge/version-0.7.0-2563eb)](package.json)
[![License: MIT](https://img.shields.io/badge/license-MIT-16a34a)](LICENSE)

**Find → Explain → Handoff → Fix → Verify**

Vercel · Railway · Supabase

> AI agents make changes. VibeState verifies the actual Production state.

## See it in action

![VibeState CLI reporting a Railway Production mismatch](docs/assets/readme/vibestate-cli-demo.png)

Find the mismatch, hand verified evidence to an agent, then rerun VibeState to verify the actual Production state.

## Why VibeState?

Production failures often come from state that drifted outside the repository:

```text
Repository expects ENV          Production does not have ENV
Repository contains migration  Production history does not
Production uses a real domain  Auth still points to localhost
```

Provider dashboards expose individual provider state. VibeState checks whether those states agree with the repository and, where relevant, with each other.

Representative stable issues include:

- `railway-env-missing`
- `supabase-migration-local-only`
- `supabase-auth-localhost`

## Supported providers

| Provider | Current diagnostics |
| --- | --- |
| Vercel | Linked project, Production deployment, environment-variable names, deployed Git commit, confirmed Production origin |
| Railway | Project-token identity, environment and service selection, deployment status, environment-variable names, Git commit when available |
| Supabase | Linked project, local versus Production migration history, Auth Site URL and redirect metadata |

Vercel and Supabase can also participate in a cross-provider Production-origin versus Auth URL comparison. Using all supported providers is not required; each detected adapter runs independently.

## Quick start

VibeState is not published to npm yet. Run the current source with Node.js 20+ and pnpm:

```bash
git clone https://github.com/hyukvoid/vibestate.git
cd vibestate
pnpm install
pnpm build
pnpm vibestate
```

VibeState inspects the current working directory. To inspect another project with this checkout, run the built CLI from that project's root:

```bash
node /path/to/vibestate/dist/cli.js
```

Provider API checks use credentials supplied through the process environment. VibeState does not print or persist token values.

### CLI interfaces

```text
vibestate          Human-readable diagnostics
vibestate --json   Stable machine-readable report
vibestate --agent  Manual coding-agent handoff
```

From this repository, the equivalent development commands are:

```bash
pnpm vibestate
pnpm exec tsx src/cli.ts --json
pnpm exec tsx src/cli.ts --agent
```

## How it works

![VibeState architecture](docs/assets/readme/vibestate-architecture.png)

VibeState inspects repository evidence, then runs each detected provider adapter independently. Adapters emit a shared model of checks, issues, and coverage. The same deterministic report powers concise Human, JSON, and Agent views.

## Built for coding agents

| Interface | Use |
| --- | --- |
| Human | Run `vibestate` for concise diagnostics and next steps |
| Machine | Run `vibestate --json` for the stable `schemaVersion: "1"` contract |
| Manual handoff | Run `vibestate --agent` for deterministic, pasteable instructions |
| Installed flow | Install the VibeState Agent Skill into a project |

Install the canonical project-level Skill:

```bash
vibestate skill install --target codex
vibestate skill install --target claude
vibestate skill install --target all
```

- Codex: `.agents/skills/vibestate/`, invoked as `$vibestate` where direct Skill invocation is supported
- Claude Code: `.claude/skills/vibestate/`, invoked as `/vibestate`

Reinstalling identical content is a no-op. A different existing Skill is not overwritten unless an exact target is deliberately selected with `--force`.

The agent workflow stays consistent: **Find → Explain → Handoff → Fix → Verify**. VibeState supplies evidence and safety constraints; it does not authorize a Production write.

## Verification, not “fixed”

Agent saying “fixed” is not verification. VibeState considers one reported issue resolved only when:

```text
required check = completed
stable issue ID = absent
```

A local edit, successful command, empty issue list, skipped check, or failed check is not enough by itself.

## Safety

- Provider diagnostics are read-only.
- VibeState does not automatically deploy, change variables, or modify provider settings.
- VibeState does not automatically apply or repair migrations.
- Reports contain allow-listed evidence, never secret values.
- Tokens remain in memory and are not persisted by VibeState.
- An agent must obtain authorization before any Production write.

The CLI and Agent Skill have different roles: the CLI observes and reports; the Skill guides an agent through a minimal authorized fix and a VibeState rerun.

## Coverage

VibeState reports diagnostic coverage separately from issues:

- `complete` — applicable capabilities for detected supported providers completed.
- `partial` — one or more applicable checks were skipped or failed.
- `local-only` — no supported Production provider was detected.

`issues.length === 0` does not mean every Production state is healthy. Incomplete or unsupported checks remain unverified.

## Provider setup

### Vercel

Vercel checks require `.vercel/project.json` and `VERCEL_TOKEN`. VibeState compares environment-variable names without requesting decrypted values.

### Railway

Railway checks use the official GraphQL Public API with query operations only. They require local Railway evidence and a project-scoped `RAILWAY_TOKEN`. Multi-service projects need recognized local service-link evidence; otherwise service-specific checks are skipped as ambiguous. VibeState never reads Railway CLI credentials or invokes the Railway CLI.

### Supabase

Supabase checks require `SUPABASE_ACCESS_TOKEN` and either `SUPABASE_PROJECT_REF` or `supabase/.temp/project-ref`. Migration-history access is currently limited by Supabase to selected partner OAuth apps with the required permission; other checks continue when that endpoint is unavailable. VibeState never works around the restriction with SQL.

## Known limitations

- Deployment commit metadata may be unavailable.
- Provider coverage may be partial because of missing credentials, permissions, or context.
- Unsupported Production providers are not verified.
- VibeState does not prove or discover every possible Production failure.
- Environment-variable ownership is not yet partitioned when multiple deployment providers are detected.

## Roadmap

Completed:

- Vercel, Supabase, and Railway Production diagnostics
- Human, JSON, and Agent handoff views
- Portable Agent Skill for Codex and Claude Code
- Provider capability and Production coverage model

Future directions, without a release-date promise:

- Multi-provider environment ownership
- Additional provider adapters
- npm publication
- CI integration

## Development

```bash
pnpm install
pnpm test
pnpm typecheck
pnpm build
pnpm dev
```

Tests use fixtures and mocks; normal automated tests do not call real Production services.

## Contributing

Issues and focused pull requests are welcome. Keep provider logic isolated, preserve deterministic diagnostics, add only tests relevant to the change, and never include credentials or real secret values in fixtures.

## License

[MIT](LICENSE)
