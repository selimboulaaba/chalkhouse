import type { Metadata } from "next";
import { Suspense } from "react";
import { Spinner } from "@/ui";
import { JoinMatch } from "./JoinMatch";
import site from "../../../_components/site.module.css";

export const metadata: Metadata = {
  title: "Join a table",
};

export default function JoinPage() {
  return (
    <Suspense
      fallback={
        <div className={site.gate}>
          <Spinner size={28} label="Joining the table" />
        </div>
      }
    >
      <JoinMatch />
    </Suspense>
  );
}
