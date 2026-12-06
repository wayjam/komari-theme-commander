import countries from 'world-countries';

const regionCoords: Record<string, [number, number]> = Object.create(null);
const regionEnglishNames: Record<string, string> = Object.create(null);
for (const c of countries) {
  regionCoords[c.flag] = [c.latlng[0], c.latlng[1]];
  regionEnglishNames[c.flag] = c.name.common;
}

export function getCoords(regionEmoji: string): [number, number] {
  return regionCoords[regionEmoji] ?? [0, 0];
}

export function getRegionEnglishName(regionEmoji: string): string {
  return regionEnglishNames[regionEmoji] ?? '';
}
export default regionCoords;
