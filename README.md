# VibeState

Production debugger for vibe-coded apps.

Find why your app works locally but breaks in production.

VibeState compares what a repository expects with the state of its production services. The Local Project Doctor identifies project and provider tooling from local files. Production Doctors add read-only comparisons with Vercel, Railway, and Supabase projects.

The workflow is **Find -> Explain -> Handoff -> Agent Fix -> Verify**:

1. Find a mismatch between repository expectations and Production state.
2. Explain what was observed and why it may matter.
3. Hand the verified facts and safety constraints to a coding agent.
4. Let the agent make the smallest authorized fix for the relevant issue.
5. Rerun VibeState to verify the relevant Production check completes and the issue disappears.

> AI agents make changes. VibeState verifies actual Production state.

## Local detection

- Node.js projects from `package.json`
- Next.js from package dependencies or Next.js config files
- Git work trees using Git itself
- Supabase from package dependencies and the local `supabase/` structure
- Vercel from package dependencies, `.vercel/`, or `vercel.json`
- Railway from `railway.toml`, `railway.json`, or recognized project-local link metadata

Next.js and Vercel are detected independently. A Next.js project is not assumed to use Vercel.

## Supported Production Providers

VibeState is not a Vercel + Supabase checker. It currently ships independent Production adapters for Vercel, Railway, and Supabase. VibeState Core is provider-capability based: using every provider is not required.

- **Vercel + Supabase:** provider-specific checks plus eligible cross-provider Auth origin comparison
- **Vercel only:** Vercel deployment, environment, commit, and origin checks
- **Railway + Supabase:** Railway deployment/environment/commit checks plus Supabase checks
- **Railway only:** Railway deployment, environment, and optional commit checks
- **Supabase only:** Supabase migration and Auth configuration checks
- **Other stack:** local diagnostics remain available; Production provider coverage is reported as unsupported, not broken

Reports separate actionable issues from diagnostic coverage. `complete` means checks for the detected supported providers completed, `partial` means some detected-provider checks were skipped or failed, and `local-only` means no supported Production provider was detected. An empty issue list never proves that all Production state is healthy.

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

## Railway Production diagnostics

Railway checks use the official GraphQL Public API with query operations only. Set a project-scoped token in the process environment:

```powershell
$env:RAILWAY_TOKEN = "<your Railway project token>"
pnpm vibestate
```

VibeState sends the token only through Railway's `Project-Access-Token` header and does not print, persist, or read it from Railway CLI credential storage. `railway.toml` and `railway.json` prove local Railway usage but do not prove project identity. When project-local link metadata is available, only allow-listed project, environment, and optional service IDs are read.

The Railway adapter confirms project-token identity, selects a service only when link evidence or an unambiguous single-service result exists, reads recent deployment status, compares repository environment-variable names with configured key names, and compares Git commits only when Railway returns reliable commit metadata. It never invokes the Railway CLI or GraphQL mutations. Variable values are discarded at the API-client boundary.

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

The additive JSON `coverage` field lists detected providers and their deterministic capabilities. Cross-provider capabilities appear only when both required providers are detected. Existing schema version `"1"`, checks, and stable issue shapes remain unchanged.

Provider-specific issue IDs keep their provider namespace (`vercel-...` or `supabase-...`). Cross-provider diagnostics retain `provider: "cross-provider"` rather than being assigned to one adapter. Vercel remains responsible for representative Production-origin selection, while Supabase remains responsible for migration-history semantics; Core consumes only their declared capabilities and diagnostics.

VibeState selects a custom or stable assigned Vercel alias as the primary Production origin. It does not promote a deployment-specific URL when no assigned alias proves that the deployment is serving Production traffic. Additional aliases may remain available as machine-readable context, while the human view uses one primary origin.

Agent Handoff does not call an AI API or act as an MCP server. It does not auto-fix code, edit credentials, deploy, run SQL, repair migration history, or write to Production. v0.5 adds the optional project-level Agent Skill described below; the `--agent` output remains the manual pasteable handoff interface.

## Agent Skill

VibeState can be installed as a project-level coding-agent skill for Codex and Claude Code. The canonical skill lives at `skills/vibestate/` and gives both agents the same workflow:

1. Find the Production mismatch by running VibeState.
2. Explain the verified evidence without treating it as the only possible cause.
3. Hand off the relevant stable issue and its safety constraints.
4. Make only the minimal, authorized fix.
5. Verify the result by rerunning VibeState and requiring both a completed check and disappearance of the stable issue ID.

An installed skill uses `vibestate --json` as its structured source of truth. For a person manually copying diagnostics into another agent, use `vibestate --agent` instead.

Install the skill into the current project:

```bash
vibestate skill install --target codex
vibestate skill install --target claude
vibestate skill install --target all
```

The targets are copied from the same canonical skill source:

- `codex` installs to `.agents/skills/vibestate/`. In Codex, select the installed `vibestate` skill, or invoke `$vibestate` where direct skill selection is supported.
- `claude` installs to `.claude/skills/vibestate/`. In Claude Code, invoke it with `/vibestate`.
- `all` installs both project copies.

The installer is intentionally conservative. Reinstalling identical content is a successful no-op. If a target `vibestate` skill differs, installation stops without overwriting it. To deliberately replace only that exact target directory, use an explicit target and `--force`:

```bash
vibestate skill install --target codex --force
```

`--force` does not modify sibling skills. The installer does not install home-directory skills, download packages, use the network, run an agent, access Production, change credentials, or perform Production writes. The skill itself also does not install VibeState or use network package execution automatically; if the executable is unavailable, it stops and asks the user to provide an installation method.

For example, given “Production login is broken. Find the cause and fix it,” an agent using the skill first runs VibeState, may identify `supabase-auth-localhost`, inspects only the relevant Auth configuration, and confirms authorization before any Production setting change. After an authorized minimal change, it reruns VibeState. It reports the issue as verified resolved only when `supabase-auth-production-origin` is `completed` and `supabase-auth-localhost` is absent; a skipped or failed check remains inconclusive.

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

Vercel checks require `.vercel/project.json` and `VERCEL_TOKEN`. Railway checks require local Railway evidence and a project-scoped `RAILWAY_TOKEN`; projects with multiple services also require recognized service-link evidence, otherwise service-specific checks are skipped as ambiguous. Supabase checks require a project ref and `SUPABASE_ACCESS_TOKEN`. Supabase currently documents migration-history access as limited to selected partner OAuth apps with the required migration-read permission, so a normal access token may return a permission diagnostic while project and Auth checks continue. VibeState does not work around that restriction with SQL or database queries.

VibeState reads provider metadata but does not verify whether environment configuration changes were included in an already-running deployment. Complex Supabase redirect wildcards are not interpreted. Cross-provider URL comparison is skipped unless an assigned Vercel Production alias and Supabase Auth Site URL can both be determined.

Secret values are never included in terminal, JSON, or agent output. Only allow-listed facts such as variable names, normalized origins, migration identifiers, and commit identifiers are reported. Tokens remain in memory for read-only provider API authentication and are never persisted by VibeState.

## Roadmap

- v0.1: Local project detection
- v0.2: Vercel Production diagnostics
- v0.3: Supabase Production and cross-provider diagnostics
- v0.4: Agent Handoff with human, JSON, and coding-agent views
- v0.5: Portable Agent Skill and project-level Codex/Claude installer
- v0.6: Provider capability registry and Production coverage model
- v0.7: Railway Production deployment, environment, and commit diagnostics

Future provider adapters may cover other deployment, database, backend, and authentication services. The roadmap does not promise a specific provider or release.
