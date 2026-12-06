import type { RPC2NodeData, RPC2PingRecord, RPC2StatusRecord } from '@/lib/rpc2';

type RecordWithTime = { time?: unknown; client?: unknown };
const ISO_UTC_RE = /^\d{4}-\d{2}-\d{2}T\d{2}:\d{2}:\d{2}\.\d{3}Z$/;
function isRecord(value: unknown): value is Record<string, unknown> {
  return !!value && typeof value === 'object' && !Array.isArray(value);
}

export function normalizeRpcTimestamp(value: unknown): string | undefined {
  if (typeof value !== 'string' || value.trim() === '') return undefined;
  const ms = Date.parse(value);
  if (!Number.isFinite(ms)) return undefined;
  return ISO_UTC_RE.test(value) ? value : new Date(ms).toISOString();
}

function flattenRecords<T extends RecordWithTime>(
  raw: unknown,
  requestedUuid: string,
  getRecordKey?: (record: T, ms: number) => string | number,
): T[] {
  const deduplicated = new Map<string | number, { record: T; ms: number }>();
  const append = (value: unknown, fallbackClient?: string) => {
    if (!isRecord(value)) return;
    const client = (value.client as string | undefined) || fallbackClient || requestedUuid;
    if (client !== requestedUuid) return;
    if (typeof value.time !== 'string' || value.time.trim() === '') return;
    const ms = Date.parse(value.time);
    if (!Number.isFinite(ms)) return;
    const iso = ISO_UTC_RE.test(value.time) ? value.time : new Date(ms).toISOString();
    const record = { ...value, client, time: iso } as T;
    deduplicated.set(getRecordKey ? getRecordKey(record, ms) : ms, { record, ms });
  };
  if (Array.isArray(raw)) {
    for (let i = 0; i < raw.length; i++) append(raw[i]);
  } else if (isRecord(raw)) {
    for (const [key, value] of Object.entries(raw)) {
      if (Array.isArray(value)) {
        for (let i = 0; i < value.length; i++) append(value[i], key);
      } else {
        append(value, key);
      }
    }
  }
  const items = Array.from(deduplicated.values());
  let sorted = true;
  for (let i = 1; i < items.length; i++) {
    if (items[i].ms < items[i - 1].ms) { sorted = false; break; }
  }
  if (!sorted) items.sort((a, b) => a.ms - b.ms);
  const out = new Array<T>(items.length);
  for (let i = 0; i < items.length; i++) out[i] = items[i].record;
  return out;
}

export function normalizeLoadRecords(raw: unknown, uuid: string): RPC2StatusRecord[] {
  return flattenRecords<RPC2StatusRecord>(raw, uuid);
}

export function normalizePingRecords(raw: unknown, uuid: string): RPC2PingRecord[] {
  return flattenRecords<RPC2PingRecord>(
    raw,
    uuid,
    (record, ms) => `${ms}|${String(record.task_id)}`,
  );
}

export function splitReportedConnections(
  connections: unknown,
  connectionsUdp: unknown,
): { tcp: number; udp: number } {
  const total = typeof connections === 'number' ? connections : Number(connections);
  const udp = typeof connectionsUdp === 'number' ? connectionsUdp : Number(connectionsUdp);
  const safeTotal = Number.isFinite(total) && total > 0 ? total : 0;
  const safeUdp = Number.isFinite(udp) && udp > 0 ? Math.min(udp, safeTotal) : 0;
  return { tcp: Math.max(safeTotal - safeUdp, 0), udp: safeUdp };
}

export function normalizeNodeEntries(raw: unknown): Array<[string, RPC2NodeData]> {
  if (Array.isArray(raw)) {
    const out: Array<[string, RPC2NodeData]> = [];
    for (let i = 0; i < raw.length; i++) {
      const node = raw[i];
      if (isRecord(node) && typeof node.uuid === 'string' && node.uuid.length > 0) {
        out.push([node.uuid, node as unknown as RPC2NodeData]);
      }
    }
    return out;
  }
  if (!isRecord(raw)) return [];
  if (typeof raw.uuid === 'string' && raw.uuid.length > 0) {
    return [[raw.uuid, raw as unknown as RPC2NodeData]];
  }
  const out: Array<[string, RPC2NodeData]> = [];
  for (const [uuid, node] of Object.entries(raw)) {
    if (isRecord(node)) out.push([uuid, node as unknown as RPC2NodeData]);
  }
  return out;
}
