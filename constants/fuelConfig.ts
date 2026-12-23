export type FuelBarEstimate = {
  bars: number;
  midpointLitres: number;
  minLitres: number;
  maxLitres: number;
  label: string;
};

export type MotorcycleFuelConfig = {
  motorcycleName: string;
  tankCapacityLitres: number;
  totalBars: number;
  modelNote: string;
  /**
   * Explicitly approximate, nonlinear mapping from digital gauge bars (0–7)
   * to remaining fuel volume in litres for a 10 L tank.
   *
   * This is NOT a manufacturer-calibrated table:
   * - Bar 0 includes the reserve/blinking zone (~0.2–1.5 L).
   * - Upper bars reflect wider top-tank geometry and hold more volume per step.
   * - Uncertainty bands propagate into mileage confidence calculations so the UI
   *   refuses to display fabricated precision.
   */
  barEstimates: Record<number, FuelBarEstimate>;
};

export const HERO_XTREME_125R_FUEL_CONFIG: MotorcycleFuelConfig = {
  motorcycleName: 'Hero Xtreme 125R',
  tankCapacityLitres: 10,
  totalBars: 7,
  modelNote:
    'Approximate nonlinear 7-bar model for a 10 L tank. Gauge readings vary with bike tilt, temperature, and sensor tolerances, so all mileage figures are estimates.',
  barEstimates: {
    0: { bars: 0, midpointLitres: 0.9, minLitres: 0.2, maxLitres: 1.5, label: 'Reserve / empty zone' },
    1: { bars: 1, midpointLitres: 1.9, minLitres: 1.2, maxLitres: 2.6, label: '1 bar (low)' },
    2: { bars: 2, midpointLitres: 3.0, minLitres: 2.2, maxLitres: 3.8, label: '2 bars' },
    3: { bars: 3, midpointLitres: 4.2, minLitres: 3.4, maxLitres: 5.0, label: '3 bars' },
    4: { bars: 4, midpointLitres: 5.5, minLitres: 4.7, maxLitres: 6.3, label: '4 bars' },
    5: { bars: 5, midpointLitres: 6.8, minLitres: 6.0, maxLitres: 7.6, label: '5 bars' },
    6: { bars: 6, midpointLitres: 8.1, minLitres: 7.3, maxLitres: 8.9, label: '6 bars' },
    7: { bars: 7, midpointLitres: 9.4, minLitres: 8.7, maxLitres: 10.0, label: '7 bars (near full / full)' },
  },
};

export const FUEL_MILEAGE_BOUNDS = {
  /** Reject single-interval estimates outside plausible 125cc operating range. */
  minPlausibleKml: 15,
  maxPlausibleKml: 110,
  /** Relative gauge uncertainty thresholds for confidence labels. */
  highConfidenceMaxUncertainty: 0.15,
  mediumConfidenceMaxUncertainty: 0.30,
  lowConfidenceMaxUncertainty: 0.55,
  /** Minimum distance thresholds for higher confidence labels. */
  mediumConfidenceMinKm: 250,
  highConfidenceMinKm: 500,
  /** Minimum number of valid intervals for high confidence. */
  highConfidenceMinIntervals: 3,
};
