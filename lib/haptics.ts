// Short vibration patterns. In the app they use the phone's haptic motor (crisp taps); on the
// website they use navigator.vibrate, which Android browsers support and iPhone browsers ignore.

import { Haptics, ImpactStyle, NotificationType } from "@capacitor/haptics";
import { isNativeApp } from "./native";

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

const NATIVE: Record<Haptic, () => Promise<void>> = {
  tick: () => Haptics.selectionChanged(),
  tap: () => Haptics.impact({ style: ImpactStyle.Light }),
  yourTurn: async () => {
    await Haptics.impact({ style: ImpactStyle.Medium });
    await new Promise((r) => setTimeout(r, 110));
    await Haptics.impact({ style: ImpactStyle.Medium });
  },
  hurry: async () => {
    for (let i = 0; i < 3; i++) {
      await Haptics.impact({ style: ImpactStyle.Light });
      await new Promise((r) => setTimeout(r, 70));
    }
  },
  win: () => Haptics.impact({ style: ImpactStyle.Medium }),
  heavy: () => Haptics.impact({ style: ImpactStyle.Heavy }),
  error: () => Haptics.notification({ type: NotificationType.Error }),
  celebrate: () => Haptics.notification({ type: NotificationType.Success }),
};

let enabled = true;
export function setHaptics(on: boolean) {
  enabled = on;
}

export function vibrate(kind: Haptic) {
  if (!enabled || typeof navigator === "undefined" || document.hidden) return;
  if (isNativeApp()) void NATIVE[kind]().catch(() => {});
  else navigator.vibrate?.(PATTERNS[kind]);
}
