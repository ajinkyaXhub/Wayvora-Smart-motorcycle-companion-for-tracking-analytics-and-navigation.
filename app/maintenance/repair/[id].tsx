import { useCallback, useMemo, useState } from 'react';
import {
  ActivityIndicator,
  Pressable,
  ScrollView,
  StatusBar,
  StyleSheet,
  Text,
  View,
} from 'react-native';
import { useFocusEffect, useLocalSearchParams, useRouter } from 'expo-router';

import RepairFormModal from '../../../components/RepairFormModal';
import WayvoraDialog, {
  type WayvoraDialogAction,
} from '../../../components/WayvoraDialog';
import type {
  RepairRecordData,
  RepairRecordParsed,
} from '../../../services/repairRecords';
import {
  deleteRepairRecord,
  getRepairRecordById,
  updateRepairRecord,
} from '../../../services/rideDatabase';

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
    maximumFractionDigits: 2,
  })}`;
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

export default function RepairDetailScreen() {
  const router = useRouter();
  const { id } = useLocalSearchParams<{ id?: string | string[] }>();

  const repairId = useMemo(() => {
    const raw = Array.isArray(id) ? id[0] : id;
    const parsed = Number(raw);
    return Number.isInteger(parsed) && parsed > 0 ? parsed : null;
  }, [id]);

  const [repair, setRepair] = useState<RepairRecordData | null>(null);
  const [loading, setLoading] = useState(true);
  const [notFound, setNotFound] = useState(false);
  const [editModalVisible, setEditModalVisible] = useState(false);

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

  const loadRepair = useCallback(async () => {
    if (!repairId) {
      setNotFound(true);
      setLoading(false);
      return;
    }

    try {
      const found = await getRepairRecordById(repairId);
      if (!found) {
        setNotFound(true);
        return;
      }
      setNotFound(false);
      setRepair(found);
    } catch (error) {
      console.error('Could not load repair record:', error);
      showDialog('Error', 'Could not load repair details.', 'error');
    } finally {
      setLoading(false);
    }
  }, [repairId]);

  useFocusEffect(
    useCallback(() => {
      loadRepair();
    }, [loadRepair])
  );

  const handleSaveEdit = async (
    parsed: RepairRecordParsed,
    editingId: number | null
  ) => {
    if (!editingId) return;
    await updateRepairRecord(editingId, parsed);
    setEditModalVisible(false);
    await loadRepair();
    showDialog(
      'Repair updated',
      'Your repair record has been saved.',
      'success'
    );
  };

  const confirmDelete = () => {
    if (!repair) return;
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
              router.back();
            } catch (error) {
              console.error('Could not delete repair record:', error);
              showDialog(
                'Delete failed',
                'Could not remove this repair record.',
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
        <Text style={styles.loadingText}>Loading repair details...</Text>
      </View>
    );
  }

  if (notFound || !repair) {
    return (
      <View style={styles.center}>
        <StatusBar barStyle="light-content" />
        <View style={styles.notFoundCard}>
          <Text style={styles.notFoundTitle}>Repair record not found</Text>
          <Text style={styles.notFoundBody}>
            This repair entry may have been deleted or the link is invalid.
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

  const hasFollowUp =
    repair.next_inspection_date !== null ||
    repair.next_inspection_odometer_km !== null;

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

          <View style={styles.categoryBadge}>
            <Text style={styles.categoryBadgeText}>
              {repair.category.toUpperCase()}
            </Text>
          </View>
        </View>

        <View style={styles.headingBlock}>
          <Text style={styles.eyebrow}>REPAIR & PART REPLACEMENT</Text>
          <Text style={styles.heading}>{repair.title}</Text>
          <Text style={styles.subline}>
            {repair.service_date} · {repair.odometer_km.toLocaleString('en-IN')}{' '}
            km
          </Text>
        </View>

        <View style={styles.descriptionCard}>
          <Text style={styles.cardEyebrow}>WORK PERFORMED</Text>
          <Text style={styles.descriptionText}>{repair.description}</Text>
        </View>

        <View style={styles.actionsRow}>
          <Pressable
            onPress={() => setEditModalVisible(true)}
            style={({ pressed }) => [
              styles.primaryButton,
              pressed && styles.pressed,
            ]}
          >
            <Text style={styles.primaryButtonText}>Edit Repair</Text>
          </Pressable>

          <Pressable
            onPress={confirmDelete}
            style={({ pressed }) => [
              styles.deleteButton,
              pressed && styles.pressed,
            ]}
          >
            <Text style={styles.deleteButtonText}>Delete</Text>
          </Pressable>
        </View>

        <View style={styles.detailsCard}>
          <DetailRow label="Category" value={repair.category} />
          <DetailRow label="Date" value={repair.service_date} />
          <DetailRow
            label="Odometer"
            value={`${repair.odometer_km.toLocaleString('en-IN')} km`}
          />
          <DetailRow
            label="Cost"
            value={
              repair.cost_inr !== null
                ? formatCurrency(repair.cost_inr)
                : 'Not recorded'
            }
          />
          {repair.workshop ? (
            <DetailRow label="Workshop" value={repair.workshop} />
          ) : null}
          {repair.part_brand ? (
            <DetailRow label="Part brand" value={repair.part_brand} />
          ) : null}
          {repair.part_number ? (
            <DetailRow label="Part number" value={repair.part_number} />
          ) : null}
          <DetailRow
            label="Notes"
            value={repair.notes ?? 'None'}
            last
          />
        </View>

        {hasFollowUp ? (
          <View style={styles.followUpCard}>
            <Text style={styles.cardEyebrow}>
              FOLLOW-UP GUIDANCE (INFORMATIONAL)
            </Text>
            {repair.next_inspection_date ? (
              <Text style={styles.followUpValue}>
                Next inspection date: {repair.next_inspection_date}
              </Text>
            ) : null}
            {repair.next_inspection_odometer_km !== null ? (
              <Text style={styles.followUpValue}>
                Next inspection odometer:{' '}
                {repair.next_inspection_odometer_km.toLocaleString('en-IN')} km
              </Text>
            ) : null}
            <Text style={styles.followUpNote}>
              Saved for reference only. Standalone repairs do not create
              automatic recurring maintenance intervals or reminders.
            </Text>
          </View>
        ) : null}

        <Text style={styles.footer}>
          WAYVORA · STANDALONE REPAIR RECORD
        </Text>
      </ScrollView>

      <RepairFormModal
        visible={editModalVisible}
        editingRepair={repair}
        suggestedOdometerKm={null}
        onClose={() => setEditModalVisible(false)}
        onSubmit={handleSaveEdit}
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
    gap: 10,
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
  categoryBadge: {
    backgroundColor: COLORS.cardLight,
    borderWidth: 1,
    borderColor: COLORS.border,
    borderRadius: 7,
    paddingHorizontal: 9,
    paddingVertical: 5,
    flexShrink: 1,
  },
  categoryBadgeText: {
    color: COLORS.accent,
    fontSize: 8,
    fontWeight: '800',
    letterSpacing: 1,
  },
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
  subline: { color: COLORS.muted, fontSize: 12, marginTop: 6 },
  descriptionCard: {
    backgroundColor: COLORS.card,
    borderWidth: 1,
    borderColor: COLORS.border,
    borderRadius: 16,
    padding: 16,
    marginBottom: 14,
  },
  cardEyebrow: {
    color: COLORS.muted,
    fontSize: 8,
    fontWeight: '800',
    letterSpacing: 1.2,
  },
  descriptionText: {
    color: COLORS.text,
    fontSize: 13,
    lineHeight: 20,
    marginTop: 8,
  },
  actionsRow: { flexDirection: 'row', gap: 10, marginBottom: 18 },
  primaryButton: {
    flex: 1.5,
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
  deleteButton: {
    flex: 1,
    backgroundColor: COLORS.card,
    borderWidth: 1,
    borderColor: COLORS.border,
    borderRadius: 11,
    paddingVertical: 14,
    alignItems: 'center',
  },
  deleteButtonText: {
    color: COLORS.danger,
    fontSize: 12,
    fontWeight: '800',
  },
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
    alignItems: 'flex-start',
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
    maxWidth: '60%',
    textAlign: 'right',
  },
  followUpCard: {
    backgroundColor: COLORS.card,
    borderWidth: 1,
    borderColor: COLORS.border,
    borderRadius: 15,
    padding: 15,
    marginTop: 16,
    gap: 6,
  },
  followUpValue: {
    color: COLORS.text,
    fontSize: 12,
    fontWeight: '700',
    marginTop: 2,
  },
  followUpNote: {
    color: COLORS.muted,
    fontSize: 10,
    lineHeight: 15,
    marginTop: 4,
  },
  footer: {
    color: COLORS.muted,
    fontSize: 8,
    fontWeight: '700',
    letterSpacing: 1.6,
    textAlign: 'center',
    marginTop: 28,
  },
  pressed: { opacity: 0.78 },
});
