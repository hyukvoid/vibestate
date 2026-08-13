export interface RailwayIdentity { projectId: string; environmentId: string }
export interface RailwayLocalLink extends RailwayIdentity { serviceId?: string }
export interface RailwayService { id: string; name: string }
export interface RailwayDeployment { id: string; status: string; commitSha?: string }
export interface RailwayClient {
  getIdentity(): Promise<RailwayIdentity>;
  listServices(projectId: string): Promise<RailwayService[]>;
  listDeployments(projectId: string, environmentId: string, serviceId: string): Promise<RailwayDeployment[]>;
  listVariableNames(projectId: string, environmentId: string, serviceId: string): Promise<string[]>;
}
