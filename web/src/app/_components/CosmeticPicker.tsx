'use client';

import Link from 'next/link';
import { useId, useRef, type KeyboardEvent, type ReactNode } from 'react';
import { ClothArt, CueArt, HatGlyph, IconLock } from '@/ui';
import { COSMETICS, ownsCosmetic, type CosmeticKind } from '@/lib/economy';
import { useProfile } from '@/lib/profile';
import type { Cue, Hat } from '@/lib/types';
import styles from './picker.module.css';

function art(kind: CosmeticKind, id: string, color?: string): ReactNode {
  if (kind === 'cue') return <CueArt cue={id as Cue} butt className={styles.cue} />;
  if (kind === 'cloth') return <ClothArt color={color ?? '#1D4E8F'} className={styles.cloth} />;
  return (
    <svg viewBox="-1 -5 66 36" className={styles.hat} aria-hidden="true">
      {id === 'none' ? (
        <path d="M22 14h20" stroke="currentColor" strokeWidth="3" strokeLinecap="round" opacity="0.6" />
      ) : (
        <HatGlyph hat={id as Hat} />
      )}
    </svg>
  );
}

/** Choose a hat, cue or cloth you own. The ones you don't own link to the shop. */
export function CosmeticPicker({
  kind,
  label,
  value,
  onChange,
  freeOnly,
}: {
  kind: CosmeticKind;
  label: string;
  value: string;
  onChange: (id: string) => void;
  freeOnly?: boolean;
}) {
  const labelId = useId();
  const profile = useProfile((s) => s.profile);
  const refs = useRef<Array<HTMLButtonElement | null>>([]);
  // What is worn now is always listed, even before the profile has loaded.
  const mine = COSMETICS[kind].filter((c) => c.price === 0 || (!freeOnly && (c.id === value || ownsCosmetic(profile, kind, c.id))));
  const locked = freeOnly || !profile ? [] : COSMETICS[kind].filter((c) => !mine.includes(c));
  const index = mine.findIndex((c) => c.id === value);

  const onKey = (e: KeyboardEvent, i: number) => {
    const n = mine.length;
    const next =
      e.key === 'ArrowRight' || e.key === 'ArrowDown'
        ? (i + 1) % n
        : e.key === 'ArrowLeft' || e.key === 'ArrowUp'
          ? (i - 1 + n) % n
          : e.key === 'Home'
            ? 0
            : e.key === 'End'
              ? n - 1
              : -1;
    if (next < 0) return;
    e.preventDefault();
    onChange(mine[next].id);
    refs.current[next]?.focus();
  };

  return (
    <div className={styles.group}>
      <span className={styles.label} id={labelId}>
        {label}
      </span>
      <div role="radiogroup" aria-labelledby={labelId} className={styles.tiles}>
        {mine.map((c, i) => (
          <button
            key={c.id}
            ref={(el) => {
              refs.current[i] = el;
            }}
            type="button"
            role="radio"
            aria-checked={i === index}
            tabIndex={i === index || (index === -1 && i === 0) ? 0 : -1}
            className={styles.tile}
            onClick={() => onChange(c.id)}
            onKeyDown={(e) => onKey(e, i)}
          >
            {art(kind, c.id, c.color)}
            <span>{c.name}</span>
          </button>
        ))}
      </div>
      {locked.length ? (
        <>
          <span className={styles.more} id={`${labelId}-shop`}>
            In the shop
          </span>
          <ul className={styles.lockedList} aria-labelledby={`${labelId}-shop`}>
            {locked.map((c) => (
              <li key={c.id}>
                <Link href={`/shop?tab=${kind}s`} className={styles.lockedTile} aria-label={c.name} title={c.name}>
                  <span className={styles.lockedArt}>{art(kind, c.id, c.color)}</span>
                  <IconLock size={12} className={styles.lock} />
                </Link>
              </li>
            ))}
          </ul>
        </>
      ) : null}
    </div>
  );
}
