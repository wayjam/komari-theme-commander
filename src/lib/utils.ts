import { clsx, type ClassValue } from "clsx"
import { extendTailwindMerge } from "tailwind-merge"
import prettyBytes from "pretty-bytes"
import { getRegionEnglishName } from '@/data/regionCoords'

const twMerge = extendTailwindMerge({
  extend: {
    classGroups: {
      'font-size': [{ text: ['xxs'] }],
    },
  },
})
export function cn(...inputs: ClassValue[]) {
  return twMerge(clsx(inputs))
}

const isRegionalIndicator = (cp: number) => cp >= 0x1F1E6 && cp <= 0x1F1FF;
export function extractRegionEmoji(region: string): string {
  if (!region) return '';
  const first = region.codePointAt(0) ?? 0;
  if (!isRegionalIndicator(first)) return '';
  const second = region.codePointAt(2) ?? 0;
  if (!isRegionalIndicator(second)) return '';
  return region.slice(0, 4);
}

export function extractRegionText(region: string): string {
  if (!region) return '';
  const emoji = extractRegionEmoji(region);
  return emoji ? region.slice(emoji.length).trim() : region.trim();
}

export function getRegionDisplayName(region?: string): string {
  if (!region) return '';
  const text = extractRegionText(region);
  if (text) return text;
  const emoji = extractRegionEmoji(region);
  return emoji ? getRegionEnglishName(emoji) : region.trim();
}

export function formatSpeed(bytesPerSecond: number): string {
  if (!Number.isFinite(bytesPerSecond) || bytesPerSecond <= 0) return '0 B/s';
  return prettyBytes(bytesPerSecond, { bits: false }) + '/s';
}

export function formatBytes(bytes: number): string {
  if (!Number.isFinite(bytes) || bytes <= 0) return '0 B';
  return prettyBytes(bytes, { binary: true });
}

export type UptimePrecision = 'year' | 'month' | 'day' | 'hour' | 'minute';
const UPTIME_PREC_INDEX: Record<UptimePrecision, number> = {
  year: 0,
  month: 1,
  day: 2,
  hour: 3,
  minute: 4,
};

const UPTIME_LABELS = ['y', 'mo', 'd', 'h', 'min'] as const;
export function formatUptime(
  seconds: number,
  precision: UptimePrecision = 'hour',
  maxUnits: number = 2,
): string {
  const maxIdx = UPTIME_PREC_INDEX[precision] ?? 3;
  const totalSec = Number.isFinite(seconds) && seconds > 0 ? Math.floor(seconds) : 0;
  const totalDays = Math.floor(totalSec / 86400);
  const years = Math.floor(totalDays / 365);
  const remAfterYears = totalDays - years * 365;
  const months = Math.floor(remAfterYears / 30);
  const days = remAfterYears - months * 30;
  const hours = Math.floor((totalSec % 86400) / 3600);
  const minutes = Math.floor((totalSec % 3600) / 60);
  const values = [years, months, days, hours, minutes];
  let out = '';
  let count = 0;
  for (let i = 0; i <= maxIdx; i++) {
    const v = values[i];
    if (v > 0) {
      if (count > 0) out += ' ';
      out += v + UPTIME_LABELS[i];
      if (++count >= maxUnits) break;
    }
  }
  return count > 0 ? out : `0${UPTIME_LABELS[maxIdx]}`;
}

export function getUsageStatus(
  usage: number,
  thresholds: { warning: number; critical: number } = { warning: 60, critical: 80 }
): 'normal' | 'warning' | 'critical' {
  if (usage >= thresholds.critical) return 'critical';
  if (usage >= thresholds.warning) return 'warning';
  return 'normal';
}

export type TrafficLimitType = 'max' | 'min' | 'sum' | 'up' | 'down';
export function calcTrafficUsage(
  totalUp: number,
  totalDown: number,
  type: TrafficLimitType
): number {
  switch (type) {
    case 'up': return totalUp;
    case 'down': return totalDown;
    case 'sum': return totalUp + totalDown;
    case 'max': return Math.max(totalUp, totalDown);
    case 'min': return Math.min(totalUp, totalDown);
    default: return totalUp + totalDown;
  }
}

export function formatTrafficType(type: string): string {
  switch (type) {
    case 'up': return '↑UP';
    case 'down': return '↓DOWN';
    case 'sum': return '↑+↓';
    case 'max': return 'MAX';
    case 'min': return 'MIN';
    default: return type.toUpperCase();
  }
}

const DAY_MS = 86_400_000;
const YEAR_2_MS = Date.UTC(2, 0, 1);
const expiryCache = new Map<string, number | null>();
export function getExpiryTimestamp(expiredAt: string | null | undefined): number | null {
  if (!expiredAt) return null;
  const cached = expiryCache.get(expiredAt);
  if (cached !== undefined) return cached;
  const ms = Date.parse(expiredAt);
  const result = Number.isFinite(ms) && ms >= YEAR_2_MS ? ms : null;
  if (expiryCache.size >= 512) expiryCache.clear();
  expiryCache.set(expiredAt, result);
  return result;
}

export function getExpiryStatus(
  expiredAt: string | null | undefined
): 'normal' | 'warning' | 'expired' | null {
  const ms = getExpiryTimestamp(expiredAt);
  if (ms === null) return null;
  const diff = ms - Date.now();
  if (diff < 0) return 'expired';
  if (Math.floor(diff / DAY_MS) <= 7) return 'warning';
  return 'normal';
}

export function isExpiredOrAlmostExpired(expiredAt: string | null | undefined): boolean {
  const status = getExpiryStatus(expiredAt);
  return status === 'expired' || status === 'warning';
}

const pad2 = (n: number) => (n < 10 ? '0' : '') + n;
export function formatDateYmd(isoOrMs: string | number): string {
  const ms = typeof isoOrMs === 'number' ? isoOrMs : Date.parse(isoOrMs);
  if (!Number.isFinite(ms)) return '';
  const d = new Date(ms);
  return `${d.getFullYear()}-${pad2(d.getMonth() + 1)}-${pad2(d.getDate())}`;
}

export function formatDateTime(isoOrMs: string | number): string {
  const ms = typeof isoOrMs === 'number' ? isoOrMs : Date.parse(isoOrMs);
  if (!Number.isFinite(ms)) return '';
  const d = new Date(ms);
  return `${d.getFullYear()}-${pad2(d.getMonth() + 1)}-${pad2(d.getDate())} ${pad2(d.getHours())}:${pad2(d.getMinutes())}`;
}

export function formatExpiry(expiredAt: string): string {
  const ms = getExpiryTimestamp(expiredAt);
  if (ms === null) return '';
  const diff = ms - Date.now();
  if (diff < 0) {
    const days = Math.floor(-diff / DAY_MS);
    return days === 0 ? 'Expired today' : `Expired ${days}d ago`;
  }
  const days = Math.floor(diff / DAY_MS);
  if (days === 0) return 'Expires today';
  if (days <= 30) return `${days}d left`;
  return formatDateYmd(ms);
}

export function formatExpiryRelative(expiredAt: string): string {
  const ms = getExpiryTimestamp(expiredAt);
  if (ms === null) return '';
  const diff = ms - Date.now();
  if (diff < 0) {
    const days = Math.floor(-diff / DAY_MS);
    return days === 0 ? 'Expired today' : `Expired ${days}d ago`;
  }
  const days = Math.floor(diff / DAY_MS);
  return days === 0 ? 'Expires today' : `${days}d left`;
}
