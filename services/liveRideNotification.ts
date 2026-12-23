import { NativeModules, Platform } from 'react-native';

import type { LiveNotificationPayload } from './liveRideMetrics';

type WayvoraLiveNotificationNative = {
  updateLiveNotification: (payload: {
    rideId: number;
    startedAtMs: number;
    avgSpeedText: string;
    topSpeedText: string;
    currentArea: string;
  }) => void;
  clearLiveNotification: () => void;
};

const nativeModule =
  Platform.OS === 'android'
    ? (NativeModules.WayvoraLiveNotification as
        | WayvoraLiveNotificationNative
        | undefined)
    : undefined;

/**
 * Updates the ongoing Android foreground ride notification in place using
 * Wayvora's Black & Warm Silver RemoteViews layout and native Chronometer.
 * Fails silently when unavailable (e.g. web, iOS, or pre-rebuild dev builds).
 */
export function updateAndroidLiveRideNotification(
  payload: LiveNotificationPayload
): void {
  if (!nativeModule?.updateLiveNotification) {
    return;
  }

  try {
    nativeModule.updateLiveNotification({
      rideId: payload.rideId,
      startedAtMs: payload.startedAtMs,
      avgSpeedText: payload.avgSpeedText,
      topSpeedText: payload.topSpeedText,
      currentArea: payload.currentArea,
    });
  } catch (error) {
    console.warn('Wayvora live notification update failed:', error);
  }
}

export function clearAndroidLiveRideNotification(): void {
  if (!nativeModule?.clearLiveNotification) {
    return;
  }

  try {
    nativeModule.clearLiveNotification();
  } catch (error) {
    console.warn('Wayvora live notification clear failed:', error);
  }
}
