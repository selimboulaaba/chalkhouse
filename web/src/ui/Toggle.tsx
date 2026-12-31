'use client';

import { useId, type ReactNode } from 'react';
import styles from './Choice.module.css';
import { cx } from './cx';
import { useControllable } from './internal';

export interface ToggleProps {
  checked?: boolean;
  defaultChecked?: boolean;
  onChange?: (checked: boolean) => void;
  label?: ReactNode;
  description?: ReactNode;
  /** Put the switch at the end of the row (settings lists). */
  alignEnd?: boolean;
  disabled?: boolean;
  className?: string;
  id?: string;
  'aria-label'?: string;
}

/** On/off switch (role="switch"). Space or Enter toggles. */
export function Toggle({
  checked: checkedProp,
  defaultChecked = false,
  onChange,
  label,
  description,
  alignEnd,
  disabled,
  className,
  id: idProp,
  'aria-label': ariaLabel,
}: ToggleProps) {
  const autoId = useId();
  const id = idProp ?? autoId;
  const [checked, setChecked] = useControllable(checkedProp, defaultChecked, onChange);

  const control = (
    <button
      id={id}
      type="button"
      role="switch"
      aria-checked={checked}
      aria-labelledby={label ? `${id}-label` : undefined}
      aria-describedby={description ? `${id}-desc` : undefined}
      aria-label={!label ? ariaLabel : undefined}
      disabled={disabled}
      className={styles.switch}
      onClick={() => setChecked(!checked)}
    >
      <span className={styles.knob} aria-hidden="true" />
    </button>
  );

  if (!label) return <span className={className}>{control}</span>;

  return (
    <div
      className={cx(styles.row, alignEnd && styles.rowEnd, disabled && styles.rowDisabled, className)}
      onClick={(e) => {
        if (disabled || (e.target as HTMLElement).closest('button')) return;
        setChecked(!checked);
      }}
    >
      {alignEnd ? null : control}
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
      {alignEnd ? control : null}
    </div>
  );
}
