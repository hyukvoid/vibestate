export type DiagnosticStatus = "pass" | "warning" | "error" | "skipped";

export type DiagnosticProvider = "vercel" | "railway" | "supabase" | "cross-provider";
export type DiagnosticSection = "production" | "environment" | "database" | "auth";

export type CheckId =
  | "vercel-local-detection"
  | "vercel-project-connection"
  | "vercel-production-deployment"
  | "vercel-production-commit"
  | "vercel-production-environment"
  | "railway-local-detection"
  | "railway-project-connection"
  | "railway-project-identity"
  | "railway-service-selection"
  | "railway-production-deployment"
  | "railway-production-environment"
  | "railway-production-commit"
  | "supabase-local-detection"
  | "supabase-project-connection"
  | "supabase-local-migration-filenames"
  | "supabase-production-migrations"
  | "supabase-auth-config"
  | "supabase-auth-production-origin"
  | "supabase-production-doctor";

export type CheckReason =
  | "project_not_linked"
  | "project_link_invalid"
  | "authentication_missing"
  | "authentication_failed"
  | "access_denied"
  | "project_not_found"
  | "provider_unavailable"
  | "provider_not_detected"
  | "provider_context_unavailable"
  | "production_deployment_unavailable"
  | "deployment_commit_unavailable"
  | "local_git_head_unavailable"
  | "no_environment_variables_detected"
  | "local_inspection_failed"
  | "migration_history_unavailable"
  | "migration_filename_unrecognized"
  | "auth_config_unavailable"
  | "production_origin_unavailable"
  | "site_url_unavailable"
  | "comparison_unavailable"
  | "service_ambiguous"
  | "project_identity_mismatch"
  | "deployment_in_progress";

export type IssueSeverity = "info" | "warning" | "error";
export type IssueConfidence = "high" | "medium" | "low";

export type RecommendedAction =
  | "review_missing_vercel_production_deployment"
  | "review_production_commit_difference"
  | "configure_missing_vercel_environment_variable"
  | "review_and_apply_missing_migration"
  | "review_remote_only_migration"
  | "review_diverged_migration_history"
  | "configure_valid_supabase_site_url"
  | "align_supabase_site_url_with_production"
  | "configure_missing_railway_environment_variable"
  | "review_failed_railway_deployment"
  | "review_railway_commit_difference"
  | "review_railway_project_token_mismatch";

export interface IssueVerification {
  type: "rerun_vibestate";
  expectedIssueToDisappear: IssueId;
  requiredCheckId: CheckId;
  requiredCheckStatus: "completed";
}

export interface IssueObservedById {
  "vercel-production-deployment-missing": {
    readyProductionDeploymentFound: false;
    target: "production";
  };
  "vercel-production-commit-different": {
    localCommit: string;
    productionCommit: string;
    relationship: "production_ancestor_of_local" | "different_unconfirmed";
  };
  "vercel-env-missing": {
    missingEnvironmentVariables: Array<{
      environmentVariable: string;
      usedByRepository: true;
      configuredForProduction: false;
    }>;
  };
  "supabase-migration-local-only": {
    localMigrations: Array<{
      version: string;
      file: string;
      remotePresent: false;
    }>;
  };
  "supabase-migration-remote-only": {
    remoteMigrations: Array<{
      version: string;
      name: string;
      localPresent: false;
    }>;
  };
  "supabase-migration-history-diverged": {
    localOnlyMigrations: Array<{
      version: string;
      file: string;
      remotePresent: false;
    }>;
    remoteOnlyMigrations: Array<{
      version: string;
      name: string;
      localPresent: false;
    }>;
  };
  "supabase-auth-site-url-invalid": {
    supabaseSiteUrlPresent: true;
    parseableHttpOrigin: false;
  };
  "supabase-auth-localhost": {
    vercelProductionOrigin: string;
    supabaseSiteUrl: string;
  };
  "supabase-auth-production-origin-mismatch": {
    vercelProductionOrigin: string;
    supabaseSiteUrl: string;
    productionOriginInRedirectAllowList: boolean;
  };
  "railway-project-token-mismatch": {
    localProjectId: string;
    tokenProjectId: string;
    localEnvironmentId: string;
    tokenEnvironmentId: string;
  };
  "railway-production-deployment-failed": {
    deploymentId: string;
    status: string;
  };
  "railway-env-missing": {
    missingEnvironmentVariables: Array<{
      environmentVariable: string;
      usedByRepository: true;
      configuredForProduction: false;
    }>;
  };
  "railway-production-commit-different": {
    localCommit: string;
    productionCommit: string;
    relationship: "production_ancestor_of_local" | "different_unconfirmed";
  };
}

export type IssueId = keyof IssueObservedById;

export interface DiagnosticBase {
  id: string;
  checkId: CheckId;
  provider: DiagnosticProvider;
  section: DiagnosticSection;
  status: DiagnosticStatus;
  title: string;
  message?: string;
  evidence?: string[];
  fix?: string;
}

export interface NonIssueDiagnostic extends DiagnosticBase {
  problem?: false;
  reason?: CheckReason;
}

export type IssueDiagnostic = {
  [Id in IssueId]: DiagnosticBase & {
    id: Id;
    problem: true;
    severity: IssueSeverity;
    confidence: IssueConfidence;
    explanation: string;
    observed: IssueObservedById[Id];
    recommendedAction: RecommendedAction;
    requiresProductionWrite: boolean;
    verification: IssueVerification & {
      expectedIssueToDisappear: Id;
    };
  };
}[IssueId];

export type DiagnosticResult = NonIssueDiagnostic | IssueDiagnostic;

export function issueVerification<Id extends IssueId>(
  id: Id,
  requiredCheckId: CheckId,
): IssueVerification & { expectedIssueToDisappear: Id } {
  return {
    type: "rerun_vibestate",
    expectedIssueToDisappear: id,
    requiredCheckId,
    requiredCheckStatus: "completed",
  };
}
