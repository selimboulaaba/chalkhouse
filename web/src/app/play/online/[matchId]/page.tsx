import type { Metadata, Viewport } from "next";
import { Suspense } from "react";
import { OnlineGame } from "./OnlineGame";

export const metadata: Metadata = { title: "Match" };

// Under the notch too: the HUD keeps clear of it by itself.
export const viewport: Viewport = { viewportFit: "cover" };

export default function OnlinePage({ params }: { params: Promise<{ matchId: string }> }) {
  return (
    <Suspense fallback={null}>
      <OnlineGame params={params} />
    </Suspense>
  );
}
