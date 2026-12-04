import Link from "next/link";
import SearchBox from "@/components/SearchBox";
import TrendChart from "@/components/TrendChart";
import AreaTable from "@/components/AreaTable";
import { getArea, getAreasOfType, getMeta } from "@/lib/data";
import { areaHref, gbp, int, monthYear, pct } from "@/lib/format";
import { SITE } from "@/lib/site";

const USES = [
  {
    icon: "🏡",
    title: "Buying a home",
    text: "See what the homes on the street actually sold for, not what agents are asking, and check whether a price is in line before you offer.",
  },
  {
    icon: "🏷️",
    title: "Selling or remortgaging",
    text: "Set a realistic asking price from recent sales of similar homes nearby, and see what your own home last sold for.",
  },
  {
    icon: "🧭",
    title: "Choosing where to live",
    text: "Compare towns and postcodes by price and growth to find places you can afford, or that have been rising fastest.",
  },
  {
    icon: "🏗️",
    title: "Thinking about a new build",
    text: "Find out how much more new homes sell for in your area: a premium that often disappears the first time you sell.",
  },
];

export default function Home() {
  const meta = getMeta();
  const country = getArea("country", "england-and-wales");
  const districts = getAreasOfType("district").filter((d) => d.n >= 100);
  const risers = [...districts].filter((d) => d.changePct != null).sort((a, b) => b.changePct! - a.changePct!);
  const h = country.headline;
  const ytdYear = meta.lastSaleDate.slice(0, 4);

  return (
    <>
      <section className="hero">
        <div className="wrap">
          <div className="kicker">England and Wales · {int(meta.salesCount)} sales since {meta.firstSaleDate.slice(0, 4)}</div>
          <h1>What did homes on your street really sell for?</h1>
          <p className="lede">
            Every home sale registered with HM Land Registry, searchable by postcode, street, town or council. Free, no
            adverts, no sign-up and no estate agents.
          </p>
          <SearchBox autoFocus examples={meta.examples} />
        </div>
      </section>

      <div className="wrap section stack">
        <div className="grid grid-4">
          <div className="tile">
            <div className="label">Median price, England and Wales</div>
            <div className="value">{gbp(h.median)}</div>
            <div className="note">12 months to {monthYear(meta.latest12Months.end)}</div>
          </div>
          <div className="tile">
            <div className="label">Change on the year before</div>
            <div className="value">
              <span className={`delta ${h.changePct! > 0 ? "up" : h.changePct! < 0 ? "down" : ""}`}>{pct(h.changePct)}</span>
            </div>
            <div className="note">Median, last 12 months vs previous 12</div>
          </div>
          <div className="tile">
            <div className="label">Homes sold</div>
            <div className="value">{int(h.n)}</div>
            <div className="note">Standard market sales, last 12 months</div>
          </div>
          <div className="tile">
            <div className="label">Latest data</div>
            <div className="value" style={{ fontSize: "1.35rem", paddingTop: 6 }}>{monthYear(meta.lastSaleDate)}</div>
            <div className="note">Updated monthly from Land Registry</div>
          </div>
        </div>

        <div className="card">
          <h2>House prices in England and Wales</h2>
          <div className="sub">Median sale price each year{ytdYear ? `, ${meta.firstSaleDate.slice(0, 4)} to ${ytdYear}` : ""}</div>
          <TrendChart stats={country.stats} lastSaleDate={meta.lastSaleDate} />
        </div>

        <section>
          <h2 style={{ marginTop: 12 }}>Who it&apos;s for</h2>
          <div className="grid grid-4" style={{ marginTop: 14 }}>
            {USES.map((u) => (
              <div className="card feature" key={u.title}>
                <div className="icon" aria-hidden>{u.icon}</div>
                <h3>{u.title}</h3>
                <p className="small muted" style={{ margin: 0 }}>{u.text}</p>
              </div>
            ))}
          </div>
        </section>

        <div className="grid grid-2">
          <div className="card">
            <h2>Rising fastest</h2>
            <div className="sub">Council areas, median price vs the year before (100+ sales)</div>
            <AreaTable rows={risers.slice(0, 8)} nameLabel="Council area" initialSort={{ key: "changePct", desc: true }} />
            <p className="small" style={{ marginTop: 12, marginBottom: 0 }}>
              <Link href="/rankings/">All rankings →</Link>
            </p>
          </div>
          <div className="card">
            <h2>Falling furthest</h2>
            <div className="sub">Council areas, median price vs the year before (100+ sales)</div>
            <AreaTable rows={risers.slice(-8).reverse()} nameLabel="Council area" initialSort={{ key: "changePct", desc: false }} />
            <p className="small" style={{ marginTop: 12, marginBottom: 0 }}>
              <Link href="/rankings/">All rankings →</Link>
            </p>
          </div>
        </div>

        <div className="card">
          <h2>Browse by county</h2>
          <div className="sub">{int(country.children.filter((c) => c.n > 0).length)} counties with sales in the last 12 months</div>
          <ul className="cols-list">
            {country.children.filter((c) => c.n > 0).map((c) => (
              <li key={c.slug}>
                <Link href={areaHref(c)}>{c.name}</Link> <span className="muted tiny">{gbp(c.median)}</span>
              </li>
            ))}
          </ul>
        </div>

        <div className="callout">
          <strong>Why trust it?</strong> Every number comes straight from HM Land Registry&apos;s official record of home
          sales, rebuilt every month including Land Registry&apos;s own corrections and withdrawals. The whole pipeline is{" "}
          <a href={SITE.repo}>open source</a> and the data is <Link href="/data/">free to download</Link>.
        </div>
      </div>
    </>
  );
}
