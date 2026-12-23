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

import RepairFormModal from '../../components/RepairFormModal';
import WayvoraDialog, {
  type WayvoraDialogAction,
} from '../../components/WayvoraDialog';
import {
  buildUnifiedHistory,
  calculateRepairSummary,
  type HistoryFilter,
  type RepairRecordData,
  type RepairRecordParsed,
} from '../../services/repairRecords';
import {
  calculateMaintenanceDashboardSummary,
  formatIntervalSummary,
  getTodayIsoDate,
  type MaintenanceIntervalDraft,
  type MaintenanceItemEvaluation,
  type MaintenanceItemRecord,
  type MaintenanceRecordDraft,
  type MaintenanceServiceRecord,
  type MaintenanceStatus,
  resolveReliableOdometer,
  validateIntervalDraft,
  validateMaintenanceRecordDraft,
} from '../../services/maintenanceCalculations';
import {
  createCustomMaintenanceItem,
  createMaintenanceRecord,
  createRepairRecord,
  deleteMaintenanceRecord,
  deleteRepairRecord,
  getAllMaintenanceItems,
  getAllMaintenanceRecords,
  getAllRepairRecords,
  getBikeProfile,
  getLatestFuelOdometer,
  updateMaintenanceRecord,
  updateRepairRecord,
} from '../../services/rideDatabase';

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

type DialogState = {
  visible: boolean;
  title: string;
  message: string;
  variant: 'default' | 'success' | 'error' | 'danger';
  actions?: WayvoraDialogAction[];
};

const EMPTY_RECORD_DRAFT: MaintenanceRecordDraft = {
  itemId: null,
  serviceDate: getTodayIsoDate(),
  odometerKm: '',
  costInr: '',
  workshop: '',
  notes: '',
  nextDueOdometerKm: '',
  nextDueDate: '',
};

const EMPTY_INTERVAL_DRAFT: MaintenanceIntervalDraft = {
  intervalKm: '',
  intervalDays: '',
  intervalMonths: '',
  dueSoonKm: '',
  dueSoonDays: '',
  notes: '',
};

function formatCurrency(value: number): string {
  return `₹${value.toLocaleString('en-IN', {
    minimumFractionDigits: 0,
    maximumFractionDigits: 0,
  })}`;
}

function getStatusColors(status: MaintenanceStatus) {
  switch (status) {
    case 'OVERDUE':
      return { border: COLORS.danger, text: COLORS.danger };
    case 'DUE SOON':
      return { border: COLORS.accent, text: COLORS.text };
    case 'GOOD':
      return { border: COLORS.border, text: COLORS.accent };
    case 'NOT CONFIGURED':
      return { border: COLORS.border, text: COLORS.muted };
  }
}

function StatusBadge({ status }: { status: MaintenanceStatus }) {
  const palette = getStatusColors(status);
  return (
    <View style={[styles.statusBadge, { borderColor: palette.border }]}>
      <Text style={[styles.statusBadgeText, { color: palette.text }]}>
        {status}
      </Text>
    </View>
  );
}

export default function MaintenanceDashboardScreen() {
  const router = useRouter();

  const [items, setItems] = useState<MaintenanceItemRecord[]>([]);
  const [records, setRecords] = useState<MaintenanceServiceRecord[]>([]);
  const [repairs, setRepairs] = useState<RepairRecordData[]>([]);
  const [historyFilter, setHistoryFilter] = useState<HistoryFilter>('all');
  const [odometerInfo, setOdometerInfo] = useState(() =>
    resolveReliableOdometer({
      latestFuelOdometerKm: null,
      latestMaintenanceOdometerKm: null,
      garageOdometerKm: null,
    })
  );
  const [loading, setLoading] = useState(true);
  const [loadError, setLoadError] = useState('');

  // Log/edit record modal state
  const [recordModalVisible, setRecordModalVisible] = useState(false);
  const [editingRecord, setEditingRecord] =
    useState<MaintenanceServiceRecord | null>(null);
  const [recordDraft, setRecordDraft] =
    useState<MaintenanceRecordDraft>(EMPTY_RECORD_DRAFT);
  const [recordErrors, setRecordErrors] = useState<string[]>([]);
  const [savingRecord, setSavingRecord] = useState(false);
  const savingRecordRef = useRef(false);

  // Add custom item modal state
  const [customModalVisible, setCustomModalVisible] = useState(false);
  const [customName, setCustomName] = useState('');
  const [customIntervalDraft, setCustomIntervalDraft] =
    useState<MaintenanceIntervalDraft>(EMPTY_INTERVAL_DRAFT);
  const [customErrors, setCustomErrors] = useState<string[]>([]);
  const [savingCustom, setSavingCustom] = useState(false);
  const savingCustomRef = useRef(false);

  // Repair / part replacement modal state
  const [repairModalVisible, setRepairModalVisible] = useState(false);
  const [editingRepair, setEditingRepair] = useState<RepairRecordData | null>(
    null
  );

  const [dialog, setDialog] = useState<DialogState>({
    visible: false,
    title: '',
    message: '',
    variant: 'default',
  });

  const closeDialog = () => {
    setDialog((curr) => ({ ...curr, visible: false, actions: undefined }));
  };

  const showDialog = (
    title: string,
    message: string,
    variant: DialogState['variant'] = 'default',
    actions?: WayvoraDialogAction[]
  ) => {
    setDialog({ visible: true, title, message, variant, actions });
  };

  const loadData = useCallback(async () => {
    try {
      setLoadError('');
      const [allItems, allRecords, allRepairs, latestFuel, bikeProfile] =
        await Promise.all([
          getAllMaintenanceItems(),
          getAllMaintenanceRecords(),
          getAllRepairRecords(),
          getLatestFuelOdometer(),
          getBikeProfile(),
        ]);

      setItems(allItems);
      setRecords(allRecords);
      setRepairs(allRepairs);

      const latestMaintenance = allRecords.reduce<MaintenanceServiceRecord | null>(
        (best, curr) => {
          if (!best || curr.odometer_km > best.odometer_km) return curr;
          return best;
        },
        null
      );

      setOdometerInfo(
        resolveReliableOdometer({
          latestFuelOdometerKm: latestFuel?.odometer_km ?? null,
          latestFuelRecordedAt: latestFuel?.recorded_at ?? null,
          latestMaintenanceOdometerKm: latestMaintenance?.odometer_km ?? null,
          latestMaintenanceDate: latestMaintenance?.service_date ?? null,
          garageOdometerKm: bikeProfile?.odometer_km ?? null,
        })
      );
    } catch (error) {
      console.error('Could not load maintenance data:', error);
      setLoadError('Unable to load maintenance records from the database.');
    } finally {
      setLoading(false);
    }
  }, []);

  useFocusEffect(
    useCallback(() => {
      loadData();
    }, [loadData])
  );

  const summary = useMemo(
    () => calculateMaintenanceDashboardSummary(items, records, odometerInfo),
    [items, records, odometerInfo]
  );

  const itemNameById = useMemo(() => {
    const map = new Map<number, string>();
    for (const item of items) {
      map.set(item.id, item.name);
    }
    return map;
  }, [items]);

  const repairSummary = useMemo(
    () => calculateRepairSummary(repairs),
    [repairs]
  );

  const unifiedHistory = useMemo(
    () =>
      buildUnifiedHistory({
        maintenanceRecords: records,
        maintenanceItemNames: itemNameById,
        repairRecords: repairs,
        filter: historyFilter,
      }),
    [records, itemNameById, repairs, historyFilter]
  );

  const totalHistoryCount = records.length + repairs.length;

  const openLogRepairModal = () => {
    setEditingRepair(null);
    setRepairModalVisible(true);
  };

  const openEditRepairModal = (repair: RepairRecordData) => {
    setEditingRepair(repair);
    setRepairModalVisible(true);
  };

  const handleSaveRepair = async (
    parsed: RepairRecordParsed,
    editingId: number | null
  ) => {
    if (editingId) {
      await updateRepairRecord(editingId, parsed);
    } else {
      await createRepairRecord(parsed);
    }
    setRepairModalVisible(false);
    setEditingRepair(null);
    await loadData();
    showDialog(
      editingId ? 'Repair updated' : 'Repair logged',
      editingId
        ? 'Your repair record has been updated.'
        : `"${parsed.title}" has been saved to your service history.`,
      'success'
    );
  };

  const confirmDeleteRepair = (repair: RepairRecordData) => {
    showDialog(
      'Delete repair record?',
      `Remove "${repair.title}" logged on ${repair.service_date} at ${repair.odometer_km.toLocaleString('en-IN')} km?`,
      'danger',
      [
        { label: 'Cancel', onPress: closeDialog },
        {
          label: 'Delete',
          destructive: true,
          onPress: async () => {
            closeDialog();
            try {
              await deleteRepairRecord(repair.id);
              await loadData();
            } catch (error) {
              console.error('Could not delete repair record:', error);
              showDialog(
                'Delete failed',
                'Could not delete this repair record.',
                'error'
              );
            }
          },
        },
      ]
    );
  };

  const openLogModal = () => {
    setEditingRecord(null);
    setRecordDraft({
      ...EMPTY_RECORD_DRAFT,
      itemId: items[0]?.id ?? null,
      serviceDate: getTodayIsoDate(),
      odometerKm:
        odometerInfo.odometerKm !== null ? String(odometerInfo.odometerKm) : '',
    });
    setRecordErrors([]);
    setRecordModalVisible(true);
  };

  const openEditRecordModal = (record: MaintenanceServiceRecord) => {
    setEditingRecord(record);
    setRecordDraft({
      itemId: record.item_id,
      serviceDate: record.service_date,
      odometerKm: String(record.odometer_km),
      costInr: String(record.cost_inr),
      workshop: record.workshop ?? '',
      notes: record.notes ?? '',
      nextDueOdometerKm:
        record.next_due_odometer_km !== null
          ? String(record.next_due_odometer_km)
          : '',
      nextDueDate: record.next_due_date ?? '',
    });
    setRecordErrors([]);
    setRecordModalVisible(true);
  };

  const saveRecord = async () => {
    if (savingRecordRef.current) return;

    const validation = validateMaintenanceRecordDraft(recordDraft);
    if (!validation.valid || !validation.parsed) {
      setRecordErrors(validation.errors);
      return;
    }

    savingRecordRef.current = true;
    setSavingRecord(true);
    setRecordErrors([]);

    try {
      if (editingRecord) {
        await updateMaintenanceRecord(editingRecord.id, validation.parsed);
      } else {
        await createMaintenanceRecord(validation.parsed);
      }

      setRecordModalVisible(false);
      setEditingRecord(null);
      await loadData();
      showDialog(
        editingRecord ? 'Record updated' : 'Maintenance logged',
        editingRecord
          ? 'Service record updated and reminders recalculated.'
          : 'Completed maintenance has been saved.',
        'success'
      );
    } catch (error) {
      console.error('Could not save maintenance record:', error);
      setRecordErrors(['Failed to save maintenance record. Please try again.']);
    } finally {
      savingRecordRef.current = false;
      setSavingRecord(false);
    }
  };

  const confirmDeleteRecord = (record: MaintenanceServiceRecord) => {
    const label = itemNameById.get(record.item_id) ?? 'Maintenance record';
    showDialog(
      'Delete service record?',
      `Remove "${label}" logged on ${record.service_date} at ${record.odometer_km.toLocaleString('en-IN')} km?`,
      'danger',
      [
        { label: 'Cancel', onPress: closeDialog },
        {
          label: 'Delete',
          destructive: true,
          onPress: async () => {
            closeDialog();
            try {
              await deleteMaintenanceRecord(record.id);
              await loadData();
            } catch (error) {
              console.error('Could not delete maintenance record:', error);
              showDialog(
                'Delete failed',
                'Could not delete this maintenance record.',
                'error'
              );
            }
          },
        },
      ]
    );
  };

  const openCustomItemModal = () => {
    setCustomName('');
    setCustomIntervalDraft(EMPTY_INTERVAL_DRAFT);
    setCustomErrors([]);
    setCustomModalVisible(true);
  };

  const saveCustomItem = async () => {
    if (savingCustomRef.current) return;

    const trimmedName = customName.trim();
    const intervalValidation = validateIntervalDraft(customIntervalDraft);
    const errors: string[] = [];

    if (!trimmedName) {
      errors.push('Enter a name for the custom maintenance item.');
    }
    if (!intervalValidation.valid) {
      errors.push(...intervalValidation.errors);
    }

    if (errors.length > 0 || !intervalValidation.parsed) {
      setCustomErrors(errors);
      return;
    }

    savingCustomRef.current = true;
    setSavingCustom(true);
    setCustomErrors([]);

    try {
      await createCustomMaintenanceItem({
        name: trimmedName,
        ...intervalValidation.parsed,
      });
      setCustomModalVisible(false);
      await loadData();
      showDialog(
        'Custom item added',
        `"${trimmedName}" has been added to your maintenance tracker.`,
        'success'
      );
    } catch (error) {
      console.error('Could not create custom maintenance item:', error);
      setCustomErrors(['Failed to add custom maintenance item.']);
    } finally {
      savingCustomRef.current = false;
      setSavingCustom(false);
    }
  };

  const renderEvaluationCard = (ev: MaintenanceItemEvaluation) => {
    return (
      <Pressable
        key={ev.item.id}
        onPress={() =>
          router.push({
            pathname: '/maintenance/[id]',
            params: { id: String(ev.item.id) },
          })
        }
        style={({ pressed }) => [styles.itemCard, pressed && styles.pressed]}
      >
        <View style={styles.itemTop}>
          <View style={styles.itemTitleBlock}>
            <Text style={styles.itemName}>{ev.item.name}</Text>
            <Text style={styles.itemInterval}>
              {formatIntervalSummary(ev.item)}
            </Text>
          </View>
          <StatusBadge status={ev.status} />
        </View>

        <Text style={styles.itemReason}>{ev.statusReason}</Text>

        <View style={styles.itemFooter}>
          <Text style={styles.itemMeta}>
            {ev.lastRecord
              ? `Last: ${ev.lastRecord.service_date} · ${ev.lastRecord.odometer_km.toLocaleString('en-IN')} km`
              : 'No service logged yet'}
          </Text>
          <Text style={styles.itemOpen}>Details →</Text>
        </View>
      </Pressable>
    );
  };

  const attentionItems = [...summary.overdueItems, ...summary.dueSoonItems];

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
            <Text style={styles.bikeChipText}>HERO XTREME 125R</Text>
          </View>
        </View>

        <View style={styles.headingBlock}>
          <Text style={styles.eyebrow}>MAINTENANCE & SERVICE</Text>
          <Text style={styles.heading}>Service tracker</Text>
          <Text style={styles.description}>
            Track servicing, custom intervals, and reminders based on manual
            odometer readings and dates.
          </Text>
        </View>

        {loadError ? (
          <View style={styles.errorBanner}>
            <Text style={styles.errorBannerText}>{loadError}</Text>
            <Pressable onPress={loadData}>
              <Text style={styles.errorBannerAction}>Retry</Text>
            </Pressable>
          </View>
        ) : null}

        {loading ? (
          <View style={styles.loadingCard}>
            <ActivityIndicator size="large" color={COLORS.accent} />
            <Text style={styles.loadingText}>Loading maintenance tracker...</Text>
          </View>
        ) : (
          <>
            {/* Overall Status Hero */}
            <View style={styles.heroCard}>
              <View style={styles.heroTop}>
                <Text style={styles.heroLabel}>OVERALL STATUS</Text>
                <StatusBadge status={summary.overallStatus} />
              </View>

              <Text style={styles.heroStatusText}>{summary.overallSummary}</Text>

              <View style={styles.odometerStrip}>
                <Text style={styles.odometerLabel}>ODOMETER SOURCE</Text>
                <Text style={styles.odometerValue}>
                  {summary.currentOdometer.odometerKm !== null
                    ? `${summary.currentOdometer.odometerKm.toLocaleString('en-IN')} km (${summary.currentOdometer.sourceLabel})`
                    : 'Not available — log a fuel or service odometer reading'}
                </Text>
              </View>
            </View>

            <View style={styles.actionsRow}>
              <Pressable
                onPress={openLogModal}
                style={({ pressed }) => [
                  styles.primaryButton,
                  pressed && styles.pressed,
                ]}
              >
                <Text style={styles.primaryButtonText}>+ Log Service</Text>
              </Pressable>

              <Pressable
                onPress={openCustomItemModal}
                style={({ pressed }) => [
                  styles.secondaryButton,
                  pressed && styles.pressed,
                ]}
              >
                <Text style={styles.secondaryButtonText}>+ Custom Item</Text>
              </Pressable>
            </View>

            <Pressable
              onPress={openLogRepairModal}
              style={({ pressed }) => [
                styles.repairActionButton,
                pressed && styles.pressed,
              ]}
            >
              <Text style={styles.repairActionButtonText}>
                + Log Repair / Part Replacement
              </Text>
            </Pressable>

            {/* Quick Summary Grid */}
            <View style={styles.metricsGrid}>
              <View style={styles.metricCard}>
                <Text style={styles.metricLabel}>OVERDUE</Text>
                <Text
                  style={[
                    styles.metricValue,
                    summary.overdueCount > 0 && { color: COLORS.danger },
                  ]}
                >
                  {summary.overdueCount}
                </Text>
                <Text style={styles.metricSub}>Needs attention</Text>
              </View>

              <View style={styles.metricCard}>
                <Text style={styles.metricLabel}>DUE SOON</Text>
                <Text style={styles.metricValue}>{summary.dueSoonCount}</Text>
                <Text style={styles.metricSub}>Upcoming reminders</Text>
              </View>

              <View style={styles.metricCard}>
                <Text style={styles.metricLabel}>LAST SERVICE</Text>
                <Text style={styles.metricValueSmall}>
                  {summary.lastServiceDate ?? 'None yet'}
                </Text>
                <Text style={styles.metricSub}>
                  {summary.lastServiceOdometerKm !== null
                    ? `${summary.lastServiceOdometerKm.toLocaleString('en-IN')} km`
                    : 'No odometer logged'}
                </Text>
              </View>

              <View style={styles.metricCard}>
                <Text style={styles.metricLabel}>MAINTENANCE SPENT</Text>
                <Text style={styles.metricValue}>
                  {formatCurrency(summary.totalExpensesInr)}
                </Text>
                <Text style={styles.metricSub}>
                  {records.length} scheduled{' '}
                  {records.length === 1 ? 'record' : 'records'}
                </Text>
              </View>
            </View>

            {/* Standalone Repairs Summary */}
            <View style={styles.repairSummaryCard}>
              <View style={styles.repairSummaryHeader}>
                <View>
                  <Text style={styles.repairSummaryEyebrow}>
                    REPAIRS & PART REPLACEMENTS
                  </Text>
                  <Text style={styles.repairSummaryTitle}>
                    {repairSummary.totalRepairs}{' '}
                    {repairSummary.totalRepairs === 1 ? 'repair' : 'repairs'}{' '}
                    logged
                  </Text>
                </View>
                <Pressable
                  onPress={openLogRepairModal}
                  style={styles.repairQuickBtn}
                >
                  <Text style={styles.repairQuickBtnText}>+ Log</Text>
                </Pressable>
              </View>

              <View style={styles.repairSummaryMetrics}>
                <View style={styles.repairMetricBlock}>
                  <Text style={styles.metricLabel}>REPAIR EXPENSES</Text>
                  <Text style={styles.repairMetricValue}>
                    {formatCurrency(repairSummary.totalExpensesInr)}
                  </Text>
                </View>
                <View style={styles.repairMetricDivider} />
                <View style={styles.repairMetricBlock}>
                  <Text style={styles.metricLabel}>MOST RECENT</Text>
                  <Text style={styles.repairRecentTitle} numberOfLines={1}>
                    {repairSummary.mostRecentRepair
                      ? repairSummary.mostRecentRepair.title
                      : 'None logged'}
                  </Text>
                  {repairSummary.mostRecentRepair ? (
                    <Text style={styles.metricSub}>
                      {repairSummary.mostRecentRepair.service_date} ·{' '}
                      {repairSummary.mostRecentRepair.odometer_km.toLocaleString(
                        'en-IN'
                      )}{' '}
                      km
                    </Text>
                  ) : null}
                </View>
              </View>
            </View>

            {/* Attention Section */}
            {attentionItems.length > 0 ? (
              <>
                <View style={styles.sectionHeader}>
                  <Text style={styles.sectionTitle}>Overdue & upcoming</Text>
                  <Text style={styles.sectionSubtitle}>
                    {attentionItems.length}{' '}
                    {attentionItems.length === 1 ? 'ITEM' : 'ITEMS'}
                  </Text>
                </View>

                <View style={styles.list}>
                  {attentionItems.map(renderEvaluationCard)}
                </View>
              </>
            ) : null}

            {/* All Maintenance Items */}
            <View style={styles.sectionHeader}>
              <Text style={styles.sectionTitle}>Maintenance checklist</Text>
              <Text style={styles.sectionSubtitle}>
                TAP ANY ITEM TO SET INTERVALS
              </Text>
            </View>

            <View style={styles.list}>
              {summary.items.map(renderEvaluationCard)}
            </View>

            {/* Unified Service & Repair History */}
            <View style={styles.sectionHeader}>
              <Text style={styles.sectionTitle}>Service & repair history</Text>
              <Text style={styles.sectionSubtitle}>
                {totalHistoryCount}{' '}
                {totalHistoryCount === 1 ? 'RECORD' : 'RECORDS'} · CHRONOLOGICAL
              </Text>
            </View>

            <View style={styles.filterRow}>
              {(
                [
                  { key: 'all', label: 'All' },
                  { key: 'maintenance', label: 'Maintenance' },
                  { key: 'repairs', label: 'Repairs & Replacements' },
                ] as { key: HistoryFilter; label: string }[]
              ).map((option) => {
                const active = historyFilter === option.key;
                return (
                  <Pressable
                    key={option.key}
                    onPress={() => setHistoryFilter(option.key)}
                    style={[
                      styles.filterChip,
                      active && styles.filterChipActive,
                    ]}
                  >
                    <Text
                      style={[
                        styles.filterChipText,
                        active && styles.filterChipTextActive,
                      ]}
                    >
                      {option.label}
                    </Text>
                  </Pressable>
                );
              })}
            </View>

            {unifiedHistory.length === 0 ? (
              <View style={styles.emptyCard}>
                <Text style={styles.emptyTitle}>No matching records yet</Text>
                <Text style={styles.emptyDescription}>
                  {historyFilter === 'repairs'
                    ? 'Log a clutch cable replacement, bulb change, or minor fix using Log Repair / Part Replacement.'
                    : historyFilter === 'maintenance'
                      ? 'Log completed scheduled servicing or tap any maintenance item above.'
                      : 'Log scheduled servicing or standalone repairs and part replacements to build your bike history.'}
                </Text>
              </View>
            ) : (
              <View style={styles.historyGroups}>
                {unifiedHistory.map((group) => (
                  <View key={group.monthKey} style={styles.historyGroup}>
                    <Text style={styles.monthHeader}>{group.monthLabel}</Text>

                    <View style={styles.list}>
                      {group.entries.map((entry) => {
                        if (entry.kind === 'maintenance') {
                          const rec = entry.record;
                          return (
                            <View key={entry.key} style={styles.historyCard}>
                              <View style={styles.entryTypeRow}>
                                <View style={styles.entryTypeBadge}>
                                  <Text style={styles.entryTypeBadgeText}>
                                    SCHEDULED MAINTENANCE
                                  </Text>
                                </View>
                                <Text style={styles.historyCost}>
                                  {formatCurrency(rec.cost_inr)}
                                </Text>
                              </View>

                              <Text style={styles.historyName}>
                                {entry.title}
                              </Text>
                              <Text style={styles.historyDate}>
                                Odometer: {rec.odometer_km.toLocaleString('en-IN')}{' '}
                                km · {rec.service_date}
                              </Text>

                              {rec.workshop ? (
                                <Text style={styles.historyWorkshop}>
                                  Workshop: {rec.workshop}
                                </Text>
                              ) : null}
                              {rec.notes ? (
                                <Text style={styles.historyNotes}>
                                  {rec.notes}
                                </Text>
                              ) : null}

                              <View style={styles.historyActions}>
                                <Pressable
                                  onPress={() => openEditRecordModal(rec)}
                                  style={styles.historyActionBtn}
                                >
                                  <Text style={styles.historyActionText}>
                                    Edit
                                  </Text>
                                </Pressable>
                                <Pressable
                                  onPress={() => confirmDeleteRecord(rec)}
                                  style={styles.historyActionBtn}
                                >
                                  <Text style={styles.historyDeleteText}>
                                    Delete
                                  </Text>
                                </Pressable>
                              </View>
                            </View>
                          );
                        }

                        const rep = entry.record;
                        return (
                          <Pressable
                            key={entry.key}
                            onPress={() =>
                              router.push({
                                pathname: '/maintenance/repair/[id]',
                                params: { id: String(rep.id) },
                              })
                            }
                            style={({ pressed }) => [
                              styles.historyCard,
                              styles.repairHistoryCard,
                              pressed && styles.pressed,
                            ]}
                          >
                            <View style={styles.entryTypeRow}>
                              <View
                                style={[
                                  styles.entryTypeBadge,
                                  styles.repairTypeBadge,
                                ]}
                              >
                                <Text
                                  style={[
                                    styles.entryTypeBadgeText,
                                    styles.repairTypeBadgeText,
                                  ]}
                                >
                                  {entry.categoryLabel.toUpperCase()}
                                </Text>
                              </View>
                              <Text style={styles.historyCost}>
                                {rep.cost_inr !== null
                                  ? formatCurrency(rep.cost_inr)
                                  : 'No cost'}
                              </Text>
                            </View>

                            <Text style={styles.historyName}>{rep.title}</Text>
                            <Text style={styles.historyDate}>
                              Odometer: {rep.odometer_km.toLocaleString('en-IN')}{' '}
                              km · {rep.service_date}
                            </Text>
                            <Text
                              style={styles.historyNotes}
                              numberOfLines={2}
                            >
                              {rep.description}
                            </Text>

                            <View style={styles.historyActions}>
                              <Pressable
                                onPress={() => openEditRepairModal(rep)}
                                style={styles.historyActionBtn}
                              >
                                <Text style={styles.historyActionText}>
                                  Edit
                                </Text>
                              </Pressable>
                              <Pressable
                                onPress={() => confirmDeleteRepair(rep)}
                                style={styles.historyActionBtn}
                              >
                                <Text style={styles.historyDeleteText}>
                                  Delete
                                </Text>
                              </Pressable>
                              <Text style={styles.repairDetailsLink}>
                                Details →
                              </Text>
                            </View>
                          </Pressable>
                        );
                      })}
                    </View>
                  </View>
                ))}
              </View>
            )}

            <View style={styles.noteCard}>
              <Text style={styles.noteTitle}>IN-APP REMINDERS</Text>
              <Text style={styles.noteBody}>
                Due statuses appear here and in Garage using your configured
                intervals and manual odometer readings (GPS distance is not
                treated as an exact odometer). Background push notifications are
                not enabled in this build.
              </Text>
            </View>

            <Text style={styles.footer}>
              WAYVORA · USER-CONFIGURED INTERVALS ONLY
            </Text>
          </>
        )}
      </ScrollView>

      {/* Log / Edit Record Modal */}
      <Modal
        visible={recordModalVisible}
        transparent
        animationType="slide"
        statusBarTranslucent
        onRequestClose={() => {
          if (!savingRecordRef.current) setRecordModalVisible(false);
        }}
      >
        <KeyboardAvoidingView
          style={styles.modalBackdrop}
          behavior={Platform.OS === 'ios' ? 'padding' : undefined}
        >
          <View style={styles.modalSheet}>
            <View style={styles.modalHeader}>
              <View>
                <Text style={styles.modalEyebrow}>
                  {editingRecord ? 'UPDATE RECORD' : 'COMPLETED SERVICE'}
                </Text>
                <Text style={styles.modalTitle}>
                  {editingRecord ? 'Edit service record' : 'Log maintenance'}
                </Text>
              </View>
              <Pressable
                onPress={() => setRecordModalVisible(false)}
                disabled={savingRecord}
              >
                <Text style={styles.modalCloseText}>Close</Text>
              </Pressable>
            </View>

            <ScrollView
              showsVerticalScrollIndicator={false}
              keyboardShouldPersistTaps="handled"
              contentContainerStyle={styles.modalContent}
            >
              <Text style={styles.inputLabel}>MAINTENANCE CATEGORY</Text>
              <ScrollView
                horizontal
                showsHorizontalScrollIndicator={false}
                contentContainerStyle={styles.chipRow}
              >
                {items.map((item) => {
                  const selected = recordDraft.itemId === item.id;
                  return (
                    <Pressable
                      key={item.id}
                      onPress={() =>
                        setRecordDraft((p) => ({ ...p, itemId: item.id }))
                      }
                      style={[
                        styles.selectChip,
                        selected && styles.selectChipActive,
                      ]}
                    >
                      <Text
                        style={[
                          styles.selectChipText,
                          selected && styles.selectChipTextActive,
                        ]}
                      >
                        {item.name}
                      </Text>
                    </Pressable>
                  );
                })}
              </ScrollView>

              <View style={styles.inputRow}>
                <View style={styles.inputCol}>
                  <Text style={styles.inputLabel}>SERVICE DATE</Text>
                  <TextInput
                    style={styles.input}
                    value={recordDraft.serviceDate}
                    onChangeText={(v) =>
                      setRecordDraft((p) => ({ ...p, serviceDate: v }))
                    }
                    placeholder="YYYY-MM-DD"
                    placeholderTextColor={COLORS.muted}
                  />
                </View>

                <View style={styles.inputCol}>
                  <Text style={styles.inputLabel}>ODOMETER (KM)</Text>
                  <TextInput
                    style={styles.input}
                    value={recordDraft.odometerKm}
                    onChangeText={(v) =>
                      setRecordDraft((p) => ({ ...p, odometerKm: v }))
                    }
                    placeholder="e.g. 4500"
                    placeholderTextColor={COLORS.muted}
                    keyboardType="decimal-pad"
                  />
                </View>
              </View>

              <View style={styles.inputRow}>
                <View style={styles.inputCol}>
                  <Text style={styles.inputLabel}>COST (₹)</Text>
                  <TextInput
                    style={styles.input}
                    value={recordDraft.costInr}
                    onChangeText={(v) =>
                      setRecordDraft((p) => ({ ...p, costInr: v }))
                    }
                    placeholder="e.g. 650"
                    placeholderTextColor={COLORS.muted}
                    keyboardType="decimal-pad"
                  />
                </View>

                <View style={styles.inputCol}>
                  <Text style={styles.inputLabel}>WORKSHOP (OPTIONAL)</Text>
                  <TextInput
                    style={styles.input}
                    value={recordDraft.workshop}
                    onChangeText={(v) =>
                      setRecordDraft((p) => ({ ...p, workshop: v }))
                    }
                    placeholder="Service centre"
                    placeholderTextColor={COLORS.muted}
                  />
                </View>
              </View>

              <View style={styles.inputRow}>
                <View style={styles.inputCol}>
                  <Text style={styles.inputLabel}>NEXT DUE KM (OPT.)</Text>
                  <TextInput
                    style={styles.input}
                    value={recordDraft.nextDueOdometerKm}
                    onChangeText={(v) =>
                      setRecordDraft((p) => ({ ...p, nextDueOdometerKm: v }))
                    }
                    placeholder="Override km"
                    placeholderTextColor={COLORS.muted}
                    keyboardType="decimal-pad"
                  />
                </View>

                <View style={styles.inputCol}>
                  <Text style={styles.inputLabel}>NEXT DUE DATE (OPT.)</Text>
                  <TextInput
                    style={styles.input}
                    value={recordDraft.nextDueDate}
                    onChangeText={(v) =>
                      setRecordDraft((p) => ({ ...p, nextDueDate: v }))
                    }
                    placeholder="YYYY-MM-DD"
                    placeholderTextColor={COLORS.muted}
                  />
                </View>
              </View>

              <Text style={styles.inputLabel}>NOTES (OPTIONAL)</Text>
              <TextInput
                style={[styles.input, styles.notesInput]}
                value={recordDraft.notes}
                onChangeText={(v) =>
                  setRecordDraft((p) => ({ ...p, notes: v }))
                }
                placeholder="Parts replaced, oil grade, observations..."
                placeholderTextColor={COLORS.muted}
                multiline
                textAlignVertical="top"
              />

              {recordErrors.length > 0 ? (
                <View style={styles.validationBox}>
                  {recordErrors.map((err, i) => (
                    <Text key={i} style={styles.validationErrorText}>
                      • {err}
                    </Text>
                  ))}
                </View>
              ) : null}

              <View style={styles.modalActions}>
                <Pressable
                  onPress={() => setRecordModalVisible(false)}
                  disabled={savingRecord}
                  style={styles.cancelButton}
                >
                  <Text style={styles.cancelButtonText}>Cancel</Text>
                </Pressable>
                <Pressable
                  onPress={saveRecord}
                  disabled={savingRecord}
                  style={[
                    styles.saveButton,
                    savingRecord && styles.disabledButton,
                  ]}
                >
                  {savingRecord ? (
                    <ActivityIndicator color={COLORS.background} />
                  ) : (
                    <Text style={styles.saveButtonText}>
                      {editingRecord ? 'Save changes' : 'Save record'}
                    </Text>
                  )}
                </Pressable>
              </View>
            </ScrollView>
          </View>
        </KeyboardAvoidingView>
      </Modal>

      {/* Add Custom Item Modal */}
      <Modal
        visible={customModalVisible}
        transparent
        animationType="slide"
        statusBarTranslucent
        onRequestClose={() => {
          if (!savingCustomRef.current) setCustomModalVisible(false);
        }}
      >
        <KeyboardAvoidingView
          style={styles.modalBackdrop}
          behavior={Platform.OS === 'ios' ? 'padding' : undefined}
        >
          <View style={styles.modalSheet}>
            <View style={styles.modalHeader}>
              <View>
                <Text style={styles.modalEyebrow}>CUSTOM MAINTENANCE</Text>
                <Text style={styles.modalTitle}>Add custom item</Text>
              </View>
              <Pressable
                onPress={() => setCustomModalVisible(false)}
                disabled={savingCustom}
              >
                <Text style={styles.modalCloseText}>Close</Text>
              </Pressable>
            </View>

            <ScrollView
              showsVerticalScrollIndicator={false}
              keyboardShouldPersistTaps="handled"
              contentContainerStyle={styles.modalContent}
            >
              <Text style={styles.inputLabel}>ITEM NAME</Text>
              <TextInput
                style={styles.input}
                value={customName}
                onChangeText={setCustomName}
                placeholder="e.g. Spark plug check, Fork oil"
                placeholderTextColor={COLORS.muted}
              />

              <Text style={styles.helperText}>
                Leave intervals blank to keep the item unconfigured until you
                check your owner's manual.
              </Text>

              <View style={styles.inputRow}>
                <View style={styles.inputCol}>
                  <Text style={styles.inputLabel}>INTERVAL KM (OPT.)</Text>
                  <TextInput
                    style={styles.input}
                    value={customIntervalDraft.intervalKm}
                    onChangeText={(v) =>
                      setCustomIntervalDraft((p) => ({ ...p, intervalKm: v }))
                    }
                    placeholder="e.g. 500"
                    placeholderTextColor={COLORS.muted}
                    keyboardType="decimal-pad"
                  />
                </View>

                <View style={styles.inputCol}>
                  <Text style={styles.inputLabel}>INTERVAL MONTHS (OPT.)</Text>
                  <TextInput
                    style={styles.input}
                    value={customIntervalDraft.intervalMonths}
                    onChangeText={(v) =>
                      setCustomIntervalDraft((p) => ({
                        ...p,
                        intervalMonths: v,
                      }))
                    }
                    placeholder="e.g. 6"
                    placeholderTextColor={COLORS.muted}
                    keyboardType="numeric"
                  />
                </View>
              </View>

              <Text style={styles.inputLabel}>INTERVAL DAYS (OPT.)</Text>
              <TextInput
                style={styles.input}
                value={customIntervalDraft.intervalDays}
                onChangeText={(v) =>
                  setCustomIntervalDraft((p) => ({ ...p, intervalDays: v }))
                }
                placeholder="Optional extra/standalone days"
                placeholderTextColor={COLORS.muted}
                keyboardType="numeric"
              />

              <Text style={styles.inputLabel}>NOTES (OPTIONAL)</Text>
              <TextInput
                style={[styles.input, styles.notesInput]}
                value={customIntervalDraft.notes}
                onChangeText={(v) =>
                  setCustomIntervalDraft((p) => ({ ...p, notes: v }))
                }
                placeholder="Reference notes..."
                placeholderTextColor={COLORS.muted}
                multiline
                textAlignVertical="top"
              />

              {customErrors.length > 0 ? (
                <View style={styles.validationBox}>
                  {customErrors.map((err, i) => (
                    <Text key={i} style={styles.validationErrorText}>
                      • {err}
                    </Text>
                  ))}
                </View>
              ) : null}

              <View style={styles.modalActions}>
                <Pressable
                  onPress={() => setCustomModalVisible(false)}
                  disabled={savingCustom}
                  style={styles.cancelButton}
                >
                  <Text style={styles.cancelButtonText}>Cancel</Text>
                </Pressable>
                <Pressable
                  onPress={saveCustomItem}
                  disabled={savingCustom}
                  style={[
                    styles.saveButton,
                    savingCustom && styles.disabledButton,
                  ]}
                >
                  {savingCustom ? (
                    <ActivityIndicator color={COLORS.background} />
                  ) : (
                    <Text style={styles.saveButtonText}>Add item</Text>
                  )}
                </Pressable>
              </View>
            </ScrollView>
          </View>
        </KeyboardAvoidingView>
      </Modal>

      <RepairFormModal
        visible={repairModalVisible}
        editingRepair={editingRepair}
        suggestedOdometerKm={odometerInfo.odometerKm}
        onClose={() => {
          setRepairModalVisible(false);
          setEditingRepair(null);
        }}
        onSubmit={handleSaveRepair}
      />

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
  screen: { flex: 1, backgroundColor: COLORS.background },
  container: { flex: 1, backgroundColor: COLORS.background },
  content: { paddingHorizontal: 22, paddingTop: 22, paddingBottom: 44 },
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
  backButtonText: { color: COLORS.text, fontSize: 11, fontWeight: '800' },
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
  headingBlock: { marginBottom: 22 },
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
  errorBannerText: { color: COLORS.text, fontSize: 11, flex: 1, marginRight: 10 },
  errorBannerAction: { color: COLORS.accent, fontSize: 11, fontWeight: '800' },
  loadingCard: {
    backgroundColor: COLORS.card,
    borderWidth: 1,
    borderColor: COLORS.border,
    borderRadius: 18,
    padding: 36,
    alignItems: 'center',
  },
  loadingText: { color: COLORS.muted, fontSize: 12, marginTop: 12 },
  heroCard: {
    backgroundColor: COLORS.card,
    borderWidth: 1,
    borderColor: COLORS.border,
    borderRadius: 18,
    padding: 18,
    marginBottom: 14,
  },
  heroTop: {
    flexDirection: 'row',
    justifyContent: 'space-between',
    alignItems: 'center',
    gap: 10,
  },
  heroLabel: {
    color: COLORS.muted,
    fontSize: 8,
    fontWeight: '800',
    letterSpacing: 1.3,
  },
  heroStatusText: {
    color: COLORS.text,
    fontSize: 14,
    fontWeight: '700',
    lineHeight: 20,
    marginTop: 12,
  },
  odometerStrip: {
    backgroundColor: COLORS.cardLight,
    borderRadius: 10,
    padding: 11,
    marginTop: 14,
  },
  odometerLabel: {
    color: COLORS.muted,
    fontSize: 8,
    fontWeight: '800',
    letterSpacing: 1.1,
  },
  odometerValue: {
    color: COLORS.accent,
    fontSize: 11,
    fontWeight: '700',
    marginTop: 4,
  },
  statusBadge: {
    backgroundColor: COLORS.cardLight,
    borderWidth: 1,
    borderRadius: 6,
    paddingHorizontal: 8,
    paddingVertical: 4,
  },
  statusBadgeText: { fontSize: 8, fontWeight: '800', letterSpacing: 1 },
  actionsRow: { flexDirection: 'row', gap: 10, marginBottom: 10 },
  repairActionButton: {
    backgroundColor: COLORS.card,
    borderWidth: 1,
    borderColor: COLORS.accent,
    borderRadius: 11,
    paddingVertical: 13,
    alignItems: 'center',
    marginBottom: 18,
  },
  repairActionButtonText: {
    color: COLORS.text,
    fontSize: 12,
    fontWeight: '800',
    letterSpacing: 0.2,
  },
  repairSummaryCard: {
    backgroundColor: COLORS.card,
    borderWidth: 1,
    borderColor: COLORS.border,
    borderRadius: 16,
    padding: 15,
    marginTop: 12,
  },
  repairSummaryHeader: {
    flexDirection: 'row',
    justifyContent: 'space-between',
    alignItems: 'center',
    gap: 10,
  },
  repairSummaryEyebrow: {
    color: COLORS.muted,
    fontSize: 8,
    fontWeight: '800',
    letterSpacing: 1.3,
  },
  repairSummaryTitle: {
    color: COLORS.text,
    fontSize: 15,
    fontWeight: '800',
    marginTop: 4,
  },
  repairQuickBtn: {
    backgroundColor: COLORS.cardLight,
    borderWidth: 1,
    borderColor: COLORS.border,
    borderRadius: 8,
    paddingHorizontal: 12,
    paddingVertical: 7,
  },
  repairQuickBtnText: {
    color: COLORS.accent,
    fontSize: 10,
    fontWeight: '800',
  },
  repairSummaryMetrics: {
    flexDirection: 'row',
    alignItems: 'flex-start',
    marginTop: 14,
    paddingTop: 12,
    borderTopWidth: 1,
    borderTopColor: COLORS.border,
  },
  repairMetricBlock: { flex: 1 },
  repairMetricDivider: {
    width: 1,
    alignSelf: 'stretch',
    backgroundColor: COLORS.border,
    marginHorizontal: 12,
  },
  repairMetricValue: {
    color: COLORS.text,
    fontSize: 18,
    fontWeight: '800',
    marginTop: 5,
  },
  repairRecentTitle: {
    color: COLORS.text,
    fontSize: 12,
    fontWeight: '700',
    marginTop: 6,
  },
  filterRow: {
    flexDirection: 'row',
    flexWrap: 'wrap',
    gap: 8,
    marginBottom: 14,
  },
  filterChip: {
    backgroundColor: COLORS.card,
    borderWidth: 1,
    borderColor: COLORS.border,
    borderRadius: 9,
    paddingHorizontal: 11,
    paddingVertical: 8,
  },
  filterChipActive: {
    backgroundColor: COLORS.accent,
    borderColor: COLORS.accent,
  },
  filterChipText: {
    color: COLORS.muted,
    fontSize: 10,
    fontWeight: '700',
  },
  filterChipTextActive: {
    color: COLORS.background,
    fontWeight: '900',
  },
  historyGroups: { gap: 18 },
  historyGroup: { gap: 10 },
  monthHeader: {
    color: COLORS.muted,
    fontSize: 9,
    fontWeight: '800',
    letterSpacing: 1.6,
  },
  entryTypeRow: {
    flexDirection: 'row',
    justifyContent: 'space-between',
    alignItems: 'center',
    gap: 8,
    marginBottom: 8,
  },
  entryTypeBadge: {
    backgroundColor: COLORS.cardLight,
    borderWidth: 1,
    borderColor: COLORS.border,
    borderRadius: 6,
    paddingHorizontal: 8,
    paddingVertical: 4,
    flexShrink: 1,
  },
  entryTypeBadgeText: {
    color: COLORS.muted,
    fontSize: 7,
    fontWeight: '800',
    letterSpacing: 1,
  },
  repairHistoryCard: {
    borderLeftWidth: 3,
    borderLeftColor: COLORS.accent,
  },
  repairTypeBadge: {
    borderColor: COLORS.accent,
  },
  repairTypeBadgeText: {
    color: COLORS.text,
  },
  repairDetailsLink: {
    color: COLORS.accent,
    fontSize: 10,
    fontWeight: '800',
    marginLeft: 'auto',
    alignSelf: 'center',
  },
  primaryButton: {
    flex: 1.3,
    backgroundColor: COLORS.accent,
    borderRadius: 11,
    paddingVertical: 14,
    alignItems: 'center',
  },
  primaryButtonText: {
    color: COLORS.background,
    fontSize: 12,
    fontWeight: '900',
  },
  secondaryButton: {
    flex: 1,
    backgroundColor: COLORS.card,
    borderWidth: 1,
    borderColor: COLORS.border,
    borderRadius: 11,
    paddingVertical: 14,
    alignItems: 'center',
  },
  secondaryButtonText: { color: COLORS.text, fontSize: 11, fontWeight: '800' },
  metricsGrid: { flexDirection: 'row', flexWrap: 'wrap', gap: 10 },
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
    fontSize: 22,
    fontWeight: '800',
    marginTop: 8,
  },
  metricValueSmall: {
    color: COLORS.text,
    fontSize: 15,
    fontWeight: '800',
    marginTop: 11,
  },
  metricSub: { color: COLORS.muted, fontSize: 10, marginTop: 4 },
  sectionHeader: { marginTop: 26, marginBottom: 13 },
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
  list: { gap: 11 },
  itemCard: {
    backgroundColor: COLORS.card,
    borderWidth: 1,
    borderColor: COLORS.border,
    borderRadius: 15,
    padding: 14,
  },
  itemTop: {
    flexDirection: 'row',
    justifyContent: 'space-between',
    alignItems: 'flex-start',
    gap: 10,
  },
  itemTitleBlock: { flex: 1 },
  itemName: { color: COLORS.text, fontSize: 13, fontWeight: '800' },
  itemInterval: { color: COLORS.muted, fontSize: 10, marginTop: 4 },
  itemReason: {
    color: COLORS.accent,
    fontSize: 11,
    lineHeight: 16,
    marginTop: 10,
  },
  itemFooter: {
    flexDirection: 'row',
    justifyContent: 'space-between',
    alignItems: 'center',
    marginTop: 11,
    paddingTop: 10,
    borderTopWidth: 1,
    borderTopColor: COLORS.border,
  },
  itemMeta: { color: COLORS.muted, fontSize: 10, flex: 1, marginRight: 8 },
  itemOpen: { color: COLORS.accent, fontSize: 10, fontWeight: '800' },
  emptyCard: {
    backgroundColor: COLORS.card,
    borderWidth: 1,
    borderColor: COLORS.border,
    borderRadius: 15,
    padding: 22,
    alignItems: 'center',
  },
  emptyTitle: { color: COLORS.text, fontSize: 14, fontWeight: '800' },
  emptyDescription: {
    color: COLORS.muted,
    fontSize: 11,
    lineHeight: 17,
    textAlign: 'center',
    marginTop: 6,
  },
  historyCard: {
    backgroundColor: COLORS.card,
    borderWidth: 1,
    borderColor: COLORS.border,
    borderRadius: 15,
    padding: 14,
  },
  historyTop: {
    flexDirection: 'row',
    justifyContent: 'space-between',
    alignItems: 'flex-start',
    gap: 10,
  },
  historyTitleBlock: { flex: 1 },
  historyName: { color: COLORS.text, fontSize: 13, fontWeight: '800' },
  historyDate: { color: COLORS.muted, fontSize: 10, marginTop: 4 },
  historyCost: { color: COLORS.accent, fontSize: 14, fontWeight: '800' },
  historyWorkshop: { color: COLORS.muted, fontSize: 10, marginTop: 9 },
  historyNotes: {
    color: COLORS.muted,
    fontSize: 11,
    lineHeight: 16,
    marginTop: 6,
  },
  historyActions: { flexDirection: 'row', gap: 8, marginTop: 12 },
  historyActionBtn: {
    backgroundColor: COLORS.cardLight,
    borderWidth: 1,
    borderColor: COLORS.border,
    borderRadius: 8,
    paddingHorizontal: 13,
    paddingVertical: 7,
  },
  historyActionText: { color: COLORS.accent, fontSize: 10, fontWeight: '800' },
  historyDeleteText: { color: COLORS.danger, fontSize: 10, fontWeight: '800' },
  noteCard: {
    backgroundColor: COLORS.card,
    borderWidth: 1,
    borderColor: COLORS.border,
    borderRadius: 14,
    padding: 14,
    marginTop: 22,
  },
  noteTitle: {
    color: COLORS.accent,
    fontSize: 8,
    fontWeight: '900',
    letterSpacing: 1.4,
  },
  noteBody: {
    color: COLORS.muted,
    fontSize: 10,
    lineHeight: 16,
    marginTop: 6,
  },
  footer: {
    color: COLORS.muted,
    fontSize: 8,
    fontWeight: '700',
    letterSpacing: 1.6,
    textAlign: 'center',
    marginTop: 26,
  },
  pressed: { opacity: 0.78 },
  disabledButton: { opacity: 0.6 },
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
  modalContent: { paddingHorizontal: 20, paddingTop: 14, paddingBottom: 32 },
  chipRow: { gap: 8, paddingVertical: 4 },
  selectChip: {
    backgroundColor: COLORS.cardLight,
    borderWidth: 1,
    borderColor: COLORS.border,
    borderRadius: 9,
    paddingHorizontal: 12,
    paddingVertical: 9,
  },
  selectChipActive: {
    backgroundColor: COLORS.accent,
    borderColor: COLORS.accent,
  },
  selectChipText: { color: COLORS.text, fontSize: 11, fontWeight: '700' },
  selectChipTextActive: { color: COLORS.background, fontWeight: '900' },
  inputRow: { flexDirection: 'row', gap: 11 },
  inputCol: { flex: 1 },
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
  notesInput: { minHeight: 72 },
  helperText: {
    color: COLORS.muted,
    fontSize: 10,
    lineHeight: 15,
    marginTop: 10,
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
  modalActions: { flexDirection: 'row', gap: 10, marginTop: 22 },
  cancelButton: {
    flex: 1,
    borderWidth: 1,
    borderColor: COLORS.border,
    borderRadius: 10,
    paddingVertical: 13,
    alignItems: 'center',
  },
  cancelButtonText: { color: COLORS.muted, fontSize: 12, fontWeight: '700' },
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
