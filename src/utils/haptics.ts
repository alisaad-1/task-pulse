import { Capacitor } from '@capacitor/core';
import { Haptics, ImpactStyle, NotificationType } from '@capacitor/haptics';

const isNative = (): boolean => Capacitor.isNativePlatform();

async function runHaptic(fn: () => Promise<void>): Promise<void> {
  if (!isNative()) return;
  try {
    await fn();
  } catch {
    // Ignore haptic errors on unsupported devices or simulators
  }
}

export const haptics = {
  impactLight: () => runHaptic(() => Haptics.impact({ style: ImpactStyle.Light })),
  impactMedium: () => runHaptic(() => Haptics.impact({ style: ImpactStyle.Medium })),
  impactHeavy: () => runHaptic(() => Haptics.impact({ style: ImpactStyle.Heavy })),
  selection: () => runHaptic(() => Haptics.selectionChanged()),
  notifySuccess: () => runHaptic(() => Haptics.notification({ type: NotificationType.Success })),
  notifyWarning: () => runHaptic(() => Haptics.notification({ type: NotificationType.Warning })),
  notifyError: () => runHaptic(() => Haptics.notification({ type: NotificationType.Error }))
};
