import {
  collection as firestoreCollection,
  deleteDoc as firestoreDeleteDoc,
  doc as firestoreDoc,
  getDoc as firestoreGetDoc,
  getDocs as firestoreGetDocs,
  setDoc as firestoreSetDoc
} from 'firebase/firestore';
import { db as defaultDb } from '../credenciales';
import {
  assertGeometryTemplateId,
  createGeometryTemplateId,
  duplicateGeometryTemplate,
  validateGeometryTemplate
} from '../utils/geometryTemplates';

export const GEOMETRY_TEMPLATES_COLLECTION = 'userGeometryTemplates';
export const GEOMETRY_TEMPLATES_SUBCOLLECTION = 'templates';

const defaultFirestore = Object.freeze({
  db: defaultDb,
  collection: firestoreCollection,
  doc: firestoreDoc,
  getDocs: firestoreGetDocs,
  getDoc: firestoreGetDoc,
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

export const saveGeometryTemplate = async (authenticatedUid, template, options = {}) => {
  const uid = assertAuthenticatedUid(authenticatedUid);
  const record = validateGeometryTemplate(template, { ownerId: uid });
  const firestore = resolveFirestore(options);
  await firestore.setDoc(templateDocument(firestore, uid, record.id), record);
  return record;
};

export const listGeometryTemplates = async (authenticatedUid, options = {}) => {
  const uid = assertAuthenticatedUid(authenticatedUid);
  const firestore = resolveFirestore(options);
  const snapshot = await firestore.getDocs(templateCollection(firestore, uid));
  return snapshot.docs.map((item) => (
    validateGeometryTemplate(recordWithDocumentId(item), { ownerId: uid })
  ));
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

export const duplicateStoredGeometryTemplate = async (authenticatedUid, sourceTemplateId, options = {}) => {
  const uid = assertAuthenticatedUid(authenticatedUid);
  assertGeometryTemplateId(sourceTemplateId);
  const source = await getGeometryTemplate(uid, sourceTemplateId, options);
  if (!source) {
    const error = new Error(`Geometry template "${sourceTemplateId}" was not found.`);
    error.code = 'geometry-template-not-found';
    throw error;
  }
  const idFactory = options.idFactory || (() => createGeometryTemplateId());
  const duplicate = duplicateGeometryTemplate(source, undefined, {
    ownerId: uid,
    idFactory
  });
  return saveGeometryTemplate(uid, duplicate, options);
};

export const createGeometryTemplatePersistence = (firestore) => ({
  list: (uid) => listGeometryTemplates(uid, { firestore }),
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
