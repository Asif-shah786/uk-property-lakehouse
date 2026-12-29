// Shapes written by scripts/build-data.mjs

/** [sales count, 25th percentile, median, 75th percentile, mean] */
export type Stat = [number, number | null, number | null, number | null, number | null];
/** stats[period][propertyType | "ALL"][newBuild "Y" | "N" | "ALL"] */
export type Stats = Record<string, Record<string, Record<string, Stat>>>;

export type AreaType = "country" | "county" | "district" | "postcode_district";

export interface AreaRef {
  type: AreaType;
  slug: string;
  name: string;
}

export interface Headline {
  n: number;
  median: number | null;
  changePct: number | null;
}

export interface AreaSummary extends Headline {
  type: AreaType;
  code: string;
  slug: string;
  name: string;
  mainTown: string | null;
  parent: string | null;
}

export interface ChildArea extends Headline {
  type: AreaType;
  slug: string;
  name: string;
  mainTown: string | null;
}

/** [postcode, paon, saon, street, price, date, property type, new build Y/N] */
export type RecentSale = [string, string, string, string, number, string, string, string];

export interface AreaPage {
  type: AreaType;
  slug: string;
  code: string;
  name: string;
  mainTown: string | null;
  parentDistrict: AreaRef | null;
  parentCounty: AreaRef | null;
  headline: Headline;
  rank: { price?: [number, number]; growth?: [number, number] } | null;
  stats: Stats;
  children: ChildArea[];
  recent: RecentSale[];
  sectors: string[];
  streetCount: number;
}

export interface Meta {
  runId: string;
  generatedAt: string;
  firstSaleDate: string;
  lastSaleDate: string;
  latest12Months: { start: string; end: string };
  salesCount: number;
  areaCounts: Record<string, number>;
  sectorCount: number;
  examples: {
    postcode: string | null;
    district: AreaSummary | null;
    postcodeDistrict: AreaSummary | null;
    county: AreaSummary | null;
  };
}

/** [unit, streetIdx, paon, saon, price, date, type, newBuild, tenure, category, localityIdx, townIdx] */
export type SaleRow = [string, number, string, string, number, string, string, string, string, string, number, number];

export interface SectorFile {
  sector: string;
  streets: string[];
  localities: string[];
  towns: string[];
  sales: SaleRow[];
}

/** [street, town, sector digits, sales count, last sale date] */
export type StreetEntry = [string, string, string[], number, string];
