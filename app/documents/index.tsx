import { useCallback, useState } from 'react';
import {
  ActivityIndicator,
  Image,
  Modal,
  Pressable,
  ScrollView,
  StatusBar,
  StyleSheet,
  Text,
  View,
} from 'react-native';
import { useFocusEffect, useRouter } from 'expo-router';
import { MaterialCommunityIcons } from '@expo/vector-icons';

import DocumentFormModal from '../../components/DocumentFormModal';
import WayvoraDialog, {
  type WayvoraDialogAction,
} from '../../components/WayvoraDialog';
import {
  isImageMimeType,
  isPdfMimeType,
  type SimpleDocumentParsed,
  type VehicleDocumentData,
} from '../../services/documentCalculations';
import {
  copyDocumentToPersistentStorage,
  deleteStoredDocumentFile,
  inspectStoredDocumentFile,
  normalizeLocalFileUri,
  openStoredDocument,
  pickPdfOrImageDocument,
  type PickedDocumentAsset,
} from '../../services/documentStorage';
import {
  createVehicleDocument,
  deleteVehicleDocument,
  getAllVehicleDocuments,
  updateVehicleDocument,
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

export default function DocumentsWalletScreen() {
  const router = useRouter();

  const [documents, setDocuments] = useState<VehicleDocumentData[]>([]);
  const [failedImages, setFailedImages] = useState<Record<number, boolean>>({});
  const [loadingImages, setLoadingImages] = useState<Record<number, boolean>>({});
  const [loading, setLoading] = useState(true);
  const [loadError, setLoadError] = useState('');

  // Add / edit modal
  const [formVisible, setFormVisible] = useState(false);
  const [editingDoc, setEditingDoc] = useState<VehicleDocumentData | null>(null);

  // Compact overflow menu
  const [menuDoc, setMenuDoc] = useState<VehicleDocumentData | null>(null);
  const [replacingId, setReplacingId] = useState<number | null>(null);

  // Full-screen image viewer modal (immediate access, no intermediate screen)
  const [viewerDoc, setViewerDoc] = useState<VehicleDocumentData | null>(null);
  const [viewerImageFailed, setViewerImageFailed] = useState(false);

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

  const loadDocuments = useCallback(async () => {
    try {
      setLoadError('');
      const rows = await getAllVehicleDocuments();
      setDocuments(rows);
      setFailedImages({});
      setLoadingImages({});
    } catch (error) {
      console.error('Could not load documents:', error);
      setLoadError('Unable to load your saved documents.');
    } finally {
      setLoading(false);
    }
  }, []);

  useFocusEffect(
    useCallback(() => {
      loadDocuments();
    }, [loadDocuments])
  );

  const handleReplaceFile = async (doc: VehicleDocumentData) => {
    setMenuDoc(null);
    if (replacingId !== null) return;
    setReplacingId(doc.id);

    let copied: {
      fileUri: string;
      fileName: string;
      mimeType: string;
    } | null = null;

    try {
      const asset = await pickPdfOrImageDocument();
      if (!asset) return;

      copied = await copyDocumentToPersistentStorage(asset);

      // Preserve all existing DB columns without destructive migrations.
      await updateVehicleDocument(doc.id, {
        category: doc.category,
        title: doc.title,
        document_number: doc.document_number,
        issue_date: doc.issue_date,
        expiry_date: doc.expiry_date,
        issuing_authority: doc.issuing_authority,
        notes: doc.notes,
        file_uri: copied.fileUri,
        file_name: copied.fileName,
        mime_type: copied.mimeType,
      });

      // Delete old file ONLY AFTER database update succeeds.
      if (doc.file_uri && doc.file_uri !== copied.fileUri) {
        deleteStoredDocumentFile(doc.file_uri);
      }

      await loadDocuments();
    } catch (error) {
      if (copied) {
        deleteStoredDocumentFile(copied.fileUri);
      }
      console.error('Could not replace attachment:', error);
      showDialog(
        'Replace failed',
        'Could not replace this file. Your previous document was kept unchanged.',
        'error'
      );
    } finally {
      setReplacingId(null);
    }
  };

  const handleOpenDocument = async (doc: VehicleDocumentData) => {
    if (!doc.file_uri) {
      showDialog(
        'No file attached',
        'Attach a PDF or image to open this document.',
        'default',
        [
          { label: 'Cancel', onPress: closeDialog },
          {
            label: 'Attach File',
            onPress: () => {
              closeDialog();
              handleReplaceFile(doc);
            },
          },
        ]
      );
      return;
    }

    const inspection = inspectStoredDocumentFile(doc.file_uri);
    if (!inspection.exists || !inspection.uri) {
      showDialog(
        'File unavailable',
        inspection.isEmpty
          ? 'The saved file appears empty (0 bytes). Replace the attachment to restore it.'
          : 'The saved file is missing or inaccessible. Replace the attachment to restore it.',
        'error',
        [
          { label: 'Cancel', onPress: closeDialog },
          {
            label: 'Replace File',
            onPress: () => {
              closeDialog();
              handleReplaceFile(doc);
            },
          },
        ]
      );
      return;
    }

    if (isImageMimeType(doc.mime_type, doc.file_name)) {
      setViewerImageFailed(false);
      setViewerDoc({ ...doc, file_uri: inspection.uri });
      return;
    }

    const result = await openStoredDocument(
      inspection.uri,
      doc.title,
      doc.mime_type
    );
    if (!result.ok) {
      showDialog('Cannot open document', result.error, 'error');
    }
  };

  const handleSaveForm = async (params: {
    metadata: SimpleDocumentParsed;
    newAttachment: PickedDocumentAsset | null;
    editingDocument: VehicleDocumentData | null;
  }) => {
    const { metadata, newAttachment, editingDocument: target } = params;

    let copied: {
      fileUri: string;
      fileName: string;
      mimeType: string;
    } | null = null;

    if (newAttachment) {
      copied = await copyDocumentToPersistentStorage(newAttachment);
    }

    try {
      if (target) {
        // Preserve untouched legacy columns in SQLite.
        await updateVehicleDocument(target.id, {
          category: metadata.category,
          title: metadata.title,
          document_number: target.document_number,
          issue_date: target.issue_date,
          expiry_date: target.expiry_date,
          issuing_authority: target.issuing_authority,
          notes: target.notes,
          file_uri: copied ? copied.fileUri : target.file_uri,
          file_name: copied ? copied.fileName : target.file_name,
          mime_type: copied ? copied.mimeType : target.mime_type,
        });

        // Only remove old file AFTER DB update succeeds.
        if (copied && target.file_uri && target.file_uri !== copied.fileUri) {
          deleteStoredDocumentFile(target.file_uri);
        }
      } else {
        await createVehicleDocument({
          category: metadata.category,
          title: metadata.title,
          file_uri: copied?.fileUri ?? null,
          file_name: copied?.fileName ?? null,
          mime_type: copied?.mimeType ?? null,
        });
      }
    } catch (dbError) {
      if (copied) {
        deleteStoredDocumentFile(copied.fileUri);
      }
      throw dbError;
    }

    setFormVisible(false);
    setEditingDoc(null);
    await loadDocuments();
  };

  const confirmDelete = (doc: VehicleDocumentData) => {
    setMenuDoc(null);
    showDialog(
      'Delete document?',
      `Remove "${doc.title}" and its saved file from Wayvora?`,
      'danger',
      [
        { label: 'Cancel', onPress: closeDialog },
        {
          label: 'Delete',
          destructive: true,
          onPress: async () => {
            closeDialog();
            const oldUri = doc.file_uri;
            try {
              // Delete database row FIRST before removing stored file.
              await deleteVehicleDocument(doc.id);
              if (oldUri) {
                deleteStoredDocumentFile(oldUri);
              }
              await loadDocuments();
            } catch (error) {
              console.error('Could not delete document:', error);
              showDialog(
                'Delete failed',
                'Could not delete this document. Your file was kept safe.',
                'error'
              );
            }
          },
        },
      ]
    );
  };

  const renderDocumentCard = (doc: VehicleDocumentData) => {
    const inspection = inspectStoredDocumentFile(doc.file_uri);
    const displayUri = inspection.uri ?? normalizeLocalFileUri(doc.file_uri);
    const isImage = isImageMimeType(doc.mime_type, doc.file_name);
    const isPdf = isPdfMimeType(doc.mime_type, doc.file_name);
    const imageFailed = Boolean(failedImages[doc.id]);
    const imageLoading = Boolean(loadingImages[doc.id]);
    const showThumbnail =
      Boolean(displayUri) && inspection.exists && isImage && !imageFailed;
    const isMissing = Boolean(doc.file_uri) && !inspection.exists;
    const isBusy = replacingId === doc.id;

    return (
      <Pressable
        key={doc.id}
        onPress={() => handleOpenDocument(doc)}
        style={({ pressed }) => [styles.docCard, pressed && styles.pressed]}
      >
        <View style={styles.coverContainer}>
          {showThumbnail ? (
            <>
              <Image
                source={{ uri: displayUri as string }}
                style={styles.coverImage}
                resizeMode="contain"
                onLoadStart={() =>
                  setLoadingImages((prev) => ({ ...prev, [doc.id]: true }))
                }
                onLoadEnd={() =>
                  setLoadingImages((prev) => ({ ...prev, [doc.id]: false }))
                }
                onError={(event) => {
                  console.warn(
                    '[Documents] Thumbnail failed to load:',
                    displayUri,
                    event.nativeEvent?.error
                  );
                  setLoadingImages((prev) => ({ ...prev, [doc.id]: false }));
                  setFailedImages((prev) => ({ ...prev, [doc.id]: true }));
                }}
              />
              {imageLoading ? (
                <View style={styles.loadingOverlay}>
                  <ActivityIndicator size="small" color={COLORS.accent} />
                </View>
              ) : null}
            </>
          ) : isMissing ? (
            <View style={styles.coverFallback}>
              <MaterialCommunityIcons
                name="file-alert-outline"
                size={36}
                color={COLORS.danger}
              />
              <Text style={styles.missingLabel}>
                {inspection.isEmpty ? 'EMPTY FILE' : 'FILE UNAVAILABLE'}
              </Text>
              <Text style={styles.fallbackDocName} numberOfLines={2}>
                {doc.title}
              </Text>
            </View>
          ) : isImage && imageFailed ? (
            <View style={styles.coverFallback}>
              <MaterialCommunityIcons
                name="image-off-outline"
                size={36}
                color={COLORS.muted}
              />
              <Text style={styles.fallbackTag}>PREVIEW UNAVAILABLE</Text>
              <Text style={styles.fallbackDocName} numberOfLines={2}>
                {doc.title}
              </Text>
              <Text style={styles.fallbackHint}>Tap to open image</Text>
            </View>
          ) : isPdf ? (
            <View style={styles.pdfCover}>
              <MaterialCommunityIcons
                name="file-pdf-box"
                size={44}
                color={COLORS.accent}
              />
              <Text style={styles.pdfTag}>PDF DOCUMENT</Text>
              <Text style={styles.pdfCoverTitle} numberOfLines={2}>
                {doc.title}
              </Text>
            </View>
          ) : (
            <View style={styles.coverFallback}>
              <MaterialCommunityIcons
                name="file-document-outline"
                size={38}
                color={COLORS.accent}
              />
              <Text style={styles.fallbackDocName} numberOfLines={2}>
                {doc.title}
              </Text>
            </View>
          )}

          {isBusy ? (
            <View style={styles.busyOverlay}>
              <ActivityIndicator size="small" color={COLORS.accent} />
            </View>
          ) : null}

          <Pressable
            onPress={(e) => {
              e.stopPropagation();
              setMenuDoc(doc);
            }}
            hitSlop={10}
            style={styles.overflowButton}
          >
            <MaterialCommunityIcons
              name="dots-vertical"
              size={18}
              color={COLORS.text}
            />
          </Pressable>
        </View>

        <View style={styles.cardFooter}>
          <Text style={styles.docTitle} numberOfLines={1}>
            {doc.title}
          </Text>
          <Text style={styles.docCategory} numberOfLines={1}>
            {doc.category}
          </Text>
        </View>
      </Pressable>
    );
  };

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
            style={({ pressed }) => [styles.backBtn, pressed && styles.pressed]}
          >
            <Text style={styles.backBtnText}>← Back</Text>
          </Pressable>

          <Text style={styles.countText}>
            {documents.length}{' '}
            {documents.length === 1 ? 'DOCUMENT' : 'DOCUMENTS'}
          </Text>
        </View>

        <View style={styles.headingBlock}>
          <Text style={styles.eyebrow}>DIGITAL WALLET</Text>
          <Text style={styles.heading}>Documents</Text>
          <Text style={styles.description}>
            Tap any document cover to open it immediately.
          </Text>
        </View>

        <Pressable
          onPress={() => {
            setEditingDoc(null);
            setFormVisible(true);
          }}
          style={({ pressed }) => [
            styles.primaryButton,
            pressed && styles.pressed,
          ]}
        >
          <Text style={styles.primaryButtonText}>+ Add Document</Text>
        </Pressable>

        {loadError ? (
          <View style={styles.errorBanner}>
            <Text style={styles.errorText}>{loadError}</Text>
            <Pressable onPress={loadDocuments}>
              <Text style={styles.retryText}>Retry</Text>
            </Pressable>
          </View>
        ) : null}

        {loading ? (
          <View style={styles.loadingCard}>
            <ActivityIndicator size="large" color={COLORS.accent} />
            <Text style={styles.loadingText}>Loading wallet...</Text>
          </View>
        ) : documents.length === 0 ? (
          <View style={styles.emptyCard}>
            <MaterialCommunityIcons
              name="wallet-outline"
              size={38}
              color={COLORS.accent}
            />
            <Text style={styles.emptyTitle}>Your wallet is empty</Text>
            <Text style={styles.emptyBody}>
              Add your RC, insurance, PUC, or licence as a PDF or photo for
              instant offline access.
            </Text>
          </View>
        ) : (
          <View style={styles.cardsGrid}>
            {documents.map(renderDocumentCard)}
          </View>
        )}

        <Text style={styles.footer}>WAYVORA · OFFLINE DOCUMENT WALLET</Text>
      </ScrollView>

      <DocumentFormModal
        visible={formVisible}
        editingDocument={editingDoc}
        onClose={() => {
          setFormVisible(false);
          setEditingDoc(null);
        }}
        onSubmit={handleSaveForm}
      />

      <Modal
        visible={menuDoc !== null}
        transparent
        animationType="fade"
        statusBarTranslucent
        onRequestClose={() => setMenuDoc(null)}
      >
        <Pressable
          style={styles.menuBackdrop}
          onPress={() => setMenuDoc(null)}
        >
          <Pressable style={styles.menuSheet} onPress={() => {}}>
            <Text style={styles.menuTitle} numberOfLines={1}>
              {menuDoc?.title}
            </Text>
            <Text style={styles.menuCategory} numberOfLines={1}>
              {menuDoc?.category}
            </Text>

            <View style={styles.menuDivider} />

            <Pressable
              style={styles.menuItem}
              onPress={() => {
                const target = menuDoc;
                setMenuDoc(null);
                if (target) {
                  setEditingDoc(target);
                  setFormVisible(true);
                }
              }}
            >
              <Text style={styles.menuItemText}>Rename / Edit category</Text>
            </Pressable>

            <Pressable
              style={styles.menuItem}
              onPress={() => {
                if (menuDoc) handleReplaceFile(menuDoc);
              }}
            >
              <Text style={styles.menuItemText}>Replace file</Text>
            </Pressable>

            <Pressable
              style={styles.menuItem}
              onPress={() => {
                if (menuDoc) confirmDelete(menuDoc);
              }}
            >
              <Text style={styles.menuDeleteText}>Delete document</Text>
            </Pressable>

            <Pressable
              style={styles.menuCancel}
              onPress={() => setMenuDoc(null)}
            >
              <Text style={styles.menuCancelText}>Cancel</Text>
            </Pressable>
          </Pressable>
        </Pressable>
      </Modal>

      <Modal
        visible={viewerDoc !== null}
        transparent={false}
        animationType="fade"
        statusBarTranslucent
        onRequestClose={() => setViewerDoc(null)}
      >
        <View style={styles.viewerScreen}>
          <StatusBar barStyle="light-content" />

          <View style={styles.viewerTopBar}>
            <Pressable
              onPress={() => setViewerDoc(null)}
              style={({ pressed }) => [
                styles.viewerBackBtn,
                pressed && styles.pressed,
              ]}
            >
              <Text style={styles.backBtnText}>← Back</Text>
            </Pressable>

            <View style={styles.viewerMeta}>
              <Text style={styles.viewerTitle} numberOfLines={1}>
                {viewerDoc?.title}
              </Text>
              <Text style={styles.viewerCategory} numberOfLines={1}>
                {viewerDoc?.category}
              </Text>
            </View>
          </View>

          <View style={styles.viewerCanvas}>
            {viewerDoc?.file_uri && !viewerImageFailed ? (
              <Image
                source={{ uri: viewerDoc.file_uri }}
                style={styles.viewerImage}
                resizeMode="contain"
                onError={(event) => {
                  console.warn(
                    '[Documents] Full-screen image failed:',
                    viewerDoc.file_uri,
                    event.nativeEvent?.error
                  );
                  setViewerImageFailed(true);
                }}
              />
            ) : viewerDoc ? (
              <View style={styles.coverFallback}>
                <MaterialCommunityIcons
                  name="image-off-outline"
                  size={44}
                  color={COLORS.muted}
                />
                <Text style={styles.fallbackTag}>IMAGE COULD NOT BE LOADED</Text>
                <Text style={styles.fallbackDocName}>{viewerDoc.title}</Text>
              </View>
            ) : null}
          </View>
        </View>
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
  screen: { flex: 1, backgroundColor: COLORS.background },
  container: { flex: 1, backgroundColor: COLORS.background },
  content: { paddingHorizontal: 22, paddingTop: 22, paddingBottom: 44 },
  topBar: {
    flexDirection: 'row',
    justifyContent: 'space-between',
    alignItems: 'center',
    marginBottom: 24,
  },
  backBtn: {
    backgroundColor: COLORS.card,
    borderWidth: 1,
    borderColor: COLORS.border,
    borderRadius: 10,
    paddingHorizontal: 13,
    paddingVertical: 9,
  },
  backBtnText: { color: COLORS.text, fontSize: 11, fontWeight: '800' },
  countText: {
    color: COLORS.muted,
    fontSize: 9,
    fontWeight: '800',
    letterSpacing: 1.4,
  },
  headingBlock: { marginBottom: 20 },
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
  primaryButton: {
    backgroundColor: COLORS.accent,
    borderRadius: 12,
    paddingVertical: 15,
    alignItems: 'center',
    marginBottom: 20,
  },
  primaryButtonText: {
    color: COLORS.background,
    fontSize: 12,
    fontWeight: '900',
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
  errorText: { color: COLORS.text, fontSize: 11, flex: 1, marginRight: 8 },
  retryText: { color: COLORS.accent, fontSize: 11, fontWeight: '800' },
  loadingCard: {
    backgroundColor: COLORS.card,
    borderWidth: 1,
    borderColor: COLORS.border,
    borderRadius: 18,
    padding: 36,
    alignItems: 'center',
  },
  loadingText: { color: COLORS.muted, fontSize: 12, marginTop: 12 },
  emptyCard: {
    backgroundColor: COLORS.card,
    borderWidth: 1,
    borderColor: COLORS.border,
    borderRadius: 18,
    padding: 32,
    alignItems: 'center',
    gap: 8,
  },
  emptyTitle: { color: COLORS.text, fontSize: 16, fontWeight: '800', marginTop: 4 },
  emptyBody: {
    color: COLORS.muted,
    fontSize: 12,
    lineHeight: 18,
    textAlign: 'center',
  },
  cardsGrid: {
    gap: 14,
  },
  docCard: {
    backgroundColor: COLORS.card,
    borderWidth: 1,
    borderColor: COLORS.border,
    borderRadius: 16,
    overflow: 'hidden',
  },
  coverContainer: {
    height: 196,
    width: '100%',
    backgroundColor: COLORS.cardLight,
    borderBottomWidth: 1,
    borderBottomColor: COLORS.border,
    justifyContent: 'center',
    alignItems: 'center',
  },
  coverImage: {
    width: '100%',
    height: '100%',
    backgroundColor: '#121110',
  },
  pdfCover: {
    flex: 1,
    width: '100%',
    alignItems: 'center',
    justifyContent: 'center',
    paddingHorizontal: 22,
    gap: 6,
  },
  pdfTag: {
    color: COLORS.muted,
    fontSize: 8,
    fontWeight: '800',
    letterSpacing: 1.5,
  },
  pdfCoverTitle: {
    color: COLORS.text,
    fontSize: 14,
    fontWeight: '800',
    textAlign: 'center',
    marginTop: 2,
  },
  coverFallback: {
    flex: 1,
    width: '100%',
    alignItems: 'center',
    justifyContent: 'center',
    paddingHorizontal: 22,
    gap: 6,
  },
  missingLabel: {
    color: COLORS.danger,
    fontSize: 8,
    fontWeight: '800',
    letterSpacing: 1.4,
  },
  fallbackDocName: {
    color: COLORS.text,
    fontSize: 13,
    fontWeight: '700',
    textAlign: 'center',
  },
  fallbackTag: {
    color: COLORS.muted,
    fontSize: 8,
    fontWeight: '800',
    letterSpacing: 1.4,
  },
  fallbackHint: {
    color: COLORS.muted,
    fontSize: 10,
  },
  loadingOverlay: {
    position: 'absolute',
    top: 0,
    right: 0,
    bottom: 0,
    left: 0,
    backgroundColor: '#121110',
    alignItems: 'center',
    justifyContent: 'center',
  },
  busyOverlay: {
    position: 'absolute',
    top: 0,
    right: 0,
    bottom: 0,
    left: 0,
    backgroundColor: 'rgba(10,10,10,0.65)',
    alignItems: 'center',
    justifyContent: 'center',
  },
  overflowButton: {
    position: 'absolute',
    top: 10,
    right: 10,
    width: 34,
    height: 34,
    borderRadius: 10,
    backgroundColor: 'rgba(10,10,10,0.82)',
    borderWidth: 1,
    borderColor: COLORS.border,
    alignItems: 'center',
    justifyContent: 'center',
  },
  cardFooter: {
    paddingHorizontal: 15,
    paddingVertical: 13,
  },
  docTitle: {
    color: COLORS.text,
    fontSize: 15,
    fontWeight: '800',
  },
  docCategory: {
    color: COLORS.muted,
    fontSize: 11,
    fontWeight: '600',
    marginTop: 3,
  },
  footer: {
    color: COLORS.muted,
    fontSize: 8,
    fontWeight: '700',
    letterSpacing: 1.6,
    textAlign: 'center',
    marginTop: 30,
  },
  pressed: { opacity: 0.8 },
  menuBackdrop: {
    flex: 1,
    backgroundColor: 'rgba(0,0,0,0.72)',
    justifyContent: 'flex-end',
    paddingHorizontal: 16,
    paddingBottom: 24,
  },
  menuSheet: {
    backgroundColor: COLORS.card,
    borderWidth: 1,
    borderColor: COLORS.border,
    borderRadius: 18,
    padding: 16,
  },
  menuTitle: {
    color: COLORS.text,
    fontSize: 15,
    fontWeight: '800',
  },
  menuCategory: {
    color: COLORS.muted,
    fontSize: 11,
    marginTop: 3,
  },
  menuDivider: {
    height: 1,
    backgroundColor: COLORS.border,
    marginVertical: 12,
  },
  menuItem: {
    paddingVertical: 13,
    paddingHorizontal: 6,
  },
  menuItemText: {
    color: COLORS.text,
    fontSize: 14,
    fontWeight: '700',
  },
  menuDeleteText: {
    color: COLORS.danger,
    fontSize: 14,
    fontWeight: '700',
  },
  menuCancel: {
    marginTop: 8,
    backgroundColor: COLORS.cardLight,
    borderWidth: 1,
    borderColor: COLORS.border,
    borderRadius: 10,
    paddingVertical: 12,
    alignItems: 'center',
  },
  menuCancelText: {
    color: COLORS.accent,
    fontSize: 12,
    fontWeight: '800',
  },
  viewerScreen: {
    flex: 1,
    backgroundColor: '#000000',
  },
  viewerTopBar: {
    flexDirection: 'row',
    alignItems: 'center',
    gap: 12,
    paddingTop: 48,
    paddingBottom: 14,
    paddingHorizontal: 18,
    backgroundColor: COLORS.background,
    borderBottomWidth: 1,
    borderBottomColor: COLORS.border,
  },
  viewerBackBtn: {
    backgroundColor: COLORS.card,
    borderWidth: 1,
    borderColor: COLORS.border,
    borderRadius: 9,
    paddingHorizontal: 12,
    paddingVertical: 8,
  },
  viewerMeta: { flex: 1 },
  viewerTitle: {
    color: COLORS.text,
    fontSize: 14,
    fontWeight: '800',
  },
  viewerCategory: {
    color: COLORS.muted,
    fontSize: 10,
    marginTop: 2,
  },
  viewerCanvas: {
    flex: 1,
    justifyContent: 'center',
    alignItems: 'center',
    backgroundColor: '#000000',
  },
  viewerImage: {
    width: '100%',
    height: '100%',
  },
});
