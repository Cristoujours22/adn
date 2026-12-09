import { compactServicePlansInDespieces } from '../utils/servicePlans';

export const FIRESTORE_DOCUMENT_SIZE_LIMIT_BYTES = 1024 * 1024;
export const FIRESTORE_DOCUMENT_TOO_LARGE_ERROR_CODE = 'firestore-document-too-large';
export const FIRESTORE_DOCUMENT_TOO_LARGE_ERROR_MESSAGE = 'El proyecto supera el límite de 1 MiB de Firestore y no puede guardarse.';

const getUtf8ByteLength = (value) => {
  if (typeof TextEncoder !== 'undefined') return new TextEncoder().encode(value).length;
  return encodeURIComponent(value).replace(/%[0-9A-F]{2}|./g, 'x').length;
};

export const getSerializedFirestoreDocumentSize = (value) => (
  getUtf8ByteLength(JSON.stringify(value))
);

export const assertFirestoreDocumentSize = (value) => {
  const size = getSerializedFirestoreDocumentSize(value);
  if (size >= FIRESTORE_DOCUMENT_SIZE_LIMIT_BYTES) {
    const error = new Error(FIRESTORE_DOCUMENT_TOO_LARGE_ERROR_MESSAGE);
    error.code = FIRESTORE_DOCUMENT_TOO_LARGE_ERROR_CODE;
    throw error;
  }
  return size;
};

const secondaryResult = async (operation) => {
  if (!operation) return 'skipped';
  try {
    await operation();
    return 'ok';
  } catch (error) {
    return 'failed';
  }
};

export const persistDespieceSnapshot = async (snapshot, firestore, options = {}) => {
  const { db, collection, doc, writeBatch } = firestore;
  const collectionRef = collection(db, 'despieces');
  const reference = snapshot.documentId ? doc(db, 'despieces', snapshot.documentId) : doc(collectionRef);
  const documentId = snapshot.documentId || reference.id;
  const envelope = {
    ...snapshot,
    despieces: compactServicePlansInDespieces(snapshot.despieces)
  };
  delete envelope.documentId;
  assertFirestoreDocumentSize(envelope);
  const batch = writeBatch(db);
  batch.set(reference, envelope);
  await batch.commit();
  if (options.onPrimaryCommit) options.onPrimaryCommit({ documentId, snapshot: envelope });

  const history = await secondaryResult(options.history);
  const defaults = await secondaryResult(options.defaults);
  const failed = Object.entries({ history, defaults }).filter(([, status]) => status === 'failed').map(([name]) => name);
  return {
    documentId,
    primary: 'committed',
    secondary: { history, defaults },
    retry: failed.length ? { snapshot, failed } : null
  };
};
