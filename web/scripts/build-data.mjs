// Turn the Databricks export (.export/) into the static data the website serves.
//
//   public/data/meta.json                     dates and counts for the whole site
//   public/data/search.json                   every area, for the search box
//   public/data/area/<type>/<slug>.json       one file per area page (stats, children, recent)
//   public/data/streets/<pcd>.json            streets in a postcode district
//   public/data/sales/<pcd>/<sector>.json     every sale in a postcode sector (e.g. S10 2)
//   public/downloads/*.csv(.gz)               open data downloads
//   .generated/areas.json                     list of all areas, read by the page builders
//
// Sales arrive sorted by postcode, so each postcode sector is written as soon as the stream
// moves past it: memory stays flat however many years of sales the export holds.

import { createReadStream, createWriteStream } from "node:fs";
import { mkdir, readFile, rm, writeFile } from "node:fs/promises";
import path from "node:path";
import readline from "node:readline";
import { createGunzip } from "node:zlib";

const root = path.resolve(import.meta.dirname, "..");
const exportDir = path.join(root, ".export");
const publicData = path.join(root, "public", "data");
const downloads = path.join(root, "public", "downloads");
const generated = path.join(root, ".generated");

const MIN_SALES_FOR_CHANGE = 10; // fewer sales than this: no % change (too noisy)
const RECENT_SALES = 15;

// ---------- names and slugs ----------

const SMALL = new Set(["of", "and", "upon", "on", "the", "in", "le", "under", "with", "by", "next", "en", "y"]);

export function titleCase(raw) {
  if (!raw) return raw;
  let s = raw.trim();
  // Land Registry writes some councils as "BRISTOL, CITY OF"
  const m = s.match(/^(.*), (CITY OF|COUNTY OF|CITY AND COUNTY OF)$/);
  if (m) s = `${m[2]} ${m[1]}`;
  return s
    .toLowerCase()
    .split(/(\s+|-)/)
    .map((w, i) => {
      if (i > 0 && SMALL.has(w)) return w;
      return w.replace(/^(\p{L})/u, (c) => c.toUpperCase()).replace(/'(\p{L})/u, (_, c) => "'" + c.toUpperCase());
    })
    .join("");
}

function slugify(s) {
  return s
    .toLowerCase()
    .replace(/&/g, " and ")
    .replace(/[^a-z0-9]+/g, "-")
    .replace(/^-|-$/g, "");
}

const TYPE_DIR = { country: "country", county: "county", district: "district", postcode_district: "postcode" };

// ---------- CSV (Spark: quoteAll, "" escapes) ----------

function parseCsvLine(line) {
  const out = [];
  let i = 0;
  while (i < line.length) {
    if (line[i] === '"') {
      let val = "";
      i++;
      for (;;) {
        const q = line.indexOf('"', i);
        if (q === -1) throw new Error(`Unclosed quote: ${line}`);
        val += line.slice(i, q);
        if (line[q + 1] === '"') {
          val += '"';
          i = q + 2;
        } else {
          i = q + 1;
          break;
        }
      }
      out.push(val);
      if (line[i] === ",") i++;
    } else {
      const c = line.indexOf(",", i);
      const end = c === -1 ? line.length : c;
      out.push(line.slice(i, end));
      i = end + 1;
    }
  }
  if (line.endsWith(",")) out.push("");
  return out;
}

async function* csvRows(files) {
  for (const rel of files) {
    const rl = readline.createInterface({
      input: createReadStream(path.join(exportDir, rel)).pipe(createGunzip()),
      crlfDelay: Infinity,
    });
    let header = null;
    for await (const line of rl) {
      if (!line) continue;
      const cells = parseCsvLine(line);
      if (!header) {
        header = cells;
        continue;
      }
      const row = {};
      header.forEach((h, i) => (row[h] = cells[i] ?? ""));
      yield row;
    }
  }
}

// ---------- helpers ----------

async function writeJson(file, data) {
  await mkdir(path.dirname(file), { recursive: true });
  await writeFile(file, JSON.stringify(data));
}

const num = (s) => (s === "" || s == null ? null : Number(s));

function pctChange(now, before) {
  if (!now || !before || now[0] < MIN_SALES_FOR_CHANGE || before[0] < MIN_SALES_FOR_CHANGE) return null;
  return Math.round(((now[2] - before[2]) / before[2]) * 1000) / 10;
}

// ---------- main ----------

async function main() {
  const manifest = JSON.parse(await readFile(path.join(exportDir, "latest.json"), "utf8"));
  console.log(`Building site data from export ${manifest.run_id}`);
  await rm(publicData, { recursive: true, force: true });
  await rm(downloads, { recursive: true, force: true });
  await mkdir(generated, { recursive: true });
  await mkdir(downloads, { recursive: true });

  // 1. Areas
  const areas = new Map(); // key "type|code"
  for await (const r of csvRows(manifest.files.areas)) {
    const type = r.area_type;
    const name =
      type === "postcode_district" ? r.area_code : type === "country" ? r.area_name : titleCase(r.area_name);
    areas.set(`${type}|${r.area_code}`, {
      type,
      code: r.area_code,
      slug: type === "country" ? "england-and-wales" : slugify(r.area_code),
      name,
      mainTown: r.main_town ? titleCase(r.main_town) : null,
      parentDistrictCode: r.parent_district || null,
      parentCountyCode: r.parent_county || null,
      stats: {},
    });
  }
  // county and council names can be identical (e.g. a unitary authority), but they live
  // under different URL prefixes, so slugs only need to be unique within a type
  const seen = new Set();
  for (const a of areas.values()) {
    const k = `${a.type}|${a.slug}`;
    if (seen.has(k)) a.slug = `${a.slug}-${slugify(a.code)}`;
    seen.add(k);
  }

  // 2. Stats: stats[period][property_type][new_build] = [n, p25, median, p75, mean]
  let statRows = 0;
  for await (const r of csvRows(manifest.files.area_stats)) {
    const a = areas.get(`${r.area_type}|${r.area_code}`);
    if (!a) continue;
    const byPeriod = (a.stats[r.period] ??= {});
    const byType = (byPeriod[r.property_type] ??= {});
    byType[r.new_build] = [
      num(r.sales_count),
      num(r.p25_price_gbp),
      num(r.median_price_gbp),
      num(r.p75_price_gbp),
      num(r.mean_price_gbp),
    ];
    statRows++;
  }
  console.log(`  ${areas.size} areas, ${statRows} stat rows`);

  const ref = (type, code) => {
    const a = code && areas.get(`${type}|${code}`);
    return a ? { type: a.type, slug: a.slug, name: a.name } : null;
  };
  const headline = (a) => {
    const now = a.stats.L12M?.ALL?.ALL ?? null;
    const before = a.stats.P12M?.ALL?.ALL ?? null;
    return { n: now?.[0] ?? 0, median: now?.[2] ?? null, changePct: pctChange(now, before) };
  };

  // 3. Sales: stream once, writing sector files, street indexes and recent sales
  const pcdStreets = new Map(); // pcd -> Map(street|town -> entry)
  const recent = new Map(); // pcd -> [[date, row]]
  let current = null; // { sector, pcd, rows, streets, localities, towns }
  let salesCount = 0;
  let skipped = 0;
  const sectorsByPcd = new Map();
  const written = new Set();

  async function flush() {
    if (!current) return;
    const file = path.join(publicData, "sales", current.pcd.toLowerCase(), `${current.sectorDigit}.json`);
    let payload = {
      sector: current.sector,
      streets: current.streets.list,
      localities: current.localities.list,
      towns: current.towns.list,
      sales: current.rows,
    };
    if (written.has(file)) {
      // the sector was split across two export files: merge with what was written
      const prev = JSON.parse(await readFile(file, "utf8"));
      const remap = (list, prevList) => prevList.map((v) => list.indexOf(v));
      const streets = [...new Set([...prev.streets, ...payload.streets])];
      const localities = [...new Set([...prev.localities, ...payload.localities])];
      const towns = [...new Set([...prev.towns, ...payload.towns])];
      const fix = (rows, src) => {
        const s = remap(streets, src.streets);
        const l = remap(localities, src.localities);
        const t = remap(towns, src.towns);
        return rows.map((r) => [r[0], s[r[1]], r[2], r[3], r[4], r[5], r[6], r[7], r[8], r[9], l[r[10]], t[r[11]]]);
      };
      payload = { sector: current.sector, streets, localities, towns, sales: [...fix(prev.sales, prev), ...fix(payload.sales, payload)] };
    }
    await writeJson(file, payload);
    written.add(file);
    current = null;
  }

  const indexer = () => {
    const map = new Map();
    const list = [];
    return {
      list,
      idx(v) {
        if (!v) return -1;
        let i = map.get(v);
        if (i === undefined) {
          i = list.length;
          list.push(v);
          map.set(v, i);
        }
        return i;
      },
    };
  };

  // a real postcode with plenty of sales, for the search box examples
  const EXAMPLE_DISTRICTS = ["S10", "LS6", "BS7", "M20", "CF14"];
  let example = { postcode: null, n: 0, pref: 99 };
  let pcCount = { postcode: null, n: 0 };
  const POSTCODE = /^([A-Z]{1,2}\d[A-Z\d]?) (\d)([A-Z]{2})$/;
  for await (const r of csvRows(manifest.files.sales)) {
    const m = POSTCODE.exec(r.postcode);
    if (!m) {
      skipped++;
      continue;
    }
    const [, pcd, sectorDigit, unit] = m;
    if (pcCount.postcode !== r.postcode) pcCount = { postcode: r.postcode, n: 0 };
    if (r.property_type !== "F") pcCount.n++; // a street of houses makes a better example than a block of flats
    const pref = EXAMPLE_DISTRICTS.indexOf(pcd);
    if (pref !== -1 && (pref < example.pref || (pref === example.pref && pcCount.n > example.n)) && r.transfer_date >= manifest.latest_12_months.start) {
      example = { postcode: r.postcode, n: pcCount.n, pref };
    }
    const sector = `${pcd} ${sectorDigit}`;
    if (!current || current.sector !== sector) {
      await flush();
      current = { sector, pcd, sectorDigit, rows: [], streets: indexer(), localities: indexer(), towns: indexer() };
      if (!sectorsByPcd.has(pcd)) sectorsByPcd.set(pcd, new Set());
      sectorsByPcd.get(pcd).add(sectorDigit);
    }
    const price = Number(r.price_gbp);
    const row = [
      unit,
      current.streets.idx(r.street),
      r.paon,
      r.saon,
      price,
      r.transfer_date,
      r.property_type,
      r.is_new_build,
      r.tenure,
      r.ppd_category,
      current.localities.idx(r.locality),
      current.towns.idx(r.town_city),
    ];
    current.rows.push(row);
    salesCount++;

    if (r.street) {
      if (!pcdStreets.has(pcd)) pcdStreets.set(pcd, new Map());
      const key = `${r.street}|${r.town_city}`;
      const streets = pcdStreets.get(pcd);
      let e = streets.get(key);
      if (!e) {
        e = { street: r.street, town: r.town_city, sectors: new Set(), n: 0, last: "" };
        streets.set(key, e);
      }
      e.sectors.add(sectorDigit);
      e.n++;
      if (r.transfer_date > e.last) e.last = r.transfer_date;
    }

    if (r.ppd_category === "A") {
      let list = recent.get(pcd);
      if (!list) recent.set(pcd, (list = []));
      if (list.length < RECENT_SALES || r.transfer_date > list[list.length - 1][5]) {
        list.push([r.postcode, r.paon, r.saon, r.street, price, r.transfer_date, r.property_type, r.is_new_build]);
        list.sort((a, b) => (a[5] < b[5] ? 1 : a[5] > b[5] ? -1 : 0));
        if (list.length > RECENT_SALES) list.pop();
      }
    }
  }
  await flush();
  console.log(`  ${salesCount} sales in ${written.size} postcode sectors (${skipped} without a valid postcode)`);

  for (const [pcd, streets] of pcdStreets) {
    const list = [...streets.values()]
      .sort((a, b) => a.street.localeCompare(b.street))
      .map((e) => [titleCase(e.street), titleCase(e.town), [...e.sectors].sort(), e.n, e.last]);
    await writeJson(path.join(publicData, "streets", `${pcd.toLowerCase()}.json`), list);
  }

  // 4. Area pages
  const all = [...areas.values()];
  const childrenOf = (a) => {
    if (a.type === "country") return all.filter((c) => c.type === "county");
    if (a.type === "county") return all.filter((c) => c.type === "district" && c.parentCountyCode === a.code);
    if (a.type === "district") return all.filter((c) => c.type === "postcode_district" && c.parentDistrictCode === a.code);
    return [];
  };

  const ranks = {};
  for (const type of ["district", "postcode_district"]) {
    const list = all.filter((a) => a.type === type && headline(a).n >= MIN_SALES_FOR_CHANGE);
    const byPrice = [...list].sort((a, b) => headline(b).median - headline(a).median);
    const byGrowth = list.filter((a) => headline(a).changePct != null).sort((a, b) => headline(b).changePct - headline(a).changePct);
    byPrice.forEach((a, i) => ((ranks[`${type}|${a.code}`] ??= {}).price = [i + 1, byPrice.length]));
    byGrowth.forEach((a, i) => ((ranks[`${type}|${a.code}`] ??= {}).growth = [i + 1, byGrowth.length]));
  }

  const index = [];
  for (const a of all) {
    const h = headline(a);
    const key = `${a.type}|${a.code}`;
    const page = {
      type: a.type,
      slug: a.slug,
      code: a.code,
      name: a.name,
      mainTown: a.mainTown,
      parentDistrict: a.type === "postcode_district" ? ref("district", a.parentDistrictCode) : null,
      parentCounty: ["district", "postcode_district"].includes(a.type) ? ref("county", a.parentCountyCode) : null,
      headline: h,
      rank: ranks[key] ?? null,
      stats: a.stats,
      children: childrenOf(a)
        .map((c) => ({ type: c.type, slug: c.slug, name: c.name, mainTown: c.mainTown, ...headline(c) }))
        .sort((x, y) => (y.median ?? 0) - (x.median ?? 0)),
      recent: a.type === "postcode_district" ? recent.get(a.code) ?? [] : [],
      sectors: a.type === "postcode_district" ? [...(sectorsByPcd.get(a.code) ?? [])].sort() : [],
      streetCount: a.type === "postcode_district" ? pcdStreets.get(a.code)?.size ?? 0 : 0,
    };
    await writeJson(path.join(publicData, "area", TYPE_DIR[a.type], `${a.slug}.json`), page);
    index.push({
      type: a.type,
      code: a.code,
      slug: a.slug,
      name: a.name,
      mainTown: a.mainTown,
      parent: page.parentDistrict?.name ?? page.parentCounty?.name ?? null,
      ...h,
    });
  }
  await writeJson(path.join(generated, "areas.json"), index);

  // search index: [kind, slug, name, hint]
  const kind = { county: "c", district: "d", postcode_district: "p" };
  await writeJson(
    path.join(publicData, "search.json"),
    index
      .filter((a) => kind[a.type])
      .map((a) => [kind[a.type], a.slug, a.name, a.type === "postcode_district" ? a.mainTown : a.parent]),
  );

  const meta = {
    runId: manifest.run_id,
    generatedAt: manifest.generated_at,
    firstSaleDate: manifest.first_sale_date,
    lastSaleDate: manifest.last_sale_date,
    latest12Months: manifest.latest_12_months,
    salesCount,
    areaCounts: Object.fromEntries(
      ["county", "district", "postcode_district"].map((t) => [t, all.filter((a) => a.type === t).length]),
    ),
    sectorCount: written.size,
    examples: {
      postcode: example.postcode,
      district: index.find((a) => a.type === "district" && a.code === "MANCHESTER") ??
        [...index].filter((a) => a.type === "district").sort((a, b) => b.n - a.n)[0] ?? null,
      postcodeDistrict: index.find((a) => a.type === "postcode_district" && a.code === "CF10") ??
        [...index].filter((a) => a.type === "postcode_district").sort((a, b) => b.n - a.n)[0] ?? null,
      county: index.find((a) => a.type === "county" && a.code === "DEVON") ??
        [...index].filter((a) => a.type === "county").sort((a, b) => b.n - a.n)[0] ?? null,
    },
  };
  await writeJson(path.join(publicData, "meta.json"), meta);
  await writeJson(path.join(generated, "meta.json"), meta);

  // 5. Downloads
  const csvCell = (v) => (v == null ? "" : /[",\n]/.test(String(v)) ? `"${String(v).replace(/"/g, '""')}"` : String(v));
  const latest = createWriteStream(path.join(downloads, "area-prices-latest.csv"));
  latest.write(
    "area_type,area_code,area_name,main_town,parent,sales_last_12_months,median_price_gbp,change_vs_previous_12_months_pct\n",
  );
  for (const a of index.filter((x) => x.type !== "country")) {
    latest.write(
      [a.type, a.code, a.name, a.mainTown, a.parent, a.n, a.median, a.changePct]
        .map(csvCell)
        .join(",") + "\n",
    );
  }
  await new Promise((r) => latest.end(r));

  // full Gold area statistics: gzip members can be concatenated, but each part has its
  // own header, so rebuild it as one file with a single header
  const statsOut = createWriteStream(path.join(downloads, "area-price-statistics.csv"));
  const statsHeader = [
    "area_type",
    "area_code",
    "period",
    "period_start",
    "period_end",
    "property_type",
    "new_build",
    "sales_count",
    "p25_price_gbp",
    "median_price_gbp",
    "p75_price_gbp",
    "mean_price_gbp",
  ];
  statsOut.write(statsHeader.join(",") + "\n");
  for await (const r of csvRows(manifest.files.area_stats)) {
    if (!statsOut.write(statsHeader.map((h) => csvCell(r[h])).join(",") + "\n")) {
      await new Promise((res) => statsOut.once("drain", res));
    }
  }
  await new Promise((r) => statsOut.end(r));

  console.log(`  wrote ${index.length} area pages, meta, search index and downloads`);
}

main().catch((err) => {
  console.error(err);
  process.exit(1);
});
