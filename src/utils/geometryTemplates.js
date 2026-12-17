export const TEMPLATE_SCHEMA_VERSION = 1;
export const INITIAL_TEMPLATE_VERSION = 1;
export const TEMPLATE_KINDS = Object.freeze([
  'piece-contour',
  'service-geometry',
  'edge-treatment'
]);
export const SERVICE_GEOMETRY_PRIMITIVES = Object.freeze([
  'circle',
  'rounded-corners',
  'chamfer'
]);
export const MAX_TEMPLATE_JSON_BYTES = 64 * 1024;
export const MAX_TEMPLATE_ID_LENGTH = 128;
export const MAX_TEMPLATE_NAME_LENGTH = 160;
export const MAX_CONTOUR_POINTS = 2000;
export const MAX_PARAMETER_COUNT = 32;
export const MAX_PHYSICAL_PARAMETER_MM = 1000000;

const TEMPLATE_ID_PATTERN = /^[A-Za-z0-9](?:[A-Za-z0-9_-]{0,127})$/;
const OWNER_ID_PATTERN = /^[^/\\]{1,128}$/;
const FORBIDDEN_EDGE_STATE_KEYS = new Set([
  'appliedEdgeTargets',
  'edgeTargets',
  'selectedEdges',
  'selectedSegmentIds',
  'operationState',
  'targets'
]);

const validationError = (message, code = 'invalid-geometry-template') => {
  const error = new Error(message);
  error.code = code;
  return error;
};

const isPlainObject = (value) => {
  if (value === null || typeof value !== 'object') return false;
  const prototype = Object.getPrototypeOf(value);
  return prototype === Object.prototype || prototype === null;
};

const utf8ByteLength = (value) => {
  if (typeof TextEncoder !== 'undefined') return new TextEncoder().encode(value).length;
  return encodeURIComponent(value).replace(/%[0-9A-F]{2}|./g, 'x').length;
};

const cloneJson = (value, ancestors = new Set()) => {
  if (value === null || typeof value === 'string' || typeof value === 'boolean') return value;
  if (typeof value === 'number') {
    if (!Number.isFinite(value)) throw validationError('Template JSON numbers must be finite.');
    return value;
  }
  if (typeof value !== 'object' || (!Array.isArray(value) && !isPlainObject(value))) {
    throw validationError('Template data must contain only plain JSON values.');
  }
  if (ancestors.has(value)) throw validationError('Template data must not contain cyclic references.');

  ancestors.add(value);
  let result;
  if (Array.isArray(value)) {
    result = value.map((entry) => cloneJson(entry, ancestors));
  } else {
    result = {};
    Object.entries(value).forEach(([key, entry]) => {
      if (key === '__proto__' || key === 'constructor' || key === 'prototype') {
        throw validationError('Template data contains an unsafe object key.');
      }
      result[key] = cloneJson(entry, ancestors);
    });
  }
  ancestors.delete(value);
  return result;
};

const assertObjectKeys = (value, allowedKeys, label) => {
  Object.keys(value).forEach((key) => {
    if (!allowedKeys.has(key)) {
      throw validationError(`${label} contains unsupported field "${key}".`);
    }
  });
};

const assertNonEmptyString = (value, label, maxLength = 160) => {
  if (typeof value !== 'string' || value.trim().length === 0 || value.length > maxLength) {
    throw validationError(`${label} must be a non-empty string of at most ${maxLength} characters.`);
  }
  return value;
};

export const assertGeometryTemplateId = (value, label = 'Template id') => {
  if (typeof value !== 'string' || !TEMPLATE_ID_PATTERN.test(value) || value.length > MAX_TEMPLATE_ID_LENGTH) {
    throw validationError(`${label} must be a safe stable identifier.`);
  }
  return value;
};

const assertOwnerId = (value) => {
  if (typeof value !== 'string' || !OWNER_ID_PATTERN.test(value)) {
    throw validationError('Template owner must be a safe authenticated user id.', 'geometry-template-owner-mismatch');
  }
  return value;
};

const assertFiniteRatio = (value, label) => {
  if (typeof value !== 'number' || !Number.isFinite(value) || value < 0 || value > 1) {
    throw validationError(`${label} must be a finite number between 0 and 1.`);
  }
  return value;
};

const validateNumericParameters = (parameters, label) => {
  if (!isPlainObject(parameters)) {
    throw validationError(`${label} parameters must be a plain JSON object.`);
  }
  const keys = Object.keys(parameters);
  if (keys.length === 0 || keys.length > MAX_PARAMETER_COUNT) {
    throw validationError(`${label} parameters have an unsafe number of entries.`);
  }
  keys.forEach((key) => {
    const value = parameters[key];
    if (!/^[A-Za-z][A-Za-z0-9_]*$/.test(key)) {
      throw validationError(`${label} parameter names must be safe identifiers.`);
    }
    if (typeof value !== 'number' || !Number.isFinite(value) || value <= 0 || value > MAX_PHYSICAL_PARAMETER_MM) {
      throw validationError(`${label} parameter "${key}" must be a finite positive millimetre value.`);
    }
  });
};

const validateServiceGeometryParameters = (primitive, parameters) => {
  if (!isPlainObject(parameters)) {
    throw validationError('service-geometry parameters must be a plain JSON object.');
  }
  const keys = Object.keys(parameters);
  const allowedKeys = primitive === 'circle'
    ? new Set(['radiusMm', 'diameterMm'])
    : new Set(primitive === 'chamfer' ? ['sizeMm', 'radiusMm'] : ['radiusMm']);
  if (keys.length !== 1 || keys.some((key) => !allowedKeys.has(key))) {
    throw validationError(`service-geometry ${primitive} requires exactly its supported millimetre parameter.`);
  }
  const key = keys[0];
  const value = parameters[key];
  if (typeof value !== 'number' || !Number.isFinite(value) || value <= 0 || value > MAX_PHYSICAL_PARAMETER_MM) {
    throw validationError(`service-geometry parameter "${key}" must be a finite positive millimetre value.`);
  }
  return primitive === 'chamfer' && key === 'radiusMm' ? { sizeMm: value } : parameters;
};

const assertDensePlainObject = (values, index, label) => {
  if (!Object.prototype.hasOwnProperty.call(values, index) || !isPlainObject(values[index])) {
    throw validationError(`${label} ${index} must be a plain JSON object.`);
  }
  return values[index];
};

const validatePieceContourPayload = (payload) => {
  if (!isPlainObject(payload)) throw validationError('piece-contour payload must be a plain JSON object.');
  assertObjectKeys(payload, new Set(['closed', 'points', 'segments']), 'piece-contour payload');
  if (payload.closed !== true) throw validationError('piece-contour payload must be closed.');
  if (!Array.isArray(payload.points) || payload.points.length < 3 || payload.points.length > MAX_CONTOUR_POINTS) {
    throw validationError('piece-contour must contain a safe ordered list of at least three points.');
  }
  if (!Array.isArray(payload.segments) || payload.segments.length !== payload.points.length) {
    throw validationError('piece-contour must contain one ordered segment for every point.');
  }

  const pointIds = new Set();
  for (let index = 0; index < payload.points.length; index += 1) {
    const point = assertDensePlainObject(payload.points, index, 'piece-contour point');
    assertObjectKeys(point, new Set(['id', 'xRatio', 'yRatio']), `piece-contour point ${index}`);
    assertGeometryTemplateId(point.id, `piece-contour point ${index} id`);
    if (pointIds.has(point.id)) throw validationError('piece-contour point ids must be unique.');
    pointIds.add(point.id);
    assertFiniteRatio(point.xRatio, `piece-contour point ${index} xRatio`);
    assertFiniteRatio(point.yRatio, `piece-contour point ${index} yRatio`);
  }

  const segmentIds = new Set();
  for (let index = 0; index < payload.segments.length; index += 1) {
    const segment = assertDensePlainObject(payload.segments, index, 'piece-contour segment');
    assertObjectKeys(segment, new Set(['id', 'startPointId', 'endPointId', 'kind', 'parameters']), `piece-contour segment ${index}`);
    assertGeometryTemplateId(segment.id, `piece-contour segment ${index} id`);
    if (segmentIds.has(segment.id)) throw validationError('piece-contour segment ids must be unique.');
    segmentIds.add(segment.id);
    const expectedStart = payload.points[index].id;
    const expectedEnd = payload.points[(index + 1) % payload.points.length].id;
    if (segment.startPointId !== expectedStart || segment.endPointId !== expectedEnd) {
      throw validationError('piece-contour segments must follow the ordered closed point list.');
    }
    if (segment.kind !== undefined) assertNonEmptyString(segment.kind, `piece-contour segment ${index} kind`, 32);
    if (segment.parameters !== undefined) validateNumericParameters(segment.parameters, `piece-contour segment ${index}`);
  }
};

const validateServiceGeometryPayload = (payload) => {
  if (!isPlainObject(payload)) throw validationError('service-geometry payload must be a plain JSON object.');
  assertObjectKeys(payload, new Set(['primitive', 'parameters']), 'service-geometry payload');
  if (!SERVICE_GEOMETRY_PRIMITIVES.includes(payload.primitive)) {
    throw validationError('service-geometry primitive is not supported.');
  }
  const parameters = validateServiceGeometryParameters(payload.primitive, payload.parameters);
  return { ...payload, parameters };
};

const containsForbiddenEdgeState = (value, ancestors = new Set()) => {
  if (!value || typeof value !== 'object') return false;
  if (ancestors.has(value)) return false;
  ancestors.add(value);
  if (Object.keys(value).some((key) => FORBIDDEN_EDGE_STATE_KEYS.has(key))) return true;
  return Object.values(value).some((entry) => containsForbiddenEdgeState(entry, ancestors));
};

const validateEdgeTreatmentPayload = (payload) => {
  if (!isPlainObject(payload)) throw validationError('edge-treatment payload must be a plain JSON object.');
  if (containsForbiddenEdgeState(payload)) {
    throw validationError('Applied edge targets belong to operation state, not reusable templates.');
  }
  assertObjectKeys(payload, new Set(['treatment', 'parameters']), 'edge-treatment payload');
  if (payload.treatment !== undefined) assertNonEmptyString(payload.treatment, 'edge-treatment treatment', 64);
  if (payload.parameters !== undefined) validateNumericParameters(payload.parameters, 'edge-treatment');
  if (payload.treatment === undefined && payload.parameters === undefined) {
    throw validationError('edge-treatment payload must define a reusable treatment.');
  }
};

const resolveOwner = (template) => {
  const candidates = [
    template.ownerId,
    template.userId,
    template.uid,
    template.ownership?.ownerId,
    template.ownership?.userId,
    template.ownership?.uid
  ].filter((value) => value !== undefined);
  if (candidates.length === 0) return undefined;
  candidates.forEach(assertOwnerId);
  if (candidates.some((candidate) => candidate !== candidates[0])) {
    throw validationError('Template ownership metadata is inconsistent.', 'geometry-template-owner-mismatch');
  }
  return candidates[0];
};

export const validateGeometryTemplate = (template, options = {}) => {
  const cloned = cloneJson(template);
  if (!isPlainObject(cloned)) throw validationError('Geometry template must be a plain JSON object.');
  if (utf8ByteLength(JSON.stringify(cloned)) > MAX_TEMPLATE_JSON_BYTES) {
    throw validationError(`Geometry template exceeds the safe size limit of ${MAX_TEMPLATE_JSON_BYTES} bytes.`);
  }
  assertObjectKeys(
    cloned,
    new Set(['id', 'templateId', 'schemaVersion', 'templateVersion', 'name', 'kind', 'payload', 'ownerId', 'userId', 'uid', 'ownership']),
    'Geometry template'
  );

  const id = cloned.id ?? cloned.templateId;
  if (cloned.id !== undefined && cloned.templateId !== undefined && cloned.id !== cloned.templateId) {
    throw validationError('Template id and templateId must match.');
  }
  assertGeometryTemplateId(id);
  if (!Number.isInteger(cloned.schemaVersion) || cloned.schemaVersion !== TEMPLATE_SCHEMA_VERSION) {
    throw validationError(`Template schemaVersion must be ${TEMPLATE_SCHEMA_VERSION}.`);
  }
  if (!Number.isInteger(cloned.templateVersion) || cloned.templateVersion < 1) {
    throw validationError('Template templateVersion must be a positive integer.');
  }
  const name = assertNonEmptyString(cloned.name, 'Template name', MAX_TEMPLATE_NAME_LENGTH);
  if (!TEMPLATE_KINDS.includes(cloned.kind)) throw validationError('Template kind is not supported.');

  const ownerId = resolveOwner(cloned);
  const expectedOwnerId = options.ownerId;
  if (expectedOwnerId !== undefined && ownerId !== undefined && ownerId !== expectedOwnerId) {
    throw validationError('Template owner does not match the authenticated user.', 'geometry-template-owner-mismatch');
  }
  if (expectedOwnerId !== undefined) assertOwnerId(expectedOwnerId);
  const canonicalOwnerId = ownerId ?? expectedOwnerId;

  if (cloned.kind === 'piece-contour') validatePieceContourPayload(cloned.payload);
  if (cloned.kind === 'service-geometry') cloned.payload = validateServiceGeometryPayload(cloned.payload);
  if (cloned.kind === 'edge-treatment') validateEdgeTreatmentPayload(cloned.payload);

  const canonical = {
    id,
    schemaVersion: cloned.schemaVersion,
    templateVersion: cloned.templateVersion,
    name,
    kind: cloned.kind,
    payload: cloned.payload
  };
  if (canonicalOwnerId !== undefined) canonical.ownerId = canonicalOwnerId;
  return canonical;
};

export const createGeometryTemplateId = () => {
  if (typeof crypto !== 'undefined' && typeof crypto.randomUUID === 'function') {
    return crypto.randomUUID();
  }
  return `geometry-${Date.now()}-${Math.random().toString(36).slice(2, 10)}`;
};

export const duplicateGeometryTemplate = (template, newId, options = {}) => {
  if (newId && typeof newId === 'object') {
    options = newId;
    newId = undefined;
  }
  const source = validateGeometryTemplate(template, options.ownerId === undefined ? {} : { ownerId: options.ownerId });
  const duplicateId = newId || options.idFactory?.(source) || createGeometryTemplateId();
  assertGeometryTemplateId(duplicateId, 'Duplicate template id');
  if (duplicateId === source.id) throw validationError('Duplicate template id must differ from the source id.');
  return validateGeometryTemplate({
    ...source,
    id: duplicateId,
    templateVersion: INITIAL_TEMPLATE_VERSION
  }, options.ownerId === undefined ? {} : { ownerId: options.ownerId });
};

export const cloneGeometryTemplate = (template, options = {}) => (
  validateGeometryTemplate(template, options)
);
