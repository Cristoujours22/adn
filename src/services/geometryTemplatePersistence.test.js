jest.mock('firebase/firestore', () => ({
  collection: jest.fn(),
  doc: jest.fn(),
  getDocs: jest.fn(),
  getDoc: jest.fn(),
  runTransaction: jest.fn(),
  setDoc: jest.fn(),
  deleteDoc: jest.fn()
}));

jest.mock('../credenciales', () => ({ db: { name: 'default-db' } }));

import { collection, deleteDoc, doc, getDoc, getDocs, runTransaction, setDoc } from 'firebase/firestore';
import {
  deleteGeometryTemplate,
  duplicateStoredGeometryTemplate,
  getGeometryTemplate,
  listGeometryTemplates,
  saveGeometryTemplate
} from './geometryTemplatePersistence';

const makeFirestore = () => {
  const db = { name: 'injected-db' };
  const api = { db, collection, doc, getDocs, getDoc, runTransaction, setDoc, deleteDoc };
  collection.mockImplementation((_db, ...path) => ({ path: path.join('/') }));
  doc.mockImplementation((_db, ...path) => ({ path: path.join('/') }));
  runTransaction.mockImplementation(async (_transactionDb, callback) => callback({
    get: (reference) => getDoc(reference),
    set: (...args) => setDoc(...args)
  }));
  return { api, db };
};

const circleTemplate = (overrides = {}) => ({
  id: 'circle-1',
  schemaVersion: 1,
  templateVersion: 1,
  name: 'Circle 1',
  kind: 'service-geometry',
  payload: { primitive: 'circle', parameters: { radiusMm: 25 } },
  ...overrides
});

beforeEach(() => {
  jest.clearAllMocks();
  getDocs.mockResolvedValue({ docs: [] });
  getDoc.mockResolvedValue({ exists: () => false });
  setDoc.mockResolvedValue(undefined);
  deleteDoc.mockResolvedValue(undefined);
});

test('saves a validated private record at the authenticated user template path', async () => {
  const { api } = makeFirestore();
  const input = circleTemplate();

  const saved = await saveGeometryTemplate('user-1', input, { firestore: api });

  expect(runTransaction).toHaveBeenCalledWith(api.db, expect.any(Function));
  expect(doc).toHaveBeenCalledWith(api.db, 'userGeometryTemplates', 'user-1', 'templates', 'circle-1');
  expect(setDoc).toHaveBeenCalledWith(
    { path: 'userGeometryTemplates/user-1/templates/circle-1' },
    expect.objectContaining({ id: 'circle-1', ownerId: 'user-1', templateVersion: 1 })
  );
  expect(saved).toEqual(expect.objectContaining({ id: 'circle-1', ownerId: 'user-1' }));
  expect(input.ownerId).toBeUndefined();
});

test('updates an existing record only with the immediately following version', async () => {
  const { api } = makeFirestore();
  getDoc.mockResolvedValue({
    exists: () => true,
    id: 'circle-1',
    data: () => ({ ...circleTemplate(), ownerId: 'user-1' })
  });

  await saveGeometryTemplate('user-1', circleTemplate({ templateVersion: 2 }), { firestore: api });

  expect(setDoc).toHaveBeenCalledTimes(1);
});

test.each([
  ['a skipped update', { storedVersion: 1, submittedVersion: 3 }],
  ['a non-initial create', { storedVersion: null, submittedVersion: 2 }]
])('rejects %s with a stable conflict and performs zero writes', async (_label, versions) => {
  const { api } = makeFirestore();
  getDoc.mockResolvedValue({
    exists: () => versions.storedVersion !== null,
    id: 'circle-1',
    data: () => ({ ...circleTemplate({ templateVersion: versions.storedVersion }), ownerId: 'user-1' })
  });

  await expect(saveGeometryTemplate('user-1', circleTemplate({ templateVersion: versions.submittedVersion }), {
    firestore: api
  })).rejects.toMatchObject({ code: 'geometry-template-conflict' });

  expect(setDoc).not.toHaveBeenCalled();
});

test('accepts a retry of an already committed version without another write', async () => {
  const { api } = makeFirestore();
  getDoc.mockResolvedValue({
    exists: () => true,
    id: 'circle-1',
    data: () => ({ ...circleTemplate(), ownerId: 'user-1' })
  });

  await expect(saveGeometryTemplate('user-1', circleTemplate(), { firestore: api }))
    .resolves.toEqual(expect.objectContaining({ id: 'circle-1', templateVersion: 1, ownerId: 'user-1' }));

  expect(setDoc).not.toHaveBeenCalled();
});

test('rejects a divergent retry at the stored version with zero writes', async () => {
  const { api } = makeFirestore();
  getDoc.mockResolvedValue({
    exists: () => true,
    id: 'circle-1',
    data: () => ({ ...circleTemplate({ name: 'Different' }), ownerId: 'user-1' })
  });

  await expect(saveGeometryTemplate('user-1', circleTemplate(), { firestore: api }))
    .rejects.toMatchObject({ code: 'geometry-template-conflict' });

  expect(setDoc).not.toHaveBeenCalled();
});

test('rejects invalid or wrong-owner input before any Firestore write and preserves input', async () => {
  const { api } = makeFirestore();
  const input = circleTemplate({ ownerId: 'attacker', payload: { primitive: 'freehand' } });
  const snapshot = JSON.stringify(input);

  await expect(saveGeometryTemplate('user-1', input, { firestore: api })).rejects.toThrow();

  expect(setDoc).not.toHaveBeenCalled();
  expect(JSON.stringify(input)).toBe(snapshot);
});

test('rejects primitive-specific parameters before starting a transaction', async () => {
  const { api } = makeFirestore();
  const input = circleTemplate({ payload: { primitive: 'circle', parameters: { radiusMm: 0 } } });

  await expect(saveGeometryTemplate('user-1', input, { firestore: api })).rejects.toThrow();

  expect(runTransaction).not.toHaveBeenCalled();
  expect(setDoc).not.toHaveBeenCalled();
});

test('lists and gets only validated plain JSON records under the authenticated owner path', async () => {
  const { api, db } = makeFirestore();
  const record = { ...circleTemplate(), ownerId: 'user-1' };
  getDocs.mockResolvedValue({
    docs: [{ id: 'circle-1', data: () => record }]
  });
  getDoc.mockResolvedValue({ exists: () => true, data: () => record });

  await expect(listGeometryTemplates('user-1', { firestore: api })).resolves.toEqual([record]);
  await expect(getGeometryTemplate('user-1', 'circle-1', { firestore: api })).resolves.toEqual(record);
  expect(collection).toHaveBeenCalledWith(db, 'userGeometryTemplates', 'user-1', 'templates');
  expect(doc).toHaveBeenCalledWith(db, 'userGeometryTemplates', 'user-1', 'templates', 'circle-1');
});

test('lists legacy chamfer records normalized to the canonical size parameter', async () => {
  const { api } = makeFirestore();
  const legacyRecord = {
    id: 'chamfer-1',
    schemaVersion: 1,
    templateVersion: 1,
    name: 'Legacy chamfer',
    kind: 'service-geometry',
    payload: { primitive: 'chamfer', parameters: { radiusMm: 12 } },
    ownerId: 'user-1'
  };
  getDocs.mockResolvedValue({
    docs: [{ id: 'chamfer-1', data: () => legacyRecord }]
  });

  await expect(listGeometryTemplates('user-1', { firestore: api })).resolves.toEqual([{
    ...legacyRecord,
    payload: { primitive: 'chamfer', parameters: { sizeMm: 12 } }
  }]);
});

test('get returns null for a missing template without writing', async () => {
  const { api } = makeFirestore();

  await expect(getGeometryTemplate('user-1', 'missing-template', { firestore: api })).resolves.toBeNull();
  expect(setDoc).not.toHaveBeenCalled();
});

test('listing skips malformed records and reports each invalid record', async () => {
  const { api } = makeFirestore();
  const valid = { ...circleTemplate(), ownerId: 'user-1' };
  const onInvalidRecord = jest.fn();
  getDocs.mockResolvedValue({
    docs: [
      { id: 'circle-1', data: () => valid },
      { id: 'broken-1', data: () => ({ ...valid, id: 'broken-1', payload: { primitive: 'freehand' } }) }
    ]
  });

  const result = await listGeometryTemplates('user-1', { firestore: api, onInvalidRecord });

  expect(result).toEqual([valid]);
  expect(onInvalidRecord).toHaveBeenCalledWith(expect.objectContaining({
    id: 'broken-1',
    error: expect.objectContaining({ code: 'invalid-geometry-template' })
  }));
});

test('listing exposes invalid records non-enumerably when no callback is supplied', async () => {
  const { api } = makeFirestore();
  const valid = { ...circleTemplate(), ownerId: 'user-1' };
  getDocs.mockResolvedValue({
    docs: [
      { id: 'circle-1', data: () => valid },
      { id: 'broken-1', data: () => ({ ...valid, id: 'broken-1', templateVersion: 0 }) }
    ]
  });

  const result = await listGeometryTemplates('user-1', { firestore: api });

  expect(result).toEqual([valid]);
  expect(result.invalidRecords).toHaveLength(1);
  expect(result.invalidRecords[0]).toEqual(expect.objectContaining({ id: 'broken-1' }));
  expect(Object.keys(result)).not.toContain('invalidRecords');
});

test('deletes only from the authenticated owner path', async () => {
  const { api, db } = makeFirestore();

  await deleteGeometryTemplate('user-1', 'circle-1', { firestore: api });

  expect(deleteDoc).toHaveBeenCalledWith({ path: 'userGeometryTemplates/user-1/templates/circle-1' });
  expect(doc).toHaveBeenCalledWith(db, 'userGeometryTemplates', 'user-1', 'templates', 'circle-1');
});

test('duplicates a stored template with a new id and deep-copied payload', async () => {
  const { api } = makeFirestore();
  const source = { ...circleTemplate(), ownerId: 'user-1' };
  getDoc.mockImplementation(async (reference) => {
    if (reference.path.endsWith('/circle-1')) return { exists: () => true, data: () => source };
    return { exists: () => false };
  });

  const duplicate = await duplicateStoredGeometryTemplate('user-1', 'circle-1', {
    firestore: api,
    idFactory: () => 'circle-2'
  });

  expect(duplicate).toEqual(expect.objectContaining({
    id: 'circle-2',
    ownerId: 'user-1',
    templateVersion: 1
  }));
  expect(setDoc).toHaveBeenCalledWith(
    { path: 'userGeometryTemplates/user-1/templates/circle-2' },
    expect.objectContaining({ id: 'circle-2' })
  );
});

test('returns an existing stable-target duplicate without a second write when content matches', async () => {
  const { api } = makeFirestore();
  const source = { ...circleTemplate(), ownerId: 'user-1' };
  const existingDuplicate = {
    ...source,
    id: 'circle-2',
    payload: { parameters: { radiusMm: 25 }, primitive: 'circle' }
  };
  getDoc.mockImplementation(async (reference) => {
    if (reference.path.endsWith('/circle-1')) return { exists: () => true, data: () => source };
    return { exists: () => true, data: () => existingDuplicate };
  });

  const duplicate = await duplicateStoredGeometryTemplate('user-1', 'circle-1', {
    firestore: api,
    targetTemplateId: 'circle-2'
  });

  expect(duplicate).toEqual(existingDuplicate);
  expect(setDoc).not.toHaveBeenCalled();
});

test('rejects a stable-target duplicate when the stored content differs', async () => {
  const { api } = makeFirestore();
  const source = { ...circleTemplate(), ownerId: 'user-1' };
  const differentTarget = { ...source, id: 'circle-2', name: 'Different' };
  getDoc.mockImplementation(async (reference) => {
    if (reference.path.endsWith('/circle-1')) return { exists: () => true, data: () => source };
    return { exists: () => true, data: () => differentTarget };
  });

  await expect(duplicateStoredGeometryTemplate('user-1', 'circle-1', {
    firestore: api,
    targetTemplateId: 'circle-2'
  })).rejects.toMatchObject({ code: 'geometry-template-conflict' });
  expect(setDoc).not.toHaveBeenCalled();
});

test('does not write when a stored record has the wrong owner', async () => {
  const { api } = makeFirestore();
  getDoc.mockResolvedValue({
    exists: () => true,
    data: () => ({ ...circleTemplate(), ownerId: 'other-user' })
  });

  await expect(getGeometryTemplate('user-1', 'circle-1', { firestore: api })).rejects.toThrow(/owner|propiet/i);
  expect(setDoc).not.toHaveBeenCalled();
});

test('does not write when duplicating a missing source template', async () => {
  const { api } = makeFirestore();

  await expect(duplicateStoredGeometryTemplate('user-1', 'missing-template', {
    firestore: api,
    targetTemplateId: 'circle-2'
  })).rejects.toMatchObject({ code: 'geometry-template-not-found' });
  expect(setDoc).not.toHaveBeenCalled();
});
