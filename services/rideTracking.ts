
import * as Location from 'expo-location';
import * as TaskManager from 'expo-task-manager';

import {
  getActiveRideId,
  getLastRideLocation,
  getRideById,
  getRideLocations,
  saveRideLocation,
  updateRideDistance,
} from './rideDatabase';

import { calculateDistance } from './rideCalculations';
import {
  applyLiveGpsFix,
  createLiveRideState,
  formatLiveNotificationPayload,
  formatLocalityArea,
  type LiveRideState,
  shouldReverseGeocode,
  shouldUpdateNotification,
} from './liveRideMetrics';
import {
  clearAndroidLiveRideNotification,
  updateAndroidLiveRideNotification,
} from './liveRideNotification';

export const RIDE_LOCATION_TASK = 'WAYVORA_RIDE_LOCATION_TASK';

const LOCATION_CACHE_DURATION = 30 * 1000;
const LAST_KNOWN_MAX_AGE = 2 * 60 * 1000;
const LOCATION_TIMEOUT = 12000;
const FALLBACK_TIMEOUT = 8000;

let cachedLocation: {
  latitude: number;
  longitude: number;
  timestamp: number;
} | null = null;

let pendingLocationRequest: Promise<{
  latitude: number;
  longitude: number;
}> | null = null;

let liveState: LiveRideState | null = null;
let geocodingInFlight = false;

async function ensureLiveState(rideId: number): Promise<LiveRideState> {
  if (liveState && liveState.rideId === rideId) {
    return liveState;
  }

  const ride = await getRideById(rideId);
  const startedAtMs = ride?.started_at
    ? new Date(ride.started_at).getTime()
    : Date.now();
  const safeStartMs = Number.isFinite(startedAtMs) ? startedAtMs : Date.now();

  let state = createLiveRideState(rideId, safeStartMs);

  // Hydrate from existing GPS rows on app restart / background recovery.
  const existingLocations = await getRideLocations(rideId);
  for (const loc of existingLocations) {
    const ts = new Date(loc.recorded_at).getTime();
    if (!Number.isFinite(ts)) continue;
    state = applyLiveGpsFix(state, {
      latitude: loc.latitude,
      longitude: loc.longitude,
      speed: loc.speed,
      accuracy: loc.accuracy,
      timestamp: ts,
    });
  }

  liveState = state;
  return state;
}

function maybeRefreshLocalityArea(
  rideId: number,
  latitude: number,
  longitude: number,
  nowMs: number
): void {
  if (geocodingInFlight || !liveState || liveState.rideId !== rideId) {
    return;
  }
  if (!shouldReverseGeocode(liveState, latitude, longitude, nowMs)) {
    return;
  }

  geocodingInFlight = true;
  liveState = {
    ...liveState,
    lastGeocodeMs: nowMs,
    lastGeocodeCoords: { latitude, longitude },
  };

  Location.reverseGeocodeAsync({ latitude, longitude })
    .then((places) => {
      if (!liveState || liveState.rideId !== rideId) return;
      const formatted = places?.[0] ? formatLocalityArea(places[0]) : null;
      if (formatted && formatted !== liveState.currentArea) {
        liveState = {
          ...liveState,
          currentArea: formatted,
          lastNotificationUpdateMs: Date.now(),
        };
        updateAndroidLiveRideNotification(
          formatLiveNotificationPayload(liveState)
        );
      }
    })
    .catch(() => {
      // Preserve last valid area silently when network or geocoding fails.
    })
    .finally(() => {
      geocodingInFlight = false;
    });
}

export async function pushInitialLiveRideNotification(
  rideId: number
): Promise<void> {
  const state = await ensureLiveState(rideId);
  const nowMs = Date.now();
  liveState = { ...state, lastNotificationUpdateMs: nowMs };
  updateAndroidLiveRideNotification(formatLiveNotificationPayload(liveState));
}

export function clearLiveRideNotificationState(): void {
  liveState = null;
  geocodingInFlight = false;
  clearAndroidLiveRideNotification();
}

function isValidLocation(
  location: Location.LocationObject | null
): location is Location.LocationObject {
  if (!location) return false;

  const { latitude, longitude } = location.coords;

  return (
    Number.isFinite(latitude) &&
    Number.isFinite(longitude) &&
    latitude >= -90 &&
    latitude <= 90 &&
    longitude >= -180 &&
    longitude <= 180
  );
}

function getCoordinates(location: Location.LocationObject) {
  return {
    latitude: location.coords.latitude,
    longitude: location.coords.longitude,
  };
}

function withTimeout<T>(
  promise: Promise<T>,
  timeout: number,
  message: string
): Promise<T> {
  return new Promise<T>((resolve, reject) => {
    const timer = setTimeout(() => {
      reject(new Error(message));
    }, timeout);

    promise.then(
      (result) => {
        clearTimeout(timer);
        resolve(result);
      },
      (error) => {
        clearTimeout(timer);
        reject(error);
      }
    );
  });
}

// Background GPS task
TaskManager.defineTask(RIDE_LOCATION_TASK, async ({ data, error }) => {
  if (error) {
    console.error('Wayvora GPS task error:', error.message);
    return;
  }

  const locations = (
    data as { locations?: Location.LocationObject[] } | undefined
  )?.locations;

  if (!locations || locations.length === 0) {
    return;
  }

  try {
    const rideId = await getActiveRideId();

    if (rideId === null) {
      clearLiveRideNotificationState();
      return;
    }

    let state = await ensureLiveState(rideId);
    let latestValidCoords: { latitude: number; longitude: number } | null = null;

    for (const location of locations) {
      if (
        location.coords.accuracy === null ||
        location.coords.accuracy > 50
      ) {
        continue;
      }

      const previousLocation = await getLastRideLocation(rideId);

      let distance = 0;

      if (previousLocation) {
        distance = calculateDistance(
          previousLocation.latitude,
          previousLocation.longitude,
          location.coords.latitude,
          location.coords.longitude
        );

        if (distance > 500) {
          continue;
        }
      }

      await saveRideLocation(rideId, {
        latitude: location.coords.latitude,
        longitude: location.coords.longitude,
        altitude: location.coords.altitude,
        accuracy: location.coords.accuracy,
        speed: location.coords.speed,
        timestamp: location.timestamp,
      });

      if (distance > 0) {
        await updateRideDistance(rideId, distance);
      }

      state = applyLiveGpsFix(state, {
        latitude: location.coords.latitude,
        longitude: location.coords.longitude,
        speed: location.coords.speed,
        accuracy: location.coords.accuracy,
        timestamp: location.timestamp,
      });

      latestValidCoords = {
        latitude: location.coords.latitude,
        longitude: location.coords.longitude,
      };
    }

    liveState = state;
    const nowMs = Date.now();

    if (latestValidCoords) {
      maybeRefreshLocalityArea(
        rideId,
        latestValidCoords.latitude,
        latestValidCoords.longitude,
        nowMs
      );
    }

    if (shouldUpdateNotification(state, nowMs)) {
      liveState = { ...state, lastNotificationUpdateMs: nowMs };
      updateAndroidLiveRideNotification(
        formatLiveNotificationPayload(liveState)
      );
    }
  } catch (taskError) {
    console.error('Wayvora GPS processing error:', taskError);
  }
});

// Request location permissions
export async function requestRidePermissions(): Promise<boolean> {
  const foreground =
    await Location.requestForegroundPermissionsAsync();

  if (foreground.status !== 'granted') {
    return false;
  }

  const background =
    await Location.requestBackgroundPermissionsAsync();

  return background.status === 'granted';
}

// Start GPS tracking
export async function startRideTracking(): Promise<void> {
  const isRegistered = await TaskManager.isTaskRegisteredAsync(
    RIDE_LOCATION_TASK
  );

  if (isRegistered) {
    return;
  }

  await Location.startLocationUpdatesAsync(RIDE_LOCATION_TASK, {
    accuracy: Location.Accuracy.High,
    timeInterval: 3000,
    distanceInterval: 5,
    foregroundService: {
      notificationTitle: 'WAYVORA · LIVE RIDE',
      notificationBody: 'Avg -- km/h · Top -- km/h · Locating...',
      notificationColor: '#1C1B1A',
    },
  });
}

// Stop GPS tracking
export async function stopRideTracking(): Promise<void> {
  const isRegistered = await TaskManager.isTaskRegisteredAsync(
    RIDE_LOCATION_TASK
  );

  if (isRegistered) {
    await Location.stopLocationUpdatesAsync(RIDE_LOCATION_TASK);
  }

  clearLiveRideNotificationState();
}

// Get current location for Nearby Places
export async function getCurrentLocation(): Promise<{
  latitude: number;
  longitude: number;
}> {
  // Reuse a very recent successful location.
  if (
    cachedLocation &&
    Date.now() - cachedLocation.timestamp < LOCATION_CACHE_DURATION
  ) {
    return {
      latitude: cachedLocation.latitude,
      longitude: cachedLocation.longitude,
    };
  }

  // Prevent simultaneous GPS requests.
  if (pendingLocationRequest) {
    return pendingLocationRequest;
  }

  const request = (async () => {
    const permission =
      await Location.getForegroundPermissionsAsync();

    if (permission.status !== 'granted') {
      throw new Error(
        'Location permission is required. Enable location access for Wayvora in your phone settings.'
      );
    }

    // First try Android's last known location.
    try {
      const lastKnown = await Location.getLastKnownPositionAsync({
        maxAge: LAST_KNOWN_MAX_AGE,
        requiredAccuracy: 100,
      });

      if (isValidLocation(lastKnown)) {
        const coordinates = getCoordinates(lastKnown);

        cachedLocation = {
          ...coordinates,
          timestamp: Date.now(),
        };

        return coordinates;
      }
    } catch (error) {
      console.warn('Wayvora last known location unavailable:', error);
    }

    // Request a fresh balanced-accuracy location.
    try {
      const freshLocation = await withTimeout(
        Location.getCurrentPositionAsync({
          accuracy: Location.Accuracy.Balanced,
        }),
        LOCATION_TIMEOUT,
        'GPS is taking too long to respond.'
      );

      if (!isValidLocation(freshLocation)) {
        throw new Error('GPS returned invalid coordinates.');
      }

      const coordinates = getCoordinates(freshLocation);

      cachedLocation = {
        ...coordinates,
        timestamp: Date.now(),
      };

      return coordinates;
    } catch (firstError) {
      console.warn(
        'Wayvora balanced GPS request failed:',
        firstError
      );
    }

    // Fallback: allow a lower-accuracy fix.
    try {
      const fallbackLocation = await withTimeout(
        Location.getCurrentPositionAsync({
          accuracy: Location.Accuracy.Low,
        }),
        FALLBACK_TIMEOUT,
        'Unable to obtain your location. Check that GPS is enabled and try again.'
      );

      if (!isValidLocation(fallbackLocation)) {
        throw new Error('GPS returned invalid coordinates.');
      }

      const coordinates = getCoordinates(fallbackLocation);

      cachedLocation = {
        ...coordinates,
        timestamp: Date.now(),
      };

      return coordinates;
    } catch {
      throw new Error(
        'Unable to get your location. Make sure your phone GPS is enabled and try again.'
      );
    }
  })();

  pendingLocationRequest = request;

  try {
    return await request;
  } finally {
    pendingLocationRequest = null;
  }
}
