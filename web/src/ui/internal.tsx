'use client';

import {
  useCallback,
  useEffect,
  useLayoutEffect,
  useRef,
  useState,
  useSyncExternalStore,
  type ReactNode,
  type RefObject,
} from 'react';
import { createPortal } from 'react-dom';

export { cx } from './cx';

const noopSubscribe = () => () => {};

/** True after hydration on the client. */
export function useIsClient(): boolean {
  return useSyncExternalStore(
    noopSubscribe,
    () => true,
    () => false,
  );
}

export function Portal({ children }: { children: ReactNode }) {
  const isClient = useIsClient();
  if (!isClient) return null;
  return createPortal(children, document.body);
}

/** Controlled/uncontrolled state helper. */
export function useControllable<T>(
  value: T | undefined,
  defaultValue: T,
  onChange?: (v: T) => void,
): [T, (v: T) => void] {
  const [inner, setInner] = useState<T>(defaultValue);
  const controlled = value !== undefined;
  const current = controlled ? (value as T) : inner;
  const set = useCallback(
    (v: T) => {
      if (!controlled) setInner(v);
      onChange?.(v);
    },
    [controlled, onChange],
  );
  return [current, set];
}

/** Close transient UI when Next's <Activity> hides the route (see Next docs: preserving UI state). */
export function useResetOnHide(reset: () => void) {
  const ref = useRef(reset);
  useLayoutEffect(() => {
    ref.current = reset;
  });
  useLayoutEffect(() => () => ref.current(), []);
}

export function useOutsideClick(
  refs: Array<RefObject<HTMLElement | null>>,
  active: boolean,
  onOutside: () => void,
) {
  const cb = useRef(onOutside);
  useLayoutEffect(() => {
    cb.current = onOutside;
  });
  useEffect(() => {
    if (!active) return;
    const handler = (e: PointerEvent) => {
      const t = e.target as Node | null;
      if (!t) return;
      for (const r of refs) if (r.current && r.current.contains(t)) return;
      cb.current();
    };
    document.addEventListener('pointerdown', handler, true);
    return () => document.removeEventListener('pointerdown', handler, true);
    // refs are stable ref objects
    // eslint-disable-next-line react-hooks/exhaustive-deps
  }, [active]);
}

export type Placement = 'bottom-start' | 'bottom-end' | 'top-start' | 'top-end' | 'top' | 'bottom';

export interface AnchoredPosition {
  top: number;
  left: number;
  minWidth: number;
  side: 'top' | 'bottom';
  ready: boolean;
}

/** Position a fixed floating element next to an anchor; flips when there is no room. */
export function useAnchoredPosition(
  open: boolean,
  anchorRef: RefObject<HTMLElement | null>,
  floatingRef: RefObject<HTMLElement | null>,
  placement: Placement = 'bottom-start',
  offset = 6,
): AnchoredPosition {
  const [pos, setPos] = useState<AnchoredPosition>({ top: 0, left: 0, minWidth: 0, side: 'bottom', ready: false });

  const update = useCallback(() => {
    const a = anchorRef.current;
    const f = floatingRef.current;
    if (!a || !f) return;
    const r = a.getBoundingClientRect();
    const fw = f.offsetWidth;
    const fh = f.offsetHeight;
    const vw = window.innerWidth;
    const vh = window.innerHeight;
    const margin = 8;

    let side: 'top' | 'bottom' = placement.startsWith('top') ? 'top' : 'bottom';
    if (side === 'bottom' && r.bottom + offset + fh > vh - margin && r.top - offset - fh > margin) side = 'top';
    else if (side === 'top' && r.top - offset - fh < margin && r.bottom + offset + fh < vh - margin) side = 'bottom';
    const top = side === 'bottom' ? r.bottom + offset : r.top - offset - fh;

    let left: number;
    if (placement.endsWith('end')) left = r.right - fw;
    else if (placement === 'top' || placement === 'bottom') left = r.left + r.width / 2 - fw / 2;
    else left = r.left;
    left = Math.max(margin, Math.min(left, vw - fw - margin));

    setPos({ top: Math.round(top), left: Math.round(left), minWidth: Math.round(r.width), side, ready: true });
  }, [anchorRef, floatingRef, placement, offset]);

  useLayoutEffect(() => {
    if (!open) return;
    update();
    const raf = requestAnimationFrame(update);
    window.addEventListener('resize', update);
    window.addEventListener('scroll', update, true);
    return () => {
      cancelAnimationFrame(raf);
      window.removeEventListener('resize', update);
      window.removeEventListener('scroll', update, true);
    };
  }, [open, update]);

  return open ? pos : { ...pos, ready: false };
}

const FOCUSABLE =
  'a[href], area[href], button:not([disabled]), input:not([disabled]), textarea:not([disabled]), select:not([disabled]), [tabindex]:not([tabindex="-1"]), [contenteditable="true"]';

export function getFocusable(root: HTMLElement): HTMLElement[] {
  return Array.from(root.querySelectorAll<HTMLElement>(FOCUSABLE)).filter(
    (el) => !el.hasAttribute('disabled') && el.getAttribute('aria-hidden') !== 'true' && el.offsetParent !== null,
  );
}

/** Trap Tab focus inside `ref` while active; restores focus to the previously focused element on release. */
export function useFocusTrap(ref: RefObject<HTMLElement | null>, active: boolean, initialFocus?: RefObject<HTMLElement | null>) {
  useEffect(() => {
    if (!active) return;
    const root = ref.current;
    if (!root) return;
    const previous = document.activeElement as HTMLElement | null;

    const focusFirst = () => {
      const target = initialFocus?.current ?? getFocusable(root)[0] ?? root;
      target.focus({ preventScroll: true });
    };
    const raf = requestAnimationFrame(focusFirst);

    const onKey = (e: KeyboardEvent) => {
      if (e.key !== 'Tab') return;
      const items = getFocusable(root);
      if (items.length === 0) {
        e.preventDefault();
        root.focus();
        return;
      }
      const first = items[0];
      const last = items[items.length - 1];
      const activeEl = document.activeElement;
      if (e.shiftKey && (activeEl === first || !root.contains(activeEl))) {
        e.preventDefault();
        last.focus();
      } else if (!e.shiftKey && (activeEl === last || !root.contains(activeEl))) {
        e.preventDefault();
        first.focus();
      }
    };
    document.addEventListener('keydown', onKey, true);
    return () => {
      cancelAnimationFrame(raf);
      document.removeEventListener('keydown', onKey, true);
      if (previous && typeof previous.focus === 'function' && document.contains(previous)) {
        previous.focus({ preventScroll: true });
      }
    };
  }, [active, ref, initialFocus]);
}

/** Lock page scroll while active (stacking-safe). */
let scrollLocks = 0;
export function useScrollLock(active: boolean) {
  useEffect(() => {
    if (!active) return;
    scrollLocks += 1;
    const { body, documentElement } = document;
    const prevOverflow = body.style.overflow;
    const prevPad = body.style.paddingRight;
    const sbw = window.innerWidth - documentElement.clientWidth;
    if (scrollLocks === 1) {
      body.style.overflow = 'hidden';
      if (sbw > 0) body.style.paddingRight = `${sbw}px`;
    }
    return () => {
      scrollLocks -= 1;
      if (scrollLocks === 0) {
        body.style.overflow = prevOverflow;
        body.style.paddingRight = prevPad;
      }
    };
  }, [active]);
}

/** Typeahead: accumulate keys for 500ms, return the matching index. */
export function useTypeahead<T>(items: T[], getLabel: (item: T) => string, isDisabled?: (item: T) => boolean) {
  const buf = useRef('');
  const timer = useRef<ReturnType<typeof setTimeout> | null>(null);
  return useCallback(
    (key: string, from: number): number => {
      if (key.length !== 1 || key === ' ') return -1;
      if (timer.current) clearTimeout(timer.current);
      buf.current += key.toLowerCase();
      timer.current = setTimeout(() => {
        buf.current = '';
      }, 500);
      const q = buf.current;
      const n = items.length;
      const start = q.length === 1 ? from + 1 : from;
      for (let i = 0; i < n; i++) {
        const idx = (start + i + n) % n;
        const it = items[idx];
        if (isDisabled?.(it)) continue;
        if (getLabel(it).toLowerCase().startsWith(q)) return idx;
      }
      return -1;
    },
    [items, getLabel, isDisabled],
  );
}

export function nextEnabled<T>(items: T[], from: number, dir: 1 | -1, isDisabled?: (item: T) => boolean): number {
  const n = items.length;
  if (n === 0) return -1;
  for (let i = 1; i <= n; i++) {
    const idx = (from + dir * i + n * 2) % n;
    if (!isDisabled?.(items[idx])) return idx;
  }
  return from;
}

export function firstEnabled<T>(items: T[], isDisabled?: (item: T) => boolean, fromEnd = false): number {
  const n = items.length;
  for (let i = 0; i < n; i++) {
    const idx = fromEnd ? n - 1 - i : i;
    if (!isDisabled?.(items[idx])) return idx;
  }
  return -1;
}
