import { useCallback, useMemo, useState } from 'react';
import {
  ActivityIndicator,
  Pressable,
  ScrollView,
  StatusBar,
  StyleSheet,
  Text,
  View,
} from 'react-native';
import { useFocusEffect, useRouter } from 'expo-router';

import {
  type AnalyticsTimeFilter,
  buildRideAnalyticsReport,
  compareTwoRides,
  type CompletedRideRow,
  type DistanceViewMode,
  type RideLocationSpeedRow,
} from '../../services/rideAnalyticsEngine';
import { getCompletedRidesWithSpeedSamples } from '../../services/rideDatabase';

const COLORS = {
  background: '#0A0A0A',
  card: '#1C1B1A',
  cardLight: '#292725',
  border: '#44413E',
  text: '#E5DED4',
  accent: '#D6D0C8',
  muted: '#96918B',
  danger: '#CF6670',
};

const HEATMAP_LEVEL_COLORS: Record<0 | 1 | 2 | 3 | 4, string> = {
  0: '#1C1B1A',
  1: '#35322F',
  2: '#5E5A54',
  3: '#9E9890',
  4: '#E5DED4',
};

function formatKm(km: number | null, decimals = 1): string {
  if (km === null || !Number.isFinite(km)) return '--';
  return `${km.toFixed(decimals)} km`;
}

function formatSpeed(kmh: number | null): string {
  if (kmh === null || !Number.isFinite(kmh)) return '--';
  return `${kmh.toFixed(1)} km/h`;
}

function formatDuration(seconds: number | null): string {
  if (seconds === null || !Number.isFinite(seconds)) return '--';
  const total = Math.max(0, Math.round(seconds));
  const hours = Math.floor(total / 3600);
  const minutes = Math.floor((total % 3600) / 60);
  if (hours > 0) return `${hours}h ${minutes}m`;
  if (minutes > 0) return `${minutes}m`;
  return `${total}s`;
}

export default function RideAnalyticsScreen() {
  const router = useRouter();

  const [allRides, setAllRides] = useState<CompletedRideRow[]>([]);
  const [allSpeedSamples, setAllSpeedSamples] = useState<RideLocationSpeedRow[]>([]);
  const [timeFilter, setTimeFilter] = useState<AnalyticsTimeFilter>('all');
  const [distanceMode, setDistanceMode] = useState<DistanceViewMode>('monthly');
  const [compareIdA, setCompareIdA] = useState<number | null>(null);
  const [compareIdB, setCompareIdB] = useState<number | null>(null);
  const [loading, setLoading] = useState(true);
  const [error, setError] = useState('');

  const loadAnalytics = useCallback(async () => {
    try {
      setError('');
      const data = await getCompletedRidesWithSpeedSamples();
      setAllRides(data.rides);
      setAllSpeedSamples(data.speedSamples);
      if (data.rides.length >= 2) {
        setCompareIdA((prev) => prev ?? data.rides[0].id);
        setCompareIdB((prev) => prev ?? data.rides[1].id);
      } else if (data.rides.length === 1) {
        setCompareIdA((prev) => prev ?? data.rides[0].id);
      }
    } catch (err) {
      console.error('Could not load ride analytics:', err);
      setError('Unable to load ride analytics from the database.');
    } finally {
      setLoading(false);
    }
  }, []);

  useFocusEffect(
    useCallback(() => {
      loadAnalytics();
    }, [loadAnalytics])
  );

  const report = useMemo(
    () => buildRideAnalyticsReport(allRides, allSpeedSamples, timeFilter),
    [allRides, allSpeedSamples, timeFilter]
  );

  const distanceBuckets = useMemo(() => {
    if (distanceMode === 'weekly') return report.weeklyDistances.slice(-8);
    if (distanceMode === 'yearly') return report.yearlyDistances.slice(-6);
    return report.monthlyDistances.slice(-8);
  }, [distanceMode, report]);

  const maxDistanceBucket = useMemo(
    () => Math.max(1, ...distanceBuckets.map((b) => b.distanceKm)),
    [distanceBuckets]
  );

  const maxSpeedTrend = useMemo(
    () => Math.max(1, ...report.speedTrend.map((p) => p.avgSpeedKmh)),
    [report.speedTrend]
  );

  const comparison = useMemo(() => {
    if (report.rides.length < 2) return null;
    const rideA =
      report.rides.find((r) => r.ride.id === compareIdA) ?? report.rides[0];
    const rideB =
      report.rides.find((r) => r.ride.id === compareIdB) ??
      report.rides.find((r) => r.ride.id !== rideA.ride.id) ??
      report.rides[1];
    if (!rideA || !rideB) return null;
    return compareTwoRides(rideA, rideB);
  }, [report.rides, compareIdA, compareIdB]);

  const heatmapWeeks = useMemo(() => {
    const columns: typeof report.activityHeatmap[] = [];
    for (let i = 0; i < report.activityHeatmap.length; i += 7) {
      columns.push(report.activityHeatmap.slice(i, i + 7));
    }
    return columns;
  }, [report.activityHeatmap]);

  return (
    <View style={styles.screen}>
      <StatusBar barStyle="light-content" />

      <ScrollView
        style={styles.container}
        contentContainerStyle={styles.content}
        showsVerticalScrollIndicator={false}
      >
        <View style={styles.topBar}>
          <Pressable
            onPress={() => router.back()}
            style={({ pressed }) => [styles.backBtn, pressed && styles.pressed]}
          >
            <Text style={styles.backBtnText}>← Back</Text>
          </Pressable>
          <View style={styles.chipBadge}>
            <Text style={styles.chipBadgeText}>SQLITE TELEMETRY</Text>
          </View>
        </View>

        <View style={styles.headingBlock}>
          <Text style={styles.eyebrow}>RIDE ANALYTICS</Text>
          <Text style={styles.heading}>Your riding data</Text>
          <Text style={styles.description}>
            Insights calculated directly from your completed rides and valid GPS
            telemetry.
          </Text>
        </View>

        {/* Time Filters */}
        <ScrollView
          horizontal
          showsHorizontalScrollIndicator={false}
          contentContainerStyle={styles.filterRow}
        >
          {(
            [
              { key: 'week', label: 'This week' },
              { key: 'month', label: 'This month' },
              { key: 'year', label: 'This year' },
              { key: 'all', label: 'All time' },
            ] as { key: AnalyticsTimeFilter; label: string }[]
          ).map((f) => {
            const active = timeFilter === f.key;
            return (
              <Pressable
                key={f.key}
                onPress={() => setTimeFilter(f.key)}
                style={[styles.filterChip, active && styles.filterChipActive]}
              >
                <Text
                  style={[
                    styles.filterChipText,
                    active && styles.filterChipTextActive,
                  ]}
                >
                  {f.label}
                </Text>
              </Pressable>
            );
          })}
        </ScrollView>

        {error ? (
          <View style={styles.errorBanner}>
            <Text style={styles.errorText}>{error}</Text>
            <Pressable onPress={loadAnalytics}>
              <Text style={styles.retryText}>Retry</Text>
            </Pressable>
          </View>
        ) : null}

        {loading ? (
          <View style={styles.loadingCard}>
            <ActivityIndicator size="large" color={COLORS.accent} />
            <Text style={styles.loadingText}>Analyzing ride history...</Text>
          </View>
        ) : report.totalRides === 0 ? (
          <View style={styles.emptyCard}>
            <Text style={styles.emptyGlyph}>⌁</Text>
            <Text style={styles.emptyTitle}>No completed rides in period</Text>
            <Text style={styles.emptyBody}>
              Complete a tracked ride from Home (or switch the time filter to
              All time) to unlock distance, speed, and pattern analytics.
            </Text>
          </View>
        ) : (
          <>
            {/* A. Riding Overview */}
            <View style={styles.sectionHeader}>
              <Text style={styles.sectionTitle}>Riding overview</Text>
              <Text style={styles.sectionSub}>SELECTED PERIOD</Text>
            </View>

            <View style={styles.grid}>
              <MetricCard label="TOTAL DISTANCE" value={formatKm(report.totalDistanceKm)} />
              <MetricCard label="COMPLETED RIDES" value={String(report.totalRides)} />
              <MetricCard label="RIDING TIME" value={formatDuration(report.totalDurationSeconds)} />
              <MetricCard label="AVG MOVING SPEED" value={formatSpeed(report.averageMovingSpeedKmh)} />
              <MetricCard label="TOP GPS SPEED" value={formatSpeed(report.topSpeedKmh)} />
              <MetricCard label="AVG / RIDE" value={formatKm(report.averageDistancePerRideKm)} />
            </View>

            {/* B. Distance Analytics */}
            <View style={styles.sectionHeader}>
              <Text style={styles.sectionTitle}>Distance analytics</Text>
              <Text style={styles.sectionSub}>KM & RIDE COUNT</Text>
            </View>

            <View style={styles.toggleRow}>
              {(['weekly', 'monthly', 'yearly'] as DistanceViewMode[]).map((mode) => {
                const active = distanceMode === mode;
                return (
                  <Pressable
                    key={mode}
                    onPress={() => setDistanceMode(mode)}
                    style={[styles.toggleBtn, active && styles.toggleBtnActive]}
                  >
                    <Text
                      style={[
                        styles.toggleBtnText,
                        active && styles.toggleBtnTextActive,
                      ]}
                    >
                      {mode.charAt(0).toUpperCase() + mode.slice(1)}
                    </Text>
                  </Pressable>
                );
              })}
            </View>

            <View style={styles.card}>
              {distanceBuckets.map((bucket) => {
                const widthPct = Math.max(
                  6,
                  Math.min(100, (bucket.distanceKm / maxDistanceBucket) * 100)
                );
                return (
                  <View key={bucket.key} style={styles.barRow}>
                    <View style={styles.barMeta}>
                      <Text style={styles.barLabel}>{bucket.label}</Text>
                      <Text style={styles.barValue}>
                        {bucket.distanceKm.toFixed(1)} km · {bucket.rideCount}{' '}
                        {bucket.rideCount === 1 ? 'ride' : 'rides'}
                      </Text>
                    </View>
                    <View style={styles.barTrack}>
                      <View style={[styles.barFill, { width: `${widthPct}%` }]} />
                    </View>
                  </View>
                );
              })}
            </View>

            {/* C. Speed Analytics */}
            <View style={styles.sectionHeader}>
              <Text style={styles.sectionTitle}>Speed analytics</Text>
              <Text style={styles.sectionSub}>TIME-WEIGHTED DISTRIBUTION</Text>
            </View>

            <View style={styles.card}>
              {report.speedDistribution.available ? (
                <>
                  {report.speedDistribution.buckets.map((bucket) => (
                    <View key={bucket.key} style={styles.barRow}>
                      <View style={styles.barMeta}>
                        <Text style={styles.barLabel}>{bucket.label}</Text>
                        <Text style={styles.barValue}>
                          {formatDuration(bucket.seconds)} ({bucket.percentage.toFixed(0)}%)
                        </Text>
                      </View>
                      <View style={styles.barTrack}>
                        <View
                          style={[
                            styles.barFill,
                            { width: `${Math.max(bucket.percentage > 0 ? 4 : 0, bucket.percentage)}%` },
                          ]}
                        />
                      </View>
                    </View>
                  ))}
                  <Text style={styles.footnote}>
                    Estimated from timestamps between consecutive valid GPS
                    samples (gaps &gt; 30 s excluded; stationary &lt; 1 km/h excluded).
                  </Text>
                </>
              ) : (
                <Text style={styles.unavailableText}>
                  Not available — insufficient valid GPS timestamp density to
                  estimate time spent in each speed band.
                </Text>
              )}
            </View>

            {report.speedTrend.length > 1 ? (
              <View style={[styles.card, { marginTop: 12 }]}>
                <Text style={styles.cardEyebrow}>AVG MOVING SPEED TREND</Text>
                <View style={styles.trendRow}>
                  {report.speedTrend.map((pt) => {
                    const heightPct = Math.max(
                      12,
                      Math.round((pt.avgSpeedKmh / maxSpeedTrend) * 100)
                    );
                    return (
                      <View key={pt.rideId} style={styles.trendCol}>
                        <Text style={styles.trendVal}>
                          {Math.round(pt.avgSpeedKmh)}
                        </Text>
                        <View style={styles.trendTrack}>
                          <View
                            style={[styles.trendBar, { height: `${heightPct}%` }]}
                          />
                        </View>
                        <Text style={styles.trendLabel}>{pt.label}</Text>
                      </View>
                    );
                  })}
                </View>
              </View>
            ) : null}

            {/* D. Riding Patterns & Heatmap */}
            <View style={styles.sectionHeader}>
              <Text style={styles.sectionTitle}>Riding patterns</Text>
              <Text style={styles.sectionSub}>LOCAL TIMESTAMPS · 12 WEEKS</Text>
            </View>

            <View style={styles.card}>
              <Text style={styles.cardEyebrow}>ACTIVITY HEATMAP</Text>
              <View style={styles.heatmapRow}>
                {heatmapWeeks.map((week, wIdx) => (
                  <View key={wIdx} style={styles.heatmapCol}>
                    {week.map((day) => (
                      <View
                        key={day.dateKey}
                        style={[
                          styles.heatmapCell,
                          { backgroundColor: HEATMAP_LEVEL_COLORS[day.level] },
                        ]}
                      />
                    ))}
                  </View>
                ))}
              </View>
              <Text style={styles.footnote}>
                Darker → lighter indicates higher daily distance over the last
                12 weeks.
              </Text>
            </View>

            <View style={[styles.card, { marginTop: 12 }]}>
              <InfoRow
                label="Most active weekday"
                value={
                  report.mostActiveDayOfWeek
                    ? `${report.mostActiveDayOfWeek.label} (${report.mostActiveDayOfWeek.rideCount})`
                    : '--'
                }
              />
              <InfoRow
                label="Weekday vs weekend"
                value={`${report.weekdayRides} wk / ${report.weekendRides} wkend`}
              />
              <InfoRow
                label="Avg rides / week"
                value={
                  report.avgRidesPerWeek !== null
                    ? report.avgRidesPerWeek.toFixed(1)
                    : '--'
                }
              />
              <InfoRow
                label="Avg rides / month"
                value={
                  report.avgRidesPerMonth !== null
                    ? report.avgRidesPerMonth.toFixed(1)
                    : '--'
                }
              />
              <InfoRow
                label="Time of day (M / A / E / N)"
                value={`${report.timeOfDay.morning} / ${report.timeOfDay.afternoon} / ${report.timeOfDay.evening} / ${report.timeOfDay.night}`}
                last
              />
            </View>

            {/* E. Journey Insights & F. Personal Records */}
            <View style={styles.sectionHeader}>
              <Text style={styles.sectionTitle}>Insights & records</Text>
              <Text style={styles.sectionSub}>FROM SAVED HISTORY</Text>
            </View>

            <View style={styles.card}>
              <InfoRow
                label="Longest ride"
                value={
                  report.longestRide
                    ? `${formatKm(report.longestRide.distanceKm)} (${report.longestRide.dateKey})`
                    : '--'
                }
              />
              <InfoRow
                label="Shortest ride"
                value={
                  report.shortestRide
                    ? `${formatKm(report.shortestRide.distanceKm)} (${report.shortestRide.dateKey})`
                    : '--'
                }
              />
              <InfoRow
                label="Longest duration"
                value={
                  report.longestDuration
                    ? `${formatDuration(report.longestDuration.durationSeconds)} (${report.longestDuration.dateKey})`
                    : '--'
                }
              />
              <InfoRow
                label="Average duration"
                value={formatDuration(report.averageDurationSeconds)}
              />
              <InfoRow
                label="Personal top speed"
                value={
                  report.topSpeedRecord
                    ? `${formatSpeed(report.topSpeedRecord.speedKmh)} (${report.topSpeedRecord.dateKey})`
                    : 'Not available'
                }
              />
              <InfoRow
                label="Most rides in one day"
                value={
                  report.mostActiveDate
                    ? `${report.mostActiveDate.rideCount} (${report.mostActiveDate.dateKey})`
                    : '--'
                }
              />
              <InfoRow
                label="Highest-distance day"
                value={
                  report.highestDistanceDay
                    ? `${formatKm(report.highestDistanceDay.distanceKm)} (${report.highestDistanceDay.dateKey})`
                    : '--'
                }
              />
              <InfoRow
                label="Highest weekly distance"
                value={
                  report.highestDistanceWeek
                    ? `${formatKm(report.highestDistanceWeek.distanceKm)} (wk ${report.highestDistanceWeek.label})`
                    : '--'
                }
              />
              <InfoRow
                label="Highest monthly distance"
                value={
                  report.highestDistanceMonth
                    ? `${formatKm(report.highestDistanceMonth.distanceKm)} (${report.highestDistanceMonth.label})`
                    : '--'
                }
                last
              />
            </View>

            {/* G. Ride Comparison */}
            <View style={styles.sectionHeader}>
              <Text style={styles.sectionTitle}>Ride comparison</Text>
              <Text style={styles.sectionSub}>SELECT TWO RIDES</Text>
            </View>

            {report.rides.length < 2 ? (
              <View style={styles.emptyCard}>
                <Text style={styles.emptyBody}>
                  Complete at least 2 rides in the selected period to compare
                  them side by side.
                </Text>
              </View>
            ) : (
              <View style={styles.card}>
                <Text style={styles.cardEyebrow}>RIDE A</Text>
                <ScrollView
                  horizontal
                  showsHorizontalScrollIndicator={false}
                  contentContainerStyle={styles.compareChips}
                >
                  {report.rides.map((r) => {
                    const active = comparison?.rideA.ride.id === r.ride.id;
                    return (
                      <Pressable
                        key={`a-${r.ride.id}`}
                        onPress={() => setCompareIdA(r.ride.id)}
                        style={[styles.filterChip, active && styles.filterChipActive]}
                      >
                        <Text
                          style={[
                            styles.filterChipText,
                            active && styles.filterChipTextActive,
                          ]}
                        >
                          #{r.ride.id} · {r.localDateKey.slice(5)}
                        </Text>
                      </Pressable>
                    );
                  })}
                </ScrollView>

                <Text style={[styles.cardEyebrow, { marginTop: 12 }]}>RIDE B</Text>
                <ScrollView
                  horizontal
                  showsHorizontalScrollIndicator={false}
                  contentContainerStyle={styles.compareChips}
                >
                  {report.rides.map((r) => {
                    const active = comparison?.rideB.ride.id === r.ride.id;
                    return (
                      <Pressable
                        key={`b-${r.ride.id}`}
                        onPress={() => setCompareIdB(r.ride.id)}
                        style={[styles.filterChip, active && styles.filterChipActive]}
                      >
                        <Text
                          style={[
                            styles.filterChipText,
                            active && styles.filterChipTextActive,
                          ]}
                        >
                          #{r.ride.id} · {r.localDateKey.slice(5)}
                        </Text>
                      </Pressable>
                    );
                  })}
                </ScrollView>

                {comparison ? (
                  <View style={styles.compareTable}>
                    <CompareRow
                      label="Distance"
                      valA={formatKm(comparison.rideA.distanceKm)}
                      valB={formatKm(comparison.rideB.distanceKm)}
                    />
                    <CompareRow
                      label="Duration"
                      valA={formatDuration(comparison.rideA.durationSeconds)}
                      valB={formatDuration(comparison.rideB.durationSeconds)}
                    />
                    <CompareRow
                      label="Avg speed"
                      valA={formatSpeed(comparison.rideA.speed.averageSpeedKmh)}
                      valB={formatSpeed(comparison.rideB.speed.averageSpeedKmh)}
                    />
                    <CompareRow
                      label="Top speed"
                      valA={formatSpeed(comparison.rideA.speed.topSpeedKmh)}
                      valB={formatSpeed(comparison.rideB.speed.topSpeedKmh)}
                    />
                    <CompareRow
                      label="GPS points"
                      valA={String(comparison.rideA.gpsSampleCount)}
                      valB={String(comparison.rideB.gpsSampleCount)}
                      last
                    />
                    <View style={styles.compareLinks}>
                      <Pressable
                        onPress={() =>
                          router.push({
                            pathname: '/ride/[id]',
                            params: { id: String(comparison.rideA.ride.id) },
                          })
                        }
                        style={styles.compareLinkBtn}
                      >
                        <Text style={styles.compareLinkText}>
                          Open #{comparison.rideA.ride.id} →
                        </Text>
                      </Pressable>
                      <Pressable
                        onPress={() =>
                          router.push({
                            pathname: '/ride/[id]',
                            params: { id: String(comparison.rideB.ride.id) },
                          })
                        }
                        style={styles.compareLinkBtn}
                      >
                        <Text style={styles.compareLinkText}>
                          Open #{comparison.rideB.ride.id} →
                        </Text>
                      </Pressable>
                    </View>
                  </View>
                ) : null}
              </View>
            )}
          </>
        )}

        <Text style={styles.footer}>WAYVORA · RIDE ANALYTICS</Text>
      </ScrollView>
    </View>
  );
}

function MetricCard({ label, value }: { label: string; value: string }) {
  return (
    <View style={styles.metricCard}>
      <Text style={styles.metricLabel}>{label}</Text>
      <Text style={styles.metricValue}>{value}</Text>
    </View>
  );
}

function InfoRow({
  label,
  value,
  last = false,
}: {
  label: string;
  value: string;
  last?: boolean;
}) {
  return (
    <View style={[styles.infoRow, !last && styles.infoRowBorder]}>
      <Text style={styles.infoLabel}>{label}</Text>
      <Text style={styles.infoValue}>{value}</Text>
    </View>
  );
}

function CompareRow({
  label,
  valA,
  valB,
  last = false,
}: {
  label: string;
  valA: string;
  valB: string;
  last?: boolean;
}) {
  return (
    <View style={[styles.compareRow, !last && styles.infoRowBorder]}>
      <Text style={styles.compareLabel}>{label}</Text>
      <Text style={styles.compareVal}>{valA}</Text>
      <Text style={styles.compareVal}>{valB}</Text>
    </View>
  );
}

const styles = StyleSheet.create({
  screen: { flex: 1, backgroundColor: COLORS.background },
  container: { flex: 1, backgroundColor: COLORS.background },
  content: { paddingHorizontal: 22, paddingTop: 22, paddingBottom: 44 },
  topBar: {
    flexDirection: 'row',
    justifyContent: 'space-between',
    alignItems: 'center',
    marginBottom: 24,
  },
  backBtn: {
    backgroundColor: COLORS.card,
    borderWidth: 1,
    borderColor: COLORS.border,
    borderRadius: 10,
    paddingHorizontal: 13,
    paddingVertical: 9,
  },
  backBtnText: { color: COLORS.text, fontSize: 11, fontWeight: '800' },
  chipBadge: {
    backgroundColor: COLORS.card,
    borderWidth: 1,
    borderColor: COLORS.border,
    borderRadius: 8,
    paddingHorizontal: 10,
    paddingVertical: 7,
  },
  chipBadgeText: {
    color: COLORS.accent,
    fontSize: 8,
    fontWeight: '800',
    letterSpacing: 1.3,
  },
  headingBlock: { marginBottom: 18 },
  eyebrow: {
    color: COLORS.accent,
    fontSize: 9,
    fontWeight: '800',
    letterSpacing: 1.8,
  },
  heading: {
    color: COLORS.text,
    fontSize: 32,
    fontWeight: '800',
    letterSpacing: -0.6,
    marginTop: 8,
  },
  description: {
    color: COLORS.muted,
    fontSize: 12,
    lineHeight: 19,
    marginTop: 8,
  },
  filterRow: { gap: 8, paddingBottom: 8 },
  filterChip: {
    backgroundColor: COLORS.card,
    borderWidth: 1,
    borderColor: COLORS.border,
    borderRadius: 9,
    paddingHorizontal: 12,
    paddingVertical: 8,
  },
  filterChipActive: {
    backgroundColor: COLORS.accent,
    borderColor: COLORS.accent,
  },
  filterChipText: { color: COLORS.muted, fontSize: 11, fontWeight: '700' },
  filterChipTextActive: { color: COLORS.background, fontWeight: '900' },
  errorBanner: {
    flexDirection: 'row',
    justifyContent: 'space-between',
    alignItems: 'center',
    backgroundColor: COLORS.card,
    borderWidth: 1,
    borderColor: COLORS.danger,
    borderRadius: 12,
    padding: 13,
    marginTop: 12,
  },
  errorText: { color: COLORS.text, fontSize: 11, flex: 1, marginRight: 8 },
  retryText: { color: COLORS.accent, fontSize: 11, fontWeight: '800' },
  loadingCard: {
    backgroundColor: COLORS.card,
    borderWidth: 1,
    borderColor: COLORS.border,
    borderRadius: 18,
    padding: 36,
    alignItems: 'center',
    marginTop: 16,
  },
  loadingText: { color: COLORS.muted, fontSize: 12, marginTop: 12 },
  emptyCard: {
    backgroundColor: COLORS.card,
    borderWidth: 1,
    borderColor: COLORS.border,
    borderRadius: 16,
    padding: 26,
    alignItems: 'center',
    marginTop: 14,
  },
  emptyGlyph: { color: COLORS.accent, fontSize: 32, marginBottom: 8 },
  emptyTitle: { color: COLORS.text, fontSize: 16, fontWeight: '800' },
  emptyBody: {
    color: COLORS.muted,
    fontSize: 12,
    lineHeight: 18,
    textAlign: 'center',
    marginTop: 6,
  },
  sectionHeader: { marginTop: 24, marginBottom: 12 },
  sectionTitle: {
    color: COLORS.text,
    fontSize: 18,
    fontWeight: '800',
    letterSpacing: -0.3,
  },
  sectionSub: {
    color: COLORS.muted,
    fontSize: 8,
    fontWeight: '800',
    letterSpacing: 1.4,
    marginTop: 5,
  },
  grid: { flexDirection: 'row', flexWrap: 'wrap', gap: 10 },
  metricCard: {
    width: '48%',
    flexGrow: 1,
    backgroundColor: COLORS.card,
    borderWidth: 1,
    borderColor: COLORS.border,
    borderRadius: 14,
    padding: 13,
  },
  metricLabel: {
    color: COLORS.muted,
    fontSize: 8,
    fontWeight: '800',
    letterSpacing: 1,
  },
  metricValue: {
    color: COLORS.text,
    fontSize: 18,
    fontWeight: '800',
    marginTop: 7,
  },
  toggleRow: { flexDirection: 'row', gap: 8, marginBottom: 10 },
  toggleBtn: {
    flex: 1,
    backgroundColor: COLORS.card,
    borderWidth: 1,
    borderColor: COLORS.border,
    borderRadius: 9,
    paddingVertical: 8,
    alignItems: 'center',
  },
  toggleBtnActive: {
    backgroundColor: COLORS.accent,
    borderColor: COLORS.accent,
  },
  toggleBtnText: { color: COLORS.muted, fontSize: 11, fontWeight: '700' },
  toggleBtnTextActive: { color: COLORS.background, fontWeight: '900' },
  card: {
    backgroundColor: COLORS.card,
    borderWidth: 1,
    borderColor: COLORS.border,
    borderRadius: 16,
    padding: 15,
  },
  cardEyebrow: {
    color: COLORS.muted,
    fontSize: 8,
    fontWeight: '800',
    letterSpacing: 1.3,
    marginBottom: 8,
  },
  barRow: { marginBottom: 11 },
  barMeta: {
    flexDirection: 'row',
    justifyContent: 'space-between',
    marginBottom: 5,
    gap: 8,
  },
  barLabel: { color: COLORS.text, fontSize: 11, fontWeight: '700' },
  barValue: { color: COLORS.accent, fontSize: 10, fontWeight: '700' },
  barTrack: {
    height: 7,
    borderRadius: 4,
    backgroundColor: COLORS.cardLight,
    overflow: 'hidden',
  },
  barFill: { height: '100%', borderRadius: 4, backgroundColor: COLORS.accent },
  footnote: { color: COLORS.muted, fontSize: 10, lineHeight: 15, marginTop: 6 },
  unavailableText: { color: COLORS.muted, fontSize: 11, lineHeight: 17 },
  trendRow: {
    flexDirection: 'row',
    alignItems: 'flex-end',
    justifyContent: 'space-between',
    gap: 6,
    height: 110,
    paddingTop: 10,
  },
  trendCol: { flex: 1, alignItems: 'center', height: '100%' },
  trendVal: { color: COLORS.muted, fontSize: 8, marginBottom: 3 },
  trendTrack: {
    flex: 1,
    width: '65%',
    justifyContent: 'flex-end',
    backgroundColor: COLORS.cardLight,
    borderRadius: 4,
    overflow: 'hidden',
  },
  trendBar: { width: '100%', backgroundColor: COLORS.accent, borderRadius: 4 },
  trendLabel: { color: COLORS.muted, fontSize: 8, marginTop: 4 },
  heatmapRow: {
    flexDirection: 'row',
    justifyContent: 'space-between',
    gap: 3,
    marginVertical: 6,
  },
  heatmapCol: { flex: 1, gap: 3 },
  heatmapCell: {
    aspectRatio: 1,
    borderRadius: 3,
    borderWidth: 1,
    borderColor: COLORS.border,
  },
  infoRow: {
    flexDirection: 'row',
    justifyContent: 'space-between',
    alignItems: 'center',
    paddingVertical: 11,
    gap: 10,
  },
  infoRowBorder: { borderBottomWidth: 1, borderBottomColor: COLORS.border },
  infoLabel: { color: COLORS.muted, fontSize: 11 },
  infoValue: {
    color: COLORS.text,
    fontSize: 11,
    fontWeight: '700',
    textAlign: 'right',
    maxWidth: '58%',
  },
  compareChips: { gap: 7, paddingVertical: 2 },
  compareTable: {
    marginTop: 14,
    paddingTop: 10,
    borderTopWidth: 1,
    borderTopColor: COLORS.border,
  },
  compareRow: {
    flexDirection: 'row',
    justifyContent: 'space-between',
    paddingVertical: 10,
  },
  compareLabel: { color: COLORS.muted, fontSize: 11, flex: 1.2 },
  compareVal: {
    color: COLORS.text,
    fontSize: 11,
    fontWeight: '700',
    flex: 1,
    textAlign: 'right',
  },
  compareLinks: { flexDirection: 'row', gap: 8, marginTop: 12 },
  compareLinkBtn: {
    flex: 1,
    backgroundColor: COLORS.cardLight,
    borderWidth: 1,
    borderColor: COLORS.border,
    borderRadius: 8,
    paddingVertical: 9,
    alignItems: 'center',
  },
  compareLinkText: { color: COLORS.accent, fontSize: 10, fontWeight: '800' },
  footer: {
    color: COLORS.muted,
    fontSize: 8,
    fontWeight: '700',
    letterSpacing: 1.6,
    textAlign: 'center',
    marginTop: 30,
  },
  pressed: { opacity: 0.78 },
});
