
import { useEffect, useMemo, useState } from 'react';
import {
  ActivityIndicator,
  Pressable,
  ScrollView,
  StatusBar,
  StyleSheet,
  Text,
  View,
} from 'react-native';
import { useLocalSearchParams, useRouter } from 'expo-router';
import { WebView } from 'react-native-webview';

import {
  getRideById,
  getRideLocations,
  getRideSpeedAnalytics,
} from '../../services/rideDatabase';
import type { RideSpeedAnalytics } from '../../services/rideCalculations';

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

type Ride = {
  id: number;
  started_at: string;
  ended_at: string | null;
  total_distance_meters: number;
  duration_seconds: number;
  status: string;
};

type LocationPoint = {
  latitude: number;
  longitude: number;
};

function formatDistance(meters: number) {
  if (meters >= 1000) {
    return `${(meters / 1000).toFixed(2)} km`;
  }
  return `${Math.round(meters)} m`;
}

function formatDuration(seconds: number) {
  const hours = Math.floor(seconds / 3600);
  const minutes = Math.floor((seconds % 3600) / 60);
  const remainingSeconds = seconds % 60;

  if (hours > 0) return `${hours}h ${minutes}m`;
  if (minutes > 0) return `${minutes}m ${remainingSeconds}s`;
  return `${remainingSeconds}s`;
}

function formatDate(date: string) {
  return new Date(date).toLocaleDateString('en-IN', {
    day: 'numeric',
    month: 'long',
    year: 'numeric',
  });
}

function formatTime(date: string) {
  return new Date(date).toLocaleTimeString('en-IN', {
    hour: '2-digit',
    minute: '2-digit',
  });
}

export default function RideDetailsScreen() {
  const router = useRouter();
  const { id } = useLocalSearchParams<{ id: string }>();

  const [ride, setRide] = useState<Ride | null>(null);
  const [locations, setLocations] = useState<LocationPoint[]>([]);
  const [speedAnalytics, setSpeedAnalytics] =
    useState<RideSpeedAnalytics | null>(null);
  const [loading, setLoading] = useState(true);
  const [error, setError] = useState('');

  useEffect(() => {
    let active = true;

    async function loadRide() {
      try {
        const rideId = Number(id);

        if (!Number.isInteger(rideId) || rideId <= 0) {
          throw new Error('Invalid ride ID.');
        }

        const [rideData, locationData, speedData] = await Promise.all([
          getRideById(rideId),
          getRideLocations(rideId),
          getRideSpeedAnalytics(rideId),
        ]);

        if (!rideData) {
          throw new Error('Ride not found.');
        }

        if (active) {
          setRide(rideData as Ride);
          setLocations(locationData);
          setSpeedAnalytics(speedData);
        }
      } catch (err) {
        if (active) {
          setError(
            err instanceof Error
              ? err.message
              : 'Could not load ride details.'
          );
        }
      } finally {
        if (active) setLoading(false);
      }
    }

    loadRide();

    return () => {
      active = false;
    };
  }, [id]);

  const mapHtml = useMemo(() => {
    const points = JSON.stringify(
      locations.map(point => [
        point.latitude,
        point.longitude,
      ])
    );

    return `
      <!DOCTYPE html>
      <html>
      <head>
        <meta name="viewport" content="width=device-width, initial-scale=1.0">
        <link
          rel="stylesheet"
          href="https://unpkg.com/leaflet@1.9.4/dist/leaflet.css"
        />
        <style>
          * { margin: 0; padding: 0; }
          html, body, #map { height: 100%; width: 100%; background: #213843; }
          .leaflet-container { background: #213843; }
          .leaflet-control-attribution {
            background: rgba(33,56,67,0.85) !important;
            color: #F6DAC0 !important;
          }
          .leaflet-control-attribution a { color: #74B3A8 !important; }
          .marker {
            width: 13px;
            height: 13px;
            border-radius: 50%;
            border: 3px solid white;
          }
          .start { background: #74B3A8; }
          .end { background: #FEAF76; }
        </style>
      </head>
      <body>
        <div id="map"></div>

        <script src="https://unpkg.com/leaflet@1.9.4/dist/leaflet.js"></script>

        <script>
          const points = ${points};

          const map = L.map('map', {
            zoomControl: true
          });

          L.tileLayer(
            'https://tile.openstreetmap.org/{z}/{x}/{y}.png',
            {
              maxZoom: 19,
              attribution: '&copy; OpenStreetMap contributors'
            }
          ).addTo(map);

          if (points.length > 0) {
            const route = L.polyline(points, {
              color: '#74B3A8',
              weight: 5,
              opacity: 0.95
            }).addTo(map);

            const startIcon = L.divIcon({
              className: '',
              html: '<div class="marker start"></div>',
              iconSize: [19, 19],
              iconAnchor: [9, 9]
            });

            const endIcon = L.divIcon({
              className: '',
              html: '<div class="marker end"></div>',
              iconSize: [19, 19],
              iconAnchor: [9, 9]
            });

            L.marker(points[0], { icon: startIcon })
              .addTo(map)
              .bindPopup('Ride started');

            if (points.length > 1) {
              L.marker(points[points.length - 1], {
                icon: endIcon
              })
                .addTo(map)
                .bindPopup('Ride ended');
            }

            map.fitBounds(route.getBounds(), {
              padding: [35, 35],
              maxZoom: 16
            });
          } else {
            map.setView([20.5937, 78.9629], 4);
          }
        </script>
      </body>
      </html>
    `;
  }, [locations]);

  if (loading) {
    return (
      <View style={styles.center}>
        <ActivityIndicator size="large" color={COLORS.seafoam} />
        <Text style={styles.loadingText}>Loading ride details...</Text>
      </View>
    );
  }

  if (error || !ride) {
    return (
      <View style={styles.center}>
        <Text style={styles.errorText}>
          {error || 'Ride not found.'}
        </Text>
        <Pressable onPress={() => router.back()}>
          <Text style={styles.backText}>Go back</Text>
        </Pressable>
      </View>
    );
  }

  return (
    <View style={styles.container}>
      <StatusBar barStyle="light-content" />

      <ScrollView
        contentContainerStyle={styles.content}
        showsVerticalScrollIndicator={false}
      >
        <Pressable
          style={styles.backButton}
          onPress={() => router.back()}
        >
          <Text style={styles.backArrow}>‹</Text>
          <Text style={styles.backLabel}>RIDE HISTORY</Text>
        </Pressable>

        <View style={styles.heading}>
          <Text style={styles.eyebrow}>YOUR JOURNEY</Text>
          <Text style={styles.title}>Ride #{ride.id}</Text>
          <Text style={styles.date}>
            {formatDate(ride.started_at)}
          </Text>
        </View>

        <View style={styles.mapHeader}>
          <Text style={styles.sectionTitle}>Your route</Text>
          <Text style={styles.pointCount}>
            {locations.length} GPS POINTS
          </Text>
        </View>

        <View style={styles.mapContainer}>
          {locations.length > 0 ? (
            <WebView
              source={{ html: mapHtml }}
              style={styles.map}
              originWhitelist={['*']}
              javaScriptEnabled
              domStorageEnabled
              scrollEnabled={false}
            />
          ) : (
            <View style={styles.noMap}>
              <Text style={styles.noMapTitle}>Route unavailable</Text>
              <Text style={styles.noMapText}>
                No GPS coordinates were recorded for this ride.
              </Text>
            </View>
          )}
        </View>

        <View style={styles.statsGrid}>
          <View style={styles.statCard}>
            <Text style={styles.statLabel}>DISTANCE</Text>
            <Text style={styles.statValue}>
              {formatDistance(ride.total_distance_meters)}
            </Text>
          </View>

          <View style={styles.statCard}>
            <Text style={styles.statLabel}>DURATION</Text>
            <Text style={styles.statValue}>
              {formatDuration(ride.duration_seconds)}
            </Text>
          </View>
        </View>

        <View style={styles.statsGrid}>
          <View style={styles.statCard}>
            <Text style={styles.statLabel}>AVG SPEED (THIS RIDE)</Text>
            <Text
              style={[
                styles.statValue,
                speedAnalytics?.averageSpeedKmh == null &&
                  styles.statValueMuted,
              ]}
            >
              {speedAnalytics?.averageSpeedKmh != null
                ? `${speedAnalytics.averageSpeedKmh.toFixed(1)} km/h`
                : '--'}
            </Text>
            <Text style={styles.statHint}>
              {speedAnalytics?.averageSpeedKmh != null
                ? `Moving avg · ${speedAnalytics.movingSampleCount} GPS samples`
                : 'Not available'}
            </Text>
          </View>

          <View style={styles.statCard}>
            <Text style={styles.statLabel}>TOP SPEED (THIS RIDE)</Text>
            <Text
              style={[
                styles.statValue,
                speedAnalytics?.topSpeedKmh == null && styles.statValueMuted,
              ]}
            >
              {speedAnalytics?.topSpeedKmh != null
                ? `${speedAnalytics.topSpeedKmh.toFixed(1)} km/h`
                : '--'}
            </Text>
            <Text style={styles.statHint}>
              {speedAnalytics?.topSpeedKmh != null
                ? 'Highest valid GPS reading'
                : 'Not available'}
            </Text>
          </View>
        </View>

        <View style={styles.infoCard}>
          <Text style={styles.sectionTitle}>Ride information</Text>

          <View style={styles.infoRow}>
            <Text style={styles.infoLabel}>Started</Text>
            <Text style={styles.infoValue}>
              {formatTime(ride.started_at)}
            </Text>
          </View>

          <View style={styles.infoDivider} />

          <View style={styles.infoRow}>
            <Text style={styles.infoLabel}>Ended</Text>
            <Text style={styles.infoValue}>
              {ride.ended_at
                ? formatTime(ride.ended_at)
                : 'Not available'}
            </Text>
          </View>

          <View style={styles.infoDivider} />

          <View style={styles.infoRow}>
            <Text style={styles.infoLabel}>GPS recordings</Text>
            <Text style={styles.infoValue}>
              {locations.length}
            </Text>
          </View>

          <View style={styles.infoDivider} />

          <View style={styles.infoRow}>
            <Text style={styles.infoLabel}>Status</Text>
            <Text style={styles.completedValue}>
              {ride.status.toUpperCase()}
            </Text>
          </View>
        </View>

        <Text style={styles.footer}>WAYVORA · RIDE SMARTER</Text>
      </ScrollView>
    </View>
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
  center: {
    flex: 1,
    backgroundColor: COLORS.background,
    justifyContent: 'center',
    alignItems: 'center',
    padding: 25,
  },
  loadingText: {
    color: COLORS.muted,
    marginTop: 14,
  },
  errorText: {
    color: COLORS.peach,
    fontSize: 16,
    textAlign: 'center',
  },
  backButton: {
    flexDirection: 'row',
    alignItems: 'center',
    marginBottom: 30,
  },
  backArrow: {
    color: COLORS.cream,
    fontSize: 32,
    marginRight: 10,
  },
  backLabel: {
    color: COLORS.seafoam,
    fontSize: 10,
    fontWeight: '700',
    letterSpacing: 1.5,
  },
  heading: {
    marginBottom: 28,
  },
  eyebrow: {
    color: COLORS.seafoam,
    fontSize: 10,
    fontWeight: '700',
    letterSpacing: 1.5,
  },
  title: {
    color: COLORS.cream,
    fontSize: 32,
    fontWeight: '800',
    marginTop: 8,
  },
  date: {
    color: COLORS.muted,
    fontSize: 13,
    marginTop: 7,
  },
  mapHeader: {
    flexDirection: 'row',
    justifyContent: 'space-between',
    alignItems: 'center',
    marginBottom: 13,
  },
  sectionTitle: {
    color: COLORS.cream,
    fontSize: 17,
    fontWeight: '700',
  },
  pointCount: {
    color: COLORS.seafoam,
    fontSize: 9,
    fontWeight: '700',
    letterSpacing: 0.8,
  },
  mapContainer: {
    height: 270,
    borderRadius: 18,
    overflow: 'hidden',
    backgroundColor: COLORS.card,
    borderWidth: 1,
    borderColor: COLORS.border,
    marginBottom: 16,
  },
  map: {
    flex: 1,
    backgroundColor: COLORS.background,
  },
  noMap: {
    flex: 1,
    alignItems: 'center',
    justifyContent: 'center',
    padding: 20,
  },
  noMapTitle: {
    color: COLORS.cream,
    fontSize: 17,
    fontWeight: '700',
  },
  noMapText: {
    color: COLORS.muted,
    textAlign: 'center',
    fontSize: 12,
    marginTop: 8,
  },
  statsGrid: {
    flexDirection: 'row',
    gap: 12,
    marginBottom: 16,
  },
  statCard: {
    flex: 1,
    backgroundColor: COLORS.card,
    borderRadius: 16,
    borderWidth: 1,
    borderColor: COLORS.border,
    padding: 18,
  },
  statLabel: {
    color: COLORS.muted,
    fontSize: 9,
    fontWeight: '700',
    letterSpacing: 1,
  },
  statValue: {
    color: COLORS.cream,
    fontSize: 22,
    fontWeight: '800',
    marginTop: 12,
  },
  statValueMuted: {
    color: COLORS.muted,
  },
  statHint: {
    color: COLORS.muted,
    fontSize: 10,
    marginTop: 6,
  },
  infoCard: {
    backgroundColor: COLORS.card,
    borderRadius: 18,
    padding: 19,
    borderWidth: 1,
    borderColor: COLORS.border,
  },
  infoRow: {
    flexDirection: 'row',
    justifyContent: 'space-between',
    alignItems: 'center',
    paddingVertical: 15,
  },
  infoLabel: {
    color: COLORS.muted,
    fontSize: 12,
  },
  infoValue: {
    color: COLORS.cream,
    fontSize: 12,
    fontWeight: '600',
  },
  completedValue: {
    color: COLORS.seafoam,
    fontSize: 11,
    fontWeight: '700',
  },
  infoDivider: {
    height: 1,
    backgroundColor: COLORS.border,
  },
  backText: {
    color: COLORS.seafoam,
    marginTop: 20,
    fontWeight: '700',
  },
  footer: {
    color: COLORS.muted,
    fontSize: 9,
    fontWeight: '600',
    letterSpacing: 2,
    textAlign: 'center',
    marginTop: 30,
  },
});
