export type SlotStatus = 'online' | 'offline' | 'unknown';
export interface UptimeSlot {
  start: number;
  end: number;
  status: SlotStatus;
}

export interface UptimeResult {
  slots: UptimeSlot[];
  uptimePercent: number;
  onlineSlots: number;
  offlineSlots: number;
  totalSlots: number;
}

export interface LoadRecord {
  time: string;
  [key: string]: unknown;
}

function slotHoursForRange(rangeHours: number): number {
  if (rangeHours <= 24) return 1;
  if (rangeHours <= 168) return 6;
  return 24;
}

export function computeUptime(
  records: LoadRecord[],
  rangeHours: number,
  now = Date.now(),
): UptimeResult {
  if (!Number.isFinite(rangeHours) || rangeHours <= 0) {
    return { slots: [], uptimePercent: 0, onlineSlots: 0, offlineSlots: 0, totalSlots: 0 };
  }
  const rangeMs = rangeHours * 3600_000;
  const rangeStart = now - rangeMs;
  const slotMs = slotHoursForRange(rangeHours) * 3600_000;
  const slotCount = Math.ceil(rangeMs / slotMs);
  const occupied = new Uint8Array(slotCount);
  for (let i = 0; i < records.length; i++) {
    const t = Date.parse(records[i].time);
    if (!Number.isFinite(t) || t < rangeStart || t > now) continue;
    const rawIdx = Math.floor((t - rangeStart) / slotMs);
    const idx = rawIdx >= slotCount ? slotCount - 1 : rawIdx;
    if (idx >= 0) occupied[idx] = 1;
  }
  const slots = new Array<UptimeSlot>(slotCount);
  let onlineSlots = 0;
  let offlineSlots = 0;
  for (let i = 0; i < slotCount; i++) {
    const start = rangeStart + i * slotMs;
    const end = Math.min(start + slotMs, now);
    if (start > now) {
      slots[i] = { start, end, status: 'unknown' };
    } else if (occupied[i]) {
      slots[i] = { start, end, status: 'online' };
      onlineSlots++;
    } else {
      slots[i] = { start, end, status: 'offline' };
      offlineSlots++;
    }
  }
  const total = onlineSlots + offlineSlots;
  const uptimePercent = total > 0 ? (onlineSlots / total) * 100 : 0;
  return { slots, uptimePercent, onlineSlots, offlineSlots, totalSlots: total };
}

export function mergeRecords(
  oldRecords: LoadRecord[],
  newRecords: LoadRecord[],
  rangeHours: number,
  now = Date.now(),
): LoadRecord[] {
  const cutoff = now - rangeHours * 3600_000;
  const seen = new Set<string>();
  const merged: LoadRecord[] = [];
  for (let i = 0; i < newRecords.length; i++) {
    const rec = newRecords[i];
    if (!seen.has(rec.time)) {
      seen.add(rec.time);
      if (Date.parse(rec.time) >= cutoff) merged.push(rec);
    }
  }
  for (let i = 0; i < oldRecords.length; i++) {
    const rec = oldRecords[i];
    if (!seen.has(rec.time)) {
      seen.add(rec.time);
      if (Date.parse(rec.time) >= cutoff) merged.push(rec);
    }
  }
  return merged;
}

const ALL_RANGES = [
  { hours: 24, label: '24H' },
  { hours: 168, label: '7D' },
  { hours: 720, label: '30D' },
  { hours: 1440, label: '60D' },
];
export function buildUptimeRanges(maxHours?: number): Array<{ hours: number; label: string }> {
  const limit = maxHours && maxHours > 0 ? maxHours : 720;
  const filtered = ALL_RANGES.filter(r => r.hours <= limit);
  return filtered.length > 0 ? filtered : [ALL_RANGES[0]];
}
