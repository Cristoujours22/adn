jest.mock('firebase/firestore', () => ({
  collection: jest.fn(),
  doc: jest.fn(),
  getDocs: jest.fn(),
  getDoc: jest.fn(),
  setDoc: jest.fn(),
  deleteDoc: jest.fn()
}));

jest.mock('../credenciales', () => ({ db: { name: 'default-db' } }));

import { collection, deleteDoc, doc, getDoc, getDocs, setDoc } from 'firebase/firestore';
import {
  deleteGeometryTemplate,
  duplicateStoredGeometryTemplate,
  getGeometryTemplate,
  listGeometryTemplates,
  saveGeometryTemplate
} from './geometryTemplatePersistence';

const makeFirestore = () => {
  const db = { name: 'injected-db' };
  const api = { db, collection, doc, getDocs, getDoc, setDoc, deleteDoc };
  collection.mockImplementation((_db, ...path) => ({ path: path.join('/') }));
  doc.mockImplementation((_db, ...path) => ({ path: path.join('/') }));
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

  expect(doc).toHaveBeenCalledWith(api.db, 'userGeometryTemplates', 'user-1', 'templates', 'circle-1');
  expect(setDoc).toHaveBeenCalledWith(
    { path: 'userGeometryTemplates/user-1/templates/circle-1' },
    expect.objectContaining({ id: 'circle-1', ownerId: 'user-1', templateVersion: 1 })
  );
  expect(saved).toEqual(expect.objectContaining({ id: 'circle-1', ownerId: 'user-1' }));
  expect(input.ownerId).toBeUndefined();
});

test('rejects invalid or wrong-owner input before any Firestore write and preserves input', async () => {
  const { api } = makeFirestore();
  const input = circleTemplate({ ownerId: 'attacker', payload: { primitive: 'freehand' } });
  const snapshot = JSON.stringify(input);

  await expect(saveGeometryTemplate('user-1', input, { firestore: api })).rejects.toThrow();

  expect(setDoc).not.toHaveBeenCalled();
  expect(JSON.stringify(input)).toBe(snapshot);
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

test('deletes only from the authenticated owner path', async () => {
  const { api, db } = makeFirestore();

  await deleteGeometryTemplate('user-1', 'circle-1', { firestore: api });

  expect(deleteDoc).toHaveBeenCalledWith({ path: 'userGeometryTemplates/user-1/templates/circle-1' });
  expect(doc).toHaveBeenCalledWith(db, 'userGeometryTemplates', 'user-1', 'templates', 'circle-1');
});

test('duplicates a stored template with a new id and deep-copied payload', async () => {
  const { api } = makeFirestore();
  const source = { ...circleTemplate(), ownerId: 'user-1' };
  getDoc.mockResolvedValue({ exists: () => true, data: () => source });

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

test('does not write when a stored record has the wrong owner', async () => {
  const { api } = makeFirestore();
  getDoc.mockResolvedValue({
    exists: () => true,
    data: () => ({ ...circleTemplate(), ownerId: 'other-user' })
  });

  await expect(getGeometryTemplate('user-1', 'circle-1', { firestore: api })).rejects.toThrow(/owner|propiet/i);
  expect(setDoc).not.toHaveBeenCalled();
});
