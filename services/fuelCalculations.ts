import {
  FUEL_MILEAGE_BOUNDS,
  HERO_XTREME_125R_FUEL_CONFIG,
  type FuelBarEstimate,
  type MotorcycleFuelConfig,
} from '../constants/fuelConfig';

export type FuelEntryRecord = {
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

export type FuelEntryDraft = {
  amountInr: string;
  pricePerLitre: string;
  odometerKm: string;
  barsBefore: number | null;
  barsAfter: number | null;
  notes: string;
};

export type FuelEntryValidation = {
  valid: boolean;
  errors: string[];
  warnings: string[];
  requiresUnusualReadingConfirmation: boolean;
  parsed?: {
    amount_inr: number;
    price_per_litre: number;
    litres: number;
    odometer_km: number;
    bars_before: number;
    bars_after: number;
    notes: string | null;
  };
};

export type ConfidenceLevel = 'insufficient' | 'low' | 'medium' | 'high';

export type FuelIntervalEstimate = {
  fromEntryId: number;
  toEntryId: number;
  fromDate: string;
  toDate: string;
  distanceKm: number;
  /** Fuel purchased at the starting refill (contributed to tank before this ride span). */
  startRefillLitres: number;
  estimatedConsumedLitres: number | null;
  minConsumedLitres: number | null;
  maxConsumedLitres: number | null;
  estimatedMileageKml: number | null;
  relativeUncertainty: number | null;
  isValidForTrend: boolean;
  invalidReason: string | null;
};

export type MonthlyFuelSpend = {
  monthKey: string; // YYYY-MM
  label: string;    // e.g. Dec 2026
  totalAmountInr: number;
  totalLitres: number;
  entryCount: number;
};

export type FuelSummary = {
  entryCount: number;
  totalExpensesInr: number;
  totalLitresPurchased: number;
  weightedAvgPricePerLitre: number | null;
  totalTrackedDistanceKm: number | null;
  /** Mass-balance estimate of petrol consumed across valid observed span. */
  estimatedFuelConsumedLitres: number | null;
  /** Overall estimated mileage (km/l) across the longest consistent span, or null if insufficient. */
  estimatedMileageKml: number | null;
  /** Lower/upper mileage range implied by gauge bar uncertainty. */
  mileageRangeKml: { min: number; max: number } | null;
  /** Estimated fuel cost per km based on estimated consumption * avg fuel price. */
  estimatedCostPerKmInr: number | null;
  confidence: ConfidenceLevel;
  confidenceLabel: string;
  explanation: string;
  relativeUncertainty: number | null;
  validIntervalCount: number;
  flaggedIntervalCount: number;
  intervals: FuelIntervalEstimate[];
  trendIntervals: FuelIntervalEstimate[];
  monthlySpend: MonthlyFuelSpend[];
  latestEntry: FuelEntryRecord | null;
};

function clamp(value: number, min: number, max: number): number {
  return Math.max(min, Math.min(max, value));
}

function getBarEstimate(
  bars: number,
  config: MotorcycleFuelConfig
): FuelBarEstimate {
  const clamped = clamp(Math.round(bars), 0, config.totalBars);
  return config.barEstimates[clamped];
}

/**
 * Estimates remaining fuel right AFTER a refill, combining:
 * 1. The nonlinear gauge observation (`bars_after`), and
 * 2. Previous gauge observation (`bars_before`) + measured litres pumped (clamped to tank capacity).
 *
 * If the refill is inconsistent (bars dropped) or clearly overflows the tank model,
 * relies primarily on the gauge observation while widening the uncertainty band.
 */
function estimateLevelAfterRefill(
  entry: FuelEntryRecord,
  config: MotorcycleFuelConfig
): { mid: number; min: number; max: number; inconsistent: boolean } {
  const before = getBarEstimate(entry.bars_before, config);
  const after = getBarEstimate(entry.bars_after, config);

  const inconsistent = entry.bars_after < entry.bars_before;
  if (inconsistent) {
    return {
      mid: after.midpointLitres,
      min: clamp(after.minLitres - 0.5, 0, config.tankCapacityLitres),
      max: clamp(after.maxLitres + 0.5, 0, config.tankCapacityLitres),
      inconsistent: true,
    };
  }

  const fromRefillMid = clamp(before.midpointLitres + entry.litres, 0, config.tankCapacityLitres);
  const fromRefillMin = clamp(before.minLitres + entry.litres, 0, config.tankCapacityLitres);
  const fromRefillMax = clamp(before.maxLitres + entry.litres, 0, config.tankCapacityLitres);

  const overlapMin = Math.max(after.minLitres, fromRefillMin);
  const overlapMax = Math.min(after.maxLitres, fromRefillMax);

  if (overlapMin <= overlapMax) {
    const mid = (overlapMin + overlapMax) / 2;
    return { mid, min: overlapMin, max: overlapMax, inconsistent: false };
  }

  // Disagreement between pumped litres and gauge bars: widen uncertainty honestly.
  const mid = clamp((after.midpointLitres + fromRefillMid) / 2, 0, config.tankCapacityLitres);
  const min = clamp(Math.min(after.minLitres, fromRefillMin), 0, config.tankCapacityLitres);
  const max = clamp(Math.max(after.maxLitres, fromRefillMax), 0, config.tankCapacityLitres);
  return { mid, min, max, inconsistent: true };
}

export function sortFuelEntriesChronologically(
  entries: FuelEntryRecord[]
): FuelEntryRecord[] {
  return [...entries].sort((a, b) => {
    const odoDiff = a.odometer_km - b.odometer_km;
    if (Math.abs(odoDiff) > 0.0001) return odoDiff;

    const timeDiff =
      new Date(a.recorded_at).getTime() - new Date(b.recorded_at).getTime();
    if (timeDiff !== 0) return timeDiff;

    return a.id - b.id;
  });
}

export function validateFuelEntryDraft(
  draft: FuelEntryDraft,
  options: {
    config?: MotorcycleFuelConfig;
    previousMaxOdometerKm?: number | null;
    editingEntryId?: number | null;
  } = {}
): FuelEntryValidation {
  const config = options.config ?? HERO_XTREME_125R_FUEL_CONFIG;
  const errors: string[] = [];
  const warnings: string[] = [];
  let requiresUnusualReadingConfirmation = false;

  const amount = Number(draft.amountInr.trim());
  const price = Number(draft.pricePerLitre.trim());
  const odometer = Number(draft.odometerKm.trim());

  if (draft.amountInr.trim() === '' || !Number.isFinite(amount) || amount <= 0) {
    errors.push('Enter a positive amount paid in INR.');
  }

  if (draft.pricePerLitre.trim() === '' || !Number.isFinite(price) || price <= 0) {
    errors.push('Enter a positive petrol price per litre.');
  }

  if (draft.odometerKm.trim() === '' || !Number.isFinite(odometer) || odometer < 0) {
    errors.push('Enter a valid non-negative odometer reading (km).');
  }

  const barsBefore = draft.barsBefore;
  const barsAfter = draft.barsAfter;

  if (
    barsBefore === null ||
    !Number.isInteger(barsBefore) ||
    barsBefore < 0 ||
    barsBefore > config.totalBars
  ) {
    errors.push(`Select fuel bars before refuelling (0–${config.totalBars}).`);
  }

  if (
    barsAfter === null ||
    !Number.isInteger(barsAfter) ||
    barsAfter < 0 ||
    barsAfter > config.totalBars
  ) {
    errors.push(`Select fuel bars after refuelling (0–${config.totalBars}).`);
  }

  if (errors.length > 0) {
    return {
      valid: false,
      errors,
      warnings,
      requiresUnusualReadingConfirmation: false,
    };
  }

  const litres = amount / price;

  if (litres > config.tankCapacityLitres + 1.5) {
    warnings.push(
      `Calculated fuel (${litres.toFixed(2)} L) exceeds the ${config.tankCapacityLitres} L tank capacity. Verify amount and price per litre.`
    );
    requiresUnusualReadingConfirmation = true;
  }

  if ((barsAfter as number) < (barsBefore as number)) {
    warnings.push(
      `Fuel bars after refuelling (${barsAfter}) are lower than before (${barsBefore}). Confirm only if this reflects an unusual gauge reading.`
    );
    requiresUnusualReadingConfirmation = true;
  }

  if (
    options.editingEntryId == null &&
    options.previousMaxOdometerKm != null &&
    odometer < options.previousMaxOdometerKm
  ) {
    warnings.push(
      `Odometer (${odometer.toFixed(1)} km) is lower than your highest recorded entry (${options.previousMaxOdometerKm.toFixed(1)} km). Confirm if logging an older refill.`
    );
    requiresUnusualReadingConfirmation = true;
  }

  return {
    valid: true,
    errors: [],
    warnings,
    requiresUnusualReadingConfirmation,
    parsed: {
      amount_inr: Number(amount.toFixed(2)),
      price_per_litre: Number(price.toFixed(2)),
      litres: Number(litres.toFixed(4)),
      odometer_km: Number(odometer.toFixed(2)),
      bars_before: barsBefore as number,
      bars_after: barsAfter as number,
      notes: draft.notes.trim() || null,
    },
  };
}

function getConfidenceLabel(level: ConfidenceLevel): string {
  switch (level) {
    case 'insufficient':
      return 'INSUFFICIENT DATA';
    case 'low':
      return 'LOW CONFIDENCE';
    case 'medium':
      return 'MEDIUM CONFIDENCE';
    case 'high':
      return 'HIGH CONFIDENCE (EST.)';
  }
}

function formatMonthLabel(monthKey: string): string {
  const [year, month] = monthKey.split('-');
  const monthNames = [
    'Jan', 'Feb', 'Mar', 'Apr', 'May', 'Jun',
    'Jul', 'Aug', 'Sep', 'Oct', 'Nov', 'Dec',
  ];
  const monthIndex = Number(month) - 1;
  if (!Number.isInteger(monthIndex) || monthIndex < 0 || monthIndex > 11) {
    return monthKey;
  }
  return `${monthNames[monthIndex]} ${year}`;
}

function buildMonthlySpend(entries: FuelEntryRecord[]): MonthlyFuelSpend[] {
  const buckets = new Map<string, MonthlyFuelSpend>();

  for (const entry of entries) {
    const date = new Date(entry.recorded_at);
    const monthKey = Number.isNaN(date.getTime())
      ? entry.recorded_at.slice(0, 7)
      : `${date.getFullYear()}-${String(date.getMonth() + 1).padStart(2, '0')}`;

    const existing = buckets.get(monthKey);
    if (existing) {
      existing.totalAmountInr += entry.amount_inr;
      existing.totalLitres += entry.litres;
      existing.entryCount += 1;
    } else {
      buckets.set(monthKey, {
        monthKey,
        label: formatMonthLabel(monthKey),
        totalAmountInr: entry.amount_inr,
        totalLitres: entry.litres,
        entryCount: 1,
      });
    }
  }

  return [...buckets.values()].sort((a, b) =>
    b.monthKey.localeCompare(a.monthKey)
  );
}

/**
 * Computes transparent, estimation-based fuel and mileage analytics using:
 * 1. Mass-balance fuel conservation across consecutive refills:
 *      Consumed(A→B) = LevelAfter(A) + Σ(litres purchased between A and B) - LevelBefore(B)
 * 2. Nonlinear 7-bar gauge midpoint + uncertainty bands for the 10 L tank.
 * 3. Explicit refusal ("Insufficient data") when readings are too few, inconsistent,
 *    or dominated by gauge uncertainty.
 */
export function calculateFuelSummary(
  entries: FuelEntryRecord[],
  config: MotorcycleFuelConfig = HERO_XTREME_125R_FUEL_CONFIG
): FuelSummary {
  const totalExpensesInr = entries.reduce((sum, e) => sum + e.amount_inr, 0);
  const totalLitresPurchased = entries.reduce((sum, e) => sum + e.litres, 0);
  const weightedAvgPricePerLitre =
    totalLitresPurchased > 0 ? totalExpensesInr / totalLitresPurchased : null;
  const monthlySpend = buildMonthlySpend(entries);

  const ordered = sortFuelEntriesChronologically(entries);
  const latestEntry = ordered.length > 0 ? ordered[ordered.length - 1] : null;

  if (ordered.length < 2) {
    return {
      entryCount: ordered.length,
      totalExpensesInr,
      totalLitresPurchased,
      weightedAvgPricePerLitre,
      totalTrackedDistanceKm: null,
      estimatedFuelConsumedLitres: null,
      estimatedMileageKml: null,
      mileageRangeKml: null,
      estimatedCostPerKmInr: null,
      confidence: 'insufficient',
      confidenceLabel: getConfidenceLabel('insufficient'),
      explanation:
        ordered.length === 0
          ? 'Add at least 2 refuelling entries with odometer readings and fuel bars to start estimating mileage.'
          : '1 entry logged. Add at least 1 more refill after riding so Wayvora can compare odometer distance and fuel gauge levels.',
      relativeUncertainty: null,
      validIntervalCount: 0,
      flaggedIntervalCount: 0,
      intervals: [],
      trendIntervals: [],
      monthlySpend,
      latestEntry,
    };
  }

  // Pairwise interval diagnostics (for trends & anomaly detection).
  const intervals: FuelIntervalEstimate[] = [];
  let validIntervalCount = 0;
  let flaggedIntervalCount = 0;

  for (let i = 1; i < ordered.length; i++) {
    const prev = ordered[i - 1];
    const curr = ordered[i];
    const distanceKm = curr.odometer_km - prev.odometer_km;

    if (distanceKm <= 0) {
      flaggedIntervalCount += 1;
      intervals.push({
        fromEntryId: prev.id,
        toEntryId: curr.id,
        fromDate: prev.recorded_at,
        toDate: curr.recorded_at,
        distanceKm,
        startRefillLitres: prev.litres,
        estimatedConsumedLitres: null,
        minConsumedLitres: null,
        maxConsumedLitres: null,
        estimatedMileageKml: null,
        relativeUncertainty: null,
        isValidForTrend: false,
        invalidReason: 'Odometer did not increase between entries.',
      });
      continue;
    }

    if (prev.bars_after < prev.bars_before || curr.bars_after < curr.bars_before) {
      flaggedIntervalCount += 1;
      intervals.push({
        fromEntryId: prev.id,
        toEntryId: curr.id,
        fromDate: prev.recorded_at,
        toDate: curr.recorded_at,
        distanceKm,
        startRefillLitres: prev.litres,
        estimatedConsumedLitres: null,
        minConsumedLitres: null,
        maxConsumedLitres: null,
        estimatedMileageKml: null,
        relativeUncertainty: null,
        isValidForTrend: false,
        invalidReason: 'Unusual fuel-bar reading (bars dropped after refuelling).',
      });
      continue;
    }

    const startLevel = estimateLevelAfterRefill(prev, config);
    const endBefore = getBarEstimate(curr.bars_before, config);

    const midConsumed = startLevel.mid - endBefore.midpointLitres;
    const minConsumed = startLevel.min - endBefore.maxLitres;
    const maxConsumed = startLevel.max - endBefore.minLitres;

    if (midConsumed <= 0.15) {
      flaggedIntervalCount += 1;
      intervals.push({
        fromEntryId: prev.id,
        toEntryId: curr.id,
        fromDate: prev.recorded_at,
        toDate: curr.recorded_at,
        distanceKm,
        startRefillLitres: prev.litres,
        estimatedConsumedLitres: null,
        minConsumedLitres: null,
        maxConsumedLitres: null,
        estimatedMileageKml: null,
        relativeUncertainty: null,
        isValidForTrend: false,
        invalidReason: 'Not enough measurable fuel-level drop between gauge observations.',
      });
      continue;
    }

    const mileageKml = distanceKm / midConsumed;
    const halfSpread = Math.max(0, (maxConsumed - minConsumed) / 2);
    const relUncertainty = halfSpread / midConsumed;

    if (
      mileageKml < FUEL_MILEAGE_BOUNDS.minPlausibleKml ||
      mileageKml > FUEL_MILEAGE_BOUNDS.maxPlausibleKml
    ) {
      flaggedIntervalCount += 1;
      intervals.push({
        fromEntryId: prev.id,
        toEntryId: curr.id,
        fromDate: prev.recorded_at,
        toDate: curr.recorded_at,
        distanceKm,
        startRefillLitres: prev.litres,
        estimatedConsumedLitres: midConsumed,
        minConsumedLitres: Math.max(0, minConsumed),
        maxConsumedLitres: maxConsumed,
        estimatedMileageKml: null,
        relativeUncertainty: relUncertainty,
        isValidForTrend: false,
        invalidReason: `Estimate (${mileageKml.toFixed(1)} km/l) falls outside plausible 125cc range (${FUEL_MILEAGE_BOUNDS.minPlausibleKml}–${FUEL_MILEAGE_BOUNDS.maxPlausibleKml} km/l).`,
      });
      continue;
    }

    const trendReliable =
      relUncertainty <= FUEL_MILEAGE_BOUNDS.lowConfidenceMaxUncertainty;

    if (trendReliable) {
      validIntervalCount += 1;
    } else {
      flaggedIntervalCount += 1;
    }

    intervals.push({
      fromEntryId: prev.id,
      toEntryId: curr.id,
      fromDate: prev.recorded_at,
      toDate: curr.recorded_at,
      distanceKm,
      startRefillLitres: prev.litres,
      estimatedConsumedLitres: midConsumed,
      minConsumedLitres: Math.max(0.05, minConsumed),
      maxConsumedLitres: maxConsumed,
      estimatedMileageKml: mileageKml,
      relativeUncertainty: relUncertainty,
      isValidForTrend: trendReliable,
      invalidReason: trendReliable
        ? null
        : 'Gauge uncertainty is too large for a reliable single-interval estimate.',
    });
  }

  // Overall mass-balance estimate from first consistent entry to last consistent entry.
  const consistentEntries = ordered.filter(
    (entry) => entry.bars_after >= entry.bars_before
  );

  const first = consistentEntries[0];
  const last = consistentEntries[consistentEntries.length - 1];

  const totalTrackedDistanceKm =
    ordered[ordered.length - 1].odometer_km - ordered[0].odometer_km > 0
      ? ordered[ordered.length - 1].odometer_km - ordered[0].odometer_km
      : null;

  if (consistentEntries.length < 2 || !first || !last) {
    return {
      entryCount: ordered.length,
      totalExpensesInr,
      totalLitresPurchased,
      weightedAvgPricePerLitre,
      totalTrackedDistanceKm,
      estimatedFuelConsumedLitres: null,
      estimatedMileageKml: null,
      mileageRangeKml: null,
      estimatedCostPerKmInr: null,
      confidence: 'insufficient',
      confidenceLabel: getConfidenceLabel('insufficient'),
      explanation:
        'Existing fuel-bar observations are inconsistent (bars dropped after refuelling). Record 2+ consistent refills to estimate mileage.',
      relativeUncertainty: null,
      validIntervalCount,
      flaggedIntervalCount,
      intervals,
      trendIntervals: intervals.filter((iv) => iv.isValidForTrend),
      monthlySpend,
      latestEntry,
    };
  }

  const spanDistanceKm = last.odometer_km - first.odometer_km;
  const intermediateEntries = ordered.filter(
    (e) =>
      e.id !== first.id &&
      e.id !== last.id &&
      e.odometer_km >= first.odometer_km &&
      e.odometer_km <= last.odometer_km
  );
  const intermediateLitres = intermediateEntries.reduce(
    (sum, e) => sum + e.litres,
    0
  );

  const startLevel = estimateLevelAfterRefill(first, config);
  const endBefore = getBarEstimate(last.bars_before, config);

  const spanConsumedMid =
    startLevel.mid + intermediateLitres - endBefore.midpointLitres;
  const spanConsumedMin =
    startLevel.min + intermediateLitres - endBefore.maxLitres;
  const spanConsumedMax =
    startLevel.max + intermediateLitres - endBefore.minLitres;

  if (spanDistanceKm <= 0 || spanConsumedMid <= 0.25) {
    return {
      entryCount: ordered.length,
      totalExpensesInr,
      totalLitresPurchased,
      weightedAvgPricePerLitre,
      totalTrackedDistanceKm,
      estimatedFuelConsumedLitres: null,
      estimatedMileageKml: null,
      mileageRangeKml: null,
      estimatedCostPerKmInr: null,
      confidence: 'insufficient',
      confidenceLabel: getConfidenceLabel('insufficient'),
      explanation:
        'Need more riding distance and fuel consumed between refills before a reliable estimate can be computed.',
      relativeUncertainty: null,
      validIntervalCount,
      flaggedIntervalCount,
      intervals,
      trendIntervals: intervals.filter((iv) => iv.isValidForTrend),
      monthlySpend,
      latestEntry,
    };
  }

  const overallMileage = spanDistanceKm / spanConsumedMid;
  const halfSpread = Math.max(0, (spanConsumedMax - spanConsumedMin) / 2);
  const relativeUncertainty = halfSpread / spanConsumedMid;

  if (
    overallMileage < FUEL_MILEAGE_BOUNDS.minPlausibleKml ||
    overallMileage > FUEL_MILEAGE_BOUNDS.maxPlausibleKml
  ) {
    return {
      entryCount: ordered.length,
      totalExpensesInr,
      totalLitresPurchased,
      weightedAvgPricePerLitre,
      totalTrackedDistanceKm,
      estimatedFuelConsumedLitres: spanConsumedMid,
      estimatedMileageKml: null,
      mileageRangeKml: null,
      estimatedCostPerKmInr: null,
      confidence: 'insufficient',
      confidenceLabel: getConfidenceLabel('insufficient'),
      explanation:
        `Current readings imply ${overallMileage.toFixed(1)} km/l, which is outside the plausible 125cc range. Check odometer and fuel-bar entries or add more consistent refills.`,
      relativeUncertainty,
      validIntervalCount,
      flaggedIntervalCount,
      intervals,
      trendIntervals: intervals.filter((iv) => iv.isValidForTrend),
      monthlySpend,
      latestEntry,
    };
  }

  const spanIntervalCount = consistentEntries.length - 1;
  let confidence: ConfidenceLevel;
  let explanation: string;

  if (relativeUncertainty > FUEL_MILEAGE_BOUNDS.lowConfidenceMaxUncertainty) {
    confidence = 'insufficient';
    explanation =
      'Fuel-gauge uncertainty is still too high relative to the fuel consumed so far. Log more refills over additional kilometres so gauge errors average out.';
  } else if (
    relativeUncertainty <= FUEL_MILEAGE_BOUNDS.highConfidenceMaxUncertainty &&
    spanDistanceKm >= FUEL_MILEAGE_BOUNDS.highConfidenceMinKm &&
    spanIntervalCount >= FUEL_MILEAGE_BOUNDS.highConfidenceMinIntervals
  ) {
    confidence = 'high';
    explanation =
      'Estimated across multiple refills and >500 km using mass balance. Still approximate because the 7-bar fuel gauge is nonlinear.';
  } else if (
    relativeUncertainty <= FUEL_MILEAGE_BOUNDS.mediumConfidenceMaxUncertainty &&
    spanDistanceKm >= FUEL_MILEAGE_BOUNDS.mediumConfidenceMinKm
  ) {
    confidence = 'medium';
    explanation =
      'Moderate-confidence estimate combining measured litres purchased with approximate 7-bar gauge readings. Accuracy improves with more refills.';
  } else {
    confidence = 'low';
    explanation =
      'Early estimate based on limited distance or few refills. Treat as a rough guide until more kilometres are logged.';
  }

  if (confidence === 'insufficient') {
    return {
      entryCount: ordered.length,
      totalExpensesInr,
      totalLitresPurchased,
      weightedAvgPricePerLitre,
      totalTrackedDistanceKm,
      estimatedFuelConsumedLitres: spanConsumedMid,
      estimatedMileageKml: null,
      mileageRangeKml: null,
      estimatedCostPerKmInr: null,
      confidence,
      confidenceLabel: getConfidenceLabel(confidence),
      explanation,
      relativeUncertainty,
      validIntervalCount,
      flaggedIntervalCount,
      intervals,
      trendIntervals: intervals.filter((iv) => iv.isValidForTrend),
      monthlySpend,
      latestEntry,
    };
  }

  const minSafeConsumed = Math.max(0.25, spanConsumedMin);
  const mileageRangeKml = {
    min: spanDistanceKm / spanConsumedMax,
    max: spanDistanceKm / minSafeConsumed,
  };

  const estimatedCostPerKmInr =
    weightedAvgPricePerLitre !== null
      ? (spanConsumedMid * weightedAvgPricePerLitre) / spanDistanceKm
      : null;

  return {
    entryCount: ordered.length,
    totalExpensesInr,
    totalLitresPurchased,
    weightedAvgPricePerLitre,
    totalTrackedDistanceKm,
    estimatedFuelConsumedLitres: spanConsumedMid,
    estimatedMileageKml: overallMileage,
    mileageRangeKml,
    estimatedCostPerKmInr,
    confidence,
    confidenceLabel: getConfidenceLabel(confidence),
    explanation,
    relativeUncertainty,
    validIntervalCount,
    flaggedIntervalCount,
    intervals,
    trendIntervals: intervals.filter((iv) => iv.isValidForTrend),
    monthlySpend,
    latestEntry,
  };
}

/**
 * Computes a suggested odometer reading from the previous manual odometer reading
 * plus accumulated completed GPS ride distance. Always user-editable.
 */
export function buildOdometerSuggestion(params: {
  baseOdometerKm: number | null;
  baseSourceLabel: string;
  gpsDistanceMeters: number;
  rideCount: number;
}): {
  suggestedOdometerKm: number;
  gpsDistanceKm: number;
  rideCount: number;
  description: string;
} | null {
  if (
    params.baseOdometerKm === null ||
    !Number.isFinite(params.baseOdometerKm) ||
    params.baseOdometerKm < 0
  ) {
    return null;
  }

  const gpsDistanceKm = Math.max(0, params.gpsDistanceMeters) / 1000;
  const suggestedOdometerKm = Number(
    (params.baseOdometerKm + gpsDistanceKm).toFixed(1)
  );

  const description =
    params.rideCount > 0 && gpsDistanceKm > 0
      ? `Based on ${params.baseSourceLabel} (${params.baseOdometerKm.toFixed(1)} km) + ${gpsDistanceKm.toFixed(1)} km across ${params.rideCount} completed GPS ride${params.rideCount === 1 ? '' : 's'}.`
      : `Based on ${params.baseSourceLabel} (${params.baseOdometerKm.toFixed(1)} km). No new completed GPS rides found since then.`;

  return {
    suggestedOdometerKm,
    gpsDistanceKm,
    rideCount: params.rideCount,
    description,
  };
}
