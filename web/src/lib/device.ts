/** The main way to point on this device is a finger: a phone or a tablet. */
export const hasTouchScreen = (): boolean => typeof window !== 'undefined' && window.matchMedia('(pointer: coarse)').matches;
