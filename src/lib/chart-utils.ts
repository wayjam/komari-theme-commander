import type { NodeStats } from '@/services/api';

export type ChartDataRow = { time: string; [key: string]: string | number | null };
export const chartColors = [
  "var(--chart-1)",
  "var(--chart-2)",
  "var(--chart-3)",
  "var(--chart-4)",
  "var(--chart-5)",
  "var(--chart-6)",
  "var(--chart-7)",
  "var(--chart-8)",
  "var(--chart-9)",
] as const;
export interface LoadRecord {
  time: string;
  cpu: number;
  ram: number;
  ram_total: number;
  swap: number;
  swap_total: number;
  disk: number;
  disk_total: number;
  load: number;
  process: number;
  connections: number;
  connections_udp: number;
  net_in: number;
  net_out: number;
}

export interface PingRecord {
  client: string;
  task_id: number;
  time: string;
  value: number;
}

export interface TaskInfo {
  id: number;
  name: string;
  interval: number;
  type?: string;
  loss?: number;
  avg?: number;
  latest?: number;
  max?: number;
  min?: number;
  p50?: number;
  p99?: number;
  p99_p50_ratio?: number;
  total?: number;
}

export interface ChartDataPoint {
  time: string;
  cpu: number;
  ram: number;
  swap: number;
  disk: number;
  load: number;
  process: number;
  connections: number;
  connections_udp: number;
  network_in: number;
  network_out: number;
}

const ISO_UTC_RE = /^\d{4}-\d{2}-\d{2}T\d{2}:\d{2}:\d{2}\.\d{3}Z$/;
export function nodeStatsToLoadRecord(stats: NodeStats): LoadRecord {
  return {
    time: stats.updated_at,
    cpu: stats.cpu.usage,
    ram: stats.ram.used,
    ram_total: stats.ram.total,
    swap: stats.swap.used,
    swap_total: stats.swap.total,
    disk: stats.disk.used,
    disk_total: stats.disk.total,
    load: stats.load.load1,
    process: stats.process,
    connections: stats.connections.tcp,
    connections_udp: stats.connections.udp,
    net_in: stats.network.up,
    net_out: stats.network.down,
  };
}

export function nodeStatsToLoadRecords(statsList: NodeStats[]): LoadRecord[] {
  const n = statsList.length;
  if (n === 0) return [];
  const keyed = new Array<{ rec: LoadRecord; ms: number }>(n);
  let sorted = true;
  for (let i = 0; i < n; i++) {
    const rec = nodeStatsToLoadRecord(statsList[i]);
    const ms = Date.parse(rec.time);
    keyed[i] = { rec, ms };
    if (i > 0 && ms < keyed[i - 1].ms) sorted = false;
  }
  if (!sorted) keyed.sort((a, b) => a.ms - b.ms);
  const out = new Array<LoadRecord>(n);
  for (let i = 0; i < n; i++) out[i] = keyed[i].rec;
  return out;
}

function clampPct(value: number): number {
  if (!Number.isFinite(value) || value <= 0) return 0;
  return value >= 100 ? 100 : value;
}

export function transformLoadRecords(records: LoadRecord[]): ChartDataPoint[] {
  const out: ChartDataPoint[] = [];
  for (let i = 0; i < records.length; i++) {
    const r = records[i];
    if (!r || typeof r.time !== 'string') continue;
    const ms = Date.parse(r.time);
    if (!Number.isFinite(ms)) continue;
    out.push({
      time: ISO_UTC_RE.test(r.time) ? r.time : new Date(ms).toISOString(),
      cpu: clampPct(r.cpu || 0),
      ram: clampPct(r.ram_total ? (r.ram / r.ram_total) * 100 : 0),
      swap: clampPct(r.swap_total ? (r.swap / r.swap_total) * 100 : 0),
      disk: clampPct(r.disk_total ? (r.disk / r.disk_total) * 100 : 0),
      load: r.load,
      process: r.process || 0,
      connections: r.connections,
      connections_udp: r.connections_udp,
      network_in: r.net_in / 1024,
      network_out: r.net_out / 1024,
    });
  }
  return out;
}

export function labelFormatter(value: number | string): string {
  return new Date(value).toLocaleString([], {
    month: '2-digit',
    day: '2-digit',
    hour: '2-digit',
    minute: '2-digit',
    second: '2-digit',
  });
}

export const chartCardClass = "border border-border/50 bg-card/80 backdrop-blur-xl chart-card-commander commander-corners";
export const chartContainerClass = "h-[200px] sm:h-[250px] md:h-[280px] w-full !aspect-auto overflow-hidden chart-mobile-optimized";
export const gridStrokeColor = "var(--border)";
export function processPingRecords(
  records: PingRecord[],
  tasks: TaskInfo[],
  hours: number,
): ChartDataRow[] {
  if (!records.length) return [];
  let minInterval = Infinity;
  for (let i = 0; i < tasks.length; i++) {
    const iv = tasks[i].interval;
    if (typeof iv === 'number' && iv > 0 && iv < minInterval) minInterval = iv;
  }
  const fallbackIntervalSec = Number.isFinite(minInterval) ? minInterval : 60;
  const toleranceMs = Math.min(6000, Math.max(800, Math.floor(fallbackIntervalSec * 1000 * 0.25)));
  const parsed: Array<{ ts: number; taskId: number; value: number | null }> = [];
  let sorted = true;
  let prevTs = -Infinity;
  for (let i = 0; i < records.length; i++) {
    const rec = records[i];
    const ts = Date.parse(rec.time);
    if (!Number.isFinite(ts)) continue;
    if (ts < prevTs) sorted = false;
    prevTs = ts;
    parsed.push({ ts, taskId: rec.task_id, value: rec.value < 0 ? null : rec.value });
  }
  if (parsed.length === 0) return [];
  if (!sorted) parsed.sort((a, b) => a.ts - b.ts);
  const merged: ChartDataRow[] = [];
  const mergedTs: number[] = [];
  let anchor = parsed[0].ts;
  let currentRow: ChartDataRow = { time: new Date(anchor).toISOString() };
  currentRow[parsed[0].taskId] = parsed[0].value;
  merged.push(currentRow);
  mergedTs.push(anchor);
  for (let i = 1; i < parsed.length; i++) {
    const p = parsed[i];
    if (p.ts - anchor <= toleranceMs) {
      currentRow[p.taskId] = p.value;
    } else {
      anchor = p.ts;
      currentRow = { time: new Date(anchor).toISOString() };
      currentRow[p.taskId] = p.value;
      merged.push(currentRow);
      mergedTs.push(anchor);
    }
  }
  const safeHours = Number.isFinite(hours) && hours > 0 ? hours : 0;
  const fromTs = mergedTs[mergedTs.length - 1] - safeHours * 3600_000;
  let lo = 0;
  let hi = mergedTs.length - 1;
  while (lo < hi) {
    const mid = (lo + hi) >>> 1;
    if (mergedTs[mid] < fromTs) lo = mid + 1;
    else hi = mid;
  }
  const startIdx = Math.max(0, lo - 1);
  return startIdx === 0 ? merged : merged.slice(startIdx);
}

export function interpolatePingNulls(
  data: ChartDataRow[],
  taskKeys: string[],
  opts: { maxGapMultiplier?: number; minCapMs?: number; maxCapMs?: number } = {},
): ChartDataRow[] {
  const n = data.length;
  if (!n || !taskKeys.length) return data;
  const { maxGapMultiplier = 6, minCapMs = 120_000, maxCapMs = 1_800_000 } = opts;
  const timestamps = new Float64Array(n);
  for (let i = 0; i < n; i++) timestamps[i] = Date.parse(data[i].time);
  let medianGap = 60_000;
  if (n > 1) {
    const gaps = new Float64Array(n - 1);
    for (let i = 1; i < n; i++) gaps[i - 1] = timestamps[i] - timestamps[i - 1];
    gaps.sort();
    medianGap = gaps[(n - 1) >>> 1];
  }
  const maxGapMs = Math.min(maxCapMs, Math.max(minCapMs, medianGap * maxGapMultiplier));
  const result = new Array<ChartDataRow>(n);
  for (let i = 0; i < n; i++) result[i] = { ...data[i] };
  for (let k = 0; k < taskKeys.length; k++) {
    const key = taskKeys[k];
    let lastValidIdx = -1;
    for (let i = 0; i < n; i++) {
      const val = result[i][key];
      if (val !== null && val !== undefined) {
        if (lastValidIdx !== -1 && i - lastValidIdx > 1) {
          const gapMs = timestamps[i] - timestamps[lastValidIdx];
          if (gapMs > 0 && gapMs <= maxGapMs) {
            const startVal = result[lastValidIdx][key] as number;
            const delta = (val as number) - startVal;
            const baseTs = timestamps[lastValidIdx];
            for (let j = lastValidIdx + 1; j < i; j++) {
              result[j][key] = startVal + delta * ((timestamps[j] - baseTs) / gapMs);
            }
          }
        }
        lastValidIdx = i;
      }
    }
  }
  return result;
}

export function ewmaSmooth(
  data: ChartDataRow[],
  taskKeys: string[],
  alpha: number = 0.3,
): ChartDataRow[] {
  const n = data.length;
  if (!n || !taskKeys.length) return data;
  const result = new Array<ChartDataRow>(n);
  for (let i = 0; i < n; i++) result[i] = { ...data[i] };
  const oneMinusAlpha = 1 - alpha;
  for (let k = 0; k < taskKeys.length; k++) {
    const key = taskKeys[k];
    let prev: number | null = null;
    for (let i = 0; i < n; i++) {
      const val = result[i][key];
      if (val === null || val === undefined) {
        prev = null;
        continue;
      }
      if (prev === null) {
        prev = val as number;
      } else {
        prev = alpha * (val as number) + oneMinusAlpha * prev;
        result[i][key] = Math.round(prev * 100) / 100;
      }
    }
  }
  return result;
}
