'use client';

// Human names for KeyboardEvent.code values. Bindings are stored as physical key codes
// (so WASD stays in the same place on AZERTY/QWERTZ), but shown with the label printed on
// the user's keyboard when the browser can tell us (Chrome/Edge Keyboard Map API).

import { useSyncExternalStore } from 'react';

const NAMED: Record<string, string> = {
  ShiftLeft: 'Left Shift',
  ShiftRight: 'Right Shift',
  ControlLeft: 'Left Ctrl',
  ControlRight: 'Right Ctrl',
  AltLeft: 'Left Alt',
  AltRight: 'Right Alt',
  MetaLeft: 'Left Meta',
  MetaRight: 'Right Meta',
  ArrowUp: '↑',
  ArrowDown: '↓',
  ArrowLeft: '←',
  ArrowRight: '→',
  Space: 'Space',
  Enter: 'Enter',
  Tab: 'Tab',
  Backspace: 'Backspace',
  CapsLock: 'Caps Lock',
  Escape: 'Esc',
  Backquote: '`',
  Minus: '-',
  Equal: '=',
  BracketLeft: '[',
  BracketRight: ']',
  Backslash: '\\',
  Semicolon: ';',
  Quote: "'",
  Comma: ',',
  Period: '.',
  Slash: '/',
};

let layout: Map<string, string> | null = null;
let version = 0;
const listeners = new Set<() => void>();

type KeyboardWithMap = { getLayoutMap?: () => Promise<Map<string, string>> };

function loadLayout(): void {
  if (typeof navigator === 'undefined' || layout) return;
  const kb = (navigator as Navigator & { keyboard?: KeyboardWithMap }).keyboard;
  kb?.getLayoutMap?.()
    .then((m) => {
      layout = m;
      version += 1;
      listeners.forEach((l) => l());
    })
    .catch(() => {});
}

export function keyLabel(code: string | null): string {
  if (!code) return '—';
  if (NAMED[code]) return NAMED[code];
  // AZERTY prints "&" and "1" on the same key; everyone calls it 1.
  if (code.startsWith('Digit')) return code.slice(5);
  const printed = layout?.get(code);
  if (printed && printed.trim()) return printed.length === 1 ? printed.toUpperCase() : printed;
  if (code.startsWith('Key')) return code.slice(3);
  if (code.startsWith('Numpad')) return `Num ${code.slice(6)}`;
  return code;
}

/** Re-renders once the keyboard layout is known, and returns the label function. */
export function useKeyLabel(): (code: string | null) => string {
  useSyncExternalStore(
    (cb) => {
      listeners.add(cb);
      loadLayout();
      return () => listeners.delete(cb);
    },
    () => version,
    () => 0,
  );
  return keyLabel;
}
