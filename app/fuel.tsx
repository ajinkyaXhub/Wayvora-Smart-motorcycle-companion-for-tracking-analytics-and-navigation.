import { useCallback, useMemo, useRef, useState } from 'react';
import {
  ActivityIndicator,
  KeyboardAvoidingView,
  Modal,
  Platform,
  Pressable,
  ScrollView,
  StatusBar,
  StyleSheet,
  Text,
  TextInput,
  View,
} from 'react-native';
import { useFocusEffect, useRouter } from 'expo-router';

import WayvoraDialog, {
  type WayvoraDialogAction,
} from '../components/WayvoraDialog';
import { HERO_XTREME_125R_FUEL_CONFIG } from '../constants/fuelConfig';
import {
  buildOdometerSuggestion,
  calculateFuelSummary,
  type FuelEntryDraft,
  type FuelEntryRecord,
  validateFuelEntryDraft,
} from '../services/fuelCalculations';
import {
  createFuelEntry,
  deleteFuelEntry,
  getAllFuelEntries,
  getBikeProfile,
  getCompletedRideDistanceSince,
  updateFuelEntry,
} from '../services/rideDatabase';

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

const EMPTY_DRAFT: FuelEntryDraft = {
  amountInr: '',
  pricePerLitre: '',
  odometerKm: '',
  barsBefore: null,
  barsAfter: null,
  notes: '',
};

type DialogState = {
  visible: boolean;
  title: string;
  message: string;
  variant: 'default' | 'success' | 'error' | 'danger';
  actions?: WayvoraDialogAction[];
};

type OdometerSuggestion = {
  suggestedOdometerKm: number;
  gpsDistanceKm: number;
  rideCount: number;
  description: string;
};

function formatCurrency(value: number, decimals = 2): string {
  return `₹${value.toLocaleString('en-IN', {
    minimumFractionDigits: decimals,
    maximumFractionDigits: decimals,
  })}`;
}

function formatDateTime(iso: string): string {
  const date = new Date(iso);
  if (Number.isNaN(date.getTime())) return iso;
  return date.toLocaleString('en-IN', {
    day: 'numeric',
    month: 'short',
    year: 'numeric',
    hour: '2-digit',
    minute: '2-digit',
  });
}

function formatShortDate(iso: string): string {
  const date = new Date(iso);
  if (Number.isNaN(date.getTime())) return '';
  return date.toLocaleDateString('en-IN', { day: 'numeric', month: 'short' });
}

function GaugeBarsPreview({
  bars,
  compact = false,
}: {
  bars: number;
  compact?: boolean;
}) {
  const total = HERO_XTREME_125R_FUEL_CONFIG.totalBars;
  return (
    <View style={styles.gaugeRow}>
      {Array.from({ length: total }, (_, index) => {
        const filled = index < bars;
        return (
          <View
            key={index}
            style={[
              compact ? styles.gaugeSegmentCompact : styles.gaugeSegment,
              filled ? styles.gaugeSegmentFilled : styles.gaugeSegmentEmpty,
            ]}
          />
        );
      })}
    </View>
  );
}

function BarSelector({
  label,
  value,
  onChange,
}: {
  label: string;
  value: number | null;
  onChange: (bars: number) => void;
}) {
  const approxEstimate =
    value !== null ? HERO_XTREME_125R_FUEL_CONFIG.barEstimates[value] : null;

  return (
    <View style={styles.selectorBlock}>
      <View style={styles.selectorHeader}>
        <Text style={styles.inputLabel}>{label}</Text>
        <Text style={styles.selectorValue}>
          {value !== null ? `${value} / 7 bars` : 'Select'}
        </Text>
      </View>

      <View style={styles.barButtonsRow}>
        {[0, 1, 2, 3, 4, 5, 6, 7].map((bar) => {
          const active = value === bar;
          return (
            <Pressable
              key={bar}
              onPress={() => onChange(bar)}
              style={[
                styles.barButton,
                active && styles.barButtonActive,
              ]}
            >
              <Text
                style={[
                  styles.barButtonText,
                  active && styles.barButtonTextActive,
                ]}
              >
                {bar}
              </Text>
            </Pressable>
          );
        })}
      </View>

      {approxEstimate ? (
        <View style={styles.approxGaugeHint}>
          <GaugeBarsPreview bars={value as number} compact />
          <Text style={styles.approxHintText}>
            Approx. {approxEstimate.minLitres.toFixed(1)}–
            {approxEstimate.maxLitres.toFixed(1)} L ({approxEstimate.label})
          </Text>
        </View>
      ) : null}
    </View>
  );
}

export default function FuelScreen() {
  const router = useRouter();

  const [entries, setEntries] = useState<FuelEntryRecord[]>([]);
  const [loading, setLoading] = useState(true);
  const [loadError, setLoadError] = useState('');
  const [suggestion, setSuggestion] = useState<OdometerSuggestion | null>(null);

  // Entry modal state
  const [modalVisible, setModalVisible] = useState(false);
  const [editingEntry, setEditingEntry] = useState<FuelEntryRecord | null>(null);
  const [draft, setDraft] = useState<FuelEntryDraft>(EMPTY_DRAFT);
  const [formErrors, setFormErrors] = useState<string[]>([]);
  const [pendingWarnings, setPendingWarnings] = useState<string[]>([]);
  const [saving, setSaving] = useState(false);

  const savingRef = useRef(false);

  const [dialog, setDialog] = useState<DialogState>({
    visible: false,
    title: '',
    message: '',
    variant: 'default',
  });

  const closeDialog = () => {
    setDialog((current) => ({ ...current, visible: false, actions: undefined }));
  };

  const showDialog = (
    title: string,
    message: string,
    variant: DialogState['variant'] = 'default',
    actions?: WayvoraDialogAction[]
  ) => {
    setDialog({ visible: true, title, message, variant, actions });
  };

  const loadFuelData = useCallback(async () => {
    try {
      setLoadError('');
      const [allEntries, bikeProfile] = await Promise.all([
        getAllFuelEntries(),
        getBikeProfile(),
      ]);

      setEntries(allEntries);

      const latestFuelEntry = allEntries[0] ?? null;
      const baseOdometerKm =
        latestFuelEntry?.odometer_km ??
        (bikeProfile && bikeProfile.odometer_km > 0
          ? bikeProfile.odometer_km
          : null);
      const baseSourceLabel = latestFuelEntry
        ? 'last fuel entry'
        : 'Garage odometer';
      const sinceIso = latestFuelEntry?.recorded_at ?? null;

      if (baseOdometerKm !== null) {
        const gpsStats = await getCompletedRideDistanceSince(sinceIso);
        setSuggestion(
          buildOdometerSuggestion({
            baseOdometerKm,
            baseSourceLabel,
            gpsDistanceMeters: gpsStats.distanceMeters,
            rideCount: gpsStats.rideCount,
          })
        );
      } else {
        setSuggestion(null);
      }
    } catch (error) {
      console.error('Could not load fuel data:', error);
      setLoadError('Unable to load fuel records from the database.');
    } finally {
      setLoading(false);
    }
  }, []);

  useFocusEffect(
    useCallback(() => {
      loadFuelData();
    }, [loadFuelData])
  );

  const summary = useMemo(() => calculateFuelSummary(entries), [entries]);

  const previousMaxOdometerKm = useMemo(() => {
    if (entries.length === 0) return null;
    return Math.max(...entries.map((e) => e.odometer_km));
  }, [entries]);

  const liveLitresPreview = useMemo(() => {
    const amount = Number(draft.amountInr.trim());
    const price = Number(draft.pricePerLitre.trim());
    if (
      !Number.isFinite(amount) ||
      !Number.isFinite(price) ||
      amount <= 0 ||
      price <= 0
    ) {
      return null;
    }
    return amount / price;
  }, [draft.amountInr, draft.pricePerLitre]);

  const openAddModal = () => {
    const lastPrice =
      entries.length > 0 ? entries[0].price_per_litre.toString() : '';

    setEditingEntry(null);
    setDraft({
      ...EMPTY_DRAFT,
      pricePerLitre: lastPrice,
      odometerKm: suggestion ? String(suggestion.suggestedOdometerKm) : '',
    });
    setFormErrors([]);
    setPendingWarnings([]);
    setModalVisible(true);
  };

  const openEditModal = (entry: FuelEntryRecord) => {
    setEditingEntry(entry);
    setDraft({
      amountInr: String(entry.amount_inr),
      pricePerLitre: String(entry.price_per_litre),
      odometerKm: String(entry.odometer_km),
      barsBefore: entry.bars_before,
      barsAfter: entry.bars_after,
      notes: entry.notes ?? '',
    });
    setFormErrors([]);
    setPendingWarnings([]);
    setModalVisible(true);
  };

  const closeModal = () => {
    if (savingRef.current) return;
    setModalVisible(false);
    setEditingEntry(null);
    setFormErrors([]);
    setPendingWarnings([]);
  };

  const updateDraft = <K extends keyof FuelEntryDraft>(
    key: K,
    value: FuelEntryDraft[K]
  ) => {
    setDraft((prev) => ({ ...prev, [key]: value }));
    if (formErrors.length > 0) setFormErrors([]);
    if (pendingWarnings.length > 0) setPendingWarnings([]);
  };

  const commitSave = async (bypassWarnings: boolean) => {
    if (savingRef.current) return;

    const validation = validateFuelEntryDraft(draft, {
      previousMaxOdometerKm,
      editingEntryId: editingEntry?.id ?? null,
    });

    if (!validation.valid || !validation.parsed) {
      setFormErrors(validation.errors);
      setPendingWarnings([]);
      return;
    }

    if (validation.requiresUnusualReadingConfirmation && !bypassWarnings) {
      setFormErrors([]);
      setPendingWarnings(validation.warnings);
      return;
    }

    savingRef.current = true;
    setSaving(true);
    setFormErrors([]);
    setPendingWarnings([]);

    try {
      if (editingEntry) {
        await updateFuelEntry(editingEntry.id, {
          ...validation.parsed,
          recorded_at: editingEntry.recorded_at,
        });
      } else {
        await createFuelEntry({
          ...validation.parsed,
          recorded_at: new Date().toISOString(),
        });
      }

      setModalVisible(false);
      setEditingEntry(null);
      await loadFuelData();
      showDialog(
        editingEntry ? 'Entry updated' : 'Fuel entry saved',
        editingEntry
          ? 'Your fuel entry has been updated and mileage estimates refreshed.'
          : `${validation.parsed.litres.toFixed(2)} L recorded at ${validation.parsed.odometer_km.toFixed(1)} km.`,
        'success'
      );
    } catch (error) {
      console.error('Could not save fuel entry:', error);
      setFormErrors(['Failed to save fuel entry. Please try again.']);
    } finally {
      savingRef.current = false;
      setSaving(false);
    }
  };

  const confirmDelete = (entry: FuelEntryRecord) => {
    showDialog(
      'Delete fuel entry?',
      `Remove the ${formatCurrency(entry.amount_inr, 0)} (${entry.litres.toFixed(2)} L) refill at ${entry.odometer_km.toFixed(1)} km? Mileage estimates will recalculate.`,
      'danger',
      [
        { label: 'Cancel', onPress: closeDialog },
        {
          label: 'Delete',
          destructive: true,
          onPress: async () => {
            closeDialog();
            try {
              await deleteFuelEntry(entry.id);
              await loadFuelData();
            } catch (error) {
              console.error('Could not delete fuel entry:', error);
              showDialog(
                'Delete failed',
                'Could not remove this fuel entry.',
                'error'
              );
            }
          },
        },
      ]
    );
  };

  const maxTrendMileage = useMemo(() => {
    const values = summary.trendIntervals
      .map((iv) => iv.estimatedMileageKml ?? 0)
      .filter((v) => v > 0);
    return values.length > 0 ? Math.max(...values) : 1;
  }, [summary.trendIntervals]);

  const maxMonthlySpend = useMemo(() => {
    const values = summary.monthlySpend.map((m) => m.totalAmountInr);
    return values.length > 0 ? Math.max(...values) : 1;
  }, [summary.monthlySpend]);

  return (
    <View style={styles.screen}>
      <StatusBar barStyle="light-content" />

      <ScrollView
        style={styles.container}
        contentContainerStyle={styles.content}
        showsVerticalScrollIndicator={false}
      >
        <View style={styles.topBar}>
          <Pressable
            onPress={() => router.back()}
            style={({ pressed }) => [
              styles.backButton,
              pressed && styles.pressed,
            ]}
          >
            <Text style={styles.backButtonText}>← Back</Text>
          </Pressable>

          <View style={styles.bikeChip}>
            <Text style={styles.bikeChipText}>
              {HERO_XTREME_125R_FUEL_CONFIG.tankCapacityLitres} L ·{' '}
              {HERO_XTREME_125R_FUEL_CONFIG.totalBars} BARS
            </Text>
          </View>
        </View>

        <View style={styles.headingBlock}>
          <Text style={styles.eyebrow}>
            {HERO_XTREME_125R_FUEL_CONFIG.motorcycleName.toUpperCase()}
          </Text>
          <Text style={styles.heading}>Fuel & mileage</Text>
          <Text style={styles.description}>
            Estimate real-world fuel efficiency from partial refills, odometer
            readings, and approximate 7-bar gauge observations.
          </Text>
        </View>

        {loadError ? (
          <View style={styles.errorBanner}>
            <Text style={styles.errorBannerText}>{loadError}</Text>
            <Pressable onPress={loadFuelData}>
              <Text style={styles.errorBannerAction}>Retry</Text>
            </Pressable>
          </View>
        ) : null}

        {loading ? (
          <View style={styles.loadingCard}>
            <ActivityIndicator size="large" color={COLORS.accent} />
            <Text style={styles.loadingText}>Loading fuel records...</Text>
          </View>
        ) : (
          <>
            {/* Estimated Mileage Hero */}
            <View style={styles.heroCard}>
              <View style={styles.heroTopRow}>
                <Text style={styles.heroLabel}>ESTIMATED AVERAGE MILEAGE</Text>
                <View style={styles.confidenceChip}>
                  <Text style={styles.confidenceChipText}>
                    {summary.confidenceLabel}
                  </Text>
                </View>
              </View>

              {summary.estimatedMileageKml !== null ? (
                <>
                  <View style={styles.mileageValueRow}>
                    <Text style={styles.mileageValue}>
                      {summary.estimatedMileageKml.toFixed(1)}
                    </Text>
                    <Text style={styles.mileageUnit}>km/l (est.)</Text>
                  </View>

                  {summary.mileageRangeKml ? (
                    <Text style={styles.rangeText}>
                      Gauge uncertainty band:{' '}
                      {summary.mileageRangeKml.min.toFixed(1)} –{' '}
                      {summary.mileageRangeKml.max.toFixed(1)} km/l
                    </Text>
                  ) : null}
                </>
              ) : (
                <Text style={styles.insufficientValue}>Insufficient data</Text>
              )}

              <Text style={styles.heroExplanation}>{summary.explanation}</Text>

              <View style={styles.modelNoteBox}>
                <Text style={styles.modelNoteText}>
                  {HERO_XTREME_125R_FUEL_CONFIG.modelNote}
                </Text>
              </View>
            </View>

            <Pressable
              onPress={openAddModal}
              style={({ pressed }) => [
                styles.primaryButton,
                pressed && styles.pressed,
              ]}
            >
              <Text style={styles.primaryButtonText}>+ Log Fuel Refill</Text>
            </Pressable>

            {/* Key Metrics Grid */}
            <View style={styles.metricsGrid}>
              <View style={styles.metricCard}>
                <Text style={styles.metricLabel}>TOTAL FUEL EXPENSES</Text>
                <Text style={styles.metricValue}>
                  {formatCurrency(summary.totalExpensesInr, 0)}
                </Text>
                <Text style={styles.metricSub}>
                  {summary.entryCount}{' '}
                  {summary.entryCount === 1 ? 'refill' : 'refills'} recorded
                </Text>
              </View>

              <View style={styles.metricCard}>
                <Text style={styles.metricLabel}>FUEL PURCHASED</Text>
                <Text style={styles.metricValue}>
                  {summary.totalLitresPurchased.toFixed(2)} L
                </Text>
                <Text style={styles.metricSub}>
                  {summary.weightedAvgPricePerLitre !== null
                    ? `Avg ${formatCurrency(summary.weightedAvgPricePerLitre)}/L`
                    : 'No price logged'}
                </Text>
              </View>

              <View style={styles.metricCard}>
                <Text style={styles.metricLabel}>EST. FUEL CONSUMED</Text>
                <Text
                  style={
                    summary.estimatedFuelConsumedLitres !== null
                      ? styles.metricValue
                      : styles.metricValueMuted
                  }
                >
                  {summary.estimatedFuelConsumedLitres !== null
                    ? `${summary.estimatedFuelConsumedLitres.toFixed(2)} L`
                    : 'Pending'}
                </Text>
                <Text style={styles.metricSub}>
                  {summary.totalTrackedDistanceKm !== null
                    ? `Over ${summary.totalTrackedDistanceKm.toFixed(1)} km`
                    : 'Needs 2+ odometer pts'}
                </Text>
              </View>

              <View style={styles.metricCard}>
                <Text style={styles.metricLabel}>FUEL COST / KM (EST.)</Text>
                <Text
                  style={
                    summary.estimatedCostPerKmInr !== null
                      ? styles.metricValue
                      : styles.metricValueMuted
                  }
                >
                  {summary.estimatedCostPerKmInr !== null
                    ? `${formatCurrency(summary.estimatedCostPerKmInr)}`
                    : 'Insufficient'}
                </Text>
                <Text style={styles.metricSub}>
                  Based on est. consumption
                </Text>
              </View>
            </View>

            {/* Empty state */}
            {entries.length === 0 ? (
              <View style={styles.emptyCard}>
                <Text style={styles.emptyGlyph}>◉</Text>
                <Text style={styles.emptyTitle}>No fuel entries yet</Text>
                <Text style={styles.emptyDescription}>
                  Log your first partial refill with amount paid, petrol price,
                  odometer reading, and fuel bars before/after refuelling.
                </Text>
              </View>
            ) : (
              <>
                {/* Mileage Trends */}
                <View style={styles.sectionHeader}>
                  <Text style={styles.sectionTitle}>Mileage trends</Text>
                  <Text style={styles.sectionSubtitle}>
                    ESTIMATED INTERVALS ONLY
                  </Text>
                </View>

                {summary.trendIntervals.length > 0 ? (
                  <View style={styles.card}>
                    {summary.trendIntervals.map((iv) => {
                      const kml = iv.estimatedMileageKml ?? 0;
                      const widthPct = Math.max(
                        8,
                        Math.min(100, (kml / maxTrendMileage) * 100)
                      );
                      return (
                        <View
                          key={`${iv.fromEntryId}-${iv.toEntryId}`}
                          style={styles.barChartRow}
                        >
                          <View style={styles.barChartMeta}>
                            <Text style={styles.barChartLabel}>
                              {formatShortDate(iv.fromDate)} →{' '}
                              {formatShortDate(iv.toDate)}
                            </Text>
                            <Text style={styles.barChartValue}>
                              ~{kml.toFixed(1)} km/l
                            </Text>
                          </View>
                          <View style={styles.barTrack}>
                            <View
                              style={[
                                styles.barFill,
                                { width: `${widthPct}%` },
                              ]}
                            />
                          </View>
                          <Text style={styles.barChartHint}>
                            {iv.distanceKm.toFixed(1)} km · est.{' '}
                            {iv.estimatedConsumedLitres?.toFixed(2) ?? '--'} L
                            consumed
                            {iv.relativeUncertainty !== null
                              ? ` (±${Math.round(iv.relativeUncertainty * 100)}%)`
                              : ''}
                          </Text>
                        </View>
                      );
                    })}
                  </View>
                ) : (
                  <View style={styles.infoNoticeCard}>
                    <Text style={styles.infoNoticeTitle}>
                      Insufficient interval data
                    </Text>
                    <Text style={styles.infoNoticeText}>
                      Single-refill intervals with small fuel-bar drops have
                      high gauge uncertainty. Keep logging refills as you ride
                      to unlock estimated trend bars.
                    </Text>
                  </View>
                )}

                {/* Monthly Fuel Expenditure */}
                <View style={styles.sectionHeader}>
                  <Text style={styles.sectionTitle}>Monthly expenditure</Text>
                  <Text style={styles.sectionSubtitle}>RECORDED SPEND</Text>
                </View>

                <View style={styles.card}>
                  {summary.monthlySpend.map((month) => {
                    const widthPct = Math.max(
                      8,
                      Math.min(100, (month.totalAmountInr / maxMonthlySpend) * 100)
                    );
                    return (
                      <View key={month.monthKey} style={styles.barChartRow}>
                        <View style={styles.barChartMeta}>
                          <Text style={styles.barChartLabel}>{month.label}</Text>
                          <Text style={styles.barChartValue}>
                            {formatCurrency(month.totalAmountInr, 0)}
                          </Text>
                        </View>
                        <View style={styles.barTrack}>
                          <View
                            style={[styles.barFill, { width: `${widthPct}%` }]}
                          />
                        </View>
                        <Text style={styles.barChartHint}>
                          {month.totalLitres.toFixed(2)} L · {month.entryCount}{' '}
                          {month.entryCount === 1 ? 'refill' : 'refills'}
                        </Text>
                      </View>
                    );
                  })}
                </View>

                {/* Refuelling History */}
                <View style={styles.sectionHeader}>
                  <Text style={styles.sectionTitle}>Refuelling history</Text>
                  <Text style={styles.sectionSubtitle}>
                    {entries.length}{' '}
                    {entries.length === 1 ? 'RECORD' : 'RECORDS'}
                  </Text>
                </View>

                <View style={styles.historyList}>
                  {entries.map((entry) => {
                    const unusual = entry.bars_after < entry.bars_before;
                    return (
                      <View key={entry.id} style={styles.historyCard}>
                        <View style={styles.historyTop}>
                          <View style={styles.historyAmountBlock}>
                            <Text style={styles.historyAmount}>
                              {formatCurrency(entry.amount_inr)}
                            </Text>
                            <Text style={styles.historyDate}>
                              {formatDateTime(entry.recorded_at)}
                            </Text>
                          </View>

                          <View style={styles.litresBadge}>
                            <Text style={styles.litresBadgeText}>
                              {entry.litres.toFixed(2)} L
                            </Text>
                          </View>
                        </View>

                        <View style={styles.historyStatsRow}>
                          <View style={styles.historyStat}>
                            <Text style={styles.historyStatLabel}>ODOMETER</Text>
                            <Text style={styles.historyStatValue}>
                              {entry.odometer_km.toLocaleString('en-IN', {
                                maximumFractionDigits: 1,
                              })}{' '}
                              km
                            </Text>
                          </View>
                          <View style={styles.historyStat}>
                            <Text style={styles.historyStatLabel}>PRICE / L</Text>
                            <Text style={styles.historyStatValue}>
                              {formatCurrency(entry.price_per_litre)}
                            </Text>
                          </View>
                          <View style={styles.historyStat}>
                            <Text style={styles.historyStatLabel}>
                              FUEL BARS
                            </Text>
                            <Text
                              style={[
                                styles.historyStatValue,
                                unusual && styles.unusualText,
                              ]}
                            >
                              {entry.bars_before} → {entry.bars_after}
                            </Text>
                          </View>
                        </View>

                        <View style={styles.historyGaugeRow}>
                          <GaugeBarsPreview bars={entry.bars_after} compact />
                          {unusual ? (
                            <Text style={styles.unusualTag}>
                              UNUSUAL READING
                            </Text>
                          ) : null}
                        </View>

                        {entry.notes ? (
                          <Text style={styles.historyNotes}>{entry.notes}</Text>
                        ) : null}

                        <View style={styles.historyActions}>
                          <Pressable
                            onPress={() => openEditModal(entry)}
                            style={styles.historyActionBtn}
                          >
                            <Text style={styles.historyActionText}>Edit</Text>
                          </Pressable>
                          <Pressable
                            onPress={() => confirmDelete(entry)}
                            style={[
                              styles.historyActionBtn,
                              styles.historyDeleteBtn,
                            ]}
                          >
                            <Text style={styles.historyDeleteText}>Delete</Text>
                          </Pressable>
                        </View>
                      </View>
                    );
                  })}
                </View>
              </>
            )}

            <Text style={styles.footer}>
              WAYVORA · ESTIMATES ONLY · CHECK YOUR ODOMETER
            </Text>
          </>
        )}
      </ScrollView>

      {/* Add / Edit Fuel Entry Modal */}
      <Modal
        visible={modalVisible}
        transparent
        animationType="slide"
        statusBarTranslucent
        onRequestClose={closeModal}
      >
        <KeyboardAvoidingView
          style={styles.modalBackdrop}
          behavior={Platform.OS === 'ios' ? 'padding' : undefined}
        >
          <View style={styles.modalSheet}>
            <View style={styles.modalHeader}>
              <View>
                <Text style={styles.modalEyebrow}>
                  {editingEntry ? 'UPDATE RECORD' : 'NEW REFILL'}
                </Text>
                <Text style={styles.modalTitle}>
                  {editingEntry ? 'Edit fuel entry' : 'Log fuel refill'}
                </Text>
              </View>
              <Pressable onPress={closeModal} disabled={saving}>
                <Text style={styles.modalCloseText}>Close</Text>
              </Pressable>
            </View>

            <ScrollView
              showsVerticalScrollIndicator={false}
              keyboardShouldPersistTaps="handled"
              contentContainerStyle={styles.modalContent}
            >
              <View style={styles.inputRow}>
                <View style={styles.inputCol}>
                  <Text style={styles.inputLabel}>AMOUNT PAID (₹)</Text>
                  <TextInput
                    style={styles.input}
                    value={draft.amountInr}
                    onChangeText={(v) => updateDraft('amountInr', v)}
                    placeholder="e.g. 500"
                    placeholderTextColor={COLORS.muted}
                    keyboardType="decimal-pad"
                  />
                </View>

                <View style={styles.inputCol}>
                  <Text style={styles.inputLabel}>PRICE / LITRE (₹)</Text>
                  <TextInput
                    style={styles.input}
                    value={draft.pricePerLitre}
                    onChangeText={(v) => updateDraft('pricePerLitre', v)}
                    placeholder="e.g. 104.50"
                    placeholderTextColor={COLORS.muted}
                    keyboardType="decimal-pad"
                  />
                </View>
              </View>

              <View style={styles.litresPreview}>
                <Text style={styles.litresPreviewLabel}>
                  CALCULATED FUEL PURCHASED
                </Text>
                <Text style={styles.litresPreviewValue}>
                  {liveLitresPreview !== null
                    ? `${liveLitresPreview.toFixed(2)} L`
                    : '--'}
                </Text>
              </View>

              <Text style={styles.inputLabel}>ODOMETER READING (KM)</Text>
              <TextInput
                style={styles.input}
                value={draft.odometerKm}
                onChangeText={(v) => updateDraft('odometerKm', v)}
                placeholder="Enter current odometer km"
                placeholderTextColor={COLORS.muted}
                keyboardType="decimal-pad"
              />

              {!editingEntry && suggestion ? (
                <View style={styles.suggestionCard}>
                  <View style={styles.suggestionTextBlock}>
                    <Text style={styles.suggestionLabel}>
                      GPS-ASSISTED SUGGESTION
                    </Text>
                    <Text style={styles.suggestionValue}>
                      {suggestion.suggestedOdometerKm.toFixed(1)} km
                    </Text>
                    <Text style={styles.suggestionDesc}>
                      {suggestion.description} Always verify against your bike's
                      odometer.
                    </Text>
                  </View>

                  <Pressable
                    style={styles.suggestionBtn}
                    onPress={() =>
                      updateDraft(
                        'odometerKm',
                        String(suggestion.suggestedOdometerKm)
                      )
                    }
                  >
                    <Text style={styles.suggestionBtnText}>Use</Text>
                  </Pressable>
                </View>
              ) : null}

              <BarSelector
                label="FUEL BARS BEFORE REFUELLING"
                value={draft.barsBefore}
                onChange={(v) => updateDraft('barsBefore', v)}
              />

              <BarSelector
                label="FUEL BARS AFTER REFUELLING"
                value={draft.barsAfter}
                onChange={(v) => updateDraft('barsAfter', v)}
              />

              <Text style={styles.inputLabel}>NOTES (OPTIONAL)</Text>
              <TextInput
                style={[styles.input, styles.notesInput]}
                value={draft.notes}
                onChangeText={(v) => updateDraft('notes', v)}
                placeholder="Station, traffic, highway ride..."
                placeholderTextColor={COLORS.muted}
                multiline
                textAlignVertical="top"
              />

              {formErrors.length > 0 ? (
                <View style={styles.validationBox}>
                  {formErrors.map((err, i) => (
                    <Text key={i} style={styles.validationErrorText}>
                      • {err}
                    </Text>
                  ))}
                </View>
              ) : null}

              {pendingWarnings.length > 0 ? (
                <View style={styles.warningBox}>
                  <Text style={styles.warningTitle}>
                    CONFIRM UNUSUAL READING
                  </Text>
                  {pendingWarnings.map((w, i) => (
                    <Text key={i} style={styles.warningText}>
                      • {w}
                    </Text>
                  ))}
                  <View style={styles.warningActions}>
                    <Pressable
                      onPress={() => setPendingWarnings([])}
                      style={styles.cancelButton}
                    >
                      <Text style={styles.cancelButtonText}>Review</Text>
                    </Pressable>
                    <Pressable
                      onPress={() => commitSave(true)}
                      disabled={saving}
                      style={[
                        styles.confirmWarningButton,
                        saving && styles.disabledButton,
                      ]}
                    >
                      <Text style={styles.confirmWarningText}>
                        Save anyway
                      </Text>
                    </Pressable>
                  </View>
                </View>
              ) : null}

              {pendingWarnings.length === 0 ? (
                <View style={styles.modalActions}>
                  <Pressable
                    onPress={closeModal}
                    disabled={saving}
                    style={styles.cancelButton}
                  >
                    <Text style={styles.cancelButtonText}>Cancel</Text>
                  </Pressable>
                  <Pressable
                    onPress={() => commitSave(false)}
                    disabled={saving}
                    style={[
                      styles.saveButton,
                      saving && styles.disabledButton,
                    ]}
                  >
                    {saving ? (
                      <ActivityIndicator color={COLORS.background} />
                    ) : (
                      <Text style={styles.saveButtonText}>
                        {editingEntry ? 'Save changes' : 'Save entry'}
                      </Text>
                    )}
                  </Pressable>
                </View>
              ) : null}
            </ScrollView>
          </View>
        </KeyboardAvoidingView>
      </Modal>

      <WayvoraDialog
        visible={dialog.visible}
        title={dialog.title}
        message={dialog.message}
        variant={dialog.variant}
        actions={dialog.actions}
        onClose={closeDialog}
      />
    </View>
  );
}

const styles = StyleSheet.create({
  screen: {
    flex: 1,
    backgroundColor: COLORS.background,
  },
  container: {
    flex: 1,
    backgroundColor: COLORS.background,
  },
  content: {
    paddingHorizontal: 22,
    paddingTop: 22,
    paddingBottom: 44,
  },
  topBar: {
    flexDirection: 'row',
    justifyContent: 'space-between',
    alignItems: 'center',
    marginBottom: 24,
  },
  backButton: {
    backgroundColor: COLORS.card,
    borderWidth: 1,
    borderColor: COLORS.border,
    borderRadius: 10,
    paddingHorizontal: 13,
    paddingVertical: 9,
  },
  backButtonText: {
    color: COLORS.text,
    fontSize: 11,
    fontWeight: '800',
  },
  bikeChip: {
    backgroundColor: COLORS.card,
    borderWidth: 1,
    borderColor: COLORS.border,
    borderRadius: 8,
    paddingHorizontal: 10,
    paddingVertical: 7,
  },
  bikeChipText: {
    color: COLORS.accent,
    fontSize: 8,
    fontWeight: '800',
    letterSpacing: 1.3,
  },
  headingBlock: {
    marginBottom: 22,
  },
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
  errorBanner: {
    flexDirection: 'row',
    justifyContent: 'space-between',
    alignItems: 'center',
    backgroundColor: COLORS.card,
    borderWidth: 1,
    borderColor: COLORS.danger,
    borderRadius: 12,
    padding: 13,
    marginBottom: 16,
  },
  errorBannerText: {
    color: COLORS.text,
    fontSize: 11,
    flex: 1,
    marginRight: 10,
  },
  errorBannerAction: {
    color: COLORS.accent,
    fontSize: 11,
    fontWeight: '800',
  },
  loadingCard: {
    backgroundColor: COLORS.card,
    borderWidth: 1,
    borderColor: COLORS.border,
    borderRadius: 18,
    padding: 36,
    alignItems: 'center',
  },
  loadingText: {
    color: COLORS.muted,
    fontSize: 12,
    marginTop: 12,
  },
  heroCard: {
    backgroundColor: COLORS.card,
    borderWidth: 1,
    borderColor: COLORS.border,
    borderRadius: 19,
    padding: 18,
    marginBottom: 14,
  },
  heroTopRow: {
    flexDirection: 'row',
    justifyContent: 'space-between',
    alignItems: 'center',
    gap: 8,
  },
  heroLabel: {
    color: COLORS.muted,
    fontSize: 8,
    fontWeight: '800',
    letterSpacing: 1.3,
    flex: 1,
  },
  confidenceChip: {
    backgroundColor: COLORS.cardLight,
    borderWidth: 1,
    borderColor: COLORS.border,
    borderRadius: 6,
    paddingHorizontal: 8,
    paddingVertical: 5,
  },
  confidenceChipText: {
    color: COLORS.accent,
    fontSize: 7,
    fontWeight: '800',
    letterSpacing: 1,
  },
  mileageValueRow: {
    flexDirection: 'row',
    alignItems: 'baseline',
    gap: 8,
    marginTop: 12,
  },
  mileageValue: {
    color: COLORS.text,
    fontSize: 42,
    fontWeight: '800',
    letterSpacing: -1,
  },
  mileageUnit: {
    color: COLORS.muted,
    fontSize: 14,
    fontWeight: '700',
  },
  insufficientValue: {
    color: COLORS.text,
    fontSize: 26,
    fontWeight: '800',
    marginTop: 14,
  },
  rangeText: {
    color: COLORS.accent,
    fontSize: 11,
    fontWeight: '600',
    marginTop: 4,
  },
  heroExplanation: {
    color: COLORS.muted,
    fontSize: 11,
    lineHeight: 17,
    marginTop: 10,
  },
  modelNoteBox: {
    backgroundColor: COLORS.cardLight,
    borderRadius: 10,
    padding: 11,
    marginTop: 14,
  },
  modelNoteText: {
    color: COLORS.muted,
    fontSize: 10,
    lineHeight: 15,
  },
  primaryButton: {
    backgroundColor: COLORS.accent,
    borderRadius: 12,
    paddingVertical: 15,
    alignItems: 'center',
    justifyContent: 'center',
    marginBottom: 18,
  },
  primaryButtonText: {
    color: COLORS.background,
    fontSize: 12,
    fontWeight: '900',
    letterSpacing: 0.3,
  },
  metricsGrid: {
    flexDirection: 'row',
    flexWrap: 'wrap',
    gap: 11,
    marginBottom: 10,
  },
  metricCard: {
    width: '48%',
    flexGrow: 1,
    backgroundColor: COLORS.card,
    borderWidth: 1,
    borderColor: COLORS.border,
    borderRadius: 15,
    padding: 14,
  },
  metricLabel: {
    color: COLORS.muted,
    fontSize: 8,
    fontWeight: '800',
    letterSpacing: 1.1,
  },
  metricValue: {
    color: COLORS.text,
    fontSize: 19,
    fontWeight: '800',
    marginTop: 8,
  },
  metricValueMuted: {
    color: COLORS.muted,
    fontSize: 16,
    fontWeight: '800',
    marginTop: 8,
  },
  metricSub: {
    color: COLORS.muted,
    fontSize: 10,
    marginTop: 5,
  },
  sectionHeader: {
    marginTop: 26,
    marginBottom: 13,
  },
  sectionTitle: {
    color: COLORS.text,
    fontSize: 18,
    fontWeight: '800',
    letterSpacing: -0.3,
  },
  sectionSubtitle: {
    color: COLORS.muted,
    fontSize: 8,
    fontWeight: '800',
    letterSpacing: 1.4,
    marginTop: 5,
  },
  card: {
    backgroundColor: COLORS.card,
    borderWidth: 1,
    borderColor: COLORS.border,
    borderRadius: 16,
    padding: 15,
    gap: 14,
  },
  barChartRow: {
    gap: 5,
  },
  barChartMeta: {
    flexDirection: 'row',
    justifyContent: 'space-between',
    alignItems: 'center',
  },
  barChartLabel: {
    color: COLORS.text,
    fontSize: 12,
    fontWeight: '700',
  },
  barChartValue: {
    color: COLORS.accent,
    fontSize: 12,
    fontWeight: '800',
  },
  barTrack: {
    height: 7,
    borderRadius: 4,
    backgroundColor: COLORS.cardLight,
    overflow: 'hidden',
  },
  barFill: {
    height: '100%',
    borderRadius: 4,
    backgroundColor: COLORS.accent,
  },
  barChartHint: {
    color: COLORS.muted,
    fontSize: 10,
  },
  infoNoticeCard: {
    backgroundColor: COLORS.card,
    borderWidth: 1,
    borderColor: COLORS.border,
    borderRadius: 15,
    padding: 16,
  },
  infoNoticeTitle: {
    color: COLORS.text,
    fontSize: 13,
    fontWeight: '800',
  },
  infoNoticeText: {
    color: COLORS.muted,
    fontSize: 11,
    lineHeight: 17,
    marginTop: 6,
  },
  emptyCard: {
    backgroundColor: COLORS.card,
    borderWidth: 1,
    borderColor: COLORS.border,
    borderRadius: 17,
    padding: 28,
    alignItems: 'center',
    marginTop: 18,
  },
  emptyGlyph: {
    color: COLORS.accent,
    fontSize: 34,
    marginBottom: 8,
  },
  emptyTitle: {
    color: COLORS.text,
    fontSize: 16,
    fontWeight: '800',
  },
  emptyDescription: {
    color: COLORS.muted,
    fontSize: 12,
    lineHeight: 18,
    textAlign: 'center',
    marginTop: 8,
  },
  historyList: {
    gap: 12,
  },
  historyCard: {
    backgroundColor: COLORS.card,
    borderWidth: 1,
    borderColor: COLORS.border,
    borderRadius: 16,
    padding: 15,
  },
  historyTop: {
    flexDirection: 'row',
    justifyContent: 'space-between',
    alignItems: 'flex-start',
  },
  historyAmountBlock: {
    flex: 1,
    marginRight: 10,
  },
  historyAmount: {
    color: COLORS.text,
    fontSize: 19,
    fontWeight: '800',
  },
  historyDate: {
    color: COLORS.muted,
    fontSize: 10,
    marginTop: 3,
  },
  litresBadge: {
    backgroundColor: COLORS.cardLight,
    borderWidth: 1,
    borderColor: COLORS.border,
    borderRadius: 8,
    paddingHorizontal: 9,
    paddingVertical: 6,
  },
  litresBadgeText: {
    color: COLORS.accent,
    fontSize: 11,
    fontWeight: '800',
  },
  historyStatsRow: {
    flexDirection: 'row',
    marginTop: 14,
    paddingTop: 12,
    borderTopWidth: 1,
    borderTopColor: COLORS.border,
    justifyContent: 'space-between',
    gap: 8,
  },
  historyStat: {
    flex: 1,
  },
  historyStatLabel: {
    color: COLORS.muted,
    fontSize: 8,
    fontWeight: '800',
    letterSpacing: 1,
  },
  historyStatValue: {
    color: COLORS.text,
    fontSize: 12,
    fontWeight: '700',
    marginTop: 4,
  },
  unusualText: {
    color: COLORS.danger,
  },
  historyGaugeRow: {
    flexDirection: 'row',
    alignItems: 'center',
    justifyContent: 'space-between',
    marginTop: 12,
    gap: 10,
  },
  unusualTag: {
    color: COLORS.danger,
    fontSize: 8,
    fontWeight: '800',
    letterSpacing: 1,
  },
  historyNotes: {
    color: COLORS.muted,
    fontSize: 11,
    lineHeight: 16,
    marginTop: 10,
  },
  historyActions: {
    flexDirection: 'row',
    gap: 8,
    marginTop: 14,
  },
  historyActionBtn: {
    backgroundColor: COLORS.cardLight,
    borderWidth: 1,
    borderColor: COLORS.border,
    borderRadius: 8,
    paddingHorizontal: 14,
    paddingVertical: 8,
  },
  historyActionText: {
    color: COLORS.accent,
    fontSize: 10,
    fontWeight: '800',
  },
  historyDeleteBtn: {
    borderColor: COLORS.border,
  },
  historyDeleteText: {
    color: COLORS.danger,
    fontSize: 10,
    fontWeight: '800',
  },
  gaugeRow: {
    flexDirection: 'row',
    gap: 4,
  },
  gaugeSegment: {
    width: 16,
    height: 7,
    borderRadius: 2,
  },
  gaugeSegmentCompact: {
    width: 14,
    height: 5,
    borderRadius: 2,
  },
  gaugeSegmentFilled: {
    backgroundColor: COLORS.accent,
  },
  gaugeSegmentEmpty: {
    backgroundColor: COLORS.border,
  },
  footer: {
    color: COLORS.muted,
    fontSize: 8,
    fontWeight: '700',
    letterSpacing: 1.6,
    textAlign: 'center',
    marginTop: 30,
  },
  pressed: {
    opacity: 0.78,
  },
  disabledButton: {
    opacity: 0.6,
  },
  // Modal styles
  modalBackdrop: {
    flex: 1,
    backgroundColor: 'rgba(0,0,0,0.78)',
    justifyContent: 'flex-end',
  },
  modalSheet: {
    maxHeight: '92%',
    backgroundColor: COLORS.card,
    borderTopLeftRadius: 22,
    borderTopRightRadius: 22,
    borderTopWidth: 1,
    borderColor: COLORS.border,
    paddingTop: 18,
  },
  modalHeader: {
    flexDirection: 'row',
    justifyContent: 'space-between',
    alignItems: 'flex-start',
    paddingHorizontal: 20,
    paddingBottom: 14,
    borderBottomWidth: 1,
    borderBottomColor: COLORS.border,
  },
  modalEyebrow: {
    color: COLORS.muted,
    fontSize: 8,
    fontWeight: '800',
    letterSpacing: 1.5,
  },
  modalTitle: {
    color: COLORS.text,
    fontSize: 20,
    fontWeight: '800',
    marginTop: 4,
  },
  modalCloseText: {
    color: COLORS.accent,
    fontSize: 12,
    fontWeight: '700',
    paddingVertical: 4,
    paddingHorizontal: 6,
  },
  modalContent: {
    paddingHorizontal: 20,
    paddingTop: 14,
    paddingBottom: 32,
  },
  inputRow: {
    flexDirection: 'row',
    gap: 11,
  },
  inputCol: {
    flex: 1,
  },
  inputLabel: {
    color: COLORS.accent,
    fontSize: 9,
    fontWeight: '800',
    letterSpacing: 1,
    marginTop: 14,
    marginBottom: 7,
  },
  input: {
    backgroundColor: COLORS.cardLight,
    color: COLORS.text,
    borderWidth: 1,
    borderColor: COLORS.border,
    borderRadius: 10,
    paddingHorizontal: 13,
    paddingVertical: 11,
    fontSize: 13,
  },
  notesInput: {
    minHeight: 74,
  },
  litresPreview: {
    flexDirection: 'row',
    justifyContent: 'space-between',
    alignItems: 'center',
    backgroundColor: COLORS.cardLight,
    borderRadius: 10,
    paddingHorizontal: 13,
    paddingVertical: 10,
    marginTop: 12,
  },
  litresPreviewLabel: {
    color: COLORS.muted,
    fontSize: 8,
    fontWeight: '800',
    letterSpacing: 1,
  },
  litresPreviewValue: {
    color: COLORS.text,
    fontSize: 14,
    fontWeight: '800',
  },
  suggestionCard: {
    flexDirection: 'row',
    alignItems: 'center',
    backgroundColor: COLORS.cardLight,
    borderWidth: 1,
    borderColor: COLORS.border,
    borderRadius: 11,
    padding: 12,
    marginTop: 10,
    gap: 10,
  },
  suggestionTextBlock: {
    flex: 1,
  },
  suggestionLabel: {
    color: COLORS.muted,
    fontSize: 8,
    fontWeight: '800',
    letterSpacing: 1.1,
  },
  suggestionValue: {
    color: COLORS.text,
    fontSize: 14,
    fontWeight: '800',
    marginTop: 2,
  },
  suggestionDesc: {
    color: COLORS.muted,
    fontSize: 10,
    lineHeight: 14,
    marginTop: 3,
  },
  suggestionBtn: {
    backgroundColor: COLORS.accent,
    borderRadius: 8,
    paddingHorizontal: 12,
    paddingVertical: 8,
  },
  suggestionBtnText: {
    color: COLORS.background,
    fontSize: 10,
    fontWeight: '900',
  },
  selectorBlock: {
    marginTop: 4,
  },
  selectorHeader: {
    flexDirection: 'row',
    justifyContent: 'space-between',
    alignItems: 'flex-end',
  },
  selectorValue: {
    color: COLORS.muted,
    fontSize: 10,
    fontWeight: '700',
    marginBottom: 7,
  },
  barButtonsRow: {
    flexDirection: 'row',
    gap: 6,
  },
  barButton: {
    flex: 1,
    backgroundColor: COLORS.cardLight,
    borderWidth: 1,
    borderColor: COLORS.border,
    borderRadius: 8,
    paddingVertical: 10,
    alignItems: 'center',
  },
  barButtonActive: {
    backgroundColor: COLORS.accent,
    borderColor: COLORS.accent,
  },
  barButtonText: {
    color: COLORS.text,
    fontSize: 12,
    fontWeight: '700',
  },
  barButtonTextActive: {
    color: COLORS.background,
    fontWeight: '900',
  },
  approxGaugeHint: {
    marginTop: 8,
    gap: 5,
  },
  approxHintText: {
    color: COLORS.muted,
    fontSize: 10,
  },
  validationBox: {
    backgroundColor: COLORS.cardLight,
    borderWidth: 1,
    borderColor: COLORS.danger,
    borderRadius: 10,
    padding: 12,
    marginTop: 16,
    gap: 4,
  },
  validationErrorText: {
    color: COLORS.danger,
    fontSize: 11,
    lineHeight: 16,
  },
  warningBox: {
    backgroundColor: COLORS.cardLight,
    borderWidth: 1,
    borderColor: COLORS.accent,
    borderRadius: 12,
    padding: 13,
    marginTop: 16,
    gap: 6,
  },
  warningTitle: {
    color: COLORS.text,
    fontSize: 9,
    fontWeight: '800',
    letterSpacing: 1.2,
  },
  warningText: {
    color: COLORS.muted,
    fontSize: 11,
    lineHeight: 16,
  },
  warningActions: {
    flexDirection: 'row',
    gap: 10,
    marginTop: 8,
  },
  confirmWarningButton: {
    flex: 1.3,
    backgroundColor: COLORS.accent,
    borderRadius: 10,
    paddingVertical: 12,
    alignItems: 'center',
  },
  confirmWarningText: {
    color: COLORS.background,
    fontSize: 12,
    fontWeight: '800',
  },
  modalActions: {
    flexDirection: 'row',
    gap: 10,
    marginTop: 22,
  },
  cancelButton: {
    flex: 1,
    borderWidth: 1,
    borderColor: COLORS.border,
    borderRadius: 10,
    paddingVertical: 13,
    alignItems: 'center',
  },
  cancelButtonText: {
    color: COLORS.muted,
    fontSize: 12,
    fontWeight: '700',
  },
  saveButton: {
    flex: 1.5,
    backgroundColor: COLORS.accent,
    borderRadius: 10,
    paddingVertical: 13,
    alignItems: 'center',
    justifyContent: 'center',
  },
  saveButtonText: {
    color: COLORS.background,
    fontSize: 12,
    fontWeight: '900',
  },
});
