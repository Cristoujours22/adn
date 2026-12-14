export const DEFAULT_VIEWPORT = Object.freeze({ width: 520, height: 400 });
const SUPPORTED_KINDS = new Set(['piece-contour', 'service-geometry']);
const SUPPORTED_SERVICE_PRIMITIVES = new Set(['circle', 'rounded-corners', 'chamfer']);
const SUPPORTED_CONTOUR_SEGMENT_KINDS = new Set(['line']);

const finitePositive = (value) => typeof value === 'number' && Number.isFinite(value) && value > 0;

const round = (value) => {
  const rounded = Number(Number(value).toFixed(6));
  return Object.is(rounded, -0) ? 0 : rounded;
};

const format = (value) => String(round(value));

const invalidResult = (status, reason) => ({
  ok: false,
  status,
  reason,
  geometry: null,
  path: null,
  points: [],
  segments: []
});

const normalizeViewport = (viewport) => {
  if (viewport === undefined || viewport === null) return DEFAULT_VIEWPORT;
  if (typeof viewport !== 'object') return null;
  const width = Number(viewport.width ?? viewport.widthPx);
  const height = Number(viewport.height ?? viewport.heightPx);
  if (!finitePositive(width) || !finitePositive(height)) return null;
  return { width: round(width), height: round(height) };
};

const normalizeRenderOptions = (dimensionsOrOptions, heightOrViewport, legacyViewport) => {
  if (typeof dimensionsOrOptions === 'number') {
    return {
      widthMm: dimensionsOrOptions,
      heightMm: heightOrViewport,
      viewport: legacyViewport
    };
  }
  if (!dimensionsOrOptions || typeof dimensionsOrOptions !== 'object' || Array.isArray(dimensionsOrOptions)) {
    return null;
  }
  return {
    widthMm: dimensionsOrOptions.widthMm ?? dimensionsOrOptions.physicalWidthMm,
    heightMm: dimensionsOrOptions.heightMm ?? dimensionsOrOptions.physicalHeightMm,
    viewport: dimensionsOrOptions.viewport === undefined ? heightOrViewport : dimensionsOrOptions.viewport
  };
};

const createFrame = (widthMm, heightMm, viewport) => {
  const scale = Math.min(viewport.width / widthMm, viewport.height / heightMm);
  const width = round(widthMm * scale);
  const height = round(heightMm * scale);
  return {
    scale: round(scale),
    x: round((viewport.width - width) / 2),
    y: round((viewport.height - height) / 2),
    width,
    height,
    right: round((viewport.width - width) / 2 + width),
    bottom: round((viewport.height - height) / 2 + height)
  };
};

const linePath = (start, end) => `M ${format(start.x)} ${format(start.y)} L ${format(end.x)} ${format(end.y)}`;

const contourPath = (points) => (
  `M ${format(points[0].x)} ${format(points[0].y)} ${points.slice(1).map((point) => `L ${format(point.x)} ${format(point.y)}`).join(' ')} Z`
);

const finiteRatio = (value) => typeof value === 'number' && Number.isFinite(value) && value >= 0 && value <= 1;

const validateContourTopology = (payload) => {
  if (!payload || payload.closed !== true || !Array.isArray(payload.points) || !Array.isArray(payload.segments)) {
    return 'The piece contour payload is incomplete.';
  }
  if (payload.points.length < 3 || payload.segments.length !== payload.points.length) {
    return 'The piece contour must have one segment for every ordered point.';
  }

  const pointIds = new Set();
  for (const point of payload.points) {
    if (!point || typeof point.id !== 'string' || !finiteRatio(point.xRatio) || !finiteRatio(point.yRatio)) {
      return 'The piece contour contains an invalid point.';
    }
    if (pointIds.has(point.id)) return 'The piece contour point ids must be unique.';
    pointIds.add(point.id);
  }

  const segmentIds = new Set();
  for (let index = 0; index < payload.segments.length; index += 1) {
    const segment = payload.segments[index];
    if (!segment || typeof segment.id !== 'string') {
      return 'The piece contour contains an invalid segment.';
    }
    if (segmentIds.has(segment.id)) return 'The piece contour segment ids must be unique.';
    segmentIds.add(segment.id);

    const expectedStartPointId = payload.points[index].id;
    const expectedEndPointId = payload.points[(index + 1) % payload.points.length].id;
    if (segment.startPointId !== expectedStartPointId || segment.endPointId !== expectedEndPointId) {
      return 'The piece contour segments must follow the ordered closed point list.';
    }
    const kind = segment.kind === undefined ? 'line' : segment.kind;
    if (!SUPPORTED_CONTOUR_SEGMENT_KINDS.has(kind)) {
      return 'The piece contour segment kind is not supported.';
    }
  }

  return null;
};

const renderPieceContour = (template, frame, widthMm, heightMm, viewport) => {
  const payload = template?.payload;
  const topologyError = validateContourTopology(payload);
  if (topologyError) return invalidResult('invalid', topologyError);

  const pointMap = new Map();
  const points = payload.points.map((point, index) => {
    if (!point || typeof point.id !== 'string' || !finiteRatio(point.xRatio) || !finiteRatio(point.yRatio)) {
      return null;
    }
    const renderedPoint = {
      id: point.id,
      label: `Punto ${point.id}`,
      xRatio: point.xRatio,
      yRatio: point.yRatio,
      xMm: round(point.xRatio * widthMm),
      yMm: round(point.yRatio * heightMm),
      x: round(frame.x + point.xRatio * frame.width),
      y: round(frame.y + point.yRatio * frame.height),
      index
    };
    pointMap.set(point.id, renderedPoint);
    return renderedPoint;
  });

  if (points.some((point) => !point)) {
    return invalidResult('invalid', 'The piece contour contains an invalid point.');
  }

  const segments = payload.segments.map((segment, index) => {
    const start = pointMap.get(segment?.startPointId);
    const end = pointMap.get(segment?.endPointId);
    if (!segment || typeof segment.id !== 'string' || !start || !end) return null;
    const label = typeof segment.label === 'string' && segment.label.trim()
      ? segment.label
      : `Segmento ${segment.id}`;
    return {
      id: segment.id,
      label,
      ariaLabel: label,
      kind: segment.kind === undefined ? 'line' : segment.kind,
      index,
      startPointId: start.id,
      endPointId: end.id,
      start,
      end,
      path: linePath(start, end)
    };
  });

  if (segments.some((segment) => !segment)) {
    return invalidResult('invalid', 'The piece contour contains an invalid segment.');
  }

  return {
    ok: true,
    status: 'ready',
    kind: 'piece-contour',
    templateId: template.id,
    templateName: template.name,
    viewport,
    viewBox: `0 0 ${format(viewport.width)} ${format(viewport.height)}`,
    widthMm,
    heightMm,
    scale: frame.scale,
    bounds: frame,
    closed: true,
    points,
    segments,
    path: contourPath(points),
    geometry: {
      type: 'path',
      primitive: 'piece-contour',
      path: contourPath(points)
    }
  };
};

const createRoundedPath = (frame, radius) => {
  const { x, y, width, height, right, bottom } = frame;
  return [
    `M ${format(x + radius)} ${format(y)}`,
    `H ${format(right - radius)}`,
    `A ${format(radius)} ${format(radius)} 0 0 1 ${format(right)} ${format(y + radius)}`,
    `V ${format(bottom - radius)}`,
    `A ${format(radius)} ${format(radius)} 0 0 1 ${format(right - radius)} ${format(bottom)}`,
    `H ${format(x + radius)}`,
    `A ${format(radius)} ${format(radius)} 0 0 1 ${format(x)} ${format(bottom - radius)}`,
    `V ${format(y + radius)}`,
    `A ${format(radius)} ${format(radius)} 0 0 1 ${format(x + radius)} ${format(y)}`,
    'Z'
  ].join(' ');
};

const createChamferPath = (frame, size) => {
  const { x, y, width, height, right, bottom } = frame;
  return [
    `M ${format(x + size)} ${format(y)}`,
    `H ${format(right - size)}`,
    `L ${format(right)} ${format(y + size)}`,
    `V ${format(bottom - size)}`,
    `L ${format(right - size)} ${format(bottom)}`,
    `H ${format(x + size)}`,
    `L ${format(x)} ${format(bottom - size)}`,
    `V ${format(y + size)}`,
    `L ${format(x + size)} ${format(y)}`,
    'Z'
  ].join(' ');
};

const renderServiceGeometry = (template, frame, widthMm, heightMm, viewport) => {
  const primitive = template?.payload?.primitive;
  const parameters = template?.payload?.parameters;
  if (!SUPPORTED_SERVICE_PRIMITIVES.has(primitive) || !parameters || typeof parameters !== 'object') {
    return invalidResult(
      SUPPORTED_SERVICE_PRIMITIVES.has(primitive) ? 'invalid' : 'unsupported',
      SUPPORTED_SERVICE_PRIMITIVES.has(primitive)
        ? 'The service geometry parameters are incomplete.'
        : 'The service geometry primitive is not supported.'
    );
  }

  const minimumDimensionMm = Math.min(widthMm, heightMm);
  const maximumParameterMm = minimumDimensionMm / 2;
  const rawRadiusMm = primitive === 'circle'
    ? parameters.radiusMm ?? (parameters.diameterMm / 2)
    : primitive === 'rounded-corners'
      ? parameters.radiusMm
      : parameters.sizeMm;
  if (!finitePositive(rawRadiusMm)) {
    return invalidResult('invalid', 'The service geometry parameter must be positive.');
  }

  const clampedMm = round(Math.min(rawRadiusMm, maximumParameterMm));
  const viewSize = round(clampedMm * frame.scale);
  const center = {
    x: round(frame.x + frame.width / 2),
    y: round(frame.y + frame.height / 2)
  };
  const common = {
    primitive,
    requestedMm: round(rawRadiusMm),
    clamped: clampedMm !== round(rawRadiusMm),
    scale: frame.scale
  };

  if (primitive === 'circle') {
    return {
      ok: true,
      status: 'ready',
      kind: 'service-geometry',
      templateId: template.id,
      templateName: template.name,
      primitive,
      viewport,
      viewBox: `0 0 ${format(viewport.width)} ${format(viewport.height)}`,
      widthMm,
      heightMm,
      scale: frame.scale,
      bounds: frame,
      path: null,
      points: [],
      segments: [],
      geometry: {
        type: 'circle',
        ...common,
        cx: center.x,
        cy: center.y,
        x: center.x,
        y: center.y,
        r: viewSize,
        radius: viewSize,
        radiusMm: clampedMm,
        diameter: round(viewSize * 2),
        diameterMm: round(clampedMm * 2)
      }
    };
  }

  const path = primitive === 'rounded-corners'
    ? createRoundedPath(frame, viewSize)
    : createChamferPath(frame, viewSize);
  const geometry = primitive === 'rounded-corners'
    ? {
      type: 'path',
      ...common,
      radius: viewSize,
      radiusMm: clampedMm
    }
    : {
      type: 'path',
      ...common,
      size: viewSize,
      sizeMm: clampedMm
    };

  return {
    ok: true,
    status: 'ready',
    kind: 'service-geometry',
    templateId: template.id,
    templateName: template.name,
    primitive,
    viewport,
    viewBox: `0 0 ${format(viewport.width)} ${format(viewport.height)}`,
    widthMm,
    heightMm,
    scale: frame.scale,
    bounds: frame,
    path,
    points: [],
    segments: [],
    geometry
  };
};

/**
 * Creates a deterministic, SVG-ready render model from a template.
 * Supported calls are `(template, { widthMm, heightMm, viewport })`,
 * `(template, widthMm, heightMm, viewport)`, and `(template, { widthMm, heightMm }, viewport)`;
 * physicalWidthMm/physicalHeightMm are accepted aliases. Viewport defaults to DEFAULT_VIEWPORT,
 * and an explicit options.viewport wins over a positional viewport when both are supplied.
 * Contour topology is validated before a ready model is returned. Coordinates are rounded to six
 * decimal places, and service radii/sizes are clamped to half the smaller physical dimension.
 */
export const renderGeometryTemplate = (template, dimensionsOrOptions = {}, heightOrViewport, legacyViewport) => {
  try {
    const options = normalizeRenderOptions(dimensionsOrOptions, heightOrViewport, legacyViewport);
    if (!options) {
      return invalidResult('invalid', 'Render options must be an object.');
    }
    const widthMm = Number(options.widthMm);
    const heightMm = Number(options.heightMm);
    const viewport = normalizeViewport(options.viewport);
    if (!finitePositive(widthMm) || !finitePositive(heightMm) || !viewport) {
      return invalidResult('invalid', 'Positive physical dimensions and a viewport are required.');
    }
    if (!template || typeof template !== 'object' || typeof template.kind !== 'string') {
      return invalidResult('invalid', 'A geometry template is required.');
    }
    if (!SUPPORTED_KINDS.has(template.kind)) {
      return invalidResult('unsupported', 'The geometry template kind is not supported.');
    }

    const frame = createFrame(widthMm, heightMm, viewport);
    if (template.kind === 'piece-contour') {
      return renderPieceContour(template, frame, widthMm, heightMm, viewport);
    }
    return renderServiceGeometry(template, frame, widthMm, heightMm, viewport);
  } catch (error) {
    return invalidResult('invalid', error instanceof Error ? error.message : 'The geometry template could not be rendered.');
  }
};

export const createGeometryTemplateRenderModel = renderGeometryTemplate;
export const getGeometryTemplateRenderModel = renderGeometryTemplate;
export const renderTemplateGeometry = renderGeometryTemplate;

export default renderGeometryTemplate;
