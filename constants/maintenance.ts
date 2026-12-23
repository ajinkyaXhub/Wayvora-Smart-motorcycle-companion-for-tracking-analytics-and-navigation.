export type MaintenanceCategoryKey =
  | 'engine-oil'
  | 'oil-filter'
  | 'chain-clean'
  | 'chain-lube'
  | 'chain-adjust'
  | 'air-filter'
  | 'brake-inspection'
  | 'brake-pads'
  | 'tyres'
  | 'battery'
  | 'general-service'
  | 'custom';

export type MaintenanceCategoryDefinition = {
  key: MaintenanceCategoryKey;
  label: string;
  shortLabel: string;
  description: string;
};

/**
 * Standard maintenance categories supported by Wayvora.
 *
 * IMPORTANT: No manufacturer service intervals are hardcoded here.
 * Every interval begins unconfigured (null) until the rider sets it
 * from their owner's manual or mechanic recommendation.
 */
export const MAINTENANCE_CATEGORIES: MaintenanceCategoryDefinition[] = [
  {
    key: 'engine-oil',
    label: 'Engine oil replacement',
    shortLabel: 'Engine oil',
    description: 'Track oil changes and oil grade notes.',
  },
  {
    key: 'oil-filter',
    label: 'Oil filter / strainer inspection',
    shortLabel: 'Oil filter / strainer',
    description: 'Inspection or cleaning of the oil filter/strainer.',
  },
  {
    key: 'chain-clean',
    label: 'Chain cleaning',
    shortLabel: 'Chain clean',
    description: 'Degrease and clean drive chain links.',
  },
  {
    key: 'chain-lube',
    label: 'Chain lubrication',
    shortLabel: 'Chain lube',
    description: 'Apply chain lubricant after cleaning or rain rides.',
  },
  {
    key: 'chain-adjust',
    label: 'Chain adjustment',
    shortLabel: 'Chain slack',
    description: 'Check and adjust drive chain tension/slack.',
  },
  {
    key: 'air-filter',
    label: 'Air filter inspection / replacement',
    shortLabel: 'Air filter',
    description: 'Inspect, clean, or replace intake air filter.',
  },
  {
    key: 'brake-inspection',
    label: 'Brake inspection',
    shortLabel: 'Brake check',
    description: 'Inspect front/rear brakes, discs/drums, and fluid.',
  },
  {
    key: 'brake-pads',
    label: 'Brake pad replacement',
    shortLabel: 'Brake pads',
    description: 'Track brake pad/shoe replacement intervals.',
  },
  {
    key: 'tyres',
    label: 'Tyre inspection / replacement',
    shortLabel: 'Tyres',
    description: 'Monitor tread depth, punctures, and replacements.',
  },
  {
    key: 'battery',
    label: 'Battery inspection / replacement',
    shortLabel: 'Battery',
    description: 'Track voltage checks, terminals, and replacements.',
  },
  {
    key: 'general-service',
    label: 'General servicing',
    shortLabel: 'General service',
    description: 'Full periodic inspection and workshop servicing.',
  },
  {
    key: 'custom',
    label: 'Other custom maintenance',
    shortLabel: 'Custom',
    description: 'User-defined maintenance task or inspection.',
  },
];

/** Default pre-seeded items (all except generic 'custom' template). */
export const DEFAULT_MAINTENANCE_ITEMS = MAINTENANCE_CATEGORIES.filter(
  (category) => category.key !== 'custom'
);

/**
 * UI alert lead thresholds used ONLY when a user has configured an interval
 * without specifying custom "due soon" lead values.
 * These are NOT service intervals.
 */
export const DEFAULT_DUE_SOON_THRESHOLDS = {
  /** Percentage of configured distance interval considered "DUE SOON" when no lead km is set. */
  distanceRatio: 0.1,
  minDistanceKm: 50,
  maxDistanceKm: 500,
  /** Fallback distance lead km when only an explicit nextDueOdometer is set. */
  explicitDistanceLeadKm: 200,
  /** Days before next due date considered "DUE SOON" when no lead days is set. */
  timeDays: 14,
};

export function getCategoryLabel(key: string): string {
  return (
    MAINTENANCE_CATEGORIES.find((category) => category.key === key)?.label ??
    'Other custom maintenance'
  );
}

/**
 * Predefined categories for standalone repairs and part replacements.
 * Users can enter any custom repair/part name regardless of category.
 */
export const REPAIR_CATEGORIES = [
  'Part Replacement',
  'Mechanical Repair',
  'Electrical Repair',
  'Tyre / Puncture Repair',
  'Bodywork / Cosmetic Repair',
  'Adjustment / Minor Fix',
  'Other',
] as const;

export type RepairCategory = (typeof REPAIR_CATEGORIES)[number];
