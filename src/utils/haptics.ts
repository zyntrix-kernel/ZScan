/**
 * Safe, zero-dependency haptic feedback for Android Chrome & Capacitor APK.
 * Silently no-ops on desktop browsers or devices without vibration support.
 */
export function triggerHaptic(kind: 'light' | 'medium' | 'success' = 'light'): void {
  try {
    if (typeof navigator === 'undefined' || typeof navigator.vibrate !== 'function') return;
    if (kind === 'success') {
      navigator.vibrate([14, 40, 20]);
    } else if (kind === 'medium') {
      navigator.vibrate(22);
    } else {
      navigator.vibrate(10);
    }
  } catch {
    // Ignore blocked vibration calls
  }
}
