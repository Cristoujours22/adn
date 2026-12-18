import React, { useEffect, useMemo, useRef, useState } from 'react';
import {
  isEdgeTreatmentOperation,
  mergeIdenticalPlanGroups,
  splitPlanUnits
} from '../../utils/servicePlans';
import {
  createServicePlanFilename,
  downloadServicePlanSvg
} from '../../utils/servicePlanExport';
import { renderGeometryTemplate } from '../../utils/geometryTemplateRendering';
import {
  MAX_PHYSICAL_PARAMETER_MM,
  validateGeometryTemplate
} from '../../utils/geometryTemplates';
import ServicePlanCanvas from './ServicePlanCanvas';
import PieceContourEditor from './PieceContourEditor';
import styles from './ServicePlanEditor.module.css';

const DEFAULT_LENGTH_MM = 1000;
const DEFAULT_WIDTH_MM = 700;

const clonePlan = (plan) => JSON.parse(JSON.stringify(plan));

const isFinitePositive = (value) => {
  const parsed = Number(value);
  return Number.isFinite(parsed) && parsed > 0 && parsed <= MAX_PHYSICAL_PARAMETER_MM;
};

const firstPositiveNumber = (...values) => {
  const value = values.find(isFinitePositive);
  return value == null ? null : Number(value);
};

const asPositiveInteger = (value, fallback = 1) => {
  const parsed = Number.parseInt(value, 10);
  return Number.isFinite(parsed) && parsed > 0 ? parsed : fallback;
};

const resolvePiece = (piece, row) => {
  const source = piece && typeof piece === 'object' && !Array.isArray(piece) ? piece : {};
  return {
    ...source,
    quantity: asPositiveInteger(source.quantity, asPositiveInteger(row?.cant, 1)),
    lengthMm: firstPositiveNumber(
      source.lengthMm,
      source.length,
      source.largo,
      row?.lengthMm,
      row?.length,
      row?.largo
    ) || DEFAULT_LENGTH_MM,
    widthMm: firstPositiveNumber(
      source.widthMm,
      source.width,
      source.ancho,
      row?.widthMm,
      row?.width,
      row?.ancho
    ) || DEFAULT_WIDTH_MM
  };
};

const getContourState = (snapshot, piece) => {
  if (snapshot === undefined || snapshot === null) {
    return { hasSnapshot: false, isValid: false };
  }

  try {
    const canonical = validateGeometryTemplate(snapshot);
    const rendered = renderGeometryTemplate(canonical, {
      widthMm: piece.lengthMm,
      heightMm: piece.widthMm,
      viewport: { width: 320, height: 230 }
    });
    return {
      hasSnapshot: true,
      isValid: Boolean(rendered.ok && rendered.kind === 'piece-contour')
    };
  } catch (error) {
    return { hasSnapshot: true, isValid: false };
  }
};

const formatUnitIndexes = (unitIndexes = []) => {
  if (unitIndexes.length === 1) return `Pieza ${unitIndexes[0]}`;
  const sorted = [...unitIndexes].sort((first, second) => first - second);
  const consecutive = sorted.every((value, index) => index === 0 || value === sorted[index - 1] + 1);
  if (consecutive) return `Piezas ${sorted[0]}–${sorted[sorted.length - 1]}`;
  return `Piezas ${sorted.join(', ')}`;
};

const getSelectedGroup = (plan, groupId) => (
  plan?.groups?.find((group) => group.id === groupId) || plan?.groups?.[0] || null
);

const getSelectedOperation = (group, operationId) => (
  group?.operations?.find((operation) => operation.id === operationId)
  || group?.operations?.[0]
  || null
);

const hasRequiredParameterValue = (value) => {
  if (value === '' || value === null || value === undefined) return false;
  const numericValue = Number(value);
  return Number.isFinite(numericValue) && numericValue >= 0;
};

const getOperationGeometries = (operation) => {
  if (Array.isArray(operation?.planProfile?.geometries)) return operation.planProfile.geometries;
  return operation?.geometryDefinition ? [operation.geometryDefinition] : [];
};

const getOperationEdgeTargets = (operation) => {
  const candidate = operation?.edgeTargets
    ?? operation?.selectedSegmentIds
    ?? operation?.selectedEdges;
  if (!Array.isArray(candidate)) return [];
  return Array.from(new Set(
    candidate
      .filter((value) => typeof value === 'string' && value.trim())
      .map((value) => value.trim())
  ));
};

const operationHasMissingRequiredParameter = (operation) => {
  const geometry = getOperationGeometries(operation).find(
    (candidate) => candidate.id === operation.geometryId
  );
  return Boolean(geometry?.parameters?.some(
    (parameter) => parameter.required
      && !hasRequiredParameterValue(operation.parameters?.[parameter.id])
  ));
};

const getContourSegments = (snapshot, piece) => {
  if (!snapshot) return [];
  const rendered = renderGeometryTemplate(snapshot, {
    widthMm: piece.lengthMm,
    heightMm: piece.widthMm,
    viewport: { width: 320, height: 230 }
  });
  return rendered.ok && rendered.kind === 'piece-contour' ? rendered.segments : [];
};

const getInvalidEdgeTargets = (draft, contourSegments, hasValidContour) => {
  const segmentIds = new Set(
    (hasValidContour ? contourSegments : []).map((segment) => segment.id)
  );
  const operations = Array.isArray(draft?.groups)
    ? draft.groups.flatMap((group) => Array.isArray(group?.operations) ? group.operations : [])
    : [];
  return operations
    .filter(isEdgeTreatmentOperation)
    .flatMap((operation) => getOperationEdgeTargets(operation))
    .filter((target) => !hasValidContour || !segmentIds.has(target));
};

const updateOperation = (plan, groupId, operationId, updater) => ({
  ...plan,
  groups: plan.groups.map((group) => (
    group.id !== groupId
      ? group
      : {
        ...group,
        operations: group.operations.map((operation) => (
          operation.id === operationId ? updater(operation) : operation
        ))
      }
  ))
});

const ServicePlanEditor = ({
  isOpen,
  plan,
  row,
  onApply,
  onClose
}) => {
  const [draft, setDraft] = useState(() => (plan ? clonePlan(plan) : null));
  const [selectedGroupId, setSelectedGroupId] = useState(plan?.groups?.[0]?.id || null);
  const [selectedOperationId, setSelectedOperationId] = useState(
    plan?.groups?.[0]?.operations?.[0]?.id || null
  );
  const [selectedUnits, setSelectedUnits] = useState([]);
  const [exportStatus, setExportStatus] = useState(null);
  const [isContourEditorOpen, setIsContourEditorOpen] = useState(false);
  const closeButtonRef = useRef(null);
  const contourTriggerRef = useRef(null);
  const canvasRef = useRef(null);
  const dialogRef = useRef(null);

  useEffect(() => {
    if (!isOpen || !plan) return;
    const nextDraft = clonePlan(plan);
    setDraft(nextDraft);
    setSelectedGroupId(nextDraft.groups?.[0]?.id || null);
    setSelectedOperationId(nextDraft.groups?.[0]?.operations?.[0]?.id || null);
    setSelectedUnits([]);
    setExportStatus(null);
    setIsContourEditorOpen(false);
    requestAnimationFrame(() => closeButtonRef.current?.focus());
  }, [isOpen, plan]);

  useEffect(() => {
    if (!isOpen) return undefined;
    const previousOverflow = document.body.style.overflow;
    document.body.style.overflow = 'hidden';
    const handleDialogKeyDown = (event) => {
      if (event.key === 'Escape') {
        event.preventDefault();
        if (isContourEditorOpen) {
          setIsContourEditorOpen(false);
          requestAnimationFrame(() => contourTriggerRef.current?.focus());
          return;
        }
        onClose?.();
        return;
      }
      if (event.key !== 'Tab') return;
      const focusable = Array.from(dialogRef.current?.querySelectorAll(
        'a[href], button:not([disabled]), input:not([disabled]), select:not([disabled]), textarea:not([disabled]), [tabindex]:not([tabindex="-1"])'
      ) || []);
      if (focusable.length === 0) return;
      const first = focusable[0];
      const last = focusable[focusable.length - 1];
      const active = document.activeElement;
      if (event.shiftKey && (active === first || !dialogRef.current?.contains(active))) {
        event.preventDefault();
        last.focus();
      } else if (!event.shiftKey && active === last) {
        event.preventDefault();
        first.focus();
      }
    };
    document.addEventListener('keydown', handleDialogKeyDown);
    return () => {
      document.body.style.overflow = previousOverflow;
      document.removeEventListener('keydown', handleDialogKeyDown);
    };
  }, [isContourEditorOpen, isOpen, onClose]);

  const selectedGroup = getSelectedGroup(draft, selectedGroupId);
  const selectedOperation = getSelectedOperation(selectedGroup, selectedOperationId);
  const geometries = getOperationGeometries(selectedOperation);
  const selectedGeometry = geometries.find(
    (geometry) => geometry.id === selectedOperation?.geometryId
  ) || null;
  const piece = resolvePiece(draft?.piece, row);
  const contourSnapshot = piece.contourSnapshot;
  const contourState = getContourState(contourSnapshot, piece);
  const hasContourSnapshot = contourState.hasSnapshot;
  const hasValidContour = contourState.isValid;
  const contourSegments = hasValidContour ? getContourSegments(contourSnapshot, piece) : [];
  const invalidEdgeTargets = getInvalidEdgeTargets(draft, contourSegments, hasValidContour);
  const hasInvalidEdgeTargets = invalidEdgeTargets.length > 0;
  const hasPendingProfile = Boolean(
    draft?.groups?.some((group) => group.operations?.some((operation) => (
      !operation.planProfile
      && !operation.geometryDefinition
      && !isEdgeTreatmentOperation(operation)
    )))
  );
  const hasUnconfiguredGeometry = Boolean(
    draft?.groups?.some((group) => group.operations?.some((operation) => (
      operation.planProfile
      && !isEdgeTreatmentOperation(operation)
      && !operation.geometryId
      && !operation.geometryDefinition
    )))
  );
  const hasMissingRequiredParameters = Boolean(
    draft?.groups?.some((group) => group.operations?.some(operationHasMissingRequiredParameter))
  );
  const applyDisabled = Boolean(
    draft?.groups?.some((group) => group.operations?.length > 0)
    && (
      hasPendingProfile
      || hasUnconfiguredGeometry
      || hasMissingRequiredParameters
      || hasInvalidEdgeTargets
    )
  );

  const title = useMemo(() => {
    const detail = String(row?.detalle || '').trim();
    return detail ? `Plano de servicios · ${detail}` : 'Plano de servicios';
  }, [row?.detalle]);

  if (!isOpen || !draft) return null;

  const chooseGroup = (group) => {
    setSelectedGroupId(group.id);
    setSelectedOperationId(group.operations?.[0]?.id || null);
    setSelectedUnits([]);
    setExportStatus(null);
  };

  const chooseGeometry = (geometryId) => {
    if (!selectedGroup || !selectedOperation) return;
    setDraft((current) => updateOperation(
      current,
      selectedGroup.id,
      selectedOperation.id,
      (operation) => ({ ...operation, geometryId: geometryId || null, parameters: {} })
    ));
    setExportStatus(null);
  };

  const changeParameter = (parameterId, value) => {
    if (!selectedGroup || !selectedOperation) return;
    const parsedValue = value === '' ? '' : Number(value);
    setDraft((current) => updateOperation(
      current,
      selectedGroup.id,
      selectedOperation.id,
      (operation) => ({
        ...operation,
        parameters: {
          ...operation.parameters,
          [parameterId]: Number.isFinite(parsedValue) ? parsedValue : value
        }
      })
    ));
    setExportStatus(null);
  };

  const toggleEdgeTarget = (segmentId) => {
    if (!selectedGroup || !selectedOperation) return;
    setDraft((current) => updateOperation(
      current,
      selectedGroup.id,
      selectedOperation.id,
      (operation) => {
        const currentTargets = getOperationEdgeTargets(operation);
        const edgeTargets = currentTargets.includes(segmentId)
          ? currentTargets.filter((value) => value !== segmentId)
          : [...currentTargets, segmentId];
        return { ...operation, edgeTargets };
      }
    ));
    setExportStatus(null);
  };

  const toggleUnit = (unitIndex) => {
    setSelectedUnits((current) => (
      current.includes(unitIndex)
        ? current.filter((value) => value !== unitIndex)
        : [...current, unitIndex]
    ));
  };

  const splitSelectedUnits = () => {
    if (!selectedGroup || selectedUnits.length === 0) return;
    const nextDraft = splitPlanUnits(draft, selectedUnits);
    setDraft(nextDraft);
    setSelectedUnits([]);
    setExportStatus(null);
  };

  const mergeGroups = () => {
    const nextDraft = mergeIdenticalPlanGroups(draft);
    setDraft(nextDraft);
    const nextGroup = nextDraft.groups?.[0] || null;
    setSelectedGroupId(nextGroup?.id || null);
    setSelectedOperationId(nextGroup?.operations?.[0]?.id || null);
    setSelectedUnits([]);
    setExportStatus(null);
  };

  const handleExport = () => {
    const result = downloadServicePlanSvg(
      canvasRef.current,
      createServicePlanFilename(row?.detalle)
    );
    setExportStatus(result.ok ? 'SVG descargado.' : result.error);
  };

  const isSelectedEdgeOperation = isEdgeTreatmentOperation(selectedOperation);
  const selectedEdgeTargets = getOperationEdgeTargets(selectedOperation);
  const unvalidatedSelectedEdgeTargets = selectedEdgeTargets.filter((target) => (
    !hasValidContour || !contourSegments.some((segment) => segment.id === target)
  ));
  const openContourEditor = () => setIsContourEditorOpen(true);
  const closeContourEditor = () => {
    setIsContourEditorOpen(false);
    requestAnimationFrame(() => contourTriggerRef.current?.focus());
  };
  const saveContour = (nextContour) => {
    setDraft((current) => ({
      ...current,
      piece: { ...resolvePiece(current?.piece, row), contourSnapshot: nextContour }
    }));
    setExportStatus(null);
    closeContourEditor();
  };
  const restoreRectangularContour = () => {
    setDraft((current) => ({
      ...current,
      piece: { ...resolvePiece(current?.piece, row), contourSnapshot: null }
    }));
    setExportStatus(null);
  };

  return (
    <>
      <div
        aria-hidden="true"
        className={styles.backdrop}
        data-testid="service-plan-modal-backdrop"
      />
      <aside
        aria-label={title}
        aria-modal="true"
        className={styles.drawer}
        ref={dialogRef}
        role="dialog"
      >
      <header className={styles.header}>
        <div>
          <p className={styles.eyebrow}>Plano de servicios</p>
          <h2>{row?.detalle || 'Pieza sin detalle'}</h2>
          <p className={styles.dimensions}>
            {piece.lengthMm} × {piece.widthMm} mm · {piece.quantity} {piece.quantity === 1 ? 'pieza' : 'piezas'}
          </p>
        </div>
        <button ref={closeButtonRef} type="button" className={styles.close} onClick={onClose}>
          Cerrar
        </button>
      </header>

      <div className={styles.body}>
        <ServicePlanCanvas
          piece={piece}
          operation={selectedOperation}
          operations={selectedGroup?.operations}
          plan={draft}
          svgRef={canvasRef}
        />
        <section className={`${styles.section} ${styles.contourSection}`} aria-labelledby="service-plan-contour">
          <h3 id="service-plan-contour">Contorno real de la pieza</h3>
          <p
            className={styles.contourHelp}
            data-testid="service-plan-contour-status"
            role={hasContourSnapshot && !hasValidContour ? 'status' : undefined}
          >
            {hasValidContour
              ? 'El plano usa un contorno personalizado guardado para esta pieza.'
              : hasContourSnapshot
                ? 'No se pudo mostrar el contorno personalizado; se usa el rectángulo original.'
                : 'El plano usa el rectángulo original hasta que guardes un contorno personalizado.'}
          </p>
          <div className={styles.contourActions}>
            <button
              ref={contourTriggerRef}
              type="button"
              className={styles.secondary}
              aria-controls="service-plan-contour-editor"
              aria-expanded={isContourEditorOpen}
              onClick={openContourEditor}
            >
              {hasValidContour ? 'Editar contorno de pieza' : hasContourSnapshot ? 'Reparar contorno de pieza' : 'Crear contorno de pieza'}
            </button>
            {hasContourSnapshot && (
              <button type="button" className={styles.secondary} onClick={restoreRectangularContour}>
                Restaurar rectángulo
              </button>
            )}
          </div>
          {isContourEditorOpen && (
            <div id="service-plan-contour-editor" className={styles.contourEditorPanel}>
              <PieceContourEditor
                initialContour={hasValidContour ? contourSnapshot : null}
                lengthMm={piece.lengthMm}
                widthMm={piece.widthMm}
                onCancel={closeContourEditor}
                onSave={saveContour}
              />
            </div>
          )}
        </section>
        <button type="button" className={styles.secondary} onClick={handleExport}>
          Descargar SVG
        </button>
        {exportStatus && (
          <p className={styles.status} role="status" aria-live="polite">{exportStatus}</p>
        )}

        <section className={styles.section} aria-labelledby="service-plan-groups">
          <div className={styles.sectionHeading}>
            <h3 id="service-plan-groups">Aplicación por piezas</h3>
            <button type="button" className={styles.secondary} onClick={mergeGroups}>
              Reunir planos idénticos
            </button>
          </div>
          <div className={styles.groupTabs}>
            {(draft.groups || []).map((group) => (
              <button
                key={group.id}
                type="button"
                className={group.id === selectedGroup?.id ? styles.activeGroup : styles.group}
                onClick={() => chooseGroup(group)}
              >
                {formatUnitIndexes(group.unitIndexes)}
              </button>
            ))}
          </div>
          {selectedGroup && selectedGroup.unitIndexes.length > 1 && (
            <>
              <fieldset className={styles.units}>
                <legend>Unidades que tendrán un plano diferente</legend>
                {selectedGroup.unitIndexes.map((unitIndex) => (
                  <label key={unitIndex}>
                    <input
                      type="checkbox"
                      checked={selectedUnits.includes(unitIndex)}
                      onChange={() => toggleUnit(unitIndex)}
                    />
                    Pieza {unitIndex}
                  </label>
                ))}
              </fieldset>
              <button
                type="button"
                className={styles.secondary}
                disabled={selectedUnits.length === 0 || selectedUnits.length === selectedGroup.unitIndexes.length}
                onClick={splitSelectedUnits}
              >
                Separar seleccionadas
              </button>
            </>
          )}
        </section>

        <section className={styles.section} aria-labelledby="service-plan-geometry">
          <h3 id="service-plan-geometry">Geometría</h3>
          {!selectedOperation && (
            <p className={styles.status} role="status">No se detectaron servicios; podés organizar las piezas y configurar servicios después.</p>
          )}
          {selectedOperation && !selectedOperation.planProfile && !selectedOperation.geometryDefinition && (
            <p className={styles.status} role="status">
              Este servicio no tiene geometrías declaradas. Configurá su perfil antes de aplicar el plano.
            </p>
          )}
          {selectedOperation && (selectedOperation.planProfile || selectedOperation.geometryDefinition) && (
            <>
              {selectedGroup.operations.length > 1 && (
                <label className={styles.field}>
                  <span>Servicio</span>
                  <select
                    value={selectedOperation.id}
                    onChange={(event) => {
                      setSelectedOperationId(event.target.value);
                      setExportStatus(null);
                    }}
                  >
                    {selectedGroup.operations.map((operation) => (
                      <option key={operation.id} value={operation.id}>{operation.serviceId}</option>
                    ))}
                  </select>
                </label>
              )}
              {geometries.length > 0 && (
                <label className={styles.field}>
                  <span>Geometría</span>
                  <select
                    aria-label="Geometría"
                    value={selectedOperation.geometryId || ''}
                    onChange={(event) => chooseGeometry(event.target.value)}
                  >
                    <option value="">Seleccionar geometría…</option>
                    {geometries.map((geometry) => (
                      <option key={geometry.id} value={geometry.id}>{geometry.label}</option>
                    ))}
                  </select>
                </label>
              )}
              {selectedGeometry?.parameters?.map((parameter) => (
                <label className={styles.field} key={parameter.id}>
                  <span>{parameter.label}{parameter.unit === 'mm' ? ' (mm)' : parameter.unit === 'degrees' ? ' (°)' : ''}</span>
                  <input
                    aria-label={`${parameter.label}${parameter.unit === 'mm' ? ' (mm)' : parameter.unit === 'degrees' ? ' (°)' : ''}`}
                    type="number"
                    min="0"
                    required={parameter.required}
                    value={selectedOperation.parameters?.[parameter.id] ?? ''}
                    onChange={(event) => changeParameter(parameter.id, event.target.value)}
                  />
                </label>
              ))}
              {hasMissingRequiredParameters && (
                <p className={styles.status} role="status">
                  Completá los parámetros obligatorios con valores válidos no negativos antes de aplicar el plano.
                </p>
              )}
              {isSelectedEdgeOperation && (
                <fieldset className={styles.edgeTargets}>
                  <legend>Líneas de canto para tratamiento de borde</legend>
                  {hasValidContour ? (
                    <div className={styles.edgeTargetList}>
                      {contourSegments.map((segment) => (
                        <label className={styles.edgeTarget} key={segment.id}>
                          <input
                            type="checkbox"
                            checked={selectedEdgeTargets.includes(segment.id)}
                            onChange={() => toggleEdgeTarget(segment.id)}
                          />
                          {segment.ariaLabel}
                        </label>
                      ))}
                      {unvalidatedSelectedEdgeTargets.map((target) => (
                        <label className={styles.edgeTarget} key={`missing-${target}`}>
                          <input
                            type="checkbox"
                            checked
                            onChange={() => toggleEdgeTarget(target)}
                          />
                          Línea guardada no disponible ({target})
                        </label>
                      ))}
                    </div>
                  ) : (
                    <p className={styles.edgeHelp} role="status">
                      Guardá un contorno real para poder seleccionar líneas de canto.
                    </p>
                  )}
                </fieldset>
              )}
            </>
          )}
        </section>
        {hasInvalidEdgeTargets && (
          <p
            className={styles.status}
            data-testid="service-plan-edge-target-validation"
            role="status"
            aria-live="polite"
          >
            {hasValidContour
              ? 'Hay líneas guardadas que ya no existen en el contorno real actual. Revisá y seleccioná nuevamente las líneas antes de aplicar el plano.'
              : 'No hay un contorno real válido para validar las líneas guardadas. Revisá el contorno y seleccioná nuevamente las líneas antes de aplicar el plano.'}
          </p>
        )}
      </div>

      <footer className={styles.footer}>
        <button type="button" className={styles.secondary} onClick={onClose}>Cancelar</button>
        <button
          type="button"
          className={styles.primary}
          disabled={applyDisabled}
          onClick={() => onApply?.(draft)}
        >
          Aplicar plano
        </button>
      </footer>
      </aside>
    </>
  );
};

export default ServicePlanEditor;
