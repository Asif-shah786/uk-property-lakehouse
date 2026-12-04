import Link from "next/link";
import SearchBox from "@/components/SearchBox";
import { getMeta } from "@/lib/data";

export default function NotFound() {
  return (
    <section className="hero">
      <div className="wrap">
        <h1>We couldn&apos;t find that page</h1>
        <p className="lede">Search for a postcode, town or council instead, or go back to the <Link href="/" style={{ color: "var(--hero-ink)" }}>home page</Link>.</p>
        <SearchBox examples={getMeta().examples} />
      </div>
    </section>
  );
}
