'use client';

import { LinkButton, Toggle } from '@/ui';
import { botHref, useRulesPref, useSabotagePref } from './sabotagePref';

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

/** Bot link for signed-out pages, where there is no level picker. */
export function PlayBotLink({ children, variant, size = 'lg' }: { children: string; variant?: 'primary' | 'secondary'; size?: 'md' | 'lg' }) {
  const [on] = useSabotagePref();
  const [rules] = useRulesPref();
  return (
    <LinkButton href={botHref('medium', on, rules)} size={size} variant={variant}>
      {children}
    </LinkButton>
  );
}
