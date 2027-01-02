'use client';

import { useState } from 'react';
import { Badge, Button, Dialog } from '@/ui';
import { VERSION } from '@/lib/update';
import styles from './version.module.css';

interface Release {
  version: string;
  /** YYYY-MM-DD */
  date: string;
  changes: { kind: 'new' | 'fix'; text: string }[];
}

/** From the commits, newest first (scripts/version.mjs). */
const NEWS = JSON.parse(process.env.APP_NEWS ?? '[]') as Release[];

const day = (date: string) => new Date(`${date}T12:00:00`).toLocaleDateString('en', { day: 'numeric', month: 'long', year: 'numeric' });

/** The version the player has, and what changed lately. */
export function VersionInfo() {
  const [open, setOpen] = useState(false);
  return (
    <div className={styles.line}>
      <span>Version {VERSION}</span>
      {NEWS.length ? (
        <Button variant="ghost" size="sm" onClick={() => setOpen(true)}>
          What&rsquo;s new
        </Button>
      ) : null}
      <Dialog open={open} onClose={() => setOpen(false)} title="What’s new">
        <div className={styles.releases}>
          {NEWS.map((r) => (
            <section key={r.version} aria-label={`Version ${r.version}`}>
              <h3 className={styles.version}>{r.version}</h3>
              <p className={styles.date}>{day(r.date)}</p>
              <ul className={styles.changes}>
                {r.changes.map((c) => (
                  <li key={c.text}>
                    <Badge tone={c.kind === 'new' ? 'brass' : 'chalk'}>{c.kind === 'new' ? 'New' : 'Fixed'}</Badge>
                    <span>{c.text}</span>
                  </li>
                ))}
              </ul>
            </section>
          ))}
        </div>
      </Dialog>
    </div>
  );
}
