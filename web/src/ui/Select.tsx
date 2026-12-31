'use client';

import { useCallback, useId, useRef, useState, type KeyboardEvent, type ReactNode } from 'react';
import styles from './Popover.module.css';
import { cx } from './cx';
import { IconCheck, IconChevronDown } from './icons';
import {
  Portal,
  firstEnabled,
  nextEnabled,
  useAnchoredPosition,
  useControllable,
  useOutsideClick,
  useResetOnHide,
  useTypeahead,
} from './internal';
import { FieldShell } from './TextField';

export interface SelectOption<V extends string = string> {
  value: V;
  label: string;
  description?: string;
  icon?: ReactNode;
  disabled?: boolean;
}

export interface SelectProps<V extends string = string> {
  options: ReadonlyArray<SelectOption<V>>;
  value?: V | null;
  defaultValue?: V | null;
  onChange?: (value: V) => void;
  label?: ReactNode;
  hideLabel?: boolean;
  hint?: ReactNode;
  error?: ReactNode;
  placeholder?: string;
  disabled?: boolean;
  size?: 'sm' | 'md';
  className?: string;
  id?: string;
  /** Accessible name when there is no visible label. */
  'aria-label'?: string;
}

/** Custom listbox select. Keyboard: Enter/Space/Arrows open; Arrows/Home/End move; type to jump; Esc closes. */
export function Select<V extends string = string>({
  options,
  value: valueProp,
  defaultValue = null,
  onChange,
  label,
  hideLabel,
  hint,
  error,
  placeholder = 'Choose one',
  disabled,
  size = 'md',
  className,
  id: idProp,
  'aria-label': ariaLabel,
}: SelectProps<V>) {
  const autoId = useId();
  const id = idProp ?? autoId;
  const listId = `${id}-listbox`;
  const [value, setValue] = useControllable<V | null>(valueProp, defaultValue, onChange as ((v: V | null) => void) | undefined);
  const [open, setOpen] = useState(false);
  const [active, setActive] = useState(-1);
  const triggerRef = useRef<HTMLButtonElement>(null);
  const listRef = useRef<HTMLUListElement>(null);
  const items = options as SelectOption<V>[];
  const isDisabled = useCallback((o: SelectOption<V>) => !!o.disabled, []);
  const getLabel = useCallback((o: SelectOption<V>) => o.label, []);
  const typeahead = useTypeahead(items, getLabel, isDisabled);
  const pos = useAnchoredPosition(open, triggerRef, listRef, 'bottom-start');

  const selectedIndex = items.findIndex((o) => o.value === value);
  const selected = selectedIndex >= 0 ? items[selectedIndex] : null;

  useResetOnHide(() => setOpen(false));
  useOutsideClick([triggerRef, listRef], open, () => setOpen(false));

  const openList = (at?: number) => {
    if (disabled) return;
    setActive(at ?? (selectedIndex >= 0 ? selectedIndex : firstEnabled(items, isDisabled)));
    setOpen(true);
    requestAnimationFrame(() => listRef.current?.focus({ preventScroll: true }));
  };

  const close = (refocus = true) => {
    setOpen(false);
    if (refocus) triggerRef.current?.focus({ preventScroll: true });
  };

  const choose = (i: number) => {
    const o = items[i];
    if (!o || o.disabled) return;
    setValue(o.value);
    close();
  };

  const scrollIntoView = (i: number) => {
    const el = listRef.current?.querySelector<HTMLElement>(`[data-index="${i}"]`);
    el?.scrollIntoView({ block: 'nearest' });
  };

  const move = (i: number) => {
    if (i < 0) return;
    setActive(i);
    requestAnimationFrame(() => scrollIntoView(i));
  };

  const onTriggerKey = (e: KeyboardEvent<HTMLButtonElement>) => {
    if (disabled) return;
    if (['ArrowDown', 'ArrowUp', 'Enter', ' '].includes(e.key)) {
      e.preventDefault();
      if (e.key === 'ArrowUp') openList(selectedIndex >= 0 ? selectedIndex : firstEnabled(items, isDisabled, true));
      else openList();
      return;
    }
    const hit = typeahead(e.key, selectedIndex);
    if (hit >= 0) {
      e.preventDefault();
      setValue(items[hit].value);
    }
  };

  const onListKey = (e: KeyboardEvent<HTMLUListElement>) => {
    switch (e.key) {
      case 'ArrowDown':
        e.preventDefault();
        move(nextEnabled(items, active, 1, isDisabled));
        break;
      case 'ArrowUp':
        e.preventDefault();
        move(nextEnabled(items, active, -1, isDisabled));
        break;
      case 'Home':
        e.preventDefault();
        move(firstEnabled(items, isDisabled));
        break;
      case 'End':
        e.preventDefault();
        move(firstEnabled(items, isDisabled, true));
        break;
      case 'Enter':
      case ' ':
        e.preventDefault();
        choose(active);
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
          move(hit);
        }
      }
    }
  };

  return (
    <FieldShell
      id={id}
      label={label}
      hideLabel={hideLabel}
      hint={hint}
      error={error}
      hintId={`${id}-hint`}
      errorId={`${id}-error`}
      className={className}
    >
      <button
        ref={triggerRef}
        id={id}
        type="button"
        role="combobox"
        aria-haspopup="listbox"
        aria-expanded={open}
        aria-controls={open ? listId : undefined}
        aria-label={!label ? ariaLabel : undefined}
        aria-invalid={error ? true : undefined}
        aria-describedby={error ? `${id}-error` : hint ? `${id}-hint` : undefined}
        disabled={disabled}
        className={cx(styles.trigger, size === 'sm' && styles.triggerSm, error && styles.triggerInvalid)}
        onClick={() => (open ? close() : openList())}
        onKeyDown={onTriggerKey}
      >
        <span className={cx(styles.triggerValue, !selected && styles.placeholder)}>
          {selected?.icon ? <span className={styles.optionIcon}>{selected.icon}</span> : null}
          {selected ? selected.label : placeholder}
        </span>
        <IconChevronDown className={styles.chevron} size={18} />
      </button>
      {open ? (
        <Portal>
          <ul
            ref={listRef}
            id={listId}
            role="listbox"
            tabIndex={-1}
            aria-labelledby={label ? `${id}-label` : undefined}
            aria-label={!label ? ariaLabel : undefined}
            aria-activedescendant={active >= 0 ? `${id}-opt-${active}` : undefined}
            className={cx(styles.pop, 'on-card', !pos.ready && styles.pending)}
            data-side={pos.side}
            style={{ top: pos.top, left: pos.left, minWidth: pos.minWidth }}
            onKeyDown={onListKey}
            onBlur={(e) => {
              if (!e.currentTarget.contains(e.relatedTarget as Node) && e.relatedTarget !== triggerRef.current) setOpen(false);
            }}
          >
            {items.map((o, i) => (
              <li
                key={o.value}
                id={`${id}-opt-${i}`}
                data-index={i}
                role="option"
                aria-selected={o.value === value}
                aria-disabled={o.disabled || undefined}
                data-active={i === active}
                className={styles.option}
                onPointerMove={() => !o.disabled && active !== i && setActive(i)}
                onClick={() => choose(i)}
              >
                {o.value === value ? <IconCheck className={styles.check} size={16} /> : null}
                {o.icon ? <span className={styles.optionIcon}>{o.icon}</span> : null}
                <span className={styles.optionBody}>
                  <span>{o.label}</span>
                  {o.description ? <span className={styles.optionDesc}>{o.description}</span> : null}
                </span>
              </li>
            ))}
          </ul>
        </Portal>
      ) : null}
    </FieldShell>
  );
}
