import * as SQLite from 'expo-sqlite';
import { DEFAULT_MAINTENANCE_ITEMS } from '../constants/maintenance';
import {
  calculateRideSpeedAnalytics,
  type RideSpeedAnalytics,
} from './rideCalculations';

const DATABASE_NAME = 'wayvora.db';

let database: SQLite.SQLiteDatabase | null = null;
let initializationPromise: Promise<SQLite.SQLiteDatabase> | null = null;

export async function getRideDatabase(): Promise<SQLite.SQLiteDatabase> {
  if (database) {
    return database;
  }

  if (initializationPromise) {
    return initializationPromise;
  }

  initializationPromise = (async () => {
    const db = await SQLite.openDatabaseAsync(DATABASE_NAME);

    await db.execAsync(`
      PRAGMA foreign_keys = ON;

      CREATE TABLE IF NOT EXISTS rides (
        id INTEGER PRIMARY KEY AUTOINCREMENT,
        started_at TEXT NOT NULL,
        ended_at TEXT,
        total_distance_meters REAL DEFAULT 0,
        duration_seconds INTEGER DEFAULT 0,
        status TEXT NOT NULL DEFAULT 'active'
      );

      CREATE TABLE IF NOT EXISTS ride_locations (
        id INTEGER PRIMARY KEY AUTOINCREMENT,
        ride_id INTEGER NOT NULL,
        latitude REAL NOT NULL,
        longitude REAL NOT NULL,
        altitude REAL,
        accuracy REAL,
        speed REAL,
        recorded_at TEXT NOT NULL,
        FOREIGN KEY (ride_id) REFERENCES rides(id) ON DELETE CASCADE
      );

      CREATE INDEX IF NOT EXISTS idx_ride_locations_ride_id
      ON ride_locations(ride_id);

      CREATE TABLE IF NOT EXISTS bike_profile (
        id INTEGER PRIMARY KEY CHECK (id = 1),
        bike_name TEXT NOT NULL DEFAULT 'Xtreme 125R',
        brand TEXT NOT NULL DEFAULT 'Hero',
        variant TEXT NOT NULL DEFAULT 'Single-Channel ABS',
        colour TEXT NOT NULL DEFAULT 'Black',
        registration_number TEXT,
        purchase_date TEXT,
        odometer_km REAL NOT NULL DEFAULT 0,
        insurance_expiry TEXT,
        puc_expiry TEXT,
        updated_at TEXT NOT NULL
      );

      INSERT OR IGNORE INTO bike_profile (id, updated_at)
      VALUES (1, CURRENT_TIMESTAMP);

      CREATE TABLE IF NOT EXISTS fuel_entries (
        id INTEGER PRIMARY KEY AUTOINCREMENT,
        recorded_at TEXT NOT NULL,
        amount_inr REAL NOT NULL CHECK (amount_inr > 0),
        price_per_litre REAL NOT NULL CHECK (price_per_litre > 0),
        litres REAL NOT NULL CHECK (litres > 0),
        odometer_km REAL NOT NULL CHECK (odometer_km >= 0),
        bars_before INTEGER NOT NULL CHECK (bars_before BETWEEN 0 AND 7),
        bars_after INTEGER NOT NULL CHECK (bars_after BETWEEN 0 AND 7),
        notes TEXT,
        created_at TEXT NOT NULL,
        updated_at TEXT NOT NULL
      );

      CREATE INDEX IF NOT EXISTS idx_fuel_entries_odometer
      ON fuel_entries(odometer_km ASC, recorded_at ASC);

      CREATE TABLE IF NOT EXISTS maintenance_items (
        id INTEGER PRIMARY KEY AUTOINCREMENT,
        category_key TEXT NOT NULL,
        name TEXT NOT NULL,
        is_custom INTEGER NOT NULL DEFAULT 0,
        interval_km REAL CHECK (interval_km IS NULL OR interval_km > 0),
        interval_days INTEGER CHECK (interval_days IS NULL OR interval_days > 0),
        interval_months INTEGER CHECK (interval_months IS NULL OR interval_months > 0),
        due_soon_km REAL CHECK (due_soon_km IS NULL OR due_soon_km >= 0),
        due_soon_days INTEGER CHECK (due_soon_days IS NULL OR due_soon_days >= 0),
        notes TEXT,
        created_at TEXT NOT NULL,
        updated_at TEXT NOT NULL
      );

      CREATE TABLE IF NOT EXISTS maintenance_records (
        id INTEGER PRIMARY KEY AUTOINCREMENT,
        item_id INTEGER NOT NULL,
        service_date TEXT NOT NULL,
        odometer_km REAL NOT NULL CHECK (odometer_km >= 0),
        cost_inr REAL NOT NULL CHECK (cost_inr >= 0),
        workshop TEXT,
        notes TEXT,
        next_due_odometer_km REAL CHECK (next_due_odometer_km IS NULL OR next_due_odometer_km >= 0),
        next_due_date TEXT,
        created_at TEXT NOT NULL,
        updated_at TEXT NOT NULL,
        FOREIGN KEY (item_id) REFERENCES maintenance_items(id) ON DELETE CASCADE
      );

      CREATE INDEX IF NOT EXISTS idx_maintenance_records_item_date
      ON maintenance_records(item_id, service_date DESC, odometer_km DESC);

      CREATE TABLE IF NOT EXISTS repair_records (
        id INTEGER PRIMARY KEY AUTOINCREMENT,
        category TEXT NOT NULL,
        title TEXT NOT NULL,
        description TEXT NOT NULL,
        service_date TEXT NOT NULL,
        odometer_km REAL NOT NULL CHECK (odometer_km >= 0),
        cost_inr REAL CHECK (cost_inr IS NULL OR cost_inr >= 0),
        workshop TEXT,
        part_brand TEXT,
        part_number TEXT,
        notes TEXT,
        next_inspection_date TEXT,
        next_inspection_odometer_km REAL CHECK (next_inspection_odometer_km IS NULL OR next_inspection_odometer_km >= 0),
        created_at TEXT NOT NULL,
        updated_at TEXT NOT NULL
      );

      CREATE INDEX IF NOT EXISTS idx_repair_records_date_odo
      ON repair_records(service_date DESC, odometer_km DESC, id DESC);

      CREATE TABLE IF NOT EXISTS vehicle_documents (
        id INTEGER PRIMARY KEY AUTOINCREMENT,
        category TEXT NOT NULL,
        title TEXT NOT NULL,
        document_number TEXT,
        issue_date TEXT,
        expiry_date TEXT,
        issuing_authority TEXT,
        file_uri TEXT,
        file_name TEXT,
        mime_type TEXT,
        notes TEXT,
        created_at TEXT NOT NULL,
        updated_at TEXT NOT NULL
      );

      CREATE INDEX IF NOT EXISTS idx_vehicle_documents_expiry
      ON vehicle_documents(expiry_date ASC);

      CREATE INDEX IF NOT EXISTS idx_vehicle_documents_category
      ON vehicle_documents(category);

      CREATE TABLE IF NOT EXISTS recent_routes (
        id INTEGER PRIMARY KEY AUTOINCREMENT,
        origin_name TEXT NOT NULL,
        origin_lat REAL NOT NULL,
        origin_lng REAL NOT NULL,
        destination_name TEXT NOT NULL,
        destination_lat REAL NOT NULL,
        destination_lng REAL NOT NULL,
        distance_meters REAL,
        duration_seconds REAL,
        created_at TEXT NOT NULL
      );

      CREATE INDEX IF NOT EXISTS idx_recent_routes_created
      ON recent_routes(created_at DESC);
    `);

    // Seed built-in maintenance categories idempotently with unconfigured (NULL) intervals.
    const existingMaintenance = await db.getAllAsync<{ category_key: string }>(
      `SELECT category_key FROM maintenance_items WHERE is_custom = 0`
    );
    const existingCategoryKeys = new Set(
      existingMaintenance.map((row) => row.category_key)
    );
    const seedNow = new Date().toISOString();

    for (const category of DEFAULT_MAINTENANCE_ITEMS) {
      if (!existingCategoryKeys.has(category.key)) {
        await db.runAsync(
          `INSERT INTO maintenance_items
            (category_key, name, is_custom, interval_km, interval_days, interval_months, due_soon_km, due_soon_days, notes, created_at, updated_at)
           VALUES (?, ?, 0, NULL, NULL, NULL, NULL, NULL, NULL, ?, ?)`,
          category.key,
          category.label,
          seedNow,
          seedNow
        );
      }
    }

    // Safely add expanded Garage fields to existing databases.
    const bikeColumns = await db.getAllAsync<{ name: string }>(
      'PRAGMA table_info(bike_profile)'
    );

    const existingColumns = new Set(
      bikeColumns.map((column) => column.name)
    );

    const newColumns: Record<string, string> = {
      photo_uri: 'TEXT',
      nickname: 'TEXT',
      rto: 'TEXT',
      purchase_price: 'REAL',
      engine_cc: 'INTEGER',
      fuel_type: 'TEXT',
      transmission: 'TEXT',
      insurance_provider: 'TEXT',
      insurance_policy_number: 'TEXT',
      puc_certificate_number: 'TEXT',
      notes: 'TEXT',
    };

    for (const [column, definition] of Object.entries(newColumns)) {
      if (!existingColumns.has(column)) {
        await db.execAsync(
          `ALTER TABLE bike_profile ADD COLUMN ${column} ${definition}`
        );
      }
    }

    database = db;
    return db;
  })().catch((error) => {
    initializationPromise = null;
    database = null;
    throw error;
  });

  return initializationPromise;
}

export async function createRide(): Promise<number> {
  const db = await getRideDatabase();

  const result = await db.runAsync(
    `INSERT INTO rides (started_at, status)
     VALUES (?, 'active')`,
    new Date().toISOString()
  );

  return result.lastInsertRowId;
}

export async function saveRideLocation(
  rideId: number,
  location: {
    latitude: number;
    longitude: number;
    altitude: number | null;
    accuracy: number | null;
    speed: number | null;
    timestamp: number;
  }
): Promise<void> {
  const db = await getRideDatabase();

  await db.runAsync(
    `INSERT INTO ride_locations
     (ride_id, latitude, longitude, altitude, accuracy, speed, recorded_at)
     VALUES (?, ?, ?, ?, ?, ?, ?)`,
    rideId,
    location.latitude,
    location.longitude,
    location.altitude,
    location.accuracy,
    location.speed,
    new Date(location.timestamp).toISOString()
  );
}

export async function getAllRides() {
  const db = await getRideDatabase();

  return db.getAllAsync(
    `SELECT * FROM rides ORDER BY started_at DESC`
  );
}

export async function getActiveRideId(): Promise<number | null> {
  const db = await getRideDatabase();

  const ride = await db.getFirstAsync<{ id: number }>(
    `SELECT id FROM rides
     WHERE status = 'active'
     ORDER BY id DESC
     LIMIT 1`
  );

  return ride?.id ?? null;
}

export async function getLastRideLocation(rideId: number) {
  const db = await getRideDatabase();

  return db.getFirstAsync<{
    latitude: number;
    longitude: number;
  }>(
    `SELECT latitude, longitude
     FROM ride_locations
     WHERE ride_id = ?
     ORDER BY id DESC
     LIMIT 1`,
    rideId
  );
}

export async function updateRideDistance(
  rideId: number,
  additionalDistance: number
): Promise<void> {
  const db = await getRideDatabase();

  await db.runAsync(
    `UPDATE rides
     SET total_distance_meters = total_distance_meters + ?
     WHERE id = ?`,
    additionalDistance,
    rideId
  );
}

export async function finishRide(rideId: number): Promise<void> {
  const db = await getRideDatabase();

  const ride = await db.getFirstAsync<{ started_at: string }>(
    `SELECT started_at FROM rides WHERE id = ? AND status = 'active'`,
    rideId
  );

  if (!ride) {
    return;
  }

  const endedAt = new Date();
  const startedAt = new Date(ride.started_at);

  const durationSeconds = Math.max(
    0,
    Math.floor((endedAt.getTime() - startedAt.getTime()) / 1000)
  );

  await db.runAsync(
    `UPDATE rides
     SET ended_at = ?, duration_seconds = ?, status = 'completed'
     WHERE id = ?`,
    endedAt.toISOString(),
    durationSeconds,
    rideId
  );
}

export async function getRideById(rideId: number) {
  const db = await getRideDatabase();

  return db.getFirstAsync<{
    id: number;
    started_at: string;
    ended_at: string | null;
    total_distance_meters: number;
    duration_seconds: number;
    status: string;
  }>(
    `SELECT * FROM rides WHERE id = ?`,
    rideId
  );
}

export async function getRideLocations(rideId: number) {
  const db = await getRideDatabase();

  return db.getAllAsync<{
    latitude: number;
    longitude: number;
    altitude: number | null;
    accuracy: number | null;
    speed: number | null;
    recorded_at: string;
  }>(
    `SELECT latitude, longitude, altitude, accuracy, speed, recorded_at
     FROM ride_locations
     WHERE ride_id = ?
     ORDER BY id ASC`,
    rideId
  );
}

/**
 * Fetches GPS speed samples scoped strictly to the specified ride ID and computes
 * per-ride moving average speed and top speed (km/h).
 */
export async function getRideSpeedAnalytics(
  rideId: number
): Promise<RideSpeedAnalytics> {
  const db = await getRideDatabase();

  const samples = await db.getAllAsync<{
    speed: number | null;
    accuracy: number | null;
  }>(
    `SELECT speed, accuracy
     FROM ride_locations
     WHERE ride_id = ?
       AND speed IS NOT NULL
     ORDER BY id ASC`,
    rideId
  );

  return calculateRideSpeedAnalytics(samples);
}

export async function deleteRide(rideId: number): Promise<void> {
  const db = await getRideDatabase();

  await db.runAsync(
    `DELETE FROM rides WHERE id = ? AND status != 'active'`,
    rideId
  );
}

export type BikeProfile = {
  id: number;
  bike_name: string;
  brand: string;
  variant: string;
  colour: string;
  registration_number: string | null;
  purchase_date: string | null;
  odometer_km: number;
  insurance_expiry: string | null;
  puc_expiry: string | null;
  updated_at: string;
  photo_uri: string | null;
  nickname: string | null;
  rto: string | null;
  purchase_price: number | null;
  engine_cc: number | null;
  fuel_type: string | null;
  transmission: string | null;
  insurance_provider: string | null;
  insurance_policy_number: string | null;
  puc_certificate_number: string | null;
  notes: string | null;
};

export type BikeProfileUpdate = {
  bike_name: string;
  brand: string;
  variant: string;
  colour: string;
  registration_number: string | null;
  purchase_date: string | null;
  odometer_km: number;
  insurance_expiry: string | null;
  puc_expiry: string | null;
  photo_uri: string | null;
  nickname: string | null;
  rto: string | null;
  purchase_price: number | null;
  engine_cc: number | null;
  fuel_type: string | null;
  transmission: string | null;
  insurance_provider: string | null;
  insurance_policy_number: string | null;
  puc_certificate_number: string | null;
  notes: string | null;
};

export async function getBikeProfile(): Promise<BikeProfile | null> {
  const db = await getRideDatabase();

  return db.getFirstAsync<BikeProfile>(
    `SELECT * FROM bike_profile WHERE id = 1`
  );
}

export async function updateBikeProfile(
  profile: BikeProfileUpdate
): Promise<void> {
  const db = await getRideDatabase();

  await db.runAsync(
    `UPDATE bike_profile SET
      bike_name = ?,
      brand = ?,
      variant = ?,
      colour = ?,
      registration_number = ?,
      purchase_date = ?,
      odometer_km = ?,
      insurance_expiry = ?,
      puc_expiry = ?,
      photo_uri = ?,
      nickname = ?,
      rto = ?,
      purchase_price = ?,
      engine_cc = ?,
      fuel_type = ?,
      transmission = ?,
      insurance_provider = ?,
      insurance_policy_number = ?,
      puc_certificate_number = ?,
      notes = ?,
      updated_at = ?
     WHERE id = 1`,
    profile.bike_name,
    profile.brand,
    profile.variant,
    profile.colour,
    profile.registration_number,
    profile.purchase_date,
    profile.odometer_km,
    profile.insurance_expiry,
    profile.puc_expiry,
    profile.photo_uri,
    profile.nickname,
    profile.rto,
    profile.purchase_price,
    profile.engine_cc,
    profile.fuel_type,
    profile.transmission,
    profile.insurance_provider,
    profile.insurance_policy_number,
    profile.puc_certificate_number,
    profile.notes,
    new Date().toISOString()
  );
}

export type RideStats = {
  totalRides: number;
  totalDistanceMeters: number;
};

export async function getRideStats(): Promise<RideStats> {
  const db = await getRideDatabase();

  const stats = await db.getFirstAsync<{
    total_rides: number;
    total_distance: number;
  }>(
    `SELECT
       COUNT(*) AS total_rides,
       COALESCE(SUM(total_distance_meters), 0) AS total_distance
     FROM rides
     WHERE status = 'completed'`
  );

  return {
    totalRides: stats?.total_rides ?? 0,
    totalDistanceMeters: stats?.total_distance ?? 0,
  };
}

export type RecentRide = {
  id: number;
  started_at: string;
  total_distance_meters: number;
  duration_seconds: number;
};

export async function getRecentRide(): Promise<RecentRide | null> {
  const db = await getRideDatabase();

  return db.getFirstAsync<RecentRide>(
    `SELECT id, started_at, total_distance_meters, duration_seconds
     FROM rides
     WHERE status = 'completed'
     ORDER BY ended_at DESC
     LIMIT 1`
  );
}


export type RideAnalytics = {
  totalRides: number;
  totalDistanceMeters: number;
  totalDurationSeconds: number;
  averageSpeedKmh: number;
  longestRide: {
    id: number;
    distanceMeters: number;
  } | null;
  longestDuration: {
    id: number;
    durationSeconds: number;
  } | null;
  highestSpeedKmh: number;
};

export async function getRideAnalytics(): Promise<RideAnalytics> {
  const db = await getRideDatabase();

  const stats = await db.getFirstAsync<{
    total_rides: number;
    total_distance: number;
    total_duration: number;
  }>(`
    SELECT
      COUNT(*) AS total_rides,
      COALESCE(SUM(total_distance_meters), 0) AS total_distance,
      COALESCE(SUM(duration_seconds), 0) AS total_duration
    FROM rides
    WHERE status = 'completed'
  `);

  const longestRide = await db.getFirstAsync<{
    id: number;
    total_distance_meters: number;
  }>(`
    SELECT id, total_distance_meters
    FROM rides
    WHERE status = 'completed'
    ORDER BY total_distance_meters DESC
    LIMIT 1
  `);

  const longestDuration = await db.getFirstAsync<{
    id: number;
    duration_seconds: number;
  }>(`
    SELECT id, duration_seconds
    FROM rides
    WHERE status = 'completed'
    ORDER BY duration_seconds DESC
    LIMIT 1
  `);

  const highestSpeed = await db.getFirstAsync<{
    highest_speed: number | null;
  }>(`
    SELECT MAX(speed)
    AS highest_speed
    FROM ride_locations
    INNER JOIN rides ON rides.id = ride_locations.ride_id
    WHERE rides.status = 'completed'
      AND ride_locations.speed IS NOT NULL
      AND ride_locations.speed >= 0
  `);

  const totalDistance = stats?.total_distance ?? 0;
  const totalDuration = stats?.total_duration ?? 0;

  return {
    totalRides: stats?.total_rides ?? 0,
    totalDistanceMeters: totalDistance,
    totalDurationSeconds: totalDuration,

    averageSpeedKmh:
      totalDuration > 0
        ? (totalDistance / totalDuration) * 3.6
        : 0,

    longestRide: longestRide
      ? {
          id: longestRide.id,
          distanceMeters: longestRide.total_distance_meters,
        }
      : null,

    longestDuration: longestDuration
      ? {
          id: longestDuration.id,
          durationSeconds: longestDuration.duration_seconds,
        }
      : null,

    highestSpeedKmh:
      highestSpeed?.highest_speed != null
        ? highestSpeed.highest_speed * 3.6
        : 0,
  };
}

export type FuelEntry = {
  id: number;
  recorded_at: string;
  amount_inr: number;
  price_per_litre: number;
  litres: number;
  odometer_km: number;
  bars_before: number;
  bars_after: number;
  notes: string | null;
  created_at: string;
  updated_at: string;
};

export type FuelEntryInput = {
  recorded_at?: string;
  amount_inr: number;
  price_per_litre: number;
  litres: number;
  odometer_km: number;
  bars_before: number;
  bars_after: number;
  notes?: string | null;
};

export async function createFuelEntry(input: FuelEntryInput): Promise<number> {
  const db = await getRideDatabase();
  const now = new Date().toISOString();
  const recordedAt = input.recorded_at ?? now;

  const result = await db.runAsync(
    `INSERT INTO fuel_entries
      (recorded_at, amount_inr, price_per_litre, litres, odometer_km, bars_before, bars_after, notes, created_at, updated_at)
     VALUES (?, ?, ?, ?, ?, ?, ?, ?, ?, ?)`,
    recordedAt,
    input.amount_inr,
    input.price_per_litre,
    input.litres,
    input.odometer_km,
    input.bars_before,
    input.bars_after,
    input.notes ?? null,
    now,
    now
  );

  return result.lastInsertRowId;
}

export async function getAllFuelEntries(): Promise<FuelEntry[]> {
  const db = await getRideDatabase();

  return db.getAllAsync<FuelEntry>(
    `SELECT * FROM fuel_entries
     ORDER BY recorded_at DESC, id DESC`
  );
}

export async function getFuelEntryById(id: number): Promise<FuelEntry | null> {
  const db = await getRideDatabase();

  return db.getFirstAsync<FuelEntry>(
    `SELECT * FROM fuel_entries WHERE id = ?`,
    id
  );
}

export async function updateFuelEntry(
  id: number,
  input: FuelEntryInput
): Promise<void> {
  const db = await getRideDatabase();
  const now = new Date().toISOString();

  await db.runAsync(
    `UPDATE fuel_entries SET
      amount_inr = ?,
      price_per_litre = ?,
      litres = ?,
      odometer_km = ?,
      bars_before = ?,
      bars_after = ?,
      notes = ?,
      updated_at = ?
     WHERE id = ?`,
    input.amount_inr,
    input.price_per_litre,
    input.litres,
    input.odometer_km,
    input.bars_before,
    input.bars_after,
    input.notes ?? null,
    now,
    id
  );
}

export async function deleteFuelEntry(id: number): Promise<void> {
  const db = await getRideDatabase();

  await db.runAsync(`DELETE FROM fuel_entries WHERE id = ?`, id);
}

/**
 * Read-only query summing completed GPS ride distance after a given ISO timestamp.
 * Used only to suggest an editable odometer reading on new fuel entries.
 */
export async function getCompletedRideDistanceSince(
  sinceIso: string | null
): Promise<{ distanceMeters: number; rideCount: number }> {
  const db = await getRideDatabase();

  if (sinceIso) {
    const row = await db.getFirstAsync<{
      distance_meters: number;
      ride_count: number;
    }>(
      `SELECT
         COALESCE(SUM(total_distance_meters), 0) AS distance_meters,
         COUNT(*) AS ride_count
       FROM rides
       WHERE status = 'completed'
         AND COALESCE(ended_at, started_at) > ?`,
      sinceIso
    );

    return {
      distanceMeters: row?.distance_meters ?? 0,
      rideCount: row?.ride_count ?? 0,
    };
  }

  const row = await db.getFirstAsync<{
    distance_meters: number;
    ride_count: number;
  }>(
    `SELECT
       COALESCE(SUM(total_distance_meters), 0) AS distance_meters,
       COUNT(*) AS ride_count
     FROM rides
     WHERE status = 'completed'`
  );

  return {
    distanceMeters: row?.distance_meters ?? 0,
    rideCount: row?.ride_count ?? 0,
  };
}

/**
 * Read-only lookup for the highest/latest manual odometer entry recorded in Fuel & Mileage.
 */
export async function getLatestFuelOdometer(): Promise<{
  odometer_km: number;
  recorded_at: string;
} | null> {
  const db = await getRideDatabase();

  return db.getFirstAsync<{
    odometer_km: number;
    recorded_at: string;
  }>(
    `SELECT odometer_km, recorded_at
     FROM fuel_entries
     ORDER BY odometer_km DESC, recorded_at DESC, id DESC
     LIMIT 1`
  );
}

export type MaintenanceItem = {
  id: number;
  category_key: string;
  name: string;
  is_custom: number;
  interval_km: number | null;
  interval_days: number | null;
  interval_months: number | null;
  due_soon_km: number | null;
  due_soon_days: number | null;
  notes: string | null;
  created_at: string;
  updated_at: string;
};

export type MaintenanceItemIntervalUpdate = {
  name?: string;
  interval_km: number | null;
  interval_days: number | null;
  interval_months: number | null;
  due_soon_km: number | null;
  due_soon_days: number | null;
  notes: string | null;
};

export type MaintenanceRecord = {
  id: number;
  item_id: number;
  service_date: string;
  odometer_km: number;
  cost_inr: number;
  workshop: string | null;
  notes: string | null;
  next_due_odometer_km: number | null;
  next_due_date: string | null;
  created_at: string;
  updated_at: string;
};

export type MaintenanceRecordInput = {
  item_id: number;
  service_date: string;
  odometer_km: number;
  cost_inr: number;
  workshop?: string | null;
  notes?: string | null;
  next_due_odometer_km?: number | null;
  next_due_date?: string | null;
};

export async function getAllMaintenanceItems(): Promise<MaintenanceItem[]> {
  const db = await getRideDatabase();

  return db.getAllAsync<MaintenanceItem>(
    `SELECT * FROM maintenance_items ORDER BY is_custom ASC, id ASC`
  );
}

export async function getMaintenanceItemById(
  id: number
): Promise<MaintenanceItem | null> {
  const db = await getRideDatabase();

  return db.getFirstAsync<MaintenanceItem>(
    `SELECT * FROM maintenance_items WHERE id = ?`,
    id
  );
}

export async function createCustomMaintenanceItem(input: {
  name: string;
  interval_km?: number | null;
  interval_days?: number | null;
  interval_months?: number | null;
  due_soon_km?: number | null;
  due_soon_days?: number | null;
  notes?: string | null;
}): Promise<number> {
  const db = await getRideDatabase();
  const now = new Date().toISOString();

  const result = await db.runAsync(
    `INSERT INTO maintenance_items
      (category_key, name, is_custom, interval_km, interval_days, interval_months, due_soon_km, due_soon_days, notes, created_at, updated_at)
     VALUES ('custom', ?, 1, ?, ?, ?, ?, ?, ?, ?, ?)`,
    input.name.trim(),
    input.interval_km ?? null,
    input.interval_days ?? null,
    input.interval_months ?? null,
    input.due_soon_km ?? null,
    input.due_soon_days ?? null,
    input.notes ?? null,
    now,
    now
  );

  return result.lastInsertRowId;
}

export async function updateMaintenanceItemInterval(
  id: number,
  input: MaintenanceItemIntervalUpdate
): Promise<void> {
  const db = await getRideDatabase();
  const now = new Date().toISOString();

  if (input.name !== undefined) {
    await db.runAsync(
      `UPDATE maintenance_items SET
        name = ?,
        interval_km = ?,
        interval_days = ?,
        interval_months = ?,
        due_soon_km = ?,
        due_soon_days = ?,
        notes = ?,
        updated_at = ?
       WHERE id = ?`,
      input.name.trim(),
      input.interval_km,
      input.interval_days,
      input.interval_months,
      input.due_soon_km,
      input.due_soon_days,
      input.notes,
      now,
      id
    );
    return;
  }

  await db.runAsync(
    `UPDATE maintenance_items SET
      interval_km = ?,
      interval_days = ?,
      interval_months = ?,
      due_soon_km = ?,
      due_soon_days = ?,
      notes = ?,
      updated_at = ?
     WHERE id = ?`,
    input.interval_km,
    input.interval_days,
    input.interval_months,
    input.due_soon_km,
    input.due_soon_days,
    input.notes,
    now,
    id
  );
}

export async function deleteCustomMaintenanceItem(id: number): Promise<void> {
  const db = await getRideDatabase();

  await db.runAsync(
    `DELETE FROM maintenance_items WHERE id = ? AND is_custom = 1`,
    id
  );
}

export async function getAllMaintenanceRecords(): Promise<MaintenanceRecord[]> {
  const db = await getRideDatabase();

  return db.getAllAsync<MaintenanceRecord>(
    `SELECT * FROM maintenance_records
     ORDER BY service_date DESC, odometer_km DESC, id DESC`
  );
}

export async function getMaintenanceRecordsByItemId(
  itemId: number
): Promise<MaintenanceRecord[]> {
  const db = await getRideDatabase();

  return db.getAllAsync<MaintenanceRecord>(
    `SELECT * FROM maintenance_records
     WHERE item_id = ?
     ORDER BY service_date DESC, odometer_km DESC, id DESC`,
    itemId
  );
}

export async function createMaintenanceRecord(
  input: MaintenanceRecordInput
): Promise<number> {
  const db = await getRideDatabase();
  const now = new Date().toISOString();

  const result = await db.runAsync(
    `INSERT INTO maintenance_records
      (item_id, service_date, odometer_km, cost_inr, workshop, notes, next_due_odometer_km, next_due_date, created_at, updated_at)
     VALUES (?, ?, ?, ?, ?, ?, ?, ?, ?, ?)`,
    input.item_id,
    input.service_date,
    input.odometer_km,
    input.cost_inr,
    input.workshop ?? null,
    input.notes ?? null,
    input.next_due_odometer_km ?? null,
    input.next_due_date ?? null,
    now,
    now
  );

  return result.lastInsertRowId;
}

export async function updateMaintenanceRecord(
  id: number,
  input: MaintenanceRecordInput
): Promise<void> {
  const db = await getRideDatabase();
  const now = new Date().toISOString();

  await db.runAsync(
    `UPDATE maintenance_records SET
      item_id = ?,
      service_date = ?,
      odometer_km = ?,
      cost_inr = ?,
      workshop = ?,
      notes = ?,
      next_due_odometer_km = ?,
      next_due_date = ?,
      updated_at = ?
     WHERE id = ?`,
    input.item_id,
    input.service_date,
    input.odometer_km,
    input.cost_inr,
    input.workshop ?? null,
    input.notes ?? null,
    input.next_due_odometer_km ?? null,
    input.next_due_date ?? null,
    now,
    id
  );
}

export async function deleteMaintenanceRecord(id: number): Promise<void> {
  const db = await getRideDatabase();

  await db.runAsync(`DELETE FROM maintenance_records WHERE id = ?`, id);
}

export type RepairRecord = {
  id: number;
  category: string;
  title: string;
  description: string;
  service_date: string;
  odometer_km: number;
  cost_inr: number | null;
  workshop: string | null;
  part_brand: string | null;
  part_number: string | null;
  notes: string | null;
  next_inspection_date: string | null;
  next_inspection_odometer_km: number | null;
  created_at: string;
  updated_at: string;
};

export type RepairRecordInput = {
  category: string;
  title: string;
  description: string;
  service_date: string;
  odometer_km: number;
  cost_inr?: number | null;
  workshop?: string | null;
  part_brand?: string | null;
  part_number?: string | null;
  notes?: string | null;
  next_inspection_date?: string | null;
  next_inspection_odometer_km?: number | null;
};

export async function createRepairRecord(
  input: RepairRecordInput
): Promise<number> {
  const db = await getRideDatabase();
  const now = new Date().toISOString();

  const result = await db.runAsync(
    `INSERT INTO repair_records
      (category, title, description, service_date, odometer_km, cost_inr, workshop, part_brand, part_number, notes, next_inspection_date, next_inspection_odometer_km, created_at, updated_at)
     VALUES (?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?)`,
    input.category,
    input.title,
    input.description,
    input.service_date,
    input.odometer_km,
    input.cost_inr ?? null,
    input.workshop ?? null,
    input.part_brand ?? null,
    input.part_number ?? null,
    input.notes ?? null,
    input.next_inspection_date ?? null,
    input.next_inspection_odometer_km ?? null,
    now,
    now
  );

  return result.lastInsertRowId;
}

export async function getAllRepairRecords(): Promise<RepairRecord[]> {
  const db = await getRideDatabase();

  return db.getAllAsync<RepairRecord>(
    `SELECT * FROM repair_records
     ORDER BY service_date DESC, odometer_km DESC, id DESC`
  );
}

export async function getRepairRecordById(
  id: number
): Promise<RepairRecord | null> {
  const db = await getRideDatabase();

  return db.getFirstAsync<RepairRecord>(
    `SELECT * FROM repair_records WHERE id = ?`,
    id
  );
}

export async function updateRepairRecord(
  id: number,
  input: RepairRecordInput
): Promise<void> {
  const db = await getRideDatabase();
  const now = new Date().toISOString();

  await db.runAsync(
    `UPDATE repair_records SET
      category = ?,
      title = ?,
      description = ?,
      service_date = ?,
      odometer_km = ?,
      cost_inr = ?,
      workshop = ?,
      part_brand = ?,
      part_number = ?,
      notes = ?,
      next_inspection_date = ?,
      next_inspection_odometer_km = ?,
      updated_at = ?
     WHERE id = ?`,
    input.category,
    input.title,
    input.description,
    input.service_date,
    input.odometer_km,
    input.cost_inr ?? null,
    input.workshop ?? null,
    input.part_brand ?? null,
    input.part_number ?? null,
    input.notes ?? null,
    input.next_inspection_date ?? null,
    input.next_inspection_odometer_km ?? null,
    now,
    id
  );
}

export async function deleteRepairRecord(id: number): Promise<void> {
  const db = await getRideDatabase();

  await db.runAsync(`DELETE FROM repair_records WHERE id = ?`, id);
}

export async function getTotalRepairExpenses(): Promise<{
  totalExpensesInr: number;
  repairCount: number;
}> {
  const db = await getRideDatabase();

  const row = await db.getFirstAsync<{
    total_expenses: number;
    repair_count: number;
  }>(
    `SELECT
       COALESCE(SUM(cost_inr), 0) AS total_expenses,
       COUNT(*) AS repair_count
     FROM repair_records`
  );

  return {
    totalExpensesInr: row?.total_expenses ?? 0,
    repairCount: row?.repair_count ?? 0,
  };
}

export type VehicleDocument = {
  id: number;
  category: string;
  title: string;
  document_number: string | null;
  issue_date: string | null;
  expiry_date: string | null;
  issuing_authority: string | null;
  file_uri: string | null;
  file_name: string | null;
  mime_type: string | null;
  notes: string | null;
  created_at: string;
  updated_at: string;
};

export type VehicleDocumentInput = {
  category: string;
  title: string;
  document_number?: string | null;
  issue_date?: string | null;
  expiry_date?: string | null;
  issuing_authority?: string | null;
  file_uri?: string | null;
  file_name?: string | null;
  mime_type?: string | null;
  notes?: string | null;
};

export async function createVehicleDocument(
  input: VehicleDocumentInput
): Promise<number> {
  const db = await getRideDatabase();
  const now = new Date().toISOString();

  const result = await db.runAsync(
    `INSERT INTO vehicle_documents
      (category, title, document_number, issue_date, expiry_date, issuing_authority, file_uri, file_name, mime_type, notes, created_at, updated_at)
     VALUES (?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?)`,
    input.category,
    input.title,
    input.document_number ?? null,
    input.issue_date ?? null,
    input.expiry_date ?? null,
    input.issuing_authority ?? null,
    input.file_uri ?? null,
    input.file_name ?? null,
    input.mime_type ?? null,
    input.notes ?? null,
    now,
    now
  );

  return result.lastInsertRowId;
}

export async function getAllVehicleDocuments(): Promise<VehicleDocument[]> {
  const db = await getRideDatabase();

  return db.getAllAsync<VehicleDocument>(
    `SELECT * FROM vehicle_documents
     ORDER BY updated_at DESC, id DESC`
  );
}

export async function getVehicleDocumentById(
  id: number
): Promise<VehicleDocument | null> {
  const db = await getRideDatabase();

  return db.getFirstAsync<VehicleDocument>(
    `SELECT * FROM vehicle_documents WHERE id = ?`,
    id
  );
}

export async function updateVehicleDocument(
  id: number,
  input: VehicleDocumentInput
): Promise<void> {
  const db = await getRideDatabase();
  const now = new Date().toISOString();

  await db.runAsync(
    `UPDATE vehicle_documents SET
      category = ?,
      title = ?,
      document_number = ?,
      issue_date = ?,
      expiry_date = ?,
      issuing_authority = ?,
      file_uri = ?,
      file_name = ?,
      mime_type = ?,
      notes = ?,
      updated_at = ?
     WHERE id = ?`,
    input.category,
    input.title,
    input.document_number ?? null,
    input.issue_date ?? null,
    input.expiry_date ?? null,
    input.issuing_authority ?? null,
    input.file_uri ?? null,
    input.file_name ?? null,
    input.mime_type ?? null,
    input.notes ?? null,
    now,
    id
  );
}

export async function deleteVehicleDocument(id: number): Promise<void> {
  const db = await getRideDatabase();

  await db.runAsync(`DELETE FROM vehicle_documents WHERE id = ?`, id);
}

/**
 * Loads all completed rides and their GPS speed samples in two batched queries
 * (never N+1) for the Ride Analytics engine.
 */
export async function getCompletedRidesWithSpeedSamples(): Promise<{
  rides: {
    id: number;
    started_at: string;
    ended_at: string | null;
    total_distance_meters: number;
    duration_seconds: number;
    status: string;
  }[];
  speedSamples: {
    ride_id: number;
    speed: number | null;
    accuracy: number | null;
    recorded_at: string;
  }[];
}> {
  const db = await getRideDatabase();

  const [rides, speedSamples] = await Promise.all([
    db.getAllAsync<{
      id: number;
      started_at: string;
      ended_at: string | null;
      total_distance_meters: number;
      duration_seconds: number;
      status: string;
    }>(
      `SELECT id, started_at, ended_at, total_distance_meters, duration_seconds, status
       FROM rides
       WHERE status = 'completed'
       ORDER BY started_at DESC`
    ),
    db.getAllAsync<{
      ride_id: number;
      speed: number | null;
      accuracy: number | null;
      recorded_at: string;
    }>(
      `SELECT rl.ride_id, rl.speed, rl.accuracy, rl.recorded_at
       FROM ride_locations rl
       INNER JOIN rides r ON r.id = rl.ride_id
       WHERE r.status = 'completed'
       ORDER BY rl.ride_id ASC, rl.id ASC`
    ),
  ]);

  return { rides, speedSamples };
}

export type RecentRouteRow = {
  id: number;
  origin_name: string;
  origin_lat: number;
  origin_lng: number;
  destination_name: string;
  destination_lat: number;
  destination_lng: number;
  distance_meters: number | null;
  duration_seconds: number | null;
  created_at: string;
};

export async function saveRecentRoute(input: {
  origin_name: string;
  origin_lat: number;
  origin_lng: number;
  destination_name: string;
  destination_lat: number;
  destination_lng: number;
  distance_meters?: number | null;
  duration_seconds?: number | null;
}): Promise<number> {
  const db = await getRideDatabase();
  const now = new Date().toISOString();

  // Deduplicate identical origin/destination pairs by removing the older entry.
  await db.runAsync(
    `DELETE FROM recent_routes
     WHERE ABS(origin_lat - ?) < 0.0005
       AND ABS(origin_lng - ?) < 0.0005
       AND ABS(destination_lat - ?) < 0.0005
       AND ABS(destination_lng - ?) < 0.0005`,
    input.origin_lat,
    input.origin_lng,
    input.destination_lat,
    input.destination_lng
  );

  const result = await db.runAsync(
    `INSERT INTO recent_routes
      (origin_name, origin_lat, origin_lng, destination_name, destination_lat, destination_lng, distance_meters, duration_seconds, created_at)
     VALUES (?, ?, ?, ?, ?, ?, ?, ?, ?)`,
    input.origin_name,
    input.origin_lat,
    input.origin_lng,
    input.destination_name,
    input.destination_lat,
    input.destination_lng,
    input.distance_meters ?? null,
    input.duration_seconds ?? null,
    now
  );

  return result.lastInsertRowId;
}

export async function getRecentRoutes(limit = 10): Promise<RecentRouteRow[]> {
  const db = await getRideDatabase();

  return db.getAllAsync<RecentRouteRow>(
    `SELECT * FROM recent_routes
     ORDER BY created_at DESC, id DESC
     LIMIT ?`,
    limit
  );
}

export async function deleteRecentRoute(id: number): Promise<void> {
  const db = await getRideDatabase();
  await db.runAsync(`DELETE FROM recent_routes WHERE id = ?`, id);
}
