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
import { useFocusEffect, useLocalSearchParams, useRouter } from 'expo-router';

import WayvoraDialog, {
  type WayvoraDialogAction,
} from '../../components/WayvoraDialog';
import {
  evaluateMaintenanceItem,
  formatIntervalSummary,
  getTodayIsoDate,
  type MaintenanceIntervalDraft,
  type MaintenanceItemRecord,
  type MaintenanceRecordDraft,
  type MaintenanceServiceRecord,
  type MaintenanceStatus,
  resolveReliableOdometer,
  validateIntervalDraft,
  validateMaintenanceRecordDraft,
} from '../../services/maintenanceCalculations';
import {
  createMaintenanceRecord,
  deleteCustomMaintenanceItem,
  deleteMaintenanceRecord,
  getAllMaintenanceRecords,
  getBikeProfile,
  getLatestFuelOdometer,
  getMaintenanceItemById,
  getMaintenanceRecordsByItemId,
  updateMaintenanceItemInterval,
  updateMaintenanceRecord,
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

export default function MaintenanceItemDetailScreen() {
  const router = useRouter();
  const { id } = useLocalSearchParams<{ id?: string | string[] }>();

  const itemId = useMemo(() => {
    const raw = Array.isArray(id) ? id[0] : id;
    const parsed = Number(raw);
    return Number.isInteger(parsed) && parsed > 0 ? parsed : null;
  }, [id]);

  const [item, setItem] = useState<MaintenanceItemRecord | null>(null);
  const [records, setRecords] = useState<MaintenanceServiceRecord[]>([]);
  const [odometerInfo, setOdometerInfo] = useState(() =>
    resolveReliableOdometer({
      latestFuelOdometerKm: null,
      latestMaintenanceOdometerKm: null,
      garageOdometerKm: null,
    })
  );
  const [loading, setLoading] = useState(true);
  const [notFound, setNotFound] = useState(false);

  // Mark completed / edit record modal
  const [recordModalVisible, setRecordModalVisible] = useState(false);
  const [editingRecord, setEditingRecord] =
    useState<MaintenanceServiceRecord | null>(null);
  const [recordDraft, setRecordDraft] = useState<MaintenanceRecordDraft>({
    itemId: null,
    serviceDate: getTodayIsoDate(),
    odometerKm: '',
    costInr: '',
    workshop: '',
    notes: '',
    nextDueOdometerKm: '',
    nextDueDate: '',
  });
  const [recordErrors, setRecordErrors] = useState<string[]>([]);
  const [savingRecord, setSavingRecord] = useState(false);
  const savingRecordRef = useRef(false);

  // Edit interval modal
  const [intervalModalVisible, setIntervalModalVisible] = useState(false);
  const [intervalName, setIntervalName] = useState('');
  const [intervalDraft, setIntervalDraft] = useState<MaintenanceIntervalDraft>({
    intervalKm: '',
    intervalDays: '',
    intervalMonths: '',
    dueSoonKm: '',
    dueSoonDays: '',
    notes: '',
  });
  const [intervalErrors, setIntervalErrors] = useState<string[]>([]);
  const [savingInterval, setSavingInterval] = useState(false);
  const savingIntervalRef = useRef(false);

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
    if (!itemId) {
      setNotFound(true);
      setLoading(false);
      return;
    }

    try {
      const [foundItem, itemRecords, allRecords, latestFuel, bikeProfile] =
        await Promise.all([
          getMaintenanceItemById(itemId),
          getMaintenanceRecordsByItemId(itemId),
          getAllMaintenanceRecords(),
          getLatestFuelOdometer(),
          getBikeProfile(),
        ]);

      if (!foundItem) {
        setNotFound(true);
        return;
      }

      setNotFound(false);
      setItem(foundItem);
      setRecords(itemRecords);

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
      console.error('Could not load maintenance item:', error);
      showDialog('Error', 'Could not load maintenance item details.', 'error');
    } finally {
      setLoading(false);
    }
  }, [itemId]);

  useFocusEffect(
    useCallback(() => {
      loadData();
    }, [loadData])
  );

  const evaluation = useMemo(() => {
    if (!item) return null;
    return evaluateMaintenanceItem(item, records, odometerInfo.odometerKm);
  }, [item, records, odometerInfo.odometerKm]);

  const openMarkCompleted = () => {
    if (!item) return;
    setEditingRecord(null);
    setRecordDraft({
      itemId: item.id,
      serviceDate: getTodayIsoDate(),
      odometerKm:
        odometerInfo.odometerKm !== null ? String(odometerInfo.odometerKm) : '',
      costInr: '',
      workshop: '',
      notes: '',
      nextDueOdometerKm: '',
      nextDueDate: '',
    });
    setRecordErrors([]);
    setRecordModalVisible(true);
  };

  const openEditRecord = (record: MaintenanceServiceRecord) => {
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
    } catch (error) {
      console.error('Could not save record:', error);
      setRecordErrors(['Failed to save maintenance record.']);
    } finally {
      savingRecordRef.current = false;
      setSavingRecord(false);
    }
  };

  const openEditInterval = () => {
    if (!item) return;
    setIntervalName(item.name);
    setIntervalDraft({
      intervalKm: item.interval_km !== null ? String(item.interval_km) : '',
      intervalDays:
        item.interval_days !== null ? String(item.interval_days) : '',
      intervalMonths:
        item.interval_months !== null ? String(item.interval_months) : '',
      dueSoonKm: item.due_soon_km !== null ? String(item.due_soon_km) : '',
      dueSoonDays:
        item.due_soon_days !== null ? String(item.due_soon_days) : '',
      notes: item.notes ?? '',
    });
    setIntervalErrors([]);
    setIntervalModalVisible(true);
  };

  const saveInterval = async () => {
    if (!item || savingIntervalRef.current) return;
    const validation = validateIntervalDraft(intervalDraft);
    const errors = [...validation.errors];
    if (item.is_custom === 1 && !intervalName.trim()) {
      errors.unshift('Custom maintenance name cannot be empty.');
    }

    if (errors.length > 0 || !validation.parsed) {
      setIntervalErrors(errors);
      return;
    }

    savingIntervalRef.current = true;
    setSavingInterval(true);
    setIntervalErrors([]);

    try {
      await updateMaintenanceItemInterval(item.id, {
        ...(item.is_custom === 1 ? { name: intervalName.trim() } : {}),
        ...validation.parsed,
      });
      setIntervalModalVisible(false);
      await loadData();
    } catch (error) {
      console.error('Could not update interval:', error);
      setIntervalErrors(['Failed to save interval settings.']);
    } finally {
      savingIntervalRef.current = false;
      setSavingInterval(false);
    }
  };

  const clearIntervals = () => {
    setIntervalDraft((prev) => ({
      ...prev,
      intervalKm: '',
      intervalDays: '',
      intervalMonths: '',
      dueSoonKm: '',
      dueSoonDays: '',
    }));
  };

  const confirmDeleteRecord = (record: MaintenanceServiceRecord) => {
    showDialog(
      'Delete service record?',
      `Remove record from ${record.service_date} at ${record.odometer_km.toLocaleString('en-IN')} km?`,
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
              console.error('Could not delete record:', error);
              showDialog('Delete failed', 'Could not delete record.', 'error');
            }
          },
        },
      ]
    );
  };

  const confirmDeleteCustomItem = () => {
    if (!item || item.is_custom !== 1) return;
    showDialog(
      'Delete custom item?',
      `Remove "${item.name}" and all ${records.length} associated service records?`,
      'danger',
      [
        { label: 'Cancel', onPress: closeDialog },
        {
          label: 'Delete',
          destructive: true,
          onPress: async () => {
            closeDialog();
            try {
              await deleteCustomMaintenanceItem(item.id);
              router.back();
            } catch (error) {
              console.error('Could not delete custom item:', error);
              showDialog(
                'Delete failed',
                'Could not delete custom maintenance item.',
                'error'
              );
            }
          },
        },
      ]
    );
  };

  if (loading) {
    return (
      <View style={styles.center}>
        <ActivityIndicator size="large" color={COLORS.accent} />
        <Text style={styles.loadingText}>Loading item details...</Text>
      </View>
    );
  }

  if (notFound || !item || !evaluation) {
    return (
      <View style={styles.center}>
        <StatusBar barStyle="light-content" />
        <View style={styles.notFoundCard}>
          <Text style={styles.notFoundTitle}>Maintenance item not found</Text>
          <Text style={styles.notFoundBody}>
            This maintenance item may have been removed or the link is invalid.
          </Text>
          <Pressable
            onPress={() => router.back()}
            style={styles.primaryButtonFull}
          >
            <Text style={styles.primaryButtonText}>Go back</Text>
          </Pressable>
        </View>
      </View>
    );
  }

  const palette = getStatusColors(evaluation.status);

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

          <View style={[styles.statusBadge, { borderColor: palette.border }]}>
            <Text style={[styles.statusBadgeText, { color: palette.text }]}>
              {evaluation.status}
            </Text>
          </View>
        </View>

        <View style={styles.headingBlock}>
          <Text style={styles.eyebrow}>
            {item.is_custom === 1 ? 'CUSTOM MAINTENANCE' : 'STANDARD CATEGORY'}
          </Text>
          <Text style={styles.heading}>{item.name}</Text>
          <Text style={styles.intervalText}>{formatIntervalSummary(item)}</Text>
        </View>

        <View style={styles.statusCard}>
          <Text style={styles.statusCardLabel}>REMINDER STATUS</Text>
          <Text style={[styles.statusCardValue, { color: palette.text }]}>
            {evaluation.statusReason}
          </Text>
          <Text style={styles.statusCardSub}>
            Odometer:{' '}
            {odometerInfo.odometerKm !== null
              ? `${odometerInfo.odometerKm.toLocaleString('en-IN')} km (${odometerInfo.sourceLabel})`
              : 'No manual odometer available'}
          </Text>
        </View>

        <View style={styles.actionsRow}>
          <Pressable
            onPress={openMarkCompleted}
            style={({ pressed }) => [
              styles.primaryButton,
              pressed && styles.pressed,
            ]}
          >
            <Text style={styles.primaryButtonText}>Mark as Completed</Text>
          </Pressable>

          <Pressable
            onPress={openEditInterval}
            style={({ pressed }) => [
              styles.secondaryButton,
              pressed && styles.pressed,
            ]}
          >
            <Text style={styles.secondaryButtonText}>Edit Intervals</Text>
          </Pressable>
        </View>

        <View style={styles.detailsCard}>
          <DetailRow
            label="Last completed"
            value={
              evaluation.lastRecord
                ? `${evaluation.lastRecord.service_date} (${evaluation.lastRecord.odometer_km.toLocaleString('en-IN')} km)`
                : 'Not logged yet'
            }
          />
          <DetailRow
            label="Next due odometer"
            value={
              evaluation.nextDueOdometerKm !== null
                ? `${evaluation.nextDueOdometerKm.toLocaleString('en-IN')} km`
                : 'Not configured'
            }
          />
          <DetailRow
            label="Next due date"
            value={evaluation.nextDueDate ?? 'Not configured'}
          />
          <DetailRow
            label="Total spent"
            value={formatCurrency(evaluation.totalCostInr)}
          />
          <DetailRow
            label="Logged services"
            value={String(evaluation.recordCount)}
            last={!item.notes}
          />
          {item.notes ? (
            <DetailRow label="Notes" value={item.notes} last />
          ) : null}
        </View>

        <View style={styles.sectionHeader}>
          <Text style={styles.sectionTitle}>Service history</Text>
          <Text style={styles.sectionSubtitle}>
            {records.length} {records.length === 1 ? 'RECORD' : 'RECORDS'}
          </Text>
        </View>

        {records.length === 0 ? (
          <View style={styles.emptyCard}>
            <Text style={styles.emptyTitle}>No history yet</Text>
            <Text style={styles.emptyBody}>
              Tap "Mark as Completed" after your next service to log date,
              odometer, and cost.
            </Text>
          </View>
        ) : (
          <View style={styles.list}>
            {records.map((rec) => (
              <View key={rec.id} style={styles.historyCard}>
                <View style={styles.historyTop}>
                  <View style={styles.historyTitleBlock}>
                    <Text style={styles.historyDate}>{rec.service_date}</Text>
                    <Text style={styles.historyOdo}>
                      {rec.odometer_km.toLocaleString('en-IN')} km
                    </Text>
                  </View>
                  <Text style={styles.historyCost}>
                    {formatCurrency(rec.cost_inr)}
                  </Text>
                </View>

                {rec.workshop ? (
                  <Text style={styles.historyMeta}>
                    Workshop: {rec.workshop}
                  </Text>
                ) : null}
                {rec.next_due_odometer_km !== null || rec.next_due_date ? (
                  <Text style={styles.historyMeta}>
                    Next due override:{' '}
                    {[
                      rec.next_due_odometer_km !== null
                        ? `${rec.next_due_odometer_km.toLocaleString('en-IN')} km`
                        : null,
                      rec.next_due_date,
                    ]
                      .filter(Boolean)
                      .join(' · ')}
                  </Text>
                ) : null}
                {rec.notes ? (
                  <Text style={styles.historyNotes}>{rec.notes}</Text>
                ) : null}

                <View style={styles.historyActions}>
                  <Pressable
                    onPress={() => openEditRecord(rec)}
                    style={styles.historyBtn}
                  >
                    <Text style={styles.historyBtnText}>Edit</Text>
                  </Pressable>
                  <Pressable
                    onPress={() => confirmDeleteRecord(rec)}
                    style={styles.historyBtn}
                  >
                    <Text style={styles.historyDeleteText}>Delete</Text>
                  </Pressable>
                </View>
              </View>
            ))}
          </View>
        )}

        {item.is_custom === 1 ? (
          <Pressable
            onPress={confirmDeleteCustomItem}
            style={styles.deleteItemBtn}
          >
            <Text style={styles.deleteItemBtnText}>Delete Custom Item</Text>
          </Pressable>
        ) : null}
      </ScrollView>

      {/* Mark Completed / Edit Record Modal */}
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
                <Text style={styles.modalEyebrow}>{item.name.toUpperCase()}</Text>
                <Text style={styles.modalTitle}>
                  {editingRecord ? 'Edit service record' : 'Mark as completed'}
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
                  <Text style={styles.inputLabel}>WORKSHOP (OPT.)</Text>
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
                placeholder="Observations or parts replaced..."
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
                    <Text style={styles.saveButtonText}>Save record</Text>
                  )}
                </Pressable>
              </View>
            </ScrollView>
          </View>
        </KeyboardAvoidingView>
      </Modal>

      {/* Edit Interval Modal */}
      <Modal
        visible={intervalModalVisible}
        transparent
        animationType="slide"
        statusBarTranslucent
        onRequestClose={() => {
          if (!savingIntervalRef.current) setIntervalModalVisible(false);
        }}
      >
        <KeyboardAvoidingView
          style={styles.modalBackdrop}
          behavior={Platform.OS === 'ios' ? 'padding' : undefined}
        >
          <View style={styles.modalSheet}>
            <View style={styles.modalHeader}>
              <View>
                <Text style={styles.modalEyebrow}>REMINDER SETTINGS</Text>
                <Text style={styles.modalTitle}>Edit intervals</Text>
              </View>
              <Pressable
                onPress={() => setIntervalModalVisible(false)}
                disabled={savingInterval}
              >
                <Text style={styles.modalCloseText}>Close</Text>
              </Pressable>
            </View>

            <ScrollView
              showsVerticalScrollIndicator={false}
              keyboardShouldPersistTaps="handled"
              contentContainerStyle={styles.modalContent}
            >
              {item.is_custom === 1 ? (
                <>
                  <Text style={styles.inputLabel}>CUSTOM ITEM NAME</Text>
                  <TextInput
                    style={styles.input}
                    value={intervalName}
                    onChangeText={setIntervalName}
                    placeholder="Item name"
                    placeholderTextColor={COLORS.muted}
                  />
                </>
              ) : null}

              <Text style={styles.helperText}>
                Enter your preferred service intervals from your owner's manual.
                An item becomes due when EITHER distance or time is reached.
              </Text>

              <View style={styles.inputRow}>
                <View style={styles.inputCol}>
                  <Text style={styles.inputLabel}>EVERY (KM)</Text>
                  <TextInput
                    style={styles.input}
                    value={intervalDraft.intervalKm}
                    onChangeText={(v) =>
                      setIntervalDraft((p) => ({ ...p, intervalKm: v }))
                    }
                    placeholder="Leave blank"
                    placeholderTextColor={COLORS.muted}
                    keyboardType="decimal-pad"
                  />
                </View>
                <View style={styles.inputCol}>
                  <Text style={styles.inputLabel}>DUE-SOON LEAD (KM)</Text>
                  <TextInput
                    style={styles.input}
                    value={intervalDraft.dueSoonKm}
                    onChangeText={(v) =>
                      setIntervalDraft((p) => ({ ...p, dueSoonKm: v }))
                    }
                    placeholder="Auto (10%)"
                    placeholderTextColor={COLORS.muted}
                    keyboardType="decimal-pad"
                  />
                </View>
              </View>

              <View style={styles.inputRow}>
                <View style={styles.inputCol}>
                  <Text style={styles.inputLabel}>EVERY (MONTHS)</Text>
                  <TextInput
                    style={styles.input}
                    value={intervalDraft.intervalMonths}
                    onChangeText={(v) =>
                      setIntervalDraft((p) => ({ ...p, intervalMonths: v }))
                    }
                    placeholder="Leave blank"
                    placeholderTextColor={COLORS.muted}
                    keyboardType="numeric"
                  />
                </View>
                <View style={styles.inputCol}>
                  <Text style={styles.inputLabel}>EVERY (DAYS)</Text>
                  <TextInput
                    style={styles.input}
                    value={intervalDraft.intervalDays}
                    onChangeText={(v) =>
                      setIntervalDraft((p) => ({ ...p, intervalDays: v }))
                    }
                    placeholder="Leave blank"
                    placeholderTextColor={COLORS.muted}
                    keyboardType="numeric"
                  />
                </View>
              </View>

              <Text style={styles.inputLabel}>DUE-SOON LEAD (DAYS)</Text>
              <TextInput
                style={styles.input}
                value={intervalDraft.dueSoonDays}
                onChangeText={(v) =>
                  setIntervalDraft((p) => ({ ...p, dueSoonDays: v }))
                }
                placeholder="Default: 14 days"
                placeholderTextColor={COLORS.muted}
                keyboardType="numeric"
              />

              <Text style={styles.inputLabel}>NOTES (OPTIONAL)</Text>
              <TextInput
                style={[styles.input, styles.notesInput]}
                value={intervalDraft.notes}
                onChangeText={(v) =>
                  setIntervalDraft((p) => ({ ...p, notes: v }))
                }
                placeholder="Preferred oil grade, mechanic tips..."
                placeholderTextColor={COLORS.muted}
                multiline
                textAlignVertical="top"
              />

              <Pressable onPress={clearIntervals} style={styles.clearBtn}>
                <Text style={styles.clearBtnText}>
                  Clear intervals (mark as not configured)
                </Text>
              </Pressable>

              {intervalErrors.length > 0 ? (
                <View style={styles.validationBox}>
                  {intervalErrors.map((err, i) => (
                    <Text key={i} style={styles.validationErrorText}>
                      • {err}
                    </Text>
                  ))}
                </View>
              ) : null}

              <View style={styles.modalActions}>
                <Pressable
                  onPress={() => setIntervalModalVisible(false)}
                  disabled={savingInterval}
                  style={styles.cancelButton}
                >
                  <Text style={styles.cancelButtonText}>Cancel</Text>
                </Pressable>
                <Pressable
                  onPress={saveInterval}
                  disabled={savingInterval}
                  style={[
                    styles.saveButton,
                    savingInterval && styles.disabledButton,
                  ]}
                >
                  {savingInterval ? (
                    <ActivityIndicator color={COLORS.background} />
                  ) : (
                    <Text style={styles.saveButtonText}>Save intervals</Text>
                  )}
                </Pressable>
              </View>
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

function DetailRow({
  label,
  value,
  last = false,
}: {
  label: string;
  value: string;
  last?: boolean;
}) {
  return (
    <View style={[styles.detailRow, !last && styles.detailRowBorder]}>
      <Text style={styles.detailLabel}>{label}</Text>
      <Text style={styles.detailValue}>{value}</Text>
    </View>
  );
}

const styles = StyleSheet.create({
  screen: { flex: 1, backgroundColor: COLORS.background },
  container: { flex: 1, backgroundColor: COLORS.background },
  content: { paddingHorizontal: 22, paddingTop: 22, paddingBottom: 44 },
  center: {
    flex: 1,
    backgroundColor: COLORS.background,
    justifyContent: 'center',
    alignItems: 'center',
    padding: 24,
  },
  loadingText: { color: COLORS.muted, fontSize: 12, marginTop: 12 },
  notFoundCard: {
    width: '100%',
    maxWidth: 380,
    backgroundColor: COLORS.card,
    borderWidth: 1,
    borderColor: COLORS.border,
    borderRadius: 18,
    padding: 24,
    alignItems: 'center',
  },
  notFoundTitle: { color: COLORS.text, fontSize: 18, fontWeight: '800' },
  notFoundBody: {
    color: COLORS.muted,
    fontSize: 12,
    lineHeight: 18,
    textAlign: 'center',
    marginTop: 8,
    marginBottom: 18,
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
  backButtonText: { color: COLORS.text, fontSize: 11, fontWeight: '800' },
  statusBadge: {
    backgroundColor: COLORS.cardLight,
    borderWidth: 1,
    borderRadius: 7,
    paddingHorizontal: 9,
    paddingVertical: 5,
  },
  statusBadgeText: { fontSize: 8, fontWeight: '800', letterSpacing: 1.1 },
  headingBlock: { marginBottom: 18 },
  eyebrow: {
    color: COLORS.accent,
    fontSize: 8,
    fontWeight: '800',
    letterSpacing: 1.6,
  },
  heading: {
    color: COLORS.text,
    fontSize: 28,
    fontWeight: '800',
    letterSpacing: -0.5,
    marginTop: 8,
  },
  intervalText: { color: COLORS.muted, fontSize: 12, marginTop: 6 },
  statusCard: {
    backgroundColor: COLORS.card,
    borderWidth: 1,
    borderColor: COLORS.border,
    borderRadius: 16,
    padding: 16,
    marginBottom: 14,
  },
  statusCardLabel: {
    color: COLORS.muted,
    fontSize: 8,
    fontWeight: '800',
    letterSpacing: 1.2,
  },
  statusCardValue: {
    fontSize: 16,
    fontWeight: '800',
    marginTop: 7,
  },
  statusCardSub: { color: COLORS.muted, fontSize: 10, marginTop: 6 },
  actionsRow: { flexDirection: 'row', gap: 10, marginBottom: 18 },
  primaryButton: {
    flex: 1.3,
    backgroundColor: COLORS.accent,
    borderRadius: 11,
    paddingVertical: 14,
    alignItems: 'center',
  },
  primaryButtonFull: {
    width: '100%',
    backgroundColor: COLORS.accent,
    borderRadius: 11,
    paddingVertical: 13,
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
  detailsCard: {
    backgroundColor: COLORS.card,
    borderWidth: 1,
    borderColor: COLORS.border,
    borderRadius: 16,
    paddingHorizontal: 15,
  },
  detailRow: {
    flexDirection: 'row',
    justifyContent: 'space-between',
    alignItems: 'center',
    paddingVertical: 14,
    gap: 12,
  },
  detailRowBorder: {
    borderBottomWidth: 1,
    borderBottomColor: COLORS.border,
  },
  detailLabel: { color: COLORS.muted, fontSize: 11 },
  detailValue: {
    color: COLORS.text,
    fontSize: 11,
    fontWeight: '700',
    maxWidth: '58%',
    textAlign: 'right',
  },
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
  emptyCard: {
    backgroundColor: COLORS.card,
    borderWidth: 1,
    borderColor: COLORS.border,
    borderRadius: 15,
    padding: 22,
    alignItems: 'center',
  },
  emptyTitle: { color: COLORS.text, fontSize: 14, fontWeight: '800' },
  emptyBody: {
    color: COLORS.muted,
    fontSize: 11,
    lineHeight: 17,
    textAlign: 'center',
    marginTop: 6,
  },
  list: { gap: 11 },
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
  },
  historyTitleBlock: { flex: 1 },
  historyDate: { color: COLORS.text, fontSize: 13, fontWeight: '800' },
  historyOdo: { color: COLORS.muted, fontSize: 11, marginTop: 3 },
  historyCost: { color: COLORS.accent, fontSize: 15, fontWeight: '800' },
  historyMeta: { color: COLORS.muted, fontSize: 10, marginTop: 8 },
  historyNotes: {
    color: COLORS.muted,
    fontSize: 11,
    lineHeight: 16,
    marginTop: 6,
  },
  historyActions: { flexDirection: 'row', gap: 8, marginTop: 12 },
  historyBtn: {
    backgroundColor: COLORS.cardLight,
    borderWidth: 1,
    borderColor: COLORS.border,
    borderRadius: 8,
    paddingHorizontal: 13,
    paddingVertical: 7,
  },
  historyBtnText: { color: COLORS.accent, fontSize: 10, fontWeight: '800' },
  historyDeleteText: { color: COLORS.danger, fontSize: 10, fontWeight: '800' },
  deleteItemBtn: {
    marginTop: 26,
    borderWidth: 1,
    borderColor: COLORS.border,
    backgroundColor: COLORS.card,
    borderRadius: 11,
    paddingVertical: 13,
    alignItems: 'center',
  },
  deleteItemBtnText: { color: COLORS.danger, fontSize: 11, fontWeight: '800' },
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
    marginTop: 4,
  },
  clearBtn: {
    marginTop: 14,
    alignSelf: 'flex-start',
    paddingVertical: 6,
  },
  clearBtnText: { color: COLORS.muted, fontSize: 11, fontWeight: '700' },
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
