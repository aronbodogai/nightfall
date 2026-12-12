import type { Directory } from './directory';
import type { Room } from './room';

export interface Env {
  ROOMS: DurableObjectNamespace<Room>;
  DIRECTORY: DurableObjectNamespace<Directory>;
  ASSETS: Fetcher;
  PUBLIC_ORIGIN?: string;
  LOCAL_DEV?: string;
  MCP_DEV_LOGIN?: string;
  CF_ACCESS_TEAM_URL?: string;
  CF_ACCESS_AUD?: string;
}
