export const DOCUMENT_CATEGORIES = [
  'Registration Certificate (RC)',
  'Bike Insurance',
  'Pollution Under Control (PUC)',
  'Driving Licence',
  'Road Tax',
  'Other',
] as const;

export type PredefinedDocumentCategory = (typeof DOCUMENT_CATEGORIES)[number];

/** Default warning window before a document expires (in local calendar days). */
export const DEFAULT_EXPIRY_LEAD_DAYS = 30;

/** Subdirectory inside `Paths.document` for persistent document storage. */
export const DOCUMENTS_STORAGE_SUBDIR = 'wayvora_documents';
