export type VehicleDocumentData = {
  id: number;
  category: string;
  title: string;
  document_number: string | null;
  issue_date: string | null;
  expiry_date: string | null;
  issuing_authority: string | null;
  file_uri: string | null;
  file_name: string | null;
  mime_type: string | null;
  notes: string | null;
  created_at: string;
  updated_at: string;
};

export type SimpleDocumentDraft = {
  category: string;
  customCategory: string;
  title: string;
  hasFile: boolean;
};

export type SimpleDocumentParsed = {
  category: string;
  title: string;
};

/**
 * Validates the simplified 3-input document form:
 * 1. Category (predefined or custom)
 * 2. Document name
 * 3. Attached PDF or image file
 */
export function validateSimpleDocumentDraft(draft: SimpleDocumentDraft): {
  valid: boolean;
  errors: string[];
  parsed?: SimpleDocumentParsed;
} {
  const errors: string[] = [];

  const title = draft.title.trim();
  if (!title) {
    errors.push('Enter a document name.');
  }

  const resolvedCategory =
    draft.category === 'Other' && draft.customCategory.trim()
      ? draft.customCategory.trim()
      : draft.category.trim();

  if (!resolvedCategory) {
    errors.push('Select a document category.');
  }

  if (!draft.hasFile) {
    errors.push('Upload a PDF or image file.');
  }

  if (errors.length > 0) {
    return { valid: false, errors };
  }

  return {
    valid: true,
    errors: [],
    parsed: {
      category: resolvedCategory,
      title,
    },
  };
}

export function getDocumentsBadgeLabel(count: number): string {
  if (count <= 0) return 'NO DOCUMENTS';
  return count === 1 ? '1 SAVED' : `${count} SAVED`;
}

export function isImageMimeType(
  mimeType: string | null | undefined,
  fileName?: string | null
): boolean {
  if (mimeType && mimeType.toLowerCase().startsWith('image/')) {
    return true;
  }
  const lower = (fileName ?? '').toLowerCase();
  return /\.(png|jpe?g|webp|gif|bmp|heic|heif)$/.test(lower);
}

export function isPdfMimeType(
  mimeType: string | null | undefined,
  fileName?: string | null
): boolean {
  if (mimeType && mimeType.toLowerCase() === 'application/pdf') {
    return true;
  }
  return (fileName ?? '').toLowerCase().endsWith('.pdf');
}
