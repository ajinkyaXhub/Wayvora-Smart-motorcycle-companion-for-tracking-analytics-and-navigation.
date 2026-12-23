
const EARTH_RADIUS_METERS = 6371000;

export function calculateDistance(
  lat1: number,
  lon1: number,
  lat2: number,
  lon2: number
): number {
  const toRadians = (degrees: number) => (degrees * Math.PI) / 180;

  const latitudeDifference = toRadians(lat2 - lat1);
  const longitudeDifference = toRadians(lon2 - lon1);

  const a =
    Math.sin(latitudeDifference / 2) ** 2 +
    Math.cos(toRadians(lat1)) *
      Math.cos(toRadians(lat2)) *
      Math.sin(longitudeDifference / 2) ** 2;

  const centralAngle = 2 * Math.atan2(
    Math.sqrt(a),
    Math.sqrt(1 - a)
  );

  return EARTH_RADIUS_METERS * centralAngle;
}

export type SpeedSample = {
  /** GPS speed in meters per second (expo-location standard). */
  speed: number | null;
  /** Optional horizontal GPS accuracy in meters. */
  accuracy?: number | null;
};

export type RideSpeedAnalytics = {
  /** Moving average speed in km/h across valid moving GPS samples, or null if unavailable. */
  averageSpeedKmh: number | null;
  /** Highest valid GPS speed sample in km/h (> 0), or null if unavailable. */
  topSpeedKmh: number | null;
  validSampleCount: number;
  movingSampleCount: number;
  excludedSampleCount: number;
};

/**
 * GPS speed filtering thresholds for per-ride analytics.
 * - minMovingSpeedKmh: excludes stationary/stopped GPS noise (< 1.0 km/h) from moving average.
 * - maxPlausibleSpeedKmh: conservative spike guard against GPS teleport glitches (NOT bike spec top speed).
 * - maxAccuracyMeters: matches background tracking accuracy gate in rideTracking.ts (50 m).
 */
export const RIDE_SPEED_FILTER = {
  minMovingSpeedKmh: 1.0,
  maxPlausibleSpeedKmh: 180.0,
  maxAccuracyMeters: 50.0,
};

/**
 * Calculates per-ride moving average speed and peak GPS speed (km/h) from
 * a single ride's GPS speed samples (stored in m/s).
 *
 * Excludes null, non-finite, negative, poor-accuracy (> 50 m), and spike (> 180 km/h)
 * samples. Stationary samples (< 1.0 km/h) are excluded from the moving average so
 * stops do not distort riding speed. Returns null rather than misleading zeros when
 * valid speed data is missing.
 */
export function calculateRideSpeedAnalytics(
  samples: SpeedSample[]
): RideSpeedAnalytics {
  let validSampleCount = 0;
  let movingSampleCount = 0;
  let excludedSampleCount = 0;
  let movingSpeedSumKmh = 0;
  let maxSpeedKmh = 0;

  for (const sample of samples) {
    if (
      sample.speed === null ||
      sample.speed === undefined ||
      !Number.isFinite(sample.speed) ||
      sample.speed < 0
    ) {
      excludedSampleCount += 1;
      continue;
    }

    if (
      sample.accuracy !== null &&
      sample.accuracy !== undefined &&
      Number.isFinite(sample.accuracy) &&
      sample.accuracy > RIDE_SPEED_FILTER.maxAccuracyMeters
    ) {
      excludedSampleCount += 1;
      continue;
    }

    const speedKmh = sample.speed * 3.6;

    if (!Number.isFinite(speedKmh) || speedKmh > RIDE_SPEED_FILTER.maxPlausibleSpeedKmh) {
      excludedSampleCount += 1;
      continue;
    }

    validSampleCount += 1;
    if (speedKmh > maxSpeedKmh) {
      maxSpeedKmh = speedKmh;
    }

    if (speedKmh >= RIDE_SPEED_FILTER.minMovingSpeedKmh) {
      movingSampleCount += 1;
      movingSpeedSumKmh += speedKmh;
    }
  }

  return {
    averageSpeedKmh:
      movingSampleCount > 0 ? movingSpeedSumKmh / movingSampleCount : null,
    topSpeedKmh: movingSampleCount > 0 ? maxSpeedKmh : null,
    validSampleCount,
    movingSampleCount,
    excludedSampleCount,
  };
}
