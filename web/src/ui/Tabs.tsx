'use client';

import { useEffect, useId, useRef, type KeyboardEvent, type ReactNode } from 'react';
import styles from './Tabs.module.css';
import { cx } from './cx';
import { nextEnabled, useControllable } from './internal';

export interface TabItem<V extends string = string> {
  value: V;
  label: ReactNode;
  /** Small count or marker after the label. */
  badge?: ReactNode;
  content: ReactNode;
  disabled?: boolean;
}

export interface TabsProps<V extends string = string> {
  items: ReadonlyArray<TabItem<V>>;
  value?: V;
  defaultValue?: V;
  onChange?: (value: V) => void;
  'aria-label'?: string;
  className?: string;
  /** "sm" for tabs inside a section or another tab. */
  size?: 'sm' | 'md';
  /** Keep inactive panels mounted (hidden). */
  keepMounted?: boolean;
}

/** Tabs (tablist/tab/tabpanel). Arrow keys move and activate; Home/End jump. */
export function Tabs<V extends string = string>({
  items,
  value: valueProp,
  defaultValue,
  onChange,
  className,
  size = 'md',
  keepMounted,
  'aria-label': ariaLabel,
}: TabsProps<V>) {
  const id = useId();
  const list = items as TabItem<V>[];
  const [value, setValue] = useControllable<V>(valueProp, defaultValue ?? list[0]?.value, onChange);
  const refs = useRef<Array<HTMLButtonElement | null>>([]);
  const index = Math.max(0, list.findIndex((t) => t.value === value));

  // The row scrolls sideways when it's too long: keep the open tab in view. Not scrollIntoView, which moves the page too.
  useEffect(() => {
    const tab = refs.current[index];
    const row = tab?.parentElement;
    if (tab && row && row.scrollWidth > row.clientWidth) row.scrollLeft = tab.offsetLeft - row.offsetLeft - (row.clientWidth - tab.offsetWidth) / 2;
  }, [index]);

  const onKey = (e: KeyboardEvent, i: number) => {
    const dis = (t: TabItem<V>) => !!t.disabled;
    let next = -1;
    if (e.key === 'ArrowRight') next = nextEnabled(list, i, 1, dis);
    else if (e.key === 'ArrowLeft') next = nextEnabled(list, i, -1, dis);
    else if (e.key === 'Home') next = nextEnabled(list, -1, 1, dis);
    else if (e.key === 'End') next = nextEnabled(list, list.length, -1, dis);
    if (next < 0) return;
    e.preventDefault();
    setValue(list[next].value);
    refs.current[next]?.focus();
  };

  return (
    <div className={cx(styles.tabs, size === 'sm' && styles.sm, className)}>
      <div role="tablist" aria-label={ariaLabel} className={styles.list}>
        {list.map((t, i) => {
          const selected = i === index;
          return (
            <button
              key={t.value}
              ref={(el) => {
                refs.current[i] = el;
              }}
              id={`${id}-tab-${i}`}
              type="button"
              role="tab"
              aria-selected={selected}
              aria-controls={`${id}-panel-${i}`}
              tabIndex={selected ? 0 : -1}
              disabled={t.disabled}
              className={styles.tab}
              onClick={() => setValue(t.value)}
              onKeyDown={(e) => onKey(e, i)}
            >
              <span>{t.label}</span>
              {t.badge !== undefined && t.badge !== null ? <span className={styles.badge}>{t.badge}</span> : null}
            </button>
          );
        })}
      </div>
      {list.map((t, i) => {
        const selected = i === index;
        if (!selected && !keepMounted) return null;
        return (
          <div
            key={t.value}
            id={`${id}-panel-${i}`}
            role="tabpanel"
            aria-labelledby={`${id}-tab-${i}`}
            hidden={!selected}
            tabIndex={0}
            className={styles.panel}
          >
            {t.content}
          </div>
        );
      })}
    </div>
  );
}
