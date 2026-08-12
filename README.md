# VibeState

Production debugger for vibe-coded apps.

Find why your app works locally but breaks in production.

VibeState compares what a repository expects with the state of its production services. The Local Project Doctor identifies project and provider tooling from local files. The Vercel Production Doctor adds read-only comparisons with the linked Vercel project.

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

All Vercel requests are read-only. VibeState does not deploy, change project settings, or create, edit, or remove environment variables. It never reads `.env` values. Environment results describe project configuration and do not claim that a variable was included in an already-running deployment.

Supabase Production diagnostics are not supported yet.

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

The CLI inspects the current working directory. Development commands are:

```bash
pnpm test
pnpm typecheck
pnpm build
pnpm vibestate
```

## Current limits

Production checks require `.vercel/project.json` and `VERCEL_TOKEN`. VibeState reads Vercel project metadata but does not verify whether environment configuration changes were included in the current deployment. It does not connect to the Supabase Production API.

## Roadmap

- v0.1: Local project detection
- v0.2: Vercel Production diagnostics
- v0.3: Supabase production state
