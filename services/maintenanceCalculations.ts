import { DEFAULT_DUE_SOON_THRESHOLDS } from '../constants/maintenance';

export type MaintenanceStatus =
  | 'OVERDUE'
  | 'DUE SOON'
  | 'GOOD'
  | 'NOT CONFIGURED';

export type MaintenanceItemRecord = {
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

export type MaintenanceServiceRecord = {
  id: number;
  item_id: number;
  service_date: string; // YYYY-MM-DD
  odometer_km: number;
  cost_inr: number;
  workshop: string | null;
  notes: string | null;
  next_due_odometer_km: number | null;
  next_due_date: string | null; // YYYY-MM-DD
  created_at: string;
  updated_at: string;
};

export type OdometerSource = {
  odometerKm: number | null;
  sourceLabel: string;
  recordedAt: string | null;
};

type ConditionEvaluation = 'OVERDUE' | 'DUE SOON' | 'GOOD' | 'UNKNOWN' | 'NONE';

export type MaintenanceItemEvaluation = {
  item: MaintenanceItemRecord;
  status: MaintenanceStatus;
  statusReason: string;
  trigger: 'distance' | 'time' | 'both' | null;
  hasConfiguredInterval: boolean;
  lastRecord: MaintenanceServiceRecord | null;
  recordCount: number;
  totalCostInr: number;
  nextDueOdometerKm: number | null;
  remainingKm: number | null;
  nextDueDate: string | null;
  remainingDays: number | null;
  distanceStatus: ConditionEvaluation;
  timeStatus: ConditionEvaluation;
};

export type MaintenanceDashboardSummary = {
  overallStatus: MaintenanceStatus;
  overallSummary: string;
  totalItems: number;
  overdueCount: number;
  dueSoonCount: number;
  goodCount: number;
  notConfiguredCount: number;
  totalExpensesInr: number;
  lastServiceDate: string | null;
  lastServiceOdometerKm: number | null;
  currentOdometer: OdometerSource;
  items: MaintenanceItemEvaluation[];
  overdueItems: MaintenanceItemEvaluation[];
  dueSoonItems: MaintenanceItemEvaluation[];
};

export type MaintenanceRecordDraft = {
  itemId: number | null;
  serviceDate: string;
  odometerKm: string;
  costInr: string;
  workshop: string;
  notes: string;
  nextDueOdometerKm: string;
  nextDueDate: string;
};

export type MaintenanceIntervalDraft = {
  intervalKm: string;
  intervalDays: string;
  intervalMonths: string;
  dueSoonKm: string;
  dueSoonDays: string;
  notes: string;
};

const ISO_DATE_REGEX = /^\d{4}-\d{2}-\d{2}$/;

export function getTodayIsoDate(now: Date = new Date()): string {
  const year = now.getFullYear();
  const month = String(now.getMonth() + 1).padStart(2, '0');
  const day = String(now.getDate()).padStart(2, '0');
  return `${year}-${month}-${day}`;
}

export function isValidIsoDate(value: string): boolean {
  if (!ISO_DATE_REGEX.test(value)) return false;
  const [y, m, d] = value.split('-').map(Number);
  const date = new Date(Date.UTC(y, m - 1, d));
  return (
    date.getUTCFullYear() === y &&
    date.getUTCMonth() === m - 1 &&
    date.getUTCDate() === d
  );
}

function parseUtcDate(isoDate: string): Date | null {
  if (!isValidIsoDate(isoDate)) return null;
  const [y, m, d] = isoDate.split('-').map(Number);
  return new Date(Date.UTC(y, m - 1, d));
}

function formatUtcDate(date: Date): string {
  const year = date.getUTCFullYear();
  const month = String(date.getUTCMonth() + 1).padStart(2, '0');
  const day = String(date.getUTCDate()).padStart(2, '0');
  return `${year}-${month}-${day}`;
}

export function addDaysToIsoDate(isoDate: string, days: number): string | null {
  const base = parseUtcDate(isoDate);
  if (!base || !Number.isFinite(days)) return null;
  base.setUTCDate(base.getUTCDate() + Math.round(days));
  return formatUtcDate(base);
}

export function addMonthsToIsoDate(
  isoDate: string,
  months: number
): string | null {
  const base = parseUtcDate(isoDate);
  if (!base || !Number.isFinite(months)) return null;

  const targetDay = base.getUTCDate();
  const targetMonth = base.getUTCMonth() + Math.round(months);
  const result = new Date(Date.UTC(base.getUTCFullYear(), targetMonth, 1));
  const lastDayOfMonth = new Date(
    Date.UTC(result.getUTCFullYear(), result.getUTCMonth() + 1, 0)
  ).getUTCDate();

  result.setUTCDate(Math.min(targetDay, lastDayOfMonth));
  return formatUtcDate(result);
}

export function diffDaysIso(fromIso: string, toIso: string): number | null {
  const from = parseUtcDate(fromIso);
  const to = parseUtcDate(toIso);
  if (!from || !to) return null;
  const msPerDay = 24 * 60 * 60 * 1000;
  return Math.round((to.getTime() - from.getTime()) / msPerDay);
}

/**
 * Selects the latest reliable manual odometer reading.
 * Prefers manual Fuel module entries, then manual maintenance records,
 * then Garage bike profile odometer (if > 0).
 * Never uses GPS distance as an odometer reading.
 */
export function resolveReliableOdometer(params: {
  latestFuelOdometerKm: number | null;
  latestFuelRecordedAt?: string | null;
  latestMaintenanceOdometerKm: number | null;
  latestMaintenanceDate?: string | null;
  garageOdometerKm: number | null;
}): OdometerSource {
  if (
    params.latestFuelOdometerKm !== null &&
    Number.isFinite(params.latestFuelOdometerKm) &&
    params.latestFuelOdometerKm >= 0
  ) {
    // If a later manual service record has a strictly higher odometer, prefer that manual reading.
    if (
      params.latestMaintenanceOdometerKm !== null &&
      Number.isFinite(params.latestMaintenanceOdometerKm) &&
      params.latestMaintenanceOdometerKm > params.latestFuelOdometerKm
    ) {
      return {
        odometerKm: params.latestMaintenanceOdometerKm,
        sourceLabel: 'Latest maintenance record',
        recordedAt: params.latestMaintenanceDate ?? null,
      };
    }

    return {
      odometerKm: params.latestFuelOdometerKm,
      sourceLabel: 'Fuel module odometer',
      recordedAt: params.latestFuelRecordedAt ?? null,
    };
  }

  if (
    params.latestMaintenanceOdometerKm !== null &&
    Number.isFinite(params.latestMaintenanceOdometerKm) &&
    params.latestMaintenanceOdometerKm >= 0
  ) {
    return {
      odometerKm: params.latestMaintenanceOdometerKm,
      sourceLabel: 'Latest maintenance record',
      recordedAt: params.latestMaintenanceDate ?? null,
    };
  }

  if (
    params.garageOdometerKm !== null &&
    Number.isFinite(params.garageOdometerKm) &&
    params.garageOdometerKm > 0
  ) {
    return {
      odometerKm: params.garageOdometerKm,
      sourceLabel: 'Garage profile odometer',
      recordedAt: null,
    };
  }

  return {
    odometerKm: null,
    sourceLabel: 'No manual odometer available',
    recordedAt: null,
  };
}

function getDueSoonLeadKm(item: MaintenanceItemRecord): number {
  if (item.due_soon_km !== null && item.due_soon_km >= 0) {
    return item.due_soon_km;
  }

  if (item.interval_km !== null && item.interval_km > 0) {
    const computed = Math.round(
      item.interval_km * DEFAULT_DUE_SOON_THRESHOLDS.distanceRatio
    );
    return Math.max(
      DEFAULT_DUE_SOON_THRESHOLDS.minDistanceKm,
      Math.min(DEFAULT_DUE_SOON_THRESHOLDS.maxDistanceKm, computed)
    );
  }

  return DEFAULT_DUE_SOON_THRESHOLDS.explicitDistanceLeadKm;
}

function getDueSoonLeadDays(item: MaintenanceItemRecord): number {
  if (item.due_soon_days !== null && item.due_soon_days >= 0) {
    return item.due_soon_days;
  }
  return DEFAULT_DUE_SOON_THRESHOLDS.timeDays;
}

function sortRecordsNewestFirst(
  records: MaintenanceServiceRecord[]
): MaintenanceServiceRecord[] {
  return [...records].sort((a, b) => {
    const dateDiff = b.service_date.localeCompare(a.service_date);
    if (dateDiff !== 0) return dateDiff;
    const odoDiff = b.odometer_km - a.odometer_km;
    if (Math.abs(odoDiff) > 0.0001) return odoDiff;
    return b.id - a.id;
  });
}

function hasAnyInterval(item: MaintenanceItemRecord): boolean {
  return (
    (item.interval_km !== null && item.interval_km > 0) ||
    (item.interval_days !== null && item.interval_days > 0) ||
    (item.interval_months !== null && item.interval_months > 0)
  );
}

/**
 * Evaluates a single maintenance item against independent distance and time rules.
 *
 * Rules:
 * - Item becomes OVERDUE or DUE SOON when EITHER configured condition is reached.
 * - Never reports GOOD if a configured condition cannot be determined (e.g., missing odometer).
 * - Never invents service intervals when none are configured.
 */
export function evaluateMaintenanceItem(
  item: MaintenanceItemRecord,
  itemRecords: MaintenanceServiceRecord[],
  currentOdometerKm: number | null,
  todayIsoDate: string = getTodayIsoDate()
): MaintenanceItemEvaluation {
  const sorted = sortRecordsNewestFirst(itemRecords);
  const lastRecord = sorted[0] ?? null;
  const totalCostInr = sorted.reduce((sum, rec) => sum + rec.cost_inr, 0);
  const intervalConfigured = hasAnyInterval(item);

  // Determine next due odometer (explicit override on last record takes precedence).
  let nextDueOdometerKm: number | null = null;
  if (lastRecord?.next_due_odometer_km != null) {
    nextDueOdometerKm = lastRecord.next_due_odometer_km;
  } else if (lastRecord && item.interval_km !== null && item.interval_km > 0) {
    nextDueOdometerKm = Number((lastRecord.odometer_km + item.interval_km).toFixed(1));
  }

  // Determine next due date (explicit override on last record takes precedence).
  let nextDueDate: string | null = null;
  if (lastRecord?.next_due_date && isValidIsoDate(lastRecord.next_due_date)) {
    nextDueDate = lastRecord.next_due_date;
  } else if (lastRecord && isValidIsoDate(lastRecord.service_date)) {
    let computed: string | null = lastRecord.service_date;
    let appliedTimeInterval = false;

    if (item.interval_months !== null && item.interval_months > 0) {
      computed = addMonthsToIsoDate(computed, item.interval_months);
      appliedTimeInterval = true;
    }
    if (computed && item.interval_days !== null && item.interval_days > 0) {
      computed = addDaysToIsoDate(computed, item.interval_days);
      appliedTimeInterval = true;
    }

    if (appliedTimeInterval && computed) {
      nextDueDate = computed;
    }
  }

  let distanceStatus: ConditionEvaluation = 'NONE';
  let remainingKm: number | null = null;
  if (nextDueOdometerKm !== null) {
    if (currentOdometerKm === null || !Number.isFinite(currentOdometerKm)) {
      distanceStatus = 'UNKNOWN';
    } else {
      remainingKm = Number((nextDueOdometerKm - currentOdometerKm).toFixed(1));
      const leadKm = getDueSoonLeadKm(item);
      if (remainingKm <= 0) {
        distanceStatus = 'OVERDUE';
      } else if (remainingKm <= leadKm) {
        distanceStatus = 'DUE SOON';
      } else {
        distanceStatus = 'GOOD';
      }
    }
  }

  let timeStatus: ConditionEvaluation = 'NONE';
  let remainingDays: number | null = null;
  if (nextDueDate !== null) {
    const diff = diffDaysIso(todayIsoDate, nextDueDate);
    if (diff === null) {
      timeStatus = 'UNKNOWN';
    } else {
      remainingDays = diff;
      const leadDays = getDueSoonLeadDays(item);
      if (remainingDays <= 0) {
        timeStatus = 'OVERDUE';
      } else if (remainingDays <= leadDays) {
        timeStatus = 'DUE SOON';
      } else {
        timeStatus = 'GOOD';
      }
    }
  }

  // No configured interval and no explicit next-due on last record.
  if (distanceStatus === 'NONE' && timeStatus === 'NONE') {
    const reason = intervalConfigured
      ? 'Log the first completed service to start tracking due reminders.'
      : 'Interval not configured';
    return {
      item,
      status: 'NOT CONFIGURED',
      statusReason: reason,
      trigger: null,
      hasConfiguredInterval: intervalConfigured,
      lastRecord,
      recordCount: sorted.length,
      totalCostInr,
      nextDueOdometerKm: null,
      remainingKm: null,
      nextDueDate: null,
      remainingDays: null,
      distanceStatus,
      timeStatus,
    };
  }

  const getTrigger = (target: 'OVERDUE' | 'DUE SOON') => {
    const dMatch = distanceStatus === target;
    const tMatch = timeStatus === target;
    if (dMatch && tMatch) return 'both' as const;
    if (dMatch) return 'distance' as const;
    if (tMatch) return 'time' as const;
    return null;
  };

  if (distanceStatus === 'OVERDUE' || timeStatus === 'OVERDUE') {
    const trigger = getTrigger('OVERDUE');
    const parts: string[] = [];
    if (distanceStatus === 'OVERDUE' && remainingKm !== null) {
      parts.push(`Overdue by ${Math.abs(remainingKm).toFixed(0)} km`);
    }
    if (timeStatus === 'OVERDUE' && remainingDays !== null) {
      parts.push(
        remainingDays === 0
          ? 'Due today'
          : `Overdue by ${Math.abs(remainingDays)} day${Math.abs(remainingDays) === 1 ? '' : 's'}`
      );
    }
    return {
      item,
      status: 'OVERDUE',
      statusReason: parts.join(' · ') || 'Maintenance overdue',
      trigger,
      hasConfiguredInterval: intervalConfigured || nextDueOdometerKm !== null || nextDueDate !== null,
      lastRecord,
      recordCount: sorted.length,
      totalCostInr,
      nextDueOdometerKm,
      remainingKm,
      nextDueDate,
      remainingDays,
      distanceStatus,
      timeStatus,
    };
  }

  if (distanceStatus === 'DUE SOON' || timeStatus === 'DUE SOON') {
    const trigger = getTrigger('DUE SOON');
    const parts: string[] = [];
    if (distanceStatus === 'DUE SOON' && remainingKm !== null) {
      parts.push(`Due in ${remainingKm.toFixed(0)} km`);
    }
    if (timeStatus === 'DUE SOON' && remainingDays !== null) {
      parts.push(
        `Due in ${remainingDays} day${remainingDays === 1 ? '' : 's'}`
      );
    }
    return {
      item,
      status: 'DUE SOON',
      statusReason: parts.join(' · ') || 'Maintenance due soon',
      trigger,
      hasConfiguredInterval: intervalConfigured || nextDueOdometerKm !== null || nextDueDate !== null,
      lastRecord,
      recordCount: sorted.length,
      totalCostInr,
      nextDueOdometerKm,
      remainingKm,
      nextDueDate,
      remainingDays,
      distanceStatus,
      timeStatus,
    };
  }

  // Never mark an item GOOD when any configured condition cannot be determined.
  if (distanceStatus === 'UNKNOWN' || timeStatus === 'UNKNOWN') {
    const reason =
      distanceStatus === 'UNKNOWN'
        ? 'Manual odometer reading required to evaluate distance reminder.'
        : 'Valid date required to evaluate time reminder.';
    return {
      item,
      status: 'NOT CONFIGURED',
      statusReason: reason,
      trigger: null,
      hasConfiguredInterval: intervalConfigured || nextDueOdometerKm !== null || nextDueDate !== null,
      lastRecord,
      recordCount: sorted.length,
      totalCostInr,
      nextDueOdometerKm,
      remainingKm,
      nextDueDate,
      remainingDays,
      distanceStatus,
      timeStatus,
    };
  }

  const goodParts: string[] = [];
  if (distanceStatus === 'GOOD' && remainingKm !== null) {
    goodParts.push(`${remainingKm.toFixed(0)} km remaining`);
  }
  if (timeStatus === 'GOOD' && remainingDays !== null) {
    goodParts.push(
      `${remainingDays} day${remainingDays === 1 ? '' : 's'} remaining`
    );
  }

  return {
    item,
    status: 'GOOD',
    statusReason: goodParts.join(' · ') || 'On schedule',
    trigger: null,
    hasConfiguredInterval: intervalConfigured || nextDueOdometerKm !== null || nextDueDate !== null,
    lastRecord,
    recordCount: sorted.length,
    totalCostInr,
    nextDueOdometerKm,
    remainingKm,
    nextDueDate,
    remainingDays,
    distanceStatus,
    timeStatus,
  };
}

export function calculateMaintenanceDashboardSummary(
  items: MaintenanceItemRecord[],
  records: MaintenanceServiceRecord[],
  odometerSource: OdometerSource,
  todayIsoDate: string = getTodayIsoDate()
): MaintenanceDashboardSummary {
  const recordsByItem = new Map<number, MaintenanceServiceRecord[]>();
  for (const record of records) {
    const list = recordsByItem.get(record.item_id) ?? [];
    list.push(record);
    recordsByItem.set(record.item_id, list);
  }

  const evaluations = items.map((item) =>
    evaluateMaintenanceItem(
      item,
      recordsByItem.get(item.id) ?? [],
      odometerSource.odometerKm,
      todayIsoDate
    )
  );

  const overdueItems = evaluations.filter((e) => e.status === 'OVERDUE');
  const dueSoonItems = evaluations.filter((e) => e.status === 'DUE SOON');
  const goodItems = evaluations.filter((e) => e.status === 'GOOD');
  const notConfiguredItems = evaluations.filter(
    (e) => e.status === 'NOT CONFIGURED'
  );

  const sortedAllRecords = sortRecordsNewestFirst(records);
  const latestOverallRecord = sortedAllRecords[0] ?? null;
  const totalExpensesInr = records.reduce((sum, rec) => sum + rec.cost_inr, 0);

  let overallStatus: MaintenanceStatus;
  let overallSummary: string;

  if (overdueItems.length > 0) {
    overallStatus = 'OVERDUE';
    overallSummary = `${overdueItems.length} maintenance item${overdueItems.length === 1 ? ' is' : 's are'} overdue.`;
  } else if (dueSoonItems.length > 0) {
    overallStatus = 'DUE SOON';
    overallSummary = `${dueSoonItems.length} maintenance item${dueSoonItems.length === 1 ? ' is' : 's are'} due soon.`;
  } else if (goodItems.length > 0 && notConfiguredItems.length === 0) {
    overallStatus = 'GOOD';
    overallSummary = 'All configured maintenance items are on schedule.';
  } else if (goodItems.length > 0) {
    overallStatus = 'GOOD';
    overallSummary = `${goodItems.length} tracked item${goodItems.length === 1 ? '' : 's'} on schedule. ${notConfiguredItems.length} not yet configured or awaiting data.`;
  } else {
    overallStatus = 'NOT CONFIGURED';
    overallSummary =
      'Configure service intervals from your owner\'s manual and log completed services to enable reminders.';
  }

  return {
    overallStatus,
    overallSummary,
    totalItems: items.length,
    overdueCount: overdueItems.length,
    dueSoonCount: dueSoonItems.length,
    goodCount: goodItems.length,
    notConfiguredCount: notConfiguredItems.length,
    totalExpensesInr,
    lastServiceDate: latestOverallRecord?.service_date ?? null,
    lastServiceOdometerKm: latestOverallRecord?.odometer_km ?? null,
    currentOdometer: odometerSource,
    items: evaluations,
    overdueItems,
    dueSoonItems,
  };
}

export function validateMaintenanceRecordDraft(
  draft: MaintenanceRecordDraft
): {
  valid: boolean;
  errors: string[];
  parsed?: {
    item_id: number;
    service_date: string;
    odometer_km: number;
    cost_inr: number;
    workshop: string | null;
    notes: string | null;
    next_due_odometer_km: number | null;
    next_due_date: string | null;
  };
} {
  const errors: string[] = [];

  if (draft.itemId === null || !Number.isInteger(draft.itemId) || draft.itemId <= 0) {
    errors.push('Select a maintenance category.');
  }

  const serviceDate = draft.serviceDate.trim();
  if (!isValidIsoDate(serviceDate)) {
    errors.push('Enter service date in YYYY-MM-DD format.');
  }

  const odometer = Number(draft.odometerKm.trim());
  if (draft.odometerKm.trim() === '' || !Number.isFinite(odometer) || odometer < 0) {
    errors.push('Enter a valid non-negative odometer reading (km).');
  }

  const cost = Number(draft.costInr.trim() || '0');
  if (!Number.isFinite(cost) || cost < 0) {
    errors.push('Enter a valid non-negative cost in INR.');
  }

  let nextDueOdometer: number | null = null;
  if (draft.nextDueOdometerKm.trim() !== '') {
    const parsedNextOdo = Number(draft.nextDueOdometerKm.trim());
    if (!Number.isFinite(parsedNextOdo) || parsedNextOdo < 0) {
      errors.push('Next due odometer must be a valid non-negative number.');
    } else if (Number.isFinite(odometer) && parsedNextOdo <= odometer) {
      errors.push('Next due odometer should be higher than the service odometer.');
    } else {
      nextDueOdometer = Number(parsedNextOdo.toFixed(1));
    }
  }

  let nextDueDate: string | null = null;
  if (draft.nextDueDate.trim() !== '') {
    const trimmedDate = draft.nextDueDate.trim();
    if (!isValidIsoDate(trimmedDate)) {
      errors.push('Next due date must be in YYYY-MM-DD format.');
    } else {
      nextDueDate = trimmedDate;
    }
  }

  if (errors.length > 0) {
    return { valid: false, errors };
  }

  return {
    valid: true,
    errors: [],
    parsed: {
      item_id: draft.itemId as number,
      service_date: serviceDate,
      odometer_km: Number(odometer.toFixed(1)),
      cost_inr: Number(cost.toFixed(2)),
      workshop: draft.workshop.trim() || null,
      notes: draft.notes.trim() || null,
      next_due_odometer_km: nextDueOdometer,
      next_due_date: nextDueDate,
    },
  };
}

export function validateIntervalDraft(draft: MaintenanceIntervalDraft): {
  valid: boolean;
  errors: string[];
  parsed?: {
    interval_km: number | null;
    interval_days: number | null;
    interval_months: number | null;
    due_soon_km: number | null;
    due_soon_days: number | null;
    notes: string | null;
  };
} {
  const errors: string[] = [];

  const parseOptionalPositive = (
    raw: string,
    label: string,
    integerOnly: boolean
  ): number | null => {
    const trimmed = raw.trim();
    if (trimmed === '') return null;
    const value = Number(trimmed);
    if (!Number.isFinite(value) || value <= 0) {
      errors.push(`${label} must be greater than 0.`);
      return null;
    }
    if (integerOnly && !Number.isInteger(value)) {
      errors.push(`${label} must be a whole number.`);
      return null;
    }
    return value;
  };

  const parseOptionalNonNegative = (
    raw: string,
    label: string,
    integerOnly: boolean
  ): number | null => {
    const trimmed = raw.trim();
    if (trimmed === '') return null;
    const value = Number(trimmed);
    if (!Number.isFinite(value) || value < 0) {
      errors.push(`${label} cannot be negative.`);
      return null;
    }
    if (integerOnly && !Number.isInteger(value)) {
      errors.push(`${label} must be a whole number.`);
      return null;
    }
    return value;
  };

  const intervalKm = parseOptionalPositive(draft.intervalKm, 'Distance interval', false);
  const intervalDays = parseOptionalPositive(draft.intervalDays, 'Days interval', true);
  const intervalMonths = parseOptionalPositive(draft.intervalMonths, 'Months interval', true);
  const dueSoonKm = parseOptionalNonNegative(draft.dueSoonKm, 'Due-soon km', false);
  const dueSoonDays = parseOptionalNonNegative(draft.dueSoonDays, 'Due-soon days', true);

  if (errors.length > 0) {
    return { valid: false, errors };
  }

  return {
    valid: true,
    errors: [],
    parsed: {
      interval_km: intervalKm,
      interval_days: intervalDays,
      interval_months: intervalMonths,
      due_soon_km: dueSoonKm,
      due_soon_days: dueSoonDays,
      notes: draft.notes.trim() || null,
    },
  };
}

export function formatIntervalSummary(item: MaintenanceItemRecord): string {
  const parts: string[] = [];
  if (item.interval_km !== null && item.interval_km > 0) {
    parts.push(`Every ${item.interval_km.toLocaleString('en-IN')} km`);
  }
  if (item.interval_months !== null && item.interval_months > 0) {
    parts.push(
      `Every ${item.interval_months} month${item.interval_months === 1 ? '' : 's'}`
    );
  }
  if (item.interval_days !== null && item.interval_days > 0) {
    parts.push(
      `Every ${item.interval_days} day${item.interval_days === 1 ? '' : 's'}`
    );
  }
  return parts.length > 0 ? parts.join(' or ') : 'Interval not configured';
}
