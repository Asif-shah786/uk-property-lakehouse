"use client";

import Link from "next/link";
import { useMemo, useState } from "react";
import { areaHref, gbp, int, pct } from "@/lib/format";
import type { AreaType } from "@/lib/types";

export interface Row {
  type: AreaType;
  slug: string;
  name: string;
  sub?: string | null;
  n: number;
  median: number | null;
  changePct: number | null;
}

type Key = "name" | "median" | "changePct" | "n";

export default function AreaTable({
  rows,
  nameLabel = "Area",
  filterPlaceholder,
  limit,
  initialSort = { key: "median", desc: true },
}: {
  initialSort?: { key: Key; desc: boolean };
  rows: Row[];
  nameLabel?: string;
  filterPlaceholder?: string;
  limit?: number;
}) {
  const [sort, setSort] = useState<{ key: Key; desc: boolean }>(initialSort);
  const [filter, setFilter] = useState("");
  const [showAll, setShowAll] = useState(false);

  const sorted = useMemo(() => {
    const f = filter.trim().toLowerCase();
    const list = rows.filter((r) => !f || r.name.toLowerCase().includes(f) || (r.sub ?? "").toLowerCase().includes(f));
    const dir = sort.desc ? -1 : 1;
    return list.sort((a, b) => {
      const av = a[sort.key];
      const bv = b[sort.key];
      if (av == null && bv == null) return 0;
      if (av == null) return 1; // blanks last either way
      if (bv == null) return -1;
      return (av < bv ? -1 : av > bv ? 1 : 0) * dir;
    });
  }, [rows, sort, filter]);

  const shown = limit && !showAll && !filter ? sorted.slice(0, limit) : sorted;

  const head = (key: Key, label: string, right = true) => (
    <th className={right ? "r" : undefined} aria-sort={sort.key === key ? (sort.desc ? "descending" : "ascending") : "none"}>
      <button onClick={() => setSort((s) => ({ key, desc: s.key === key ? !s.desc : key !== "name" }))}>
        {label} {sort.key === key ? (sort.desc ? "↓" : "↑") : ""}
      </button>
    </th>
  );

  return (
    <div>
      {filterPlaceholder && rows.length > 12 && (
        <input
          className="filter"
          placeholder={filterPlaceholder}
          value={filter}
          onChange={(e) => setFilter(e.target.value)}
          style={{ marginBottom: 12 }}
          aria-label={filterPlaceholder}
        />
      )}
      <div className="table-wrap">
        <table className="data">
          <thead>
            <tr>
              {head("name", nameLabel, false)}
              {head("median", "Median price")}
              {head("changePct", "1-year change")}
              {head("n", "Sales")}
            </tr>
          </thead>
          <tbody>
            {shown.map((r) => (
              <tr key={`${r.type}-${r.slug}`}>
                <td>
                  <Link href={areaHref(r)}>{r.name}</Link>
                  {r.sub && <span className="muted small"> · {r.sub}</span>}
                </td>
                <td className="r">{gbp(r.median)}</td>
                <td className="r">
                  <span className={`delta ${r.changePct == null ? "" : r.changePct > 0 ? "up" : r.changePct < 0 ? "down" : ""}`}>
                    {pct(r.changePct)}
                  </span>
                </td>
                <td className="r">{int(r.n)}</td>
              </tr>
            ))}
          </tbody>
        </table>
      </div>
      {limit && !filter && sorted.length > limit && (
        <button className="btn ghost" style={{ marginTop: 12 }} onClick={() => setShowAll((v) => !v)}>
          {showAll ? "Show fewer" : `Show all ${sorted.length}`}
        </button>
      )}
    </div>
  );
}
