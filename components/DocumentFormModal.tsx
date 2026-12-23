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

import { DOCUMENT_CATEGORIES } from '../constants/documents';
import {
  type SimpleDocumentParsed,
  validateSimpleDocumentDraft,
  type VehicleDocumentData,
} from '../services/documentCalculations';
import {
  pickDocumentFromGallery,
  pickPdfOrImageDocument,
  type PickedDocumentAsset,
} from '../services/documentStorage';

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

type DocumentFormModalProps = {
  visible: boolean;
  editingDocument: VehicleDocumentData | null;
  onClose: () => void;
  onSubmit: (params: {
    metadata: SimpleDocumentParsed;
    newAttachment: PickedDocumentAsset | null;
    editingDocument: VehicleDocumentData | null;
  }) => Promise<void>;
};

export default function DocumentFormModal({
  visible,
  editingDocument,
  onClose,
  onSubmit,
}: DocumentFormModalProps) {
  const [category, setCategory] = useState<string>('Bike Insurance');
  const [customCategory, setCustomCategory] = useState('');
  const [title, setTitle] = useState('');
  const [newAttachment, setNewAttachment] =
    useState<PickedDocumentAsset | null>(null);
  const [picking, setPicking] = useState(false);
  const [errors, setErrors] = useState<string[]>([]);
  const [saving, setSaving] = useState(false);
  const savingRef = useRef(false);

  useEffect(() => {
    if (!visible) return;

    if (editingDocument) {
      const isPredefined = (DOCUMENT_CATEGORIES as readonly string[]).includes(
        editingDocument.category
      );
      setCategory(isPredefined ? editingDocument.category : 'Other');
      setCustomCategory(isPredefined ? '' : editingDocument.category);
      setTitle(editingDocument.title);
    } else {
      setCategory('Bike Insurance');
      setCustomCategory('');
      setTitle('');
    }
    setNewAttachment(null);
    setErrors([]);
  }, [visible, editingDocument]);

  const handleClose = () => {
    if (savingRef.current || picking) return;
    onClose();
  };

  const clearErrors = () => {
    if (errors.length > 0) setErrors([]);
  };

  const handlePickFile = async () => {
    if (picking || savingRef.current) return;
    setPicking(true);
    clearErrors();
    try {
      const asset = await pickPdfOrImageDocument();
      if (asset) {
        setNewAttachment(asset);
        if (!title.trim()) {
          const derived = asset.name
            .replace(/\.[^.]+$/, '')
            .replace(/[_-]+/g, ' ')
            .trim();
          if (derived) setTitle(derived);
        }
      }
    } catch (error) {
      console.error('Could not pick document file:', error);
      setErrors(['Could not open the file picker on this device.']);
    } finally {
      setPicking(false);
    }
  };

  const handlePickPhoto = async () => {
    if (picking || savingRef.current) return;
    setPicking(true);
    clearErrors();
    try {
      const res = await pickDocumentFromGallery();
      if (res.permissionDenied) {
        setErrors(['Allow photo library access to choose an image.']);
        return;
      }
      if (res.asset) {
        setNewAttachment(res.asset);
      }
    } catch (error) {
      console.error('Could not pick photo:', error);
      setErrors(['Could not open your photo library.']);
    } finally {
      setPicking(false);
    }
  };

  const handleSave = async () => {
    if (savingRef.current) return;

    const hasFile = Boolean(newAttachment || editingDocument?.file_uri);
    const validation = validateSimpleDocumentDraft({
      category,
      customCategory,
      title,
      hasFile,
    });

    if (!validation.valid || !validation.parsed) {
      setErrors(validation.errors);
      return;
    }

    savingRef.current = true;
    setSaving(true);
    setErrors([]);

    try {
      await onSubmit({
        metadata: validation.parsed,
        newAttachment,
        editingDocument,
      });
    } catch (error) {
      console.error('Could not save document:', error);
      setErrors([
        error instanceof Error
          ? error.message
          : 'Failed to save document. Please try again.',
      ]);
    } finally {
      savingRef.current = false;
      setSaving(false);
    }
  };

  const activeFileName =
    newAttachment?.name ?? editingDocument?.file_name ?? null;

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
            <View>
              <Text style={styles.modalEyebrow}>
                {editingDocument ? 'EDIT DOCUMENT' : 'ADD DOCUMENT'}
              </Text>
              <Text style={styles.modalTitle}>
                {editingDocument ? 'Update document' : 'Save a document'}
              </Text>
            </View>
            <Pressable onPress={handleClose} disabled={saving || picking}>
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
              {DOCUMENT_CATEGORIES.map((cat) => {
                const selected = category === cat;
                return (
                  <Pressable
                    key={cat}
                    onPress={() => {
                      setCategory(cat);
                      clearErrors();
                    }}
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
                      {cat}
                    </Text>
                  </Pressable>
                );
              })}
            </ScrollView>

            {category === 'Other' ? (
              <>
                <Text style={styles.inputLabel}>CUSTOM CATEGORY (OPT.)</Text>
                <TextInput
                  style={styles.input}
                  value={customCategory}
                  onChangeText={(v) => {
                    setCustomCategory(v);
                    clearErrors();
                  }}
                  placeholder="e.g. Warranty Card"
                  placeholderTextColor={COLORS.muted}
                />
              </>
            ) : null}

            <Text style={styles.inputLabel}>DOCUMENT NAME</Text>
            <TextInput
              style={styles.input}
              value={title}
              onChangeText={(v) => {
                setTitle(v);
                clearErrors();
              }}
              placeholder="e.g. Xtreme 125R Insurance"
              placeholderTextColor={COLORS.muted}
            />

            <Text style={styles.inputLabel}>PDF OR IMAGE FILE</Text>
            <View style={styles.attachmentBox}>
              <Text style={styles.attachmentName} numberOfLines={2}>
                {activeFileName ?? 'No file selected yet'}
              </Text>
              <View style={styles.pickerRow}>
                <Pressable
                  onPress={handlePickFile}
                  disabled={picking || saving}
                  style={styles.pickerBtn}
                >
                  {picking ? (
                    <ActivityIndicator size="small" color={COLORS.accent} />
                  ) : (
                    <Text style={styles.pickerBtnText}>
                      {activeFileName ? 'Replace PDF / File' : 'Upload PDF / File'}
                    </Text>
                  )}
                </Pressable>
                <Pressable
                  onPress={handlePickPhoto}
                  disabled={picking || saving}
                  style={styles.pickerBtn}
                >
                  <Text style={styles.pickerBtnText}>Choose Photo</Text>
                </Pressable>
              </View>
            </View>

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
                disabled={saving || picking}
                style={styles.cancelButton}
              >
                <Text style={styles.cancelButtonText}>Cancel</Text>
              </Pressable>
              <Pressable
                onPress={handleSave}
                disabled={saving || picking}
                style={[
                  styles.saveButton,
                  (saving || picking) && styles.disabledButton,
                ]}
              >
                {saving ? (
                  <ActivityIndicator color={COLORS.background} />
                ) : (
                  <Text style={styles.saveButtonText}>Save</Text>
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
    maxHeight: '85%',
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
  modalContent: { paddingHorizontal: 20, paddingTop: 10, paddingBottom: 32 },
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
  inputLabel: {
    color: COLORS.accent,
    fontSize: 9,
    fontWeight: '800',
    letterSpacing: 1,
    marginTop: 18,
    marginBottom: 8,
  },
  input: {
    backgroundColor: COLORS.cardLight,
    color: COLORS.text,
    borderWidth: 1,
    borderColor: COLORS.border,
    borderRadius: 10,
    paddingHorizontal: 13,
    paddingVertical: 12,
    fontSize: 13,
  },
  attachmentBox: {
    backgroundColor: COLORS.cardLight,
    borderWidth: 1,
    borderColor: COLORS.border,
    borderRadius: 12,
    padding: 13,
  },
  attachmentName: {
    color: COLORS.text,
    fontSize: 12,
    fontWeight: '700',
  },
  pickerRow: {
    flexDirection: 'row',
    gap: 8,
    marginTop: 12,
  },
  pickerBtn: {
    flex: 1,
    backgroundColor: COLORS.card,
    borderWidth: 1,
    borderColor: COLORS.border,
    borderRadius: 9,
    paddingVertical: 11,
    alignItems: 'center',
    justifyContent: 'center',
  },
  pickerBtnText: {
    color: COLORS.accent,
    fontSize: 11,
    fontWeight: '800',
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
