// Short vibration patterns. Android browsers support this; iPhone browsers ignore it silently.
// (The Android and iOS apps will use the native haptics plugin instead.)

const PATTERNS = {
  tick: 10,
  tap: 18,
  yourTurn: [35, 60, 35],
  hurry: [12, 50, 12, 50, 12],
  win: 45,
  heavy: 70,
  error: [40, 40, 40],
  celebrate: [30, 60, 30, 60, 90],
} satisfies Record<string, number | number[]>;

export type Haptic = keyof typeof PATTERNS;

let enabled = true;
export function setHaptics(on: boolean) {
  enabled = on;
}

export function vibrate(kind: Haptic) {
  if (!enabled || typeof navigator === "undefined" || document.hidden) return;
  navigator.vibrate?.(PATTERNS[kind]);
}
