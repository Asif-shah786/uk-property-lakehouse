import type { Metadata } from "next";
import { Suspense } from "react";
import SoldPrices from "@/components/SoldPrices";

export const metadata: Metadata = {
  title: "Sold house prices by postcode and street",
  description:
    "See what every home on a street sold for, and when, from HM Land Registry records for England and Wales. Free, no sign-up. Check whether an asking price is fair.",
  alternates: { canonical: "/sold-prices/" },
};

export default function Page() {
  return (
    <Suspense fallback={<div className="wrap section muted">Loading…</div>}>
      <SoldPrices />
    </Suspense>
  );
}
