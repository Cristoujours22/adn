import { persistDespieceSnapshot } from './despiecePersistence';

const makeFirestore = ({ commit = jest.fn().mockResolvedValue(), history, defaults } = {}) => {
  const batch = { set: jest.fn(), commit };
  const api = {
    db: {},
    collection: jest.fn((db, name) => ({ db, name })),
    doc: jest.fn((...args) => ({ path: args.slice(1).join('/') || 'generated', id: 'generated-1' })),
    writeBatch: jest.fn(() => batch),
    addDoc: jest.fn(),
    history: history || jest.fn().mockResolvedValue(),
    defaults: defaults || jest.fn().mockResolvedValue()
  };
  return { api, batch };
};

const snapshot = { documentId: 'd-1', proyecto: 'P', cliente: 'C', despieces: [{ id: 'tab-1', filas: [] }], serviciosGuardados: [] };
const planWithProfile = {
  version: 1,
  rowId: 'row-1',
  piece: { quantity: 1, lengthMm: 600, widthMm: 400, edges: {} },
  groups: [{
    id: 'group-1',
    unitIndexes: [1],
    operations: [{
      id: 'operation-1',
      serviceId: 'CURVE',
      geometryId: 'rounded-corners',
      parameters: { radius: 80 },
      planProfile: {
        scope: 'outer-contour',
        mode: 'selectable',
        geometries: [{
          id: 'rounded-corners',
          label: 'Esquinas redondeadas',
          primitive: 'rounded-corners',
          parameters: []
        }]
      }
    }]
  }]
};

test('commits the project envelope through the authoritative primary batch', async () => {
  const { api, batch } = makeFirestore();
  const result = await persistDespieceSnapshot(snapshot, api, { history: api.history, defaults: api.defaults });

  expect(api.writeBatch).toHaveBeenCalledWith(api.db);
  expect(batch.set).toHaveBeenCalledWith(expect.objectContaining({ path: 'despieces/d-1' }), expect.objectContaining({ proyecto: 'P', cliente: 'C' }));
  expect(result).toEqual({ documentId: 'd-1', primary: 'committed', secondary: { history: 'ok', defaults: 'ok' }, retry: null });
});

test('generates the project document id when creating without documentId', async () => {
  const { api, batch } = makeFirestore();
  const createSnapshot = { proyecto: 'P', cliente: 'C', despieces: [], serviciosGuardados: [] };

  const result = await persistDespieceSnapshot(createSnapshot, api);

  expect(api.doc).toHaveBeenCalledWith(expect.objectContaining({ name: 'despieces' }));
  expect(batch.set).toHaveBeenCalledWith(expect.objectContaining({ id: 'generated-1' }), createSnapshot);
  expect(result.documentId).toBe('generated-1');
});

test('persists embedded service plans without their full runtime profile', async () => {
  const { api, batch } = makeFirestore();
  const projectSnapshot = {
    ...snapshot,
    despieces: [{ id: 'tab-1', filas: [{ id: 'row-1', servicePlan: planWithProfile }] }]
  };

  await persistDespieceSnapshot(projectSnapshot, api);

  const envelope = batch.set.mock.calls[0][1];
  const operation = envelope.despieces[0].filas[0].servicePlan.groups[0].operations[0];
  expect(operation.planProfile).toBeUndefined();
  expect(operation.geometryDefinition).toEqual(planWithProfile.groups[0].operations[0].planProfile.geometries[0]);
  expect(operation.parameters).toEqual({ radius: 80 });
  expect(projectSnapshot.despieces[0].filas[0].servicePlan.groups[0].operations[0].planProfile).toBeDefined();
});

test('rejects an oversized project before the primary Firestore write', async () => {
  const history = jest.fn().mockResolvedValue();
  const defaults = jest.fn().mockResolvedValue();
  const { api, batch } = makeFirestore({ history, defaults });
  const oversizedSnapshot = { ...snapshot, proyecto: 'x'.repeat(1024 * 1024) };

  await expect(persistDespieceSnapshot(oversizedSnapshot, api, { history, defaults })).rejects.toThrow(
    'El proyecto supera el límite de 1 MiB de Firestore y no puede guardarse.'
  );
  expect(api.writeBatch).not.toHaveBeenCalled();
  expect(batch.set).not.toHaveBeenCalled();
  expect(batch.commit).not.toHaveBeenCalled();
  expect(history).not.toHaveBeenCalled();
  expect(defaults).not.toHaveBeenCalled();
});

test('keeps primary commit and history ahead of later defaults work', async () => {
  const order = [];
  const batch = { set: jest.fn(() => order.push('batch.set')), commit: jest.fn(async () => order.push('commit')) };
  const history = jest.fn(async () => order.push('history'));
  const defaults = jest.fn(async () => order.push('defaults'));
  const api = {
    db: {},
    collection: jest.fn(() => ({ name: 'despieces' })),
    doc: jest.fn(() => ({ path: 'despieces/d-1', id: 'd-1' })),
    writeBatch: jest.fn(() => batch)
  };

  await persistDespieceSnapshot(snapshot, api, { history, defaults });

  expect(order).toEqual(['batch.set', 'commit', 'history', 'defaults']);
});

test('propagates primary failure and does not attempt secondary writes', async () => {
  const commit = jest.fn().mockRejectedValue(new Error('primary failed'));
  const { api } = makeFirestore({ commit });
  const localCommit = jest.fn();

  await expect(persistDespieceSnapshot(snapshot, api, { onPrimaryCommit: localCommit })).rejects.toThrow('primary failed');
  expect(localCommit).not.toHaveBeenCalled();
  expect(api.history).not.toHaveBeenCalled();
  expect(api.defaults).not.toHaveBeenCalled();
});

test('reports best-effort secondary failures with retry payload after primary commit', async () => {
  const history = jest.fn().mockRejectedValue(new Error('history failed'));
  const defaults = jest.fn().mockResolvedValue();
  const { api } = makeFirestore({ history, defaults });

  const result = await persistDespieceSnapshot(snapshot, api, { history, defaults });

  expect(result.secondary).toEqual({ history: 'failed', defaults: 'ok' });
  expect(result.retry).toEqual({ snapshot, failed: ['history'] });
});

test('reports default backup failure in the retry payload', async () => {
  const defaults = jest.fn().mockRejectedValue(new Error('defaults failed'));
  const { api } = makeFirestore({ defaults });

  const result = await persistDespieceSnapshot(snapshot, api, { defaults });

  expect(result.secondary).toEqual({ history: 'skipped', defaults: 'failed' });
  expect(result.retry).toEqual({ snapshot, failed: ['defaults'] });
});

test('reports skipped secondary writes without a retry payload', async () => {
  const { api } = makeFirestore();

  const result = await persistDespieceSnapshot(snapshot, api);

  expect(result.secondary).toEqual({ history: 'skipped', defaults: 'skipped' });
  expect(result.retry).toBeNull();
});

test('exposes local commit only after the primary batch resolves', async () => {
  const order = [];
  const commit = jest.fn(async () => order.push('primary'));
  const { api } = makeFirestore({ commit });
  await persistDespieceSnapshot(snapshot, api, { onPrimaryCommit: () => order.push('local') });
  expect(order).toEqual(['primary', 'local']);
});
