import "server-only";
import { readFileSync } from "node:fs";
import path from "node:path";
import type { AreaPage, AreaSummary, AreaType, Meta } from "./types";

// Read at build time only: the files come from scripts/build-data.mjs.
const root = process.cwd();
const DIR: Record<AreaType, string> = {
  country: "country",
  county: "county",
  district: "district",
  postcode_district: "postcode",
};

function json<T>(file: string): T {
  return JSON.parse(readFileSync(file, "utf8")) as T;
}

let areasCache: AreaSummary[] | null = null;
export function getAreas(): AreaSummary[] {
  return (areasCache ??= json<AreaSummary[]>(path.join(root, ".generated", "areas.json")));
}

export function getAreasOfType(type: AreaType): AreaSummary[] {
  return getAreas().filter((a) => a.type === type);
}

export function getArea(type: AreaType, slug: string): AreaPage {
  return json<AreaPage>(path.join(root, "public", "data", "area", DIR[type], `${slug}.json`));
}

export function getMeta(): Meta {
  return json<Meta>(path.join(root, ".generated", "meta.json"));
}
