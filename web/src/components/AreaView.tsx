import Link from "next/link";
import SearchBox from "@/components/SearchBox";
import TrendChart from "@/components/TrendChart";
import AreaTable from "@/components/AreaTable";
import StreetList from "@/components/StreetList";
import { address, AREA_KIND, areaHref, gbp, int, monthYear, pct, PROPERTY_TYPES, shortDate } from "@/lib/format";
import type { AreaPage, Meta, Stat } from "@/lib/types";

const MIN = 10;
const NB_MIN = 20; // new-build vs existing needs more sales per type to mean anything

function Delta({ v, suffix }: { v: number | null; suffix?: string }) {
  if (v == null) return <span className="muted">–</span>;
  const dir = v > 0 ? "up" : v < 0 ? "down" : "";
  return (
    <span className={`delta ${dir}`}>
      <span aria-hidden>{v > 0 ? "▲ " : v < 0 ? "▼ " : ""}</span>
      {pct(v)}
      {suffix}
    </span>
  );
}

export function headlineFor(area: AreaPage) {
  const now = area.stats.L12M?.ALL?.ALL;
  const prev = area.stats.P12M?.ALL?.ALL;
  return { now, prev };
}

export default function AreaView({ area, meta }: { area: AreaPage; meta: Meta }) {
  const { now } = headlineFor(area);
  const l12 = area.stats.L12M ?? {};
  const p12 = area.stats.P12M ?? {};
  const periodLabel = `${monthYear(meta.latest12Months.start)} to ${monthYear(meta.latest12Months.end)}`;
  const place = area.type === "postcode_district" && area.mainTown ? `${area.name} (${area.mainTown})` : area.name;

  const typeRows = ["D", "S", "T", "F"]
    .map((t) => ({ t, s: l12[t]?.ALL as Stat | undefined, prev: p12[t]?.ALL as Stat | undefined }))
    .filter((r) => r.s && r.s[0] >= 3);
  const maxType = Math.max(...typeRows.map((r) => r.s![2] ?? 0), 1);

  // New-build premium, like for like: new vs existing within each property type, averaged
  // with weights = new-build sales of that type (so a flat-heavy new-build market is not
  // compared with existing detached houses). Latest 12 months, else the latest year with data.
  const nb = (() => {
    const periods = ["L12M", ...Object.keys(area.stats).filter((p) => /^\d{4}$/.test(p)).sort().reverse()];
    for (const p of periods) {
      let weight = 0;
      let sum = 0;
      const parts: { t: string; pct: number; n: number }[] = [];
      for (const t of ["D", "S", "T", "F"]) {
        const y = area.stats[p]?.[t]?.Y;
        const n = area.stats[p]?.[t]?.N;
        if (y && n && y[0] >= NB_MIN && n[0] >= NB_MIN && y[2] && n[2]) {
          const pc = ((y[2] - n[2]) / n[2]) * 100;
          parts.push({ t, pct: Math.round(pc * 10) / 10, n: y[0] });
          sum += pc * y[0];
          weight += y[0];
        }
      }
      if (weight >= NB_MIN) return { period: p, pct: Math.round((sum / weight) * 10) / 10, newN: weight, parts };
    }
    return null;
  })();

  const crumbs = [
    { href: "/", name: "England and Wales" },
    area.parentCounty && { href: areaHref(area.parentCounty), name: area.parentCounty.name },
    area.parentDistrict && { href: areaHref(area.parentDistrict), name: area.parentDistrict.name },
  ].filter(Boolean) as { href: string; name: string }[];

  const children = area.children.filter((c) => c.n > 0);
  const childLabel =
    area.type === "country" ? "Counties" : area.type === "county" ? "Council areas" : "Postcode districts";

  return (
    <>
      <section className="hero hero-compact">
        <div className="wrap">
          {area.type !== "country" && (
            <div className="crumbs">
              {crumbs.map((c, i) => (
                <span key={c.href}>
                  {i > 0 && " / "}
                  <Link href={c.href}>{c.name}</Link>
                </span>
              ))}
            </div>
          )}
          <div className="kicker">{AREA_KIND[area.type]}</div>
          <h1>House prices in {place}</h1>
          <SearchBox placeholder="Search another postcode, town or council" />
        </div>
      </section>

      <div className="wrap section stack">
        <div className="grid grid-4">
          <div className="tile">
            <div className="label">Median sale price</div>
            <div className="value">{gbp(now?.[2])}</div>
            <div className="note">{periodLabel}</div>
          </div>
          <div className="tile">
            <div className="label">Change on the year before</div>
            <div className="value">
              <Delta v={area.headline.changePct} />
            </div>
            <div className="note">Median vs the previous 12 months</div>
          </div>
          <div className="tile">
            <div className="label">Homes sold</div>
            <div className="value">{int(now?.[0])}</div>
            <div className="note">Standard market sales, last 12 months</div>
          </div>
          <div className="tile">
            <div className="label">Typical range</div>
            <div className="value" style={{ fontSize: "1.3rem", paddingTop: 6 }}>
              {now?.[1] ? `${gbp(now[1])} – ${gbp(now[3])}` : "–"}
            </div>
            <div className="note">Middle half of sales</div>
          </div>
        </div>

        {area.rank && (area.rank.price || area.rank.growth) && (
          <p className="callout small">
            {area.rank.price && (
              <>
                {place} is the <strong>{ordinal(area.rank.price[0])}</strong> most expensive of {int(area.rank.price[1])}{" "}
                {area.type === "district" ? "council areas" : "postcode districts"}
              </>
            )}
            {area.rank.growth && (
              <>
                {area.rank.price ? ", and " : ""}
                <strong>{ordinal(area.rank.growth[0])}</strong> for price growth over the last year
              </>
            )}
            . <Link href={`/rankings/?type=${area.type}`}>See the rankings</Link>
          </p>
        )}

        <div className="card">
          <h2>Price trend</h2>
          <div className="sub">Median sale price each year in {place}</div>
          <TrendChart stats={area.stats} lastSaleDate={meta.lastSaleDate} />
        </div>

        <div className="grid grid-2">
          <div className="card">
            <h2>Price by property type</h2>
            <div className="sub">Median, {periodLabel}</div>
            {typeRows.length ? (
              <div className="bars">
                {typeRows.map(({ t, s, prev }) => (
                  <div className="bar-row" key={t}>
                    <div>
                      {PROPERTY_TYPES[t]}
                      <div className="tiny muted">{int(s![0])} sales</div>
                    </div>
                    <div className="bar-track">
                      <div className="bar-fill" style={{ width: `${((s![2] ?? 0) / maxType) * 72}%` }} />
                      <span className="bar-val" style={{ left: `${((s![2] ?? 0) / maxType) * 72}%` }}>
                        {gbp(s![2])}{" "}
                        <span className="tiny">
                          <Delta v={change(s, prev)} />
                        </span>
                      </span>
                    </div>
                  </div>
                ))}
              </div>
            ) : (
              <p className="muted small">Too few sales in the last 12 months to split by type.</p>
            )}
          </div>

          <div className="card">
            <h2>New-build premium</h2>
            <div className="sub">How much more new homes sell for than existing ones</div>
            {nb ? (
              <>
                <div className="value num" style={{ fontSize: "2.2rem", fontWeight: 650, letterSpacing: "-0.02em" }}>
                  {pct(nb.pct)}
                </div>
                <p className="small">
                  A new home sold for this much more than an existing home of the same type ({nb.period === "L12M" ? "last 12 months" : nb.period},{" "}
                  {int(nb.newN)} new-build sales):
                </p>
                <ul className="list-plain small" style={{ marginBottom: 10 }}>
                  {nb.parts.map((x) => (
                    <li key={x.t}>
                      {PROPERTY_TYPES[x.t]}: <strong className="num">{pct(x.pct)}</strong> <span className="muted tiny">({int(x.n)} new-build sales)</span>
                    </li>
                  ))}
                </ul>
                <p className="tiny muted">
                  Compared within each property type, then averaged by number of new-build sales. Size and specification
                  still differ. Buying new? Expect some of this premium to disappear when you sell.
                </p>
              </>
            ) : (
              <p className="muted small">Not enough new-build sales here to compare.</p>
            )}
          </div>
        </div>

        {area.type === "postcode_district" && (
          <div className="card" id="streets">
            <h2>Sold prices by street</h2>
            <div className="sub">
              {int(area.streetCount)} streets in {area.name}. Pick one to see every recorded sale on it.
            </div>
            <StreetList pcd={area.code} />
          </div>
        )}

        {area.recent.length > 0 && (
          <div className="card">
            <h2>Latest sales</h2>
            <div className="sub">Most recent sales registered in {area.name}</div>
            <div className="table-wrap">
              <table className="data">
                <thead>
                  <tr>
                    <th>Address</th>
                    <th>Type</th>
                    <th>Date</th>
                    <th className="r">Price</th>
                  </tr>
                </thead>
                <tbody>
                  {area.recent.map(([pc, paon, saon, street, price, date, type, nbFlag], i) => (
                    <tr key={i}>
                      <td>
                        <a href={`/sold-prices/?postcode=${encodeURIComponent(pc)}`}>{address(paon, saon, street)}</a>
                        <span className="muted small">, {pc}</span>
                      </td>
                      <td>
                        {PROPERTY_TYPES[type] ?? type} {nbFlag === "Y" && <span className="pill new">New</span>}
                      </td>
                      <td className="num">{shortDate(date)}</td>
                      <td className="r">{gbp(price)}</td>
                    </tr>
                  ))}
                </tbody>
              </table>
            </div>
          </div>
        )}

        {children.length > 0 && (
          <div className="card">
            <h2>{childLabel} in {area.name}</h2>
            <div className="sub">Last 12 months. Click a column to sort.</div>
            <AreaTable
              rows={children.map((c) => ({ ...c, sub: c.type === "postcode_district" ? c.mainTown : null }))}
              nameLabel={childLabel.replace(/s$/, "")}
              filterPlaceholder={`Filter ${childLabel.toLowerCase()}`}
              limit={25}
            />
          </div>
        )}

        <p className="tiny muted">
          Figures use standard market sales registered with HM Land Registry (PPD category A), so repossessions, buy-to-let
          and company sales do not skew them. A change is shown only where both periods have at least {MIN} sales. Sales
          take a few weeks to register, so the latest month is usually incomplete.{" "}
          <Link href="/about/#method">How the numbers are made</Link>
        </p>
      </div>
    </>
  );
}

function change(now?: Stat, prev?: Stat) {
  if (!now || !prev || now[0] < MIN || prev[0] < MIN || !now[2] || !prev[2]) return null;
  return Math.round(((now[2] - prev[2]) / prev[2]) * 1000) / 10;
}

function ordinal(n: number) {
  const s = ["th", "st", "nd", "rd"];
  const v = n % 100;
  return n + (s[(v - 20) % 10] || s[v] || s[0]);
}
