"use client";

import { useEffect, useState } from "react";
import { int, shortDate } from "@/lib/format";
import type { StreetEntry } from "@/lib/types";

export default function StreetList({ pcd }: { pcd: string }) {
  const [streets, setStreets] = useState<StreetEntry[] | null>(null);
  const [filter, setFilter] = useState("");

  useEffect(() => {
    fetch(`/data/streets/${pcd.toLowerCase()}.json`)
      .then((r) => (r.ok ? r.json() : []))
      .then(setStreets)
      .catch(() => setStreets([]));
  }, [pcd]);

  if (!streets) return <p className="muted small">Loading streets…</p>;
  if (!streets.length) return <p className="muted small">No street names recorded for {pcd}.</p>;

  const f = filter.trim().toLowerCase();
  const shown = streets.filter((s) => !f || s[0].toLowerCase().includes(f) || s[1].toLowerCase().includes(f));

  return (
    <div>
      <input
        className="filter"
        placeholder={`Find a street in ${pcd}`}
        value={filter}
        onChange={(e) => setFilter(e.target.value)}
        aria-label={`Find a street in ${pcd}`}
        style={{ marginBottom: 14 }}
      />
      <ul className="cols-list">
        {shown.slice(0, f ? 300 : 120).map(([street, town, sectors, n, last]) => (
          <li key={`${street}|${town}`}>
            <a
              href={`/sold-prices/?postcode=${encodeURIComponent(`${pcd} ${sectors[0]}`)}&street=${encodeURIComponent(street)}${
                sectors.length > 1 ? `&sectors=${sectors.join(",")}` : ""
              }`}
              title={`${int(n)} sales, latest ${shortDate(last)}`}
            >
              {street}
            </a>{" "}
            <span className="muted tiny">{int(n)}</span>
          </li>
        ))}
      </ul>
      {!f && streets.length > 120 && (
        <p className="muted small" style={{ marginTop: 10 }}>
          Showing 120 of {int(streets.length)} streets. Type a name above to find the rest.
        </p>
      )}
    </div>
  );
}
