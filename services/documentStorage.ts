import { Directory, File, Paths } from 'expo-file-system';
import * as ImagePicker from 'expo-image-picker';

import { DOCUMENTS_STORAGE_SUBDIR } from '../constants/documents';

export type PickedDocumentAsset = {
  uri: string;
  name: string;
  mimeType: string;
};

export type StoredDocumentFile = {
  fileUri: string;
  fileName: string;
  mimeType: string;
  sizeBytes: number | null;
};

export type StoredFileInspection = {
  exists: boolean;
  uri: string | null;
  sizeBytes: number | null;
  isEmpty: boolean;
};

/**
 * Ensures local filesystem URIs always use a proper `file:///` scheme for
 * React Native `<Image>` and Expo FileSystem on Android & iOS.
 */
export function normalizeLocalFileUri(
  rawUri: string | null | undefined
): string | null {
  if (!rawUri || typeof rawUri !== 'string') return null;
  const trimmed = rawUri.trim();
  if (!trimmed) return null;

  if (trimmed.startsWith('content://') || trimmed.startsWith('asset://')) {
    return trimmed;
  }

  if (trimmed.startsWith('file:///')) {
    return trimmed;
  }

  if (trimmed.startsWith('file://')) {
    return trimmed.replace(/^file:\/+/, 'file:///');
  }

  if (trimmed.startsWith('/')) {
    return `file://${trimmed}`;
  }

  return trimmed;
}

/**
 * Detects PDF / JPG / PNG / WebP from raw magic bytes when Android SAF
 * returns a content URI with missing extension and null/generic MIME type.
 */
export function detectMimeTypeFromHeader(
  bytes: Uint8Array
): string | null {
  if (bytes.length >= 4) {
    // %PDF
    if (
      bytes[0] === 0x25 &&
      bytes[1] === 0x50 &&
      bytes[2] === 0x44 &&
      bytes[3] === 0x46
    ) {
      return 'application/pdf';
    }
    // PNG: 89 50 4E 47
    if (
      bytes[0] === 0x89 &&
      bytes[1] === 0x50 &&
      bytes[2] === 0x4e &&
      bytes[3] === 0x47
    ) {
      return 'image/png';
    }
  }

  if (bytes.length >= 3) {
    // JPEG: FF D8 FF
    if (bytes[0] === 0xff && bytes[1] === 0xd8 && bytes[2] === 0xff) {
      return 'image/jpeg';
    }
  }

  if (bytes.length >= 12) {
    // WebP: RIFF....WEBP
    if (
      bytes[0] === 0x52 &&
      bytes[1] === 0x49 &&
      bytes[2] === 0x46 &&
      bytes[3] === 0x46 &&
      bytes[8] === 0x57 &&
      bytes[9] === 0x45 &&
      bytes[10] === 0x42 &&
      bytes[11] === 0x50
    ) {
      return 'image/webp';
    }
  }

  return null;
}

export function inferMimeType(
  fileName: string,
  fallback?: string | null
): string {
  if (fallback && fallback.trim() && fallback !== 'application/octet-stream') {
    return fallback.trim().toLowerCase();
  }

  const lower = fileName.toLowerCase();
  if (lower.endsWith('.pdf')) return 'application/pdf';
  if (lower.endsWith('.png')) return 'image/png';
  if (lower.endsWith('.jpg') || lower.endsWith('.jpeg')) return 'image/jpeg';
  if (lower.endsWith('.webp')) return 'image/webp';
  if (lower.endsWith('.heic')) return 'image/heic';
  if (lower.endsWith('.heif')) return 'image/heif';
  return 'application/octet-stream';
}

function sanitizeFileName(rawName: string, fallbackExt: string): string {
  const trimmed = rawName.trim() || `document${fallbackExt}`;
  const lastDot = trimmed.lastIndexOf('.');
  const base = lastDot > 0 ? trimmed.slice(0, lastDot) : trimmed;
  const ext = lastDot > 0 ? trimmed.slice(lastDot) : fallbackExt;

  const safeBase =
    base
      .replace(/[^a-zA-Z0-9_-]+/g, '_')
      .replace(/^_+|_+$/g, '')
      .slice(0, 60) || 'document';

  const safeExt = ext
    .replace(/[^a-zA-Z0-9.]/g, '')
    .toLowerCase()
    .slice(0, 10);

  return `${safeBase}${safeExt || fallbackExt}`;
}

function getExtensionFromMime(mimeType: string): string {
  const lower = mimeType.toLowerCase();
  if (lower === 'application/pdf') return '.pdf';
  if (lower === 'image/png') return '.png';
  if (lower === 'image/webp') return '.webp';
  if (lower === 'image/heic') return '.heic';
  if (lower === 'image/heif') return '.heif';
  if (lower.startsWith('image/')) return '.jpg';
  return '';
}

function getDocumentsDirectory(): Directory {
  const dir = new Directory(Paths.document, DOCUMENTS_STORAGE_SUBDIR);
  if (!dir.exists) {
    dir.create({ intermediates: true, idempotent: true });
  }
  return dir;
}

/**
 * Uses the built-in Expo FileSystem v58 file picker (zero extra dependencies)
 * to select a single PDF or image file.
 */
export async function pickPdfOrImageDocument(): Promise<PickedDocumentAsset | null> {
  const picked = await File.pickFileAsync({
    mimeTypes: ['application/pdf', 'image/*'],
    multipleFiles: false,
  });

  if (picked.canceled || !picked.result) {
    return null;
  }

  const file = picked.result;
  const displayName = file.name || `document${file.extension || ''}`;
  const mimeType = inferMimeType(displayName, file.type);

  return {
    uri: file.uri,
    name: displayName,
    mimeType,
  };
}

/**
 * Uses the already-installed expo-image-picker to choose an image from the
 * photo gallery (e.g. a photo of RC, Insurance, or PUC).
 */
export async function pickDocumentFromGallery(): Promise<{
  asset: PickedDocumentAsset | null;
  permissionDenied?: boolean;
}> {
  const permission = await ImagePicker.requestMediaLibraryPermissionsAsync();
  if (!permission.granted) {
    return { asset: null, permissionDenied: true };
  }

  const result = await ImagePicker.launchImageLibraryAsync({
    mediaTypes: ['images'],
    quality: 0.9,
  });

  if (result.canceled || result.assets.length === 0) {
    return { asset: null };
  }

  const item = result.assets[0];
  const fallbackName = item.fileName || `document_${Date.now()}.jpg`;
  const mimeType = inferMimeType(fallbackName, item.mimeType);

  return {
    asset: {
      uri: item.uri,
      name: fallbackName,
      mimeType,
    },
  };
}

/**
 * Copies a picked document from cache / SAF content URI into Wayvora's
 * persistent app-controlled documents directory so files survive restarts.
 * Also verifies non-zero size and sniffs file header bytes when Android SAF
 * omits file extensions or MIME types.
 */
export async function copyDocumentToPersistentStorage(
  asset: PickedDocumentAsset
): Promise<StoredDocumentFile> {
  const docsDir = getDocumentsDirectory();
  const source = new File(asset.uri);

  let resolvedMime = inferMimeType(asset.name, asset.mimeType || source.type);
  const initialExt = getExtensionFromMime(resolvedMime);
  const safeName = sanitizeFileName(asset.name, initialExt);
  const uniqueName = `doc_${Date.now()}_${safeName}`;

  let destination = new File(docsDir, uniqueName);
  await source.copy(destination, { overwrite: true });

  if (!destination.exists) {
    throw new Error('Could not verify saved document copy in app storage.');
  }

  const copiedSize = destination.size ?? null;
  if (copiedSize !== null && copiedSize <= 0) {
    try {
      destination.delete();
    } catch {
      // Ignore cleanup errors for empty file
    }
    throw new Error('The selected file appears empty (0 bytes).');
  }

  // If MIME type or extension is still generic/missing, inspect magic bytes.
  if (resolvedMime === 'application/octet-stream' || !destination.extension) {
    try {
      const headerBytes = await destination.bytes();
      const detectedMime = detectMimeTypeFromHeader(headerBytes.subarray(0, 16));
      if (detectedMime) {
        resolvedMime = detectedMime;
        const detectedExt = getExtensionFromMime(detectedMime);
        if (detectedExt && !destination.extension) {
          const renamedName = `${destination.name}${detectedExt}`;
          destination.rename(renamedName);
          destination = new File(docsDir, renamedName);
        }
      }
    } catch {
      // Non-fatal: keep copied file with fallback MIME type
    }
  }

  const finalUri = normalizeLocalFileUri(destination.uri);
  if (!finalUri) {
    throw new Error('Failed to resolve persistent document URI.');
  }

  const finalDisplayName =
    asset.name.trim() && asset.name.includes('.')
      ? asset.name.trim()
      : `${asset.name.trim() || 'document'}${getExtensionFromMime(resolvedMime)}`;

  return {
    fileUri: finalUri,
    fileName: finalDisplayName,
    mimeType: resolvedMime,
    sizeBytes: destination.size ?? copiedSize,
  };
}

export function inspectStoredDocumentFile(
  fileUri: string | null | undefined
): StoredFileInspection {
  const normalized = normalizeLocalFileUri(fileUri);
  if (!normalized) {
    return { exists: false, uri: null, sizeBytes: null, isEmpty: false };
  }

  try {
    const file = new File(normalized);
    if (!file.exists) {
      return { exists: false, uri: normalized, sizeBytes: null, isEmpty: false };
    }
    const sizeBytes = file.size ?? null;
    const isEmpty = sizeBytes !== null && sizeBytes <= 0;
    return {
      exists: !isEmpty,
      uri: normalized,
      sizeBytes,
      isEmpty,
    };
  } catch {
    return { exists: false, uri: normalized, sizeBytes: null, isEmpty: false };
  }
}

export function checkDocumentFileExists(
  fileUri: string | null | undefined
): boolean {
  return inspectStoredDocumentFile(fileUri).exists;
}

/**
 * Safely deletes a file ONLY if it resides inside Wayvora's managed
 * `wayvora_documents` directory. Never throws when a file is already absent.
 */
export function deleteStoredDocumentFile(
  fileUri: string | null | undefined
): void {
  const normalized = normalizeLocalFileUri(fileUri);
  if (!normalized || !normalized.includes(DOCUMENTS_STORAGE_SUBDIR)) {
    return;
  }

  try {
    const file = new File(normalized);
    if (file.exists) {
      file.delete();
    }
  } catch (error) {
    console.warn('Could not delete old stored document file:', error);
  }
}

/**
 * Opens a saved document with the native platform viewer (Quick Look on iOS,
 * ACTION_VIEW intent on Android) using expo-file-system v58's built-in preview.
 */
export async function openStoredDocument(
  fileUri: string | null,
  title: string,
  mimeType: string | null
): Promise<{ ok: true } | { ok: false; error: string }> {
  const inspection = inspectStoredDocumentFile(fileUri);
  if (!inspection.uri) {
    return { ok: false, error: 'No file is attached to this document.' };
  }

  if (!inspection.exists) {
    return {
      ok: false,
      error: inspection.isEmpty
        ? 'The saved file is empty (0 bytes). Use Replace File to re-upload it.'
        : 'The attached file is missing or no longer accessible. Use Replace File to re-upload it.',
    };
  }

  try {
    const file = new File(inspection.uri);
    const resolvedMime = inferMimeType(file.name, mimeType);
    const canOpen = await file.canPreview({ mimeType: resolvedMime });

    if (!canOpen) {
      return {
        ok: false,
        error:
          'No viewer app on this device can open this file type. Try attaching a PDF or standard image (JPG/PNG).',
      };
    }

    await file.preview({
      title,
      mimeType: resolvedMime,
    });

    return { ok: true };
  } catch {
    return {
      ok: false,
      error:
        'Unable to open this document right now. Verify the file exists or replace the attachment.',
    };
  }
}
