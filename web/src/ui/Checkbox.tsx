'use client';

import { useId, type ReactNode } from 'react';
import styles from './Choice.module.css';
import { cx } from './cx';
import { IconCheck, IconMinus } from './icons';
import { useControllable } from './internal';

export interface CheckboxProps {
  /** `'mixed'` renders the indeterminate state. */
  checked?: boolean | 'mixed';
  defaultChecked?: boolean;
  onChange?: (checked: boolean) => void;
  label?: ReactNode;
  description?: ReactNode;
  disabled?: boolean;
  className?: string;
  id?: string;
  'aria-label'?: string;
}

/** Checkbox (role="checkbox"). Space toggles. */
export function Checkbox({
  checked: checkedProp,
  defaultChecked = false,
  onChange,
  label,
  description,
  disabled,
  className,
  id: idProp,
  'aria-label': ariaLabel,
}: CheckboxProps) {
  const autoId = useId();
  const id = idProp ?? autoId;
  const [checked, setChecked] = useControllable<boolean | 'mixed'>(
    checkedProp,
    defaultChecked,
    onChange as ((v: boolean | 'mixed') => void) | undefined,
  );
  const toggle = () => setChecked(checked === true ? false : true);

  const box = (
    <button
      id={id}
      type="button"
      role="checkbox"
      aria-checked={checked}
      aria-labelledby={label ? `${id}-label` : undefined}
      aria-describedby={description ? `${id}-desc` : undefined}
      aria-label={!label ? ariaLabel : undefined}
      disabled={disabled}
      className={styles.box}
      onClick={toggle}
      onKeyDown={(e) => {
        // Checkboxes toggle on Space only (Enter submits forms).
        if (e.key === 'Enter') e.preventDefault();
      }}
    >
      {checked === 'mixed' ? <IconMinus size={16} strokeWidth={2.5} /> : <IconCheck size={16} strokeWidth={2.5} />}
    </button>
  );

  if (!label) return <span className={className}>{box}</span>;

  return (
    <div
      className={cx(styles.row, disabled && styles.rowDisabled, className)}
      onClick={(e) => {
        if (disabled || (e.target as HTMLElement).closest('button')) return;
        toggle();
      }}
    >
      {box}
      <span className={styles.text}>
        <span className={styles.label} id={`${id}-label`}>
          {label}
        </span>
        {description ? (
          <span className={styles.desc} id={`${id}-desc`}>
            {description}
          </span>
        ) : null}
      </span>
    </div>
  );
}
