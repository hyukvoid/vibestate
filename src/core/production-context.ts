export interface VercelProductionContext {
  productionOrigins: string[];
  primaryOrigin?: string;
  aliases?: string[];
}

export interface SupabaseProductionContext {
  siteUrl: string | undefined;
  redirectUrls: string[];
}

export interface ProductionContext {
  vercel: VercelProductionContext | undefined;
  supabase: SupabaseProductionContext | undefined;
}
