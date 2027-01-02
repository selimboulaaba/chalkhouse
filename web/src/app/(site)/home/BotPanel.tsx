'use client';

import type { ReactNode } from 'react';
import { BALL_FLAT, IconPlay, ItemIcon, LinkButton, Panel, RACKS, SNOOKER_RED, SegmentedControl, TileChoice, Toggle, cx } from '@/ui';
import { GAMES, isSnooker, SNOOKER_REDS, type Rules } from '@/lib/games';
import type { SabotageId } from '@/lib/economy';
import type { BotLevel } from '@/lib/types';
import { HeroTable } from '../../_components/HeroTable';
import { botHref, LEVEL_OPTIONS, practiceHref, useLevelPref, useRulesPref, useSabotagePref } from '../../_components/sabotagePref';
import styles from './bot.module.css';

const REDS = GAMES.filter((g) => isSnooker(g.id)).map((g) => ({ value: g.id, label: `${SNOOKER_REDS[g.id]} reds` }));
const THROWN: readonly SabotageId[] = ['chicken', 'beer', 'soap', 'smoke'];

/** How far off the bot can be, in degrees. Exaggerated, or nobody would see the difference. */
const AIM: Record<BotLevel, { spread: number; note: string }> = {
  easy: { spread: 17, note: 'Shaky aim' },
  medium: { spread: 8, note: 'Steady aim' },
  hard: { spread: 1.6, note: 'Deadly aim' },
};

/** The rack of a game from above, apex first. Balls this small have no numbers. */
function RackArt({ rules }: { rules: Rules }) {
  const rows = RACKS[rules];
  const top = -((rows.length - 1) * 17.6) / 2;
  return (
    <svg viewBox="-52 -47 104 94" className={styles.rack}>
      {rows.map((row, y) =>
        row.map((n, x) => (
          <g key={`${y}-${x}`} transform={`translate(${(x - (row.length - 1) / 2) * 20.4} ${top + y * 17.6})`}>
            <circle r="9.6" fill={n === null ? SNOOKER_RED : n > 8 ? '#F5F5F6' : BALL_FLAT[n]} />
            {n !== null && n > 8 ? <path d="M-8.4 -4.6A9.6 9.6 0 0 0 -8.4 4.6L8.4 4.6A9.6 9.6 0 0 0 8.4 -4.6Z" fill={BALL_FLAT[n - 8]} /> : null}
            <circle r="9.3" fill="none" stroke="currentColor" strokeOpacity="0.35" strokeWidth="0.8" />
          </g>
        )),
      )}
    </svg>
  );
}

/** The cue ball, the ball it is meant for, and everywhere the shot could go. */
function AimArt({ level }: { level: BotLevel }) {
  const end = 92;
  const wide = Math.tan((AIM[level].spread * Math.PI) / 180) * (end - 12);
  return (
    <svg viewBox="0 -26 100 52" className={styles.aim}>
      <path d={`M12 0L${end} ${-wide}V${wide}Z`} fill="currentColor" fillOpacity="0.28" stroke="currentColor" strokeOpacity="0.28" strokeLinejoin="round" />
      <circle cx="84" r="8.5" fill={BALL_FLAT[1]} />
      <circle cx="12" r="8.5" fill="#F5F5F6" stroke="#141416" strokeOpacity="0.5" />
    </svg>
  );
}

/** A game on your own, with everything there is to choose about it in one place. */
export function BotPanel({ className }: { className?: string }) {
  const [level, setLevel] = useLevelPref();
  const [sabotage, setSabotage] = useSabotagePref();
  const [rules, setRules] = useRulesPref();
  const snooker = isSnooker(rules);

  const games: { value: Rules; label: string; art: ReactNode }[] = [
    { value: 'eight_ball', label: '8-ball', art: <RackArt rules="eight_ball" /> },
    { value: 'nine_ball', label: '9-ball', art: <RackArt rules="nine_ball" /> },
    // Whichever snooker was picked, so choosing the tile again keeps it.
    { value: snooker ? rules : 'snooker', label: 'Snooker', art: <RackArt rules={snooker ? rules : 'snooker'} /> },
  ];

  return (
    <Panel padding="none" className={cx(styles.panel, className)} aria-labelledby="bot-title">
      <HeroTable rules={rules} compact>
        <h2 id="bot-title" className={styles.title} data-cushion>
          Play the
          <br />
          house bot
        </h2>
      </HeroTable>

      <div className={styles.setup}>
        <div className={styles.group}>
          <h3 id="bot-game" className={styles.label}>
            Game
          </h3>
          <TileChoice<Rules> aria-labelledby="bot-game" className={styles.games} options={games} value={rules} onChange={setRules} />
          <div className={styles.about}>
            <p>{GAMES.find((g) => g.id === rules)?.blurb}</p>
            {snooker ? <SegmentedControl<Rules> aria-label="Number of reds" size="sm" options={REDS} value={rules} onChange={setRules} /> : null}
          </div>
        </div>

        <div className={styles.pair}>
          <div className={styles.group}>
            <h3 id="bot-level" className={styles.label}>
              Bot level
            </h3>
            <TileChoice<BotLevel>
              aria-labelledby="bot-level"
              options={LEVEL_OPTIONS.map((o) => ({ ...o, art: <AimArt level={o.value} />, note: AIM[o.value].note }))}
              value={level}
              onChange={setLevel}
            />
          </div>
          <div className={styles.sabotage} data-off={!sabotage || undefined}>
            <div className={styles.thrown} aria-hidden="true">
              {THROWN.map((id) => (
                <ItemIcon key={id} id={id} size={40} />
              ))}
            </div>
            <Toggle
              alignEnd
              checked={sabotage}
              onChange={setSabotage}
              label="Sabotage"
              description="Throw things at the table on each other’s turn."
            />
          </div>
        </div>

        <div className={styles.actions}>
          <LinkButton href={botHref(level, sabotage, rules)} size="lg" icon={<IconPlay size={20} />}>
            Play the bot
          </LinkButton>
          <LinkButton href={practiceHref(rules)} size="lg" variant="secondary">
            Practice alone
          </LinkButton>
        </div>
      </div>
    </Panel>
  );
}
