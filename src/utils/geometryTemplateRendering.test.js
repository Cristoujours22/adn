import { renderGeometryTemplate } from './geometryTemplateRendering';

const makePieceTemplate = () => ({
  id: 'piece-l',
  schemaVersion: 1,
  templateVersion: 1,
  name: 'Pieza L',
  kind: 'piece-contour',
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
      { id: 'top', startPointId: 'p-1', endPointId: 'p-2', kind: 'line' },
      { id: 'right', startPointId: 'p-2', endPointId: 'p-3', kind: 'line' },
      { id: 'inner-top', startPointId: 'p-3', endPointId: 'p-4', kind: 'line' },
      { id: 'inner-left', startPointId: 'p-4', endPointId: 'p-5', kind: 'line' },
      { id: 'bottom', startPointId: 'p-5', endPointId: 'p-6', kind: 'line' },
      { id: 'left', startPointId: 'p-6', endPointId: 'p-1', kind: 'line' }
    ]
  }
});

const makeServiceTemplate = (primitive, parameters) => ({
  id: `${primitive}-1`,
  schemaVersion: 1,
  templateVersion: 1,
  name: primitive,
  kind: 'service-geometry',
  payload: { primitive, parameters }
});

describe('renderGeometryTemplate', () => {
  test('renders a real six-point L contour as a closed, labelled path', () => {
    const result = renderGeometryTemplate(makePieceTemplate(), {
      widthMm: 2400,
      heightMm: 1800,
      viewport: { width: 520, height: 400 }
    });

    expect(result.ok).toBe(true);
    expect(result.kind).toBe('piece-contour');
    expect(result.points).toHaveLength(6);
    expect(result.segments).toHaveLength(6);
    expect(result.segments.map((segment) => segment.id)).toEqual([
      'top', 'right', 'inner-top', 'inner-left', 'bottom', 'left'
    ]);
    expect(result.segments.every((segment) => segment.label)).toBe(true);
    expect(result.closed).toBe(true);
    expect(result.path).toMatch(/^M /);
    expect(result.path).toMatch(/Z$/);
    expect(result.points[2].x).not.toBe(result.points[3].x);
    expect(result.points[3].y).toBe(result.points[2].y);
  });

  test('scales normalized points into a fitted physical viewport', () => {
    const result = renderGeometryTemplate(makePieceTemplate(), {
      widthMm: 1000,
      heightMm: 500,
      viewport: { width: 500, height: 250 }
    });

    expect(result.scale).toBe(0.5);
    expect(result.points[1]).toEqual(expect.objectContaining({ x: 500, y: 0, xMm: 1000, yMm: 0 }));
    expect(result.points[4]).toEqual(expect.objectContaining({ x: 250, y: 250, xMm: 500, yMm: 500 }));
    expect(result.viewBox).toBe('0 0 500 250');
  });

  test('renders circle radius and diameter parameters consistently', () => {
    const radius = renderGeometryTemplate(makeServiceTemplate('circle', { radiusMm: 100 }), {
      widthMm: 600,
      heightMm: 400,
      viewport: { width: 600, height: 400 }
    });
    const diameter = renderGeometryTemplate(makeServiceTemplate('circle', { diameterMm: 200 }), {
      widthMm: 600,
      heightMm: 400,
      viewport: { width: 600, height: 400 }
    });

    expect(radius.geometry).toEqual(expect.objectContaining({ radiusMm: 100, diameterMm: 200, r: 100 }));
    expect(diameter.geometry).toEqual(expect.objectContaining({ radiusMm: 100, diameterMm: 200, r: 100 }));

    const fitted = renderGeometryTemplate(makeServiceTemplate('circle', { diameterMm: 200 }), {
      widthMm: 600,
      heightMm: 400,
      viewport: { width: 300, height: 200 }
    });
    expect(fitted.scale).toBe(0.5);
    expect(fitted.geometry).toEqual(expect.objectContaining({ radiusMm: 100, r: 50 }));
  });

  test('renders rounded corners with physically scaled and clamped radius', () => {
    const result = renderGeometryTemplate(makeServiceTemplate('rounded-corners', { radiusMm: 500 }), {
      widthMm: 600,
      heightMm: 400,
      viewport: { width: 600, height: 400 }
    });

    expect(result.geometry.radiusMm).toBe(200);
    expect(result.geometry.radius).toBe(200);
    expect(result.path).toContain('A 200 200');
  });

  test('renders chamfers with physically scaled and clamped size', () => {
    const result = renderGeometryTemplate(makeServiceTemplate('chamfer', { sizeMm: 500 }), {
      widthMm: 600,
      heightMm: 400,
      viewport: { width: 600, height: 400 }
    });

    expect(result.geometry.sizeMm).toBe(200);
    expect(result.geometry.size).toBe(200);
    expect(result.path).toMatch(/^M /);
    expect(result.path).toMatch(/Z$/);
  });

  test('fails safely for invalid or unsupported templates and dimensions', () => {
    expect(renderGeometryTemplate(null, { widthMm: 100, heightMm: 100 })).toEqual(expect.objectContaining({
      ok: false,
      status: 'invalid'
    }));
    expect(renderGeometryTemplate({ kind: 'unsupported' }, { widthMm: 100, heightMm: 100 })).toEqual(
      expect.objectContaining({ ok: false, status: 'unsupported' })
    );
    expect(renderGeometryTemplate(makePieceTemplate(), { widthMm: 0, heightMm: 100 })).toEqual(
      expect.objectContaining({ ok: false, status: 'invalid' })
    );
  });
});
