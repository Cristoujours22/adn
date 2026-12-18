import { findServiceMatches } from './serviceMatching';
import { validateGeometryTemplate } from './geometryTemplates';

export const SERVICE_PLAN_VERSION = 1;

const asPositiveInteger = (value, fallback = 1) => {
  const parsed = Number.parseInt(value, 10);
  return Number.isFinite(parsed) && parsed > 0 ? parsed : fallback;
};

const asMillimetres = (value) => {
  const parsed = Number.parseFloat(value);
  return Number.isFinite(parsed) && parsed > 0 ? parsed : 0;
};

const cloneValue = (value) => {
  if (value == null) return value;
  return JSON.parse(JSON.stringify(value));
};

const isRecord = (value) => Boolean(value) && typeof value === 'object' && !Array.isArray(value);
const hasOwn = (value, key) => Object.prototype.hasOwnProperty.call(value, key);

export const EDGE_OPERATION_SCOPES = Object.freeze(['edge', 'internal-edge']);
const LEGACY_EDGE_SCOPE = 'edge-treatment';
const EDGE_TREATMENT_PRIMITIVE = 'edge-treatment';

const getExplicitContourSnapshot = (row) => {
  if (isRecord(row) && hasOwn(row, 'contourSnapshot') && row.contourSnapshot !== undefined) {
    return { provided: true, value: row.contourSnapshot };
  }
  if (
    isRecord(row?.piece)
    && hasOwn(row.piece, 'contourSnapshot')
    && row.piece.contourSnapshot !== undefined
  ) {
    return { provided: true, value: row.piece.contourSnapshot };
  }
  return { provided: false, value: undefined };
};

export const normalizePieceContourSnapshot = (snapshot) => {
  if (snapshot === undefined || snapshot === null) return snapshot;
  if (!isRecord(snapshot) || snapshot.kind !== 'piece-contour') {
    const error = new Error('Piece contour snapshot must have kind "piece-contour".');
    error.code = 'invalid-geometry-template';
    throw error;
  }

  const candidate = {
    ...(snapshot.id !== undefined ? { id: snapshot.id } : {}),
    ...(snapshot.templateId !== undefined ? { templateId: snapshot.templateId } : {}),
    schemaVersion: snapshot.schemaVersion,
    templateVersion: snapshot.templateVersion,
    name: snapshot.name,
    kind: snapshot.kind,
    payload: snapshot.payload
  };
  const canonical = validateGeometryTemplate(candidate);
  return {
    id: canonical.id,
    schemaVersion: canonical.schemaVersion,
    templateVersion: canonical.templateVersion,
    name: canonical.name,
    kind: 'piece-contour',
    payload: cloneValue(canonical.payload)
  };
};

export const clonePieceContourSnapshot = (snapshot) => normalizePieceContourSnapshot(snapshot);

const compactParameterDefinition = (parameter) => {
  if (!isRecord(parameter)) return parameter;
  const { id, label, kind, unit, required } = parameter;
  return {
    ...(id !== undefined ? { id } : {}),
    ...(label !== undefined ? { label } : {}),
    ...(kind !== undefined ? { kind } : {}),
    ...(unit !== undefined ? { unit } : {}),
    ...(required !== undefined ? { required } : {})
  };
};

const compactGeometryDefinition = (geometry) => {
  if (!isRecord(geometry)) return null;
  return {
    ...(geometry.id !== undefined ? { id: geometry.id } : {}),
    ...(geometry.label !== undefined ? { label: geometry.label } : {}),
    ...(geometry.primitive !== undefined ? { primitive: geometry.primitive } : {}),
    parameters: Array.isArray(geometry.parameters)
      ? geometry.parameters.map(compactParameterDefinition)
      : []
  };
};

const getOperationEdgeTargets = (operation) => {
  const candidate = operation?.edgeTargets
    ?? operation?.selectedSegmentIds
    ?? operation?.selectedEdges;
  if (!Array.isArray(candidate)) return null;
  return Array.from(new Set(
    candidate
      .filter((value) => typeof value === 'string' && value.trim())
      .map((value) => value.trim())
  ));
};

export const isEdgeTreatmentOperation = (operation) => {
  const scope = String(
    operation?.planProfile?.scope
      || operation?.geometry?.scope
      || operation?.geometryDefinition?.scope
      || ''
  ).trim().toLowerCase();
  const geometryId = operation?.geometryId;
  const profileGeometry = operation?.planProfile?.geometries?.find(
    (geometry) => geometry?.id === geometryId
  );
  const primitive = String(
    operation?.primitive
      || operation?.geometryPrimitive
      || operation?.geometry?.primitive
      || profileGeometry?.primitive
      || operation?.geometryDefinition?.primitive
      || ''
  ).trim().toLowerCase();
  const hasTargetArray = getOperationEdgeTargets(operation) !== null;

  if (EDGE_OPERATION_SCOPES.includes(scope)) return true;
  if (primitive === EDGE_TREATMENT_PRIMITIVE) return true;
  if (scope === LEGACY_EDGE_SCOPE) return hasTargetArray;
  return !scope && hasTargetArray;
};

const getOperationGeometryDefinition = (operation) => {
  const savedGeometry = operation?.geometryDefinition;
  if (savedGeometry && savedGeometry.id === operation?.geometryId) {
    return compactGeometryDefinition(savedGeometry);
  }

  const profileGeometry = operation?.planProfile?.geometries?.find(
    (geometry) => geometry?.id === operation?.geometryId
  );
  return compactGeometryDefinition(profileGeometry);
};

const mergeGeometryIntoPlanProfile = (profile, geometryDefinition) => {
  if (!geometryDefinition) return profile ? cloneValue(profile) : null;

  const nextProfile = isRecord(profile) ? cloneValue(profile) : {};
  const geometries = Array.isArray(nextProfile.geometries) ? nextProfile.geometries : [];
  const existingIndex = geometries.findIndex((geometry) => geometry?.id === geometryDefinition.id);
  if (existingIndex >= 0) {
    geometries[existingIndex] = cloneValue(geometryDefinition);
  } else {
    geometries.push(cloneValue(geometryDefinition));
  }
  return { ...nextProfile, geometries };
};

export const compactServicePlan = (plan) => {
  if (!isRecord(plan)) return plan;

  const nextPlan = cloneValue(plan);
  if (isRecord(nextPlan.piece) && hasOwn(nextPlan.piece, 'contourSnapshot')) {
    nextPlan.piece.contourSnapshot = normalizePieceContourSnapshot(nextPlan.piece.contourSnapshot);
  }
  return {
    ...nextPlan,
    groups: Array.isArray(nextPlan.groups)
      ? nextPlan.groups.map((group) => ({
        ...group,
        operations: Array.isArray(group?.operations)
          ? group.operations.map((operation) => {
            if (!isRecord(operation)) return operation;
            const geometryDefinition = getOperationGeometryDefinition(operation);
            const edgeTargets = getOperationEdgeTargets(operation);
            const compactOperation = { ...operation };
            delete compactOperation.planProfile;
            delete compactOperation.geometryDefinition;
            return {
              ...compactOperation,
              ...(geometryDefinition ? { geometryDefinition } : {}),
              ...(edgeTargets ? { edgeTargets } : {})
            };
          })
          : group.operations
      }))
      : nextPlan.groups
  };
};

export const compactServicePlansInDespieces = (despieces = []) => (
  Array.isArray(despieces)
    ? despieces.map((despiece) => ({
      ...despiece,
      filas: Array.isArray(despiece?.filas)
        ? despiece.filas.map((row) => (
          row?.servicePlan
            ? { ...row, servicePlan: compactServicePlan(row.servicePlan) }
            : row
        ))
        : despiece?.filas
    }))
    : despieces
);

export const cloneServicePlan = (plan) => cloneValue(plan);

const createUnitIndexes = (quantity) => Array.from({ length: quantity }, (_, index) => index + 1);

const createDetectedOperations = (detail, services) => {
  const matches = findServiceMatches(detail, services).matches || [];
  const detectedByService = new Map();

  matches.forEach((match) => {
    const current = detectedByService.get(match.serviceId);
    if (current) {
      current.detectedQuantity += match.quantity || 1;
      current.hasExplicitQuantity = current.hasExplicitQuantity || Boolean(match.hasExplicitQuantity);
      return;
    }

    detectedByService.set(match.serviceId, {
      id: `operation-${detectedByService.size + 1}`,
      serviceId: match.serviceId,
      detectedQuantity: match.quantity || 1,
      hasExplicitQuantity: Boolean(match.hasExplicitQuantity),
      geometryId: null,
      parameters: {},
      planProfile: cloneValue(match.service?.planProfile) || null
    });
  });

  return Array.from(detectedByService.values());
};

export const canOpenServicePlan = (row, services = []) => {
  const quantity = asPositiveInteger(row?.cant, 1);
  if (quantity > 1) return true;
  return findServiceMatches(row?.detalle, services).matches.length > 0;
};

const groupUnitsByOperations = (quantity, getOperationsForUnit) => {
  const groupsBySignature = new Map();

  createUnitIndexes(quantity).forEach((unitIndex) => {
    const operations = cloneValue(getOperationsForUnit(unitIndex) || []);
    const signature = JSON.stringify(operations);
    const existing = groupsBySignature.get(signature);
    if (existing) {
      existing.unitIndexes.push(unitIndex);
      return;
    }
    groupsBySignature.set(signature, { unitIndexes: [unitIndex], operations });
  });

  return Array.from(groupsBySignature.values()).map((group, index) => ({
    id: `group-${index + 1}`,
    ...group
  }));
};

const createOperationGroups = (quantity, operations) => groupUnitsByOperations(
  quantity,
  (unitIndex) => operations.filter((operation) => (
    !operation.hasExplicitQuantity || unitIndex <= operation.detectedQuantity
  ))
);

export const createServicePlanSeed = (row, services = []) => {
  const quantity = asPositiveInteger(row?.cant, 1);
  const operations = createDetectedOperations(row?.detalle, services);
  const explicitContour = getExplicitContourSnapshot(row);
  const piece = {
    quantity,
    lengthMm: asMillimetres(row?.largo),
    widthMm: asMillimetres(row?.ancho),
    edges: {
      l1: row?.l1 == null ? '' : String(row.l1),
      l2: row?.l2 == null ? '' : String(row.l2),
      a1: row?.a1 == null ? '' : String(row.a1),
      a2: row?.a2 == null ? '' : String(row.a2)
    }
  };
  if (explicitContour.provided) {
    piece.contourSnapshot = normalizePieceContourSnapshot(explicitContour.value);
  }

  return {
    version: SERVICE_PLAN_VERSION,
    rowId: row?.id || null,
    piece,
    groups: createOperationGroups(quantity, operations)
  };
};

const getNextGroupNumber = (groups) => groups.reduce((highest, group) => {
  const match = String(group?.id || '').match(/^group-(\d+)$/);
  return match ? Math.max(highest, Number.parseInt(match[1], 10)) : highest;
}, 0) + 1;

export const splitPlanUnits = (plan, selectedUnitIndexes = []) => {
  const selectedUnits = new Set(
    selectedUnitIndexes
      .map((value) => Number.parseInt(value, 10))
      .filter((value) => Number.isFinite(value) && value > 0)
  );
  if (selectedUnits.size === 0) return cloneValue(plan);

  const nextPlan = cloneValue(plan);
  let nextGroupNumber = getNextGroupNumber(nextPlan.groups || []);
  const nextGroups = [];

  (nextPlan.groups || []).forEach((group) => {
    const selected = group.unitIndexes.filter((unitIndex) => selectedUnits.has(unitIndex));
    const remaining = group.unitIndexes.filter((unitIndex) => !selectedUnits.has(unitIndex));

    if (selected.length === 0 || remaining.length === 0) {
      nextGroups.push(group);
      return;
    }

    nextGroups.push({ ...group, unitIndexes: remaining });
    nextGroups.push({
      ...cloneValue(group),
      id: `group-${nextGroupNumber++}`,
      unitIndexes: selected
    });
  });

  return { ...nextPlan, groups: nextGroups };
};

const reconcileOperation = (freshOperation, existingOperation) => {
  if (!existingOperation) return freshOperation;

  const savedGeometryDefinition = getOperationGeometryDefinition(existingOperation);
  const profileSource = freshOperation.planProfile || existingOperation.planProfile;
  const runtimeProfile = mergeGeometryIntoPlanProfile(profileSource, savedGeometryDefinition);
  const availableGeometryIds = new Set([
    ...(freshOperation.planProfile?.geometries || []).map((geometry) => geometry.id),
    ...(existingOperation.planProfile?.geometries || []).map((geometry) => geometry.id),
    ...(savedGeometryDefinition?.id ? [savedGeometryDefinition.id] : [])
  ]);
  const canPreserveGeometry = existingOperation.geometryId
    && availableGeometryIds.has(existingOperation.geometryId);
  const geometryDefinition = canPreserveGeometry
    ? savedGeometryDefinition
      || compactGeometryDefinition(runtimeProfile?.geometries?.find(
        (geometry) => geometry?.id === existingOperation.geometryId
      ))
    : null;

  const savedEdgeTargets = getOperationEdgeTargets(existingOperation);
  return {
    ...freshOperation,
    ...(runtimeProfile ? { planProfile: runtimeProfile } : {}),
    id: existingOperation.id || freshOperation.id,
    geometryId: canPreserveGeometry ? existingOperation.geometryId : null,
    parameters: canPreserveGeometry ? cloneValue(existingOperation.parameters || {}) : {},
    ...(geometryDefinition ? { geometryDefinition } : {}),
    ...(savedEdgeTargets ? { edgeTargets: savedEdgeTargets } : {})
  };
};

const getOperationIdentitySignature = (operation) => JSON.stringify({
  id: operation?.id || null,
  serviceId: operation?.serviceId || null,
  geometryId: operation?.geometryId || null,
  parameters: operation?.parameters || {},
  edgeTargets: getOperationEdgeTargets(operation) || []
});

const getGroupIdentitySignature = (group) => JSON.stringify(
  (group?.operations || []).map(getOperationIdentitySignature)
);

const preserveGroupIdentities = (groups, existingGroups) => {
  const usedExistingIndexes = new Set();
  return groups.map((group) => {
    const groupSignature = getGroupIdentitySignature(group);
    const existingIndex = existingGroups.findIndex((candidate, index) => (
      !usedExistingIndexes.has(index)
      && candidate?.id != null
      && getGroupIdentitySignature(candidate) === groupSignature
      && (group.unitIndexes || []).some((unitIndex) => (candidate.unitIndexes || []).includes(unitIndex))
    ));
    if (existingIndex < 0) return group;

    usedExistingIndexes.add(existingIndex);
    return { ...group, id: existingGroups[existingIndex].id };
  });
};

const preservePieceContourSnapshot = (piece, existingPlan) => {
  if (hasOwn(piece, 'contourSnapshot')) return piece;
  if (!isRecord(existingPlan?.piece) || !hasOwn(existingPlan.piece, 'contourSnapshot')) return piece;
  return {
    ...piece,
    contourSnapshot: clonePieceContourSnapshot(existingPlan.piece.contourSnapshot)
  };
};

export const synchronizeServicePlanWithRow = (existingPlan, row, services = []) => {
  const freshPlan = createServicePlanSeed(row, services);
  const synchronizedPiece = preservePieceContourSnapshot(freshPlan.piece, existingPlan);
  if (!existingPlan?.groups?.length) {
    return { ...freshPlan, piece: synchronizedPiece };
  }

  const existingOperationsByUnit = new Map();
  const existingOperationsByService = new Map();
  existingPlan.groups.forEach((group) => {
    (group.operations || []).forEach((operation) => {
      if (!existingOperationsByService.has(operation.serviceId)) {
        existingOperationsByService.set(operation.serviceId, operation);
      }
    });
    (group.unitIndexes || []).forEach((unitIndex) => {
      existingOperationsByUnit.set(unitIndex, group.operations || []);
    });
  });

  const freshOperationsByUnit = new Map();
  freshPlan.groups.forEach((group) => {
    group.unitIndexes.forEach((unitIndex) => {
      freshOperationsByUnit.set(unitIndex, group.operations || []);
    });
  });

  const synchronizedGroups = preserveGroupIdentities(
    groupUnitsByOperations(
      freshPlan.piece.quantity,
      (unitIndex) => (freshOperationsByUnit.get(unitIndex) || []).map((freshOperation) => {
        const unitOperations = existingOperationsByUnit.get(unitIndex) || [];
        const existingOperation = unitOperations.find(
          (operation) => operation.serviceId === freshOperation.serviceId
        ) || existingOperationsByService.get(freshOperation.serviceId);
        return reconcileOperation(freshOperation, existingOperation);
      })
    ),
    existingPlan.groups
  );

  return {
    version: SERVICE_PLAN_VERSION,
    rowId: row?.id || existingPlan.rowId || null,
    piece: synchronizedPiece,
    groups: synchronizedGroups
  };
};

export const applyServicePlanToDespieces = (
  despieces = [],
  activeDespieceId,
  rowIndex,
  plan
) => {
  const targetRowId = plan?.rowId;
  return despieces.map((despiece) => {
    if (despiece?.id !== activeDespieceId) return despiece;
    return {
      ...despiece,
      filas: (despiece.filas || []).map((row, currentRowIndex) => {
        const isTargetRow = targetRowId != null
          ? row?.id === targetRowId
          : currentRowIndex === rowIndex;
        return isTargetRow ? { ...row, servicePlan: cloneValue(plan) } : row;
      })
    };
  });
};

const getOperationsSignature = (group) => JSON.stringify(group?.operations || []);

export const mergeIdenticalPlanGroups = (plan) => {
  const nextPlan = cloneValue(plan);
  const groupsBySignature = new Map();

  (nextPlan.groups || []).forEach((group) => {
    const signature = getOperationsSignature(group);
    const existing = groupsBySignature.get(signature);
    if (existing) {
      existing.unitIndexes = Array.from(new Set([
        ...existing.unitIndexes,
        ...group.unitIndexes
      ])).sort((first, second) => first - second);
      return;
    }
    groupsBySignature.set(signature, group);
  });

  return {
    ...nextPlan,
    groups: Array.from(groupsBySignature.values())
      .sort((first, second) => (first.unitIndexes[0] || 0) - (second.unitIndexes[0] || 0))
  };
};
