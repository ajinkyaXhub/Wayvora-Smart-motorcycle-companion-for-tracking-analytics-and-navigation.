
export type NearbyCategory = 'fuel' | 'food' | 'viewpoint' | 'repair';

export type NearbyPlace = {
  id: string;
  name: string;
  category: NearbyCategory;
  latitude: number;
  longitude: number;
  distance: number;
  address: string;
  openingHours?: string;
};

type OverpassElement = {
  type: string;
  id: number;
  lat?: number;
  lon?: number;
  center?: {
    lat: number;
    lon: number;
  };
  tags?: Record<string, string>;
};

type OverpassResponse = {
  elements: OverpassElement[];
};

const OVERPASS_SERVERS = [
  'https://maps.vk.com/osm/tools/overpass/api/interpreter',
  'https://overpass.private.coffee/api/interpreter',
];

const SEARCH_RADIUS = 2000;
const REQUEST_TIMEOUT = 15000;
const CACHE_DURATION = 5 * 60 * 1000;
const STALE_CACHE_DURATION = 30 * 60 * 1000;
const MAX_CACHE_ENTRIES = 100;

const cache = new Map<
  string,
  { places: NearbyPlace[]; timestamp: number }
>();

const pendingRequests = new Map<string, Promise<NearbyPlace[]>>();

function calculateDistance(
  lat1: number,
  lon1: number,
  lat2: number,
  lon2: number
): number {
  const earthRadius = 6371000;
  const toRadians = (value: number) => (value * Math.PI) / 180;

  const dLat = toRadians(lat2 - lat1);
  const dLon = toRadians(lon2 - lon1);

  const a =
    Math.sin(dLat / 2) ** 2 +
    Math.cos(toRadians(lat1)) *
      Math.cos(toRadians(lat2)) *
      Math.sin(dLon / 2) ** 2;

  return earthRadius * 2 * Math.atan2(
    Math.sqrt(a),
    Math.sqrt(1 - a)
  );
}

function getCategory(
  tags: Record<string, string>
): NearbyCategory | null {
  if (tags.tourism === 'viewpoint') return 'viewpoint';

  if (tags.amenity === 'fuel') return 'fuel';

  if (
    tags.shop === 'motorcycle' ||
    tags.shop === 'car_repair'
  ) {
    return 'repair';
  }

  if (
    ['cafe', 'restaurant', 'fast_food', 'food_court'].includes(
      tags.amenity
    )
  ) {
    return 'food';
  }

  return null;
}

function getAddress(tags: Record<string, string>): string {
  const parts = [
    tags['addr:suburb'],
    tags['addr:city'],
    tags['addr:state'],
  ].filter(Boolean);

  return parts.join(', ') || 'Address unavailable';
}

function buildQuery(
  latitude: number,
  longitude: number,
  radius: number
): string {
  return `
    [out:json][timeout:15];
    (
      nwr(around:${radius},${latitude},${longitude})[amenity=fuel];
      nwr(around:${radius},${latitude},${longitude})[amenity~"^(cafe|restaurant|fast_food|food_court)$"];
      nwr(around:${radius},${latitude},${longitude})[tourism=viewpoint];
      nwr(around:${radius},${latitude},${longitude})[shop~"^(motorcycle|car_repair)$"];
    );
    out center tags;
  `;
}



async function fetchFromServer(
  server: string,
  query: string,
  controller: AbortController
): Promise<OverpassResponse> {
  const timeout = setTimeout(
    () => controller.abort(),
    REQUEST_TIMEOUT
  );

  try {
    const response = await fetch(server, {
      method: 'POST',
      headers: {
        'Content-Type': 'application/x-www-form-urlencoded',
        Accept: 'application/json, text/plain, */*',
      },
      body: `data=${encodeURIComponent(query)}`,
      signal: controller.signal,
    });

    const responseText = await response.text();

    if (!response.ok) {
      throw new Error(
        `${server} | HTTP ${response.status} | ${responseText.slice(0, 500)}`
      );
    }

    if (!responseText.trim()) {
      throw new Error(`${server} | Empty response.`);
    }

    if (responseText.trimStart().startsWith('<')) {
      throw new Error(
        `${server} | HTML response: ${responseText.slice(0, 300)}`
      );
    }

    let data: OverpassResponse;

    try {
      data = JSON.parse(responseText) as OverpassResponse;
    } catch {
      throw new Error(`${server} | Invalid JSON response.`);
    }

    if (!data || !Array.isArray(data.elements)) {
      throw new Error(`${server} | Invalid nearby places response.`);
    }

    return data;
  } finally {
    clearTimeout(timeout);
  }
}


async function fetchFromAvailableServer(
  query: string
): Promise<OverpassResponse> {
  const controllers = OVERPASS_SERVERS.map(
    () => new AbortController()
  );

  return new Promise<OverpassResponse>((resolve, reject) => {
    let failures = 0;
    let settled = false;
    let lastError: unknown;

    OVERPASS_SERVERS.forEach((server, index) => {
      fetchFromServer(server, query, controllers[index])
        .then((data) => {
          if (settled) return;

          settled = true;

          controllers.forEach((controller, controllerIndex) => {
            if (controllerIndex !== index) {
              controller.abort();
            }
          });

          resolve(data);
        })
        .catch((error) => {
          failures += 1;
          lastError = error;

          if (failures === OVERPASS_SERVERS.length && !settled) {
            settled = true;

            reject(
              lastError instanceof Error
                ? lastError
                : new Error('All nearby places servers failed.')
            );
          }
        });
    });
  });
}

function parsePlaces(
  data: OverpassResponse,
  latitude: number,
  longitude: number
): NearbyPlace[] {
  const places: NearbyPlace[] = [];

  for (const element of data.elements) {
    const tags = element.tags || {};
    const category = getCategory(tags);

    const placeLatitude = element.lat ?? element.center?.lat;
    const placeLongitude = element.lon ?? element.center?.lon;

    if (
      !category ||
      typeof placeLatitude !== 'number' ||
      typeof placeLongitude !== 'number' ||
      !Number.isFinite(placeLatitude) ||
      !Number.isFinite(placeLongitude)
    ) {
      continue;
    }

    const distance = calculateDistance(
      latitude,
      longitude,
      placeLatitude,
      placeLongitude
    );

    places.push({
      id: `${element.type}-${element.id}`,
      name: tags.name || tags.brand || 'Unnamed place',
      category,
      latitude: placeLatitude,
      longitude: placeLongitude,
      distance,
      address: getAddress(tags),
      openingHours: tags.opening_hours,
    });
  }

  return places.sort((a, b) => a.distance - b.distance);
}

function saveCache(
  key: string,
  places: NearbyPlace[]
): void {
  cache.set(key, {
    places,
    timestamp: Date.now(),
  });

  if (cache.size > MAX_CACHE_ENTRIES) {
    const oldestKey = cache.keys().next().value;

    if (oldestKey) {
      cache.delete(oldestKey);
    }
  }
}

export async function getNearbyPlaces(
  latitude: number,
  longitude: number,
  radius: number = SEARCH_RADIUS
): Promise<NearbyPlace[]> {
  if (
    !Number.isFinite(latitude) ||
    !Number.isFinite(longitude) ||
    latitude < -90 ||
    latitude > 90 ||
    longitude < -180 ||
    longitude > 180
  ) {
    throw new Error('Invalid location coordinates.');
  }

  const safeRadius = Math.max(100, Math.min(radius, 10000));

  const cacheKey = [
    latitude.toFixed(4),
    longitude.toFixed(4),
    safeRadius,
  ].join(':');

  const cached = cache.get(cacheKey);
  const now = Date.now();

  if (cached && now - cached.timestamp < CACHE_DURATION) {
    return cached.places;
  }

  const existingRequest = pendingRequests.get(cacheKey);

  if (existingRequest) {
    return existingRequest;
  }

  const request = (async (): Promise<NearbyPlace[]> => {
    try {
      const query = buildQuery(
        latitude,
        longitude,
        safeRadius
      );

      const data = await fetchFromAvailableServer(query);

      const places = parsePlaces(
        data,
        latitude,
        longitude
      );

      saveCache(cacheKey, places);

      return places;
    } catch (error) {
      if (
        cached &&
        Date.now() - cached.timestamp < STALE_CACHE_DURATION
      ) {
        return cached.places;
      }

      throw new Error(
        error instanceof Error
          ? `Nearby discovery failed: ${error.message}`
          : 'Nearby places are temporarily unavailable. Please try again.'
      );
    }
  })();

  pendingRequests.set(cacheKey, request);

  try {
    return await request;
  } finally {
    pendingRequests.delete(cacheKey);
  }
}
