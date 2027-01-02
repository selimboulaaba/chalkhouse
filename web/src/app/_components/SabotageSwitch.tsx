'use client';

import { LinkButton, Toggle } from '@/ui';
import { botHref, useLevelPref, useRulesPref, useSabotagePref } from './sabotagePref';

/** The description stays the same on and off, so the row never changes height. */
export function SabotageSwitch({ className }: { className?: string }) {
  const [on, setOn] = useSabotagePref();
  return (
    <Toggle
      className={className}
      checked={on}
      onChange={setOn}
      label="Sabotage"
      description="Throw things at the table on each other’s turn. Off is just pool."
    />
  );
}

/** Opens the game chosen last, against the bot. */
export function PlayBotLink({ children, variant, size = 'lg' }: { children: string; variant?: 'primary' | 'secondary'; size?: 'md' | 'lg' }) {
  const [on] = useSabotagePref();
  const [rules] = useRulesPref();
  const [level] = useLevelPref();
  return (
    <LinkButton href={botHref(level, on, rules)} size={size} variant={variant}>
      {children}
    </LinkButton>
  );
}
