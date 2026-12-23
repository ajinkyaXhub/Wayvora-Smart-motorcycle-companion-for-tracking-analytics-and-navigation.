import {
  calculateDistance,
  RIDE_SPEED_FILTER,
} from './rideCalculations';

export type LiveGpsFix = {
  latitude: number;
  longitude: number;
  speed: number | null; // meters/sec
  accuracy: number | null; // meters
  timestamp: number; // epoch ms
};

export type LiveRideState = {
  rideId: number;
  startedAtMs: number;
  movingDistanceMeters: number;
  movingTimeSeconds: number;
  topSpeedKmh: number | null;
  lastPoint: { latitude: number; longitude: number; timestamp: number } | null;
  lastNotificationUpdateMs: number;
  lastGeocodeMs: number;
  lastGeocodeCoords: { latitude: number; longitude: number } | null;
  currentArea: string;
};

export type LiveNotificationPayload = {
  rideId: number;
  startedAtMs: number;
  avgSpeedText: string;
  topSpeedText: string;
  currentArea: string;
};

export const LIVE_NOTIFICATION_CONFIG = {
  minUpdateIntervalMs: 5000,
  minGeocodeIntervalMs: 60 * 1000,
  minGeocodeMoveMeters: 500,
  maxSegmentSeconds: 30,
  maxSegmentMeters: 500,
  minMovingSecondsForAverage: 3,
  initialAreaLabel: 'Locating...',
};

export function createLiveRideState(
  rideId: number,
  startedAtMs: number
): LiveRideState {
  return {
    rideId,
    startedAtMs,
    movingDistanceMeters: 0,
    movingTimeSeconds: 0,
    topSpeedKmh: null,
    lastPoint: null,
    lastNotificationUpdateMs: 0,
    lastGeocodeMs: 0,
    lastGeocodeCoords: null,
    currentArea: LIVE_NOTIFICATION_CONFIG.initialAreaLabel,
  };
}

/**
 * Integrates one validated GPS fix into the live ride state.
 * - Moving average speed = moving distance / moving time (never instantaneous speed).
 * - Top speed = highest validated GPS speed sample (excludes spikes > 180 km/h and poor accuracy).
 */
export function applyLiveGpsFix(
  state: LiveRideState,
  fix: LiveGpsFix
): LiveRideState {
  if (
    fix.accuracy === null ||
    !Number.isFinite(fix.accuracy) ||
    fix.accuracy > RIDE_SPEED_FILTER.maxAccuracyMeters
  ) {
    return state;
  }

  if (
    !Number.isFinite(fix.latitude) ||
    !Number.isFinite(fix.longitude) ||
    !Number.isFinite(fix.timestamp)
  ) {
    return state;
  }

  let { movingDistanceMeters, movingTimeSeconds, topSpeedKmh, lastPoint } = state;

  // Validate GPS speed for top-speed tracking.
  let gpsSpeedKmh: number | null = null;
  if (fix.speed !== null && Number.isFinite(fix.speed) && fix.speed >= 0) {
    const converted = fix.speed * 3.6;
    if (converted <= RIDE_SPEED_FILTER.maxPlausibleSpeedKmh) {
      gpsSpeedKmh = converted;
      if (
        converted >= RIDE_SPEED_FILTER.minMovingSpeedKmh &&
        (topSpeedKmh === null || converted > topSpeedKmh)
      ) {
        topSpeedKmh = converted;
      }
    }
  }

  if (lastPoint !== null) {
    const dtSeconds = (fix.timestamp - lastPoint.timestamp) / 1000;
    const stepMeters = calculateDistance(
      lastPoint.latitude,
      lastPoint.longitude,
      fix.latitude,
      fix.longitude
    );

    if (
      dtSeconds > 0 &&
      dtSeconds <= LIVE_NOTIFICATION_CONFIG.maxSegmentSeconds &&
      stepMeters >= 0 &&
      stepMeters <= LIVE_NOTIFICATION_CONFIG.maxSegmentMeters
    ) {
      const segmentSpeedKmh = (stepMeters / dtSeconds) * 3.6;
      const isPlausibleSegment =
        segmentSpeedKmh <= RIDE_SPEED_FILTER.maxPlausibleSpeedKmh;
      const isMoving =
        (gpsSpeedKmh !== null &&
          gpsSpeedKmh >= RIDE_SPEED_FILTER.minMovingSpeedKmh) ||
        segmentSpeedKmh >= RIDE_SPEED_FILTER.minMovingSpeedKmh;

      if (isPlausibleSegment && isMoving) {
        movingDistanceMeters += stepMeters;
        movingTimeSeconds += dtSeconds;
      }
    }
  }

  // Only advance lastPoint when timestamp moves forward.
  if (lastPoint === null || fix.timestamp >= lastPoint.timestamp) {
    lastPoint = {
      latitude: fix.latitude,
      longitude: fix.longitude,
      timestamp: fix.timestamp,
    };
  }

  return {
    ...state,
    movingDistanceMeters,
    movingTimeSeconds,
    topSpeedKmh,
    lastPoint,
  };
}

export function getLiveAverageSpeedKmh(state: LiveRideState): number | null {
  if (state.movingTimeSeconds < LIVE_NOTIFICATION_CONFIG.minMovingSecondsForAverage) {
    return null;
  }
  const avg = (state.movingDistanceMeters / state.movingTimeSeconds) * 3.6;
  if (!Number.isFinite(avg) || avg < 0 || avg > RIDE_SPEED_FILTER.maxPlausibleSpeedKmh) {
    return null;
  }
  return avg;
}

export function shouldUpdateNotification(
  state: LiveRideState,
  nowMs: number,
  force = false
): boolean {
  if (force || state.lastNotificationUpdateMs === 0) {
    return true;
  }
  return nowMs - state.lastNotificationUpdateMs >= LIVE_NOTIFICATION_CONFIG.minUpdateIntervalMs;
}

export function shouldReverseGeocode(
  state: LiveRideState,
  latitude: number,
  longitude: number,
  nowMs: number
): boolean {
  if (state.lastGeocodeMs === 0 || !state.lastGeocodeCoords) {
    return true;
  }

  const elapsed = nowMs - state.lastGeocodeMs;
  if (elapsed < LIVE_NOTIFICATION_CONFIG.minGeocodeIntervalMs) {
    return false;
  }

  const movedMeters = calculateDistance(
    state.lastGeocodeCoords.latitude,
    state.lastGeocodeCoords.longitude,
    latitude,
    longitude
  );

  return movedMeters >= LIVE_NOTIFICATION_CONFIG.minGeocodeMoveMeters;
}

/**
 * Formats reverse-geocoded address components concisely as "Locality, City"
 * (e.g. "Baner, Pune"), avoiding full street addresses and duplicate names.
 */
export function formatLocalityArea(place: {
  district?: string | null;
  subregion?: string | null;
  city?: string | null;
  region?: string | null;
  name?: string | null;
}): string | null {
  const clean = (val?: string | null) => {
    const trimmed = val?.trim();
    if (!trimmed) return null;
    // Ignore pure plus-codes or house numbers (e.g. "HR5M+X2", "124/2")
    if (/^[A-Z0-9]{4}\+[A-Z0-9]{2,}/i.test(trimmed)) return null;
    if (/^\d+[\/-]?[\dA-Za-z]*$/.test(trimmed)) return null;
    return trimmed;
  };

  const locality = clean(place.district) || clean(place.name) || clean(place.subregion);
  const city = clean(place.city) || clean(place.region);

  const parts: string[] = [];
  if (locality) parts.push(locality);
  if (city && (!locality || city.toLowerCase() !== locality.toLowerCase())) {
    parts.push(city);
  }

  if (parts.length === 0) return null;
  return parts.join(', ');
}

export function formatLiveNotificationPayload(
  state: LiveRideState
): LiveNotificationPayload {
  const avgKmh = getLiveAverageSpeedKmh(state);
  const topKmh = state.topSpeedKmh;

  return {
    rideId: state.rideId,
    startedAtMs: state.startedAtMs,
    avgSpeedText: avgKmh !== null ? `${Math.round(avgKmh)} km/h` : '-- km/h',
    topSpeedText: topKmh !== null ? `${Math.round(topKmh)} km/h` : '-- km/h',
    currentArea: state.currentArea || LIVE_NOTIFICATION_CONFIG.initialAreaLabel,
  };
}
