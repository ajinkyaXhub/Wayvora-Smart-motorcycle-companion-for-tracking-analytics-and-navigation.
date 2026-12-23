import { useCallback, useEffect, useMemo, useState } from 'react';
import {
  ActivityIndicator,
  Pressable,
  ScrollView,
  StatusBar,
  StyleSheet,
  Text,
  TextInput,
  View,
} from 'react-native';
import { useFocusEffect, useRouter } from 'expo-router';
import { WebView, type WebViewMessageEvent } from 'react-native-webview';

import WayvoraDialog from '../../components/WayvoraDialog';
import { getCurrentLocation } from '../../services/rideTracking';
import {
  deleteRecentRoute,
  getRecentRoutes,
  type RecentRouteRow,
  saveRecentRoute,
} from '../../services/rideDatabase';
import {
  AUNDH_FALLBACK_ORIGIN,
  buildTwoWheelerGoogleMapsUrl,
  fetchRoutePreview,
  formatRouteDistance,
  formatRouteDuration,
  openTwoWheelerNavigation,
  type PlaceSearchResult,
  type RoutePoint,
  type RoutePreview,
  searchPlaces,
  swapRouteEndpoints,
} from '../../services/routePlanner';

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

export default function RoutePlannerScreen() {
  const router = useRouter();

  const [origin, setOrigin] = useState<RoutePoint>(AUNDH_FALLBACK_ORIGIN);
  const [destination, setDestination] = useState<RoutePoint | null>(null);
  const [locating, setLocating] = useState(false);

  const [editingOrigin, setEditingOrigin] = useState(false);
  const [originQuery, setOriginQuery] = useState('');
  const [originResults, setOriginResults] = useState<PlaceSearchResult[]>([]);
  const [searchingOrigin, setSearchingOrigin] = useState(false);

  const [destQuery, setDestQuery] = useState('');
  const [destResults, setDestResults] = useState<PlaceSearchResult[]>([]);
  const [searchingDest, setSearchingDest] = useState(false);

  const [preview, setPreview] = useState<RoutePreview | null>(null);
  const [loadingRoute, setLoadingRoute] = useState(false);
  const [routeError, setRouteError] = useState('');

  const [recentRoutes, setRecentRoutes] = useState<RecentRouteRow[]>([]);
  const [dialogMessage, setDialogMessage] = useState<{
    title: string;
    message: string;
  } | null>(null);

  const loadRecent = useCallback(async () => {
    try {
      const rows = await getRecentRoutes(8);
      setRecentRoutes(rows);
    } catch (err) {
      console.warn('Could not load recent routes:', err);
    }
  }, []);

  const refreshGpsOrigin = useCallback(async () => {
    setLocating(true);
    try {
      const coords = await getCurrentLocation();
      setOrigin({
        name: 'Current GPS location',
        latitude: coords.latitude,
        longitude: coords.longitude,
        source: 'gps',
      });
    } catch {
      // Clearly retain Aundh, Pune fallback when GPS/permission is unavailable.
      setOrigin((prev) =>
        prev.source === 'search' || prev.source === 'recent'
          ? prev
          : AUNDH_FALLBACK_ORIGIN
      );
    } finally {
      setLocating(false);
    }
  }, []);

  useFocusEffect(
    useCallback(() => {
      loadRecent();
    }, [loadRecent])
  );

  useEffect(() => {
    refreshGpsOrigin();
  }, [refreshGpsOrigin]);

  const calculateRoute = useCallback(
    async (from: RoutePoint, to: RoutePoint, persist = true) => {
      setLoadingRoute(true);
      setRouteError('');
      setPreview(null);

      try {
        const result = await fetchRoutePreview(from, to);
        setPreview(result);
        if (persist) {
          await saveRecentRoute({
            origin_name: from.name,
            origin_lat: from.latitude,
            origin_lng: from.longitude,
            destination_name: to.name,
            destination_lat: to.latitude,
            destination_lng: to.longitude,
            distance_meters: result.distanceMeters,
            duration_seconds: result.durationSeconds,
          });
          loadRecent();
        }
      } catch (err) {
        setRouteError(
          err instanceof Error
            ? err.message
            : 'Unable to calculate route preview.'
        );
      } finally {
        setLoadingRoute(false);
      }
    },
    [loadRecent]
  );

  const handleSearchDestination = async () => {
    setSearchingDest(true);
    setRouteError('');
    try {
      const results = await searchPlaces(destQuery);
      setDestResults(results);
      if (results.length === 0) {
        setRouteError('No matching places found. Try a broader query or lat,lng.');
      }
    } catch (err) {
      setRouteError(
        err instanceof Error ? err.message : 'Destination search failed.'
      );
    } finally {
      setSearchingDest(false);
    }
  };

  const handleSearchOrigin = async () => {
    setSearchingOrigin(true);
    setRouteError('');
    try {
      const results = await searchPlaces(originQuery);
      setOriginResults(results);
      if (results.length === 0) {
        setRouteError('No matching starting locations found.');
      }
    } catch (err) {
      setRouteError(
        err instanceof Error ? err.message : 'Starting location search failed.'
      );
    } finally {
      setSearchingOrigin(false);
    }
  };

  const selectDestination = (place: PlaceSearchResult) => {
    const nextDest: RoutePoint = {
      name: place.name,
      latitude: place.latitude,
      longitude: place.longitude,
      source: 'search',
    };
    setDestination(nextDest);
    setDestQuery(place.name);
    setDestResults([]);
    calculateRoute(origin, nextDest);
  };

  const selectOrigin = (place: PlaceSearchResult) => {
    const nextOrigin: RoutePoint = {
      name: place.name,
      latitude: place.latitude,
      longitude: place.longitude,
      source: 'search',
    };
    setOrigin(nextOrigin);
    setOriginResults([]);
    setOriginQuery('');
    setEditingOrigin(false);
    if (destination) {
      calculateRoute(nextOrigin, destination);
    }
  };

  const handleSwap = () => {
    if (!destination) return;
    const swapped = swapRouteEndpoints(origin, destination);
    setOrigin(swapped.origin);
    setDestination(swapped.destination);
    setDestQuery(swapped.destination?.name ?? '');
    if (swapped.destination) {
      calculateRoute(swapped.origin, swapped.destination);
    }
  };

  const handleClear = () => {
    setDestination(null);
    setDestQuery('');
    setDestResults([]);
    setPreview(null);
    setRouteError('');
  };

  const handleStartNavigation = async () => {
    if (!destination) {
      setDialogMessage({
        title: 'Select a destination',
        message: 'Search for a destination or tap on the map first.',
      });
      return;
    }
    const url = buildTwoWheelerGoogleMapsUrl(origin, destination);
    const result = await openTwoWheelerNavigation(url);
    if (!result.ok) {
      setDialogMessage({
        title: 'Navigation unavailable',
        message: result.error,
      });
    }
  };

  const handleMapMessage = (event: WebViewMessageEvent) => {
    try {
      const payload = JSON.parse(event.nativeEvent.data) as {
        type?: string;
        lat?: number;
        lng?: number;
      };
      if (
        payload.type === 'setDestination' &&
        typeof payload.lat === 'number' &&
        typeof payload.lng === 'number'
      ) {
        const mapDest: RoutePoint = {
          name: `${payload.lat.toFixed(4)}, ${payload.lng.toFixed(4)}`,
          latitude: payload.lat,
          longitude: payload.lng,
          source: 'map',
        };
        setDestination(mapDest);
        setDestQuery(mapDest.name);
        setDestResults([]);
        calculateRoute(origin, mapDest);
      }
    } catch {
      // Ignore malformed WebView messages
    }
  };

  const mapHtml = useMemo(() => {
    const payload = JSON.stringify({
      origin,
      destination,
      polyline: preview?.polyline ?? [],
    }).replace(/</g, '\\u003c');

    return `
      <!DOCTYPE html>
      <html>
      <head>
        <meta name="viewport" content="width=device-width, initial-scale=1.0, maximum-scale=1.0">
        <link rel="stylesheet" href="https://unpkg.com/leaflet@1.9.4/dist/leaflet.css" />
        <style>
          * { margin: 0; padding: 0; box-sizing: border-box; }
          html, body, #map { height: 100%; width: 100%; background: #1C1B1A; }
          .leaflet-tile { filter: invert(100%) hue-rotate(180deg) brightness(88%) contrast(88%); }
          .leaflet-control-zoom a { background: #292725 !important; color: #D6D0C8 !important; border-color: #44413E !important; }
          .leaflet-control-attribution { background: rgba(10,10,10,0.85) !important; color: #96918B !important; }
          .leaflet-control-attribution a { color: #D6D0C8 !important; }
          .dot-start { width: 14px; height: 14px; border-radius: 50%; background: #E5DED4; border: 3px solid #96918B; }
          .dot-dest { width: 14px; height: 14px; border-radius: 4px; background: #D6D0C8; border: 2px solid #0A0A0A; }
        </style>
      </head>
      <body>
        <div id="map"></div>
        <script src="https://unpkg.com/leaflet@1.9.4/dist/leaflet.js"></script>
        <script>
          const data = ${payload};
          const map = L.map('map', { zoomControl: true });
          L.tileLayer('https://tile.openstreetmap.org/{z}/{x}/{y}.png', {
            maxZoom: 19,
            attribution: '&copy; OpenStreetMap'
          }).addTo(map);

          const bounds = [];
          if (data.origin) {
            const p = [data.origin.latitude, data.origin.longitude];
            L.marker(p, {
              icon: L.divIcon({ className: '', html: '<div class="dot-start"></div>', iconSize: [14,14], iconAnchor: [7,7] })
            }).addTo(map).bindPopup('Start');
            bounds.push(p);
          }
          if (data.destination) {
            const p = [data.destination.latitude, data.destination.longitude];
            L.marker(p, {
              icon: L.divIcon({ className: '', html: '<div class="dot-dest"></div>', iconSize: [14,14], iconAnchor: [7,7] })
            }).addTo(map).bindPopup('Destination');
            bounds.push(p);
          }
          if (data.polyline && data.polyline.length > 1) {
            const line = L.polyline(data.polyline, { color: '#D6D0C8', weight: 4, opacity: 0.92 }).addTo(map);
            map.fitBounds(line.getBounds(), { padding: [32, 32] });
          } else if (bounds.length > 1) {
            map.fitBounds(bounds, { padding: [35, 35] });
          } else if (bounds.length === 1) {
            map.setView(bounds[0], 13);
          } else {
            map.setView([18.5579, 73.8154], 12);
          }

          map.on('click', function(e) {
            if (window.ReactNativeWebView) {
              window.ReactNativeWebView.postMessage(JSON.stringify({
                type: 'setDestination',
                lat: e.latlng.lat,
                lng: e.latlng.lng
              }));
            }
          });
        </script>
      </body>
      </html>
    `;
  }, [origin, destination, preview]);

  const originBadgeLabel =
    origin.source === 'gps'
      ? 'LIVE GPS'
      : origin.source === 'fallback'
        ? 'DEFAULT FALLBACK'
        : 'MANUAL';

  return (
    <View style={styles.screen}>
      <StatusBar barStyle="light-content" />

      <ScrollView
        style={styles.container}
        contentContainerStyle={styles.content}
        keyboardShouldPersistTaps="handled"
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
            <Text style={styles.chipBadgeText}>TWO-WHEELER MODE</Text>
          </View>
        </View>

        <View style={styles.headingBlock}>
          <Text style={styles.eyebrow}>SMART ROUTE PLANNING</Text>
          <Text style={styles.heading}>Plan your ride</Text>
          <Text style={styles.description}>
            Choose any destination, preview the route on the map, and launch
            motorcycle navigation in Google Maps.
          </Text>
        </View>

        {/* Starting location */}
        <View style={styles.card}>
          <View style={styles.cardTopRow}>
            <Text style={styles.cardLabel}>STARTING LOCATION</Text>
            <View style={styles.statusChip}>
              <Text style={styles.statusChipText}>{originBadgeLabel}</Text>
            </View>
          </View>

          <Text style={styles.pointName}>{origin.name}</Text>
          <Text style={styles.pointCoords}>
            {origin.latitude.toFixed(4)}, {origin.longitude.toFixed(4)}
          </Text>

          <View style={styles.inlineActions}>
            <Pressable
              onPress={refreshGpsOrigin}
              disabled={locating}
              style={styles.smallBtn}
            >
              {locating ? (
                <ActivityIndicator size="small" color={COLORS.accent} />
              ) : (
                <Text style={styles.smallBtnText}>Use GPS</Text>
              )}
            </Pressable>
            <Pressable
              onPress={() => setEditingOrigin((prev) => !prev)}
              style={styles.smallBtn}
            >
              <Text style={styles.smallBtnText}>
                {editingOrigin ? 'Close' : 'Change start'}
              </Text>
            </Pressable>
          </View>

          {editingOrigin ? (
            <View style={styles.searchSection}>
              <View style={styles.searchRow}>
                <TextInput
                  style={styles.searchInput}
                  value={originQuery}
                  onChangeText={setOriginQuery}
                  placeholder="Search start or paste lat,lng"
                  placeholderTextColor={COLORS.muted}
                  returnKeyType="search"
                  onSubmitEditing={handleSearchOrigin}
                />
                <Pressable
                  onPress={handleSearchOrigin}
                  disabled={searchingOrigin}
                  style={styles.searchBtn}
                >
                  {searchingOrigin ? (
                    <ActivityIndicator size="small" color={COLORS.background} />
                  ) : (
                    <Text style={styles.searchBtnText}>Find</Text>
                  )}
                </Pressable>
              </View>

              {originResults.map((res) => (
                <Pressable
                  key={res.id}
                  onPress={() => selectOrigin(res)}
                  style={styles.resultRow}
                >
                  <Text style={styles.resultName}>{res.name}</Text>
                  <Text style={styles.resultSub} numberOfLines={1}>
                    {res.displayName}
                  </Text>
                </Pressable>
              ))}
            </View>
          ) : null}
        </View>

        {/* Destination search */}
        <View style={[styles.card, { marginTop: 12 }]}>
          <Text style={styles.cardLabel}>DESTINATION</Text>
          <View style={[styles.searchRow, { marginTop: 8 }]}>
            <TextInput
              style={styles.searchInput}
              value={destQuery}
              onChangeText={setDestQuery}
              placeholder="Search place, address, or lat,lng"
              placeholderTextColor={COLORS.muted}
              returnKeyType="search"
              onSubmitEditing={handleSearchDestination}
            />
            <Pressable
              onPress={handleSearchDestination}
              disabled={searchingDest}
              style={styles.searchBtn}
            >
              {searchingDest ? (
                <ActivityIndicator size="small" color={COLORS.background} />
              ) : (
                <Text style={styles.searchBtnText}>Search</Text>
              )}
            </Pressable>
          </View>

          {destResults.map((res) => (
            <Pressable
              key={res.id}
              onPress={() => selectDestination(res)}
              style={styles.resultRow}
            >
              <Text style={styles.resultName}>{res.name}</Text>
              <Text style={styles.resultSub} numberOfLines={1}>
                {res.displayName}
              </Text>
            </Pressable>
          ))}

          {destination ? (
            <Text style={styles.selectedDestHint}>
              Selected: {destination.name} ({destination.latitude.toFixed(4)},{' '}
              {destination.longitude.toFixed(4)})
            </Text>
          ) : (
            <Text style={styles.selectedDestHint}>
              Search above or tap anywhere on the map below to set a destination.
            </Text>
          )}
        </View>

        {routeError ? (
          <View style={styles.errorBanner}>
            <Text style={styles.errorText}>{routeError}</Text>
          </View>
        ) : null}

        {/* Interactive Map Preview */}
        <View style={styles.mapContainer}>
          <WebView
            key={`${origin.latitude}-${origin.longitude}-${destination?.latitude ?? 'none'}-${destination?.longitude ?? 'none'}-${preview?.polyline.length ?? 0}`}
            source={{ html: mapHtml }}
            style={styles.map}
            originWhitelist={['*']}
            javaScriptEnabled
            domStorageEnabled
            scrollEnabled={false}
            nestedScrollEnabled
            onMessage={handleMapMessage}
          />
        </View>

        {/* Route Preview Summary */}
        <View style={styles.card}>
          <View style={styles.previewStats}>
            <View style={styles.previewStat}>
              <Text style={styles.cardLabel}>DISTANCE (EST.)</Text>
              <Text style={styles.previewValue}>
                {loadingRoute
                  ? '...'
                  : preview
                    ? formatRouteDistance(preview.distanceMeters)
                    : '--'}
              </Text>
            </View>
            <View style={styles.previewDivider} />
            <View style={styles.previewStat}>
              <Text style={styles.cardLabel}>DURATION (EST.)</Text>
              <Text style={styles.previewValue}>
                {loadingRoute
                  ? '...'
                  : preview
                    ? formatRouteDuration(preview.durationSeconds)
                    : '--'}
              </Text>
            </View>
          </View>

          <Text style={styles.providerNote}>
            {preview
              ? preview.providerLabel
              : 'Select a destination to fetch a road route preview from OSRM.'}
          </Text>

          <Pressable
            onPress={handleStartNavigation}
            disabled={!destination}
            style={({ pressed }) => [
              styles.primaryButton,
              !destination && styles.buttonDisabled,
              pressed && styles.pressed,
            ]}
          >
            <Text style={styles.primaryButtonText}>
              Start Navigation in Google Maps ↗
            </Text>
          </Pressable>

          <View style={styles.routeActionRow}>
            <Pressable
              onPress={handleSwap}
              disabled={!destination}
              style={[styles.smallBtn, !destination && styles.buttonDisabled]}
            >
              <Text style={styles.smallBtnText}>⇅ Swap</Text>
            </Pressable>
            <Pressable
              onPress={() => destination && calculateRoute(origin, destination)}
              disabled={!destination || loadingRoute}
              style={[
                styles.smallBtn,
                (!destination || loadingRoute) && styles.buttonDisabled,
              ]}
            >
              <Text style={styles.smallBtnText}>↻ Recalculate</Text>
            </Pressable>
            <Pressable
              onPress={handleClear}
              disabled={!destination && !destQuery}
              style={[
                styles.smallBtn,
                !destination && !destQuery && styles.buttonDisabled,
              ]}
            >
              <Text style={styles.smallBtnText}>Clear</Text>
            </Pressable>
          </View>

          <Text style={styles.safetyNote}>
            Google Maps launches with two-wheeler mode (supported in India).
            Always verify road restrictions and prohibited expressways before
            departing.
          </Text>
        </View>

        {/* Recent Routes */}
        <View style={styles.sectionHeader}>
          <Text style={styles.sectionTitle}>Recent routes</Text>
          <Text style={styles.sectionSub}>SAVED LOCALLY</Text>
        </View>

        {recentRoutes.length === 0 ? (
          <View style={styles.emptyCard}>
            <Text style={styles.emptyBody}>
              Planned routes appear here automatically for quick reuse.
            </Text>
          </View>
        ) : (
          <View style={styles.recentList}>
            {recentRoutes.map((row) => (
              <View key={row.id} style={styles.recentCard}>
                <Pressable
                  style={styles.recentInfo}
                  onPress={() => {
                    const nextOrigin: RoutePoint = {
                      name: row.origin_name,
                      latitude: row.origin_lat,
                      longitude: row.origin_lng,
                      source: 'recent',
                    };
                    const nextDest: RoutePoint = {
                      name: row.destination_name,
                      latitude: row.destination_lat,
                      longitude: row.destination_lng,
                      source: 'recent',
                    };
                    setOrigin(nextOrigin);
                    setDestination(nextDest);
                    setDestQuery(nextDest.name);
                    calculateRoute(nextOrigin, nextDest, false);
                  }}
                >
                  <Text style={styles.recentTitle} numberOfLines={1}>
                    {row.origin_name} → {row.destination_name}
                  </Text>
                  <Text style={styles.recentMeta}>
                    {row.distance_meters !== null
                      ? formatRouteDistance(row.distance_meters)
                      : '--'}
                    {' · '}
                    {row.duration_seconds !== null
                      ? formatRouteDuration(row.duration_seconds)
                      : '--'}
                  </Text>
                </Pressable>
                <Pressable
                  onPress={async () => {
                    await deleteRecentRoute(row.id);
                    loadRecent();
                  }}
                  style={styles.recentDelete}
                >
                  <Text style={styles.recentDeleteText}>×</Text>
                </Pressable>
              </View>
            ))}
          </View>
        )}

        <Text style={styles.footer}>
          WAYVORA · OSM / OSRM PREVIEW + GOOGLE MAPS
        </Text>
      </ScrollView>

      <WayvoraDialog
        visible={dialogMessage !== null}
        title={dialogMessage?.title ?? ''}
        message={dialogMessage?.message ?? ''}
        variant="error"
        onClose={() => setDialogMessage(null)}
      />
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
  headingBlock: { marginBottom: 20 },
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
  card: {
    backgroundColor: COLORS.card,
    borderWidth: 1,
    borderColor: COLORS.border,
    borderRadius: 16,
    padding: 15,
  },
  cardTopRow: {
    flexDirection: 'row',
    justifyContent: 'space-between',
    alignItems: 'center',
  },
  cardLabel: {
    color: COLORS.muted,
    fontSize: 8,
    fontWeight: '800',
    letterSpacing: 1.2,
  },
  statusChip: {
    backgroundColor: COLORS.cardLight,
    borderRadius: 6,
    paddingHorizontal: 8,
    paddingVertical: 4,
  },
  statusChipText: {
    color: COLORS.accent,
    fontSize: 7,
    fontWeight: '800',
    letterSpacing: 1,
  },
  pointName: { color: COLORS.text, fontSize: 14, fontWeight: '800', marginTop: 8 },
  pointCoords: { color: COLORS.muted, fontSize: 10, marginTop: 3 },
  inlineActions: { flexDirection: 'row', gap: 8, marginTop: 12 },
  smallBtn: {
    flex: 1,
    backgroundColor: COLORS.cardLight,
    borderWidth: 1,
    borderColor: COLORS.border,
    borderRadius: 9,
    paddingVertical: 9,
    alignItems: 'center',
    justifyContent: 'center',
  },
  smallBtnText: { color: COLORS.accent, fontSize: 10, fontWeight: '800' },
  searchSection: { marginTop: 12 },
  searchRow: { flexDirection: 'row', gap: 8 },
  searchInput: {
    flex: 1,
    backgroundColor: COLORS.cardLight,
    color: COLORS.text,
    borderWidth: 1,
    borderColor: COLORS.border,
    borderRadius: 10,
    paddingHorizontal: 12,
    paddingVertical: 10,
    fontSize: 12,
  },
  searchBtn: {
    backgroundColor: COLORS.accent,
    borderRadius: 10,
    paddingHorizontal: 14,
    alignItems: 'center',
    justifyContent: 'center',
  },
  searchBtnText: { color: COLORS.background, fontSize: 11, fontWeight: '900' },
  resultRow: {
    paddingVertical: 10,
    borderBottomWidth: 1,
    borderBottomColor: COLORS.border,
  },
  resultName: { color: COLORS.text, fontSize: 12, fontWeight: '700' },
  resultSub: { color: COLORS.muted, fontSize: 10, marginTop: 2 },
  selectedDestHint: { color: COLORS.muted, fontSize: 10, marginTop: 9 },
  errorBanner: {
    backgroundColor: COLORS.card,
    borderWidth: 1,
    borderColor: COLORS.danger,
    borderRadius: 12,
    padding: 12,
    marginTop: 12,
  },
  errorText: { color: COLORS.danger, fontSize: 11 },
  mapContainer: {
    height: 260,
    borderRadius: 17,
    overflow: 'hidden',
    borderWidth: 1,
    borderColor: COLORS.border,
    backgroundColor: COLORS.card,
    marginVertical: 14,
  },
  map: { flex: 1, backgroundColor: COLORS.card },
  previewStats: { flexDirection: 'row', alignItems: 'center' },
  previewStat: { flex: 1 },
  previewDivider: {
    width: 1,
    height: 36,
    backgroundColor: COLORS.border,
    marginHorizontal: 14,
  },
  previewValue: { color: COLORS.text, fontSize: 22, fontWeight: '800', marginTop: 6 },
  providerNote: { color: COLORS.muted, fontSize: 10, lineHeight: 15, marginTop: 10 },
  primaryButton: {
    backgroundColor: COLORS.accent,
    borderRadius: 11,
    paddingVertical: 14,
    alignItems: 'center',
    marginTop: 14,
  },
  primaryButtonText: { color: COLORS.background, fontSize: 12, fontWeight: '900' },
  routeActionRow: { flexDirection: 'row', gap: 8, marginTop: 10 },
  safetyNote: {
    color: COLORS.muted,
    fontSize: 10,
    lineHeight: 15,
    marginTop: 12,
  },
  buttonDisabled: { opacity: 0.45 },
  sectionHeader: { marginTop: 24, marginBottom: 12 },
  sectionTitle: { color: COLORS.text, fontSize: 18, fontWeight: '800' },
  sectionSub: {
    color: COLORS.muted,
    fontSize: 8,
    fontWeight: '800',
    letterSpacing: 1.4,
    marginTop: 5,
  },
  emptyCard: {
    backgroundColor: COLORS.card,
    borderWidth: 1,
    borderColor: COLORS.border,
    borderRadius: 15,
    padding: 20,
    alignItems: 'center',
  },
  emptyBody: { color: COLORS.muted, fontSize: 11, textAlign: 'center' },
  recentList: { gap: 9 },
  recentCard: {
    flexDirection: 'row',
    alignItems: 'center',
    backgroundColor: COLORS.card,
    borderWidth: 1,
    borderColor: COLORS.border,
    borderRadius: 13,
    paddingLeft: 14,
    overflow: 'hidden',
  },
  recentInfo: { flex: 1, paddingVertical: 12 },
  recentTitle: { color: COLORS.text, fontSize: 12, fontWeight: '700' },
  recentMeta: { color: COLORS.muted, fontSize: 10, marginTop: 3 },
  recentDelete: { paddingHorizontal: 14, paddingVertical: 14 },
  recentDeleteText: { color: COLORS.muted, fontSize: 18, fontWeight: '700' },
  footer: {
    color: COLORS.muted,
    fontSize: 8,
    fontWeight: '700',
    letterSpacing: 1.6,
    textAlign: 'center',
    marginTop: 28,
  },
  pressed: { opacity: 0.78 },
});
