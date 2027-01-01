import type { Metadata, Viewport } from "next";
import { Suspense } from "react";
import { SoloGame } from "./SoloGame";

export const metadata: Metadata = { title: "Solo" };

// Under the notch too: the HUD keeps clear of it by itself.
export const viewport: Viewport = { viewportFit: "cover" };

export default function SoloPage() {
  return (
    <Suspense fallback={null}>
      <SoloGame />
    </Suspense>
  );
}
