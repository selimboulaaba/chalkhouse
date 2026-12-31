import type { Metadata } from "next";
import { Suspense } from "react";
import { OnlineGame } from "./OnlineGame";

export const metadata: Metadata = { title: "Match" };

export default function OnlinePage({ params }: { params: Promise<{ matchId: string }> }) {
  return (
    <Suspense fallback={null}>
      <OnlineGame params={params} />
    </Suspense>
  );
}
