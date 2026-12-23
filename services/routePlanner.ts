import { Linking } from 'react-native';

export type RoutePoint = {
  name: string;
  latitude: number;
  longitude: number;
  source: 'gps' | 'fallback' | 'search' | 'map' | 'recent';
};

export type PlaceSearchResult = {
  id: string;
  name: string;
  displayName: string;
  latitude: number;
  longitude: number;
};

export type RoutePreview = {
  distanceMeters: number;
  durationSeconds: number;
  /** GeoJSON coordinates formatted as [latitude, longitude] pairs for Leaflet. */
  polyline: [number, number][];
  providerLabel: string;
};

export const AUNDH_FALLBACK_ORIGIN: RoutePoint = {
  name: 'Aundh, Pune (default fallback)',
  latitude: 18.5579,
  longitude: 73.8154,
  source: 'fallback',
};

const REQUEST_TIMEOUT_MS = 12000;
const GOOGLE_MAPS_DIR_BASE = 'https://www.google.com/maps/dir/?api=1';

function isValidLatLng(lat: number, lng: number): boolean {
  return (
    Number.isFinite(lat) &&
    Number.isFinite(lng) &&
    lat >= -90 &&
    lat <= 90 &&
    lng >= -180 &&
    lng <= 180
  );
}

/**
 * Parses direct "lat, lng" coordinate input if a rider pastes coordinates.
 */
export function parseCoordinateInput(input: string): {
  latitude: number;
  longitude: number;
} | null {
  const match = /^\s*(-?\d+(?:\.\d+)?)\s*,\s*(-?\d+(?:\.\d+)?)\s*$/.exec(input);
  if (!match) return null;
  const lat = Number(match[1]);
  const lng = Number(match[2]);
  if (!isValidLatLng(lat, lng)) return null;
  return { latitude: lat, longitude: lng };
}

/**
 * Builds a Google Maps navigation URL requesting official `two-wheeler` mode
 * (supported in India). Clients that do not support two-wheeler may fall back
 * to driving, so riders should always confirm expressway restrictions.
 */
export function buildTwoWheelerGoogleMapsUrl(
  origin: Pick<RoutePoint, 'latitude' | 'longitude'> | null,
  destination: Pick<RoutePoint, 'latitude' | 'longitude'> | null
): string | null {
  if (!destination || !isValidLatLng(destination.latitude, destination.longitude)) {
    return null;
  }

  const params: string[] = [];
  if (origin && isValidLatLng(origin.latitude, origin.longitude)) {
    params.push(
      `origin=${encodeURIComponent(`${origin.latitude},${origin.longitude}`)}`
    );
  }
  params.push(
    `destination=${encodeURIComponent(`${destination.latitude},${destination.longitude}`)}`
  );
  params.push('travelmode=two-wheeler');

  return `${GOOGLE_MAPS_DIR_BASE}&${params.join('&')}`;
}

export async function openTwoWheelerNavigation(
  url: string | null
): Promise<{ ok: true } | { ok: false; error: string }> {
  if (!url) {
    return {
      ok: false,
      error: 'Select a valid destination before starting navigation.',
    };
  }

  try {
    await Linking.openURL(url);
    return { ok: true };
  } catch {
    return {
      ok: false,
      error:
        'Unable to open Google Maps or a navigation app on this device.',
    };
  }
}

export function swapRouteEndpoints(
  origin: RoutePoint,
  destination: RoutePoint | null
): { origin: RoutePoint; destination: RoutePoint | null } {
  if (!destination) {
    return { origin, destination: null };
  }
  return {
    origin: destination,
    destination: origin,
  };
}

/**
 * Searches real places using OpenStreetMap Nominatim (India bias, no API key).
 */
export async function searchPlaces(query: string): Promise<PlaceSearchResult[]> {
  const trimmed = query.trim();
  if (trimmed.length < 2) {
    throw new Error('Enter at least 2 characters to search for a destination.');
  }

  const directCoords = parseCoordinateInput(trimmed);
  if (directCoords) {
    return [
      {
        id: `coords-${directCoords.latitude}-${directCoords.longitude}`,
        name: `${directCoords.latitude.toFixed(5)}, ${directCoords.longitude.toFixed(5)}`,
        displayName: 'Coordinates entered manually',
        latitude: directCoords.latitude,
        longitude: directCoords.longitude,
      },
    ];
  }

  const controller = new AbortController();
  const timeout = setTimeout(() => controller.abort(), REQUEST_TIMEOUT_MS);

  try {
    const url =
      `https://nominatim.openstreetmap.org/search?format=json&limit=5&countrycodes=in&q=${encodeURIComponent(trimmed)}`;
    const response = await fetch(url, {
      headers: {
        Accept: 'application/json',
        'User-Agent': 'WayvoraMotorcycleApp/1.0',
      },
      signal: controller.signal,
    });

    if (!response.ok) {
      throw new Error(`Place search failed (HTTP ${response.status}).`);
    }

    const data = (await response.json()) as {
      place_id: number;
      name?: string;
      display_name: string;
      lat: string;
      lon: string;
    }[];

    if (!Array.isArray(data)) {
      return [];
    }

    return data
      .map((item) => ({
        id: String(item.place_id),
        name:
          item.name?.trim() ||
          item.display_name.split(',')[0]?.trim() ||
          'Selected place',
        displayName: item.display_name,
        latitude: Number(item.lat),
        longitude: Number(item.lon),
      }))
      .filter((item) => isValidLatLng(item.latitude, item.longitude));
  } catch (error) {
    if (error instanceof Error && error.name === 'AbortError') {
      throw new Error('Destination search timed out. Check your connection.');
    }
    throw error instanceof Error
      ? error
      : new Error('Unable to search destinations right now.');
  } finally {
    clearTimeout(timeout);
  }
}

/**
 * Fetches real route geometry, road distance, and estimated duration from OSRM.
 *
 * NOTE: The public OSRM demo server only provides car (`driving`) profiles — it
 * does NOT expose two-wheeler routing, avoid_tolls, or avoid_highways toggles.
 * UI MUST clearly label this preview as an estimate and use Google Maps
 * two-wheeler mode for actual motorcycle turn-by-turn navigation.
 */
export async function fetchRoutePreview(
  origin: RoutePoint,
  destination: RoutePoint
): Promise<RoutePreview> {
  if (
    !isValidLatLng(origin.latitude, origin.longitude) ||
    !isValidLatLng(destination.latitude, destination.longitude)
  ) {
    throw new Error('Invalid route coordinates.');
  }

  const controller = new AbortController();
  const timeout = setTimeout(() => controller.abort(), REQUEST_TIMEOUT_MS);

  try {
    const coords = `${origin.longitude},${origin.latitude};${destination.longitude},${destination.latitude}`;
    const url =
      `https://router.project-osrm.org/route/v1/driving/${coords}?overview=full&geometries=geojson&alternatives=false`;

    const response = await fetch(url, {
      headers: { Accept: 'application/json' },
      signal: controller.signal,
    });

    if (!response.ok) {
      throw new Error(`Route preview unavailable (HTTP ${response.status}).`);
    }

    const data = (await response.json()) as {
      code?: string;
      routes?: {
        distance?: number;
        duration?: number;
        geometry?: { coordinates?: [number, number][] };
      }[];
    };

    const firstRoute = data?.routes?.[0];
    if (
      data?.code !== 'Ok' ||
      !firstRoute ||
      typeof firstRoute.distance !== 'number' ||
      typeof firstRoute.duration !== 'number' ||
      !Array.isArray(firstRoute.geometry?.coordinates)
    ) {
      throw new Error('No road route could be found between these points.');
    }

    const polyline: [number, number][] = firstRoute.geometry.coordinates
      .filter(
        (pair): pair is [number, number] =>
          Array.isArray(pair) &&
          pair.length >= 2 &&
          isValidLatLng(pair[1], pair[0])
      )
      .map(([lon, lat]) => [lat, lon]);

    return {
      distanceMeters: firstRoute.distance,
      durationSeconds: firstRoute.duration,
      polyline,
      providerLabel: 'OSRM road graph (driving preview — verify bike route in Google Maps)',
    };
  } catch (error) {
    if (error instanceof Error && error.name === 'AbortError') {
      throw new Error('Route preview request timed out.');
    }
    throw error instanceof Error
      ? error
      : new Error('Unable to load route preview.');
  } finally {
    clearTimeout(timeout);
  }
}

export function formatRouteDistance(meters: number): string {
  if (!Number.isFinite(meters) || meters < 0) return '--';
  if (meters < 1000) return `${Math.round(meters)} m`;
  return `${(meters / 1000).toFixed(1)} km`;
}

export function formatRouteDuration(seconds: number): string {
  if (!Number.isFinite(seconds) || seconds < 0) return '--';
  const totalMinutes = Math.round(seconds / 60);
  const hours = Math.floor(totalMinutes / 60);
  const minutes = totalMinutes % 60;
  if (hours > 0 && minutes > 0) return `${hours}h ${minutes}m`;
  if (hours > 0) return `${hours}h`;
  return `${Math.max(1, minutes)} min`;
}
