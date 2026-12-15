import React, { useEffect, useMemo, useRef, useState } from 'react';
import {
  mergeIdenticalPlanGroups,
  splitPlanUnits
} from '../../utils/servicePlans';
import {
  createServicePlanFilename,
  downloadServicePlanSvg
} from '../../utils/servicePlanExport';
import ServicePlanCanvas from './ServicePlanCanvas';
import PieceContourEditor from './PieceContourEditor';
import styles from './ServicePlanEditor.module.css';

const clonePlan = (plan) => JSON.parse(JSON.stringify(plan));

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

const operationHasMissingRequiredParameter = (operation) => {
  const geometry = operation?.planProfile?.geometries?.find(
    (candidate) => candidate.id === operation.geometryId
  );
  return Boolean(geometry?.parameters?.some(
    (parameter) => parameter.required
      && !hasRequiredParameterValue(operation.parameters?.[parameter.id])
  ));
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
    const handleEscape = (event) => {
      if (event.key !== 'Escape') return;
      event.preventDefault();
      if (isContourEditorOpen) {
        setIsContourEditorOpen(false);
        requestAnimationFrame(() => contourTriggerRef.current?.focus());
        return;
      }
      onClose?.();
    };
    document.addEventListener('keydown', handleEscape);
    return () => document.removeEventListener('keydown', handleEscape);
  }, [isContourEditorOpen, isOpen, onClose]);

  const selectedGroup = getSelectedGroup(draft, selectedGroupId);
  const selectedOperation = getSelectedOperation(selectedGroup, selectedOperationId);
  const geometries = selectedOperation?.planProfile?.geometries || [];
  const selectedGeometry = geometries.find(
    (geometry) => geometry.id === selectedOperation?.geometryId
  ) || null;
  const hasPendingProfile = Boolean(
    draft?.groups?.some((group) => group.operations?.some((operation) => !operation.planProfile))
  );
  const hasUnconfiguredGeometry = Boolean(
    draft?.groups?.some((group) => group.operations?.some((operation) => (
      operation.planProfile && !operation.geometryId
    )))
  );
  const hasMissingRequiredParameters = Boolean(
    draft?.groups?.some((group) => group.operations?.some(operationHasMissingRequiredParameter))
  );
  const applyDisabled = Boolean(
    draft?.groups?.some((group) => group.operations?.length > 0)
    && (hasPendingProfile || hasUnconfiguredGeometry || hasMissingRequiredParameters)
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

  const contourSnapshot = draft.piece?.contourSnapshot;
  const hasContourSnapshot = contourSnapshot !== undefined && contourSnapshot !== null;
  const openContourEditor = () => setIsContourEditorOpen(true);
  const closeContourEditor = () => {
    setIsContourEditorOpen(false);
    requestAnimationFrame(() => contourTriggerRef.current?.focus());
  };
  const saveContour = (nextContour) => {
    setDraft((current) => ({
      ...current,
      piece: { ...current.piece, contourSnapshot: nextContour }
    }));
    closeContourEditor();
  };
  const restoreRectangularContour = () => {
    setDraft((current) => ({
      ...current,
      piece: { ...current.piece, contourSnapshot: null }
    }));
    setExportStatus(null);
  };

  return (
    <aside
      aria-label={title}
      aria-modal="false"
      className={styles.drawer}
      role="dialog"
    >
      <header className={styles.header}>
        <div>
          <p className={styles.eyebrow}>Plano de servicios</p>
          <h2>{row?.detalle || 'Pieza sin detalle'}</h2>
          <p className={styles.dimensions}>
            {draft.piece.lengthMm} × {draft.piece.widthMm} mm · {draft.piece.quantity} {draft.piece.quantity === 1 ? 'pieza' : 'piezas'}
          </p>
        </div>
        <button ref={closeButtonRef} type="button" className={styles.close} onClick={onClose}>
          Cerrar
        </button>
      </header>

      <div className={styles.body}>
        <ServicePlanCanvas
          piece={draft.piece}
          operation={selectedOperation}
          svgRef={canvasRef}
        />
        <section className={`${styles.section} ${styles.contourSection}`} aria-labelledby="service-plan-contour">
          <h3 id="service-plan-contour">Contorno real de la pieza</h3>
          <p className={styles.contourHelp}>
            {hasContourSnapshot
              ? 'El plano usa un contorno personalizado guardado para esta pieza.'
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
              {hasContourSnapshot ? 'Editar contorno de pieza' : 'Crear contorno de pieza'}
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
                initialContour={contourSnapshot ?? null}
                lengthMm={draft.piece.lengthMm}
                widthMm={draft.piece.widthMm}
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
            {draft.groups.map((group) => (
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
          {selectedOperation && !selectedOperation.planProfile && (
            <p className={styles.status} role="status">
              Este servicio no tiene geometrías declaradas. Configurá su perfil antes de aplicar el plano.
            </p>
          )}
          {selectedOperation?.planProfile && (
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
            </>
          )}
        </section>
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
  );
};

export default ServicePlanEditor;
