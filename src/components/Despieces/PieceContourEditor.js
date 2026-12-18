import React, { useEffect, useId, useMemo, useRef, useState } from 'react';
import GeometryTemplatePreview from './GeometryTemplatePreview';
import { createGeometryTemplateId, INITIAL_TEMPLATE_VERSION, MAX_PHYSICAL_PARAMETER_MM, TEMPLATE_SCHEMA_VERSION, validateGeometryTemplate } from '../../utils/geometryTemplates';
import styles from './PieceContourEditor.module.css';
const DEFAULT_LENGTH_MM = 1000;
const DEFAULT_WIDTH_MM = 700;
const MIN_MM = 0.001;
const SHAPES = Object.freeze({ rectangle: 'rectangle', lShape: 'l-shape' });
const round = (value) => Number(Number(value).toFixed(6));
const finitePositive = (value) => Number.isFinite(Number(value)) && Number(value) > 0;
const safeDimension = (value, fallback) => finitePositive(value) && Number(value) <= MAX_PHYSICAL_PARAMETER_MM
  ? Number(value)
  : fallback;
const safeId = (value) => String(value || '').replace(/[^A-Za-z0-9_-]/g, '-');
const getDimension = (props, primary, aliases, fallback) => {
  const value = [primary, ...aliases].map((key) => props[key]).find((candidate) => candidate !== undefined && candidate !== null && candidate !== '');
  return safeDimension(value, fallback);
};
const getDimensions = (props) => ({
  length: getDimension(props, 'lengthMm', ['physicalLengthMm', 'pieceLengthMm', 'longMm'], DEFAULT_LENGTH_MM),
  width: getDimension(props, 'widthMm', ['physicalWidthMm', 'physicalHeightMm', 'pieceWidthMm', 'heightMm'], DEFAULT_WIDTH_MM)
});
const getSource = (props) => (
  props.initialContour
    ?? props.initialCanonicalContour
    ?? props.initialTemplate
    ?? props.value
    ?? props.contour
    ?? null
);
const defaultName = (shape) => shape === SHAPES.lShape ? 'Contorno en L' : 'Contorno rectangular';
const idsFor = (shape, sourceIds = []) => {
  const count = shape === SHAPES.lShape ? 6 : 4;
  return Array.from({ length: count }, (_, index) => sourceIds[index] || `p-${index + 1}`);
};
const segmentIdsFor = (count, sourceIds = []) => (
  Array.from({ length: count }, (_, index) => sourceIds[index] || `s-${index + 1}`)
);
const inferShape = (record) => record?.payload?.points?.length === 6 ? SHAPES.lShape : SHAPES.rectangle;
const readInitialState = (source, dimensions, requestedName) => {
  let canonical = null;
  try {
    const candidate = source ? validateGeometryTemplate(source) : null;
    if (candidate?.kind === 'piece-contour') canonical = candidate;
  } catch (error) {
    canonical = null;
  }
  const record = canonical || {};
  const shape = inferShape(record);
  const points = record.payload?.points || [];
  const xRatio = Number(points[3]?.xRatio);
  const yRatio = Number(points[3]?.yRatio);
  const notchWidth = shape === SHAPES.lShape && Number.isFinite(xRatio)
    ? round((1 - xRatio) * dimensions.length)
    : round(dimensions.length / 4);
  const notchDepth = shape === SHAPES.lShape && Number.isFinite(yRatio)
    ? round((1 - yRatio) * dimensions.width)
    : round(dimensions.width / 4);
  const pointIds = idsFor(shape, points.map((point) => point.id));
  const segmentIds = segmentIdsFor(pointIds.length, record.payload?.segments?.map((segment) => segment.id));
  return {
    form: {
      length: String(dimensions.length),
      width: String(dimensions.width),
      shape,
      notchWidth: String(Math.max(MIN_MM, notchWidth)),
      notchDepth: String(Math.max(MIN_MM, notchDepth)),
      name: typeof record.name === 'string' ? record.name : (requestedName || defaultName(shape))
    },
    identity: {
      id: typeof record.id === 'string' ? record.id : createGeometryTemplateId(),
      schemaVersion: Number.isInteger(record.schemaVersion) ? record.schemaVersion : TEMPLATE_SCHEMA_VERSION,
      templateVersion: Number.isInteger(record.templateVersion) ? record.templateVersion : INITIAL_TEMPLATE_VERSION,
      ...(typeof record.ownerId === 'string' ? { ownerId: record.ownerId } : {})
    },
    pointIds,
    segmentIds
  };
};
const ratiosFor = (shape, length, width, notchWidth, notchDepth) => {
  if (shape === SHAPES.rectangle) return [[0, 0], [1, 0], [1, 1], [0, 1]];
  const xRatio = round(1 - notchWidth / length);
  const yRatio = round(1 - notchDepth / width);
  return [[0, 0], [1, 0], [1, yRatio], [xRatio, yRatio], [xRatio, 1], [0, 1]];
};
const payloadFor = (editor, options = {}) => {
  const length = options.length || Number(editor.form.length);
  const width = options.width || Number(editor.form.width);
  const notchWidth = options.notchWidth ?? Number(editor.form.notchWidth);
  const notchDepth = options.notchDepth ?? Number(editor.form.notchDepth);
  const ratios = ratiosFor(editor.form.shape, length, width, notchWidth, notchDepth);
  const pointIds = idsFor(editor.form.shape, editor.pointIds);
  const segmentIds = segmentIdsFor(pointIds.length, editor.segmentIds);
  const points = ratios.map(([xRatio, yRatio], index) => ({ id: pointIds[index], xRatio, yRatio }));
  return {
    closed: true,
    points,
    segments: points.map((point, index) => ({
      id: segmentIds[index],
      startPointId: point.id,
      endPointId: points[(index + 1) % points.length].id,
      kind: 'line'
    }))
  };
};
const makeCandidate = (editor, options = {}) => ({
  ...editor.identity,
  name: editor.form.name || defaultName(editor.form.shape),
  kind: 'piece-contour',
  payload: payloadFor(editor, options)
});
const validationFor = (editor) => {
  const errors = [];
  const length = Number(editor.form.length);
  const width = Number(editor.form.width);
  const notchWidth = Number(editor.form.notchWidth);
  const notchDepth = Number(editor.form.notchDepth);
  if (!finitePositive(length) || length > MAX_PHYSICAL_PARAMETER_MM) errors.push('El largo de la pieza debe ser mayor que cero.');
  if (!finitePositive(width) || width > MAX_PHYSICAL_PARAMETER_MM) errors.push('El ancho de la pieza debe ser mayor que cero.');
  if (editor.form.shape === SHAPES.lShape) {
    if (!finitePositive(notchWidth) || notchWidth >= length) errors.push('El ancho del recorte debe ser menor que el largo de la pieza.');
    if (!finitePositive(notchDepth) || notchDepth >= width) errors.push('La profundidad del recorte debe ser menor que el ancho de la pieza.');
  }
  if (errors.length) return { errors, canonical: null };
  try {
    return { errors: [], canonical: validateGeometryTemplate(makeCandidate(editor)) };
  } catch (error) {
    return { errors: ['Revisa las dimensiones y la topología del contorno.'], canonical: null };
  }
};
const boundedPreviewValue = (value, dimension) => {
  if (!finitePositive(dimension)) return 1;
  const numeric = finitePositive(value) ? Number(value) : dimension / 4;
  return Math.min(Math.max(numeric, MIN_MM), Math.max(MIN_MM, dimension - MIN_MM));
};
const PieceContourEditor = (props) => {
  const source = getSource(props);
  const dimensions = useMemo(() => getDimensions({
    lengthMm: props.lengthMm,
    physicalLengthMm: props.physicalLengthMm,
    pieceLengthMm: props.pieceLengthMm,
    longMm: props.longMm,
    widthMm: props.widthMm,
    physicalWidthMm: props.physicalWidthMm,
    physicalHeightMm: props.physicalHeightMm,
    pieceWidthMm: props.pieceWidthMm,
    heightMm: props.heightMm
  }), [
    props.lengthMm,
    props.physicalLengthMm,
    props.pieceLengthMm,
    props.longMm,
    props.widthMm,
    props.physicalWidthMm,
    props.physicalHeightMm,
    props.pieceWidthMm,
    props.heightMm
  ]);
  const [editor, setEditor] = useState(() => readInitialState(source, dimensions, props.name));
  const [lastSource, setLastSource] = useState(source);
  const previousDimensions = useRef(dimensions);
  const lengthInputRef = useRef(null);
  const depthInputRef = useRef(null);
  const [selectedInnerPoint, setSelectedInnerPoint] = useState('p-4');
  const editorId = safeId(useId());
  const validation = validationFor(editor);
  useEffect(() => {
    if (source !== lastSource) {
      setEditor(readInitialState(source, dimensions, props.name));
      setLastSource(source);
    }
  }, [dimensions, lastSource, props.name, source]);
  useEffect(() => {
    const previous = previousDimensions.current;
    if (previous.length !== dimensions.length || previous.width !== dimensions.width) {
      setEditor((current) => ({
        ...current,
        form: { ...current.form, length: String(dimensions.length), width: String(dimensions.width) }
      }));
      previousDimensions.current = dimensions;
    }
  }, [dimensions]);
  const updateForm = (field, value) => {
    setEditor((current) => ({ ...current, form: { ...current.form, [field]: value } }));
  };
  const changeShape = (shape) => {
    setEditor((current) => ({
      ...current,
      form: { ...current.form, shape, name: current.form.name === defaultName(current.form.shape) ? defaultName(shape) : current.form.name },
      pointIds: idsFor(shape),
      segmentIds: segmentIdsFor(shape === SHAPES.lShape ? 6 : 4)
    }));
  };
  const stepNotch = (field, amount) => {
    setEditor((current) => {
      const value = Number(current.form[field]);
      const next = round((Number.isFinite(value) ? value : 0) + amount);
      return { ...current, form: { ...current.form, [field]: String(Math.max(MIN_MM, next)) } };
    });
  };
  const selectInnerPoint = (pointId) => {
    setSelectedInnerPoint(pointId);
    if (pointId === 'p-3') depthInputRef.current?.focus();
    if (pointId === 'p-4') lengthInputRef.current?.focus();
  };
  const previewLength = boundedPreviewValue(editor.form.length, Number(editor.form.length));
  const previewWidth = boundedPreviewValue(editor.form.width, Number(editor.form.width));
  const previewTemplate = {
    ...editor.identity,
    name: editor.form.name || defaultName(editor.form.shape),
    kind: 'piece-contour',
    payload: payloadFor(editor, {
      length: previewLength,
      width: previewWidth,
      notchWidth: boundedPreviewValue(editor.form.notchWidth, previewLength),
      notchDepth: boundedPreviewValue(editor.form.notchDepth, previewWidth)
    })
  };
  const saveContour = () => {
    if (validation.canonical) props.onSave?.(validation.canonical);
  };
  return (
    <section className={styles.editor} aria-labelledby={`${editorId}-title`} data-testid="piece-contour-editor">
      <header className={styles.header}>
        <div>
          <p className={styles.eyebrow}>Flujo guiado · contorno de pieza</p>
          <h2 id={`${editorId}-title`}>Editor de contorno de pieza</h2>
          <p className={styles.subtitle}>Define las medidas físicas y verifica la forma real antes de guardar.</p>
        </div>
        <span className={styles.statusBadge}>{source !== null ? 'Edición' : 'Nueva'}</span>
      </header>
      <div onKeyDown={(event) => { if (event.key === 'Enter' && event.target.tagName !== 'BUTTON') event.preventDefault(); }}>
        <div className={styles.layout}>
          <div className={styles.formColumn}>
            <section className={styles.panel} aria-labelledby={`${editorId}-dimensions`}>
              <p className={styles.eyebrow}>Paso 1 · Medidas</p>
              <h3 id={`${editorId}-dimensions`}>Dimensiones de la pieza</h3>
              <label className={styles.field} htmlFor={`${editorId}-length`}>
                <span>Largo de la pieza (mm)</span>
                <input id={`${editorId}-length`} type="number" min={MIN_MM} max={MAX_PHYSICAL_PARAMETER_MM} step="any" value={editor.form.length} onChange={(event) => updateForm('length', event.target.value)} inputMode="decimal" />
              </label>
              <label className={styles.field} htmlFor={`${editorId}-width`}>
                <span>Ancho de la pieza (mm)</span>
                <input id={`${editorId}-width`} type="number" min={MIN_MM} max={MAX_PHYSICAL_PARAMETER_MM} step="any" value={editor.form.width} onChange={(event) => updateForm('width', event.target.value)} inputMode="decimal" />
              </label>
            </section>
            <section className={styles.panel} aria-labelledby={`${editorId}-shape`}>
              <p className={styles.eyebrow}>Paso 2 · Forma</p>
              <h3 id={`${editorId}-shape`}>Forma real</h3>
              <label className={styles.field} htmlFor={`${editorId}-shape-select`}>
                <span>Forma de la pieza</span>
                <select id={`${editorId}-shape-select`} value={editor.form.shape} onChange={(event) => changeShape(event.target.value)}>
                  <option value={SHAPES.rectangle}>Rectángulo cerrado</option>
                  <option value={SHAPES.lShape}>L real · seis puntos</option>
                </select>
              </label>
              {editor.form.shape === SHAPES.lShape && (
                <div className={styles.innerControls} role="group" aria-label="Controles de esquina interior">
                  <p className={styles.controlHelp}>El recorte se mide desde los bordes derechos e inferiores; no se editan puntos exteriores.</p>
                  <label className={styles.field} htmlFor={`${editorId}-notch-width`}>
                    <span>Ancho del recorte interior (mm)</span>
                    <span className={styles.stepper}>
                      <button type="button" aria-label="Disminuir medida horizontal" onClick={() => stepNotch('notchWidth', -1)}>−</button>
                      <input ref={lengthInputRef} id={`${editorId}-notch-width`} type="number" min={MIN_MM} max={MAX_PHYSICAL_PARAMETER_MM} step="any" value={editor.form.notchWidth} onChange={(event) => updateForm('notchWidth', event.target.value)} inputMode="decimal" />
                      <button type="button" aria-label="Aumentar medida horizontal" onClick={() => stepNotch('notchWidth', 1)}>+</button>
                    </span>
                  </label>
                  <label className={styles.field} htmlFor={`${editorId}-notch-depth`}>
                    <span>Profundidad del recorte interior (mm)</span>
                    <span className={styles.stepper}>
                      <button type="button" aria-label="Disminuir medida vertical" onClick={() => stepNotch('notchDepth', -1)}>−</button>
                      <input ref={depthInputRef} id={`${editorId}-notch-depth`} type="number" min={MIN_MM} max={MAX_PHYSICAL_PARAMETER_MM} step="any" value={editor.form.notchDepth} onChange={(event) => updateForm('notchDepth', event.target.value)} inputMode="decimal" />
                      <button type="button" aria-label="Aumentar medida vertical" onClick={() => stepNotch('notchDepth', 1)}>+</button>
                    </span>
                  </label>
                  <div className={styles.cornerChoices} aria-label="Selección de punto interior">
                    <button type="button" aria-pressed={selectedInnerPoint === 'p-3'} onClick={() => selectInnerPoint('p-3')}>Punto interior vertical · p-3</button>
                    <button type="button" aria-pressed={selectedInnerPoint === 'p-4'} onClick={() => selectInnerPoint('p-4')}>Punto interior horizontal · p-4</button>
                  </div>
                </div>
              )}
            </section>
          </div>
          <section className={styles.previewPanel} aria-labelledby={`${editorId}-preview-title`}>
            <div className={styles.panelHeading}>
              <div><p className={styles.eyebrow}>Paso 3 · Verificar</p><h3 id={`${editorId}-preview-title`}>Vista previa en vivo</h3></div>
              <span className={styles.unitBadge}>mm</span>
            </div>
            <div className={styles.previewFrame} data-testid="piece-contour-preview">
              <GeometryTemplatePreview template={previewTemplate} physicalWidthMm={previewLength} physicalHeightMm={previewWidth} />
            </div>
            <p className={styles.previewHelp} role="status">{editor.form.shape === SHAPES.lShape ? 'Contorno L cerrado de seis puntos; la esquina interior se ajusta con los controles.' : 'Contorno rectangular cerrado de cuatro puntos.'}</p>
          </section>
        </div>
        <section className={styles.validation} aria-labelledby={`${editorId}-validation-title`}>
          <div><p className={styles.eyebrow}>Paso 4 · Validación</p><h3 id={`${editorId}-validation-title`}>Resumen de validación</h3></div>
          {validation.errors.length ? (
            <div className={styles.error} role="alert"><strong>No se puede guardar todavía.</strong><ul>{validation.errors.map((error) => <li key={error}>{error}</li>)}</ul></div>
          ) : <p className={styles.valid} role="status">✓ Contorno cerrado válido. Se guardará como plantilla canónica.</p>}
          {props.errorMessage && <p className={styles.error} role="alert">{props.errorMessage}</p>}
        </section>
        <footer className={styles.actions}>
          <button className={styles.cancel} type="button" onClick={props.onCancel}>{props.cancelLabel || 'Cancelar'}</button>
          <button className={styles.save} type="button" disabled={!validation.canonical || props.saving} onClick={saveContour}>{props.saving ? 'Guardando…' : (props.saveLabel || 'Guardar contorno')}</button>
        </footer>
      </div>
    </section>
  );
};
export { PieceContourEditor };
export default PieceContourEditor;
