import {
  REPAIR_CATEGORIES,
  type RepairCategory,
} from '../constants/maintenance';
import {
  isValidIsoDate,
  type MaintenanceServiceRecord,
} from './maintenanceCalculations';

export type RepairRecordData = {
  id: number;
  category: string;
  title: string;
  description: string;
  service_date: string; // YYYY-MM-DD
  odometer_km: number;
  cost_inr: number | null;
  workshop: string | null;
  part_brand: string | null;
  part_number: string | null;
  notes: string | null;
  next_inspection_date: string | null; // YYYY-MM-DD
  next_inspection_odometer_km: number | null;
  created_at: string;
  updated_at: string;
};

export type RepairRecordDraft = {
  category: RepairCategory;
  title: string;
  description: string;
  serviceDate: string;
  odometerKm: string;
  costInr: string;
  workshop: string;
  partBrand: string;
  partNumber: string;
  notes: string;
  nextInspectionDate: string;
  nextInspectionOdometerKm: string;
};

export type RepairRecordParsed = {
  category: RepairCategory;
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
};

export type RepairSummary = {
  totalRepairs: number;
  totalExpensesInr: number;
  recordedCostCount: number;
  mostRecentRepair: RepairRecordData | null;
};

export type HistoryFilter = 'all' | 'maintenance' | 'repairs';

export type UnifiedHistoryEntry =
  | {
      kind: 'maintenance';
      key: string;
      sortDate: string;
      sortOdometer: number;
      sortId: number;
      title: string;
      categoryLabel: 'Scheduled Maintenance';
      record: MaintenanceServiceRecord;
    }
  | {
      kind: 'repair';
      key: string;
      sortDate: string;
      sortOdometer: number;
      sortId: number;
      title: string;
      categoryLabel: string;
      record: RepairRecordData;
    };

export type UnifiedHistoryGroup = {
  monthKey: string;   // YYYY-MM
  monthLabel: string; // e.g. DECEMBER 2026
  entries: UnifiedHistoryEntry[];
};

const MONTH_NAMES_UPPER = [
  'JANUARY',
  'FEBRUARY',
  'MARCH',
  'APRIL',
  'MAY',
  'JUNE',
  'JULY',
  'AUGUST',
  'SEPTEMBER',
  'OCTOBER',
  'NOVEMBER',
  'DECEMBER',
];

function isValidRepairCategory(value: string): value is RepairCategory {
  return (REPAIR_CATEGORIES as readonly string[]).includes(value);
}

export function validateRepairRecordDraft(draft: RepairRecordDraft): {
  valid: boolean;
  errors: string[];
  parsed?: RepairRecordParsed;
} {
  const errors: string[] = [];

  const category: RepairCategory = isValidRepairCategory(draft.category)
    ? draft.category
    : 'Other';

  const title = draft.title.trim();
  if (!title) {
    errors.push('Enter a repair or part name.');
  }

  const description = draft.description.trim();
  if (!description) {
    errors.push('Enter a short description of the work performed.');
  }

  const serviceDate = draft.serviceDate.trim();
  if (!isValidIsoDate(serviceDate)) {
    errors.push('Enter repair date in YYYY-MM-DD format.');
  }

  const odometerTrimmed = draft.odometerKm.trim();
  const odometer = Number(odometerTrimmed);
  if (odometerTrimmed === '' || !Number.isFinite(odometer) || odometer < 0) {
    errors.push('Enter a valid non-negative odometer reading (km).');
  }

  let costInr: number | null = null;
  const costTrimmed = draft.costInr.trim();
  if (costTrimmed !== '') {
    const parsedCost = Number(costTrimmed);
    if (!Number.isFinite(parsedCost) || parsedCost < 0) {
      errors.push('Cost in INR cannot be negative.');
    } else {
      costInr = Number(parsedCost.toFixed(2));
    }
  }

  let nextInspectionDate: string | null = null;
  const nextDateTrimmed = draft.nextInspectionDate.trim();
  if (nextDateTrimmed !== '') {
    if (!isValidIsoDate(nextDateTrimmed)) {
      errors.push('Next inspection date must be in YYYY-MM-DD format.');
    } else {
      nextInspectionDate = nextDateTrimmed;
    }
  }

  let nextInspectionOdometerKm: number | null = null;
  const nextOdoTrimmed = draft.nextInspectionOdometerKm.trim();
  if (nextOdoTrimmed !== '') {
    const parsedNextOdo = Number(nextOdoTrimmed);
    if (!Number.isFinite(parsedNextOdo) || parsedNextOdo < 0) {
      errors.push('Next inspection odometer cannot be negative.');
    } else if (
      odometerTrimmed !== '' &&
      Number.isFinite(odometer) &&
      odometer >= 0 &&
      parsedNextOdo <= odometer
    ) {
      errors.push(
        'Next inspection odometer should be higher than the repair odometer.'
      );
    } else {
      nextInspectionOdometerKm = Number(parsedNextOdo.toFixed(1));
    }
  }

  if (errors.length > 0) {
    return { valid: false, errors };
  }

  return {
    valid: true,
    errors: [],
    parsed: {
      category,
      title,
      description,
      service_date: serviceDate,
      odometer_km: Number(odometer.toFixed(1)),
      cost_inr: costInr,
      workshop: draft.workshop.trim() || null,
      part_brand: draft.partBrand.trim() || null,
      part_number: draft.partNumber.trim() || null,
      notes: draft.notes.trim() || null,
      next_inspection_date: nextInspectionDate,
      next_inspection_odometer_km: nextInspectionOdometerKm,
    },
  };
}

export function sortRepairRecordsNewestFirst(
  repairs: RepairRecordData[]
): RepairRecordData[] {
  return [...repairs].sort((a, b) => {
    const dateDiff = b.service_date.localeCompare(a.service_date);
    if (dateDiff !== 0) return dateDiff;
    const odoDiff = b.odometer_km - a.odometer_km;
    if (Math.abs(odoDiff) > 0.0001) return odoDiff;
    return b.id - a.id;
  });
}

export function calculateRepairSummary(
  repairs: RepairRecordData[]
): RepairSummary {
  const sorted = sortRepairRecordsNewestFirst(repairs);
  let totalExpensesInr = 0;
  let recordedCostCount = 0;

  for (const repair of sorted) {
    if (repair.cost_inr !== null && Number.isFinite(repair.cost_inr)) {
      totalExpensesInr += repair.cost_inr;
      recordedCostCount += 1;
    }
  }

  return {
    totalRepairs: sorted.length,
    totalExpensesInr: Number(totalExpensesInr.toFixed(2)),
    recordedCostCount,
    mostRecentRepair: sorted[0] ?? null,
  };
}

function formatMonthHeader(isoDate: string): {
  monthKey: string;
  monthLabel: string;
} {
  const match = /^(\d{4})-(\d{2})/.exec(isoDate);
  if (!match) {
    return { monthKey: 'unknown', monthLabel: 'OTHER DATES' };
  }
  const year = match[1];
  const monthIdx = Number(match[2]) - 1;
  const monthName = MONTH_NAMES_UPPER[monthIdx] ?? match[2];
  return {
    monthKey: `${year}-${match[2]}`,
    monthLabel: `${monthName} ${year}`,
  };
}

/**
 * Merges scheduled maintenance records and standalone repair records into a
 * single chronologically sorted, month-grouped history without converting
 * repairs into scheduled maintenance items.
 */
export function buildUnifiedHistory(params: {
  maintenanceRecords: MaintenanceServiceRecord[];
  maintenanceItemNames: Map<number, string>;
  repairRecords: RepairRecordData[];
  filter: HistoryFilter;
}): UnifiedHistoryGroup[] {
  const entries: UnifiedHistoryEntry[] = [];

  if (params.filter === 'all' || params.filter === 'maintenance') {
    for (const rec of params.maintenanceRecords) {
      entries.push({
        kind: 'maintenance',
        key: `maintenance-${rec.id}`,
        sortDate: rec.service_date,
        sortOdometer: rec.odometer_km,
        sortId: rec.id,
        title:
          params.maintenanceItemNames.get(rec.item_id) ?? 'Maintenance service',
        categoryLabel: 'Scheduled Maintenance',
        record: rec,
      });
    }
  }

  if (params.filter === 'all' || params.filter === 'repairs') {
    for (const rep of params.repairRecords) {
      entries.push({
        kind: 'repair',
        key: `repair-${rep.id}`,
        sortDate: rep.service_date,
        sortOdometer: rep.odometer_km,
        sortId: rep.id,
        title: rep.title,
        categoryLabel: rep.category,
        record: rep,
      });
    }
  }

  entries.sort((a, b) => {
    const dateDiff = b.sortDate.localeCompare(a.sortDate);
    if (dateDiff !== 0) return dateDiff;
    const odoDiff = b.sortOdometer - a.sortOdometer;
    if (Math.abs(odoDiff) > 0.0001) return odoDiff;
    if (a.kind !== b.kind) return a.kind === 'repair' ? -1 : 1;
    return b.sortId - a.sortId;
  });

  const groups = new Map<string, UnifiedHistoryGroup>();
  for (const entry of entries) {
    const { monthKey, monthLabel } = formatMonthHeader(entry.sortDate);
    const existing = groups.get(monthKey);
    if (existing) {
      existing.entries.push(entry);
    } else {
      groups.set(monthKey, {
        monthKey,
        monthLabel,
        entries: [entry],
      });
    }
  }

  return [...groups.values()].sort((a, b) =>
    b.monthKey.localeCompare(a.monthKey)
  );
}
