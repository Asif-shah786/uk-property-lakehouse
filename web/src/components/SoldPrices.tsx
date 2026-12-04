"use client";

import Link from "next/link";
import { useSearchParams } from "next/navigation";
import { useEffect, useMemo, useState } from "react";
import SearchBox from "@/components/SearchBox";
import { address, gbp, gbpShort, int, parsePostcode, pct, PROPERTY_TYPES, shortDate, TENURE } from "@/lib/format";
import type { AreaPage, SaleRow, SectorFile } from "@/lib/types";

interface Sale {
  postcode: string;
  street: string;
  locality: string;
  town: string;
  paon: string;
  saon: string;
  price: number;
  date: string;
  type: string;
  newBuild: boolean;
  tenure: string;
  category: string;
}

interface Home {
  key: string;
  label: string;
  postcode: string;
  street: string;
  sales: Sale[];
}

function expand(file: SectorFile): Sale[] {
  const pcd = file.sector.split(" ")[0];
  return file.sales.map((r: SaleRow) => ({
    postcode: `${pcd} ${r[0].length === 2 ? file.sector.split(" ")[1] + r[0] : r[0]}`,
    street: file.streets[r[1]] ?? "",
    paon: r[2],
    saon: r[3],
    price: r[4],
    date: r[5],
    type: r[6],
    newBuild: r[7] === "Y",
    tenure: r[8],
    category: r[9],
    locality: file.localities[r[10]] ?? "",
    town: file.towns[r[11]] ?? "",
  }));
}

function paonOrder(p: string) {
  const m = /(\d+)/.exec(p);
  return m ? Number(m[1]) : Number.MAX_SAFE_INTEGER;
}

function groupHomes(sales: Sale[]): Home[] {
  const map = new Map<string, Home>();
  for (const s of sales) {
    const key = `${s.postcode}|${s.street}|${s.paon}|${s.saon}`;
    let h = map.get(key);
    if (!h) {
      h = { key, label: address(s.paon, s.saon, s.street), postcode: s.postcode, street: s.street, sales: [] };
      map.set(key, h);
    }
    h.sales.push(s);
  }
  const homes = [...map.values()];
  homes.forEach((h) => h.sales.sort((a, b) => (a.date < b.date ? 1 : -1)));
  return homes.sort(
    (a, b) =>
      a.street.localeCompare(b.street) ||
      paonOrder(a.sales[0].paon) - paonOrder(b.sales[0].paon) ||
      a.label.localeCompare(b.label, "en", { numeric: true }),
  );
}

const titleCase = (s: string) => s.toLowerCase().replace(/(^|[\s-])(\p{L})/gu, (_, a, c) => a + c.toUpperCase());

export default function SoldPrices() {
  const params = useSearchParams();
  const raw = params.get("postcode") ?? "";
  const streetParam = params.get("street");
  const extraSectors = params.get("sectors")?.split(",").filter(Boolean) ?? [];
  const parsed = raw ? parsePostcode(raw) : null;

  const [state, setState] = useState<{ status: "idle" | "loading" | "ready" | "missing"; sales: Sale[]; area: AreaPage | null }>({
    status: "idle",
    sales: [],
    area: null,
  });
  const [filter, setFilter] = useState("");

  const sectorKey = parsed?.sector ? `${parsed.pcd}|${[parsed.sector, ...extraSectors].join(",")}` : "";

  useEffect(() => {
    if (!sectorKey) return;
    const [pcd, list] = sectorKey.split("|");
    const sectors = [...new Set(list.split(","))];
    let cancelled = false;
    setState({ status: "loading", sales: [], area: null });
    Promise.all([
      ...sectors.map((s) =>
        fetch(`/data/sales/${pcd.toLowerCase()}/${s}.json`).then((r) => (r.ok ? (r.json() as Promise<SectorFile>) : null)),
      ),
    ])
      .then(async (files) => {
        const found = files.filter(Boolean) as SectorFile[];
        const area = await fetch(`/data/area/postcode/${pcd.toLowerCase()}.json`)
          .then((r) => (r.ok ? (r.json() as Promise<AreaPage>) : null))
          .catch(() => null);
        if (cancelled) return;
        setState({ status: found.length ? "ready" : "missing", sales: found.flatMap(expand), area });
      })
      .catch(() => !cancelled && setState({ status: "missing", sales: [], area: null }));
    return () => {
      cancelled = true;
    };
  }, [sectorKey]);

  const view = useMemo(() => {
    let sales = state.sales;
    if (streetParam) sales = sales.filter((s) => s.street.toUpperCase() === streetParam.toUpperCase());
    const exact = parsed?.full ? sales.filter((s) => s.postcode === parsed.full) : [];
    const exactStreets = new Set(exact.map((s) => s.street));
    const nearby = parsed?.full
      ? sales.filter((s) => s.postcode !== parsed.full && exactStreets.has(s.street))
      : [];
    return { all: sales, exact: groupHomes(exact), nearby: groupHomes(nearby) };
  }, [state.sales, streetParam, parsed?.full]);

  if (!raw) {
    return (
      <Intro />
    );
  }
  if (!parsed?.sector) {
    if (parsed?.pcd) {
      return (
        <Shell title={`Sold prices in ${parsed.pcd}`}>
          <p>
            Enter a full postcode to see sales on your street, or open the{" "}
            <Link href={`/postcode/${parsed.pcd.toLowerCase()}/#streets`}>{parsed.pcd} area page</Link> and pick a street.
          </p>
        </Shell>
      );
    }
    return (
      <Shell title="Postcode not recognised">
        <p>“{raw}” does not look like a postcode in England or Wales. Try one like S10 2TN.</p>
      </Shell>
    );
  }

  const sectorName = `${parsed.pcd} ${parsed.sector}`;
  const title = streetParam
    ? `Sold prices on ${titleCase(streetParam)}`
    : parsed.full
      ? `Sold prices in ${parsed.full}`
      : `Sold prices in ${sectorName}`;

  if (state.status === "loading" || state.status === "idle") {
    return (
      <Shell title={title}>
        <p className="muted">Loading sales…</p>
      </Shell>
    );
  }
  if (state.status === "missing") {
    return (
      <Shell title={title}>
        <p>
          No sales are recorded for postcode sector {sectorName}. Check the postcode, or{" "}
          <Link href={`/postcode/${parsed.pcd.toLowerCase()}/`}>see prices across {parsed.pcd}</Link>.
        </p>
      </Shell>
    );
  }

  const town = state.sales.find((s) => s.town)?.town;
  const sectorHomes = !parsed.full ? groupHomes(view.all) : [];
  const f = filter.trim().toLowerCase();
  const filteredSector = f
    ? sectorHomes.filter((h) => h.label.toLowerCase().includes(f) || h.postcode.toLowerCase().includes(f))
    : sectorHomes;

  return (
    <Shell
      title={title}
      sub={
        <>
          {town && <>{titleCase(town)} · </>}
          <Link href={`/postcode/${parsed.pcd.toLowerCase()}/`}>House prices in {parsed.pcd}</Link>
        </>
      }
    >
      <div className="stack">
        {parsed.full && (
          <div className="card">
            <h2>{view.exact.length ? `Homes in ${parsed.full}` : `No sales recorded at ${parsed.full}`}</h2>
            <div className="sub">
              {view.exact.length
                ? `${int(view.exact.reduce((n, h) => n + h.sales.length, 0))} sales at ${int(view.exact.length)} addresses`
                : "This postcode may be new, or no home here has sold since records began. Nearby sales are below."}
            </div>
            {view.exact.length > 0 && <HomesTable homes={view.exact} />}
          </div>
        )}

        <FairPrice sales={state.sales} sector={sectorName} area={state.area} />

        {parsed.full && view.nearby.length > 0 && (
          <div className="card">
            <h2>Elsewhere on the same street</h2>
            <div className="sub">Other postcodes on {[...new Set(view.nearby.map((h) => titleCase(h.street)))].join(", ")}</div>
            <HomesTable homes={view.nearby} showPostcode limit={40} />
          </div>
        )}

        {!parsed.full && (
          <div className="card">
            <h2>
              {int(sectorHomes.length)} homes, {int(view.all.length)} sales
            </h2>
            <div className="sub">Every recorded sale{streetParam ? ` on ${titleCase(streetParam)}` : ` in ${sectorName}`}, by address</div>
            <input
              className="filter"
              placeholder="Filter by house number, street or postcode"
              value={filter}
              onChange={(e) => setFilter(e.target.value)}
              style={{ marginBottom: 12 }}
              aria-label="Filter addresses"
            />
            <HomesTable homes={filteredSector} showPostcode limit={f ? 400 : 150} />
          </div>
        )}

        {!parsed.full && !streetParam && (
          <p className="small muted">
            Tip: enter a full postcode such as {sectorName}
            {view.all[0]?.postcode.slice(-2) ?? "AA"} to jump straight to one street.
          </p>
        )}
      </div>
    </Shell>
  );
}

function Shell({ title, sub, children }: { title: string; sub?: React.ReactNode; children: React.ReactNode }) {
  return (
    <>
      <section className="hero hero-compact">
        <div className="wrap">
          <div className="kicker">Sold prices</div>
          <h1>{title}</h1>
          {sub && <div className="crumbs" style={{ marginTop: 4 }}>{sub}</div>}
          <SearchBox placeholder="Search another postcode" />
        </div>
      </section>
      <div className="wrap section">{children}</div>
    </>
  );
}

function Intro() {
  return (
    <Shell title="What did homes on your street sell for?">
      <div className="prose">
        <p>
          Enter a postcode above to see every sale registered with HM Land Registry on that street: the address, the date,
          the price, and what kind of home it was. Then check whether an asking price is in line with what similar homes
          nearby actually sold for.
        </p>
        <p className="muted small">
          Sales take a few weeks to appear after completion. Scotland and Northern Ireland are not covered: Land Registry
          data is for England and Wales.
        </p>
      </div>
    </Shell>
  );
}

function HomesTable({ homes, showPostcode = false, limit = 100 }: { homes: Home[]; showPostcode?: boolean; limit?: number }) {
  const [all, setAll] = useState(false);
  const shown = all ? homes : homes.slice(0, limit);
  return (
    <>
      <div className="table-wrap">
        <table className="data">
          <thead>
            <tr>
              <th>Address</th>
              <th>Sold</th>
              <th className="r">Price</th>
              <th>Details</th>
            </tr>
          </thead>
          <tbody>
            {shown.map((h) =>
              h.sales.map((s, i) => (
                <tr key={`${h.key}-${i}`}>
                  <td>
                    {i === 0 ? (
                      <>
                        <strong style={{ fontWeight: 600 }}>{h.label || "(no number)"}</strong>
                        {showPostcode && <span className="muted small">, {h.postcode}</span>}
                      </>
                    ) : (
                      <span className="muted small">earlier sale</span>
                    )}
                  </td>
                  <td className="num">{shortDate(s.date)}</td>
                  <td className="r">
                    {gbp(s.price)}
                    {i < h.sales.length - 1 && <Growth from={h.sales[i + 1]} to={s} />}
                  </td>
                  <td className="small">
                    {PROPERTY_TYPES[s.type] ?? s.type} · {TENURE[s.tenure] ?? s.tenure}{" "}
                    {s.newBuild && <span className="pill new">New build</span>}{" "}
                    {s.category === "B" && (
                      <span className="pill b" title="Repossession, buy-to-let mortgage or sale to a company (PPD category B)">
                        Other sale type
                      </span>
                    )}
                  </td>
                </tr>
              )),
            )}
          </tbody>
        </table>
      </div>
      {homes.length > limit && (
        <button className="btn ghost" style={{ marginTop: 12 }} onClick={() => setAll((v) => !v)}>
          {all ? "Show fewer" : `Show all ${int(homes.length)} addresses`}
        </button>
      )}
    </>
  );
}

function Growth({ from, to }: { from: Sale; to: Sale }) {
  const p = Math.round(((to.price - from.price) / from.price) * 1000) / 10;
  const years = (Date.parse(to.date) - Date.parse(from.date)) / (365.25 * 864e5);
  return (
    <div className="tiny muted" title={`Since the sale on ${shortDate(from.date)}`}>
      {pct(p)} in {years < 1 ? `${Math.max(1, Math.round(years * 12))} mo` : `${years.toFixed(years < 10 ? 1 : 0)} yrs`}
    </div>
  );
}

/** Compare a price with similar homes sold recently in the same postcode sector. */
function FairPrice({ sales, sector, area }: { sales: Sale[]; sector: string; area: AreaPage | null }) {
  const [type, setType] = useState("S");
  const [priceText, setPriceText] = useState("");
  const price = Number(priceText.replace(/[^0-9.]/g, "")) * (/k$/i.test(priceText.trim()) ? 1000 : 1);

  const lastDate = sales.reduce((m, s) => (s.date > m ? s.date : m), "");
  const comps = useMemo(() => {
    if (!lastDate) return [];
    const since = new Date(lastDate);
    since.setUTCFullYear(since.getUTCFullYear() - 2);
    const cutoff = since.toISOString().slice(0, 10);
    return sales
      .filter((s) => s.type === type && s.category === "A" && s.date >= cutoff)
      .map((s) => s.price)
      .sort((a, b) => a - b);
  }, [sales, type, lastDate]);

  const pcdStat = area?.stats.L12M?.[type]?.ALL;
  const median = comps.length ? comps[Math.floor((comps.length - 1) / 2)] : null;
  const below = price > 0 ? comps.filter((p) => p < price).length : 0;
  const share = comps.length ? Math.round((below / comps.length) * 100) : null;

  return (
    <div className="card">
      <h2>Is this price fair?</h2>
      <div className="sub">
        Compare an asking price or offer with what similar homes in {sector} sold for in the last two years
      </div>
      <div style={{ display: "flex", gap: 12, flexWrap: "wrap", alignItems: "flex-end" }}>
        <label className="field">
          Property type
          <select value={type} onChange={(e) => setType(e.target.value)}>
            {["D", "S", "T", "F"].map((t) => (
              <option key={t} value={t}>
                {PROPERTY_TYPES[t]}
              </option>
            ))}
          </select>
        </label>
        <label className="field">
          Price (£)
          <input inputMode="numeric" placeholder="e.g. 285,000" value={priceText} onChange={(e) => setPriceText(e.target.value)} />
        </label>
      </div>

      <div style={{ marginTop: 18 }}>
        {comps.length < 5 ? (
          <p className="small">
            Only {comps.length} {PROPERTY_TYPES[type].toLowerCase()} sale{comps.length === 1 ? "" : "s"} in {sector} in the last two
            years, too few to judge.
            {pcdStat && pcdStat[0] >= 10 && (
              <>
                {" "}
                Across {area!.name}, {PROPERTY_TYPES[type].toLowerCase()} homes sold for a median of <strong>{gbp(pcdStat[2])}</strong> in
                the last 12 months (middle half {gbpShort(pcdStat[1])}–{gbpShort(pcdStat[3])}).
              </>
            )}
          </p>
        ) : (
          <>
            <Strip comps={comps} price={price > 0 ? price : null} />
            <p className="small" style={{ marginTop: 12 }}>
              {int(comps.length)} {PROPERTY_TYPES[type].toLowerCase()} homes sold in {sector} in the last two years, for a median of{" "}
              <strong>{gbp(median)}</strong>.
              {price > 0 && share != null && (
                <>
                  {" "}
                  <strong>{gbp(price)}</strong> is more than {share}% of them paid
                  {share >= 90
                    ? ": at the top end. Check what makes this home special before paying it."
                    : share <= 10
                      ? ": at the bottom end. Worth asking why."
                      : share >= 65
                        ? ": above the typical price."
                        : share <= 35
                          ? ": below the typical price."
                          : ": in the typical range."}
                </>
              )}
            </p>
            <p className="tiny muted">
              A rough guide: it ignores size, condition and how prices moved over the two years. Compare with the actual homes
              listed on this page.
            </p>
          </>
        )}
      </div>
    </div>
  );
}

/** One dot per comparable sale on a price axis, with the entered price marked. */
function Strip({ comps, price }: { comps: number[]; price: number | null }) {
  const W = 640;
  const H = 64;
  const lo = comps[0];
  const hi = comps[comps.length - 1];
  const min = Math.min(lo, price ?? lo);
  const max = Math.max(hi, price ?? hi);
  const pad = (max - min) * 0.04 || 1;
  const x = (v: number) => 12 + ((v - (min - pad)) / (max - min + 2 * pad)) * (W - 24);
  return (
    <div className="chart">
      <svg viewBox={`0 0 ${W} ${H}`} role="img" aria-label={`Sale prices from ${gbp(lo)} to ${gbp(hi)}`}>
        <line x1={12} x2={W - 12} y1={30} y2={30} className="gridline" />
        {comps.map((p, i) => (
          <circle key={i} cx={x(p)} cy={30} r={4.5} fill="var(--series-1)" fillOpacity={0.45} stroke="var(--surface)" strokeWidth={1} />
        ))}
        {price != null && (
          <g>
            <line x1={x(price)} x2={x(price)} y1={10} y2={46} stroke="var(--series-2)" strokeWidth={2} />
            <circle cx={x(price)} cy={30} r={6} fill="var(--series-2)" stroke="var(--surface)" strokeWidth={2} />
          </g>
        )}
        <g className="axis">
          <text x={12} y={60}>
            {gbpShort(lo)}
          </text>
          <text x={W - 12} y={60} textAnchor="end">
            {gbpShort(hi)}
          </text>
          {price != null && (
            <text x={Math.min(Math.max(x(price), 40), W - 40)} y={8} textAnchor="middle" style={{ fill: "var(--ink)" }}>
              {gbpShort(price)}
            </text>
          )}
        </g>
      </svg>
    </div>
  );
}
