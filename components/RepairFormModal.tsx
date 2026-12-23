import { useEffect, useRef, useState } from 'react';
import {
  ActivityIndicator,
  KeyboardAvoidingView,
  Modal,
  Platform,
  Pressable,
  ScrollView,
  StyleSheet,
  Text,
  TextInput,
  View,
} from 'react-native';

import {
  REPAIR_CATEGORIES,
  type RepairCategory,
} from '../constants/maintenance';
import { getTodayIsoDate } from '../services/maintenanceCalculations';
import {
  type RepairRecordData,
  type RepairRecordDraft,
  type RepairRecordParsed,
  validateRepairRecordDraft,
} from '../services/repairRecords';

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

function makeInitialDraft(
  editingRepair: RepairRecordData | null,
  suggestedOdometerKm: number | null
): RepairRecordDraft {
  if (editingRepair) {
    const matchedCategory = (REPAIR_CATEGORIES as readonly string[]).includes(
      editingRepair.category
    )
      ? (editingRepair.category as RepairCategory)
      : 'Other';

    return {
      category: matchedCategory,
      title: editingRepair.title,
      description: editingRepair.description,
      serviceDate: editingRepair.service_date,
      odometerKm: String(editingRepair.odometer_km),
      costInr:
        editingRepair.cost_inr !== null ? String(editingRepair.cost_inr) : '',
      workshop: editingRepair.workshop ?? '',
      partBrand: editingRepair.part_brand ?? '',
      partNumber: editingRepair.part_number ?? '',
      notes: editingRepair.notes ?? '',
      nextInspectionDate: editingRepair.next_inspection_date ?? '',
      nextInspectionOdometerKm:
        editingRepair.next_inspection_odometer_km !== null
          ? String(editingRepair.next_inspection_odometer_km)
          : '',
    };
  }

  return {
    category: 'Part Replacement',
    title: '',
    description: '',
    serviceDate: getTodayIsoDate(),
    odometerKm:
      suggestedOdometerKm !== null ? String(suggestedOdometerKm) : '',
    costInr: '',
    workshop: '',
    partBrand: '',
    partNumber: '',
    notes: '',
    nextInspectionDate: '',
    nextInspectionOdometerKm: '',
  };
}

type RepairFormModalProps = {
  visible: boolean;
  editingRepair: RepairRecordData | null;
  suggestedOdometerKm: number | null;
  onClose: () => void;
  onSubmit: (parsed: RepairRecordParsed, editingId: number | null) => Promise<void>;
};

export default function RepairFormModal({
  visible,
  editingRepair,
  suggestedOdometerKm,
  onClose,
  onSubmit,
}: RepairFormModalProps) {
  const [draft, setDraft] = useState<RepairRecordDraft>(() =>
    makeInitialDraft(editingRepair, suggestedOdometerKm)
  );
  const [errors, setErrors] = useState<string[]>([]);
  const [saving, setSaving] = useState(false);
  const savingRef = useRef(false);

  useEffect(() => {
    if (visible) {
      setDraft(makeInitialDraft(editingRepair, suggestedOdometerKm));
      setErrors([]);
    }
  }, [visible, editingRepair, suggestedOdometerKm]);

  const updateField = <K extends keyof RepairRecordDraft>(
    key: K,
    value: RepairRecordDraft[K]
  ) => {
    setDraft((prev) => ({ ...prev, [key]: value }));
    if (errors.length > 0) setErrors([]);
  };

  const handleClose = () => {
    if (savingRef.current) return;
    onClose();
  };

  const handleSave = async () => {
    if (savingRef.current) return;

    const validation = validateRepairRecordDraft(draft);
    if (!validation.valid || !validation.parsed) {
      setErrors(validation.errors);
      return;
    }

    savingRef.current = true;
    setSaving(true);
    setErrors([]);

    try {
      await onSubmit(validation.parsed, editingRepair?.id ?? null);
    } catch (error) {
      console.error('Could not save repair record:', error);
      setErrors(['Failed to save repair record. Please try again.']);
    } finally {
      savingRef.current = false;
      setSaving(false);
    }
  };

  return (
    <Modal
      visible={visible}
      transparent
      animationType="slide"
      statusBarTranslucent
      onRequestClose={handleClose}
    >
      <KeyboardAvoidingView
        style={styles.modalBackdrop}
        behavior={Platform.OS === 'ios' ? 'padding' : undefined}
      >
        <View style={styles.modalSheet}>
          <View style={styles.modalHeader}>
            <View style={styles.headerTitleBlock}>
              <Text style={styles.modalEyebrow}>
                {editingRepair ? 'UPDATE REPAIR' : 'STANDALONE LOG'}
              </Text>
              <Text style={styles.modalTitle}>
                {editingRepair
                  ? 'Edit repair / replacement'
                  : 'Log repair / part replacement'}
              </Text>
            </View>
            <Pressable onPress={handleClose} disabled={saving}>
              <Text style={styles.modalCloseText}>Close</Text>
            </Pressable>
          </View>

          <ScrollView
            showsVerticalScrollIndicator={false}
            keyboardShouldPersistTaps="handled"
            contentContainerStyle={styles.modalContent}
          >
            <Text style={styles.inputLabel}>CATEGORY</Text>
            <ScrollView
              horizontal
              showsHorizontalScrollIndicator={false}
              contentContainerStyle={styles.chipRow}
            >
              {REPAIR_CATEGORIES.map((category) => {
                const selected = draft.category === category;
                return (
                  <Pressable
                    key={category}
                    onPress={() => updateField('category', category)}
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
                      {category}
                    </Text>
                  </Pressable>
                );
              })}
            </ScrollView>

            <Text style={styles.inputLabel}>REPAIR OR PART NAME *</Text>
            <TextInput
              style={styles.input}
              value={draft.title}
              onChangeText={(v) => updateField('title', v)}
              placeholder="e.g. Clutch cable replacement"
              placeholderTextColor={COLORS.muted}
            />

            <Text style={styles.inputLabel}>WORK PERFORMED / DESCRIPTION *</Text>
            <TextInput
              style={[styles.input, styles.multilineInput]}
              value={draft.description}
              onChangeText={(v) => updateField('description', v)}
              placeholder="What was repaired, replaced, or adjusted..."
              placeholderTextColor={COLORS.muted}
              multiline
              textAlignVertical="top"
            />

            <View style={styles.inputRow}>
              <View style={styles.inputCol}>
                <Text style={styles.inputLabel}>DATE OF REPAIR *</Text>
                <TextInput
                  style={styles.input}
                  value={draft.serviceDate}
                  onChangeText={(v) => updateField('serviceDate', v)}
                  placeholder="YYYY-MM-DD"
                  placeholderTextColor={COLORS.muted}
                />
              </View>

              <View style={styles.inputCol}>
                <Text style={styles.inputLabel}>ODOMETER (KM) *</Text>
                <TextInput
                  style={styles.input}
                  value={draft.odometerKm}
                  onChangeText={(v) => updateField('odometerKm', v)}
                  placeholder="e.g. 8450"
                  placeholderTextColor={COLORS.muted}
                  keyboardType="decimal-pad"
                />
              </View>
            </View>

            <View style={styles.sectionDivider}>
              <Text style={styles.optionalHeading}>OPTIONAL DETAILS</Text>
            </View>

            <View style={styles.inputRow}>
              <View style={styles.inputCol}>
                <Text style={styles.inputLabel}>COST (₹)</Text>
                <TextInput
                  style={styles.input}
                  value={draft.costInr}
                  onChangeText={(v) => updateField('costInr', v)}
                  placeholder="e.g. 350"
                  placeholderTextColor={COLORS.muted}
                  keyboardType="decimal-pad"
                />
              </View>

              <View style={styles.inputCol}>
                <Text style={styles.inputLabel}>WORKSHOP / MECHANIC</Text>
                <TextInput
                  style={styles.input}
                  value={draft.workshop}
                  onChangeText={(v) => updateField('workshop', v)}
                  placeholder="Mechanic name"
                  placeholderTextColor={COLORS.muted}
                />
              </View>
            </View>

            <View style={styles.inputRow}>
              <View style={styles.inputCol}>
                <Text style={styles.inputLabel}>PART BRAND</Text>
                <TextInput
                  style={styles.input}
                  value={draft.partBrand}
                  onChangeText={(v) => updateField('partBrand', v)}
                  placeholder="e.g. Hero Genuine"
                  placeholderTextColor={COLORS.muted}
                />
              </View>

              <View style={styles.inputCol}>
                <Text style={styles.inputLabel}>PART NO. / MODEL</Text>
                <TextInput
                  style={styles.input}
                  value={draft.partNumber}
                  onChangeText={(v) => updateField('partNumber', v)}
                  placeholder="Optional code"
                  placeholderTextColor={COLORS.muted}
                />
              </View>
            </View>

            <Text style={styles.helperText}>
              Optional follow-up fields are saved for reference only — they do
              not create recurring maintenance intervals.
            </Text>

            <View style={styles.inputRow}>
              <View style={styles.inputCol}>
                <Text style={styles.inputLabel}>NEXT INSPECTION DATE</Text>
                <TextInput
                  style={styles.input}
                  value={draft.nextInspectionDate}
                  onChangeText={(v) => updateField('nextInspectionDate', v)}
                  placeholder="YYYY-MM-DD"
                  placeholderTextColor={COLORS.muted}
                />
              </View>

              <View style={styles.inputCol}>
                <Text style={styles.inputLabel}>NEXT INSPECTION KM</Text>
                <TextInput
                  style={styles.input}
                  value={draft.nextInspectionOdometerKm}
                  onChangeText={(v) =>
                    updateField('nextInspectionOdometerKm', v)
                  }
                  placeholder="e.g. 12000"
                  placeholderTextColor={COLORS.muted}
                  keyboardType="decimal-pad"
                />
              </View>
            </View>

            <Text style={styles.inputLabel}>NOTES</Text>
            <TextInput
              style={[styles.input, styles.multilineInput]}
              value={draft.notes}
              onChangeText={(v) => updateField('notes', v)}
              placeholder="Warranty info, feel after repair, observations..."
              placeholderTextColor={COLORS.muted}
              multiline
              textAlignVertical="top"
            />

            {errors.length > 0 ? (
              <View style={styles.validationBox}>
                {errors.map((err, i) => (
                  <Text key={i} style={styles.validationErrorText}>
                    • {err}
                  </Text>
                ))}
              </View>
            ) : null}

            <View style={styles.modalActions}>
              <Pressable
                onPress={handleClose}
                disabled={saving}
                style={styles.cancelButton}
              >
                <Text style={styles.cancelButtonText}>Cancel</Text>
              </Pressable>
              <Pressable
                onPress={handleSave}
                disabled={saving}
                style={[styles.saveButton, saving && styles.disabledButton]}
              >
                {saving ? (
                  <ActivityIndicator color={COLORS.background} />
                ) : (
                  <Text style={styles.saveButtonText}>
                    {editingRepair ? 'Save changes' : 'Save repair'}
                  </Text>
                )}
              </Pressable>
            </View>
          </ScrollView>
        </View>
      </KeyboardAvoidingView>
    </Modal>
  );
}

const styles = StyleSheet.create({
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
  headerTitleBlock: { flex: 1, marginRight: 10 },
  modalEyebrow: {
    color: COLORS.muted,
    fontSize: 8,
    fontWeight: '800',
    letterSpacing: 1.5,
  },
  modalTitle: {
    color: COLORS.text,
    fontSize: 19,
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
  multilineInput: { minHeight: 72 },
  sectionDivider: {
    marginTop: 22,
    paddingTop: 14,
    borderTopWidth: 1,
    borderTopColor: COLORS.border,
  },
  optionalHeading: {
    color: COLORS.muted,
    fontSize: 9,
    fontWeight: '800',
    letterSpacing: 1.5,
  },
  helperText: {
    color: COLORS.muted,
    fontSize: 10,
    lineHeight: 15,
    marginTop: 12,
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
  disabledButton: { opacity: 0.6 },
});
