import {
  duplicateGeometryTemplate,
  validateGeometryTemplate,
  MAX_TEMPLATE_JSON_BYTES
} from './geometryTemplates';

const validPieceContour = () => ({
  id: 'piece-l-contour',
  schemaVersion: 1,
  templateVersion: 1,
  name: 'L contour',
  kind: 'piece-contour',
  ownerId: 'user-1',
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
  }
});

test('validates a normalized closed contour without mutating the caller', () => {
  const input = validPieceContour();
  const snapshot = JSON.stringify(input);

  const validated = validateGeometryTemplate(input);

  expect(validated).toEqual(input);
  expect(validated).not.toBe(input);
  expect(JSON.stringify(input)).toBe(snapshot);
});

test('accepts the supported service primitives with their specific millimetre parameters', () => {
  const parametersByPrimitive = {
    circle: { diameterMm: 50 },
    'rounded-corners': { radiusMm: 25 },
    chamfer: { sizeMm: 25 }
  };

  Object.entries(parametersByPrimitive).forEach(([primitive, parameters]) => {
    expect(validateGeometryTemplate({
      id: `${primitive}-1`,
      schemaVersion: 1,
      templateVersion: 1,
      name: primitive,
      kind: 'service-geometry',
      ownerId: 'user-1',
      payload: { primitive, parameters }
    })).toEqual(expect.objectContaining({ kind: 'service-geometry' }));
  });
});

test('normalizes a legacy chamfer radius to canonical size without mutating the caller', () => {
  const input = {
    id: 'chamfer-legacy',
    schemaVersion: 1,
    templateVersion: 1,
    name: 'Legacy chamfer',
    kind: 'service-geometry',
    ownerId: 'user-1',
    payload: { primitive: 'chamfer', parameters: { radiusMm: 25 } }
  };
  const snapshot = JSON.stringify(input);

  const validated = validateGeometryTemplate(input);

  expect(validated.payload.parameters).toEqual({ sizeMm: 25 });
  expect(JSON.stringify(input)).toBe(snapshot);
});

test.each([
  ['circle without a radius or diameter', 'circle', {}],
  ['circle with conflicting radius and diameter', 'circle', { radiusMm: 25, diameterMm: 50 }],
  ['circle with an unknown parameter', 'circle', { circumferenceMm: 25 }],
  ['rounded-corners with an unknown parameter', 'rounded-corners', { diameterMm: 25 }],
  ['chamfer with conflicting legacy and canonical parameters', 'chamfer', { radiusMm: 25, sizeMm: 25 }],
  ['chamfer with an unknown parameter', 'chamfer', { diameterMm: 25 }],
  ['rounded-corners without its radius', 'rounded-corners', {}],
  ['chamfer without its size', 'chamfer', {}],
  ['service parameter with zero value', 'circle', { radiusMm: 0 }],
  ['service parameter with negative value', 'chamfer', { sizeMm: -1 }],
  ['service parameter with non-finite value', 'rounded-corners', { radiusMm: Infinity }]
])('rejects %s', (_label, primitive, parameters) => {
  expect(() => validateGeometryTemplate({
    id: `invalid-${primitive}`,
    schemaVersion: 1,
    templateVersion: 1,
    name: 'Invalid service geometry',
    kind: 'service-geometry',
    ownerId: 'user-1',
    payload: { primitive, parameters }
  })).toThrow();
});

test('accepts reusable edge templates without operation targets and preserves later template versions', () => {
  expect(validateGeometryTemplate({
    id: 'edge-1',
    schemaVersion: 1,
    templateVersion: 2,
    name: 'Manual edge',
    kind: 'edge-treatment',
    ownerId: 'user-1',
    payload: { treatment: 'manual', parameters: { widthMm: 2 } }
  })).toEqual(expect.objectContaining({ kind: 'edge-treatment', templateVersion: 2 }));
});

test.each([
  ['out-of-range contour coordinates', () => ({
    ...validPieceContour(),
    payload: { ...validPieceContour().payload, points: [{ id: 'p-1', xRatio: 1.1, yRatio: 0 }] }
  })],
  ['unsupported primitive', () => ({
    id: 'bad-primitive', schemaVersion: 1, templateVersion: 1, name: 'Bad', kind: 'service-geometry',
    ownerId: 'user-1', payload: { primitive: 'freehand', parameters: { radiusMm: 2 } }
  })],
  ['non-finite parameter', () => ({
    id: 'bad-number', schemaVersion: 1, templateVersion: 1, name: 'Bad', kind: 'service-geometry',
    ownerId: 'user-1', payload: { primitive: 'circle', parameters: { radiusMm: Infinity } }
  })],
  ['operation edge targets in reusable template', () => ({
    id: 'bad-edge', schemaVersion: 1, templateVersion: 1, name: 'Bad', kind: 'edge-treatment',
    ownerId: 'user-1', payload: { treatment: 'manual', appliedEdgeTargets: ['segment-1'] }
  })]
])('rejects %s', (_label, makeTemplate) => {
  expect(() => validateGeometryTemplate(makeTemplate())).toThrow();
});

test('rejects sparse contour point and segment arrays deterministically', () => {
  const sparsePoints = validPieceContour();
  delete sparsePoints.payload.points[2];
  expect(() => validateGeometryTemplate(sparsePoints)).toThrow(/point 2/i);

  const sparseSegments = validPieceContour();
  delete sparseSegments.payload.segments[2];
  expect(() => validateGeometryTemplate(sparseSegments)).toThrow(/segment 2/i);
});

test('rejects unsafe JSON size before persistence can use the template', () => {
  const template = {
    ...validPieceContour(),
    name: 'x'.repeat(MAX_TEMPLATE_JSON_BYTES)
  };

  expect(() => validateGeometryTemplate(template)).toThrow(/size|tama|large|límite/i);
});

test('duplicates with a new stable id, version one, and independent payload data', () => {
  const source = validPieceContour();

  const copy = duplicateGeometryTemplate(source, 'piece-l-contour-copy');
  copy.payload.points[0].xRatio = 0.25;
  copy.name = 'L contour copy';

  expect(copy).toEqual(expect.objectContaining({
    id: 'piece-l-contour-copy',
    schemaVersion: 1,
    templateVersion: 1,
    ownerId: 'user-1'
  }));
  expect(copy.payload).not.toBe(source.payload);
  expect(source.payload.points[0].xRatio).toBe(0);
  expect(source.name).toBe('L contour');
  expect(copy).not.toBe(source);
});

test('does not accept a different owner during validation', () => {
  expect(() => validateGeometryTemplate(validPieceContour(), { ownerId: 'user-2' })).toThrow(/owner|propiet/i);
});
