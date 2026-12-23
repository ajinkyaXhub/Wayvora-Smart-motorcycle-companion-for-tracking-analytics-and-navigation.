
import { useCallback, useMemo, useRef, useState } from 'react';
import {
  ActivityIndicator,
  Linking,
  Pressable,
  ScrollView,
  StyleSheet,
  Text,
  View,
} from 'react-native';
import { useFocusEffect } from 'expo-router';
import { WebView } from 'react-native-webview';

import {
  getNearbyPlaces,
  NearbyCategory,
  NearbyPlace,
} from '../../services/nearbyPlaces';

import { getCurrentLocation } from '../../services/rideTracking';

const COLORS = {
  background: '#0A0A0A',
  card: '#1C1B1A',
  cardLight: '#292725',
  cream: '#D6D0C8',
  silver: '#D6D0C8',
  muted: '#96918B',
  border: '#44413E',
  light: '#E5DED4',
  danger: '#CF6670',
};

type FilterCategory = 'all' | NearbyCategory;

type Coordinates = {
  latitude: number;
  longitude: number;
};

const FILTERS: { label: string; value: FilterCategory }[] = [
  { label: 'All places', value: 'all' },
  { label: 'Fuel', value: 'fuel' },
  { label: 'Food & Cafés', value: 'food' },
  { label: 'Viewpoints', value: 'viewpoint' },
  { label: 'Repairs', value: 'repair' },
];

const CATEGORY_INFO: Record<
  NearbyCategory,
  { label: string; icon: string }
> = {
  fuel: { label: 'Fuel station', icon: '⛽' },
  food: { label: 'Food & café', icon: '☕' },
  viewpoint: { label: 'Scenic viewpoint', icon: '⌖' },
  repair: { label: 'Motorcycle service', icon: '⚙' },
};

function formatDistance(distance: number): string {
  if (distance < 1000) {
    return `${Math.round(distance)} m away`;
  }

  return `${(distance / 1000).toFixed(1)} km away`;
}

export default function ExploreScreen() {
  const [places, setPlaces] = useState<NearbyPlace[]>([]);
  const [currentLocation, setCurrentLocation] =
    useState<Coordinates | null>(null);

  const [selectedFilter, setSelectedFilter] =
    useState<FilterCategory>('all');

  const [loading, setLoading] = useState(true);
  const [error, setError] = useState('');
  const [locationReady, setLocationReady] = useState(false);

  // Prevent overlapping location and nearby-place requests.
  const loadingRequest = useRef(false);

  const loadPlaces = useCallback(async () => {
    if (loadingRequest.current) {
      return;
    }

    loadingRequest.current = true;

    setLoading(true);
    setError('');

    let locationFound = false;

    try {
      // Get current or recently cached GPS location.
      const location = await getCurrentLocation();

      locationFound = true;
      setLocationReady(true);

      setCurrentLocation({
        latitude: location.latitude,
        longitude: location.longitude,
      });

      // Discover nearby places.
      const nearbyPlaces = await getNearbyPlaces(
        location.latitude,
        location.longitude
      );

      setPlaces(nearbyPlaces);
    } catch (err) {
      if (!locationFound) {
        setLocationReady(false);
      }

      setError(
        err instanceof Error
          ? err.message
          : 'Unable to load nearby places.'
      );
    } finally {
      loadingRequest.current = false;
      setLoading(false);
    }
  }, []);

  // Automatically refresh whenever Explore becomes active.
  useFocusEffect(
    useCallback(() => {
      loadPlaces();
    }, [loadPlaces])
  );

  const filteredPlaces = useMemo(() => {
    if (selectedFilter === 'all') {
      return places;
    }

    return places.filter(
      place => place.category === selectedFilter
    );
  }, [places, selectedFilter]);

  const openDirections = async (place: NearbyPlace) => {
    const url =
      `https://www.google.com/maps/dir/?api=1` +
      `&destination=${place.latitude},${place.longitude}` +
      `&travelmode=driving`;

    try {
      await Linking.openURL(url);
    } catch {
      setError('Unable to open directions on this device.');
    }
  };

  const mapHtml = useMemo(() => {
    const mapData = JSON.stringify({
      location: currentLocation,
      places: filteredPlaces.map(place => ({
        id: place.id,
        name: place.name,
        category: place.category,
        latitude: place.latitude,
        longitude: place.longitude,
        distance: formatDistance(place.distance),
      })),
    }).replace(/</g, '\\u003c');

    return `
      <!DOCTYPE html>
      <html>
      <head>
        <meta name="viewport" content="width=device-width, initial-scale=1.0, maximum-scale=1.0">
        <link
          rel="stylesheet"
          href="https://unpkg.com/leaflet@1.9.4/dist/leaflet.css"
        />
        <style>
          * {
            margin: 0;
            padding: 0;
            box-sizing: border-box;
          }

          html, body, #map {
            height: 100%;
            width: 100%;
            background: #1C1B1A;
          }

          .leaflet-container {
            background: #1C1B1A;
            font-family: Arial, sans-serif;
          }

          .leaflet-tile {
            filter: invert(100%) hue-rotate(180deg)
              brightness(88%) contrast(88%);
          }

          .leaflet-control-zoom a {
            background: #292725 !important;
            color: #D6D0C8 !important;
            border-color: #44413E !important;
          }

          .leaflet-control-attribution {
            background: rgba(10,10,10,0.85) !important;
            color: #96918B !important;
          }

          .leaflet-control-attribution a {
            color: #D6D0C8 !important;
          }

          .leaflet-popup-content-wrapper,
          .leaflet-popup-tip {
            background: #1C1B1A;
            color: #D6D0C8;
          }

          .leaflet-popup-content {
            margin: 12px 15px;
            min-width: 125px;
          }

          .popup-name {
            font-size: 13px;
            font-weight: 700;
            margin-bottom: 5px;
          }

          .popup-category {
            color: #A8A29E;
            font-size: 11px;
          }

          .popup-distance {
            color: #D6D0C8;
            font-size: 11px;
            margin-top: 5px;
          }

          .place-marker {
            width: 34px;
            height: 34px;
            border-radius: 12px;
            background: #1C1B1A;
            border: 1.5px solid #D6D0C8;
            display: flex;
            align-items: center;
            justify-content: center;
            font-size: 15px;
            box-shadow: 0 3px 12px rgba(0,0,0,0.55);
          }

          .current-marker {
            width: 19px;
            height: 19px;
            background: #E5DED4;
            border: 4px solid #96918B;
            border-radius: 50%;
            box-shadow: 0 0 0 7px rgba(214,208,200,0.2);
          }

          .map-empty {
            position: absolute;
            z-index: 500;
            bottom: 12px;
            left: 50%;
            transform: translateX(-50%);
            background: rgba(10,10,10,0.92);
            color: #D6D0C8;
            padding: 9px 14px;
            border: 1px solid #44413E;
            border-radius: 10px;
            font-size: 11px;
            white-space: nowrap;
          }
        </style>
      </head>

      <body>
        <div id="map"></div>

        <script src="https://unpkg.com/leaflet@1.9.4/dist/leaflet.js"></script>

        <script>
          const data = ${mapData};

          const categoryInfo = {
            fuel: { label: 'Fuel station', icon: '⛽' },
            food: { label: 'Food & café', icon: '☕' },
            viewpoint: { label: 'Scenic viewpoint', icon: '⌖' },
            repair: { label: 'Motorcycle service', icon: '⚙' }
          };

          function escapeHtml(value) {
            return String(value).replace(/[&<>"']/g, function(char) {
              return {
                '&': '&amp;',
                '<': '&lt;',
                '>': '&gt;',
                '"': '&quot;',
                "'": '&#039;'
              }[char];
            });
          }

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

          const bounds = [];

          if (data.location) {
            const current = [
              data.location.latitude,
              data.location.longitude
            ];

            const currentIcon = L.divIcon({
              className: '',
              html: '<div class="current-marker"></div>',
              iconSize: [19, 19],
              iconAnchor: [9, 9]
            });

            L.marker(current, {
              icon: currentIcon,
              zIndexOffset: 1000
            })
              .addTo(map)
              .bindPopup('Your current location');

            bounds.push(current);
          }

          data.places.forEach(function(place) {
            const category = categoryInfo[place.category];

            if (!category) return;

            const position = [
              place.latitude,
              place.longitude
            ];

            const icon = L.divIcon({
              className: '',
              html:
                '<div class="place-marker">' +
                category.icon +
                '</div>',
              iconSize: [34, 34],
              iconAnchor: [17, 17]
            });

            const popup =
              '<div class="popup-name">' +
              escapeHtml(place.name) +
              '</div>' +
              '<div class="popup-category">' +
              category.label +
              '</div>' +
              '<div class="popup-distance">' +
              escapeHtml(place.distance) +
              '</div>';

            L.marker(position, { icon: icon })
              .addTo(map)
              .bindPopup(popup);

            bounds.push(position);
          });

          if (bounds.length > 1) {
            map.fitBounds(bounds, {
              padding: [35, 35],
              maxZoom: 15
            });
          } else if (bounds.length === 1) {
            map.setView(bounds[0], 14);
          } else {
            map.setView([20.5937, 78.9629], 4);
          }

          if (data.location && data.places.length === 0) {
            const message = document.createElement('div');
            message.className = 'map-empty';
            message.textContent = 'No places in this category';
            document.body.appendChild(message);
          }
        </script>
      </body>
      </html>
    `;
  }, [currentLocation, filteredPlaces]);

  const renderPlace = (place: NearbyPlace) => {
    const category = CATEGORY_INFO[place.category];

    return (
      <View key={place.id} style={styles.placeCard}>
        <View style={styles.placeTop}>
          <View style={styles.placeIcon}>
            <Text style={styles.placeIconText}>
              {category.icon}
            </Text>
          </View>

          <View style={styles.placeInfo}>
            <Text style={styles.placeName} numberOfLines={2}>
              {place.name}
            </Text>

            <Text style={styles.placeCategory}>
              {category.label}
            </Text>
          </View>

          <View style={styles.distanceBadge}>
            <Text style={styles.placeDistance}>
              {formatDistance(place.distance)}
            </Text>
          </View>
        </View>

        <View style={styles.placeDivider} />

        <View style={styles.placeBottom}>
          <View style={styles.addressContainer}>
            <Text style={styles.addressText} numberOfLines={2}>
              {place.address}
            </Text>

            {place.openingHours ? (
              <Text style={styles.hoursText} numberOfLines={1}>
                {place.openingHours}
              </Text>
            ) : null}
          </View>

          <Pressable
            style={styles.directionsButton}
            onPress={() => openDirections(place)}
          >
            <Text style={styles.directionsText}>
              Directions ↗
            </Text>
          </Pressable>
        </View>
      </View>
    );
  };

  return (
    <ScrollView
      style={styles.container}
      contentContainerStyle={styles.content}
      showsVerticalScrollIndicator={false}
    >
      <View style={styles.header}>
        <View>
          <Text style={styles.brand}>WAYVORA.</Text>
          <Text style={styles.brandCaption}>
            RIDE BEYOND ROUTINE
          </Text>
        </View>

        <View style={styles.headerBadge}>
          <Text style={styles.headerLabel}>EXPLORE</Text>
        </View>
      </View>

      <View style={styles.headingSection}>
        <View style={styles.eyebrowRow}>
          <View style={styles.eyebrowLine} />
          <Text style={styles.eyebrow}>
            THE WORLD AROUND YOU
          </Text>
        </View>

        <Text style={styles.heading}>
          Find your next{'\n'}
          <Text style={styles.headingAccent}>destination.</Text>
        </Text>

        <Text style={styles.description}>
          Discover places worth stopping for, wherever
          the road takes you.
        </Text>
      </View>

      {/* Location status */}
      <View style={styles.locationCard}>
        <View style={styles.locationIconBox}>
          <Text style={styles.locationIcon}>⌖</Text>
        </View>

        <View style={styles.locationInfo}>
          <View style={styles.locationTitleRow}>
            <Text style={styles.locationTitle}>
              {locationReady
                ? 'Location active'
                : 'Location discovery'}
            </Text>

            <View
              style={[
                styles.statusDot,
                {
                  backgroundColor: locationReady
                    ? COLORS.silver
                    : COLORS.muted,
                },
              ]}
            />
          </View>

          <Text style={styles.locationSubtitle}>
            {locationReady
              ? 'Searching within 2 km of you'
              : 'Discover places around your location'}
          </Text>
        </View>

        <Pressable
          onPress={loadPlaces}
          disabled={loading}
          style={[
            styles.refreshButton,
            loading && styles.refreshButtonDisabled,
          ]}
        >
          {loading ? (
            <ActivityIndicator
              size="small"
              color={COLORS.silver}
            />
          ) : (
            <Text style={styles.refreshIcon}>↻</Text>
          )}
        </Pressable>
      </View>

      {/* Filters */}
      <View style={styles.sectionHeader}>
        <View>
          <Text style={styles.sectionTitle}>
            Discover places
          </Text>
          <Text style={styles.sectionSubtitle}>
            FIND WHAT YOU NEED
          </Text>
        </View>

        <Text style={styles.sectionIndex}>01 / 03</Text>
      </View>

      <ScrollView
        horizontal
        showsHorizontalScrollIndicator={false}
        contentContainerStyle={styles.filterContainer}
      >
        {FILTERS.map(filter => {
          const active = selectedFilter === filter.value;

          return (
            <Pressable
              key={filter.value}
              onPress={() => setSelectedFilter(filter.value)}
              style={[
                styles.filterButton,
                active && styles.activeFilter,
              ]}
            >
              <Text
                style={[
                  styles.filterText,
                  active && styles.activeFilterText,
                ]}
              >
                {filter.label}
              </Text>
            </Pressable>
          );
        })}
      </ScrollView>

      {/* Map */}
      <View style={styles.mapHeader}>
        <View>
          <Text style={styles.sectionTitle}>
            Explore map
          </Text>
          <Text style={styles.sectionSubtitle}>
            YOUR SURROUNDING AREA
          </Text>
        </View>

        <View style={styles.mapCountBadge}>
          <Text style={styles.mapCount}>
            {filteredPlaces.length} PLACES
          </Text>
        </View>
      </View>

      <View style={styles.mapContainer}>
        {currentLocation ? (
          <WebView
            key={`${selectedFilter}-${currentLocation.latitude}-${currentLocation.longitude}`}
            source={{ html: mapHtml }}
            style={styles.map}
            originWhitelist={['*']}
            javaScriptEnabled
            domStorageEnabled
            scrollEnabled={false}
            nestedScrollEnabled
            onError={() =>
              setError(
                'Unable to load the map. Check your internet connection.'
              )
            }
          />
        ) : (
          <View style={styles.mapPlaceholder}>
            {loading ? (
              <ActivityIndicator
                size="large"
                color={COLORS.silver}
              />
            ) : (
              <Text style={styles.mapPlaceholderText}>
                Map location unavailable. Try refreshing.
              </Text>
            )}
          </View>
        )}
      </View>

      <View style={styles.mapLegend}>
        <View style={styles.legendItem}>
          <View style={styles.legendDot} />
          <Text style={styles.legendText}>Your location</Text>
        </View>

        <Text style={styles.legendText}>
          Tap a marker for details
        </Text>
      </View>

      {/* Results */}
      <View style={styles.resultsHeader}>
        <View>
          <Text style={styles.sectionTitle}>
            Nearby places
          </Text>
          <Text style={styles.sectionSubtitle}>
            PLACES TO EXPLORE
          </Text>
        </View>

        {!loading && !error ? (
          <View style={styles.resultCountBadge}>
            <Text style={styles.resultCount}>
              {filteredPlaces.length} FOUND
            </Text>
          </View>
        ) : null}
      </View>

      {/* Initial loading */}
      {loading && places.length === 0 ? (
        <View style={styles.stateCard}>
          <ActivityIndicator
            size="large"
            color={COLORS.silver}
          />

          <Text style={styles.stateTitle}>
            Discovering nearby places
          </Text>

          <Text style={styles.stateDescription}>
            Getting your location and searching the area.
          </Text>
        </View>
      ) : null}

      {/* Error without previously loaded results */}
      {!loading && error && places.length === 0 ? (
        <View style={styles.stateCard}>
          <Text style={styles.stateIcon}>⌖</Text>

          <Text style={styles.stateTitle}>
            Couldn't find nearby places
          </Text>

          <Text style={styles.stateDescription}>
            {error}
          </Text>

          <Pressable
            style={styles.retryButton}
            onPress={loadPlaces}
          >
            <Text style={styles.retryText}>
              Try again
            </Text>
          </Pressable>
        </View>
      ) : null}

      {/* Existing places remain visible during refresh */}
      {places.length > 0 ? (
        <>
          {error ? (
            <View style={styles.refreshError}>
              <Text style={styles.refreshErrorText}>
                Refresh failed. Showing previously loaded places.
              </Text>

              <Pressable onPress={loadPlaces} disabled={loading}>
                <Text style={styles.refreshErrorAction}>
                  Retry
                </Text>
              </Pressable>
            </View>
          ) : null}

          {filteredPlaces.length > 0 ? (
            <View style={styles.placesList}>
              {filteredPlaces.map(renderPlace)}
            </View>
          ) : (
            <View style={styles.stateCard}>
              <Text style={styles.stateIcon}>⌁</Text>

              <Text style={styles.stateTitle}>
                No places found
              </Text>

              <Text style={styles.stateDescription}>
                There are no mapped places in this category
                within 2 km. Try another category or refresh.
              </Text>
            </View>
          )}
        </>
      ) : null}

      {/* Source */}
      <View style={styles.sourceCard}>
        <View style={styles.sourceTop}>
          <View style={styles.sourceIndicator} />
          <Text style={styles.sourceTitle}>
            MAP DATA SOURCE
          </Text>
        </View>

        <Text style={styles.sourceDescription}>
          Place information is provided by community-maintained
          OpenStreetMap data. Some places, addresses and opening
          hours may be missing or outdated.
        </Text>
      </View>

      <Text style={styles.footer}>
        WAYVORA · FIND YOUR OWN ROAD
      </Text>
    </ScrollView>
  );
}

const styles = StyleSheet.create({
  container: {
    flex: 1,
    backgroundColor: COLORS.background,
  },

  content: {
    paddingHorizontal: 22,
    paddingTop: 25,
    paddingBottom: 42,
  },

  header: {
    flexDirection: 'row',
    justifyContent: 'space-between',
    alignItems: 'center',
    marginBottom: 42,
  },

  brand: {
    color: COLORS.cream,
    fontSize: 20,
    fontWeight: '900',
    letterSpacing: 2.5,
  },

  brandCaption: {
    color: COLORS.muted,
    fontSize: 8,
    fontWeight: '700',
    letterSpacing: 1.5,
    marginTop: 5,
  },

  headerBadge: {
    borderWidth: 1,
    borderColor: COLORS.border,
    borderRadius: 8,
    paddingHorizontal: 12,
    paddingVertical: 8,
    backgroundColor: COLORS.card,
  },

  headerLabel: {
    color: COLORS.silver,
    fontSize: 9,
    fontWeight: '800',
    letterSpacing: 1.5,
  },

  headingSection: {
    marginBottom: 27,
  },

  eyebrowRow: {
    flexDirection: 'row',
    alignItems: 'center',
    gap: 9,
  },

  eyebrowLine: {
    width: 19,
    height: 1,
    backgroundColor: COLORS.silver,
  },

  eyebrow: {
    color: COLORS.silver,
    fontSize: 9,
    fontWeight: '800',
    letterSpacing: 1.8,
  },

  heading: {
    color: COLORS.cream,
    fontSize: 37,
    fontWeight: '800',
    lineHeight: 44,
    marginTop: 15,
    letterSpacing: -1,
  },

  headingAccent: {
    color: COLORS.silver,
  },

  description: {
    color: COLORS.muted,
    fontSize: 12,
    lineHeight: 20,
    marginTop: 12,
    maxWidth: 290,
  },

  locationCard: {
    flexDirection: 'row',
    alignItems: 'center',
    backgroundColor: COLORS.card,
    borderWidth: 1,
    borderColor: COLORS.border,
    borderRadius: 17,
    padding: 14,
    marginBottom: 34,
  },

  locationIconBox: {
    width: 42,
    height: 42,
    borderRadius: 13,
    backgroundColor: COLORS.cardLight,
    alignItems: 'center',
    justifyContent: 'center',
  },

  locationIcon: {
    color: COLORS.silver,
    fontSize: 25,
  },

  locationInfo: {
    flex: 1,
    marginLeft: 12,
  },

  locationTitleRow: {
    flexDirection: 'row',
    alignItems: 'center',
    gap: 7,
  },

  locationTitle: {
    color: COLORS.cream,
    fontSize: 12,
    fontWeight: '800',
  },

  statusDot: {
    width: 6,
    height: 6,
    borderRadius: 3,
  },

  locationSubtitle: {
    color: COLORS.muted,
    fontSize: 10,
    marginTop: 5,
  },

  refreshButton: {
    width: 37,
    height: 37,
    borderRadius: 12,
    backgroundColor: COLORS.cardLight,
    alignItems: 'center',
    justifyContent: 'center',
  },

  refreshButtonDisabled: {
    opacity: 0.7,
  },

  refreshIcon: {
    color: COLORS.silver,
    fontSize: 22,
    fontWeight: '600',
  },

  sectionHeader: {
    flexDirection: 'row',
    alignItems: 'flex-end',
    justifyContent: 'space-between',
    marginBottom: 15,
  },

  sectionTitle: {
    color: COLORS.cream,
    fontSize: 18,
    fontWeight: '800',
    letterSpacing: -0.3,
  },

  sectionSubtitle: {
    color: COLORS.muted,
    fontSize: 8,
    fontWeight: '800',
    letterSpacing: 1.5,
    marginTop: 6,
  },

  sectionIndex: {
    color: COLORS.muted,
    fontSize: 9,
    fontWeight: '700',
    letterSpacing: 1,
  },

  filterContainer: {
    paddingBottom: 27,
    gap: 8,
  },

  filterButton: {
    paddingHorizontal: 15,
    paddingVertical: 10,
    borderRadius: 11,
    backgroundColor: COLORS.card,
    borderWidth: 1,
    borderColor: COLORS.border,
  },

  activeFilter: {
    backgroundColor: COLORS.silver,
    borderColor: COLORS.silver,
  },

  filterText: {
    color: COLORS.muted,
    fontSize: 10,
    fontWeight: '700',
  },

  activeFilterText: {
    color: COLORS.background,
    fontWeight: '900',
  },

  mapHeader: {
    flexDirection: 'row',
    justifyContent: 'space-between',
    alignItems: 'center',
    marginBottom: 14,
  },

  mapCountBadge: {
    backgroundColor: COLORS.card,
    borderWidth: 1,
    borderColor: COLORS.border,
    borderRadius: 8,
    paddingHorizontal: 10,
    paddingVertical: 8,
  },

  mapCount: {
    color: COLORS.silver,
    fontSize: 8,
    fontWeight: '800',
    letterSpacing: 1,
  },

  mapContainer: {
    height: 310,
    borderRadius: 19,
    overflow: 'hidden',
    backgroundColor: COLORS.card,
    borderWidth: 1,
    borderColor: COLORS.border,
  },

  map: {
    flex: 1,
    backgroundColor: COLORS.card,
  },

  mapPlaceholder: {
    flex: 1,
    justifyContent: 'center',
    alignItems: 'center',
    padding: 20,
  },

  mapPlaceholderText: {
    color: COLORS.muted,
    fontSize: 12,
    textAlign: 'center',
  },

  mapLegend: {
    flexDirection: 'row',
    justifyContent: 'space-between',
    alignItems: 'center',
    paddingHorizontal: 3,
    paddingVertical: 13,
    marginBottom: 23,
  },

  legendItem: {
    flexDirection: 'row',
    alignItems: 'center',
    gap: 7,
  },

  legendDot: {
    width: 9,
    height: 9,
    borderRadius: 5,
    backgroundColor: COLORS.cream,
  },

  legendText: {
    color: COLORS.muted,
    fontSize: 9,
  },

  resultsHeader: {
    flexDirection: 'row',
    alignItems: 'center',
    justifyContent: 'space-between',
    marginBottom: 16,
  },

  resultCountBadge: {
    backgroundColor: COLORS.card,
    borderWidth: 1,
    borderColor: COLORS.border,
    paddingHorizontal: 10,
    paddingVertical: 8,
    borderRadius: 8,
  },

  resultCount: {
    color: COLORS.silver,
    fontSize: 8,
    fontWeight: '800',
    letterSpacing: 1,
  },

  placesList: {
    gap: 12,
  },

  placeCard: {
    backgroundColor: COLORS.card,
    borderRadius: 17,
    borderWidth: 1,
    borderColor: COLORS.border,
    padding: 15,
  },

  placeTop: {
    flexDirection: 'row',
    alignItems: 'center',
  },

  placeIcon: {
    width: 44,
    height: 44,
    borderRadius: 13,
    backgroundColor: COLORS.cardLight,
    alignItems: 'center',
    justifyContent: 'center',
  },

  placeIconText: {
    fontSize: 21,
  },

  placeInfo: {
    flex: 1,
    marginLeft: 12,
    marginRight: 7,
  },

  placeName: {
    color: COLORS.cream,
    fontSize: 13,
    fontWeight: '800',
    lineHeight: 18,
  },

  placeCategory: {
    color: COLORS.muted,
    fontSize: 10,
    marginTop: 5,
  },

  distanceBadge: {
    backgroundColor: COLORS.cardLight,
    borderRadius: 8,
    paddingHorizontal: 8,
    paddingVertical: 7,
  },

  placeDistance: {
    color: COLORS.silver,
    fontSize: 9,
    fontWeight: '800',
  },

  placeDivider: {
    height: 1,
    backgroundColor: COLORS.border,
    marginVertical: 14,
  },

  placeBottom: {
    flexDirection: 'row',
    alignItems: 'center',
  },

  addressContainer: {
    flex: 1,
    marginRight: 9,
  },

  addressText: {
    color: COLORS.muted,
    fontSize: 10,
    lineHeight: 15,
  },

  hoursText: {
    color: COLORS.light,
    fontSize: 9,
    marginTop: 6,
  },

  directionsButton: {
    backgroundColor: COLORS.silver,
    paddingHorizontal: 12,
    paddingVertical: 10,
    borderRadius: 9,
  },

  directionsText: {
    color: COLORS.background,
    fontSize: 10,
    fontWeight: '900',
  },

  stateCard: {
    backgroundColor: COLORS.card,
    borderRadius: 17,
    borderWidth: 1,
    borderColor: COLORS.border,
    padding: 25,
    alignItems: 'center',
    marginBottom: 15,
  },

  stateIcon: {
    color: COLORS.silver,
    fontSize: 38,
    marginBottom: 10,
  },

  stateTitle: {
    color: COLORS.cream,
    fontSize: 14,
    fontWeight: '800',
    textAlign: 'center',
    marginTop: 12,
  },

  stateDescription: {
    color: COLORS.muted,
    fontSize: 11,
    lineHeight: 18,
    textAlign: 'center',
    marginTop: 8,
  },

  retryButton: {
    backgroundColor: COLORS.silver,
    paddingHorizontal: 22,
    paddingVertical: 11,
    borderRadius: 10,
    marginTop: 18,
  },

  retryText: {
    color: COLORS.background,
    fontSize: 11,
    fontWeight: '900',
  },

  refreshError: {
    flexDirection: 'row',
    justifyContent: 'space-between',
    alignItems: 'center',
    backgroundColor: COLORS.card,
    borderWidth: 1,
    borderColor: COLORS.border,
    borderRadius: 12,
    padding: 12,
    marginBottom: 12,
  },

  refreshErrorText: {
    color: COLORS.muted,
    fontSize: 10,
    flex: 1,
    marginRight: 8,
  },

  refreshErrorAction: {
    color: COLORS.silver,
    fontSize: 10,
    fontWeight: '800',
  },

  sourceCard: {
    backgroundColor: COLORS.card,
    borderRadius: 14,
    padding: 15,
    marginTop: 23,
    borderWidth: 1,
    borderColor: COLORS.border,
  },

  sourceTop: {
    flexDirection: 'row',
    alignItems: 'center',
    gap: 8,
  },

  sourceIndicator: {
    width: 6,
    height: 6,
    borderRadius: 3,
    backgroundColor: COLORS.silver,
  },

  sourceTitle: {
    color: COLORS.silver,
    fontSize: 8,
    fontWeight: '900',
    letterSpacing: 1.4,
  },

  sourceDescription: {
    color: COLORS.muted,
    fontSize: 10,
    lineHeight: 16,
    marginTop: 9,
  },

  footer: {
    color: COLORS.muted,
    fontSize: 8,
    fontWeight: '700',
    letterSpacing: 1.8,
    textAlign: 'center',
    marginTop: 31,
  },
});
