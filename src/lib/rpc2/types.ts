/* eslint-disable @typescript-eslint/no-explicit-any */
export interface JSONRPC2Request<T = any> {
  jsonrpc: "2.0";
  method: string;
  params?: T;
  id?: string | number | null;
}

export interface JSONRPC2SuccessResponse<T = any> {
  jsonrpc: "2.0";
  result: T;
  id: string | number | null;
}

export interface JSONRPC2Error {
  code: number;
  message: string;
  data?: any;
}

export interface JSONRPC2ErrorResponse {
  jsonrpc: "2.0";
  error: JSONRPC2Error;
  id: string | number | null;
}

export type JSONRPC2Response<T = any> = JSONRPC2SuccessResponse<T> | JSONRPC2ErrorResponse;
export type JSONRPC2BatchRequest = JSONRPC2Request[];
export type JSONRPC2BatchResponse = JSONRPC2Response[];
export const RPC2ConnectionState = {
  DISCONNECTED: "disconnected",
  CONNECTING: "connecting",
  CONNECTED: "connected",
  RECONNECTING: "reconnecting",
  ERROR: "error",
} as const;
export type RPC2ConnectionStateType = typeof RPC2ConnectionState[keyof typeof RPC2ConnectionState];
export interface RPC2ConnectionOptions {
  autoConnect?: boolean;
  autoReconnect?: boolean;
  reconnectInterval?: number;
  maxReconnectAttempts?: number;
  requestTimeout?: number;
  enableHeartbeat?: boolean;
  heartbeatInterval?: number;
  headers?: Record<string, string>;
}

export interface RPC2CallOptions {
  timeout?: number;
  notification?: boolean;
}

export interface RPC2EventListeners {
  onConnect?: () => void;
  onDisconnect?: () => void;
  onError?: (error: Error) => void;
  onReconnecting?: (attempt: number) => void;
  onMessage?: (data: any) => void;
}

export interface RPC2NodeData {
  uuid: string;
  name: string;
  cpu_name: string;
  virtualization: string;
  arch: string;
  cpu_cores: number;
  os: string;
  kernel_version: string;
  gpu_name: string;
  ipv4: string;
  ipv6: string;
  region: string;
  remark: string;
  mem_total: number;
  swap_total: number;
  disk_total: number;
  weight: number;
  price: number;
  billing_cycle: number;
  auto_renewal: boolean;
  currency: string;
  expired_at: string;
  group: string;
  tags: string;
  hidden: boolean;
  traffic_limit: number;
  traffic_limit_type: string;
  created_at: string;
  updated_at: string;
  public_remark?: string;
}

export interface RPC2PingStat {
  name: string;
  latest: number;
  avg: number;
  tail: number;
  loss: number;
  min: number;
  max: number;
}

export interface RPC2StatusRecord {
  client: string;
  time: string;
  cpu: number;
  gpu: number;
  ram: number;
  ram_total: number;
  swap: number;
  swap_total: number;
  load: number;
  load5?: number;
  load15?: number;
  temp: number;
  disk: number;
  disk_total: number;
  net_in: number;
  net_out: number;
  net_total_up: number;
  net_total_down: number;
  process: number;
  connections: number;
  connections_udp: number;
  uptime?: number;
  message?: string;
}

export interface RPC2NodeStatus extends RPC2StatusRecord {
  load5: number;
  load15: number;
  online: boolean;
  ping?: Record<string, RPC2PingStat>;
}

export interface RPC2PingRecord {
  task_id: number;
  time: string;
  value: number;
  client: string;
}

export interface RPC2PingTask {
  id: number;
  name: string;
  interval: number;
  loss: number;
  type?: string;
  avg?: number;
  latest?: number;
  max?: number;
  min?: number;
  p50?: number;
  p99?: number;
  p99_p50_ratio?: number;
  total?: number;
}

export interface RPC2BasicInfo {
  client: string;
  loss: number;
  min: number;
  max: number;
}
