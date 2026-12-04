import type { AreaRef, AreaType } from "./types";

const gbpFmt = new Intl.NumberFormat("en-GB", { style: "currency", currency: "GBP", maximumFractionDigits: 0 });

export function gbp(n: number | null | undefined): string {
  return n == null ? "–" : gbpFmt.format(n);
}

/** £245k / £1.2m: for chart axes and tight spaces */
export function gbpShort(n: number | null | undefined): string {
  if (n == null) return "–";
  if (n >= 1_000_000) return `£${(n / 1_000_000).toFixed(n >= 10_000_000 ? 0 : 1).replace(/\.0$/, "")}m`;
  if (n >= 1_000) return `£${Math.round(n / 1_000)}k`;
  return `£${n}`;
}

export function pct(n: number | null | undefined, signed = true): string {
  if (n == null) return "–";
  const s = `${Math.abs(n).toFixed(1)}%`;
  if (!signed || n === 0) return s;
  return n > 0 ? `+${s}` : `−${s}`;
}

export function int(n: number | null | undefined): string {
  return n == null ? "–" : n.toLocaleString("en-GB");
}

export function monthYear(iso: string): string {
  return new Date(iso + "T00:00:00Z").toLocaleDateString("en-GB", { month: "long", year: "numeric", timeZone: "UTC" });
}

export function shortDate(iso: string): string {
  return new Date(iso + "T00:00:00Z").toLocaleDateString("en-GB", {
    day: "numeric",
    month: "short",
    year: "numeric",
    timeZone: "UTC",
  });
}

export const PROPERTY_TYPES: Record<string, string> = {
  D: "Detached",
  S: "Semi-detached",
  T: "Terraced",
  F: "Flat",
  O: "Other",
};

export const TENURE: Record<string, string> = { F: "Freehold", L: "Leasehold", U: "Unknown" };

export function areaHref(a: { type: AreaType; slug: string }): string {
  switch (a.type) {
    case "country":
      return "/";
    case "county":
      return `/county/${a.slug}/`;
    case "district":
      return `/area/${a.slug}/`;
    case "postcode_district":
      return `/postcode/${a.slug}/`;
  }
}

export const AREA_KIND: Record<AreaType, string> = {
  country: "Country",
  county: "County",
  district: "Council area",
  postcode_district: "Postcode district",
};

export function areaTitle(a: AreaRef & { mainTown?: string | null }): string {
  return a.type === "postcode_district" && a.mainTown ? `${a.name}, ${a.mainTown}` : a.name;
}

/** "12 Example Road" from paon/saon/street, in title case */
export function address(paon: string, saon: string, street: string): string {
  const tc = (s: string) =>
    s.toLowerCase().replace(/(^|[\s,/-])(\p{L})/gu, (_, sep, c) => sep + c.toUpperCase());
  return [saon && tc(saon), [paon && tc(paon), street && tc(street)].filter(Boolean).join(" ")]
    .filter(Boolean)
    .join(", ");
}

/** "S10 2TN" -> { pcd: "S10", sector: "2", full: "S10 2TN" }; null when not a postcode */
export function parsePostcode(input: string): { pcd: string; sector: string | null; full: string | null } | null {
  const s = input.toUpperCase().replace(/[^A-Z0-9]/g, "");
  const full = /^([A-Z]{1,2}\d[A-Z\d]?)(\d)([A-Z]{2})$/.exec(s);
  if (full) return { pcd: full[1], sector: full[2], full: `${full[1]} ${full[2]}${full[3]}` };
  const sector = /^([A-Z]{1,2}\d[A-Z\d]?)(\d)$/.exec(input.toUpperCase().trim().replace(/\s+/, " ").replace(" ", ""));
  if (sector && /\s/.test(input.trim())) return { pcd: sector[1], sector: sector[2], full: null };
  const district = /^([A-Z]{1,2}\d[A-Z\d]?)$/.exec(s);
  if (district) return { pcd: district[1], sector: null, full: null };
  return null;
}
