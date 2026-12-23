
import {
  createRide,
  finishRide,
  getActiveRideId,
} from './rideDatabase';

import {
  clearLiveRideNotificationState,
  pushInitialLiveRideNotification,
  requestRidePermissions,
  startRideTracking,
  stopRideTracking,
} from './rideTracking';

// Start a new ride
export async function beginRide(): Promise<number> {
  const hasPermissions = await requestRidePermissions();

  if (!hasPermissions) {
    throw new Error('Location permissions are required to start a ride.');
  }

  const activeRideId = await getActiveRideId();

  if (activeRideId !== null) {
    throw new Error('A ride is already active.');
  }

  const rideId = await createRide();

  try {
    await startRideTracking();
    await pushInitialLiveRideNotification(rideId);
    return rideId;
  } catch (error) {
    clearLiveRideNotificationState();
    await finishRide(rideId);
    throw error;
  }
}

// Finish the current ride
export async function endRide(): Promise<void> {
  const activeRideId = await getActiveRideId();

  if (activeRideId === null) {
    clearLiveRideNotificationState();
    return;
  }

  await stopRideTracking();
  await finishRide(activeRideId);
  clearLiveRideNotificationState();
}
