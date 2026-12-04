"use client";

import { useSearchParams } from "next/navigation";
import { useState } from "react";
import AreaTable, { type Row } from "@/components/AreaTable";

const TABS = [
  { key: "district", label: "Council areas" },
  { key: "county", label: "Counties" },
  { key: "postcode_district", label: "Postcode districts" },
] as const;
type Key = (typeof TABS)[number]["key"];

export default function Rankings({ data }: { data: Record<Key, Row[]> }) {
  const initial = useSearchParams().get("type");
  const [tab, setTab] = useState<Key>(TABS.some((t) => t.key === initial) ? (initial as Key) : "district");
  const [minSales, setMinSales] = useState(50);
  const rows = data[tab].filter((r) => r.n >= minSales);
  return (
    <div className="card">
      <div style={{ display: "flex", gap: 16, flexWrap: "wrap", alignItems: "center", marginBottom: 16 }}>
        <div className="seg" role="group" aria-label="Area type">
          {TABS.map((t) => (
            <button key={t.key} aria-pressed={tab === t.key} onClick={() => setTab(t.key)}>
              {t.label}
            </button>
          ))}
        </div>
        <div className="seg" role="group" aria-label="Minimum sales">
          {[10, 50, 200].map((m) => (
            <button key={m} aria-pressed={minSales === m} onClick={() => setMinSales(m)}>
              {m}+ sales
            </button>
          ))}
        </div>
      </div>
      <AreaTable
        key={tab}
        rows={rows}
        nameLabel={TABS.find((t) => t.key === tab)!.label.replace(/s$/, "")}
        filterPlaceholder="Filter by name"
        limit={100}
      />
      <p className="tiny muted" style={{ marginTop: 12 }}>
        Areas with fewer sales than the threshold are hidden: with only a handful of sales a median jumps around too much to
        rank fairly.
      </p>
    </div>
  );
}
