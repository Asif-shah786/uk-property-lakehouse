import type { Metadata } from "next";
import AreaView from "@/components/AreaView";
import { getArea, getAreasOfType, getMeta } from "@/lib/data";
import { gbp, monthYear, pct } from "@/lib/format";

export const dynamicParams = false;

export function generateStaticParams() {
  return getAreasOfType("postcode_district").map((a) => ({ slug: a.slug }));
}

export async function generateMetadata({ params }: { params: Promise<{ slug: string }> }): Promise<Metadata> {
  const { slug } = await params;
  const area = getArea("postcode_district", slug);
  const meta = getMeta();
  const place = area.type === "postcode_district" && area.mainTown ? `${area.name} (${area.mainTown})` : area.name;
  const h = area.headline;
  return {
    title: `House prices in ${place}`,
    description:
      `Homes in ${place} sold for a median of ${gbp(h.median)} in the 12 months to ${monthYear(meta.latest12Months.end)}` +
      (h.changePct != null ? ` (${pct(h.changePct)} on the year before)` : "") +
      `. Price trends since ${meta.firstSaleDate.slice(0, 4)}, prices by property type, the new-build premium and recent sales, from HM Land Registry.`,
    alternates: { canonical: `/postcode/${slug}/` },
  };
}

export default async function Page({ params }: { params: Promise<{ slug: string }> }) {
  const { slug } = await params;
  return <AreaView area={getArea("postcode_district", slug)} meta={getMeta()} />;
}
