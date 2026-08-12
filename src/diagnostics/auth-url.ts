import type { ProductionContext } from "../core/production-context.js";
import type { DiagnosticResult } from "./types.js";

export function compareAuthUrls(context: ProductionContext): DiagnosticResult[] {
  if (!context.vercel || !context.supabase) {
    return [skippedDiagnostic("Vercel or Supabase Production information is unavailable.")];
  }

  const productionOrigins = unique(
    context.vercel.productionOrigins
      .map(normalizeProductionOrigin)
      .filter((origin): origin is string => origin !== undefined),
  );
  if (productionOrigins.length === 0) {
    return [skippedDiagnostic("A Vercel Production URL could not be determined.")];
  }

  const siteUrl = context.supabase.siteUrl?.trim();
  if (!siteUrl) {
    return [skippedDiagnostic("The Supabase Auth Site URL is unavailable.")];
  }

  const normalizedSiteUrl = normalizeHttpOrigin(siteUrl);
  if (!normalizedSiteUrl) {
    return [
      {
        id: "supabase-auth-production-url",
        provider: "cross-provider",
        section: "auth",
        status: "warning",
        title: "Supabase Auth Site URL could not be understood.",
        evidence: [`Supabase Site URL: ${siteUrl}`],
        fix: "Review the Supabase Auth URL Configuration.",
        problem: true,
      },
    ];
  }

  if (productionOrigins.includes(normalizedSiteUrl.origin)) {
    return [
      {
        id: "supabase-auth-production-url",
        provider: "cross-provider",
        section: "auth",
        status: "pass",
        title: "Supabase Auth Site URL matches Vercel Production.",
        evidence: [
          `Vercel Production: ${normalizedSiteUrl.origin}`,
          `Supabase Site URL: ${normalizedSiteUrl.origin}`,
        ],
      },
    ];
  }

  const evidence = [
    ...productionOrigins.map((origin) => `Vercel Production: ${origin}`),
    `Supabase Site URL: ${normalizedSiteUrl.origin}`,
  ];
  if (isLocalhost(normalizedSiteUrl.hostname)) {
    return [
      {
        id: "supabase-auth-production-url",
        provider: "cross-provider",
        section: "auth",
        status: "warning",
        title: "Supabase Auth still points to localhost.",
        message:
          "Authentication emails or redirects may send users to the local development address.",
        evidence,
        fix: "Review the Supabase Auth URL Configuration and set the Site URL to the Production address.",
        problem: true,
      },
    ];
  }

  const matchingRedirect = findProductionRedirect(
    context.supabase.redirectUrls,
    productionOrigins,
  );
  if (matchingRedirect) {
    return [
      {
        id: "supabase-auth-production-url",
        provider: "cross-provider",
        section: "auth",
        status: "warning",
        title:
          "Supabase Auth Site URL differs from Vercel Production, but the Production domain appears in the redirect allow list.",
        message: "The Site URL may still be used as a fallback destination. Review recommended.",
        evidence: [...evidence, `Supabase redirect URL: ${matchingRedirect}`],
        fix: "Review the Supabase Auth URL Configuration.",
        problem: true,
      },
    ];
  }

  return [
    {
      id: "supabase-auth-production-url",
      provider: "cross-provider",
      section: "auth",
      status: "warning",
      title: "Supabase Auth Site URL differs from Vercel Production.",
      message: "Authentication emails or redirects may use a different destination. Review required.",
      evidence,
      fix: "Review the Supabase Auth URL Configuration.",
      problem: true,
    },
  ];
}

export function normalizeProductionOrigin(value: string): string | undefined {
  const trimmed = value.trim();
  if (trimmed.length === 0) return undefined;

  if (/^[a-z][a-z\d+.-]*:\/\//i.test(trimmed) && !/^https?:\/\//i.test(trimmed)) {
    return undefined;
  }
  const withScheme = /^https?:/i.test(trimmed)
    ? trimmed
    : trimmed.startsWith("//")
      ? `https:${trimmed}`
      : `https://${trimmed}`;
  return normalizeHttpOrigin(withScheme)?.origin;
}

function normalizeHttpOrigin(value: string): URL | undefined {
  try {
    const parsed = new URL(value);
    if (parsed.protocol !== "http:" && parsed.protocol !== "https:") return undefined;
    return parsed;
  } catch {
    return undefined;
  }
}

function findProductionRedirect(
  redirectUrls: readonly string[],
  productionOrigins: readonly string[],
): string | undefined {
  for (const redirectUrl of redirectUrls) {
    if (hasWildcard(redirectUrl)) continue;
    const parsed = normalizeHttpOrigin(redirectUrl.trim());
    if (parsed && productionOrigins.includes(parsed.origin)) return redirectUrl;
  }
  return undefined;
}

function hasWildcard(value: string): boolean {
  return /[*?\[\]]/.test(value);
}

function isLocalhost(hostname: string): boolean {
  const normalized = hostname.toLowerCase().replace(/^\[|\]$/g, "");
  return (
    normalized === "localhost" ||
    normalized.endsWith(".localhost") ||
    normalized === "127.0.0.1" ||
    normalized === "::1"
  );
}

function skippedDiagnostic(message: string): DiagnosticResult {
  return {
    id: "supabase-auth-production-url",
    provider: "cross-provider",
    section: "auth",
    status: "skipped",
    title: "Auth URL comparison was skipped.",
    message,
  };
}

function unique(values: readonly string[]): string[] {
  return [...new Set(values)];
}
