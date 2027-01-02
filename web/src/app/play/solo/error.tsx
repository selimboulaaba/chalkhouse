"use client";

import { useEffect, useState } from "react";
import site from "@/app/_components/site.module.css";
import { Button, LinkButton, Spinner } from "@/ui";

/** The page was opened from another one, so the browser hasn't asked the service worker for it yet. */
function openedFromInside(): boolean {
  const [load] = performance.getEntriesByType("navigation");
  return !!load && new URL(load.name).pathname !== window.location.pathname;
}

/**
 * Without a connection, the files of the game are missing when this build isn't saved yet. Loading the page again gets
 * the saved game of the last build or the offline page from the service worker (public/sw.js).
 */
export default function SoloError({ error }: { error: unknown }) {
  const [failed, setFailed] = useState(false);

  useEffect(() => {
    console.error(error);
    let left = false;
    void (async () => {
      const online = await fetch("/version", { cache: "no-store" }).then(
        () => true,
        () => false,
      );
      if (left) return;
      // Only once: after a full load it wouldn't help.
      if (!online && navigator.serviceWorker?.controller && openedFromInside()) window.location.reload();
      else setFailed(true);
    })();
    return () => {
      left = true;
    };
  }, [error]);

  if (!failed)
    return (
      <main className={site.gate} aria-busy="true">
        <Spinner size={28} label="Loading the game" />
      </main>
    );
  return (
    <main className={site.gate}>
      <div className={site.gatePanel}>
        <h1 className={site.gateTitle}>The game didn&rsquo;t load</h1>
        <p className={site.gateText}>Check your connection, then try again.</p>
        <div className={site.gateActions}>
          <Button onClick={() => window.location.reload()}>Try again</Button>
          <LinkButton href="/" variant="secondary">
            Back to Chalkhouse
          </LinkButton>
        </div>
      </div>
    </main>
  );
}
