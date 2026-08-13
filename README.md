# VibeState

Production debugger for vibe-coded apps.

Find why your app works locally but breaks in production.

VibeState compares what a repository expects with the state of its production services. The Local Project Doctor identifies project and provider tooling from local files. Production Doctors add read-only comparisons with linked Vercel and Supabase projects.

The workflow is **Find -> Explain -> Handoff -> Verify**:

1. Find a mismatch between repository expectations and Production state.
2. Explain what was observed and why it may matter.
3. Hand the verified facts and safety constraints to a coding agent.
4. Rerun VibeState to verify the relevant Production check completes and the issue disappears.

> AI agents make changes. VibeState verifies actual Production state.

## Local detection

- Node.js projects from `package.json`
- Next.js from package dependencies or Next.js config files
- Git work trees using Git itself
- Supabase from package dependencies and the local `supabase/` structure
- Vercel from package dependencies, `.vercel/`, or `vercel.json`

Next.js and Vercel are detected independently. A Next.js project is not assumed to use Vercel.

## Vercel Production diagnostics

v0.2 supports:

- Vercel project linking from `.vercel/project.json`
- Latest Production deployment commit compared with local Git HEAD
- Environment variable names used in source compared with variables configured for Vercel Production

## Supabase Production diagnostics

v0.3 supports:

- Supabase project discovery from `SUPABASE_PROJECT_REF` or existing Supabase CLI link metadata
- Local migration filenames compared with Supabase Production migration history
- Local-only and Production-only migrations reported separately
- Supabase Auth Site URL and redirect allow-list metadata

## Cross-provider diagnostics

When both providers can be read, VibeState compares the Vercel Production origin with the Supabase Auth Site URL. For example, it can find when an app is deployed at `https://example.com` but Supabase Auth still points to `http://localhost:3000`.

All provider requests are read-only. VibeState does not deploy, run SQL, apply or repair migrations, change project settings, or create, edit, or remove environment variables. It never reads `.env` values. Environment results describe project configuration and do not claim that a variable was included in an already-running deployment.

## Agent Handoff

v0.4 adds three views over the same deterministic diagnostics:

```bash
npx vibestate
npx vibestate --json
npx vibestate --agent
```

- The default human view explains the issue and the safest next step.
- `--json` writes JSON only to standard output. Its machine contract uses `schemaVersion: "1"`, stable issue IDs, separate severity and confidence, safe observed facts, Production-write metadata, and rerun verification criteria.
- `--agent` creates deterministic, pasteable instructions for a coding agent. It includes only verified facts, asks the agent to inspect before changing anything, marks possible Production writes, and requires a VibeState rerun.

The JSON `checks` list distinguishes completed, skipped, failed, and not-applicable checks. A skipped or failed check is incomplete evidence, not a healthy Production result. An issue is verified as resolved only when its required check completes and its stable issue ID is absent.

VibeState selects a custom or stable assigned Vercel alias as the primary Production origin. It does not promote a deployment-specific URL when no assigned alias proves that the deployment is serving Production traffic. Additional aliases may remain available as machine-readable context, while the human view uses one primary origin.

Agent Handoff does not call an AI API and is not a Codex Skill or MCP server. It does not auto-fix code, edit credentials, deploy, run SQL, repair migration history, or write to Production.

## Run locally

Requires Node.js 20 or newer and pnpm.

```bash
pnpm install
pnpm dev
```

To enable Vercel Production checks for a linked project, provide a Vercel access token through the shell environment:

```bash
VERCEL_TOKEN=your_token pnpm dev
```

The token is kept in memory for API authentication and is not printed or stored by VibeState. VibeState does not read Vercel CLI credential files or run `vercel login` or `vercel link` automatically.

To enable Supabase Production checks, provide a Supabase Management API access token. Set the project ref explicitly or use a project already linked by the Supabase CLI:

```bash
SUPABASE_ACCESS_TOKEN=your_token SUPABASE_PROJECT_REF=your_project_ref pnpm dev
```

`SUPABASE_PROJECT_REF` is optional when `supabase/.temp/project-ref` already exists. The access token is used in memory only. VibeState does not read Supabase CLI credential files, run `supabase link`, execute database queries, or modify the remote project.

The CLI inspects the current working directory. Development commands are:

```bash
pnpm test
pnpm typecheck
pnpm build
pnpm vibestate
pnpm exec tsx src/cli.ts --json
pnpm exec tsx src/cli.ts --agent
```

## Current limits

Vercel checks require `.vercel/project.json` and `VERCEL_TOKEN`. Supabase checks require a project ref and `SUPABASE_ACCESS_TOKEN`. Supabase currently documents migration-history access as limited to selected partner OAuth apps with the required migration-read permission, so a normal access token may return a permission diagnostic while project and Auth checks continue. VibeState does not work around that restriction with SQL or database queries.

VibeState reads provider metadata but does not verify whether environment configuration changes were included in an already-running deployment. Complex Supabase redirect wildcards are not interpreted. Cross-provider URL comparison is skipped unless an assigned Vercel Production alias and Supabase Auth Site URL can both be determined.

Secret values are never included in terminal, JSON, or agent output. Only allow-listed facts such as variable names, normalized origins, migration identifiers, and commit identifiers are reported. Tokens remain in memory for read-only provider API authentication and are never persisted by VibeState.

## Roadmap

- v0.1: Local project detection
- v0.2: Vercel Production diagnostics
- v0.3: Supabase Production and cross-provider diagnostics
- v0.4: Agent Handoff with human, JSON, and coding-agent views
