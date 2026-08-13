import type { ProductionContext, VercelProductionContext } from "../core/production-context.js";
import { issueVerification, type CheckReason, type DiagnosticResult } from "./types.js";

const CHECK_ID = "supabase-auth-production-origin" as const;

export function compareAuthUrls(context: ProductionContext): DiagnosticResult[] {
  if (!context.vercel || !context.supabase) {
    return [
      skippedDiagnostic(
        "Vercel or Supabase Production information is unavailable.",
        "provider_context_unavailable",
      ),
    ];
  }

  const productionOrigins = confirmedProductionOrigins(context.vercel);
  if (productionOrigins.length === 0) {
    return [
      skippedDiagnostic(
        "A confirmed Vercel Production origin could not be determined.",
        "production_origin_unavailable",
      ),
    ];
  }
  const primaryProductionOrigin = productionOrigins[0] as string;

  const siteUrl = context.supabase.siteUrl?.trim();
  if (!siteUrl) {
    return [
      skippedDiagnostic("The Supabase Auth Site URL is unavailable.", "site_url_unavailable"),
    ];
  }

  const normalizedSiteUrl = normalizeHttpOrigin(siteUrl);
  if (!normalizedSiteUrl) {
    return [
      {
        id: "supabase-auth-site-url-invalid",
        checkId: CHECK_ID,
        provider: "cross-provider",
        section: "auth",
        status: "error",
        severity: "error",
        confidence: "high",
        title: "Supabase Auth Site URL is not a valid web address.",
        explanation:
          "The configured Site URL could not be parsed as an HTTP or HTTPS origin, so login fallback destinations may not work as intended.",
        message: "The original value is intentionally hidden.",
        observed: {
          supabaseSiteUrlPresent: true,
          parseableHttpOrigin: false,
        },
        recommendedAction: "configure_valid_supabase_site_url",
        requiresProductionWrite: true,
        verification: issueVerification("supabase-auth-site-url-invalid", CHECK_ID),
        problem: true,
      },
    ];
  }

  if (productionOrigins.includes(normalizedSiteUrl.origin)) {
    return [
      {
        id: "supabase-auth-production-origin-match",
        checkId: CHECK_ID,
        provider: "cross-provider",
        section: "auth",
        status: "pass",
        title: "Supabase Auth Site URL matches an assigned Vercel Production origin.",
        evidence: [
          `Vercel Production: ${normalizedSiteUrl.origin}`,
          `Supabase Site URL: ${normalizedSiteUrl.origin}`,
        ],
      },
    ];
  }

  const siteOrigin = normalizedSiteUrl.origin;
  const evidence = [
    `Vercel Production: ${primaryProductionOrigin}`,
    `Supabase Site URL: ${siteOrigin}`,
  ];
  if (isLocalhost(normalizedSiteUrl.hostname)) {
    return [
      {
        id: "supabase-auth-localhost",
        checkId: CHECK_ID,
        provider: "cross-provider",
        section: "auth",
        status: "error",
        severity: "error",
        confidence: "high",
        title: "Supabase Auth still points to a local development address.",
        explanation:
          "Login emails or fallback redirects may send users to the local address instead of the live application.",
        message: "The live app and Supabase Auth Site URL use different origins.",
        evidence,
        observed: {
          vercelProductionOrigin: primaryProductionOrigin,
          supabaseSiteUrl: siteOrigin,
        },
        recommendedAction: "align_supabase_site_url_with_production",
        requiresProductionWrite: true,
        verification: issueVerification("supabase-auth-localhost", CHECK_ID),
        problem: true,
      },
    ];
  }

  const productionOriginInRedirectAllowList = hasProductionRedirect(
    context.supabase.redirectUrls,
    productionOrigins,
  );
  return [
    {
      id: "supabase-auth-production-origin-mismatch",
      checkId: CHECK_ID,
      provider: "cross-provider",
      section: "auth",
      status: "warning",
      severity: "warning",
      confidence: "high",
      title: "Supabase Auth Site URL differs from Vercel Production.",
      explanation: productionOriginInRedirectAllowList
        ? "The Production origin appears in the redirect allow list, but the Site URL may still be used as a fallback destination."
        : "Authentication emails or fallback redirects may use a different destination. Multiple domains can be intentional, so review is required.",
      message: productionOriginInRedirectAllowList
        ? "The assigned Production origin is present in the redirect allow list."
        : "No exact assigned Production origin was found in the redirect allow list.",
      evidence,
      observed: {
        vercelProductionOrigin: primaryProductionOrigin,
        supabaseSiteUrl: siteOrigin,
        productionOriginInRedirectAllowList,
      },
      recommendedAction: "align_supabase_site_url_with_production",
      requiresProductionWrite: true,
      verification: issueVerification("supabase-auth-production-origin-mismatch", CHECK_ID),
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

function confirmedProductionOrigins(context: VercelProductionContext): string[] {
  const values = context.primaryOrigin
    ? [
        context.primaryOrigin,
        ...(context.aliases ??
          context.productionOrigins.filter((origin) => origin !== context.primaryOrigin)),
      ]
    : context.productionOrigins;
  return unique(
    values
      .map(normalizeProductionOrigin)
      .filter((origin): origin is string => origin !== undefined),
  );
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

function hasProductionRedirect(
  redirectUrls: readonly string[],
  productionOrigins: readonly string[],
): boolean {
  for (const redirectUrl of redirectUrls) {
    if (hasWildcard(redirectUrl)) continue;
    const parsed = normalizeHttpOrigin(redirectUrl.trim());
    if (parsed && productionOrigins.includes(parsed.origin)) return true;
  }
  return false;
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

function skippedDiagnostic(message: string, reason: CheckReason): DiagnosticResult {
  return {
    id: "supabase-auth-production-origin-check",
    checkId: CHECK_ID,
    provider: "cross-provider",
    section: "auth",
    status: "skipped",
    reason,
    title: "Auth URL comparison was skipped.",
    message,
  };
}

function unique(values: readonly string[]): string[] {
  return [...new Set(values)];
}
