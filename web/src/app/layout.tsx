import type { Metadata } from "next";
import { Geist, Geist_Mono, Instrument_Serif } from "next/font/google";
import Link from "next/link";
import { SITE } from "@/lib/site";
import { getMeta } from "@/lib/data";
import { monthYear } from "@/lib/format";
import "./globals.css";

const sans = Geist({ variable: "--font-sans", subsets: ["latin"] });
const mono = Geist_Mono({ variable: "--font-mono", subsets: ["latin"] });
const serif = Instrument_Serif({ variable: "--font-serif", subsets: ["latin"], weight: "400" });

export const metadata: Metadata = {
  metadataBase: new URL(SITE.url),
  title: { default: `${SITE.name}: house prices and sold prices for England and Wales`, template: `%s | ${SITE.name}` },
  description:
    "Free, ad-free house price data for every street, postcode and council in England and Wales: what homes sold for, how prices are changing, and whether an asking price is fair. From official HM Land Registry records.",
  openGraph: { siteName: SITE.name, type: "website", locale: "en_GB" },
};

export default function RootLayout({ children }: Readonly<{ children: React.ReactNode }>) {
  const meta = getMeta();
  return (
    <html lang="en-GB" className={`${sans.variable} ${mono.variable} ${serif.variable}`}>
      <body>
        <header className="topbar">
          <div className="wrap">
            <Link href="/" className="brand">
              <span className="brand-mark" aria-hidden>£</span>
              {SITE.name}
            </Link>
            <nav className="nav" aria-label="Main">
              <Link href="/sold-prices/">Sold prices</Link>
              <Link href="/rankings/">Rankings</Link>
              <Link href="/data/" className="hide-sm">Open data</Link>
              <Link href="/about/">About</Link>
            </nav>
          </div>
        </header>
        <main>{children}</main>
        <footer className="footer">
          <div className="wrap cols">
            <div>
              <p>
                <strong>{SITE.name}</strong> shows what homes in England and Wales sold for, using every sale
                registered with HM Land Registry. Free, no adverts, no sign-up, no estate agents.
              </p>
              <p className="tiny">
                Contains HM Land Registry data © Crown copyright and database right {new Date().getFullYear()}. This data
                is licensed under the Open Government Licence v3.0. Sales registered up to {monthYear(meta.lastSaleDate)}.
              </p>
            </div>
            <div>
              <ul className="list-plain">
                <li><Link href="/sold-prices/">Sold prices by postcode</Link></li>
                <li><Link href="/rankings/">Area rankings</Link></li>
                <li><Link href="/data/">Download the data</Link></li>
              </ul>
            </div>
            <div>
              <ul className="list-plain">
                <li><Link href="/about/">About and method</Link></li>
                <li><Link href="/about/#how-its-built">How it&apos;s built</Link></li>
                <li><a href={SITE.repo}>Source code</a></li>
              </ul>
            </div>
          </div>
        </footer>
      </body>
    </html>
  );
}
