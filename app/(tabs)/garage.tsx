import { useCallback, useEffect, useState } from 'react';
import {
  ActivityIndicator,
  Image,
  Pressable,
  ScrollView,
  StyleSheet,
  Text,
  TextInput,
  View,
} from 'react-native';
import * as ImagePicker from 'expo-image-picker';
import { useRouter, useFocusEffect } from 'expo-router';

import WayvoraDialog, {
  type WayvoraDialogAction,
} from '../../components/WayvoraDialog';

import {
  getAllMaintenanceItems,
  getAllMaintenanceRecords,
  getAllVehicleDocuments,
  getBikeProfile,
  getLatestFuelOdometer,
  updateBikeProfile,
  type BikeProfile,
  type BikeProfileUpdate,
} from '../../services/rideDatabase';
import { getDocumentsBadgeLabel } from '../../services/documentCalculations';
import {
  calculateMaintenanceDashboardSummary,
  resolveReliableOdometer,
} from '../../services/maintenanceCalculations';

const COLORS = {
  background: '#0A0A0A',
  card: '#1C1B1A',
  cardLight: '#292725',
  cream: '#D6D0C8',
  seafoam: '#D6D0C8',
  muted: '#96918B',
  border: '#44413E',
  peach: '#E5DED4',
  danger: '#CF6670',
};

type FormState = {
  photo_uri: string;
  nickname: string;
  registration_number: string;
  rto: string;
  purchase_date: string;
  purchase_price: string;
  odometer_km: string;
  engine_cc: string;
  fuel_type: string;
  transmission: string;
  insurance_provider: string;
  insurance_policy_number: string;
  insurance_expiry: string;
  puc_certificate_number: string;
  puc_expiry: string;
  notes: string;
};

type DialogState = {
  visible: boolean;
  title: string;
  message: string;
  variant: 'default' | 'success' | 'error' | 'danger';
  actions?: WayvoraDialogAction[];
};

const EMPTY_FORM: FormState = {
  photo_uri: '',
  nickname: '',
  registration_number: '',
  rto: '',
  purchase_date: '',
  purchase_price: '',
  odometer_km: '0',
  engine_cc: '124.7',
  fuel_type: 'Petrol',
  transmission: 'Manual',
  insurance_provider: '',
  insurance_policy_number: '',
  insurance_expiry: '',
  puc_certificate_number: '',
  puc_expiry: '',
  notes: '',
};

function profileToForm(profile: BikeProfile): FormState {
  return {
    photo_uri: profile.photo_uri ?? '',
    nickname: profile.nickname ?? '',
    registration_number: profile.registration_number ?? '',
    rto: profile.rto ?? '',
    purchase_date: profile.purchase_date ?? '',
    purchase_price: profile.purchase_price?.toString() ?? '',
    odometer_km: String(profile.odometer_km ?? 0),
    engine_cc: profile.engine_cc?.toString() ?? '124.7',
    fuel_type: profile.fuel_type ?? 'Petrol',
    transmission: profile.transmission ?? 'Manual',
    insurance_provider: profile.insurance_provider ?? '',
    insurance_policy_number: profile.insurance_policy_number ?? '',
    insurance_expiry: profile.insurance_expiry ?? '',
    puc_certificate_number: profile.puc_certificate_number ?? '',
    puc_expiry: profile.puc_expiry ?? '',
    notes: profile.notes ?? '',
  };
}

function optionalNumber(value: string): number | null {
  if (!value.trim()) return null;
  const parsed = Number(value);
  return Number.isFinite(parsed) ? parsed : null;
}

export default function GarageScreen() {
  const router = useRouter();
  const [profile, setProfile] = useState<BikeProfile | null>(null);
  const [form, setForm] = useState<FormState>(EMPTY_FORM);
  const [editing, setEditing] = useState(false);
  const [loading, setLoading] = useState(true);
  const [maintenanceBadge, setMaintenanceBadge] = useState('OPEN →');
  const [documentsBadge, setDocumentsBadge] = useState('NO DOCUMENTS');
  const [saving, setSaving] = useState(false);
  const [selectingPhoto, setSelectingPhoto] = useState(false);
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
    actions?: WayvoraDialogAction[],
  ) => {
    setDialog({ visible: true, title, message, variant, actions });
  };

  const loadProfile = useCallback(async () => {
    try {
      const data = await getBikeProfile();

      if (data) {
        setProfile(data);
        setForm(profileToForm(data));
      }
    } catch (error) {
      console.error('Could not load bike profile:', error);
      showDialog('Error', 'Could not load your motorcycle profile.', 'error');
    } finally {
      setLoading(false);
    }
  }, []);

  useEffect(() => {
    loadProfile();
  }, [loadProfile]);

  useFocusEffect(
    useCallback(() => {
      let active = true;

      async function refreshMaintenanceBadge() {
        try {
          const [mItems, mRecords, latestFuel, bike, docs] = await Promise.all([
            getAllMaintenanceItems(),
            getAllMaintenanceRecords(),
            getLatestFuelOdometer(),
            getBikeProfile(),
            getAllVehicleDocuments(),
          ]);

          const latestService = mRecords.reduce(
            (best: (typeof mRecords)[number] | null, curr) =>
              !best || curr.odometer_km > best.odometer_km ? curr : best,
            null
          );

          const odo = resolveReliableOdometer({
            latestFuelOdometerKm: latestFuel?.odometer_km ?? null,
            latestFuelRecordedAt: latestFuel?.recorded_at ?? null,
            latestMaintenanceOdometerKm: latestService?.odometer_km ?? null,
            latestMaintenanceDate: latestService?.service_date ?? null,
            garageOdometerKm: bike?.odometer_km ?? null,
          });

          const summary = calculateMaintenanceDashboardSummary(
            mItems,
            mRecords,
            odo
          );
          const docBadge = getDocumentsBadgeLabel(docs.length);

          if (!active) return;

          if (summary.overdueCount > 0) {
            setMaintenanceBadge(`${summary.overdueCount} OVERDUE →`);
          } else if (summary.dueSoonCount > 0) {
            setMaintenanceBadge(`${summary.dueSoonCount} DUE SOON →`);
          } else {
            setMaintenanceBadge('OPEN →');
          }

          setDocumentsBadge(docBadge);
        } catch {
          if (active) setMaintenanceBadge('OPEN →');
        }
      }

      refreshMaintenanceBadge();
      return () => {
        active = false;
      };
    }, [])
  );

  const updateForm = (key: keyof FormState, value: string) => {
    setForm((previous) => ({
      ...previous,
      [key]: value,
    }));
  };

  const handleCancel = () => {
    if (profile) {
      setForm(profileToForm(profile));
    } else {
      setForm(EMPTY_FORM);
    }
    setEditing(false);
  };

  const choosePhoto = async () => {
    try {
      setSelectingPhoto(true);

      const permission =
        await ImagePicker.requestMediaLibraryPermissionsAsync();

      if (!permission.granted) {
        showDialog(
          'Permission required',
          'Allow photo library access to choose your motorcycle picture.',
          'default',
        );
        return;
      }

      const result = await ImagePicker.launchImageLibraryAsync({
        mediaTypes: ['images'],
        allowsEditing: true,
        aspect: [16, 9],
        quality: 0.85,
      });

      if (!result.canceled && result.assets.length > 0) {
        updateForm('photo_uri', result.assets[0].uri);
      }
    } catch (error) {
      console.error('Could not select motorcycle photo:', error);
      showDialog('Error', 'Could not select your motorcycle photo.', 'error');
    } finally {
      setSelectingPhoto(false);
    }
  };

  const removePhoto = () => {
    showDialog(
      'Remove motorcycle photo?',
      'The current profile picture will be removed.',
      'danger',
      [
        { label: 'Cancel', onPress: closeDialog },
        {
          label: 'Remove',
          destructive: true,
          onPress: () => {
            updateForm('photo_uri', '');
            closeDialog();
          },
        },
      ],
    );
  };

  const handleSave = async () => {
    const odometer = Number(form.odometer_km);

    if (
      form.odometer_km.trim() === '' ||
      !Number.isFinite(odometer) ||
      odometer < 0
    ) {
      showDialog('Invalid reading', 'Enter a valid odometer reading.', 'error');
      return;
    }

    const purchasePrice = optionalNumber(form.purchase_price);
    const engineCC = optionalNumber(form.engine_cc);

    if (
      form.purchase_price.trim() !== '' &&
      (purchasePrice === null || purchasePrice < 0)
    ) {
      showDialog('Invalid price', 'Enter a valid purchase price.', 'error');
      return;
    }

    if (
      form.engine_cc.trim() !== '' &&
      (engineCC === null || engineCC <= 0)
    ) {
      showDialog('Invalid engine capacity', 'Enter a valid engine CC.', 'error');
      return;
    }

    const dateFields = [
      form.purchase_date,
      form.insurance_expiry,
      form.puc_expiry,
    ];

    const invalidDate = dateFields.some(
      (date) =>
        date.trim() !== '' &&
        !/^\d{4}-\d{2}-\d{2}$/.test(date.trim()),
    );

    if (invalidDate) {
      showDialog(
        'Invalid date',
        'Enter dates in YYYY-MM-DD format, for example 2026-12-17.',
        'error',
      );
      return;
    }

    const updatedProfile: BikeProfileUpdate = {
      bike_name: profile?.bike_name ?? 'Xtreme 125R',
      brand: profile?.brand ?? 'Hero',
      variant: profile?.variant ?? 'Single-Channel ABS',
      colour: profile?.colour ?? 'Black',

      photo_uri: form.photo_uri.trim() || null,
      nickname: form.nickname.trim() || null,
      registration_number: form.registration_number.trim().toUpperCase() || null,
      rto: form.rto.trim().toUpperCase() || null,
      purchase_date: form.purchase_date.trim() || null,
      purchase_price: purchasePrice,
      odometer_km: odometer,
      engine_cc: engineCC,
      fuel_type: form.fuel_type.trim() || null,
      transmission: form.transmission.trim() || null,

      insurance_provider: form.insurance_provider.trim() || null,
      insurance_policy_number: form.insurance_policy_number.trim() || null,
      insurance_expiry: form.insurance_expiry.trim() || null,

      puc_certificate_number: form.puc_certificate_number.trim() || null,
      puc_expiry: form.puc_expiry.trim() || null,
      notes: form.notes.trim() || null,
    };

    try {
      setSaving(true);

      await updateBikeProfile(updatedProfile);
      await loadProfile();

      setEditing(false);
      showDialog(
        'Profile saved',
        'Your motorcycle details have been updated.',
        'success',
      );
    } catch (error) {
      console.error('Could not save bike profile:', error);
      showDialog(
        'Save failed',
        'Could not update your motorcycle profile.',
        'error',
      );
    } finally {
      setSaving(false);
    }
  };

  if (loading) {
    return (
      <View style={styles.loadingContainer}>
        <ActivityIndicator size="large" color={COLORS.seafoam} />
        <Text style={styles.loadingText}>Loading your garage...</Text>
      </View>
    );
  }

  return (
    <>
      <ScrollView
        style={styles.container}
        contentContainerStyle={styles.content}
        keyboardShouldPersistTaps="handled"
        showsVerticalScrollIndicator={false}
      >
        <View style={styles.header}>
          <Text style={styles.brand}>WAYVORA.</Text>
          <Text style={styles.headerLabel}>MY GARAGE</Text>
        </View>

        <View style={styles.headingSection}>
          <Text style={styles.eyebrow}>YOUR MACHINE</Text>
          <Text style={styles.heading}>Your garage.</Text>
          <Text style={styles.description}>
            One place for everything your motorcycle needs.
          </Text>
        </View>

        <View style={styles.bikeCard}>
          <View style={styles.bikeTop}>
            <Text style={styles.bikeLabel}>PRIMARY MOTORCYCLE</Text>
            <View style={styles.activeBadge}>
              <View style={styles.activeDot} />
              <Text style={styles.activeText}>MY BIKE</Text>
            </View>
          </View>

          <View style={styles.bikeVisual}>
            {profile?.photo_uri ? (
              <Image
                source={{ uri: profile.photo_uri }}
                style={styles.bikePhoto}
                resizeMode="cover"
              />
            ) : (
              <View style={styles.photoPlaceholder}>
                <Text style={styles.placeholderIcon}>🏍</Text>
                <Text style={styles.placeholderText}>YOUR MOTORCYCLE PHOTO</Text>
              </View>
            )}
          </View>

          <Text style={styles.bikeBrand}>HERO MOTORCORP</Text>
          <Text style={styles.bikeName}>
            {profile?.nickname || profile?.bike_name || 'Xtreme 125R'}
          </Text>
          <Text style={styles.bikeVariant}>
            {(profile?.variant ?? 'SINGLE-CHANNEL ABS').toUpperCase()}
          </Text>

          <View style={styles.bikeDivider} />

          <View style={styles.bikeDetails}>
            <View>
              <Text style={styles.detailLabel}>MAKE</Text>
              <Text style={styles.detailValue}>{profile?.brand ?? 'Hero'}</Text>
            </View>
            <View>
              <Text style={styles.detailLabel}>COLOUR</Text>
              <Text style={styles.detailValue}>{profile?.colour ?? 'Black'}</Text>
            </View>
            <View>
              <Text style={styles.detailLabel}>ENGINE</Text>
              <Text style={styles.detailValue}>
                {profile?.engine_cc ?? '124.7'} CC
              </Text>
            </View>
          </View>

          <Pressable
            style={styles.editButton}
            onPress={() => setEditing((previous) => !previous)}
          >
            <Text style={styles.editButtonText}>
              {editing ? 'CLOSE EDITOR' : 'EDIT MOTORCYCLE PROFILE'}
            </Text>
          </Pressable>
        </View>

        {editing && (
          <View style={styles.editorCard}>
            <Text style={styles.editorTitle}>Motorcycle profile</Text>
            <Text style={styles.editorDescription}>
              Keep your motorcycle details and documents organised.
            </Text>

            <Text style={styles.sectionLabel}>PROFILE PHOTO</Text>

            <Pressable
              style={styles.photoPicker}
              onPress={choosePhoto}
              disabled={selectingPhoto}
            >
              {selectingPhoto ? (
                <ActivityIndicator color={COLORS.seafoam} />
              ) : (
                <>
                  <Text style={styles.photoPickerIcon}>＋</Text>
                  <Text style={styles.photoPickerText}>
                    {form.photo_uri ? 'Change motorcycle photo' : 'Choose motorcycle photo'}
                  </Text>
                </>
              )}
            </Pressable>

            {form.photo_uri !== '' && (
              <Pressable onPress={removePhoto} style={styles.removePhotoButton}>
                <Text style={styles.removePhotoText}>Remove photo</Text>
              </Pressable>
            )}

            <Text style={styles.sectionLabel}>PERSONAL DETAILS</Text>

            <FormField
              label="NICKNAME"
              value={form.nickname}
              onChangeText={(v) => updateForm('nickname', v)}
              placeholder="e.g. Shadow"
            />

            <FormField
              label="REGISTRATION NUMBER"
              value={form.registration_number}
              onChangeText={(v) => updateForm('registration_number', v)}
              placeholder="e.g. MH14AB1234"
              autoCapitalize="characters"
            />

            <FormField
              label="RTO / REGISTERING AUTHORITY"
              value={form.rto}
              onChangeText={(v) => updateForm('rto', v)}
              placeholder="e.g. Pimpri-Chinchwad"
            />

            <Text style={styles.sectionLabel}>PURCHASE & USAGE</Text>

            <FormField
              label="PURCHASE DATE"
              value={form.purchase_date}
              onChangeText={(v) => updateForm('purchase_date', v)}
              placeholder="YYYY-MM-DD"
            />

            <FormField
              label="PURCHASE PRICE (₹)"
              value={form.purchase_price}
              onChangeText={(v) => updateForm('purchase_price', v)}
              placeholder="e.g. 105000"
              keyboardType="decimal-pad"
            />

            <FormField
              label="CURRENT ODOMETER (KM)"
              value={form.odometer_km}
              onChangeText={(v) => updateForm('odometer_km', v)}
              placeholder="e.g. 4500"
              keyboardType="decimal-pad"
            />

            <Text style={styles.sectionLabel}>TECHNICAL DETAILS</Text>

            <FormField
              label="ENGINE CAPACITY (CC)"
              value={form.engine_cc}
              onChangeText={(v) => updateForm('engine_cc', v)}
              placeholder="e.g. 124.7"
              keyboardType="decimal-pad"
            />

            <FormField
              label="FUEL TYPE"
              value={form.fuel_type}
              onChangeText={(v) => updateForm('fuel_type', v)}
              placeholder="e.g. Petrol"
            />

            <FormField
              label="TRANSMISSION"
              value={form.transmission}
              onChangeText={(v) => updateForm('transmission', v)}
              placeholder="e.g. Manual"
            />

            <Text style={styles.sectionLabel}>INSURANCE DETAILS</Text>

            <FormField
              label="INSURANCE PROVIDER"
              value={form.insurance_provider}
              onChangeText={(v) => updateForm('insurance_provider', v)}
              placeholder="Insurance company"
            />

            <FormField
              label="POLICY NUMBER"
              value={form.insurance_policy_number}
              onChangeText={(v) => updateForm('insurance_policy_number', v)}
              placeholder="Insurance policy number"
            />

            <FormField
              label="INSURANCE EXPIRY"
              value={form.insurance_expiry}
              onChangeText={(v) => updateForm('insurance_expiry', v)}
              placeholder="YYYY-MM-DD"
            />

            <Text style={styles.sectionLabel}>POLLUTION CERTIFICATE</Text>

            <FormField
              label="PUC CERTIFICATE NUMBER"
              value={form.puc_certificate_number}
              onChangeText={(v) => updateForm('puc_certificate_number', v)}
              placeholder="PUC certificate number"
            />

            <FormField
              label="PUC EXPIRY"
              value={form.puc_expiry}
              onChangeText={(v) => updateForm('puc_expiry', v)}
              placeholder="YYYY-MM-DD"
            />

            <Text style={styles.sectionLabel}>ADDITIONAL NOTES</Text>

            <TextInput
              style={[styles.input, styles.notesInput]}
              value={form.notes}
              onChangeText={(v) => updateForm('notes', v)}
              placeholder="Add any additional information..."
              placeholderTextColor={COLORS.muted}
              multiline
              textAlignVertical="top"
            />

            <View style={styles.editorActions}>
              <Pressable
                style={styles.cancelButton}
                onPress={handleCancel}
                disabled={saving}
              >
                <Text style={styles.cancelButtonText}>Cancel</Text>
              </Pressable>

              <Pressable
                style={[styles.saveButton, saving && styles.disabledButton]}
                onPress={handleSave}
                disabled={saving}
              >
                {saving ? (
                  <ActivityIndicator color={COLORS.background} />
                ) : (
                  <Text style={styles.saveButtonText}>Save changes</Text>
                )}
              </Pressable>
            </View>
          </View>
        )}

        <View style={styles.sectionHeader}>
          <Text style={styles.sectionTitle}>Bike overview</Text>
          <Text style={styles.sectionCaption}>YOUR MOTORCYCLE</Text>
        </View>

        <View style={styles.overviewGrid}>
          <View style={styles.overviewCard}>
            <Text style={styles.overviewIcon}>◉</Text>
            <Text style={styles.overviewLabel}>ODOMETER</Text>
            <Text style={styles.overviewValue}>
              {Number(profile?.odometer_km ?? 0).toLocaleString('en-IN')}
            </Text>
            <Text style={styles.overviewHint}>Kilometres</Text>
          </View>

          <View style={styles.overviewCard}>
            <Text style={styles.overviewIcon}>⚙</Text>
            <Text style={styles.overviewLabel}>PURCHASE DATE</Text>
            <Text style={styles.overviewValueSmall}>
              {profile?.purchase_date || '--'}
            </Text>
            <Text style={styles.overviewHint}>Ownership record</Text>
          </View>
        </View>

        <View style={styles.sectionHeader}>
          <Text style={styles.sectionTitle}>Bike information</Text>
        </View>

        <View style={styles.infoCard}>
          <InfoRow label="Registration" value={profile?.registration_number || 'Not added'} />
          <InfoRow label="RTO" value={profile?.rto || 'Not added'} />
          <InfoRow label="Purchase price" value={profile?.purchase_price != null ? `₹${Number(profile.purchase_price).toLocaleString('en-IN')}` : 'Not added'} />
          <InfoRow label="Fuel type" value={profile?.fuel_type || 'Not added'} />
          <InfoRow label="Transmission" value={profile?.transmission || 'Not added'} />
          <InfoRow label="Insurance provider" value={profile?.insurance_provider || 'Not added'} />
          <InfoRow label="Insurance expiry" value={profile?.insurance_expiry || 'Not added'} />
          <InfoRow label="PUC certificate" value={profile?.puc_certificate_number || 'Not added'} />
          <InfoRow label="PUC expiry" value={profile?.puc_expiry || 'Not added'} />
        </View>

        <View style={styles.sectionHeader}>
          <Text style={styles.sectionTitle}>Garage tools</Text>
        </View>

        <FeatureRow
          icon="◉"
          title="Fuel & mileage"
          description="Fuel entries, expenses and estimated mileage trends."
          status="OPEN →"
          onPress={() => router.push('/fuel')}
        />
        <FeatureRow
          icon="⚙"
          title="Service & maintenance"
          description="Service history and maintenance reminders."
          status={maintenanceBadge}
          onPress={() => router.push('/maintenance')}
        />
        <FeatureRow
          icon="▤"
          title="Documents & insurance"
          description="Organise your important motorcycle documents."
          status={`${documentsBadge} →`}
          onPress={() => router.push('/documents')}
        />

        <Text style={styles.footer}>BUILT FOR EVERY RIDE · WAYVORA</Text>
      </ScrollView>

      <WayvoraDialog
        visible={dialog.visible}
        title={dialog.title}
        message={dialog.message}
        variant={dialog.variant}
        actions={dialog.actions}
        onClose={closeDialog}
      />
    </>
  );
}

function FormField({
  label,
  value,
  onChangeText,
  placeholder,
  keyboardType,
  autoCapitalize,
}: {
  label: string;
  value: string;
  onChangeText: (value: string) => void;
  placeholder: string;
  keyboardType?: 'default' | 'decimal-pad' | 'numeric';
  autoCapitalize?: 'none' | 'sentences' | 'words' | 'characters';
}) {
  return (
    <>
      <Text style={styles.inputLabel}>{label}</Text>
      <TextInput
        style={styles.input}
        value={value}
        onChangeText={onChangeText}
        placeholder={placeholder}
        placeholderTextColor={COLORS.muted}
        keyboardType={keyboardType ?? 'default'}
        autoCapitalize={autoCapitalize ?? 'sentences'}
      />
    </>
  );
}

function InfoRow({ label, value }: { label: string; value: string }) {
  return (
    <View style={styles.infoRow}>
      <Text style={styles.infoLabel}>{label}</Text>
      <Text style={styles.infoValue}>{value}</Text>
    </View>
  );
}

function FeatureRow({
  icon,
  title,
  description,
  status = 'SOON',
  onPress,
}: {
  icon: string;
  title: string;
  description: string;
  status?: string;
  onPress?: () => void;
}) {
  if (onPress) {
    return (
      <Pressable
        onPress={onPress}
        style={({ pressed }) => [
          styles.featureCard,
          pressed && { opacity: 0.78 },
        ]}
      >
        <View style={styles.featureIcon}>
          <Text style={styles.featureIconText}>{icon}</Text>
        </View>
        <View style={styles.featureContent}>
          <Text style={styles.featureTitle}>{title}</Text>
          <Text style={styles.featureDescription}>{description}</Text>
        </View>
        <Text style={styles.featureStatus}>{status}</Text>
      </Pressable>
    );
  }

  return (
    <View style={styles.featureCard}>
      <View style={styles.featureIcon}>
        <Text style={styles.featureIconText}>{icon}</Text>
      </View>
      <View style={styles.featureContent}>
        <Text style={styles.featureTitle}>{title}</Text>
        <Text style={styles.featureDescription}>{description}</Text>
      </View>
      <Text style={styles.featureStatus}>{status}</Text>
    </View>
  );
}

const styles = StyleSheet.create({
  container: { flex: 1, backgroundColor: COLORS.background },
  content: { paddingHorizontal: 22, paddingTop: 22, paddingBottom: 35 },
  loadingContainer: {
    flex: 1,
    backgroundColor: COLORS.background,
    justifyContent: 'center',
    alignItems: 'center',
  },
  loadingText: { color: COLORS.muted, marginTop: 12, fontSize: 12 },
  header: {
    flexDirection: 'row',
    justifyContent: 'space-between',
    alignItems: 'center',
    marginBottom: 38,
  },
  brand: { color: COLORS.cream, fontSize: 19, fontWeight: '800', letterSpacing: 2 },
  headerLabel: { color: COLORS.muted, fontSize: 10, fontWeight: '700', letterSpacing: 1.5 },
  headingSection: { marginBottom: 25 },
  eyebrow: { color: COLORS.seafoam, fontSize: 10, fontWeight: '800', letterSpacing: 1.8 },
  heading: { color: COLORS.cream, fontSize: 34, fontWeight: '800', marginTop: 10 },
  description: { color: COLORS.muted, fontSize: 13, lineHeight: 21, marginTop: 9 },
  bikeCard: {
    backgroundColor: COLORS.card,
    borderRadius: 21,
    padding: 20,
    borderWidth: 1,
    borderColor: COLORS.border,
  },
  bikeTop: { flexDirection: 'row', justifyContent: 'space-between', alignItems: 'center' },
  bikeLabel: { color: COLORS.seafoam, fontSize: 9, fontWeight: '800', letterSpacing: 1.3 },
  activeBadge: {
    flexDirection: 'row',
    alignItems: 'center',
    backgroundColor: COLORS.cardLight,
    borderRadius: 20,
    paddingHorizontal: 10,
    paddingVertical: 7,
    gap: 6,
  },
  activeDot: { width: 6, height: 6, borderRadius: 3, backgroundColor: COLORS.seafoam },
  activeText: { color: COLORS.seafoam, fontSize: 8, fontWeight: '800', letterSpacing: 1 },
  bikeVisual: {
    height: 180,
    backgroundColor: COLORS.cardLight,
    borderRadius: 15,
    marginTop: 18,
    marginBottom: 20,
    overflow: 'hidden',
    alignItems: 'center',
    justifyContent: 'center',
  },
  bikePhoto: { width: '100%', height: '100%' },
  photoPlaceholder: { alignItems: 'center', justifyContent: 'center' },
  placeholderIcon: { fontSize: 48 },
  placeholderText: { color: COLORS.muted, fontSize: 8, fontWeight: '800', letterSpacing: 1.5, marginTop: 10 },
  bikeBrand: { color: COLORS.seafoam, fontSize: 10, fontWeight: '800', letterSpacing: 2 },
  bikeName: { color: COLORS.cream, fontSize: 28, fontWeight: '800', marginTop: 5 },
  bikeVariant: { color: COLORS.muted, fontSize: 9, fontWeight: '700', letterSpacing: 1.2, marginTop: 7 },
  bikeDivider: { height: 1, backgroundColor: COLORS.border, marginVertical: 19 },
  bikeDetails: { flexDirection: 'row', justifyContent: 'space-between' },
  detailLabel: { color: COLORS.muted, fontSize: 8, fontWeight: '700', letterSpacing: 1 },
  detailValue: { color: COLORS.cream, fontSize: 12, fontWeight: '700', marginTop: 7 },
  editButton: {
    backgroundColor: COLORS.cardLight,
    borderRadius: 10,
    paddingVertical: 14,
    alignItems: 'center',
    marginTop: 22,
    borderWidth: 1,
    borderColor: COLORS.border,
  },
  editButtonText: { color: COLORS.seafoam, fontSize: 10, fontWeight: '800', letterSpacing: 1 },
  editorCard: {
    backgroundColor: COLORS.card,
    borderRadius: 18,
    borderWidth: 1,
    borderColor: COLORS.border,
    padding: 18,
    marginTop: 18,
  },
  editorTitle: { color: COLORS.cream, fontSize: 19, fontWeight: '800' },
  editorDescription: { color: COLORS.muted, fontSize: 11, marginTop: 6, marginBottom: 12 },
  sectionLabel: {
    color: COLORS.peach,
    fontSize: 9,
    fontWeight: '800',
    letterSpacing: 1.2,
    marginTop: 24,
    marginBottom: 5,
  },
  photoPicker: {
    height: 52,
    backgroundColor: COLORS.cardLight,
    borderRadius: 10,
    borderWidth: 1,
    borderColor: COLORS.border,
    flexDirection: 'row',
    justifyContent: 'center',
    alignItems: 'center',
    gap: 9,
    marginTop: 8,
  },
  photoPickerIcon: { color: COLORS.seafoam, fontSize: 22 },
  photoPickerText: { color: COLORS.cream, fontSize: 12, fontWeight: '700' },
  removePhotoButton: { alignSelf: 'flex-end', paddingVertical: 9 },
  removePhotoText: { color: COLORS.danger, fontSize: 11, fontWeight: '700' },
  inputLabel: { color: COLORS.seafoam, fontSize: 9, fontWeight: '800', letterSpacing: 1, marginBottom: 8, marginTop: 15 },
  input: {
    backgroundColor: COLORS.cardLight,
    color: COLORS.cream,
    borderWidth: 1,
    borderColor: COLORS.border,
    borderRadius: 10,
    paddingHorizontal: 13,
    paddingVertical: 12,
    fontSize: 13,
  },
  notesInput: { minHeight: 100, marginTop: 10 },
  editorActions: { flexDirection: 'row', gap: 10, marginTop: 24 },
  cancelButton: { flex: 1, borderRadius: 10, borderWidth: 1, borderColor: COLORS.border, paddingVertical: 13, alignItems: 'center' },
  cancelButtonText: { color: COLORS.muted, fontSize: 12, fontWeight: '700' },
  saveButton: { flex: 1.5, backgroundColor: COLORS.seafoam, borderRadius: 10, paddingVertical: 13, alignItems: 'center', justifyContent: 'center' },
  saveButtonText: { color: COLORS.background, fontSize: 12, fontWeight: '800' },
  disabledButton: { opacity: 0.6 },
  sectionHeader: { marginTop: 31, marginBottom: 15 },
  sectionTitle: { color: COLORS.cream, fontSize: 19, fontWeight: '800' },
  sectionCaption: { color: COLORS.muted, fontSize: 9, fontWeight: '700', letterSpacing: 1.2, marginTop: 6 },
  overviewGrid: { flexDirection: 'row', gap: 12 },
  overviewCard: { flex: 1, backgroundColor: COLORS.card, borderWidth: 1, borderColor: COLORS.border, borderRadius: 16, padding: 16 },
  overviewIcon: { color: COLORS.seafoam, fontSize: 21 },
  overviewLabel: { color: COLORS.muted, fontSize: 8, fontWeight: '800', letterSpacing: 1, marginTop: 13 },
  overviewValue: { color: COLORS.cream, fontSize: 25, fontWeight: '800', marginTop: 8 },
  overviewValueSmall: { color: COLORS.cream, fontSize: 14, fontWeight: '800', marginTop: 13 },
  overviewHint: { color: COLORS.muted, fontSize: 10, marginTop: 4 },
  infoCard: { backgroundColor: COLORS.card, borderRadius: 15, borderWidth: 1, borderColor: COLORS.border, paddingHorizontal: 15 },
  infoRow: { flexDirection: 'row', justifyContent: 'space-between', alignItems: 'center', paddingVertical: 16, borderBottomWidth: 1, borderBottomColor: COLORS.border },
  infoLabel: { color: COLORS.muted, fontSize: 11 },
  infoValue: { color: COLORS.cream, fontSize: 11, fontWeight: '700', maxWidth: '55%', textAlign: 'right' },
  featureCard: { flexDirection: 'row', alignItems: 'center', backgroundColor: COLORS.card, borderWidth: 1, borderColor: COLORS.border, borderRadius: 15, padding: 14, marginBottom: 11 },
  featureIcon: { width: 40, height: 40, borderRadius: 12, backgroundColor: COLORS.cardLight, alignItems: 'center', justifyContent: 'center' },
  featureIconText: { color: COLORS.seafoam, fontSize: 21 },
  featureContent: { flex: 1, marginLeft: 12 },
  featureTitle: { color: COLORS.cream, fontSize: 12, fontWeight: '700' },
  featureDescription: { color: COLORS.muted, fontSize: 10, lineHeight: 15, marginTop: 5 },
  featureStatus: { color: COLORS.peach, fontSize: 8, fontWeight: '800', letterSpacing: 0.5, marginLeft: 5 },
  footer: { color: COLORS.muted, fontSize: 9, fontWeight: '600', letterSpacing: 1.5, textAlign: 'center', marginTop: 32 },
});
