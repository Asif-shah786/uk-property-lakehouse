import type { Metadata } from "next";
import Link from "next/link";
import { getMeta } from "@/lib/data";
import { int, monthYear } from "@/lib/format";
import { SITE } from "@/lib/site";

export const metadata: Metadata = {
  title: "About and method",
  description: `What ${SITE.name} is, where the data comes from, how the figures are calculated and how the data pipeline is built.`,
  alternates: { canonical: "/about/" },
};

export default function About() {
  const meta = getMeta();
  return (
    <>
      <section className="hero hero-compact">
        <div className="wrap">
          <div className="kicker">About</div>
          <h1>Honest house prices, from the official record</h1>
        </div>
      </section>
      <div className="wrap section prose">
        <p>
          When you buy or sell a home, the numbers you see are usually asking prices set by estate agents, or estimates from
          sites that want your details. {SITE.name} shows what homes <em>actually sold for</em>: every sale in England and
          Wales registered with HM Land Registry, {int(meta.salesCount)} of them, from {monthYear(meta.firstSaleDate)} to{" "}
          {monthYear(meta.lastSaleDate)}.
        </p>
        <p>It is free, has no adverts, needs no sign-up, and does not pass your search to anyone.</p>

        <h2>What you can do with it</h2>
        <ul>
          <li><strong>Check a street before you buy.</strong> See every recorded sale on it, and what similar homes nearby went for.</li>
          <li><strong>Test an asking price.</strong> The fair-price check shows where a price sits among similar sales in the same postcode sector.</li>
          <li><strong>Price your home to sell.</strong> Recent sales of the same type of home nearby are the best guide an agent has too.</li>
          <li><strong>Compare places to live.</strong> Rank council areas and postcodes by price and by how fast prices are moving.</li>
          <li><strong>Weigh up a new build.</strong> See how much more new homes sell for than existing ones in the same area.</li>
          <li><strong>Research and reporting.</strong> Journalists, students and analysts can <Link href="/data/">download the area statistics</Link> as CSV.</li>
        </ul>

        <h2 id="method">How the numbers are made</h2>
        <ul>
          <li><strong>Median, not average.</strong> A few very expensive sales pull an average up; the median is what a typical buyer paid.</li>
          <li><strong>Standard sales only for prices.</strong> Land Registry marks repossessions, buy-to-let purchases and sales to companies as category B. They are left out of area statistics so they do not distort them, but they still appear in a home&apos;s sale history, labelled “Other sale type”.</li>
          <li><strong>Last 12 months vs the 12 before.</strong> Annual change compares two full 12-month windows, so it is not thrown by seasons. It is only shown where both windows have at least 10 sales.</li>
          <li><strong>Corrections applied.</strong> Each month Land Registry corrects or withdraws some earlier records. Those are applied, so a withdrawn sale disappears and a corrected price is fixed.</li>
          <li><strong>Area names</strong> come from Land Registry addresses. A postcode district (for example S10) is labelled with the town most of its sales are in.</li>
        </ul>

        <h2>What it can&apos;t tell you</h2>
        <ul>
          <li>Size, condition and number of bedrooms are not in the data, so a single sale price is not a valuation.</li>
          <li>Sales take weeks or months to be registered, so the latest month is always incomplete.</li>
          <li>Some sales are missing from the record: for example right-to-buy sales, transfers that were not for full market value, and some new builds sold in bulk.</li>
          <li>Scotland and Northern Ireland have separate registers and are not included.</li>
        </ul>

        <h2 id="how-its-built">How it&apos;s built</h2>
        <p>
          {SITE.name} is the public front end of an open-source data engineering project,{" "}
          <a href={SITE.repo}>UK Property Lakehouse</a>. A Databricks pipeline loads Land Registry&apos;s monthly file into a
          medallion lakehouse on Delta Lake:
        </p>
        <pre>{`HM Land Registry CSV ──► Bronze   raw rows + file fingerprint (SHA-256), append-only
                     ──► Silver   typed, quality-checked, one row per sale;
                                  monthly corrections applied with a Delta MERGE
                     ──► Gold     star schema + area statistics
                     ──► Export   files for this website, in a Unity Catalog Volume
                     ──► Vercel   static site rebuilt from the export each month`}</pre>
        <ul>
          <li>Rows that fail a quality rule go to a rejects table with the rule&apos;s name, so the totals always reconcile.</li>
          <li>The Gold area statistics (median, quartiles and counts by area, year, property type and new-build status) are computed with Spark <code>GROUPING SETS</code> in one pass.</li>
          <li>The monthly Databricks job ends by triggering a rebuild of this site, which downloads the export through the Databricks Files API. Every page is pre-built, so there is no server or database to run.</li>
        </ul>
        <p>
          Data last refreshed {new Date(meta.generatedAt).toLocaleDateString("en-GB", { day: "numeric", month: "long", year: "numeric" })} (export{" "}
          <code>{meta.runId}</code>).
        </p>

        <h2>Licence</h2>
        <p className="small">
          Contains HM Land Registry data © Crown copyright and database right {new Date().getFullYear()}. This data is licensed
          under the{" "}
          <a href="https://www.nationalarchives.gov.uk/doc/open-government-licence/version/3/">Open Government Licence v3.0</a>.
          Price Paid Data includes address data processed against Ordnance Survey&apos;s AddressBase Premium product; see{" "}
          <a href="https://www.gov.uk/government/statistical-data-sets/price-paid-data-downloads">Land Registry&apos;s guidance</a> on
          its use.
        </p>
      </div>
    </>
  );
}
