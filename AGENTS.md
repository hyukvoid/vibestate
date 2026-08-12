# VibeState

## Product

VibeState is an open-source production state debugger for vibe-coded applications.

Its primary question is:

> Why does this application work locally but break in production?

VibeState compares the state expected by the repository with the actual state of external production services and reports actionable mismatches in simple language.

The initial target user is a developer building web applications with AI coding tools such as Codex, Claude Code, Cursor, or similar agents.

Users should not need deep DevOps knowledge to understand VibeState output.

## Initial Scope

v0.1 supports only:

* Node.js / TypeScript
* Next.js projects
* Vercel
* Supabase
* Git repositories

Do not add Stripe, Resend, Firebase, AWS, Railway, Cloudflare, or other providers unless explicitly requested.

## v0.1 Checks

The initial product should eventually support:

1. Detect required environment variables from the repository.
2. Compare required variables with Vercel Production environment variables.
3. Compare local Supabase migrations with remote migration state.
4. Detect obvious Supabase Auth URL / production domain mismatches.
5. Compare the local or main Git commit with the commit deployed to Vercel Production.
6. Detect obvious production domain mismatches.

These do not all need to be implemented in the first task.

## Product Principles

VibeState is not a generic security scanner.

Do not expand the project into:

* vulnerability scanning
* dependency vulnerability scanning
* AI slop detection
* code quality scoring
* generic legal compliance
* generic production-readiness scoring

The product is specifically about:

> expected application state vs actual production state

Prefer deterministic checks over AI-generated guesses.

Never claim that an issue definitely causes a production failure unless the evidence is sufficient.

Use language such as:

* mismatch detected
* likely cause
* review required
* production configuration differs

when certainty is limited.

## UX Principles

The CLI should be understandable by inexperienced developers.

Prefer:

`RESEND_API_KEY is used by your app but is missing from Vercel Production.`

over:

`Environment configuration drift detected.`

Each diagnostic should eventually answer:

* What is wrong?
* Where is it wrong?
* Why might it matter?
* How can the user fix it?

Keep terminal output concise.

Avoid decorative AI-style copy, excessive emoji, gradients, or marketing language.

## Architecture

Keep provider-specific logic isolated from the diagnostic engine.

The intended direction is:

* CLI
* project detection
* providers
* diagnostics
* terminal reporting

Provider integrations should eventually be independently extensible.

Do not introduce a monorepo until there is a concrete need.

Do not introduce a web dashboard in v0.1.

## Engineering

* TypeScript
* Node.js
* pnpm
* ESM
* strict TypeScript
* Vitest for tests
* minimal dependencies
* no unnecessary framework abstractions

Prefer official provider APIs or SDKs over shelling out to provider CLIs when practical.

Never print secret values to terminal output.

Never persist raw secrets.

Tests must not call a real production service unless explicitly designed as integration tests.

Use fixtures/mocks for normal automated tests.

## Git

Work in small logical commits.

Do not use `git add .`.

Stage only files belonging to the current logical change.

Do not push, publish npm packages, create releases, or modify remote production services unless explicitly requested.

Do not modify unrelated files.

## Validation

For normal changes, prefer:

* relevant tests
* typecheck

Do not add excessive tests.

Do not run a production deployment unless explicitly requested.

## Completion Report

At the end of each task report separately:

* files changed
* behavior implemented
* tests/typecheck
* git commit status
* push status
* production impact

A local code change is not the same as a Production change.
