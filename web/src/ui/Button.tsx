'use client';

import Link from 'next/link';
import type { AnchorHTMLAttributes, ButtonHTMLAttributes, ReactNode, Ref } from 'react';
import styles from './Button.module.css';
import { cx } from './cx';
import { Spinner } from './Spinner';

export type ButtonVariant = 'primary' | 'secondary' | 'ghost' | 'danger';
export type ButtonSize = 'sm' | 'md' | 'lg';

interface CommonProps {
  variant?: ButtonVariant;
  size?: ButtonSize;
  /** Leading icon. */
  icon?: ReactNode;
  /** Trailing icon. */
  iconEnd?: ReactNode;
  fullWidth?: boolean;
  children?: ReactNode;
}

export interface ButtonProps extends CommonProps, ButtonHTMLAttributes<HTMLButtonElement> {
  loading?: boolean;
  ref?: Ref<HTMLButtonElement>;
}

function classes(variant: ButtonVariant, size: ButtonSize, fullWidth?: boolean, extra?: string) {
  return cx(styles.button, styles[variant], size !== 'md' && styles[size], fullWidth && styles.full, extra);
}

function Inner({ icon, iconEnd, children }: Pick<CommonProps, 'icon' | 'iconEnd' | 'children'>) {
  return (
    <span className={styles.content}>
      {icon ? <span className={styles.iconSlot}>{icon}</span> : null}
      {children}
      {iconEnd ? <span className={styles.iconSlot}>{iconEnd}</span> : null}
    </span>
  );
}

export function Button({
  variant = 'primary',
  size = 'md',
  icon,
  iconEnd,
  fullWidth,
  loading = false,
  disabled,
  className,
  children,
  type = 'button',
  ref,
  ...rest
}: ButtonProps) {
  return (
    <button
      ref={ref}
      type={type}
      className={classes(variant, size, fullWidth, cx(loading && styles.loading, className))}
      disabled={disabled || loading}
      aria-busy={loading || undefined}
      {...rest}
    >
      <Inner icon={icon} iconEnd={iconEnd}>
        {children}
      </Inner>
      {loading ? <Spinner className={styles.spinner} size={size === 'sm' ? 14 : 18} label={null} /> : null}
    </button>
  );
}

export interface LinkButtonProps extends CommonProps, Omit<AnchorHTMLAttributes<HTMLAnchorElement>, 'href'> {
  href: string;
  prefetch?: boolean;
  replace?: boolean;
}

/** A Next.js <Link> with button styling, for navigation actions. */
export function LinkButton({
  variant = 'primary',
  size = 'md',
  icon,
  iconEnd,
  fullWidth,
  className,
  children,
  href,
  ...rest
}: LinkButtonProps) {
  return (
    <Link href={href} className={classes(variant, size, fullWidth, className)} {...rest}>
      <Inner icon={icon} iconEnd={iconEnd}>
        {children}
      </Inner>
    </Link>
  );
}
