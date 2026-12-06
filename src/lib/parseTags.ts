export const TAG_COLORS = [
  'red',
  'amber',
  'green',
  'cyan',
  'blue',
  'violet',
  'pink',
  'gray',
] as const;
export type TagColor = (typeof TAG_COLORS)[number];
const COLOR_ALIASES: Readonly<Record<string, TagColor>> = Object.assign(Object.create(null), {
  ruby: 'red',
  crimson: 'red',
  tomato: 'red',
  red: 'red',
  gold: 'amber',
  bronze: 'amber',
  brown: 'amber',
  yellow: 'amber',
  amber: 'amber',
  orange: 'amber',
  jade: 'green',
  green: 'green',
  grass: 'green',
  lime: 'green',
  mint: 'green',
  cyan: 'cyan',
  teal: 'cyan',
  sky: 'cyan',
  blue: 'blue',
  indigo: 'blue',
  iris: 'violet',
  violet: 'violet',
  purple: 'violet',
  plum: 'violet',
  pink: 'pink',
  gray: 'gray',
});
const SUFFIX_RE = /<([a-z]+)>$/i;
export interface ParsedTag {
  label: string;
  color: TagColor | null;
}

export function parseTag(raw: string): ParsedTag | null {
  const trimmed = raw.trim();
  if (!trimmed) return null;
  const match = SUFFIX_RE.exec(trimmed);
  if (match) {
    const resolved = COLOR_ALIASES[match[1].toLowerCase()];
    if (resolved) {
      const label = trimmed.slice(0, match.index).trim();
      if (label) return { label, color: resolved };
    }
  }
  return { label: trimmed, color: null };
}

export function parseTagList(tags: string | null | undefined): ParsedTag[] {
  if (!tags) return [];
  const parts = tags.split(/[,;]/);
  const out: ParsedTag[] = [];
  for (let i = 0; i < parts.length; i++) {
    const parsed = parseTag(parts[i]);
    if (parsed) out.push(parsed);
  }
  return out;
}

export function parseTagLabels(tags: string | null | undefined): string[] {
  return parseTagList(tags).map(p => p.label);
}
