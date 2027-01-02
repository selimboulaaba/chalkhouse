'use client';

import Link from 'next/link';
import { BallFace, SegmentedControl } from '@/ui';
import { GAMES, gameName, isSnooker, SNOOKER_REDS, type Rules } from '@/lib/games';
import type { BotLevel } from '@/lib/types';
import { botHref, LEVEL_OPTIONS, practiceHref, useLevelPref, useRulesPref, useSabotagePref } from './sabotagePref';
import styles from './landing.module.css';

const OPTIONS = GAMES.filter((g) => g.id === 'snooker' || !isSnooker(g.id)).map((g) => ({ value: g.id, label: g.name }));
const REDS = GAMES.filter((g) => isSnooker(g.id)).map((g) => ({ value: g.id, label: `${SNOOKER_REDS[g.id]} reds` }));

/** 8-ball, 9-ball or a kind of snooker, for every game started from here on. */
export function GamePicker({ className }: { className?: string }) {
  const [rules, setRules] = useRulesPref();
  const snooker = isSnooker(rules);
  return (
    <div className={`${styles.games} ${className ?? ''}`}>
      <SegmentedControl<Rules> aria-label="Game" options={OPTIONS} value={snooker ? 'snooker' : rules} onChange={setRules} />
      {snooker ? <SegmentedControl<Rules> aria-label="Kind of snooker" options={REDS} value={rules} onChange={setRules} /> : null}
    </div>
  );
}

/** The ways to play on the landing page, each opening the chosen game. */
export function Ways() {
  const [rules] = useRulesPref();
  const [sabotage] = useSabotagePref();
  const [level, setLevel] = useLevelPref();
  const ways = [
    { n: 8, href: botHref(level, sabotage, rules), name: 'The house bot', text: `A game of ${gameName(rules)} that starts right away. No account needed.` },
    { n: 1, href: practiceHref(rules), name: 'Practice', text: 'The table to yourself. Work on the break or a tricky bank shot. No account needed.' },
    { n: 11, href: '/login', name: 'A room with friends', text: 'Three tables, 1 vs 1 or 2 vs 2. Sign in with your email, then send them the link.' },
  ];
  return (
    <>
      <div className={styles.wayChoices}>
        <GamePicker />
        <SegmentedControl<BotLevel> aria-label="Bot level" options={LEVEL_OPTIONS.map((o) => ({ ...o, label: `${o.label} bot` }))} value={level} onChange={setLevel} />
      </div>
      <ul>
        {ways.map((w) => (
          <li key={w.name}>
            <Link href={w.href} className={styles.way}>
              <svg viewBox="-57 -57 114 114" className={styles.wayBall} aria-hidden="true">
                <BallFace n={w.n} />
              </svg>
              <span className={styles.wayName}>{w.name}</span>
              <span className={styles.wayText}>{w.text}</span>
            </Link>
          </li>
        ))}
      </ul>
    </>
  );
}
