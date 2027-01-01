'use client';

import Link from 'next/link';
import { ChipIcon, cx } from '@/ui';
import { levelProgress } from '@/lib/economy';
import { useProfile } from '@/lib/profile';
import styles from './wallet.module.css';

const compact = new Intl.NumberFormat('en', { notation: 'compact', maximumFractionDigits: 1 });
const full = new Intl.NumberFormat('en');

export const formatChips = (n: number) => full.format(n);

/** Chips and level in the header. `link`: opens the shop, for guests, who have no Shop button next to it. */
export function Wallet({ link, active }: { link?: boolean; active?: boolean }) {
  const profile = useProfile((s) => s.profile);
  const error = useProfile((s) => s.error);
  const content = (
    <>
      <ChipIcon size={24} />
      <span className={styles.chips}>{profile ? (profile.chips < 10000 ? full.format(profile.chips) : compact.format(profile.chips)) : error && link ? 'Shop' : ''}</span>
      {profile ? <LevelBadge level={profile.level} /> : null}
    </>
  );
  if (!link) {
    return (
      <div className={styles.wallet} role="img" aria-label={profile ? `${full.format(profile.chips)} chips, level ${profile.level}` : 'Chips'}>
        {content}
      </div>
    );
  }
  return (
    <Link
      href="/shop"
      className={cx(styles.wallet, active && styles.active)}
      aria-current={active ? 'page' : undefined}
      aria-label={profile ? `Shop. ${full.format(profile.chips)} chips, level ${profile.level}` : 'Shop'}
    >
      {content}
    </Link>
  );
}

/** The level on a ball, like the number on an object ball. */
export function LevelBadge({ level, size = 24 }: { level: number; size?: number }) {
  return (
    <span className={styles.ball} style={{ width: size, height: size, fontSize: size * 0.42 }} aria-hidden="true">
      {level}
    </span>
  );
}

/** Level, XP bar and what is left to the next level. */
export function LevelMeter({ xp, className }: { xp: number; className?: string }) {
  const { level, into, span } = levelProgress(xp);
  const pct = Math.min(100, (into / span) * 100);
  return (
    <div className={cx(styles.meter, className)}>
      <LevelBadge level={level} size={56} />
      <div className={styles.meterBody}>
        <div className={styles.meterText}>
          <span className={styles.meterLevel}>Level {level}</span>
          <span className={styles.meterXp}>
            {full.format(into)} of {full.format(span)} XP
          </span>
        </div>
        <div
          className={styles.track}
          role="progressbar"
          aria-label={`Progress to level ${level + 1}`}
          aria-valuemin={0}
          aria-valuemax={span}
          aria-valuenow={Math.min(into, span)}
        >
          <span className={styles.fill} style={{ width: `${pct}%` }} />
        </div>
      </div>
    </div>
  );
}
