import type { CheckId, DiagnosticProvider } from "../diagnostics/types.js";

export const SUPPORTED_PROVIDERS = ["vercel", "railway", "supabase"] as const;
export type ProviderId = (typeof SUPPORTED_PROVIDERS)[number];

export type ProviderCapabilityId =
  | "production-deployment"
  | "production-environment"
  | "production-commit"
  | "production-origin"
  | "production-migrations"
  | "auth-config"
  | "auth-site-url";

export type CrossProviderCapabilityId = "production-auth-origin-comparison";

export interface CapabilityDefinition {
  id: ProviderCapabilityId | CrossProviderCapabilityId;
  checkIds: readonly CheckId[];
}

export interface ProviderDefinition {
  id: ProviderId;
  label: string;
  capabilities: readonly CapabilityDefinition[];
}

export const PROVIDER_REGISTRY: readonly ProviderDefinition[] = [
  {
    id: "vercel",
    label: "Vercel",
    capabilities: [
      { id: "production-deployment", checkIds: ["vercel-production-deployment"] },
      { id: "production-environment", checkIds: ["vercel-production-environment"] },
      { id: "production-commit", checkIds: ["vercel-production-commit"] },
      { id: "production-origin", checkIds: ["vercel-production-deployment"] },
    ],
  },
  {
    id: "railway",
    label: "Railway",
    capabilities: [
      { id: "production-deployment", checkIds: ["railway-production-deployment"] },
      { id: "production-environment", checkIds: ["railway-production-environment"] },
      { id: "production-commit", checkIds: ["railway-production-commit"] },
    ],
  },
  {
    id: "supabase",
    label: "Supabase",
    capabilities: [
      { id: "production-migrations", checkIds: ["supabase-production-migrations"] },
      { id: "auth-config", checkIds: ["supabase-auth-config"] },
      { id: "auth-site-url", checkIds: ["supabase-auth-config"] },
    ],
  },
] as const;

export const CROSS_PROVIDER_CAPABILITIES: readonly CapabilityDefinition[] = [
  {
    id: "production-auth-origin-comparison",
    checkIds: ["supabase-auth-production-origin"],
  },
] as const;

export function capabilityOwner(checkId: CheckId): DiagnosticProvider | undefined {
  for (const provider of PROVIDER_REGISTRY) {
    if (provider.capabilities.some((capability) => capability.checkIds.includes(checkId))) {
      return provider.id;
    }
  }
  if (CROSS_PROVIDER_CAPABILITIES.some((capability) => capability.checkIds.includes(checkId))) {
    return "cross-provider";
  }
  return undefined;
}
