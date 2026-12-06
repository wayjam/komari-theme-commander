import { rpc2Client } from '@/lib/rpc2';
import { offlineCache } from '@/lib/offlineCache';
import type {
  RPC2NodeData,
  RPC2NodeStatus,
  RPC2StatusRecord,
  RPC2PingRecord,
  RPC2BasicInfo,
  RPC2PingTask,
  RPC2PingStat,
} from '@/lib/rpc2';
import {
  normalizeLoadRecords,
  normalizeNodeEntries,
  normalizePingRecords,
  normalizeRpcTimestamp,
  splitReportedConnections,
} from '@/lib/komari-rpc-normalizers';

export interface NodeData extends Omit<
  RPC2NodeData,
  'kernel_version' | 'hidden' | 'auto_renewal' | 'traffic_limit' | 'traffic_limit_type' | 'ipv4' | 'ipv6' | 'remark'
> {
  kernel_version?: string;
  hidden?: boolean;
  auto_renewal?: boolean;
  traffic_limit?: number;
  traffic_limit_type?: string;
  ipv4?: string;
  ipv6?: string;
  remark?: string;
}

export interface MetricDefinition {
  name: string;
  description?: unknown;
  type?: string;
  unit?: string;
  retention_days: number;
  metadata?: Record<string, string>;
  created_at?: string;
  updated_at?: string;
}

function normalizeStringMetadata(value: unknown): Record<string, string> | undefined {
  if (!value || typeof value !== 'object' || Array.isArray(value)) return undefined;
  const metadata = Object.fromEntries(
    Object.entries(value).filter(([, entry]) => typeof entry === 'string'),
  );
  return Object.keys(metadata).length > 0 ? metadata : undefined;
}

export function normalizeMetricDefinitionsResponse(result: unknown): MetricDefinition[] {
  let rawDefinitions: unknown = result;
  if (result && typeof result === 'object' && !Array.isArray(result)) {
    const envelope = result as Record<string, unknown>;
    if (Array.isArray(envelope.definitions)) rawDefinitions = envelope.definitions;
    else if (Array.isArray(envelope.data)) rawDefinitions = envelope.data;
  }
  if (!Array.isArray(rawDefinitions)) return [];
  const unique = new Map<string, MetricDefinition>();
  for (const value of rawDefinitions) {
    if (!value || typeof value !== 'object' || Array.isArray(value)) continue;
    const raw = value as Record<string, unknown>;
    const name = typeof raw.name === 'string' ? raw.name.trim() : '';
    const retentionDays = Number(raw.retention_days);
    if (!name || !Number.isFinite(retentionDays) || retentionDays < 0 || unique.has(name)) continue;
    unique.set(name, {
      name,
      description: raw.description,
      type: typeof raw.type === 'string' ? raw.type : undefined,
      unit: typeof raw.unit === 'string' ? raw.unit : undefined,
      retention_days: retentionDays,
      metadata: normalizeStringMetadata(raw.metadata),
      created_at: typeof raw.created_at === 'string' ? raw.created_at : undefined,
      updated_at: typeof raw.updated_at === 'string' ? raw.updated_at : undefined,
    });
  }
  return Array.from(unique.values());
}

export interface UserInfo {
  logged_in: boolean;
  username: string;
  uuid: string;
  '2fa_enabled': boolean;
  sso_id: string;
  sso_type: string;
}

export type PingStat = RPC2PingStat;
export interface NodeStats {
  cpu: { usage: number };
  ram: { total: number; used: number };
  swap: { total: number; used: number };
  disk: { total: number; used: number };
  network: { up: number; down: number; totalUp: number; totalDown: number };
  load: { load1: number; load5: number; load15: number };
  uptime: number;
  process: number;
  connections: { tcp: number; udp: number };
  message: string;
  updated_at: string;
  ping?: Record<string, PingStat>;
}

export interface LoadHistoryOptions {
  loadType?: string;
}

export interface HistoryWindow<T> {
  count: number;
  records: T[];
  from?: string;
  to?: string;
}

export interface NodeWithStatus extends NodeData {
  status: 'online' | 'offline';
  stats?: NodeStats;
  lastStats?: NodeStats;
  lastSeenAt?: string;
}

const pendingCalls = new Map<string, Promise<unknown>>();
function dedup<T>(key: string, fn: () => Promise<T>): Promise<T> {
  const existing = pendingCalls.get(key);
  if (existing) return existing as Promise<T>;
  const promise = fn().finally(() => pendingCalls.delete(key));
  pendingCalls.set(key, promise);
  return promise;
}

const PUBLIC_NS_CACHE_KEY = 'komari.supportsPublicNamespace';
const isRpcMethodNotFound = (error: unknown): boolean =>
  error instanceof Error && (error.message.includes('RPC Error -32601') || error.message.includes('method not found'));
const loadMaxCountForHours = (hours: number): number => (hours <= 1 ? 2000 : hours <= 6 ? 3000 : 4000);
function adaptFlatLoadRecord(rec: Partial<RPC2StatusRecord> & { time: string; client?: string }): RPC2StatusRecord {
  return {
    client: rec.client || '',
    time: rec.time,
    cpu: rec.cpu ?? 0,
    gpu: rec.gpu ?? 0,
    ram: rec.ram ?? 0,
    ram_total: rec.ram_total ?? 0,
    swap: rec.swap ?? 0,
    swap_total: rec.swap_total ?? 0,
    load: rec.load ?? 0,
    load5: rec.load5 ?? 0,
    load15: rec.load15 ?? 0,
    temp: rec.temp ?? 0,
    disk: rec.disk ?? 0,
    disk_total: rec.disk_total ?? 0,
    net_in: rec.net_in ?? 0,
    net_out: rec.net_out ?? 0,
    net_total_up: rec.net_total_up ?? 0,
    net_total_down: rec.net_total_down ?? 0,
    process: rec.process ?? 0,
    connections: rec.connections ?? 0,
    connections_udp: rec.connections_udp ?? 0,
    uptime: rec.uptime,
    message: rec.message,
  };
}

function adaptPingStats(ping?: Record<string, RPC2PingStat>): Record<string, PingStat> | undefined {
  if (!ping) return undefined;
  const entries = Object.entries(ping);
  if (entries.length === 0) return undefined;
  const out: Record<string, PingStat> = {};
  for (const [key, stat] of entries) out[key] = { ...stat };
  return out;
}

export function getBestPingLatency(ping?: Record<string, PingStat>): number | null {
  if (!ping) return null;
  let best: number | null = null;
  for (const stat of Object.values(ping)) {
    if (stat.latest >= 0 && (best === null || stat.latest < best)) best = stat.latest;
  }
  return best;
}

function adaptStatusRecord(record: RPC2StatusRecord, ping?: Record<string, RPC2PingStat>): NodeStats {
  const stats: NodeStats = {
    cpu: { usage: record.cpu || 0 },
    ram: { total: record.ram_total || 0, used: record.ram || 0 },
    swap: { total: record.swap_total || 0, used: record.swap || 0 },
    disk: { total: record.disk_total || 0, used: record.disk || 0 },
    network: {
      up: record.net_in || 0,
      down: record.net_out || 0,
      totalUp: record.net_total_up || 0,
      totalDown: record.net_total_down || 0,
    },
    load: { load1: record.load || 0, load5: record.load5 || 0, load15: record.load15 || 0 },
    uptime: record.uptime || 0,
    process: record.process || 0,
    connections: splitReportedConnections(record.connections, record.connections_udp),
    message: record.message || '',
    updated_at: normalizeRpcTimestamp(record.time) || new Date().toISOString(),
  };
  const adaptedPing = adaptPingStats(ping);
  if (adaptedPing) stats.ping = adaptedPing;
  return stats;
}

class ApiService {
  async getNodes(): Promise<NodeData[]> {
    return dedup('getNodes', async () => {
      try {
        const result = await rpc2Client.call<undefined, Record<string, RPC2NodeData>>('common:getNodes');
        if (!result) return offlineCache.getNodes()?.data ?? [];
        const nodes = normalizeNodeEntries(result).map(([uuid, client]) => ({
          ...client,
          uuid: client.uuid || uuid,
        }));
        if (nodes.length > 0) offlineCache.setNodes(nodes);
        return nodes;
      } catch (error) {
        console.error('RPC2 getNodes failed:', error);
        return offlineCache.getNodes()?.data ?? [];
      }
    });
  }
  async getNodeRecentStats(uuid: string): Promise<NodeStats[]> {
    return dedup(`getNodeRecentStats:${uuid}`, async () => {
      try {
        const result = await rpc2Client.call<{ uuid: string }, { count: number; records: unknown }>(
          'common:getNodeRecentStatus',
          { uuid },
        );
        if (!result?.records) return [];
        return normalizeLoadRecords(result.records, uuid).map(r => adaptStatusRecord(r));
      } catch (error) {
        console.error('RPC2 getNodeRecentStats failed:', error);
        return [];
      }
    });
  }
  async getLoadHistory(
    uuid: string,
    hours: number = 24,
    options?: LoadHistoryOptions,
  ): Promise<HistoryWindow<RPC2StatusRecord> | null> {
    const loadType = options?.loadType;
    return dedup(`getLoadHistory:${uuid}:${hours}:${loadType ?? 'all'}`, async () => {
      try {
        const params = {
          type: 'load',
          uuid,
          hours,
          maxCount: loadMaxCountForHours(hours),
          ...(loadType ? { load_type: loadType } : {}),
        };
        const result = await rpc2Client.call<
          typeof params,
          { count: number; records: unknown; from: string; to: string }
        >('common:getRecords', params);
        if (!result) return null;
        const rawRecords = normalizeLoadRecords(result.records, uuid);
        const records = loadType ? rawRecords.map(adaptFlatLoadRecord) : rawRecords;
        return { count: records.length, records, from: result.from, to: result.to };
      } catch (error) {
        console.error('RPC2 getLoadHistory failed:', error);
        return null;
      }
    });
  }
  async getPingHistory(uuid: string, hours: number = 24): Promise<HistoryWindow<RPC2PingRecord> & { tasks: RPC2PingTask[] } | null> {
    return dedup(`getPingHistory:${uuid}:${hours}`, async () => {
      try {
        const result = await rpc2Client.call<
          { type: string; uuid: string; hours: number; maxCount: number },
          { count: number; records: unknown; basic_info: RPC2BasicInfo[]; tasks?: RPC2PingTask[]; from: string; to: string }
        >('common:getRecords', { type: 'ping', uuid, hours, maxCount: loadMaxCountForHours(hours) });
        if (!result) return null;
        const recordsArray = normalizePingRecords(result.records, uuid);
        let tasks: RPC2PingTask[];
        if (Array.isArray(result.tasks) && result.tasks.length > 0) {
          tasks = result.tasks.map(t => ({ ...t, loss: t.loss ?? 0 }));
        } else {
          const taskIds = new Set<number>();
          for (const rec of recordsArray) {
            if (rec.task_id !== undefined) taskIds.add(rec.task_id);
          }
          tasks = Array.from(taskIds, id => ({ id, name: `Ping #${id}`, interval: 30, loss: 0 }));
        }
        return { count: recordsArray.length, records: recordsArray, tasks, from: result.from, to: result.to };
      } catch (error) {
        console.error('RPC2 getPingHistory failed:', error);
        return null;
      }
    });
  }
  async getPublicSettings(): Promise<Record<string, unknown> | null> {
    return dedup('getPublicSettings', async () => {
      const fetchCommon = () => rpc2Client.call<undefined, Record<string, unknown>>('common:getPublicInfo');
      try {
        let result: Record<string, unknown> | undefined;
        if (sessionStorage.getItem(PUBLIC_NS_CACHE_KEY) !== 'false') {
          try {
            result = await rpc2Client.call<undefined, Record<string, unknown>>('public:getPublicSettings');
            sessionStorage.setItem(PUBLIC_NS_CACHE_KEY, 'true');
          } catch (error) {
            if (isRpcMethodNotFound(error)) {
              sessionStorage.setItem(PUBLIC_NS_CACHE_KEY, 'false');
              result = await fetchCommon();
            } else {
              throw error;
            }
          }
        } else {
          result = await fetchCommon();
        }
        if (result && Object.keys(result).length > 0) {
          offlineCache.setPublicInfo(result);
          return result;
        }
        return offlineCache.getPublicInfo()?.data ?? result ?? null;
      } catch (error) {
        console.error('RPC2 getPublicSettings failed:', error);
        return offlineCache.getPublicInfo()?.data ?? null;
      }
    });
  }
  async getMetricDefinitions(): Promise<MetricDefinition[]> {
    return dedup('getMetricDefinitions', async () => {
      try {
        return normalizeMetricDefinitionsResponse(await rpc2Client.call<undefined, unknown>('public:listMetricDefinitions'));
      } catch (error) {
        console.warn('RPC2 listMetricDefinitions unavailable:', error);
        return [];
      }
    });
  }
  async getVersion(): Promise<{ version: string; hash: string }> {
    return dedup('getVersion', async () => {
      try {
        return (await rpc2Client.call<undefined, { version: string; hash: string }>('common:getVersion'))
          || { version: 'unknown', hash: 'unknown' };
      } catch (error) {
        console.error('RPC2 getVersion failed:', error);
        return { version: 'unknown', hash: 'unknown' };
      }
    });
  }
  async getUserInfo(): Promise<UserInfo | null> {
    return dedup('getUserInfo', async () => {
      try {
        return await rpc2Client.call<undefined, UserInfo>('common:getMe');
      } catch (error) {
        console.error('RPC2 getUserInfo failed:', error);
        return null;
      }
    });
  }
}

export const apiService = new ApiService();
export interface WsMessage {
  online: string[];
  data: Record<string, NodeStats>;
}

export class WebSocketService {
  private listeners: Set<(data: WsMessage) => void> = new Set();
  private onlineNodes: Set<string> = new Set();
  private nodeData: Map<string, NodeStats> = new Map();
  private pollUuids: string[] | null = null;
  private preferFullPoll = false;
  private hasFreshSnapshot = false;
  private lastUpdatedAt = 0;
  setPollUuids(uuids: string[] | null) {
    this.pollUuids = uuids && uuids.length > 0 ? uuids : null;
    this.preferFullPoll = false;
  }
  connect() {
    if (rpc2Client.state === 'disconnected') rpc2Client.connect().catch(() => {});
    if (import.meta.env.DEV) console.info('[Komari] WebSocket (RPC2) connected');
    this.replayFromCache();
    this.fetchLatestStatus();
  }
  private async fetchLatestStatus(forceFull = false): Promise<void> {
    const useSubset = !forceFull && !this.preferFullPoll && !!this.pollUuids?.length;
    const params = useSubset ? { uuids: this.pollUuids! } : undefined;
    try {
      const result = await rpc2Client.call<{ uuids: string[] } | undefined, Record<string, RPC2NodeStatus>>(
        'common:getNodesLatestStatus',
        params,
      );
      if (!result) return;
      if (useSubset && Object.keys(result).length === 0) {
        this.preferFullPoll = true;
        return this.fetchLatestStatus(true);
      }
      const dataMap: Record<string, NodeStats> = useSubset ? Object.fromEntries(this.nodeData) : {};
      const onlineSet = useSubset ? new Set(this.onlineNodes) : new Set<string>();
      for (const [uuid, status] of Object.entries(result)) {
        if (status.online) onlineSet.add(uuid);
        else onlineSet.delete(uuid);
        dataMap[uuid] = adaptStatusRecord(status, status.ping);
      }
      const onlineList = Array.from(onlineSet);
      this.onlineNodes = onlineSet;
      this.nodeData = new Map(Object.entries(dataMap));
      this.hasFreshSnapshot = true;
      this.lastUpdatedAt = Date.now();
      offlineCache.setStatuses(onlineList, dataMap);
      this.listeners.forEach(listener => listener({ online: onlineList, data: dataMap }));
    } catch (error) {
      if (useSubset && !forceFull) {
        this.preferFullPoll = true;
        return this.fetchLatestStatus(true);
      }
      console.error('RPC2 fetchLatestStatus failed:', error);
      if (!this.hasFreshSnapshot) this.replayFromCache();
    }
  }
  private replayFromCache() {
    const cached = offlineCache.getStatuses();
    if (!cached || (cached.data.online.length === 0 && Object.keys(cached.data.data).length === 0)) return;
    const { online, data } = cached.data;
    this.onlineNodes = new Set(online);
    this.nodeData = new Map(Object.entries(data));
    this.lastUpdatedAt = cached.capturedAt;
    this.listeners.forEach(listener => listener({ online, data }));
  }
  send(data: string) {
    if (data === 'get') this.fetchLatestStatus();
  }
  subscribe(listener: (data: WsMessage) => void) {
    this.listeners.add(listener);
    return () => this.listeners.delete(listener);
  }
  disconnect() {}
  getLastUpdatedAt(): number {
    return this.lastUpdatedAt;
  }
  get ws(): WebSocket | null {
    return rpc2Client.ws;
  }
}

export const wsService = new WebSocketService();
