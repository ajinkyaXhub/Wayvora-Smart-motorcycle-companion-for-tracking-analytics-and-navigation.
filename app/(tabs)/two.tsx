
import { useCallback, useState } from 'react';
import { useFocusEffect, useRouter } from 'expo-router';
import {
  Pressable,
  ScrollView,
  StyleSheet,
  Text,
  View,
} from 'react-native';
import { Ionicons } from '@expo/vector-icons';

import {
  getAllRides,
  deleteRide,
  getRideAnalytics,
  RideAnalytics,
} from '../../services/rideDatabase';

import WayvoraDialog, {
  WayvoraDialogAction,
} from '../../components/WayvoraDialog';

const COLORS = {
  background: '#0A0A0A',
  card: '#1C1B1A',
  cardLight: '#292725',
  teal: '#A8A29E',
  seafoam: '#D6D0C8',
  cream: '#D6D0C8',
  peach: '#E5DED4',
  muted: '#96918B',
  border: '#44413E',
  danger: '#CF6670',
};

type RideRecord = {
  id: number;
  started_at: string;
  ended_at: string | null;
  total_distance_meters: number;
  duration_seconds: number;
  status: string;
};

type DialogState = {
  visible: boolean;
  title: string;
  message: string;
  variant: 'default' | 'success' | 'error' | 'danger';
  actions?: WayvoraDialogAction[];
};

function formatDuration(seconds: number) {
  const hours = Math.floor(seconds / 3600);
  const minutes = Math.floor((seconds % 3600) / 60);

  if (hours > 0) {
    return `${hours}h ${minutes}m`;
  }

  return `${minutes}m`;
}

function formatDate(dateString: string) {
  return new Date(dateString).toLocaleDateString('en-IN', {
    day: 'numeric',
    month: 'short',
    year: 'numeric',
  });
}

function formatDistance(meters: number) {
  if (meters >= 1000) {
    return `${(meters / 1000).toFixed(2)} km`;
  }

  return `${Math.round(meters)} m`;
}

export default function RidesScreen() {
  const router = useRouter();

  const [rides, setRides] = useState<RideRecord[]>([]);
  const [analytics, setAnalytics] = useState<RideAnalytics | null>(null);
  const [loading, setLoading] = useState(true);

  const [dialog, setDialog] = useState<DialogState>({
    visible: false,
    title: '',
    message: '',
    variant: 'default',
  });

  const closeDialog = () =>
    setDialog(current => ({
      ...current,
      visible: false,
      actions: undefined,
    }));

  const loadRides = useCallback(async () => {
    try {
      const [rideData, analyticsData] = await Promise.all([
        getAllRides(),
        getRideAnalytics(),
      ]);

      setRides(rideData as RideRecord[]);
      setAnalytics(analyticsData);
    } catch (error) {
      console.error('Could not load ride data:', error);
    } finally {
      setLoading(false);
    }
  }, []);

  useFocusEffect(
    useCallback(() => {
      let isActive = true;

      async function refreshRides() {
        setLoading(true);

        try {
          const [rideData, analyticsData] = await Promise.all([
            getAllRides(),
            getRideAnalytics(),
          ]);

          if (isActive) {
            setRides(rideData as RideRecord[]);
            setAnalytics(analyticsData);
          }
        } catch (error) {
          console.error('Could not load ride data:', error);
        } finally {
          if (isActive) {
            setLoading(false);
          }
        }
      }

      refreshRides();

      return () => {
        isActive = false;
      };
    }, [])
  );

  const handleDeleteRide = (rideId: number) => {
    setDialog({
      visible: true,
      title: 'Delete ride?',
      message: `Are you sure you want to permanently delete Ride #${rideId}? Its recorded GPS route will also be deleted.`,
      variant: 'danger',
      actions: [
        {
          label: 'Cancel',
          onPress: closeDialog,
        },
        {
          label: 'Delete',
          destructive: true,
          onPress: async () => {
            closeDialog();

            try {
              await deleteRide(rideId);
              await loadRides();
            } catch (error) {
              console.error('Could not delete ride:', error);

              setDialog({
                visible: true,
                title: 'Deletion failed',
                message: 'Could not delete this ride. Please try again.',
                variant: 'error',
              });
            }
          },
        },
      ],
    });
  };

  const completedRides = rides.filter(
    ride => ride.status === 'completed'
  );

  const totalDistance = completedRides.reduce(
    (total, ride) => total + (ride.total_distance_meters || 0),
    0
  );

  const totalDuration = completedRides.reduce(
    (total, ride) => total + (ride.duration_seconds || 0),
    0
  );

  const openRideDetails = (rideId: number) => {
    router.push({
      pathname: '/ride/[id]',
      params: { id: String(rideId) },
    });
  };

  return (
    <>
      <ScrollView
        style={styles.container}
        contentContainerStyle={styles.content}
        showsVerticalScrollIndicator={false}
      >
        <View style={styles.header}>
          <Text style={styles.brand}>WAYVORA.</Text>
          <Text style={styles.headerLabel}>YOUR JOURNEY</Text>
        </View>

        <View style={styles.heading}>
          <Text style={styles.title}>Your rides.</Text>
          <Text style={styles.subtitle}>
            Every journey has a story. Keep yours here.
          </Text>
        </View>

        <View style={styles.statsContainer}>
          <View style={styles.mainStat}>
            <Text style={styles.statLabel}>TOTAL DISTANCE</Text>

            <View style={styles.distanceRow}>
              <Text style={styles.distanceValue}>
                {(totalDistance / 1000).toFixed(2)}
              </Text>
              <Text style={styles.distanceUnit}>km</Text>
            </View>

            <Text style={styles.statHint}>Distance travelled</Text>
          </View>

          <View style={styles.smallStats}>
            <View style={styles.smallStat}>
              <Text style={styles.statLabel}>TOTAL RIDES</Text>
              <Text style={styles.smallValue}>
                {completedRides.length}
              </Text>
            </View>

            <View style={styles.smallStat}>
              <Text style={styles.statLabel}>RIDE TIME</Text>
              <Text style={styles.smallValue}>
                {formatDuration(totalDuration)}
              </Text>
            </View>
          </View>
        </View>

        {/* Riding analytics */}
        <View style={styles.analyticsSection}>
          <View style={styles.sectionHeader}>
            <Text style={styles.sectionTitle}>Riding insights</Text>
            <Text style={styles.historyCount}>YOUR RECORDS</Text>
          </View>

          <View style={styles.analyticsGrid}>
            <View style={styles.analyticsCard}>
              <View style={styles.analyticsIcon}>
                <Ionicons
                  name="speedometer-outline"
                  size={20}
                  color={COLORS.seafoam}
                />
              </View>

              <Text style={styles.analyticsLabel}>
                AVG. SPEED
              </Text>

              <View style={styles.analyticsValueRow}>
                <Text style={styles.analyticsValue}>
                  {analytics
                    ? analytics.averageSpeedKmh.toFixed(1)
                    : '0.0'}
                </Text>
                <Text style={styles.analyticsUnit}>km/h</Text>
              </View>
            </View>

            <View style={styles.analyticsCard}>
              <View style={styles.analyticsIcon}>
                <Ionicons
                  name="trophy-outline"
                  size={20}
                  color={COLORS.seafoam}
                />
              </View>

              <Text style={styles.analyticsLabel}>
                LONGEST RIDE
              </Text>

              <Text style={styles.analyticsValue}>
                {analytics?.longestRide
                  ? formatDistance(
                      analytics.longestRide.distanceMeters
                    )
                  : '—'}
              </Text>

              <Text style={styles.analyticsHint}>
                {analytics?.longestRide
                  ? `Ride #${analytics.longestRide.id}`
                  : 'No records yet'}
              </Text>
            </View>

            <View style={styles.analyticsCard}>
              <View style={styles.analyticsIcon}>
                <Ionicons
                  name="flash-outline"
                  size={20}
                  color={COLORS.seafoam}
                />
              </View>

              <Text style={styles.analyticsLabel}>
                TOP SPEED
              </Text>

              <View style={styles.analyticsValueRow}>
                <Text style={styles.analyticsValue}>
                  {analytics
                    ? analytics.highestSpeedKmh.toFixed(1)
                    : '0.0'}
                </Text>
                <Text style={styles.analyticsUnit}>km/h</Text>
              </View>
            </View>

            <View style={styles.analyticsCard}>
              <View style={styles.analyticsIcon}>
                <Ionicons
                  name="time-outline"
                  size={20}
                  color={COLORS.seafoam}
                />
              </View>

              <Text style={styles.analyticsLabel}>
                LONGEST SESSION
              </Text>

              <Text style={styles.analyticsValue}>
                {analytics?.longestDuration
                  ? formatDuration(
                      analytics.longestDuration.durationSeconds
                    )
                  : '—'}
              </Text>

              <Text style={styles.analyticsHint}>
                {analytics?.longestDuration
                  ? `Ride #${analytics.longestDuration.id}`
                  : 'No records yet'}
              </Text>
            </View>
          </View>
        </View>

        <View style={styles.sectionHeader}>
          <Text style={styles.sectionTitle}>Ride history</Text>
          <Text style={styles.historyCount}>
            {completedRides.length} RIDES
          </Text>
        </View>

        {loading ? (
          <View style={styles.emptyCard}>
            <Text style={styles.emptyDescription}>
              Loading your ride history...
            </Text>
          </View>
        ) : completedRides.length === 0 ? (
          <View style={styles.emptyCard}>
            <View style={styles.illustration}>
              <Text style={styles.roadIcon}>⌁</Text>
              <View style={styles.illustrationLine} />
            </View>

            <Text style={styles.emptyTitle}>
              Your road starts here.
            </Text>

            <Text style={styles.emptyDescription}>
              Your completed rides will appear here.
              Start your first ride and let Wayvora
              keep track of every kilometre.
            </Text>

            <View style={styles.comingSoon}>
              <View style={styles.statusDot} />
              <Text style={styles.comingSoonText}>
                READY FOR YOUR FIRST RIDE
              </Text>
            </View>
          </View>
        ) : (
          <View style={styles.historyList}>
            {completedRides.map(ride => (
              <View key={ride.id} style={styles.rideCard}>
                <View style={styles.rideTop}>
                  <Pressable
                    style={styles.rideHeading}
                    onPress={() => openRideDetails(ride.id)}
                  >
                    <Text style={styles.rideTitle}>
                      Ride #{ride.id}
                    </Text>

                    <Text style={styles.rideDate}>
                      {formatDate(ride.started_at)}
                    </Text>
                  </Pressable>

                  <View style={styles.rideActions}>
                    <View style={styles.completedBadge}>
                      <View style={styles.completedDot} />
                      <Text style={styles.completedText}>
                        COMPLETED
                      </Text>
                    </View>

                    <Pressable
                      style={styles.deleteButton}
                      onPress={() => handleDeleteRide(ride.id)}
                      hitSlop={8}
                    >
                      <Ionicons
                        name="trash-outline"
                        size={19}
                        color={COLORS.danger}
                      />
                    </Pressable>
                  </View>
                </View>

                <Pressable onPress={() => openRideDetails(ride.id)}>
                  <View style={styles.rideDivider} />

                  <View style={styles.rideStats}>
                    <View>
                      <Text style={styles.rideStatLabel}>
                        DISTANCE
                      </Text>

                      <Text style={styles.rideStatValue}>
                        {formatDistance(ride.total_distance_meters)}
                      </Text>
                    </View>

                    <View>
                      <Text style={styles.rideStatLabel}>
                        DURATION
                      </Text>

                      <Text style={styles.rideStatValue}>
                        {formatDuration(ride.duration_seconds)}
                      </Text>
                    </View>
                  </View>
                </Pressable>
              </View>
            ))}
          </View>
        )}

        <Text style={styles.footer}>
          WAYVORA · RIDE SMARTER
        </Text>
      </ScrollView>

      <WayvoraDialog
        visible={dialog.visible}
        title={dialog.title}
        message={dialog.message}
        variant={dialog.variant}
        actions={dialog.actions}
        onClose={closeDialog}
      />
    </>
  );
}

const styles = StyleSheet.create({
  container: {
    flex: 1,
    backgroundColor: COLORS.background,
  },
  content: {
    paddingHorizontal: 22,
    paddingTop: 22,
    paddingBottom: 35,
  },
  header: {
    flexDirection: 'row',
    justifyContent: 'space-between',
    alignItems: 'center',
    marginBottom: 38,
  },
  brand: {
    color: COLORS.cream,
    fontSize: 19,
    fontWeight: '800',
    letterSpacing: 2,
  },
  headerLabel: {
    color: COLORS.muted,
    fontSize: 10,
    fontWeight: '700',
    letterSpacing: 1.5,
  },
  heading: {
    marginBottom: 26,
  },
  title: {
    color: COLORS.cream,
    fontSize: 32,
    fontWeight: '800',
    letterSpacing: -0.8,
  },
  subtitle: {
    color: COLORS.muted,
    fontSize: 13,
    marginTop: 8,
    lineHeight: 20,
  },
  statsContainer: {
    gap: 12,
    marginBottom: 32,
  },
  mainStat: {
    backgroundColor: COLORS.card,
    borderRadius: 18,
    padding: 21,
    borderWidth: 1,
    borderColor: COLORS.border,
  },
  statLabel: {
    color: COLORS.muted,
    fontSize: 10,
    fontWeight: '700',
    letterSpacing: 1.3,
  },
  distanceRow: {
    flexDirection: 'row',
    alignItems: 'baseline',
    marginTop: 10,
  },
  distanceValue: {
    color: COLORS.cream,
    fontSize: 48,
    fontWeight: '800',
  },
  distanceUnit: {
    color: COLORS.seafoam,
    fontSize: 17,
    fontWeight: '600',
    marginLeft: 8,
  },
  statHint: {
    color: COLORS.muted,
    fontSize: 12,
    marginTop: 3,
  },
  smallStats: {
    flexDirection: 'row',
    gap: 12,
  },
  smallStat: {
    flex: 1,
    backgroundColor: COLORS.card,
    borderRadius: 16,
    padding: 17,
    borderWidth: 1,
    borderColor: COLORS.border,
  },
  smallValue: {
    color: COLORS.cream,
    fontSize: 27,
    fontWeight: '800',
    marginTop: 12,
  },
  analyticsSection: {
    marginBottom: 34,
  },
  analyticsGrid: {
    flexDirection: 'row',
    flexWrap: 'wrap',
    gap: 12,
  },
  analyticsCard: {
    width: '48%',
    flexGrow: 1,
    backgroundColor: COLORS.card,
    borderRadius: 16,
    padding: 16,
    borderWidth: 1,
    borderColor: COLORS.border,
    minHeight: 145,
  },
  analyticsIcon: {
    width: 36,
    height: 36,
    borderRadius: 11,
    backgroundColor: COLORS.cardLight,
    alignItems: 'center',
    justifyContent: 'center',
    marginBottom: 14,
  },
  analyticsLabel: {
    color: COLORS.muted,
    fontSize: 9,
    fontWeight: '700',
    letterSpacing: 1,
  },
  analyticsValueRow: {
    flexDirection: 'row',
    alignItems: 'baseline',
    marginTop: 9,
  },
  analyticsValue: {
    color: COLORS.cream,
    fontSize: 25,
    fontWeight: '800',
    marginTop: 9,
  },
  analyticsUnit: {
    color: COLORS.muted,
    fontSize: 10,
    fontWeight: '600',
    marginLeft: 5,
  },
  analyticsHint: {
    color: COLORS.muted,
    fontSize: 10,
    marginTop: 5,
  },
  sectionHeader: {
    flexDirection: 'row',
    justifyContent: 'space-between',
    alignItems: 'center',
    marginBottom: 16,
  },
  sectionTitle: {
    color: COLORS.cream,
    fontSize: 19,
    fontWeight: '700',
  },
  historyCount: {
    color: COLORS.seafoam,
    fontSize: 10,
    fontWeight: '700',
    letterSpacing: 1,
  },
  emptyCard: {
    backgroundColor: COLORS.card,
    borderRadius: 20,
    paddingHorizontal: 23,
    paddingVertical: 30,
    alignItems: 'center',
    borderWidth: 1,
    borderColor: COLORS.border,
  },
  illustration: {
    width: 90,
    height: 90,
    borderRadius: 45,
    backgroundColor: COLORS.cardLight,
    alignItems: 'center',
    justifyContent: 'center',
    marginBottom: 23,
  },
  roadIcon: {
    color: COLORS.seafoam,
    fontSize: 66,
    fontWeight: '300',
    transform: [{ rotate: '-35deg' }],
    marginTop: -9,
  },
  illustrationLine: {
    position: 'absolute',
    width: 30,
    height: 2,
    backgroundColor: COLORS.peach,
    bottom: 23,
    transform: [{ rotate: '-35deg' }],
  },
  emptyTitle: {
    color: COLORS.cream,
    fontSize: 20,
    fontWeight: '700',
    textAlign: 'center',
  },
  emptyDescription: {
    color: COLORS.muted,
    fontSize: 13,
    lineHeight: 21,
    textAlign: 'center',
    marginTop: 12,
    maxWidth: 270,
  },
  comingSoon: {
    flexDirection: 'row',
    alignItems: 'center',
    backgroundColor: COLORS.cardLight,
    borderRadius: 30,
    paddingHorizontal: 14,
    paddingVertical: 10,
    marginTop: 24,
    gap: 8,
  },
  statusDot: {
    width: 7,
    height: 7,
    borderRadius: 4,
    backgroundColor: COLORS.peach,
  },
  comingSoonText: {
    color: COLORS.seafoam,
    fontSize: 9,
    fontWeight: '700',
    letterSpacing: 1,
  },
  historyList: {
    gap: 12,
  },
  rideCard: {
    backgroundColor: COLORS.card,
    borderRadius: 18,
    padding: 18,
    borderWidth: 1,
    borderColor: COLORS.border,
  },
  rideTop: {
    flexDirection: 'row',
    justifyContent: 'space-between',
    alignItems: 'center',
  },
  rideHeading: {
    flex: 1,
  },
  rideActions: {
    flexDirection: 'row',
    alignItems: 'center',
    gap: 10,
  },
  deleteButton: {
    width: 36,
    height: 36,
    borderRadius: 10,
    backgroundColor: COLORS.cardLight,
    alignItems: 'center',
    justifyContent: 'center',
  },
  rideTitle: {
    color: COLORS.cream,
    fontSize: 16,
    fontWeight: '700',
  },
  rideDate: {
    color: COLORS.muted,
    fontSize: 11,
    marginTop: 5,
  },
  completedBadge: {
    flexDirection: 'row',
    alignItems: 'center',
    gap: 6,
    backgroundColor: COLORS.cardLight,
    paddingHorizontal: 9,
    paddingVertical: 7,
    borderRadius: 20,
  },
  completedDot: {
    width: 6,
    height: 6,
    borderRadius: 3,
    backgroundColor: COLORS.seafoam,
  },
  completedText: {
    color: COLORS.seafoam,
    fontSize: 8,
    fontWeight: '700',
    letterSpacing: 0.6,
  },
  rideDivider: {
    height: 1,
    backgroundColor: COLORS.border,
    marginVertical: 16,
  },
  rideStats: {
    flexDirection: 'row',
    gap: 45,
  },
  rideStatLabel: {
    color: COLORS.muted,
    fontSize: 9,
    fontWeight: '700',
    letterSpacing: 1,
  },
  rideStatValue: {
    color: COLORS.cream,
    fontSize: 17,
    fontWeight: '700',
    marginTop: 7,
  },
  footer: {
    color: COLORS.muted,
    fontSize: 9,
    fontWeight: '600',
    letterSpacing: 2,
    textAlign: 'center',
    marginTop: 35,
  },
});
