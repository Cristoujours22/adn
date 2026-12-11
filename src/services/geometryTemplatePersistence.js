import {
  collection as firestoreCollection,
  deleteDoc as firestoreDeleteDoc,
  doc as firestoreDoc,
  getDoc as firestoreGetDoc,
  getDocs as firestoreGetDocs,
  runTransaction as firestoreRunTransaction,
  setDoc as firestoreSetDoc
} from 'firebase/firestore';
import { db as defaultDb } from '../credenciales';
import {
  assertGeometryTemplateId,
  createGeometryTemplateId,
  duplicateGeometryTemplate,
  INITIAL_TEMPLATE_VERSION,
  validateGeometryTemplate
} from '../utils/geometryTemplates';

export const GEOMETRY_TEMPLATES_COLLECTION = 'userGeometryTemplates';
export const GEOMETRY_TEMPLATES_SUBCOLLECTION = 'templates';
export const GEOMETRY_TEMPLATE_CONFLICT_CODE = 'geometry-template-conflict';

const defaultFirestore = Object.freeze({
  db: defaultDb,
  collection: firestoreCollection,
  doc: firestoreDoc,
  getDocs: firestoreGetDocs,
  getDoc: firestoreGetDoc,
  runTransaction: firestoreRunTransaction,
  setDoc: firestoreSetDoc,
  deleteDoc: firestoreDeleteDoc
});

const assertAuthenticatedUid = (uid) => {
  if (typeof uid !== 'string' || uid.trim().length === 0 || uid.includes('/') || uid.length > 128) {
    const error = new Error('An authenticated user id is required for geometry template persistence.');
    error.code = 'geometry-template-owner-mismatch';
    throw error;
  }
  return uid;
};

const resolveFirestore = (options = {}) => {
  const injected = options.firestore || options;
  if (!injected || typeof injected !== 'object') return defaultFirestore;
  return {
    db: injected.db || defaultFirestore.db,
    collection: injected.collection || defaultFirestore.collection,
    doc: injected.doc || defaultFirestore.doc,
    getDocs: injected.getDocs || defaultFirestore.getDocs,
    getDoc: injected.getDoc || defaultFirestore.getDoc,
    runTransaction: injected.runTransaction || defaultFirestore.runTransaction,
    setDoc: injected.setDoc || defaultFirestore.setDoc,
    deleteDoc: injected.deleteDoc || defaultFirestore.deleteDoc
  };
};

const templateCollection = (firestore, uid) => (
  firestore.collection(
    firestore.db,
    GEOMETRY_TEMPLATES_COLLECTION,
    uid,
    GEOMETRY_TEMPLATES_SUBCOLLECTION
  )
);

const templateDocument = (firestore, uid, templateId) => (
  firestore.doc(
    firestore.db,
    GEOMETRY_TEMPLATES_COLLECTION,
    uid,
    GEOMETRY_TEMPLATES_SUBCOLLECTION,
    templateId
  )
);

const recordWithDocumentId = (snapshot, expectedId) => {
  const data = snapshot.data();
  if (!data || typeof data !== 'object') return data;
  const documentId = snapshot.id || expectedId;
  if (data.id !== undefined && documentId !== undefined && data.id !== documentId) {
    const error = new Error('Firestore template id does not match its document id.');
    error.code = 'invalid-geometry-template';
    throw error;
  }
  return data.id === undefined && documentId !== undefined ? { ...data, id: documentId } : data;
};

const conflictError = (message) => {
  const error = new Error(message);
  error.code = GEOMETRY_TEMPLATE_CONFLICT_CODE;
  return error;
};

const canonicalJsonStringify = (value) => {
  if (Array.isArray(value)) return `[${value.map(canonicalJsonStringify).join(',')}]`;
  if (value && typeof value === 'object') {
    return `{${Object.keys(value).sort().map((key) => `${JSON.stringify(key)}:${canonicalJsonStringify(value[key])}`).join(',')}}`;
  }
  return JSON.stringify(value);
};

const sameCanonicalTemplate = (left, right) => canonicalJsonStringify(left) === canonicalJsonStringify(right);

export const saveGeometryTemplate = async (authenticatedUid, template, options = {}) => {
  const uid = assertAuthenticatedUid(authenticatedUid);
  const record = validateGeometryTemplate(template, { ownerId: uid });
  const firestore = resolveFirestore(options);
  const reference = templateDocument(firestore, uid, record.id);

  await firestore.runTransaction(firestore.db, async (transaction) => {
    const snapshot = await transaction.get(reference);
    if (!snapshot.exists()) {
      if (record.templateVersion !== INITIAL_TEMPLATE_VERSION) {
        throw conflictError('A new geometry template must start at templateVersion 1.');
      }
    } else {
      const stored = validateGeometryTemplate(recordWithDocumentId(snapshot, record.id), { ownerId: uid });
      if (record.templateVersion === stored.templateVersion) {
        if (sameCanonicalTemplate(record, stored)) return;
        throw conflictError('Geometry template version already contains different content.');
      }
      if (record.templateVersion !== stored.templateVersion + 1) {
        throw conflictError('Geometry template version must advance exactly one step.');
      }
    }
    transaction.set(reference, record);
  });
  return record;
};

export const listGeometryTemplates = async (authenticatedUid, options = {}) => {
  const uid = assertAuthenticatedUid(authenticatedUid);
  const firestore = resolveFirestore(options);
  const snapshot = await firestore.getDocs(templateCollection(firestore, uid));
  const templates = [];
  const invalidRecords = [];

  snapshot.docs.forEach((item) => {
    try {
      templates.push(validateGeometryTemplate(recordWithDocumentId(item), { ownerId: uid }));
    } catch (error) {
      const invalidRecord = { id: item?.id, error };
      invalidRecords.push(invalidRecord);
      if (typeof options.onInvalidRecord === 'function') options.onInvalidRecord(invalidRecord);
    }
  });

  Object.defineProperty(templates, 'invalidRecords', {
    value: invalidRecords,
    enumerable: false
  });
  return templates;
};

export const getGeometryTemplate = async (authenticatedUid, templateId, options = {}) => {
  const uid = assertAuthenticatedUid(authenticatedUid);
  assertGeometryTemplateId(templateId);
  const firestore = resolveFirestore(options);
  const snapshot = await firestore.getDoc(templateDocument(firestore, uid, templateId));
  if (!snapshot.exists()) return null;
  return validateGeometryTemplate(recordWithDocumentId(snapshot, templateId), { ownerId: uid });
};

export const deleteGeometryTemplate = async (authenticatedUid, templateId, options = {}) => {
  const uid = assertAuthenticatedUid(authenticatedUid);
  assertGeometryTemplateId(templateId);
  const firestore = resolveFirestore(options);
  await firestore.deleteDoc(templateDocument(firestore, uid, templateId));
  return templateId;
};

/**
 * Duplicates a stored template. A caller-stable targetTemplateId makes retries idempotent;
 * idFactory remains a convenience for one-shot UI actions where retry identity is not needed.
 */
export const duplicateStoredGeometryTemplate = async (authenticatedUid, sourceTemplateId, options = {}) => {
  const uid = assertAuthenticatedUid(authenticatedUid);
  assertGeometryTemplateId(sourceTemplateId);
  const hasStableTarget = options.targetTemplateId !== undefined;
  if (hasStableTarget) assertGeometryTemplateId(options.targetTemplateId, 'Target template id');
  const source = await getGeometryTemplate(uid, sourceTemplateId, options);
  if (!source) {
    const error = new Error(`Geometry template "${sourceTemplateId}" was not found.`);
    error.code = 'geometry-template-not-found';
    throw error;
  }
  const idFactory = options.idFactory || (() => createGeometryTemplateId());
  const duplicate = duplicateGeometryTemplate(source, hasStableTarget ? options.targetTemplateId : undefined, {
    ownerId: uid,
    idFactory
  });

  if (hasStableTarget) {
    const existing = await getGeometryTemplate(uid, options.targetTemplateId, options);
    if (existing) {
      if (sameCanonicalTemplate(existing, duplicate)) return existing;
      throw conflictError('The target geometry template contains different content.');
    }
  }

  try {
    return await saveGeometryTemplate(uid, duplicate, options);
  } catch (error) {
    if (hasStableTarget && error.code === GEOMETRY_TEMPLATE_CONFLICT_CODE) {
      const existing = await getGeometryTemplate(uid, options.targetTemplateId, options);
      if (existing && sameCanonicalTemplate(existing, duplicate)) return existing;
    }
    throw error;
  }
};

export const createGeometryTemplatePersistence = (firestore) => ({
  list: (uid, options = {}) => listGeometryTemplates(uid, { ...options, firestore }),
  get: (uid, templateId) => getGeometryTemplate(uid, templateId, { firestore }),
  save: (uid, template) => saveGeometryTemplate(uid, template, { firestore }),
  delete: (uid, templateId) => deleteGeometryTemplate(uid, templateId, { firestore }),
  duplicate: (uid, templateId, options = {}) => duplicateStoredGeometryTemplate(uid, templateId, {
    ...options,
    firestore
  })
});

export const listTemplates = listGeometryTemplates;
export const getTemplate = getGeometryTemplate;
export const saveTemplate = saveGeometryTemplate;
export const deleteTemplate = deleteGeometryTemplate;
