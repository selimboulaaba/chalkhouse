'use client';

import Link from 'next/link';
import { useCallback, useId, useRef, useState, type KeyboardEvent, type ReactNode } from 'react';
import styles from './Popover.module.css';
import { cx } from './cx';
import {
  Portal,
  firstEnabled,
  nextEnabled,
  useAnchoredPosition,
  useOutsideClick,
  useResetOnHide,
  useTypeahead,
  type Placement,
} from './internal';

export type MenuEntry =
  | {
      type?: 'item';
      label: string;
      icon?: ReactNode;
      onSelect?: () => void;
      /** Renders the item as a link. */
      href?: string;
      tone?: 'default' | 'danger';
      disabled?: boolean;
    }
  | { type: 'separator' }
  | { type: 'label'; label: string };

type ItemEntry = Extract<MenuEntry, { label: string; type?: 'item' }>;

export interface MenuProps {
  items: MenuEntry[];
  /** Render the trigger. Spread `props` onto a button (IconButton, Button...). */
  trigger: (props: {
    ref: (el: HTMLButtonElement | null) => void;
    'aria-haspopup': 'menu';
    'aria-expanded': boolean;
    'aria-controls': string | undefined;
    onClick: () => void;
    onKeyDown: (e: KeyboardEvent<HTMLButtonElement>) => void;
    id: string;
  }) => ReactNode;
  placement?: Placement;
  'aria-label'?: string;
}

/** Dropdown action menu (role="menu"). Arrows, Home/End, typeahead, Enter to run, Esc to close. */
export function Menu({ items, trigger, placement = 'bottom-end', 'aria-label': ariaLabel }: MenuProps) {
  const id = useId();
  const [open, setOpen] = useState(false);
  const [active, setActive] = useState(-1);
  const triggerRef = useRef<HTMLButtonElement | null>(null);
  const menuRef = useRef<HTMLDivElement>(null);
  const pos = useAnchoredPosition(open, triggerRef, menuRef, placement);

  // Indexable list of actionable entries.
  const actionable = items
    .map((it, i) => ({ it, i }))
    .filter((x): x is { it: ItemEntry; i: number } => x.it.type === undefined || x.it.type === 'item');
  const isDisabled = useCallback((x: { it: ItemEntry }) => !!x.it.disabled, []);
  const getLabel = useCallback((x: { it: ItemEntry }) => x.it.label, []);
  const typeahead = useTypeahead(actionable, getLabel, isDisabled);

  useResetOnHide(() => setOpen(false));
  useOutsideClick([triggerRef, menuRef], open, () => setOpen(false));

  const openMenu = (at: 'first' | 'last' = 'first') => {
    setActive(firstEnabled(actionable, isDisabled, at === 'last'));
    setOpen(true);
    requestAnimationFrame(() => menuRef.current?.focus({ preventScroll: true }));
  };

  const close = (refocus = true) => {
    setOpen(false);
    if (refocus) triggerRef.current?.focus({ preventScroll: true });
  };

  const runAt = (k: number) => {
    const entry = actionable[k];
    if (!entry || entry.it.disabled) return;
    if (entry.it.href) {
      // The link's own onClick closes the menu and runs onSelect.
      menuRef.current?.querySelector<HTMLAnchorElement>(`[data-k="${k}"]`)?.click();
      return;
    }
    close();
    entry.it.onSelect?.();
  };

  const onMenuKey = (e: KeyboardEvent<HTMLDivElement>) => {
    switch (e.key) {
      case 'ArrowDown':
        e.preventDefault();
        setActive(nextEnabled(actionable, active, 1, isDisabled));
        break;
      case 'ArrowUp':
        e.preventDefault();
        setActive(nextEnabled(actionable, active, -1, isDisabled));
        break;
      case 'Home':
        e.preventDefault();
        setActive(firstEnabled(actionable, isDisabled));
        break;
      case 'End':
        e.preventDefault();
        setActive(firstEnabled(actionable, isDisabled, true));
        break;
      case 'Enter':
      case ' ':
        e.preventDefault();
        runAt(active);
        break;
      case 'Escape':
        e.preventDefault();
        e.stopPropagation();
        close();
        break;
      case 'Tab':
        setOpen(false);
        break;
      default: {
        const hit = typeahead(e.key, active);
        if (hit >= 0) {
          e.preventDefault();
          setActive(hit);
        }
      }
    }
  };

  // Map entry index -> actionable index, computed up front (no mutation during render).
  const actionIndex = new Map(actionable.map((x, k) => [x.i, k]));

  return (
    <>
      {/* eslint-disable-next-line react-hooks/refs -- the callback ref only runs at commit */}
      {trigger({
        ref: (el) => {
          triggerRef.current = el;
        },
        id: `${id}-trigger`,
        'aria-haspopup': 'menu',
        'aria-expanded': open,
        'aria-controls': open ? `${id}-menu` : undefined,
        onClick: () => (open ? close() : openMenu()),
        onKeyDown: (e) => {
          if (e.key === 'ArrowDown' || e.key === 'Enter' || e.key === ' ') {
            e.preventDefault();
            openMenu('first');
          } else if (e.key === 'ArrowUp') {
            e.preventDefault();
            openMenu('last');
          }
        },
      })}
      {open ? (
        <Portal>
          <div
            ref={menuRef}
            id={`${id}-menu`}
            role="menu"
            tabIndex={-1}
            aria-label={ariaLabel}
            aria-labelledby={ariaLabel ? undefined : `${id}-trigger`}
            aria-activedescendant={active >= 0 ? `${id}-item-${active}` : undefined}
            className={cx(styles.pop, 'on-card', !pos.ready && styles.pending)}
            data-side={pos.side}
            style={{ top: pos.top, left: pos.left }}
            onKeyDown={onMenuKey}
            onBlur={(e) => {
              if (!e.currentTarget.contains(e.relatedTarget as Node) && e.relatedTarget !== triggerRef.current) setOpen(false);
            }}
          >
            {items.map((it, i) => {
              if (it.type === 'separator') return <div key={`s${i}`} role="separator" className={styles.separator} />;
              if (it.type === 'label')
                return (
                  <div key={`l${i}`} className={styles.menuLabel} role="presentation">
                    {it.label}
                  </div>
                );
              const idx = actionIndex.get(i) ?? -1;
              const common = {
                id: `${id}-item-${idx}`,
                role: 'menuitem' as const,
                tabIndex: -1,
                'data-active': idx === active,
                'data-k': idx,
                'aria-disabled': it.disabled || undefined,
                className: cx(styles.option, styles.menuItem, it.tone === 'danger' && styles.menuDanger),
                onPointerMove: () => !it.disabled && active !== idx && setActive(idx),
              };
              const inner = (
                <>
                  {it.icon ? <span className={styles.optionIcon}>{it.icon}</span> : null}
                  <span>{it.label}</span>
                </>
              );
              return it.href ? (
                <Link
                  key={`i${i}`}
                  href={it.href}
                  {...common}
                  onClick={() => {
                    setOpen(false);
                    it.onSelect?.();
                  }}
                >
                  {inner}
                </Link>
              ) : (
                <div
                  key={`i${i}`}
                  {...common}
                  onClick={() => {
                    if (it.disabled) return;
                    close();
                    it.onSelect?.();
                  }}
                >
                  {inner}
                </div>
              );
            })}
          </div>
        </Portal>
      ) : null}
    </>
  );
}
