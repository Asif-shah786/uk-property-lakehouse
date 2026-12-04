"use client";

import { useMemo, useState } from "react";
import { gbp, gbpShort, int, PROPERTY_TYPES } from "@/lib/format";
import type { Stats } from "@/lib/types";

const W = 720;
const H = 300;
const M = { top: 16, right: 18, bottom: 28, left: 56 };
const MIN_SALES = 5; // fewer sales in a year: the median is too noisy to plot

interface Point {
  year: number;
  n: number;
  p25: number;
  median: number;
  p75: number;
}

function niceStep(range: number) {
  const raw = range / 5;
  const pow = 10 ** Math.floor(Math.log10(raw));
  return [1, 2, 2.5, 5, 10].map((m) => m * pow).find((s) => s >= raw) ?? raw;
}

export default function TrendChart({ stats, lastSaleDate }: { stats: Stats; lastSaleDate: string }) {
  const [type, setType] = useState("ALL");
  const [hover, setHover] = useState<number | null>(null);
  const [asTable, setAsTable] = useState(false);

  const lastYear = Number(lastSaleDate.slice(0, 4));
  const lastMonth = Number(lastSaleDate.slice(5, 7));
  const partial = lastMonth < 12;

  const types = useMemo(
    () =>
      ["ALL", "D", "S", "T", "F"].filter((t) =>
        Object.entries(stats).some(([p, v]) => /^\d{4}$/.test(p) && (v[t]?.ALL?.[0] ?? 0) >= MIN_SALES),
      ),
    [stats],
  );

  const points: Point[] = useMemo(
    () =>
      Object.entries(stats)
        .filter(([p]) => /^\d{4}$/.test(p))
        .map(([p, v]) => ({ year: Number(p), s: v[type]?.ALL }))
        .filter((x) => x.s && x.s[0] >= MIN_SALES && x.s[2] != null)
        .map(({ year, s }) => ({ year, n: s![0], p25: s![1]!, median: s![2]!, p75: s![3]! }))
        .sort((a, b) => a.year - b.year),
    [stats, type],
  );

  if (points.length < 2) {
    return <p className="muted small">Not enough sales here to draw a price trend.</p>;
  }

  const x0 = points[0].year;
  const x1 = points[points.length - 1].year;
  const lo = Math.min(...points.map((p) => p.p25));
  const hi = Math.max(...points.map((p) => p.p75));
  const step = niceStep(hi - lo || hi);
  const yMin = Math.max(0, Math.floor((lo * 0.95) / step) * step);
  const yMax = Math.ceil((hi * 1.02) / step) * step;
  const ticks: number[] = [];
  for (let v = yMin; v <= yMax + 1; v += step) ticks.push(v);

  const iw = W - M.left - M.right;
  const ih = H - M.top - M.bottom;
  const x = (year: number) => M.left + (x1 === x0 ? iw / 2 : ((year - x0) / (x1 - x0)) * iw);
  const y = (v: number) => M.top + ih - ((v - yMin) / (yMax - yMin)) * ih;

  const line = points.map((p, i) => `${i ? "L" : "M"}${x(p.year).toFixed(1)},${y(p.median).toFixed(1)}`).join("");
  const band =
    points.map((p, i) => `${i ? "L" : "M"}${x(p.year).toFixed(1)},${y(p.p75).toFixed(1)}`).join("") +
    [...points].reverse().map((p) => `L${x(p.year).toFixed(1)},${y(p.p25).toFixed(1)}`).join("") +
    "Z";

  const yearTicks = points.map((p) => p.year).filter((yr, _, arr) => arr.length <= 12 || (yr - x0) % Math.ceil(arr.length / 10) === 0 || yr === x1);
  const h = hover == null ? null : points[hover];
  const last = points[points.length - 1];
  const yearLabel = (yr: number) => (yr === lastYear && partial ? `${yr} (to ${new Date(lastSaleDate).toLocaleDateString("en-GB", { month: "short" })})` : String(yr));

  function onMove(e: React.PointerEvent<SVGSVGElement>) {
    const rect = e.currentTarget.getBoundingClientRect();
    const px = ((e.clientX - rect.left) / rect.width) * W;
    let best = 0;
    points.forEach((p, i) => {
      if (Math.abs(x(p.year) - px) < Math.abs(x(points[best].year) - px)) best = i;
    });
    setHover(best);
  }

  return (
    <div>
      <div style={{ display: "flex", justifyContent: "space-between", gap: 12, flexWrap: "wrap", marginBottom: 14 }}>
        <div className="seg" role="group" aria-label="Property type">
          {types.map((t) => (
            <button key={t} aria-pressed={type === t} onClick={() => setType(t)}>
              {t === "ALL" ? "All homes" : PROPERTY_TYPES[t]}
            </button>
          ))}
        </div>
        <button className="btn ghost" style={{ height: 34, fontSize: "0.85rem" }} onClick={() => setAsTable((v) => !v)}>
          {asTable ? "Show chart" : "Show table"}
        </button>
      </div>

      {asTable ? (
        <div className="table-wrap">
          <table className="data">
            <thead>
              <tr>
                <th>Year</th>
                <th className="r">Median price</th>
                <th className="r">Middle half of sales</th>
                <th className="r">Sales</th>
              </tr>
            </thead>
            <tbody>
              {[...points].reverse().map((p) => (
                <tr key={p.year}>
                  <td>{yearLabel(p.year)}</td>
                  <td className="r">{gbp(p.median)}</td>
                  <td className="r">
                    {gbp(p.p25)} – {gbp(p.p75)}
                  </td>
                  <td className="r">{int(p.n)}</td>
                </tr>
              ))}
            </tbody>
          </table>
        </div>
      ) : (
        <div className="chart">
          <svg
            viewBox={`0 0 ${W} ${H}`}
            role="img"
            aria-label={`Median price by year, ${x0} to ${x1}. Latest ${gbp(last.median)}.`}
            onPointerMove={onMove}
            onPointerLeave={() => setHover(null)}
          >
            <g className="axis">
              {ticks.map((t) => (
                <g key={t}>
                  <line className="gridline" x1={M.left} x2={W - M.right} y1={y(t)} y2={y(t)} />
                  <text x={M.left - 8} y={y(t) + 4} textAnchor="end">
                    {gbpShort(t)}
                  </text>
                </g>
              ))}
              {yearTicks.map((yr) => (
                <text key={yr} x={x(yr)} y={H - 8} textAnchor="middle">
                  {yr}
                </text>
              ))}
            </g>
            <path d={band} fill="var(--series-1-wash)" />
            <path d={line} fill="none" stroke="var(--series-1)" strokeWidth={2} strokeLinejoin="round" strokeLinecap="round" />
            {h && (
              <line x1={x(h.year)} x2={x(h.year)} y1={M.top} y2={M.top + ih} stroke="var(--ink-3)" strokeWidth={1} />
            )}
            <circle
              cx={x((h ?? last).year)}
              cy={y((h ?? last).median)}
              r={5}
              fill="var(--series-1)"
              stroke="var(--surface)"
              strokeWidth={2}
            />
          </svg>
          {h && (
            <div
              className="tip"
              style={{ left: `${(x(h.year) / W) * 100}%`, top: `${(y(h.p75) / H) * 100}%`, marginTop: -10 }}
            >
              <div className="muted tiny">{yearLabel(h.year)}</div>
              <strong>{gbp(h.median)}</strong> median
              <div className="tiny muted">
                Middle half: {gbpShort(h.p25)}–{gbpShort(h.p75)} · {int(h.n)} sales
              </div>
            </div>
          )}
          <p className="tiny muted" style={{ marginTop: 8 }}>
            Line: median sale price each year. Shaded band: the middle half of sales (25th to 75th percentile).
            Standard market sales only.{partial && ` ${lastYear} covers sales registered so far.`}
          </p>
        </div>
      )}
    </div>
  );
}
