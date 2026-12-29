import type { Metadata } from "next";
import { Suspense } from "react";
import Rankings from "@/components/Rankings";
import { getAreasOfType, getMeta } from "@/lib/data";
import { monthYear } from "@/lib/format";

export const metadata: Metadata = {
  title: "House price rankings: most expensive and fastest-rising areas",
  description:
    "Every council area, county and postcode district in England and Wales ranked by median house price and by price growth over the last year.",
  alternates: { canonical: "/rankings/" },
};

export default function Page() {
  const meta = getMeta();
  const pick = (t: "county" | "district" | "postcode_district") =>
    getAreasOfType(t).map(({ type, slug, name, mainTown, parent, n, median, changePct }) => ({
      type,
      slug,
      name,
      sub: t === "postcode_district" ? mainTown : parent,
      n,
      median,
      changePct,
    }));
  return (
    <>
      <section className="hero hero-compact">
        <div className="wrap">
          <div className="kicker">Rankings</div>
          <h1>Where homes cost most, and where prices are moving</h1>
          <p className="lede" style={{ color: "var(--hero-ink-2)" }}>
            Median sale price in the 12 months to {monthYear(meta.latest12Months.end)}, and the change on the 12 months
            before. Click a column to sort.
          </p>
        </div>
      </section>
      <div className="wrap section">
        <Suspense>
          <Rankings data={{ county: pick("county"), district: pick("district"), postcode_district: pick("postcode_district") }} />
        </Suspense>
      </div>
    </>
  );
}
