import type { MetadataRoute } from "next";
import { getAreas, getMeta } from "@/lib/data";
import { areaHref } from "@/lib/format";
import { SITE } from "@/lib/site";

export const dynamic = "force-static";

export default function sitemap(): MetadataRoute.Sitemap {
  const lastModified = getMeta().generatedAt;
  const pages = ["/", "/sold-prices/", "/rankings/", "/data/", "/about/"];
  return [
    ...pages.map((p) => ({ url: `${SITE.url}${p}`, lastModified })),
    ...getAreas()
      .filter((a) => a.type !== "country")
      .map((a) => ({ url: `${SITE.url}${areaHref(a)}`, lastModified })),
  ];
}
