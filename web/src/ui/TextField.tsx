'use client';

import {
  useId,
  useRef,
  type InputHTMLAttributes,
  type MouseEvent,
  type ReactNode,
  type Ref,
  type RefObject,
  type TextareaHTMLAttributes,
} from 'react';
import styles from './Field.module.css';
import { cx } from './cx';
import { IconAlert } from './icons';

interface FieldChrome {
  label?: ReactNode;
  /** Hide the label visually but keep it for screen readers. */
  hideLabel?: boolean;
  hint?: ReactNode;
  error?: ReactNode;
  optional?: boolean;
  /** Content inside the field before the text, e.g. an icon. */
  prefix?: ReactNode;
  /** Content inside the field after the text, e.g. a button. */
  suffix?: ReactNode;
  size?: 'sm' | 'md';
  className?: string;
}

export interface TextFieldProps extends FieldChrome, Omit<InputHTMLAttributes<HTMLInputElement>, 'size' | 'prefix' | 'type'> {
  type?: 'text' | 'email' | 'search' | 'password' | 'url' | 'tel';
  multiline?: false;
  ref?: Ref<HTMLInputElement>;
}

export interface TextAreaFieldProps extends FieldChrome, Omit<TextareaHTMLAttributes<HTMLTextAreaElement>, 'prefix'> {
  multiline: true;
  ref?: Ref<HTMLTextAreaElement>;
}

/** Field label + hint + error wrapper, usable around custom controls. */
export function FieldShell({
  id,
  label,
  hideLabel,
  hint,
  error,
  optional,
  hintId,
  errorId,
  className,
  children,
  labelAs = 'label',
}: {
  id: string;
  label?: ReactNode;
  hideLabel?: boolean;
  hint?: ReactNode;
  error?: ReactNode;
  optional?: boolean;
  hintId: string;
  errorId: string;
  className?: string;
  children: ReactNode;
  /** Use 'span' when the control is not a native labelable element (it then uses aria-labelledby). */
  labelAs?: 'label' | 'span';
}) {
  const LabelTag = labelAs;
  return (
    <div className={cx(styles.field, className)}>
      {label ? (
        <div className={cx(styles.labelRow, hideLabel && 'sr-only')}>
          <LabelTag className={styles.label} id={`${id}-label`} {...(labelAs === 'label' ? { htmlFor: id } : {})}>
            {label}
          </LabelTag>
          {optional ? <span className={styles.optional}>Optional</span> : null}
        </div>
      ) : null}
      {children}
      {error ? (
        <p className={styles.error} id={errorId} role="alert">
          <IconAlert size={15} />
          <span>{error}</span>
        </p>
      ) : hint ? (
        <p className={styles.hint} id={hintId}>
          {hint}
        </p>
      ) : null}
    </div>
  );
}

export function TextField(props: TextFieldProps | TextAreaFieldProps) {
  const autoId = useId();
  const id = props.id ?? autoId;
  const hintId = `${id}-hint`;
  const errorId = `${id}-error`;
  const localRef = useRef<HTMLInputElement | HTMLTextAreaElement | null>(null);

  const { label, hideLabel, hint, error, optional, prefix, suffix, size = 'md', className, disabled } = props;
  const describedBy = [error ? errorId : hint ? hintId : null, props['aria-describedby']].filter(Boolean).join(' ') || undefined;

  const focusInput = (e: MouseEvent) => {
    if (e.target !== e.currentTarget) return;
    e.preventDefault();
    localRef.current?.focus();
  };

  let control: ReactNode;
  if (props.multiline) {
    const {
      label: _l, hideLabel: _h, hint: _hi, error: _e, optional: _o, prefix: _p, suffix: _s, size: _sz, className: _c,
      multiline: _m, ref, ...rest
    } = props;
    control = (
      <textarea
        {...rest}
        id={id}
        ref={(el) => {
          localRef.current = el;
          if (typeof ref === 'function') ref(el);
          else if (ref) (ref as RefObject<HTMLTextAreaElement | null>).current = el;
        }}
        className={styles.input}
        aria-invalid={error ? true : undefined}
        aria-describedby={describedBy}
      />
    );
  } else {
    const {
      label: _l, hideLabel: _h, hint: _hi, error: _e, optional: _o, prefix: _p, suffix: _s, size: _sz, className: _c,
      multiline: _m, ref, type = 'text', ...rest
    } = props;
    control = (
      <input
        {...rest}
        id={id}
        type={type}
        ref={(el) => {
          localRef.current = el;
          if (typeof ref === 'function') ref(el);
          else if (ref) (ref as RefObject<HTMLInputElement | null>).current = el;
        }}
        className={styles.input}
        aria-invalid={error ? true : undefined}
        aria-describedby={describedBy}
      />
    );
  }

  return (
    <FieldShell
      id={id}
      label={label}
      hideLabel={hideLabel}
      hint={hint}
      error={error}
      optional={optional}
      hintId={hintId}
      errorId={errorId}
      className={className}
    >
      <div
        className={cx(
          styles.control,
          size === 'sm' && styles.sm,
          props.multiline && styles.multiline,
          error && styles.invalid,
          disabled && styles.disabled,
        )}
        onMouseDown={focusInput}
      >
        {prefix ? <span className={styles.adornment}>{prefix}</span> : null}
        {control}
        {suffix ? <span className={styles.adornment}>{suffix}</span> : null}
      </div>
    </FieldShell>
  );
}
