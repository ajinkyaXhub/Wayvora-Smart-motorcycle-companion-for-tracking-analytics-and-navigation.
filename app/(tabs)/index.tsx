import {
  ScrollView,
  StyleSheet,
  Text,
  View,
  StatusBar,
  Pressable,
  Animated,
  Easing,
} from 'react-native';

import { useCallback, useEffect, useRef, useState } from 'react';
import { useFocusEffect, useRouter } from 'expo-router';
import * as TaskManager from 'expo-task-manager';
import { useAudioPlayer } from 'expo-audio';
import { MaterialCommunityIcons } from '@expo/vector-icons';

import WayvoraDialog from '../../components/WayvoraDialog';

import { beginRide, endRide } from '../../services/rideManager';

import {
  getActiveRideId,
  getRideStats,
  getRecentRide,
  type RideStats,
  type RecentRide,
} from '../../services/rideDatabase';

import { RIDE_LOCATION_TASK } from '../../services/rideTracking';

const COLORS = {
  background: '#0A0A0A',
  card: '#1C1B1A',
  cardLight: '#292725',
  silver: '#D6D0C8',
  lightSilver: '#E5DED4',
  muted: '#96918B',
  border: '#44413E',
  danger: '#CF6670',
};

type RideSequence = 'starting' | 'stopping' | null;

export default function HomeScreen() {
  const router = useRouter();
  const [isRideActive, setIsRideActive] = useState(false);
  const [isLoading, setIsLoading] = useState(false);
  const [isSoundEnabled, setIsSoundEnabled] = useState(true);
  const [rideSequence, setRideSequence] = useState<RideSequence>(null);

  const [dialog, setDialog] = useState({
    visible: false,
    title: '',
    message: '',
    variant: 'error' as 'default' | 'success' | 'error' | 'danger',
  });

  const closeDialog = () => {
    setDialog((current) => ({ ...current, visible: false }));
  };

  const [rideStats, setRideStats] = useState<RideStats>({
    totalRides: 0,
    totalDistanceMeters: 0,
  });

  const [recentRide, setRecentRide] = useState<RecentRide | null>(null);

  const buttonScale = useRef(new Animated.Value(1)).current;

  // Audio players
  const enginePlayer = useAudioPlayer(
    require('../../assets/sounds/start sound.mp3')
  );

  const brakePlayer = useAudioPlayer(
    require('../../assets/sounds/stop sound.mp3')
  );

  // Cinematic animation values
  const sequenceOpacity = useRef(new Animated.Value(0)).current;
  const bikeTranslateX = useRef(new Animated.Value(-110)).current;
  const bikeScale = useRef(new Animated.Value(0.8)).current;
  const glowOpacity = useRef(new Animated.Value(0)).current;
  const glowScale = useRef(new Animated.Value(0.5)).current;

  // Keep sound volume synchronized with mute setting.
  useEffect(() => {
    const volume = isSoundEnabled ? 0.85 : 0;

    enginePlayer.volume = volume;
    brakePlayer.volume = volume;
  }, [isSoundEnabled, enginePlayer, brakePlayer]);

  // Refresh Home data whenever the tab becomes active.
  useFocusEffect(
    useCallback(() => {
      let isActive = true;

      async function refreshHomeData() {
        try {
          const [rideId, isTracking, stats, latestRide] =
            await Promise.all([
              getActiveRideId(),
              TaskManager.isTaskRegisteredAsync(RIDE_LOCATION_TASK),
              getRideStats(),
              getRecentRide(),
            ]);

          if (!isActive) return;

          setIsRideActive(rideId !== null && isTracking);
          setRideStats(stats);
          setRecentRide(latestRide);
        } catch (error) {
          console.error('Could not refresh Home screen:', error);
        }
      }

      refreshHomeData();

      return () => {
        isActive = false;
      };
    }, [])
  );

  function animateButton() {
    Animated.sequence([
      Animated.timing(buttonScale, {
        toValue: 0.96,
        duration: 90,
        easing: Easing.out(Easing.quad),
        useNativeDriver: true,
      }),
      Animated.spring(buttonScale, {
        toValue: 1,
        speed: 22,
        bounciness: 5,
        useNativeDriver: true,
      }),
    ]).start();
  }

  // Play a sound without allowing audio errors to interrupt ride tracking.
  async function playRideSound(type: 'start' | 'stop') {
    if (!isSoundEnabled) return;

    try {
      const player = type === 'start' ? enginePlayer : brakePlayer;

      await player.seekTo(0);
      player.play();
    } catch (error) {
      console.warn('Could not play ride sound:', error);
    }
  }

  // Full-screen motorcycle animation.
  function runRideSequence(type: Exclude<RideSequence, null>) {
    setRideSequence(type);

    sequenceOpacity.setValue(0);
    glowOpacity.setValue(0);
    glowScale.setValue(0.5);

    bikeTranslateX.setValue(type === 'starting' ? -110 : 75);
    bikeScale.setValue(type === 'starting' ? 0.8 : 1);

    const movement = Animated.parallel([
      Animated.timing(bikeTranslateX, {
        toValue: type === 'starting' ? 110 : 0,
        duration: type === 'starting' ? 1100 : 850,
        easing:
          type === 'starting'
            ? Easing.out(Easing.cubic)
            : Easing.out(Easing.quad),
        useNativeDriver: true,
      }),

      Animated.sequence([
        Animated.timing(bikeScale, {
          toValue: type === 'starting' ? 1.12 : 0.9,
          duration: 450,
          easing: Easing.out(Easing.quad),
          useNativeDriver: true,
        }),
        Animated.timing(bikeScale, {
          toValue: 1,
          duration: 400,
          easing: Easing.out(Easing.quad),
          useNativeDriver: true,
        }),
      ]),

      Animated.sequence([
        Animated.timing(glowOpacity, {
          toValue: 0.9,
          duration: 250,
          useNativeDriver: true,
        }),
        Animated.timing(glowOpacity, {
          toValue: 0.35,
          duration: 650,
          useNativeDriver: true,
        }),
      ]),

      Animated.sequence([
        Animated.timing(glowScale, {
          toValue: 1.3,
          duration: 500,
          easing: Easing.out(Easing.quad),
          useNativeDriver: true,
        }),
        Animated.timing(glowScale, {
          toValue: 1,
          duration: 400,
          easing: Easing.out(Easing.quad),
          useNativeDriver: true,
        }),
      ]),
    ]);

    Animated.sequence([
      Animated.timing(sequenceOpacity, {
        toValue: 1,
        duration: 180,
        useNativeDriver: true,
      }),
      movement,
      Animated.delay(250),
      Animated.timing(sequenceOpacity, {
        toValue: 0,
        duration: 350,
        useNativeDriver: true,
      }),
    ]).start(({ finished }) => {
      if (finished) {
        setRideSequence(null);
      }
    });
  }

  function toggleSound() {
    const nextValue = !isSoundEnabled;
    setIsSoundEnabled(nextValue);
  }

  async function handleRidePress() {
    if (isLoading) return;

    animateButton();
    setIsLoading(true);

    try {
      if (isRideActive) {
        await endRide();

        setIsRideActive(false);

        // Play braking effect and animation after successful stop.
        playRideSound('stop');
        runRideSequence('stopping');

        const [stats, latestRide] = await Promise.all([
          getRideStats(),
          getRecentRide(),
        ]);

        setRideStats(stats);
        setRecentRide(latestRide);
      } else {
        await beginRide();

        setIsRideActive(true);

        // Play ignition effect and animation after successful start.
        playRideSound('start');
        runRideSequence('starting');
      }
    } catch (error) {
      setDialog({
        visible: true,
        title: 'Unable to process ride',
        message:
          error instanceof Error ? error.message : 'Something went wrong.',
        variant: 'error',
      });
    } finally {
      setIsLoading(false);
    }
  }

  const isStarting = rideSequence === 'starting';

  return (
    <View style={styles.container}>
      <StatusBar barStyle="light-content" />

      <ScrollView
        showsVerticalScrollIndicator={false}
        contentContainerStyle={styles.scrollContent}
      >
        {/* Header */}
        <View style={styles.header}>
          <View>
            <Text style={styles.brand}>
              WAYVORA<Text style={styles.brandDot}>.</Text>
            </Text>
            <Text style={styles.tagline}>RIDE BEYOND ROUTINE</Text>
          </View>

          <View style={styles.profile}>
            <Text style={styles.profileText}>A</Text>
            <View style={styles.onlineDot} />
          </View>
        </View>

        {/* Greeting */}
        <View style={styles.greeting}>
          <View style={styles.welcomeRow}>
            <Text style={styles.eyebrow}>YOUR NEXT ADVENTURE</Text>

            <View
              style={[
                styles.statusPill,
                isRideActive && styles.activeStatusPill,
              ]}
            >
              <View
                style={[
                  styles.statusDot,
                  isRideActive && styles.activeStatusDot,
                ]}
              />
              <Text style={styles.statusText}>
                {isRideActive ? 'RIDE IN PROGRESS' : 'READY TO RIDE'}
              </Text>
            </View>
          </View>

          <Text style={styles.heading}>
            The road is{'\n'}
            <Text style={styles.headingAccent}>calling.</Text>
          </Text>

          <Text style={styles.description}>
            Every journey has a story.
            {'\n'}Make yours worth remembering.
          </Text>
        </View>

        {/* Main Ride Card */}
        <View style={styles.heroCard}>
          <View style={styles.heroTop}>
            <View style={styles.heroLabelWrap}>
              <View style={styles.heroIcon}>
                <Text style={styles.heroIconText}>↗</Text>
              </View>

              <Text style={styles.heroLabel}>RIDE EXPERIENCE</Text>
            </View>

            <View style={styles.heroActions}>
              <Pressable
                style={styles.soundToggle}
                onPress={toggleSound}
                accessibilityLabel={
                  isSoundEnabled ? 'Mute ride sounds' : 'Enable ride sounds'
                }
              >
                <MaterialCommunityIcons
                  name={isSoundEnabled ? 'volume-high' : 'volume-off'}
                  size={17}
                  color={COLORS.silver}
                />
                <Text style={styles.soundToggleText}>
                  {isSoundEnabled ? 'SOUND ON' : 'MUTED'}
                </Text>
              </Pressable>

              <Text style={styles.heroNumber}>01 / RIDE</Text>
            </View>
          </View>

          <View style={styles.heroContent}>
            <Text style={styles.heroTitle}>
              {isRideActive ? 'Your journey is' : 'Ready when'}
              {'\n'}
              {isRideActive ? 'underway.' : 'you are.'}
            </Text>

            <Text style={styles.heroDescription}>
              {isRideActive
                ? 'GPS tracking is active. Enjoy the road while Wayvora records your journey.'
                : 'Track your rides, discover your performance and explore every road with Wayvora.'}
            </Text>
          </View>

          <Animated.View
            style={{
              transform: [{ scale: buttonScale }],
            }}
          >
            <Pressable
              style={[
                styles.primaryButton,
                isRideActive && styles.stopButton,
                isLoading && styles.disabledButton,
              ]}
              onPress={handleRidePress}
              disabled={isLoading}
            >
              <Text
                style={[
                  styles.primaryButtonText,
                  isRideActive && styles.stopButtonText,
                ]}
              >
                {isLoading
                  ? 'PLEASE WAIT...'
                  : isRideActive
                    ? 'STOP RIDE'
                    : 'START A RIDE'}
              </Text>

              <Text
                style={[
                  styles.buttonArrow,
                  isRideActive && styles.stopButtonText,
                ]}
              >
                {isRideActive ? '■' : '↗'}
              </Text>
            </Pressable>
          </Animated.View>

          <View style={styles.heroBottom}>
            <View
              style={[
                styles.heroBottomDot,
                isRideActive && styles.activeStatusDot,
              ]}
            />
            <Text style={styles.comingSoon}>
              {isRideActive
                ? 'GPS TRACKING ACTIVE'
                : 'READY TO TRACK YOUR NEXT JOURNEY'}
            </Text>
          </View>

          <View style={styles.heroDecoration} />
          <View style={styles.heroDecorationInner} />
        </View>

        {/* Activity Overview */}
        <View style={styles.sectionHeader}>
          <View>
            <Text style={styles.sectionEyebrow}>YOUR ACTIVITY</Text>
            <Text style={styles.sectionTitle}>Riding overview</Text>
          </View>

          <Text style={styles.viewAll}>ALL TIME ↗</Text>
        </View>

        <View style={styles.statsRow}>
          <View style={styles.statCard}>
            <View style={styles.statTop}>
              <View style={styles.statIconBox}>
                <Text style={styles.statIcon}>↗</Text>
              </View>
              <View style={styles.statIndicator} />
            </View>

            <Text style={styles.statValue}>
              {(rideStats.totalDistanceMeters / 1000).toFixed(1)}
              <Text style={styles.statUnit}> km</Text>
            </Text>

            <Text style={styles.statLabel}>TOTAL DISTANCE</Text>
          </View>

          <View style={styles.statCard}>
            <View style={styles.statTop}>
              <View style={styles.statIconBox}>
                <Text style={styles.statIcon}>◷</Text>
              </View>
              <View style={[styles.statIndicator, styles.lightIndicator]} />
            </View>

            <Text style={styles.statValue}>{rideStats.totalRides}</Text>
            <Text style={styles.statLabel}>TOTAL RIDES</Text>
          </View>
        </View>

        {/* Recent Ride */}
        <View style={styles.sectionHeader}>
          <View>
            <Text style={styles.sectionEyebrow}>YOUR LATEST JOURNEY</Text>
            <Text style={styles.sectionTitle}>Recent ride</Text>
          </View>
        </View>

        {recentRide ? (
          <View style={styles.recentRideCard}>
            <Text style={styles.recentRideDate}>
              {new Date(recentRide.started_at).toLocaleDateString()}
            </Text>

            <View style={styles.recentRideStats}>
              <View>
                <Text style={styles.recentRideValue}>
                  {(recentRide.total_distance_meters / 1000).toFixed(1)} km
                </Text>
                <Text style={styles.recentRideLabel}>DISTANCE</Text>
              </View>

              <View>
                <Text style={styles.recentRideValue}>
                  {Math.floor(recentRide.duration_seconds / 60)} min
                </Text>
                <Text style={styles.recentRideLabel}>DURATION</Text>
              </View>
            </View>
          </View>
        ) : (
          <View style={styles.recentRideCard}>
            <Text style={styles.recentRideEmpty}>
              No completed rides yet. Your journeys will appear here.
            </Text>
          </View>
        )}

        {/* Explore Features */}
        <View style={styles.sectionHeader}>
          <View>
            <Text style={styles.sectionEyebrow}>BUILT FOR RIDERS</Text>
            <Text style={styles.sectionTitle}>Explore Wayvora</Text>
          </View>
        </View>

        <Pressable
          onPress={() => router.push('/analytics')}
          style={({ pressed }) => [
            styles.featureCard,
            pressed && { opacity: 0.78 },
          ]}
        >
          <View style={styles.featureIconBox}>
            <Text style={styles.featureIcon}>⌁</Text>
          </View>

          <View style={styles.featureContent}>
            <Text style={styles.featureTitle}>Ride Analytics</Text>
            <Text style={styles.featureDescription}>
              Explore your riding patterns, speed trends and performance insights.
            </Text>
          </View>

          <Text style={styles.featureArrow}>›</Text>
        </Pressable>

        <Pressable
          onPress={() => router.push('/route-planner')}
          style={({ pressed }) => [
            styles.featureCard,
            pressed && { opacity: 0.78 },
          ]}
        >
          <View style={styles.featureIconBox}>
            <Text style={styles.featureIcon}>⌖</Text>
          </View>

          <View style={styles.featureContent}>
            <Text style={styles.featureTitle}>Smart Route Planning</Text>
            <Text style={styles.featureDescription}>
              Plan your destination and navigate with motorcycle-focused routes.
            </Text>
          </View>

          <Text style={styles.featureArrow}>›</Text>
        </Pressable>

        {/* Footer */}
        <View style={styles.footer}>
          <View style={styles.footerLine} />
          <Text style={styles.footerText}>WAYVORA · RIDE SMARTER</Text>
          <Text style={styles.footerSubtext}>MADE FOR THE JOURNEY</Text>
        </View>
      </ScrollView>

      {/* Cinematic Ride Overlay */}
      {rideSequence !== null && (
        <Animated.View
          pointerEvents="none"
          style={[
            styles.sequenceOverlay,
            {
              opacity: sequenceOpacity,
            },
          ]}
        >
          <View style={styles.sequenceContent}>
            <Animated.View
              style={[
                styles.sequenceGlow,
                isStarting ? styles.startGlow : styles.stopGlow,
                {
                  opacity: glowOpacity,
                  transform: [{ scale: glowScale }],
                },
              ]}
            />

            <View style={styles.roadLine}>
              <Animated.View
                style={[
                  styles.animatedBike,
                  {
                    transform: [
                      { translateX: bikeTranslateX },
                      { scale: bikeScale },
                    ],
                  },
                ]}
              >
                <MaterialCommunityIcons
                  name="motorbike"
                  size={92}
                  color={isStarting ? COLORS.lightSilver : COLORS.danger}
                />
              </Animated.View>
            </View>

            <Text style={styles.sequenceTitle}>
              {isStarting ? 'ENGINE IGNITION' : 'BRAKING'}
            </Text>

            <Text style={styles.sequenceSubtitle}>
              {isStarting
                ? 'YOUR JOURNEY BEGINS'
                : 'RIDE COMPLETED'}
            </Text>

            <View style={styles.sequenceProgressTrack}>
              <Animated.View
                style={[
                  styles.sequenceProgressFill,
                  !isStarting && styles.stopProgressFill,
                  {
                    width: isStarting ? '100%' : '100%',
                  },
                ]}
              />
            </View>
          </View>
        </Animated.View>
      )}

      {/* Custom Wayvora Dialog */}
      <WayvoraDialog
        visible={dialog.visible}
        title={dialog.title}
        message={dialog.message}
        variant={dialog.variant}
        onClose={closeDialog}
      />
    </View>
  );
}

const styles = StyleSheet.create({
  container: {
    flex: 1,
    backgroundColor: COLORS.background,
  },

  scrollContent: {
    paddingHorizontal: 22,
    paddingTop: 18,
    paddingBottom: 35,
  },

  // Header
  header: {
    flexDirection: 'row',
    justifyContent: 'space-between',
    alignItems: 'center',
    marginTop: 8,
  },

  brand: {
    color: COLORS.silver,
    fontSize: 23,
    fontWeight: '900',
    letterSpacing: 3,
  },

  brandDot: {
    color: COLORS.lightSilver,
  },

  tagline: {
    color: COLORS.muted,
    fontSize: 9,
    fontWeight: '700',
    letterSpacing: 2,
    marginTop: 5,
  },

  profile: {
    width: 44,
    height: 44,
    borderRadius: 22,
    backgroundColor: COLORS.cardLight,
    borderWidth: 1,
    borderColor: COLORS.border,
    justifyContent: 'center',
    alignItems: 'center',
  },

  profileText: {
    color: COLORS.silver,
    fontSize: 17,
    fontWeight: '700',
  },

  onlineDot: {
    position: 'absolute',
    width: 9,
    height: 9,
    borderRadius: 5,
    backgroundColor: COLORS.lightSilver,
    right: 0,
    bottom: 1,
    borderWidth: 2,
    borderColor: COLORS.background,
  },

  // Greeting
  greeting: {
    marginTop: 42,
    marginBottom: 26,
  },

  welcomeRow: {
    flexDirection: 'row',
    justifyContent: 'space-between',
    alignItems: 'center',
    flexWrap: 'wrap',
    gap: 10,
  },

  eyebrow: {
    color: COLORS.silver,
    fontSize: 10,
    fontWeight: '800',
    letterSpacing: 1.8,
  },

  statusPill: {
    flexDirection: 'row',
    alignItems: 'center',
    backgroundColor: COLORS.cardLight,
    paddingHorizontal: 10,
    paddingVertical: 7,
    borderRadius: 20,
    gap: 6,
  },

  activeStatusPill: {
    backgroundColor: '#302322',
  },

  statusDot: {
    width: 6,
    height: 6,
    borderRadius: 3,
    backgroundColor: COLORS.silver,
  },

  activeStatusDot: {
    backgroundColor: COLORS.danger,
  },

  statusText: {
    color: COLORS.silver,
    fontSize: 8,
    fontWeight: '800',
    letterSpacing: 0.7,
  },

  heading: {
    color: COLORS.lightSilver,
    fontSize: 43,
    fontWeight: '800',
    lineHeight: 49,
    letterSpacing: -1.5,
    marginTop: 17,
  },

  headingAccent: {
    color: COLORS.silver,
  },

  description: {
    color: COLORS.muted,
    fontSize: 13,
    lineHeight: 21,
    marginTop: 12,
    maxWidth: 290,
  },

  // Hero Card
  heroCard: {
    backgroundColor: COLORS.card,
    borderRadius: 23,
    padding: 21,
    borderWidth: 1,
    borderColor: COLORS.border,
    overflow: 'hidden',
  },

  heroTop: {
    flexDirection: 'row',
    justifyContent: 'space-between',
    alignItems: 'center',
    flexWrap: 'wrap',
    gap: 10,
  },

  heroLabelWrap: {
    flexDirection: 'row',
    alignItems: 'center',
    gap: 9,
  },

  heroIcon: {
    width: 29,
    height: 29,
    borderRadius: 9,
    backgroundColor: COLORS.cardLight,
    justifyContent: 'center',
    alignItems: 'center',
  },

  heroIconText: {
    color: COLORS.silver,
    fontSize: 19,
    fontWeight: '700',
  },

  heroLabel: {
    color: COLORS.silver,
    fontSize: 9,
    fontWeight: '800',
    letterSpacing: 1.5,
  },

  heroActions: {
    flexDirection: 'row',
    alignItems: 'center',
    gap: 12,
  },

  heroNumber: {
    color: COLORS.muted,
    fontSize: 9,
    fontWeight: '700',
    letterSpacing: 1,
  },

  soundToggle: {
    flexDirection: 'row',
    alignItems: 'center',
    gap: 5,
    backgroundColor: COLORS.cardLight,
    borderRadius: 20,
    paddingHorizontal: 9,
    paddingVertical: 7,
  },

  soundToggleText: {
    color: COLORS.silver,
    fontSize: 8,
    fontWeight: '800',
    letterSpacing: 0.5,
  },

  heroContent: {
    marginTop: 24,
  },

  heroTitle: {
    color: COLORS.lightSilver,
    fontSize: 30,
    lineHeight: 35,
    fontWeight: '800',
    letterSpacing: -0.5,
  },

  heroDescription: {
    color: COLORS.muted,
    fontSize: 12,
    lineHeight: 19,
    marginTop: 10,
    maxWidth: 270,
  },

  primaryButton: {
    backgroundColor: COLORS.silver,
    borderRadius: 13,
    paddingHorizontal: 17,
    paddingVertical: 16,
    flexDirection: 'row',
    justifyContent: 'space-between',
    alignItems: 'center',
    marginTop: 23,
  },

  stopButton: {
    backgroundColor: COLORS.danger,
  },

  disabledButton: {
    opacity: 0.6,
  },

  primaryButtonText: {
    color: COLORS.background,
    fontSize: 11,
    fontWeight: '900',
    letterSpacing: 1.2,
  },

  stopButtonText: {
    color: '#FFFFFF',
  },

  buttonArrow: {
    color: COLORS.background,
    fontSize: 19,
    fontWeight: '700',
  },

  heroBottom: {
    flexDirection: 'row',
    alignItems: 'center',
    gap: 7,
    marginTop: 14,
  },

  heroBottomDot: {
    width: 6,
    height: 6,
    borderRadius: 3,
    backgroundColor: COLORS.silver,
  },

  comingSoon: {
    color: COLORS.muted,
    fontSize: 8,
    fontWeight: '700',
    letterSpacing: 0.8,
  },

  heroDecoration: {
    position: 'absolute',
    width: 135,
    height: 135,
    borderRadius: 68,
    borderWidth: 1,
    borderColor: 'rgba(214,208,200,0.10)',
    right: -53,
    top: 65,
  },

  heroDecorationInner: {
    position: 'absolute',
    width: 85,
    height: 85,
    borderRadius: 43,
    borderWidth: 1,
    borderColor: 'rgba(214,208,200,0.06)',
    right: -28,
    top: 90,
  },

  // Cinematic Ride Sequence
  sequenceOverlay: {
    ...StyleSheet.absoluteFill,
    backgroundColor: 'rgba(0,0,0,0.91)',
    justifyContent: 'center',
    alignItems: 'center',
    zIndex: 20,
  },

  sequenceContent: {
    width: '100%',
    alignItems: 'center',
    justifyContent: 'center',
    paddingHorizontal: 25,
  },

  sequenceGlow: {
    position: 'absolute',
    width: 175,
    height: 175,
    borderRadius: 90,
  },

  startGlow: {
    backgroundColor: 'rgba(214,208,200,0.13)',
  },

  stopGlow: {
    backgroundColor: 'rgba(207,102,112,0.18)',
  },

  roadLine: {
    width: '100%',
    height: 125,
    justifyContent: 'center',
    alignItems: 'center',
    borderBottomWidth: 1,
    borderTopWidth: 1,
    borderColor: 'rgba(214,208,200,0.12)',
    overflow: 'hidden',
  },

  animatedBike: {
    position: 'absolute',
  },

  sequenceTitle: {
    color: COLORS.lightSilver,
    fontSize: 17,
    fontWeight: '900',
    letterSpacing: 3,
    marginTop: 35,
  },

  sequenceSubtitle: {
    color: COLORS.muted,
    fontSize: 9,
    fontWeight: '800',
    letterSpacing: 2,
    marginTop: 10,
  },

  sequenceProgressTrack: {
    width: 125,
    height: 2,
    backgroundColor: COLORS.border,
    borderRadius: 2,
    marginTop: 24,
    overflow: 'hidden',
  },

  sequenceProgressFill: {
    height: 2,
    backgroundColor: COLORS.silver,
  },

  stopProgressFill: {
    backgroundColor: COLORS.danger,
  },

  // Section Headers
  sectionHeader: {
    flexDirection: 'row',
    justifyContent: 'space-between',
    alignItems: 'flex-end',
    marginTop: 33,
    marginBottom: 15,
  },

  sectionEyebrow: {
    color: COLORS.silver,
    fontSize: 9,
    fontWeight: '800',
    letterSpacing: 1.6,
    marginBottom: 7,
  },

  sectionTitle: {
    color: COLORS.lightSilver,
    fontSize: 19,
    fontWeight: '800',
    letterSpacing: -0.3,
  },

  viewAll: {
    color: COLORS.silver,
    fontSize: 9,
    fontWeight: '800',
    letterSpacing: 0.8,
    marginBottom: 3,
  },

  // Stats
  statsRow: {
    flexDirection: 'row',
    gap: 12,
  },

  statCard: {
    flex: 1,
    backgroundColor: COLORS.card,
    borderRadius: 18,
    padding: 17,
    borderWidth: 1,
    borderColor: COLORS.border,
  },

  statTop: {
    flexDirection: 'row',
    justifyContent: 'space-between',
    alignItems: 'center',
    marginBottom: 17,
  },

  statIconBox: {
    width: 34,
    height: 34,
    borderRadius: 10,
    backgroundColor: COLORS.cardLight,
    justifyContent: 'center',
    alignItems: 'center',
  },

  statIcon: {
    color: COLORS.silver,
    fontSize: 21,
    fontWeight: '700',
  },

  statIndicator: {
    width: 7,
    height: 7,
    borderRadius: 4,
    backgroundColor: COLORS.silver,
  },

  lightIndicator: {
    backgroundColor: COLORS.lightSilver,
  },

  statValue: {
    color: COLORS.lightSilver,
    fontSize: 27,
    fontWeight: '800',
  },

  statUnit: {
    color: COLORS.silver,
    fontSize: 15,
  },

  statLabel: {
    color: COLORS.muted,
    fontSize: 9,
    fontWeight: '800',
    letterSpacing: 1,
    marginTop: 8,
  },

  // Recent Ride
  recentRideCard: {
    backgroundColor: COLORS.card,
    borderRadius: 18,
    padding: 18,
    borderWidth: 1,
    borderColor: COLORS.border,
  },

  recentRideDate: {
    color: COLORS.muted,
    fontSize: 11,
    marginBottom: 18,
  },

  recentRideStats: {
    flexDirection: 'row',
    gap: 45,
  },

  recentRideValue: {
    color: COLORS.lightSilver,
    fontSize: 23,
    fontWeight: '800',
  },

  recentRideLabel: {
    color: COLORS.muted,
    fontSize: 9,
    fontWeight: '800',
    letterSpacing: 1,
    marginTop: 7,
  },

  recentRideEmpty: {
    color: COLORS.muted,
    fontSize: 12,
    lineHeight: 19,
  },

  // Feature Cards
  featureCard: {
    flexDirection: 'row',
    alignItems: 'center',
    backgroundColor: COLORS.card,
    borderRadius: 17,
    padding: 14,
    marginBottom: 11,
    borderWidth: 1,
    borderColor: COLORS.border,
  },

  featureIconBox: {
    width: 45,
    height: 45,
    borderRadius: 13,
    backgroundColor: COLORS.cardLight,
    justifyContent: 'center',
    alignItems: 'center',
    marginRight: 13,
  },

  featureIcon: {
    color: COLORS.silver,
    fontSize: 25,
  },

  featureContent: {
    flex: 1,
  },

  featureTitle: {
    color: COLORS.lightSilver,
    fontSize: 13,
    fontWeight: '700',
  },

  featureDescription: {
    color: COLORS.muted,
    fontSize: 10,
    lineHeight: 16,
    marginTop: 5,
  },

  featureArrow: {
    color: COLORS.silver,
    fontSize: 25,
    marginLeft: 8,
  },

  // Footer
  footer: {
    alignItems: 'center',
    marginTop: 30,
  },

  footerLine: {
    height: 1,
    width: 45,
    backgroundColor: COLORS.border,
    marginBottom: 16,
  },

  footerText: {
    color: COLORS.lightSilver,
    fontSize: 9,
    fontWeight: '800',
    letterSpacing: 2,
  },

  footerSubtext: {
    color: COLORS.muted,
    fontSize: 8,
    letterSpacing: 1.5,
    marginTop: 7,
  },
});