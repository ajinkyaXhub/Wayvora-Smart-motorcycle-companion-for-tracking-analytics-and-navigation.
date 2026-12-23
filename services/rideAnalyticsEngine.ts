import {
  calculateRideSpeedAnalytics,
  RIDE_SPEED_FILTER,
  type RideSpeedAnalytics,
} from './rideCalculations';

export type AnalyticsTimeFilter = 'week' | 'month' | 'year' | 'all';
export type DistanceViewMode = 'weekly' | 'monthly' | 'yearly';

export type CompletedRideRow = {
  id: number;
  started_at: string;
  ended_at: string | null;
  total_distance_meters: number;
  duration_seconds: number;
  status: string;
};

export type RideLocationSpeedRow = {
  ride_id: number;
  speed: number | null;
  accuracy: number | null;
  recorded_at: string;
};

export type SpeedBucketKey = '0-20' | '20-40' | '40-60' | '60-80' | '80+';

export type SpeedDistributionBucket = {
  key: SpeedBucketKey;
  label: string;
  seconds: number;
  percentage: number;
};

export type SpeedDistribution = {
  available: boolean;
  totalAttributedSeconds: number;
  buckets: SpeedDistributionBucket[];
};

export type RideComputedStats = {
  ride: CompletedRideRow;
  distanceKm: number;
  durationSeconds: number;
  speed: RideSpeedAnalytics;
  speedDistribution: SpeedDistribution;
  gpsSampleCount: number;
  localDateKey: string; // YYYY-MM-DD in local time
  localHour: number;
};

export type DistanceBucket = {
  key: string;
  label: string;
  distanceKm: number;
  rideCount: number;
};

export type HeatmapDay = {
  dateKey: string; // YYYY-MM-DD
  dayOfWeek: number; // 0 = Sun ... 6 = Sat
  distanceKm: number;
  durationSeconds: number;
  rideCount: number;
  level: 0 | 1 | 2 | 3 | 4;
};

export type RideComparisonResult = {
  rideA: RideComputedStats;
  rideB: RideComputedStats;
  distanceDiffKm: number;
  durationDiffSeconds: number;
  avgSpeedDiffKmh: number | null;
  topSpeedDiffKmh: number | null;
};

export type RideAnalyticsReport = {
  filter: AnalyticsTimeFilter;
  totalRides: number;
  totalDistanceKm: number;
  totalDurationSeconds: number;
  averageMovingSpeedKmh: number | null;
  topSpeedKmh: number | null;
  topSpeedRecord: { speedKmh: number; dateKey: string; rideId: number } | null;
  averageDistancePerRideKm: number | null;
  averageDurationSeconds: number | null;

  // Distance trends
  dailyDistances: DistanceBucket[];
  weeklyDistances: DistanceBucket[];
  monthlyDistances: DistanceBucket[];
  yearlyDistances: DistanceBucket[];

  // Speed analytics
  speedDistribution: SpeedDistribution;
  speedTrend: {
    rideId: number;
    dateKey: string;
    label: string;
    avgSpeedKmh: number;
  }[];

  // Riding patterns
  mostActiveDayOfWeek: { label: string; rideCount: number; distanceKm: number } | null;
  weekdayRides: number;
  weekendRides: number;
  weekdayDistanceKm: number;
  weekendDistanceKm: number;
  avgRidesPerWeek: number | null;
  avgRidesPerMonth: number | null;
  timeOfDay: {
    morning: number;   // 05:00 - 11:59
    afternoon: number; // 12:00 - 16:59
    evening: number;   // 17:00 - 20:59
    night: number;     // 21:00 - 04:59
  };
  activityHeatmap: HeatmapDay[];

  // Insights & Personal records
  longestRide: { rideId: number; distanceKm: number; dateKey: string } | null;
  shortestRide: { rideId: number; distanceKm: number; dateKey: string } | null;
  longestDuration: { rideId: number; durationSeconds: number; dateKey: string } | null;
  mostActiveDate: { dateKey: string; rideCount: number } | null;
  highestDistanceDay: { dateKey: string; distanceKm: number } | null;
  highestDistanceWeek: { key: string; label: string; distanceKm: number } | null;
  highestDistanceMonth: { key: string; label: string; distanceKm: number } | null;

  // Ride list (newest first) for Ride Comparison selectors
  rides: RideComputedStats[];
};

const MAX_TIME_STEP_SECONDS = 30;
const DAY_NAMES = ['Sun', 'Mon', 'Tue', 'Wed', 'Thu', 'Fri', 'Sat'];
const MONTH_NAMES = [
  'Jan', 'Feb', 'Mar', 'Apr', 'May', 'Jun',
  'Jul', 'Aug', 'Sep', 'Oct', 'Nov', 'Dec',
];

const BUCKET_DEFS: { key: SpeedBucketKey; label: string }[] = [
  { key: '0-20', label: '0–20 km/h' },
  { key: '20-40', label: '20–40 km/h' },
  { key: '40-60', label: '40–60 km/h' },
  { key: '60-80', label: '60–80 km/h' },
  { key: '80+', label: '80+ km/h' },
];

export function toLocalDateKey(date: Date): string {
  const y = date.getFullYear();
  const m = String(date.getMonth() + 1).padStart(2, '0');
  const d = String(date.getDate()).padStart(2, '0');
  return `${y}-${m}-${d}`;
}

function getLocalWeekStartKey(date: Date): string {
  const copy = new Date(date.getFullYear(), date.getMonth(), date.getDate());
  const day = copy.getDay();
  const diffToMonday = day === 0 ? -6 : 1 - day;
  copy.setDate(copy.getDate() + diffToMonday);
  return toLocalDateKey(copy);
}

function getMonthKey(date: Date): string {
  return `${date.getFullYear()}-${String(date.getMonth() + 1).padStart(2, '0')}`;
}

function formatMonthShort(monthKey: string): string {
  const [y, m] = monthKey.split('-');
  const idx = Number(m) - 1;
  return `${MONTH_NAMES[idx] ?? m} ${y.slice(2)}`;
}

function formatDayShort(dateKey: string): string {
  const [, m, d] = dateKey.split('-');
  const idx = Number(m) - 1;
  return `${Number(d)} ${MONTH_NAMES[idx] ?? m}`;
}

function getSpeedBucketKey(speedKmh: number): SpeedBucketKey {
  if (speedKmh < 20) return '0-20';
  if (speedKmh < 40) return '20-40';
  if (speedKmh < 60) return '40-60';
  if (speedKmh < 80) return '60-80';
  return '80+';
}

function isValidSpeedSample(row: RideLocationSpeedRow): boolean {
  if (row.speed === null || !Number.isFinite(row.speed) || row.speed < 0) {
    return false;
  }
  if (
    row.accuracy !== null &&
    Number.isFinite(row.accuracy) &&
    row.accuracy > RIDE_SPEED_FILTER.maxAccuracyMeters
  ) {
    return false;
  }
  const speedKmh = row.speed * 3.6;
  return (
    Number.isFinite(speedKmh) &&
    speedKmh <= RIDE_SPEED_FILTER.maxPlausibleSpeedKmh
  );
}

/**
 * Estimates time spent in each speed band using elapsed timestamps between
 * consecutive valid GPS samples (never raw sample counts).
 * Gaps > 30 s (pauses, GPS loss, sleep) are ignored so time is not misattributed.
 */
export function calculateSpeedDistribution(
  samples: RideLocationSpeedRow[]
): SpeedDistribution {
  const secondsByBucket: Record<SpeedBucketKey, number> = {
    '0-20': 0,
    '20-40': 0,
    '40-60': 0,
    '60-80': 0,
    '80+': 0,
  };

  let prevValid: { timeMs: number; speedKmh: number } | null = null;
  let totalAttributedSeconds = 0;

  for (const row of samples) {
    const timeMs = new Date(row.recorded_at).getTime();
    if (!Number.isFinite(timeMs) || !isValidSpeedSample(row)) {
      prevValid = null;
      continue;
    }

    const speedKmh = (row.speed as number) * 3.6;

    if (prevValid !== null) {
      const dtSeconds = (timeMs - prevValid.timeMs) / 1000;
      if (dtSeconds > 0 && dtSeconds <= MAX_TIME_STEP_SECONDS) {
        const midpointKmh = (prevValid.speedKmh + speedKmh) / 2;
        if (midpointKmh >= RIDE_SPEED_FILTER.minMovingSpeedKmh) {
          const bucket = getSpeedBucketKey(midpointKmh);
          secondsByBucket[bucket] += dtSeconds;
          totalAttributedSeconds += dtSeconds;
        }
      }
    }

    prevValid = { timeMs, speedKmh };
  }

  if (totalAttributedSeconds <= 0) {
    return {
      available: false,
      totalAttributedSeconds: 0,
      buckets: BUCKET_DEFS.map((def) => ({
        ...def,
        seconds: 0,
        percentage: 0,
      })),
    };
  }

  return {
    available: true,
    totalAttributedSeconds,
    buckets: BUCKET_DEFS.map((def) => ({
      ...def,
      seconds: secondsByBucket[def.key],
      percentage: (secondsByBucket[def.key] / totalAttributedSeconds) * 100,
    })),
  };
}

function mergeSpeedDistributions(
  distributions: SpeedDistribution[]
): SpeedDistribution {
  const secondsByBucket: Record<SpeedBucketKey, number> = {
    '0-20': 0,
    '20-40': 0,
    '40-60': 0,
    '60-80': 0,
    '80+': 0,
  };
  let total = 0;

  for (const dist of distributions) {
    if (!dist.available) continue;
    total += dist.totalAttributedSeconds;
    for (const bucket of dist.buckets) {
      secondsByBucket[bucket.key] += bucket.seconds;
    }
  }

  if (total <= 0) {
    return {
      available: false,
      totalAttributedSeconds: 0,
      buckets: BUCKET_DEFS.map((def) => ({ ...def, seconds: 0, percentage: 0 })),
    };
  }

  return {
    available: true,
    totalAttributedSeconds: total,
    buckets: BUCKET_DEFS.map((def) => ({
      ...def,
      seconds: secondsByBucket[def.key],
      percentage: (secondsByBucket[def.key] / total) * 100,
    })),
  };
}

function filterRidesByPeriod(
  rides: CompletedRideRow[],
  filter: AnalyticsTimeFilter,
  now: Date
): CompletedRideRow[] {
  if (filter === 'all') return rides;

  let startMs: number;
  if (filter === 'week') {
    const start = new Date(now.getFullYear(), now.getMonth(), now.getDate());
    const diffToMon = start.getDay() === 0 ? -6 : 1 - start.getDay();
    start.setDate(start.getDate() + diffToMon);
    startMs = start.getTime();
  } else if (filter === 'month') {
    startMs = new Date(now.getFullYear(), now.getMonth(), 1).getTime();
  } else {
    startMs = new Date(now.getFullYear(), 0, 1).getTime();
  }

  return rides.filter((ride) => {
    const t = new Date(ride.started_at).getTime();
    return Number.isFinite(t) && t >= startMs && t <= now.getTime() + 86400000;
  });
}

function buildHeatmap(
  allRidesStats: RideComputedStats[],
  now: Date,
  weeks = 12
): HeatmapDay[] {
  const byDate = new Map<
    string,
    { distanceKm: number; durationSeconds: number; rideCount: number }
  >();

  for (const rs of allRidesStats) {
    const prev = byDate.get(rs.localDateKey);
    if (prev) {
      prev.distanceKm += rs.distanceKm;
      prev.durationSeconds += rs.durationSeconds;
      prev.rideCount += 1;
    } else {
      byDate.set(rs.localDateKey, {
        distanceKm: rs.distanceKm,
        durationSeconds: rs.durationSeconds,
        rideCount: 1,
      });
    }
  }

  const totalDays = weeks * 7;
  const endDay = new Date(now.getFullYear(), now.getMonth(), now.getDate());
  const days: { date: Date; dateKey: string; distanceKm: number; durationSeconds: number; rideCount: number }[] = [];
  let maxDist = 0;

  for (let i = totalDays - 1; i >= 0; i--) {
    const d = new Date(endDay.getFullYear(), endDay.getMonth(), endDay.getDate() - i);
    const key = toLocalDateKey(d);
    const entry = byDate.get(key) ?? {
      distanceKm: 0,
      durationSeconds: 0,
      rideCount: 0,
    };
    if (entry.distanceKm > maxDist) maxDist = entry.distanceKm;
    days.push({ date: d, dateKey: key, ...entry });
  }

  return days.map((item) => {
    let level: 0 | 1 | 2 | 3 | 4 = 0;
    if (item.rideCount > 0) {
      if (maxDist <= 0) level = 1;
      else {
        const ratio = item.distanceKm / maxDist;
        if (ratio >= 0.75) level = 4;
        else if (ratio >= 0.5) level = 3;
        else if (ratio >= 0.25) level = 2;
        else level = 1;
      }
    }
    return {
      dateKey: item.dateKey,
      dayOfWeek: item.date.getDay(),
      distanceKm: item.distanceKm,
      durationSeconds: item.durationSeconds,
      rideCount: item.rideCount,
      level,
    };
  });
}

export function buildRideAnalyticsReport(
  allCompletedRides: CompletedRideRow[],
  allSpeedSamples: RideLocationSpeedRow[],
  filter: AnalyticsTimeFilter,
  now: Date = new Date()
): RideAnalyticsReport {
  const filteredRides = filterRidesByPeriod(
    allCompletedRides.filter((r) => r.status === 'completed'),
    filter,
    now
  );

  // Group GPS rows by ride_id in a single O(N) pass.
  const samplesByRide = new Map<number, RideLocationSpeedRow[]>();
  for (const row of allSpeedSamples) {
    const arr = samplesByRide.get(row.ride_id);
    if (arr) arr.push(row);
    else samplesByRide.set(row.ride_id, [row]);
  }

  const computed: RideComputedStats[] = filteredRides
    .map((ride) => {
      const startDate = new Date(ride.started_at);
      const samples = samplesByRide.get(ride.id) ?? [];
      return {
        ride,
        distanceKm: Math.max(0, ride.total_distance_meters) / 1000,
        durationSeconds: Math.max(0, ride.duration_seconds),
        speed: calculateRideSpeedAnalytics(samples),
        speedDistribution: calculateSpeedDistribution(samples),
        gpsSampleCount: samples.length,
        localDateKey: Number.isNaN(startDate.getTime())
          ? ride.started_at.slice(0, 10)
          : toLocalDateKey(startDate),
        localHour: Number.isNaN(startDate.getTime()) ? 0 : startDate.getHours(),
      };
    })
    .sort((a, b) => b.ride.started_at.localeCompare(a.ride.started_at));

  const totalRides = computed.length;
  const totalDistanceKm = computed.reduce((s, r) => s + r.distanceKm, 0);
  const totalDurationSeconds = computed.reduce((s, r) => s + r.durationSeconds, 0);

  // Weighted average moving speed across all valid moving samples in the selected period.
  let weightedSpeedSum = 0;
  let totalMovingSamples = 0;
  let topSpeedRecord: { speedKmh: number; dateKey: string; rideId: number } | null = null;

  for (const r of computed) {
    if (r.speed.averageSpeedKmh !== null && r.speed.movingSampleCount > 0) {
      weightedSpeedSum += r.speed.averageSpeedKmh * r.speed.movingSampleCount;
      totalMovingSamples += r.speed.movingSampleCount;
    }
    if (r.speed.topSpeedKmh !== null) {
      if (!topSpeedRecord || r.speed.topSpeedKmh > topSpeedRecord.speedKmh) {
        topSpeedRecord = {
          speedKmh: r.speed.topSpeedKmh,
          dateKey: r.localDateKey,
          rideId: r.ride.id,
        };
      }
    }
  }

  const averageMovingSpeedKmh =
    totalMovingSamples > 0 ? weightedSpeedSum / totalMovingSamples : null;

  // Aggregations: daily, weekly, monthly, yearly
  const dailyMap = new Map<string, DistanceBucket>();
  const weeklyMap = new Map<string, DistanceBucket>();
  const monthlyMap = new Map<string, DistanceBucket>();
  const yearlyMap = new Map<string, DistanceBucket>();
  const dowMap = new Map<number, { label: string; rideCount: number; distanceKm: number }>();
  const timeOfDay = { morning: 0, afternoon: 0, evening: 0, night: 0 };

  let weekdayRides = 0;
  let weekendRides = 0;
  let weekdayDistanceKm = 0;
  let weekendDistanceKm = 0;

  let longestRide: { rideId: number; distanceKm: number; dateKey: string } | null = null;
  let shortestRide: { rideId: number; distanceKm: number; dateKey: string } | null = null;
  let longestDuration: { rideId: number; durationSeconds: number; dateKey: string } | null = null;

  let minTimeMs = Infinity;
  let maxTimeMs = -Infinity;

  for (const r of computed) {
    const startDate = new Date(r.ride.started_at);
    const ms = startDate.getTime();
    if (Number.isFinite(ms)) {
      if (ms < minTimeMs) minTimeMs = ms;
      if (ms > maxTimeMs) maxTimeMs = ms;
    }

    // Daily
    const dExisting = dailyMap.get(r.localDateKey);
    if (dExisting) {
      dExisting.distanceKm += r.distanceKm;
      dExisting.rideCount += 1;
    } else {
      dailyMap.set(r.localDateKey, {
        key: r.localDateKey,
        label: formatDayShort(r.localDateKey),
        distanceKm: r.distanceKm,
        rideCount: 1,
      });
    }

    if (Number.isFinite(ms)) {
      const weekKey = getLocalWeekStartKey(startDate);
      const wExisting = weeklyMap.get(weekKey);
      if (wExisting) {
        wExisting.distanceKm += r.distanceKm;
        wExisting.rideCount += 1;
      } else {
        weeklyMap.set(weekKey, {
          key: weekKey,
          label: formatDayShort(weekKey),
          distanceKm: r.distanceKm,
          rideCount: 1,
        });
      }

      const monthKey = getMonthKey(startDate);
      const mExisting = monthlyMap.get(monthKey);
      if (mExisting) {
        mExisting.distanceKm += r.distanceKm;
        mExisting.rideCount += 1;
      } else {
        monthlyMap.set(monthKey, {
          key: monthKey,
          label: formatMonthShort(monthKey),
          distanceKm: r.distanceKm,
          rideCount: 1,
        });
      }

      const yearKey = String(startDate.getFullYear());
      const yExisting = yearlyMap.get(yearKey);
      if (yExisting) {
        yExisting.distanceKm += r.distanceKm;
        yExisting.rideCount += 1;
      } else {
        yearlyMap.set(yearKey, {
          key: yearKey,
          label: yearKey,
          distanceKm: r.distanceKm,
          rideCount: 1,
        });
      }

      const dow = startDate.getDay();
      const dowEntry = dowMap.get(dow);
      if (dowEntry) {
        dowEntry.rideCount += 1;
        dowEntry.distanceKm += r.distanceKm;
      } else {
        dowMap.set(dow, {
          label: DAY_NAMES[dow],
          rideCount: 1,
          distanceKm: r.distanceKm,
        });
      }

      if (dow === 0 || dow === 6) {
        weekendRides += 1;
        weekendDistanceKm += r.distanceKm;
      } else {
        weekdayRides += 1;
        weekdayDistanceKm += r.distanceKm;
      }
    }

    // Time of day (local hours)
    if (r.localHour >= 5 && r.localHour < 12) timeOfDay.morning += 1;
    else if (r.localHour >= 12 && r.localHour < 17) timeOfDay.afternoon += 1;
    else if (r.localHour >= 17 && r.localHour < 21) timeOfDay.evening += 1;
    else timeOfDay.night += 1;

    // Records
    if (!longestRide || r.distanceKm > longestRide.distanceKm) {
      longestRide = { rideId: r.ride.id, distanceKm: r.distanceKm, dateKey: r.localDateKey };
    }
    if (!shortestRide || r.distanceKm < shortestRide.distanceKm) {
      shortestRide = { rideId: r.ride.id, distanceKm: r.distanceKm, dateKey: r.localDateKey };
    }
    if (!longestDuration || r.durationSeconds > longestDuration.durationSeconds) {
      longestDuration = { rideId: r.ride.id, durationSeconds: r.durationSeconds, dateKey: r.localDateKey };
    }
  }

  const dailyDistances = [...dailyMap.values()].sort((a, b) => a.key.localeCompare(b.key));
  const weeklyDistances = [...weeklyMap.values()].sort((a, b) => a.key.localeCompare(b.key));
  const monthlyDistances = [...monthlyMap.values()].sort((a, b) => a.key.localeCompare(b.key));
  const yearlyDistances = [...yearlyMap.values()].sort((a, b) => a.key.localeCompare(b.key));

  const mostActiveDayOfWeek =
    dowMap.size > 0
      ? [...dowMap.values()].sort(
          (a, b) => b.rideCount - a.rideCount || b.distanceKm - a.distanceKm
        )[0]
      : null;

  const mostActiveDateBucket =
    dailyDistances.length > 0
      ? [...dailyDistances].sort(
          (a, b) => b.rideCount - a.rideCount || b.distanceKm - a.distanceKm
        )[0]
      : null;

  const highestDistanceDayBucket =
    dailyDistances.length > 0
      ? [...dailyDistances].sort((a, b) => b.distanceKm - a.distanceKm)[0]
      : null;

  const highestDistanceWeekBucket =
    weeklyDistances.length > 0
      ? [...weeklyDistances].sort((a, b) => b.distanceKm - a.distanceKm)[0]
      : null;

  const highestDistanceMonthBucket =
    monthlyDistances.length > 0
      ? [...monthlyDistances].sort((a, b) => b.distanceKm - a.distanceKm)[0]
      : null;

  const spanDays =
    Number.isFinite(minTimeMs) && Number.isFinite(maxTimeMs)
      ? Math.max(1, (maxTimeMs - minTimeMs) / 86400000 + 1)
      : 0;

  const avgRidesPerWeek = totalRides > 0 ? totalRides / Math.max(1, spanDays / 7) : null;
  const avgRidesPerMonth = totalRides > 0 ? totalRides / Math.max(1, spanDays / 30) : null;

  const speedTrend = [...computed]
    .reverse()
    .filter((r) => r.speed.averageSpeedKmh !== null)
    .slice(-10)
    .map((r) => ({
      rideId: r.ride.id,
      dateKey: r.localDateKey,
      label: `#${r.ride.id}`,
      avgSpeedKmh: r.speed.averageSpeedKmh as number,
    }));

  return {
    filter,
    totalRides,
    totalDistanceKm,
    totalDurationSeconds,
    averageMovingSpeedKmh,
    topSpeedKmh: topSpeedRecord?.speedKmh ?? null,
    topSpeedRecord,
    averageDistancePerRideKm: totalRides > 0 ? totalDistanceKm / totalRides : null,
    averageDurationSeconds: totalRides > 0 ? totalDurationSeconds / totalRides : null,
    dailyDistances,
    weeklyDistances,
    monthlyDistances,
    yearlyDistances,
    speedDistribution: mergeSpeedDistributions(computed.map((r) => r.speedDistribution)),
    speedTrend,
    mostActiveDayOfWeek,
    weekdayRides,
    weekendRides,
    weekdayDistanceKm,
    weekendDistanceKm,
    avgRidesPerWeek,
    avgRidesPerMonth,
    timeOfDay,
    activityHeatmap: buildHeatmap(computed, now, 12),
    longestRide,
    shortestRide,
    longestDuration,
    mostActiveDate: mostActiveDateBucket
      ? { dateKey: mostActiveDateBucket.key, rideCount: mostActiveDateBucket.rideCount }
      : null,
    highestDistanceDay: highestDistanceDayBucket
      ? { dateKey: highestDistanceDayBucket.key, distanceKm: highestDistanceDayBucket.distanceKm }
      : null,
    highestDistanceWeek: highestDistanceWeekBucket
      ? {
          key: highestDistanceWeekBucket.key,
          label: highestDistanceWeekBucket.label,
          distanceKm: highestDistanceWeekBucket.distanceKm,
        }
      : null,
    highestDistanceMonth: highestDistanceMonthBucket
      ? {
          key: highestDistanceMonthBucket.key,
          label: highestDistanceMonthBucket.label,
          distanceKm: highestDistanceMonthBucket.distanceKm,
        }
      : null,
    rides: computed,
  };
}

export function compareTwoRides(
  rideA: RideComputedStats,
  rideB: RideComputedStats
): RideComparisonResult {
  const avgSpeedDiffKmh =
    rideA.speed.averageSpeedKmh !== null && rideB.speed.averageSpeedKmh !== null
      ? rideA.speed.averageSpeedKmh - rideB.speed.averageSpeedKmh
      : null;

  const topSpeedDiffKmh =
    rideA.speed.topSpeedKmh !== null && rideB.speed.topSpeedKmh !== null
      ? rideA.speed.topSpeedKmh - rideB.speed.topSpeedKmh
      : null;

  return {
    rideA,
    rideB,
    distanceDiffKm: rideA.distanceKm - rideB.distanceKm,
    durationDiffSeconds: rideA.durationSeconds - rideB.durationSeconds,
    avgSpeedDiffKmh,
    topSpeedDiffKmh,
  };
}
