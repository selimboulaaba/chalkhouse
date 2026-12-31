'use client';

import { useParams, useRouter } from 'next/navigation';
import { useEffect, useRef, useState } from 'react';
import { Button, LinkButton, Panel, Spinner } from '@/ui';
import { api, errorMessage } from '@/lib/api';
import { RequireAuth } from '../../../_components/RequireAuth';
import site from '../../../_components/site.module.css';

export function JoinMatch() {
  const params = useParams<{ code: string }>();
  const code = decodeURIComponent(params.code ?? '');
  return <RequireAuth>{() => <Joiner code={code} />}</RequireAuth>;
}

function Joiner({ code }: { code: string }) {
  const router = useRouter();
  const [error, setError] = useState<string | null>(null);
  const [attempt, setAttempt] = useState(0);
  // One join request per attempt, even if the effect runs twice (Strict Mode / Activity).
  const inflight = useRef<{ attempt: number; promise: Promise<{ match_id: string }> } | null>(null);

  useEffect(() => {
    if (!inflight.current || inflight.current.attempt !== attempt) {
      inflight.current = { attempt, promise: api.matches.join(code) };
    }
    let cancelled = false;
    inflight.current.promise
      .then(({ match_id }) => {
        if (!cancelled) router.replace(`/play/online/${match_id}`);
      })
      .catch((err) => {
        if (!cancelled) setError(errorMessage(err));
      });
    return () => {
      cancelled = true;
    };
  }, [code, attempt, router]);

  if (!error) {
    return (
      <div className={site.gate}>
        <Spinner size={28} label="Joining the table" />
      </div>
    );
  }

  return (
    <div className={site.gate}>
      <Panel padding="lg" className={site.gatePanel}>
        <h1 className={site.gateTitle}>Couldn&rsquo;t join that table</h1>
        <p className={site.gateText}>{error}</p>
        <p className={site.gateText}>Check the link with your friend, or ask them for a new one.</p>
        <div style={{ display: 'flex', flexWrap: 'wrap', gap: 8 }}>
          <Button
            onClick={() => {
              setError(null);
              setAttempt((a) => a + 1);
            }}
          >
            Try again
          </Button>
          <LinkButton href="/home" variant="ghost">
            Back to home
          </LinkButton>
        </div>
      </Panel>
    </div>
  );
}
