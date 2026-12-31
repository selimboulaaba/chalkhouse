import type { Metadata } from "next";
import { Suspense } from "react";
import { SoloGame } from "./SoloGame";

export const metadata: Metadata = { title: "Solo" };

export default function SoloPage() {
  return (
    <Suspense fallback={null}>
      <SoloGame />
    </Suspense>
  );
}
