# VibeState

Production debugger for vibe-coded apps.

Find why your app works locally but breaks in production.

VibeState compares what a repository expects with the state of its production services. The v0.1 Local Project Doctor is the first step: it identifies the project and provider tooling that can be verified from local files without reading secrets or contacting production.

## What v0.1 detects

- Node.js projects from `package.json`
- Next.js from package dependencies or Next.js config files
- Git work trees using Git itself
- Supabase from package dependencies and the local `supabase/` structure
- Vercel from package dependencies, `.vercel/`, or `vercel.json`

Next.js and Vercel are detected independently. A Next.js project is not assumed to use Vercel.

## Run locally

Requires Node.js 20 or newer and pnpm.

```bash
pnpm install
pnpm dev
```

The CLI inspects the current working directory. Development commands are:

```bash
pnpm test
pnpm typecheck
pnpm build
pnpm vibestate
```

## Current limits

v0.1 uses deterministic local evidence only. It does not connect to Vercel or Supabase production APIs, compare production environment variables, deploy anything, or read `.env` values.

## Roadmap

- v0.1: Local project detection
- v0.2: Vercel production state
- v0.3: Supabase production state
