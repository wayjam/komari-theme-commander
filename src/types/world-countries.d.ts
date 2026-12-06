declare module 'world-countries' {
  interface Country {
    name: {
      common: string;
      official: string;
      native: Record<string, { official: string; common: string }>;
    };
    tld: string[];
    cca2: string;
    ccn3: string;
    cca3: string;
    cioc: string;
    independent: boolean;
    status: string;
    unMember: boolean;
    unRegionalGroup: string;
    currencies: Record<string, { name: string; symbol: string }>;
    idd: { root: string; suffixes: string[] };
    capital: string[];
    altSpellings: string[];
    region: string;
    subregion: string;
    languages: Record<string, string>;
    translations: Record<string, { official: string; common: string }>;
    latlng: [number, number];
    landlocked: boolean;
    borders: string[];
    area: number;
    flag: string;
    demonyms: Record<string, { f: string; m: string }>;
  }
  const countries: Country[];
  export default countries;
}
