"use client";

import { useRouter } from "next/navigation";
import { useEffect, useMemo, useRef, useState } from "react";
import { areaHref, parsePostcode } from "@/lib/format";
import type { Meta } from "@/lib/types";

type Entry = [kind: "c" | "d" | "p", slug: string, name: string, hint: string | null];
const KIND = { c: "County", d: "Council area", p: "Postcode district" } as const;
const BASE = { c: "/county/", d: "/area/", p: "/postcode/" } as const;

let indexPromise: Promise<Entry[]> | null = null;
function loadIndex() {
  return (indexPromise ??= fetch("/data/search.json").then((r) => r.json()));
}

interface Result {
  href: string;
  label: string;
  hint: string;
}

export default function SearchBox({
  placeholder = "Enter a postcode, town or council, e.g. S10 2TN or Leeds",
  autoFocus = false,
  examples,
}: {
  placeholder?: string;
  autoFocus?: boolean;
  examples?: Meta["examples"];
}) {
  const router = useRouter();
  const [q, setQ] = useState("");
  const [index, setIndex] = useState<Entry[] | null>(null);
  const [open, setOpen] = useState(false);
  const [active, setActive] = useState(0);
  const boxRef = useRef<HTMLFormElement>(null);

  useEffect(() => {
    const close = (e: MouseEvent) => {
      if (boxRef.current && !boxRef.current.contains(e.target as Node)) setOpen(false);
    };
    document.addEventListener("mousedown", close);
    return () => document.removeEventListener("mousedown", close);
  }, []);

  const results = useMemo<Result[]>(() => {
    const term = q.trim();
    if (term.length < 2) return [];
    const out: Result[] = [];
    const pc = parsePostcode(term);
    if (pc?.full) {
      out.push({ href: `/sold-prices/?postcode=${encodeURIComponent(pc.full)}`, label: `Sold prices in ${pc.full}`, hint: "Postcode" });
    } else if (pc?.sector) {
      out.push({
        href: `/sold-prices/?postcode=${encodeURIComponent(`${pc.pcd} ${pc.sector}`)}`,
        label: `Sold prices in ${pc.pcd} ${pc.sector}`,
        hint: "Postcode sector",
      });
    }
    if (!index) return out;
    const t = term.toLowerCase();
    const scored: [number, Entry][] = [];
    for (const e of index) {
      const name = e[2].toLowerCase();
      const hint = (e[3] ?? "").toLowerCase();
      let score = -1;
      if (name === t) score = 100;
      else if (name.startsWith(t)) score = 80 - name.length / 100;
      else if (e[0] === "p" && hint === t) score = 60;
      else if (name.includes(` ${t}`) || name.includes(t)) score = 40;
      else if (e[0] === "p" && hint.startsWith(t)) score = 30;
      if (score >= 0) {
        if (e[0] === "d") score += 3;
        if (e[0] === "c") score += 2;
        scored.push([score, e]);
      }
    }
    scored.sort((a, b) => b[0] - a[0]);
    for (const [, e] of scored.slice(0, 8)) {
      const label = e[0] === "p" && e[3] ? `${e[2]}, ${e[3]}` : e[2];
      out.push({ href: `${BASE[e[0]]}${e[1]}/`, label, hint: KIND[e[0]] + (e[0] !== "p" && e[3] ? ` · ${e[3]}` : "") });
    }
    return out;
  }, [q, index]);

  function go(href?: string) {
    const target = href ?? results[active]?.href;
    if (target) {
      setOpen(false);
      router.push(target);
    }
  }

  return (
    <div>
      <form
        ref={boxRef}
        className="search"
        role="search"
        onSubmit={(e) => {
          e.preventDefault();
          go();
        }}
      >
        <label htmlFor="area-search" className="visually-hidden">
          Search by postcode, town or council
        </label>
        <input
          id="area-search"
          value={q}
          autoFocus={autoFocus}
          autoComplete="off"
          placeholder={placeholder}
          onFocus={() => {
            setOpen(true);
            loadIndex().then(setIndex);
          }}
          onChange={(e) => {
            if (!index) loadIndex().then(setIndex); // autofocus can happen before hydration
            setQ(e.target.value);
            setActive(0);
            setOpen(true);
          }}
          onKeyDown={(e) => {
            if (e.key === "ArrowDown") {
              e.preventDefault();
              setActive((a) => Math.min(a + 1, results.length - 1));
            } else if (e.key === "ArrowUp") {
              e.preventDefault();
              setActive((a) => Math.max(a - 1, 0));
            } else if (e.key === "Escape") setOpen(false);
          }}
          role="combobox"
          aria-expanded={open && results.length > 0}
          aria-controls="area-search-results"
        />
        <button type="submit">Search</button>
        {open && results.length > 0 && (
          <ul className="results" id="area-search-results" role="listbox">
            {results.map((r, i) => (
              <li key={r.href} className={i === active ? "active" : undefined} role="option" aria-selected={i === active}>
                <a
                  href={r.href}
                  onClick={(e) => {
                    e.preventDefault();
                    go(r.href);
                  }}
                >
                  <span>{r.label}</span>
                  <span className="hint">{r.hint}</span>
                </a>
              </li>
            ))}
          </ul>
        )}
      </form>
      {examples && (
        <div className="search-examples">
          Try{" "}
          {[
            examples.postcode && { href: `/sold-prices/?postcode=${encodeURIComponent(examples.postcode)}`, label: examples.postcode },
            examples.district && { href: areaHref(examples.district), label: examples.district.name },
            examples.postcodeDistrict && { href: areaHref(examples.postcodeDistrict), label: examples.postcodeDistrict.name },
            examples.county && { href: areaHref(examples.county), label: examples.county.name },
          ]
            .filter((x): x is { href: string; label: string } => Boolean(x))
            .map((x, i, arr) => (
              <span key={x.href}>
                {i > 0 && (i === arr.length - 1 ? " or " : ", ")}
                <a href={x.href}>{x.label}</a>
              </span>
            ))}
        </div>
      )}
    </div>
  );
}
