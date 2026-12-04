import type { Metadata } from "next";
import { getMeta } from "@/lib/data";
import { int, monthYear } from "@/lib/format";

export const metadata: Metadata = {
  title: "Open data: download house price statistics",
  description:
    "Free CSV downloads of median house prices, quartiles and sales counts for every county, council area and postcode district in England and Wales.",
  alternates: { canonical: "/data/" },
};

export default function Data() {
  const meta = getMeta();
  return (
    <>
      <section className="hero hero-compact">
        <div className="wrap">
          <div className="kicker">Open data</div>
          <h1>Download the numbers</h1>
        </div>
      </section>
      <div className="wrap section stack">
        <div className="grid grid-2">
          <div className="card">
            <h2>Latest prices by area</h2>
            <div className="sub">One row per county, council area and postcode district</div>
            <p className="small">
              Median sale price and number of sales in the 12 months to {monthYear(meta.latest12Months.end)}, and the change on
              the 12 months before.
            </p>
            <a className="btn" href="/downloads/area-prices-latest.csv" download>
              Download CSV
            </a>
          </div>
          <div className="card">
            <h2>Full area statistics</h2>
            <div className="sub">The Gold-layer table behind every chart on this site</div>
            <p className="small">
              Sales count, 25th percentile, median, 75th percentile and mean, by area, year (plus the latest and previous 12
              months), property type and new-build status. Standard market sales only.
            </p>
            <a className="btn" href="/downloads/area-price-statistics.csv" download>
              Download CSV
            </a>
          </div>
        </div>
        <div className="card prose">
          <h2>Columns in the full statistics file</h2>
          <ul className="small">
            <li><code>area_type</code>: country, county, district (council area) or postcode_district</li>
            <li><code>period</code>: a year such as 2024, or L12M / P12M for the latest 12 months and the 12 before</li>
            <li><code>property_type</code>: D detached, S semi-detached, T terraced, F flat, O other, or ALL</li>
            <li><code>new_build</code>: Y, N, or ALL</li>
            <li><code>sales_count</code>, <code>p25_price_gbp</code>, <code>median_price_gbp</code>, <code>p75_price_gbp</code>, <code>mean_price_gbp</code></li>
          </ul>
          <p className="small">
            Built from {int(meta.salesCount)} sales. Medians and quartiles are approximate percentiles (Spark{" "}
            <code>percentile_approx</code>), accurate to well under 1%. For individual sales, use Land Registry&apos;s own{" "}
            <a href="https://www.gov.uk/government/statistical-data-sets/price-paid-data-downloads">Price Paid Data downloads</a>.
          </p>
          <p className="tiny muted">
            Contains HM Land Registry data © Crown copyright and database right {new Date().getFullYear()}. Licensed under the Open
            Government Licence v3.0. You may reuse it, including commercially, with this attribution.
          </p>
        </div>
      </div>
    </>
  );
}
