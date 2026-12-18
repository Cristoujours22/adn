import {
  applyServicePlanToDespieces,
  canOpenServicePlan,
  cloneServicePlan,
  compactServicePlan,
  createServicePlanSeed,
  mergeIdenticalPlanGroups,
  normalizePieceContourSnapshot,
  splitPlanUnits,
  synchronizeServicePlanWithRow,
  isEdgeTreatmentOperation
} from './servicePlans';

const services = [
  {
    nomenclatura: 'CURVE',
    nombreOriginal: 'Curva',
    aliases: ['curvado'],
    planProfile: {
      scope: 'outer-contour',
      mode: 'selectable',
      geometries: [
        {
          id: 'rounded-corners',
          label: 'Esquinas redondeadas',
          primitive: 'rounded-corners',
          parameters: []
        }
      ]
    }
  },
  {
    nomenclatura: 'HOLE',
    nombreOriginal: 'Perforación',
    aliases: ['perforacion', 'perforaciones']
  }
];

const row = (overrides = {}) => ({
  id: 'row_7',
  cant: '4',
  largo: '600',
  ancho: '600',
  detalle: 'Divisor curva y perforaciones x2',
  l1: '1',
  l2: '1',
  a1: '1',
  a2: '1',
  ...overrides
});

const contourSnapshot = (overrides = {}) => ({
  id: 'piece-l-contour',
  schemaVersion: 1,
  templateVersion: 2,
  name: 'Contorno L histórico',
  kind: 'piece-contour',
  ownerId: 'catalog-owner',
  payload: {
    closed: true,
    points: [
      { id: 'p-1', xRatio: 0, yRatio: 0 },
      { id: 'p-2', xRatio: 1, yRatio: 0 },
      { id: 'p-3', xRatio: 1, yRatio: 0.5 },
      { id: 'p-4', xRatio: 0.5, yRatio: 0.5 },
      { id: 'p-5', xRatio: 0.5, yRatio: 1 },
      { id: 'p-6', xRatio: 0, yRatio: 1 }
    ],
    segments: [
      { id: 's-1', startPointId: 'p-1', endPointId: 'p-2', kind: 'line' },
      { id: 's-2', startPointId: 'p-2', endPointId: 'p-3', kind: 'line' },
      { id: 's-3', startPointId: 'p-3', endPointId: 'p-4', kind: 'line' },
      { id: 's-4', startPointId: 'p-4', endPointId: 'p-5', kind: 'line' },
      { id: 's-5', startPointId: 'p-5', endPointId: 'p-6', kind: 'line' },
      { id: 's-6', startPointId: 'p-6', endPointId: 'p-1', kind: 'line' }
    ]
  },
  ...overrides
});

describe('service plan instances', () => {
  test('enables the detail menu for detected services or multiple physical pieces', () => {
    expect(canOpenServicePlan(row({ cant: 1, detalle: 'Divisor curva' }), services)).toBe(true);
    expect(canOpenServicePlan(row({ cant: 3, detalle: 'Divisor' }), services)).toBe(true);
    expect(canOpenServicePlan(row({ cant: 1, detalle: 'Divisor' }), services)).toBe(false);
  });

  test('assigns explicitly quantified services to the matching physical units', () => {
    const plan = createServicePlanSeed(row(), services);

    expect(plan).toMatchObject({
      version: 1,
      rowId: 'row_7',
      piece: {
        quantity: 4,
        lengthMm: 600,
        widthMm: 600,
        edges: { l1: '1', l2: '1', a1: '1', a2: '1' }
      }
    });
    expect(plan.groups.map((group) => group.unitIndexes)).toEqual([[1, 2], [3, 4]]);
    expect(plan.groups[0].operations).toEqual([
      expect.objectContaining({ serviceId: 'CURVE', detectedQuantity: 1, geometryId: null }),
      expect.objectContaining({ serviceId: 'HOLE', detectedQuantity: 2, geometryId: null })
    ]);
    expect(plan.groups[1].operations).toEqual([
      expect.objectContaining({ serviceId: 'CURVE', detectedQuantity: 1, geometryId: null })
    ]);
    expect(plan.groups[0].operations[0].planProfile).toEqual(services[0].planProfile);
    expect(plan.groups[0].operations[1].planProfile).toBeNull();
  });

  test('splits selected physical units with independent operation state', () => {
    const original = createServicePlanSeed(row(), services);
    const split = splitPlanUnits(original, [4]);

    expect(split.groups.map((group) => group.unitIndexes)).toEqual([[1, 2], [3], [4]]);
    split.groups[2].operations[0].parameters.radius = 80;
    expect(split.groups[1].operations[0].parameters).toEqual({});
  });

  test('compacts persisted plans to authored geometry without the full service profile', () => {
    const plan = createServicePlanSeed(row({ cant: 1, detalle: 'Divisor curva' }), services);
    const operation = plan.groups[0].operations[0];
    operation.geometryId = 'rounded-corners';
    operation.parameters = { radius: 80 };

    const compact = compactServicePlan(plan);

    expect(compact.groups[0].operations[0]).toEqual(expect.objectContaining({
      serviceId: 'CURVE',
      geometryId: 'rounded-corners',
      parameters: { radius: 80 },
      geometryDefinition: services[0].planProfile.geometries[0]
    }));
    expect(compact.groups[0].operations[0].planProfile).toBeUndefined();
    expect(plan.groups[0].operations[0].planProfile).toEqual(services[0].planProfile);
  });

  test('compacts a piece contour snapshot to its exact owner-free canonical shape', () => {
    const sourceContour = contourSnapshot();
    const plan = createServicePlanSeed(row({ cant: 1, detalle: 'Divisor curva' }), services);
    plan.piece.contourSnapshot = sourceContour;
    const sourceJson = JSON.stringify(plan);

    const compact = compactServicePlan(plan);

    expect(compact.piece.contourSnapshot).toEqual({
      id: 'piece-l-contour',
      schemaVersion: 1,
      templateVersion: 2,
      name: 'Contorno L histórico',
      kind: 'piece-contour',
      payload: sourceContour.payload
    });
    expect(compact.piece.contourSnapshot).not.toBe(sourceContour);
    expect(compact.piece.contourSnapshot.payload).not.toBe(sourceContour.payload);
    compact.piece.contourSnapshot.payload.points[0].xRatio = 0.25;
    expect(sourceContour.payload.points[0].xRatio).toBe(0);
    expect(JSON.stringify(plan)).toBe(sourceJson);
  });

  test('serializes a compact contour plan as an exact parsed object with byte-stable repeated compaction', () => {
    const plan = createServicePlanSeed(row({
      cant: 1,
      detalle: 'Divisor curva',
      contourSnapshot: contourSnapshot()
    }), services);
    const operation = plan.groups[0].operations[0];
    Object.assign(operation, {
      geometryId: 'rounded-corners',
      parameters: { radius: 80 },
      placement: { anchor: 'outer-contour', offsetMm: { x: 12, y: 34 } },
      metadata: { source: 'manual', revision: 3 }
    });

    const compact = compactServicePlan(plan);
    const compactJson = JSON.stringify(compact);

    expect(JSON.parse(compactJson)).toEqual({
      version: 1,
      rowId: 'row_7',
      piece: {
        quantity: 1,
        lengthMm: 600,
        widthMm: 600,
        edges: { l1: '1', l2: '1', a1: '1', a2: '1' },
        contourSnapshot: {
          id: 'piece-l-contour',
          schemaVersion: 1,
          templateVersion: 2,
          name: 'Contorno L histórico',
          kind: 'piece-contour',
          payload: contourSnapshot().payload
        }
      },
      groups: [{
        id: 'group-1',
        unitIndexes: [1],
        operations: [{
          id: 'operation-1',
          serviceId: 'CURVE',
          detectedQuantity: 1,
          hasExplicitQuantity: false,
          geometryId: 'rounded-corners',
          parameters: { radius: 80 },
          placement: { anchor: 'outer-contour', offsetMm: { x: 12, y: 34 } },
          metadata: { source: 'manual', revision: 3 },
          geometryDefinition: {
            id: 'rounded-corners',
            label: 'Esquinas redondeadas',
            primitive: 'rounded-corners',
            parameters: []
          }
        }]
      }]
    });
    expect(JSON.stringify(compactServicePlan(JSON.parse(compactJson)))).toBe(compactJson);
  });

  test('keeps contour compaction from dropping piece or authored operation fields', () => {
    const plan = createServicePlanSeed(row({
      cant: 2,
      l1: 'B',
      l2: 'C',
      a1: 'A',
      a2: 'D',
      contourSnapshot: contourSnapshot()
    }), services);
    const operation = plan.groups[0].operations[0];
    operation.geometryId = 'rounded-corners';
    operation.parameters = { radius: 80, corner: 'top-right' };
    operation.placement = { anchor: 'outer-contour', offsetMm: { x: 12, y: 34 }, rotationDeg: 90 };
    operation.metadata = { source: 'manual', revision: 3 };

    const compact = compactServicePlan(plan);

    expect(compact.piece).toMatchObject({
      quantity: 2,
      lengthMm: 600,
      widthMm: 600,
      edges: { l1: 'B', l2: 'C', a1: 'A', a2: 'D' },
      contourSnapshot: expect.objectContaining({ kind: 'piece-contour' })
    });
    expect(compact.groups[0].operations[0]).toEqual({
      id: 'operation-1',
      serviceId: 'CURVE',
      detectedQuantity: 1,
      hasExplicitQuantity: false,
      geometryId: 'rounded-corners',
      parameters: { radius: 80, corner: 'top-right' },
      placement: { anchor: 'outer-contour', offsetMm: { x: 12, y: 34 }, rotationDeg: 90 },
      metadata: { source: 'manual', revision: 3 },
      geometryDefinition: {
        id: 'rounded-corners',
        label: 'Esquinas redondeadas',
        primitive: 'rounded-corners',
        parameters: []
      }
    });
  });

  test('keeps legacy plans without a contour snapshot unchanged for rectangle fallback', () => {
    const plan = createServicePlanSeed(row({ cant: 1, detalle: 'Divisor curva' }), services);

    const compact = compactServicePlan(plan);
    const synchronized = synchronizeServicePlanWithRow(
      compact,
      row({ cant: 1, largo: '800', ancho: '500', detalle: 'Divisor curva' }),
      services
    );

    expect(compact.piece).not.toHaveProperty('contourSnapshot');
    expect(synchronized.piece).not.toHaveProperty('contourSnapshot');
    expect(synchronized.piece).toMatchObject({ quantity: 1, lengthMm: 800, widthMm: 500 });
  });

  test.each([
    ['unsupported kind', { kind: 'service-geometry' }],
    ['invalid topology', { payload: { ...contourSnapshot().payload, segments: [] } }]
  ])('rejects %s without mutating authored input', (_label, changes) => {
    const invalid = contourSnapshot(changes);
    const sourceJson = JSON.stringify(invalid);

    expect(() => normalizePieceContourSnapshot(invalid)).toThrow(/piece-contour|topolog|segment/i);
    expect(JSON.stringify(invalid)).toBe(sourceJson);
  });

  test('preserves and replaces contour snapshots during row synchronization', () => {
    const savedContour = contourSnapshot();
    const replacement = contourSnapshot({
      id: 'piece-rectangle',
      name: 'Contorno rectangular',
      payload: {
        closed: true,
        points: [
          { id: 'p-1', xRatio: 0, yRatio: 0 },
          { id: 'p-2', xRatio: 1, yRatio: 0 },
          { id: 'p-3', xRatio: 1, yRatio: 1 },
          { id: 'p-4', xRatio: 0, yRatio: 1 }
        ],
        segments: [
          { id: 's-1', startPointId: 'p-1', endPointId: 'p-2', kind: 'line' },
          { id: 's-2', startPointId: 'p-2', endPointId: 'p-3', kind: 'line' },
          { id: 's-3', startPointId: 'p-3', endPointId: 'p-4', kind: 'line' },
          { id: 's-4', startPointId: 'p-4', endPointId: 'p-1', kind: 'line' }
        ]
      }
    });
    const existing = createServicePlanSeed(row({ cant: 1, detalle: 'Divisor curva' }), services);
    existing.piece.contourSnapshot = normalizePieceContourSnapshot(savedContour);

    const preserved = synchronizeServicePlanWithRow(
      existing,
      row({ cant: 2, largo: '800', detalle: 'Divisor curva' }),
      services
    );
    const replaced = synchronizeServicePlanWithRow(
      preserved,
      row({ cant: 2, contourSnapshot: replacement, detalle: 'Divisor curva' }),
      services
    );

    expect(preserved.piece.contourSnapshot).toEqual(normalizePieceContourSnapshot(savedContour));
    expect(preserved.piece.contourSnapshot).not.toBe(existing.piece.contourSnapshot);
    expect(replaced.piece.contourSnapshot).toEqual(normalizePieceContourSnapshot(replacement));
  });

  test('represents explicit contour removal without resurrecting the saved snapshot', () => {
    const existing = createServicePlanSeed(row({ cant: 1, detalle: 'Divisor curva' }), services);
    existing.piece.contourSnapshot = normalizePieceContourSnapshot(contourSnapshot());

    const removed = synchronizeServicePlanWithRow(
      existing,
      row({ cant: 1, contourSnapshot: null, detalle: 'Divisor curva' }),
      services
    );
    const synchronizedAgain = synchronizeServicePlanWithRow(
      removed,
      row({ cant: 1, detalle: 'Divisor curva' }),
      services
    );

    expect(removed.piece).toHaveProperty('contourSnapshot', null);
    expect(synchronizedAgain.piece).toHaveProperty('contourSnapshot', null);
  });

  test('rehydrates the current profile while preserving saved authored geometry', () => {
    const saved = createServicePlanSeed(row({ cant: 1, detalle: 'Divisor curva' }), services);
    saved.groups[0].operations[0].geometryId = 'rounded-corners';
    saved.groups[0].operations[0].parameters = { radius: 80 };
    const compact = compactServicePlan(saved);
    const changedServices = [{
      ...services[0],
      planProfile: {
        ...services[0].planProfile,
        geometries: [{
          ...services[0].planProfile.geometries[0],
          label: 'Esquinas modificadas',
          primitive: 'chamfer'
        }]
      }
    }];

    const runtime = synchronizeServicePlanWithRow(compact, row({ cant: 1, detalle: 'Divisor curva' }), changedServices);
    const operation = runtime.groups[0].operations[0];

    expect(operation).toMatchObject({
      serviceId: 'CURVE',
      geometryId: 'rounded-corners',
      parameters: { radius: 80 },
      geometryDefinition: services[0].planProfile.geometries[0]
    });
    expect(operation.planProfile.geometries).toEqual([services[0].planProfile.geometries[0]]);
  });

  test('synchronizes piece dimensions and quantity while preserving configured geometry', () => {
    const existing = createServicePlanSeed(row({ cant: '2', detalle: 'Divisor curva' }), services);
    existing.groups[0].operations[0].geometryId = 'rounded-corners';
    existing.groups[0].operations[0].parameters.radius = 80;

    const synchronized = synchronizeServicePlanWithRow(
      existing,
      row({ cant: '4', largo: '800', ancho: '500', detalle: 'Divisor curva' }),
      services
    );

    expect(synchronized.piece).toMatchObject({ quantity: 4, lengthMm: 800, widthMm: 500 });
    expect(synchronized.groups[0].unitIndexes).toEqual([1, 2, 3, 4]);
    expect(synchronized.groups[0].operations[0]).toMatchObject({
      serviceId: 'CURVE',
      geometryId: 'rounded-corners',
      parameters: { radius: 80 }
    });
  });

  test('preserves saved group and operation identity during public reconciliation', () => {
    const existing = createServicePlanSeed(row({ cant: '2', detalle: 'Divisor curva' }), services);
    existing.groups[0].id = 'saved-group';
    existing.groups[0].operations[0].id = 'saved-operation';

    const synchronized = synchronizeServicePlanWithRow(existing, row({ cant: '2', detalle: 'Divisor curva' }), services);

    expect(synchronized.groups[0].id).toBe('saved-group');
    expect(synchronized.groups[0].operations[0].id).toBe('saved-operation');
  });

  test('keeps explicit service ownership when synchronizing a saved plan', () => {
    const synchronized = synchronizeServicePlanWithRow(
      createServicePlanSeed(row(), services),
      row(),
      services
    );

    expect(synchronized.groups.map((group) => ({
      units: group.unitIndexes,
      services: group.operations.map((operation) => operation.serviceId)
    }))).toEqual([
      { units: [1, 2], services: ['CURVE', 'HOLE'] },
      { units: [3, 4], services: ['CURVE'] }
    ]);
  });

  test('removes stale units and service operations when the source row changes', () => {
    const existing = splitPlanUnits(createServicePlanSeed(row(), services), [4]);
    existing.groups[1].operations[0].geometryId = 'rounded-corners';

    const synchronized = synchronizeServicePlanWithRow(
      existing,
      row({ cant: '2', detalle: 'Divisor perforaciones x2' }),
      services
    );

    expect(synchronized.groups.map((group) => group.unitIndexes)).toEqual([[1, 2]]);
    expect(synchronized.groups[0].operations).toEqual([
      expect.objectContaining({ serviceId: 'HOLE', detectedQuantity: 2 })
    ]);
  });

  test('clones copied plans so later edits cannot mutate the source row', () => {
    const source = createServicePlanSeed(row(), services);
    const copy = cloneServicePlan(source);

    copy.groups[0].operations[0].parameters.radius = 90;
    expect(source.groups[0].operations[0].parameters).toEqual({});
  });

  test('persists by stable row id when row positions change while the editor is open', () => {
    const targetRow = row();
    const original = [
      { id: 'tab-1', filas: [row({ id: 'row_8', detalle: 'Fila insertada' }), targetRow] },
      { id: 'tab-2', filas: [row({ id: 'row_9' })] }
    ];
    const plan = createServicePlanSeed(targetRow, services);
    const result = applyServicePlanToDespieces(original, 'tab-1', 0, plan);

    expect(result[0].filas[0]).toBe(original[0].filas[0]);
    expect(result[0].filas[1].servicePlan).toEqual(plan);
    expect(result[1]).toBe(original[1]);
    expect(targetRow.servicePlan).toBeUndefined();
  });

  test('merges groups again only when their geometry state is identical', () => {
    const split = splitPlanUnits(createServicePlanSeed(row({ detalle: 'Divisor curva' }), services), [4]);
    expect(mergeIdenticalPlanGroups(split).groups.map((group) => group.unitIndexes)).toEqual([
      [1, 2, 3, 4]
    ]);

    const changed = splitPlanUnits(createServicePlanSeed(row({ detalle: 'Divisor curva' }), services), [4]);
    changed.groups[1].operations[0].geometryId = 'rounded-corners';
    changed.groups[1].operations[0].parameters.radius = 80;

    expect(mergeIdenticalPlanGroups(changed).groups.map((group) => group.unitIndexes)).toEqual([
      [1, 2, 3],
      [4]
    ]);
  });

  test('classifies real edge scopes and edge primitives without exposing regular geometries', () => {
    expect(isEdgeTreatmentOperation({ planProfile: { scope: 'edge' } })).toBe(true);
    expect(isEdgeTreatmentOperation({ planProfile: { scope: 'internal-edge' } })).toBe(true);
    expect(isEdgeTreatmentOperation({
      planProfile: { scope: 'edge-treatment' },
      edgeTargets: []
    })).toBe(true);
    expect(isEdgeTreatmentOperation({ planProfile: { scope: 'edge-treatment' } })).toBe(false);
    expect(isEdgeTreatmentOperation({
      planProfile: {
        scope: 'outer-contour',
        geometries: [{ id: 'rounded', primitive: 'rounded-corners' }]
      },
      geometryId: 'rounded'
    })).toBe(false);
    expect(isEdgeTreatmentOperation({
      planProfile: {
        scope: 'edge',
        geometries: [{ id: 'edge-treatment', primitive: 'edge-treatment' }]
      },
      geometryId: 'edge-treatment'
    })).toBe(true);
  });

  test('preserves edge targets and historical geometry when the reusable profile is unavailable', () => {
    const saved = createServicePlanSeed(row({ cant: 1, detalle: 'Divisor curva' }), services);
    const operation = saved.groups[0].operations[0];
    operation.geometryId = 'rounded-corners';
    operation.parameters = { radius: 80 };
    operation.edgeTargets = ['s-2', 's-4'];

    const compact = compactServicePlan(saved);
    const synchronized = synchronizeServicePlanWithRow(
      compact,
      row({ cant: 1, detalle: 'Divisor curva' }),
      [{ ...services[0], planProfile: undefined }]
    );
    const synchronizedOperation = synchronized.groups[0].operations[0];

    expect(compact.groups[0].operations[0]).toEqual(expect.objectContaining({
      edgeTargets: ['s-2', 's-4'],
      geometryDefinition: services[0].planProfile.geometries[0]
    }));
    expect(synchronizedOperation).toEqual(expect.objectContaining({
      geometryId: 'rounded-corners',
      parameters: { radius: 80 },
      edgeTargets: ['s-2', 's-4'],
      geometryDefinition: services[0].planProfile.geometries[0]
    }));
    expect(synchronizedOperation.planProfile).toEqual({
      geometries: [services[0].planProfile.geometries[0]]
    });
  });
});
