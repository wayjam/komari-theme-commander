import { describe, expect, it } from 'vitest';
import {
  normalizeLoadRecords,
  normalizeNodeEntries,
  normalizePingRecords,
  normalizeRpcTimestamp,
  splitReportedConnections,
} from '@/lib/komari-rpc-normalizers';
import {
  ewmaSmooth,
  interpolatePingNulls,
  nodeStatsToLoadRecords,
  processPingRecords,
  transformLoadRecords,
  type LoadRecord,
  type PingRecord,
} from '@/lib/chart-utils';
import { buildUptimeRanges, computeUptime, mergeRecords } from '@/lib/uptime-utils';
import { computeAssetStats, getNodeMonthlyEstimate, getNodeRemainingValue } from '@/lib/assetStats';
import { parseTag, parseTagList, TAG_COLORS } from '@/lib/parseTags';
import {
  calcTrafficUsage,
  extractRegionEmoji,
  formatBytes,
  formatSpeed,
  formatUptime,
  getExpiryStatus,
  getExpiryTimestamp,
  getUsageStatus,
  type TrafficLimitType,
  type UptimePrecision,
} from '@/lib/utils';
import { computeGlobeFleetStats } from '@/lib/globeFleetStats';
import {
  buildLoadChartTimeRanges,
  buildPingChartTimeRanges,
  defaultPingTimeRange,
} from '@/lib/chart-time-ranges';
import {
  parseHistoryRetentionFromPublicSettings,
  parseThemeConfigFromPublicSettings,
} from '@/hooks/useAppConfig';
import { getCoords, getRegionEnglishName } from '@/data/regionCoords';
import { normalizeMetricDefinitionsResponse, type NodeWithStatus } from '@/services/api';
import { supportedLanguages } from '@/i18n';

/** Deterministic seeded PRNG (Mulberry32) for reproducible property tests. */
function makeRng(seed: number) {
  let s = seed >>> 0;
  const next = () => {
    s = (s + 0x6d2b79f5) >>> 0;
    let t = Math.imul(s ^ (s >>> 15), 1 | s);
    t = (t + Math.imul(t ^ (t >>> 7), 61 | t)) ^ t;
    return ((t ^ (t >>> 14)) >>> 0) / 4294967296;
  };
  return {
    float: (min = 0, max = 1) => min + next() * (max - min),
    int: (min: number, max: number) => Math.floor(min + next() * (max - min + 1)),
    bool: () => next() < 0.5,
    pick: <T,>(arr: readonly T[]): T => arr[Math.floor(next() * arr.length)],
    shuffle: <T,>(arr: T[]): T[] => {
      const a = arr.slice();
      for (let i = a.length - 1; i > 0; i--) {
        const j = Math.floor(next() * (i + 1));
        [a[i], a[j]] = [a[j], a[i]];
      }
      return a;
    },
  };
}

function forall(seed: number, trials: number, fn: (rng: ReturnType<typeof makeRng>, i: number) => void) {
  const rng = makeRng(seed);
  for (let i = 0; i < trials; i++) fn(rng, i);
}

function makeNode(overrides: Partial<NodeWithStatus> = {}): NodeWithStatus {
  return {
    uuid: 'n-1',
    name: 'Node 1',
    cpu_name: 'AMD EPYC',
    virtualization: 'kvm',
    arch: 'x86_64',
    cpu_cores: 2,
    os: 'Ubuntu',
    gpu_name: '',
    region: '🇸🇬 Singapore',
    mem_total: 1024 ** 3,
    swap_total: 0,
    disk_total: 20 * 1024 ** 3,
    weight: 0,
    price: 10,
    billing_cycle: 30,
    currency: '$',
    expired_at: '2027-01-01T00:00:00Z',
    group: 'prod',
    tags: '',
    created_at: '2026-01-01T00:00:00Z',
    updated_at: '2026-01-01T00:00:00Z',
    status: 'online',
    ...overrides,
  };
}

describe('Historical Bug Fixes — Property-Based Regression Suite', () => {
  it('[04a6dbc] normalizePingRecords preserves all distinct task_ids at shared timestamps & keeps latest duplicate', () => {
    forall(101, 200, rng => {
      const uuid = 'node-target';
      const baseMs = Date.UTC(2026, 6, 1, 0, 0, 0);
      const timestamps = Array.from({ length: rng.int(1, 6) }, (_, k) => baseMs + k * 60_000);
      const taskIds = Array.from({ length: rng.int(1, 5) }, (_, k) => k + 1);
      const expected = new Map<string, number>();
      const raw: Array<Record<string, unknown>> = [];

      const count = rng.int(1, 30);
      for (let i = 0; i < count; i++) {
        const isTarget = rng.bool() || i === 0;
        const client = isTarget ? uuid : 'node-other';
        const ts = rng.pick(timestamps);
        const taskId = rng.pick(taskIds);
        const value = rng.int(-1, 500);
        // Randomly emit with +08:00 or Z offset
        const iso = rng.bool()
          ? new Date(ts).toISOString()
          : new Date(ts + 8 * 3600_000).toISOString().replace('Z', '+08:00');
        raw.push({ client, task_id: taskId, time: iso, value });
        if (isTarget) expected.set(`${new Date(ts).toISOString()}|${taskId}`, value);
      }

      const out = normalizePingRecords(raw, uuid);
      expect(out.length).toBe(expected.size);
      for (let i = 1; i < out.length; i++) {
        expect(Date.parse(out[i].time)).toBeGreaterThanOrEqual(Date.parse(out[i - 1].time));
      }
      for (const rec of out) {
        expect(rec.client).toBe(uuid);
        expect(rec.value).toBe(expected.get(`${rec.time}|${rec.task_id}`));
      }
    });
  });

  it('[eeaa9af] normalizeRpcTimestamp canonicalizes arbitrary timezone offsets to identical UTC ISO', () => {
    forall(102, 200, rng => {
      const ms = Date.UTC(2026, rng.int(0, 11), rng.int(1, 28), rng.int(0, 23), rng.int(0, 59), rng.int(0, 59));
      const offsetHours = rng.int(-11, 11);
      const sign = offsetHours >= 0 ? '+' : '-';
      const absH = String(Math.abs(offsetHours)).padStart(2, '0');
      const localIso = new Date(ms + offsetHours * 3600_000).toISOString().replace('Z', `${sign}${absH}:00`);
      expect(normalizeRpcTimestamp(localIso)).toBe(new Date(ms).toISOString());
    });
  });

  it('[eeaa9af] splitReportedConnections conserves total and stays non-negative over all inputs', () => {
    const weirdValues: unknown[] = [NaN, Infinity, -Infinity, null, undefined, '', 'abc', -50, 0, 1, 100];
    forall(103, 300, rng => {
      const total = rng.bool() ? rng.float(-100, 10_000) : rng.pick(weirdValues);
      const udp = rng.bool() ? rng.float(-100, 10_000) : rng.pick(weirdValues);
      const { tcp, udp: outUdp } = splitReportedConnections(total, udp);
      const numTotal = typeof total === 'number' ? total : Number(total);
      const safeTotal = Number.isFinite(numTotal) && numTotal > 0 ? numTotal : 0;

      expect(tcp).toBeGreaterThanOrEqual(0);
      expect(outUdp).toBeGreaterThanOrEqual(0);
      expect(outUdp).toBeLessThanOrEqual(safeTotal);
      expect(tcp + outUdp).toBeCloseTo(safeTotal, 6);
    });
  });

  it('[eeaa9af] normalizeMetricDefinitionsResponse handles envelopes, deduplicates, and rejects invalid rows', () => {
    forall(104, 150, rng => {
      const n = rng.int(0, 15);
      const items = Array.from({ length: n }, () => ({
        name: rng.pick(['cpu.usage', 'ping.latency_ms', '  memory.used  ', '', 123]),
        retention_days: rng.pick([-5, 0, 7, 30, NaN, '14']),
        metadata: rng.bool() ? { ok: 'yes', bad: 42 } : 'not-obj',
      }));
      const wrapped = rng.pick([items, { definitions: items }, { data: items }, null, 'bad']);
      const out = normalizeMetricDefinitionsResponse(wrapped);
      const names = out.map(d => d.name);
      expect(new Set(names).size).toBe(names.length);
      for (const d of out) {
        expect(d.name.length).toBeGreaterThan(0);
        expect(d.name).toBe(d.name.trim());
        expect(Number.isFinite(d.retention_days) && d.retention_days >= 0).toBe(true);
        if (d.metadata) {
          for (const v of Object.values(d.metadata)) expect(typeof v).toBe('string');
        }
      }
    });
  });

  it('[eeaa9af] parseHistoryRetentionFromPublicSettings respects shortest positive per-metric retention', () => {
    forall(105, 150, rng => {
      const d1 = rng.int(1, 90);
      const d2 = rng.int(1, 90);
      const legacy = rng.int(24, 1440);
      const res = parseHistoryRetentionFromPublicSettings(
        { record_preserve_time: legacy, ping_record_preserve_time: legacy },
        [
          { name: 'cpu.usage', retention_days: d1 },
          { name: 'memory.used', retention_days: d2 },
          { name: 'disk.used', retention_days: 0 }, // disabled should not zero out active metrics
          { name: 'ping.latency_ms', retention_days: d2 },
        ],
      );
      expect(res.recordPreserveTime).toBe(Math.min(d1, d2) * 24);
      expect(res.pingRecordPreserveTime).toBe(d2 * 24);
    });
  });

  it('[58e952d] formatBytes always uses binary IEC units (never decimal SI) and never throws', () => {
    const iecUnits = ['B', 'KiB', 'MiB', 'GiB', 'TiB', 'PiB', 'EiB', 'ZiB', 'YiB'];
    forall(106, 200, rng => {
      const exp = rng.int(1, 5);
      const mult = rng.int(1, 500);
      const formatted = formatBytes(mult * 1024 ** exp);
      const unit = formatted.split(' ')[1];
      expect(iecUnits).toContain(unit);
      expect(unit).not.toMatch(/^(kB|MB|GB|TB|PB)$/);
    });
    for (const bad of [0, -1, -1e12, NaN, Infinity, -Infinity]) {
      expect(formatBytes(bad)).toBe('0 B');
    }
  });

  it('[e1e8001] parseThemeConfigFromPublicSettings never returns a disabled default_view', () => {
    const views = ['globe', 'grid', 'table', 'uptime', 'invalid', 123, null];
    const bools = [true, false, 'true', 'false', 'yes', null, undefined];
    forall(107, 250, rng => {
      const inner = {
        default_view: rng.pick(views),
        enable_globe: rng.pick(bools),
        enable_uptime: rng.pick(bools),
        enable_asset_stats: rng.pick(bools),
        default_theme: rng.pick(['lumina', 'deepspace', 'clean', 'auto', 'bogus']),
        globe_mode: rng.pick(['dynamic', 'static', 'broken']),
        globe_marker_style: rng.pick(['rich', 'calm', 'lite', 'broken']),
      };
      const payload = rng.bool()
        ? { theme_settings: rng.bool() ? inner : JSON.stringify(inner) }
        : rng.bool()
          ? { theme_settings: '{invalid-json', ...inner }
          : inner;
      const cfg = parseThemeConfigFromPublicSettings(payload as Record<string, unknown>);
      if (!cfg.enable_globe) expect(cfg.default_view).not.toBe('globe');
      if (!cfg.enable_uptime) expect(cfg.default_view).not.toBe('uptime');
      expect(['globe', 'grid', 'table', 'uptime']).toContain(cfg.default_view);
      expect(['lumina', 'deepspace', 'clean', 'auto']).toContain(cfg.default_theme);
      expect(['dynamic', 'static']).toContain(cfg.globe_mode);
      expect(['rich', 'calm', 'lite']).toContain(cfg.globe_marker_style);
    });
  });

  it('[e9cfdac] parseTagList always yields non-empty trimmed labels and valid TagColor | null (immune to prototype keys)', () => {
    const protoKeys = ['constructor', 'toString', 'valueOf', '__proto__', 'hasOwnProperty'];
    const validAliases = ['red', 'ruby', 'crimson', 'jade', 'iris', 'amber', 'cyan', 'blue', 'violet', 'pink', 'gray'];
    forall(108, 200, rng => {
      const parts = Array.from({ length: rng.int(0, 8) }, () => {
        const base = rng.pick(['prod', 'edge', '  us-west  ', '', '   ', 'db<unknown>']);
        const suffix = rng.pick(['', `<${rng.pick(validAliases)}>`, `<${rng.pick(protoKeys)}>`, '<nope>']);
        return base + suffix;
      });
      const sep = rng.bool() ? ',' : ';';
      const parsed = parseTagList(parts.join(sep));
      for (const p of parsed) {
        expect(p.label.length).toBeGreaterThan(0);
        expect(p.label).toBe(p.label.trim());
        expect(p.color === null || (TAG_COLORS as readonly string[]).includes(p.color)).toBe(true);
      }
    });
    // Explicit regression check for prototype-lookup counterexample
    for (const k of protoKeys) {
      const res = parseTag(`prod<${k}>`);
      expect(res).toEqual({ label: `prod<${k}>`, color: null });
    }
  });

  it('[a88e853] i18n uses BCP-47 language codes (never legacy zh-CN / zh-TW)', () => {
    const codes = supportedLanguages.map(l => l.code);
    expect(codes).toContain('zh-Hans');
    expect(codes).toContain('zh-Hant');
    expect(codes).not.toContain('zh-CN');
    expect(codes).not.toContain('zh-TW');
  });
});

describe('Implicit Invariants — Formal Proofs & Counterexample Verification', () => {
  it('Invariant 1 (chart-utils.transformLoadRecords): percentages strictly in [0, 100] and valid ISO time', () => {
    forall(201, 200, rng => {
      const records: LoadRecord[] = Array.from({ length: rng.int(0, 15) }, () => ({
        time: rng.bool() ? new Date(Date.UTC(2026, 5, 1) + rng.int(0, 1e7)).toISOString() : 'invalid-date',
        cpu: rng.float(-50, 250),
        ram: rng.float(-10, 2000),
        ram_total: rng.pick([0, 1000, -100]),
        swap: rng.float(-10, 2000),
        swap_total: rng.pick([0, 1000]),
        disk: rng.float(-10, 2000),
        disk_total: rng.pick([0, 1000]),
        load: rng.float(0, 16),
        process: rng.int(0, 500),
        connections: rng.int(0, 1000),
        connections_udp: rng.int(0, 200),
        net_in: rng.float(0, 1e8),
        net_out: rng.float(0, 1e8),
      }));
      const out = transformLoadRecords(records);
      for (const pt of out) {
        expect(Number.isFinite(Date.parse(pt.time))).toBe(true);
        for (const k of ['cpu', 'ram', 'swap', 'disk'] as const) {
          expect(pt[k]).toBeGreaterThanOrEqual(0);
          expect(pt[k]).toBeLessThanOrEqual(100);
        }
      }
    });
  });

  it('Invariant 2 (chart-utils.processPingRecords): sorted output, permutation-invariant, no negative values, safe on bad times', () => {
    forall(202, 150, rng => {
      const baseMs = Date.UTC(2026, 6, 1, 0, 0, 0);
      const records: PingRecord[] = Array.from({ length: rng.int(1, 40) }, (_, i) => ({
        client: 'n1',
        task_id: rng.int(1, 3),
        time: i % 11 === 0 ? 'not-a-date' : new Date(baseMs + rng.int(0, 20) * 60_000 + rng.int(0, 500)).toISOString(),
        value: rng.int(-5, 300),
      }));
      const tasks = [{ id: 1, name: 'A', interval: 60 }, { id: 2, name: 'B', interval: 60 }, { id: 3, name: 'C', interval: 60 }];
      const out = processPingRecords(records, tasks, rng.pick([1, 6, 24, -5]));
      for (let i = 0; i < out.length; i++) {
        if (i > 0) expect(Date.parse(out[i].time)).toBeGreaterThan(Date.parse(out[i - 1].time));
        for (const [k, v] of Object.entries(out[i])) {
          if (k !== 'time' && v !== null) expect(Number(v)).toBeGreaterThanOrEqual(0);
        }
      }
      // Permutation invariance on distinct timestamps
      const distinct: PingRecord[] = [0, 5000, 10000].map((offset, idx) => ({
        client: 'n1',
        task_id: idx + 1,
        time: new Date(baseMs + offset).toISOString(),
        value: 10 + idx,
      }));
      const a = processPingRecords(distinct, [{ id: 1, name: 'A', interval: 60 }], 1);
      const b = processPingRecords(rng.shuffle(distinct), [{ id: 1, name: 'A', interval: 60 }], 1);
      expect(a).toEqual(b);
    });
  });

  it('Invariant 3 (chart-utils.interpolatePingNulls & ewmaSmooth): convexity & NaN-freedom (including duplicate timestamps)', () => {
    // Regression for duplicate-timestamp 0/0 = NaN counterexample
    const dupTs = '2026-07-01T00:00:00.000Z';
    const dupOut = interpolatePingNulls(
      [{ time: dupTs, '1': 10 }, { time: dupTs, '1': null }, { time: dupTs, '1': 20 }],
      ['1'],
    );
    expect(Number.isNaN(dupOut[1]['1'] as number)).toBe(false);

    forall(203, 150, rng => {
      const baseMs = Date.UTC(2026, 6, 1, 0, 0, 0);
      const n = rng.int(2, 30);
      const rows = Array.from({ length: n }, (_, i) => ({
        time: new Date(baseMs + i * 60_000).toISOString(),
        '1': rng.bool() ? rng.float(1, 200) : null,
      }));
      const interp = interpolatePingNulls(rows, ['1']);
      const smooth = ewmaSmooth(interp, ['1'], rng.float(0.05, 1));
      const vals = rows.map(r => r['1']).filter((v): v is number => v !== null);
      if (vals.length > 0) {
        const minV = Math.min(...vals);
        const maxV = Math.max(...vals);
        for (const r of interp) {
          const v = r['1'] as number | null;
          if (v !== null) {
            expect(Number.isFinite(v)).toBe(true);
            expect(v).toBeGreaterThanOrEqual(minV - 1e-9);
            expect(v).toBeLessThanOrEqual(maxV + 1e-9);
          }
        }
        for (const r of smooth) {
          const v = r['1'] as number | null;
          if (v !== null) {
            expect(Number.isFinite(v)).toBe(true);
            expect(v).toBeGreaterThanOrEqual(minV - 0.02);
            expect(v).toBeLessThanOrEqual(maxV + 0.02);
          }
        }
      }
    });
  });

  it('Invariant 4 (uptime-utils.computeUptime): conservation, [0,100] bounds, monotonicity, and t===now inclusion', () => {
    const fixedNow = Date.UTC(2026, 6, 15, 12, 0, 0);
    // Regression for t === now off-by-one counterexample
    const exactNowRes = computeUptime([{ time: new Date(fixedNow).toISOString() }], 24, fixedNow);
    expect(exactNowRes.onlineSlots).toBe(1);

    forall(204, 150, rng => {
      const rangeHours = rng.pick([1, 24, 168, 720]);
      const baseRecs = Array.from({ length: rng.int(0, 30) }, () => ({
        time: new Date(fixedNow - rng.int(0, rangeHours * 3600_000)).toISOString(),
      }));
      const extraRecs = [
        ...baseRecs,
        { time: new Date(fixedNow - rng.int(0, rangeHours * 3600_000)).toISOString() },
      ];
      const r1 = computeUptime(baseRecs, rangeHours, fixedNow);
      const r2 = computeUptime(extraRecs, rangeHours, fixedNow);

      expect(r1.onlineSlots + r1.offlineSlots).toBe(r1.totalSlots);
      expect(r1.uptimePercent).toBeGreaterThanOrEqual(0);
      expect(r1.uptimePercent).toBeLessThanOrEqual(100);
      // Monotonicity: adding records can never decrease uptime
      expect(r2.onlineSlots).toBeGreaterThanOrEqual(r1.onlineSlots);
      expect(r2.uptimePercent).toBeGreaterThanOrEqual(r1.uptimePercent);
    });

    // mergeRecords: idempotence & priority of newRecords
    const merged = mergeRecords(
      [{ time: new Date(fixedNow - 1000).toISOString(), cpu: 10 }],
      [{ time: new Date(fixedNow - 1000).toISOString(), cpu: 99 }],
      24,
      fixedNow,
    );
    expect(merged).toHaveLength(1);
    expect(merged[0].cpu).toBe(99);
    expect(buildUptimeRanges(12).length).toBeGreaterThanOrEqual(1);
  });

  it('Invariant 5 (assetStats.computeAssetStats): money & count conservation, remaining <= cycle', () => {
    const nowMs = Date.UTC(2026, 6, 1);
    forall(205, 150, rng => {
      const nodes = Array.from({ length: rng.int(0, 20) }, (_, i) =>
        makeNode({
          uuid: `n-${i}`,
          price: rng.pick([-1, 0, rng.float(1, 500)]),
          billing_cycle: rng.pick([0, 30, 90, 365]),
          currency: rng.pick(['$', '¥', '€']),
          group: rng.pick(['prod', 'dev', '']),
          region: rng.pick(['🇸🇬 Singapore', '🇯🇵 Japan', '🇺🇸 USA']),
          expired_at: new Date(nowMs + rng.int(-30, 400) * 86_400_000).toISOString(),
        }),
      );
      const res = computeAssetStats(nodes, rng.pick(['group', 'region']), rng.pick(['value-desc', 'value-asc', 'weight', 'name']), nowMs);

      expect(res.totalNodes).toBe(nodes.length);
      expect(res.billableNodes).toBeLessThanOrEqual(res.totalNodes);
      const currSum = res.currencies.reduce((s, c) => s + c.cycleTotal, 0);
      const rowSum = res.breakdown.reduce((s, r) => s + r.cycleTotal, 0);
      const currCount = res.currencies.reduce((s, c) => s + c.billableCount, 0);
      const rowCount = res.breakdown.reduce((s, r) => s + r.nodeCount, 0);
      expect(currCount).toBe(res.billableNodes);
      expect(rowCount).toBe(res.billableNodes);
      expect(currSum).toBeCloseTo(rowSum, 6);

      for (const n of nodes) {
        const rem = getNodeRemainingValue(n, nowMs);
        expect(rem).toBeGreaterThanOrEqual(0);
        if (n.price > 0) expect(rem).toBeLessThanOrEqual(n.price + 1e-9);
        expect(getNodeMonthlyEstimate(n)).toBeGreaterThanOrEqual(0);
      }
    });
  });

  it('Invariant 6 (utils & regionCoords): totality, flag validity, uptime non-zero at 30d, traffic ordering', () => {
    // Regression for extractRegionEmoji("🇺X") counterexample
    expect(extractRegionEmoji('🇺X')).toBe('');
    expect(extractRegionEmoji('🇸🇬 Singapore')).toBe('🇸🇬');

    // Regression for formatSpeed(NaN / -100) counterexample
    expect(formatSpeed(NaN)).toBe('0 B/s');
    expect(formatSpeed(Infinity)).toBe('0 B/s');
    expect(formatSpeed(-100)).toBe('0 B/s');

    // Regression for formatUptime(30 * 86400) returning "0h" counterexample
    expect(formatUptime(30 * 86400)).toBe('1mo');

    // Regression for regionCoords prototype-lookup counterexample
    expect(getCoords('constructor')).toEqual([0, 0]);
    expect(getRegionEnglishName('toString')).toBe('');

    const precisions: UptimePrecision[] = ['year', 'month', 'day', 'hour', 'minute'];
    forall(206, 200, rng => {
      const up = rng.float(0, 1e12);
      const down = rng.float(0, 1e12);
      const types: TrafficLimitType[] = ['min', 'up', 'down', 'max', 'sum'];
      const vals = Object.fromEntries(types.map(t => [t, calcTrafficUsage(up, down, t)]));
      expect(vals.min).toBeLessThanOrEqual(vals.up);
      expect(vals.min).toBeLessThanOrEqual(vals.down);
      expect(vals.max).toBeGreaterThanOrEqual(vals.up);
      expect(vals.max).toBeGreaterThanOrEqual(vals.down);
      expect(vals.sum).toBeCloseTo(up + down, 6);

      const secs = rng.int(3600, 1e8);
      const formatted = formatUptime(secs, rng.pick(precisions), rng.int(1, 5));
      expect(formatted.length).toBeGreaterThan(0);

      const u = rng.float(-10, 120);
      const status = getUsageStatus(u, { warning: 60, critical: 80 });
      if (u >= 80) expect(status).toBe('critical');
      else if (u >= 60) expect(status).toBe('warning');
      else expect(status).toBe('normal');
    });

    // Expiry timestamp rejects Go zero time & invalid strings
    expect(getExpiryTimestamp('0001-01-01T00:00:00Z')).toBeNull();
    expect(getExpiryStatus('0001-01-01T00:00:00Z')).toBeNull();
    expect(getExpiryTimestamp('not-a-date')).toBeNull();
  });

  it('Invariant 7 (globeFleetStats, chart-time-ranges, nodeStatsToLoadRecords, normalizeNodeEntries)', () => {
    forall(207, 100, rng => {
      const nodes = Array.from({ length: rng.int(0, 15) }, (_, i) => {
        const online = rng.bool();
        return makeNode({
          uuid: `g-${i}`,
          status: online ? 'online' : 'offline',
          stats: online
            ? {
                cpu: { usage: rng.float(0, 100) },
                ram: { total: 1000, used: rng.float(0, 1000) },
                swap: { total: 0, used: 0 },
                disk: { total: 1000, used: 100 },
                network: { up: rng.float(0, 1e6), down: rng.float(0, 1e6), totalUp: 0, totalDown: 0 },
                load: { load1: 1, load5: 1, load15: 1 },
                uptime: 100,
                process: 10,
                connections: { tcp: 5, udp: 1 },
                message: '',
                updated_at: new Date(Date.UTC(2026, 6, 1) + rng.int(0, 1e6)).toISOString(),
              }
            : undefined,
        });
      });
      const stats = computeGlobeFleetStats(nodes);
      expect(stats.sampled + stats.offline).toBe(nodes.length);
      expect(stats.critical).toBeLessThanOrEqual(stats.sampled);
      expect(stats.regionCount).toBeLessThanOrEqual(nodes.length);

      const limit = rng.int(1, 2000);
      const loadRanges = buildLoadChartTimeRanges(limit);
      expect(loadRanges[0].id).toBe('realtime');
      const pingRanges = buildPingChartTimeRanges(limit);
      expect(pingRanges.length).toBeGreaterThanOrEqual(1);
      expect(pingRanges.some(r => r.id === defaultPingTimeRange(limit))).toBe(true);

      const onlineStats = nodes.map(n => n.stats).filter((s): s is NonNullable<typeof s> => !!s);
      const loadRecs = nodeStatsToLoadRecords(onlineStats);
      for (let i = 1; i < loadRecs.length; i++) {
        expect(Date.parse(loadRecs[i].time)).toBeGreaterThanOrEqual(Date.parse(loadRecs[i - 1].time));
      }
      expect(normalizeNodeEntries(null)).toEqual([]);
      expect(normalizeLoadRecords(undefined, 'x')).toEqual([]);
    });
  });
});
