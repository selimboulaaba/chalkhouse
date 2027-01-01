'use client';

import Image from 'next/image';
import Link from 'next/link';
import { useEffect, useId, useRef, type KeyboardEvent, type ReactNode } from 'react';
import { ClothArt, CueArt, HatGlyph, IconLock } from '@/ui';
import { COSMETICS, ownsCosmetic, type CosmeticKind } from '@/lib/economy';
import { characterPortrait, wardrobePicture } from '@/lib/characters';
import { useProfile } from '@/lib/profile';
import type { Cue, Hat } from '@/lib/types';
import styles from './picker.module.css';

/** Where the shop sells each kind. */
const SHELF: Record<CosmeticKind, string> = {
  character: 'characters',
  top: 'clothes&kind=top',
  bottom: 'clothes&kind=bottom',
  shoes: 'clothes&kind=shoes',
  hat: 'clothes&kind=hat',
  glasses: 'clothes&kind=glasses',
  cue: 'cues',
  cloth: 'cloths',
};

function art(kind: CosmeticKind, id: string, color?: string): ReactNode {
  if (kind === 'cue') return <CueArt cue={id as Cue} butt className={styles.cue} />;
  if (kind === 'cloth') return <ClothArt color={color ?? '#1D4E8F'} className={styles.cloth} />;
  if (kind === 'character') {
    return <Image src={characterPortrait(id)} alt="" width={96} height={112} unoptimized className={styles.portrait} />;
  }
  if (kind !== 'hat' && id !== 'none') {
    return <Image src={wardrobePicture(kind, id)} alt="" width={72} height={72} unoptimized className={styles.picture} />;
  }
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

/** Choose a character, clothes, a cue or a cloth you own. The ones you don't own link to the shop. */
export function CosmeticPicker({
  kind,
  label,
  value,
  onChange,
  freeOnly,
  hideLabel,
  compact,
}: {
  kind: CosmeticKind;
  label: string;
  value: string;
  onChange: (id: string) => void;
  freeOnly?: boolean;
  /** Inside a tab that already shows the name. */
  hideLabel?: boolean;
  /** Takes little room: one row to swipe through on a phone, and only a link to what the shop has. */
  compact?: boolean;
}) {
  const labelId = useId();
  const profile = useProfile((s) => s.profile);
  const refs = useRef<Array<HTMLButtonElement | null>>([]);
  // What is worn now is always listed, even before the profile has loaded.
  const all = COSMETICS[kind];
  const mine = all.filter((c) => c.price === 0 || (!freeOnly && (c.id === value || ownsCosmetic(profile, kind, c.id))));
  const locked = freeOnly || !profile ? [] : all.filter((c) => !mine.includes(c));
  const index = mine.findIndex((c) => c.id === value);

  // In the row that scrolls sideways, start at what is worn.
  const row = useRef<HTMLDivElement>(null);
  useEffect(() => {
    const el = row.current;
    const tile = refs.current[index];
    if (!compact || !el || !tile) return;
    const [view, box] = [el.getBoundingClientRect(), tile.getBoundingClientRect()];
    if (box.left < view.left || box.right > view.right) el.scrollLeft += box.left - view.left - (view.width - box.width) / 2;
  }, [compact, index]);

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
      {hideLabel ? null : (
        <span className={styles.label} id={labelId}>
          {label}
        </span>
      )}
      <div
        ref={row}
        role="radiogroup" aria-label={hideLabel ? label : undefined} aria-labelledby={hideLabel ? undefined : labelId} className={compact ? `${styles.tiles} ${styles.strip}` : styles.tiles}
      >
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
            className={kind === 'character' ? `${styles.tile} ${styles.bust}` : styles.tile}
            onClick={() => onChange(c.id)}
            onKeyDown={(e) => onKey(e, i)}
          >
            {art(kind, c.id, c.color)}
            <span>{c.name}</span>
          </button>
        ))}
      </div>
      {locked.length && compact ? (
        <Link href={`/shop?tab=${SHELF[kind]}`} className={styles.shopLink}>
          <IconLock size={14} />
          {locked.length} more in the shop
        </Link>
      ) : locked.length ? (
        <>
          <span className={styles.more} id={`${labelId}-shop`}>
            In the shop
          </span>
          <ul className={styles.lockedList} aria-labelledby={`${labelId}-shop`}>
            {locked.map((c) => (
              <li key={c.id}>
                <Link href={`/shop?tab=${SHELF[kind]}`} className={styles.lockedTile} aria-label={c.name} title={c.name}>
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
