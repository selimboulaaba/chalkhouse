'use client';

import Link from 'next/link';
import { BallFace, SegmentedControl } from '@/ui';
import { GAMES, gameName, isSnooker, SNOOKER_REDS, type Rules } from '@/lib/games';
import { botHref, practiceHref, useRulesPref, useSabotagePref } from './sabotagePref';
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
  const ways = [
    { n: 1, href: practiceHref(rules), name: 'Practice', text: 'The table to yourself. Work on the break or a tricky bank shot.' },
    { n: 8, href: botHref('medium', sabotage, rules), name: 'The house bot', text: 'Easy, medium or hard. Good for a quick rack before your friends show up.' },
    { n: 11, href: '/login', name: 'A friend, online', text: `Full ${gameName(rules)} rules. You see their avatar walk the table and line up.` },
  ];
  return (
    <>
      <GamePicker className={styles.wayGames} />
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
