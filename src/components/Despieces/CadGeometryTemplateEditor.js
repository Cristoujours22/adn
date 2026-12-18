import React, { useEffect, useId, useState } from 'react';
import GeometryTemplatePreview from './GeometryTemplatePreview';
import {
  createGeometryTemplateId,
  INITIAL_TEMPLATE_VERSION,
  SERVICE_GEOMETRY_PRIMITIVES,
  TEMPLATE_SCHEMA_VERSION,
  validateGeometryTemplate,
  MAX_PHYSICAL_PARAMETER_MM
} from '../../utils/geometryTemplates';
import styles from './CadGeometryTemplateEditor.module.css';

const PARAMETER_KEYS = Object.freeze({ circle: 'radiusMm', 'rounded-corners': 'radiusMm', chamfer: 'sizeMm' });
const PRIMITIVE_LABELS = Object.freeze({
  circle: 'Círculo',
  'rounded-corners': 'Esquinas redondeadas',
  chamfer: 'Chaflán'
});

const parameterKeyFor = (primitive, circleParameter = 'radiusMm') => (
  primitive === 'circle' ? circleParameter : PARAMETER_KEYS[primitive]
);

const parameterLabelFor = (key) => ({
  radiusMm: 'Radio (mm)',
  diameterMm: 'Diámetro (mm)',
  sizeMm: 'Tamaño (mm)'
}[key] || 'Medida (mm)');

const legacyParameterLabelFor = (key) => ({
  radiusMm: 'Radio en mm',
  diameterMm: 'Diámetro en mm',
  sizeMm: 'Tamaño en mm'
}[key] || 'Medida en mm');

const isSupportedPrimitive = (primitive) => SERVICE_GEOMETRY_PRIMITIVES.includes(primitive);

const getSource = (props) => (
  props.value
    ?? props.initialTemplate
    ?? props.initialDraft
    ?? props.initialCanonicalDraft
    ?? props.template
    ?? props.draft
    ?? null
);

const readInitialState = (source) => {
  let canonical = null;
  try {
    canonical = source ? validateGeometryTemplate(source) : null;
  } catch (error) {
    canonical = null;
  }
  const record = canonical || (source && typeof source === 'object' ? source : {});
  const primitive = isSupportedPrimitive(record.payload?.primitive) ? record.payload.primitive : 'circle';
  const sourceParameters = record.payload?.parameters && typeof record.payload.parameters === 'object'
    ? record.payload.parameters
    : {};
  const parameterKey = primitive === 'circle'
    ? (source === null || sourceParameters.radiusMm !== undefined ? 'radiusMm' : 'diameterMm')
    : parameterKeyFor(primitive);
  const sourceValue = sourceParameters[parameterKey];

  return {
    form: {
      name: typeof record.name === 'string' ? record.name : '',
      primitive,
      parameterKey,
      parameterValue: sourceValue === undefined || sourceValue === null ? '' : String(sourceValue)
    },
    identity: {
      id: typeof record.id === 'string' ? record.id : createGeometryTemplateId(),
      schemaVersion: Number.isInteger(record.schemaVersion) ? record.schemaVersion : TEMPLATE_SCHEMA_VERSION,
      templateVersion: Number.isInteger(record.templateVersion) ? record.templateVersion : INITIAL_TEMPLATE_VERSION,
      ...(typeof record.ownerId === 'string' ? { ownerId: record.ownerId } : {})
    }
  };
};

const makeCandidate = (editor) => {
  const numericValue = Number(editor.form.parameterValue);
  return {
    ...editor.identity,
    name: editor.form.name.trim(),
    kind: 'service-geometry',
    payload: {
      primitive: editor.form.primitive,
      parameters: { [editor.form.parameterKey]: numericValue }
    }
  };
};

const validationMessage = (error) => {
  const message = error?.message || '';
  if (/name|nombre/i.test(message)) return 'Escribe un nombre para la plantilla.';
  if (/parameter|parámetro|positive|positivo|finite|número|number/i.test(message)) return 'La medida debe ser un número mayor que cero.';
  return 'Revisa los datos de la plantilla.';
};

const validateEditor = (editor) => {
  const errors = [];
  const { form } = editor;
  if (!form.name.trim()) errors.push('Escribe un nombre para la plantilla.');
  if (!isSupportedPrimitive(form.primitive)) errors.push('Selecciona un tipo de geometría soportado.');
  const value = Number(form.parameterValue);
  if (!form.parameterValue.trim() || !Number.isFinite(value) || value <= 0 || value > MAX_PHYSICAL_PARAMETER_MM) {
    errors.push(`La ${parameterLabelFor(form.parameterKey).replace(' (mm)', '').toLowerCase()} debe ser mayor que cero.`);
  }
  if (errors.length) return { errors, canonical: null };
  try {
    return { errors: [], canonical: validateGeometryTemplate(makeCandidate(editor)) };
  } catch (error) {
    return { errors: [validationMessage(error)], canonical: null };
  }
};

const CadGeometryTemplateEditor = (props) => {
  const source = getSource(props);
  const [editor, setEditor] = useState(() => readInitialState(source));
  const [lastSource, setLastSource] = useState(source);
  const editorId = useId().replace(/:/g, '');
  const validation = validateEditor(editor);

  useEffect(() => {
    if (source !== lastSource) {
      setEditor(readInitialState(source));
      setLastSource(source);
    }
  }, [lastSource, source]);

  const updateForm = (field, value) => {
    setEditor((current) => ({ ...current, form: { ...current.form, [field]: value } }));
  };

  const changePrimitive = (primitive) => {
    setEditor((current) => ({
      ...current,
      form: {
        ...current.form,
        primitive,
        parameterKey: parameterKeyFor(primitive),
        parameterValue: ''
      }
    }));
  };

  const changeCircleParameter = (parameterKey) => {
    setEditor((current) => ({
      ...current,
      form: { ...current.form, parameterKey, parameterValue: '' }
    }));
  };

  const previewValue = Number(editor.form.parameterValue);
  const previewTemplate = {
    ...editor.identity,
    name: editor.form.name.trim() || 'Borrador de geometría',
    kind: 'service-geometry',
    payload: {
      primitive: editor.form.primitive,
      parameters: {
        [editor.form.parameterKey]: Number.isFinite(previewValue) && previewValue > 0 ? previewValue : 1
      }
    }
  };
  const previewHelp = ['rounded-corners', 'chamfer'].includes(editor.form.primitive)
    ? `${PRIMITIVE_LABELS[editor.form.primitive]} · Se aplica a las cuatro esquinas.`
    : `${PRIMITIVE_LABELS[editor.form.primitive]} · Vista previa actualizada.`;
  const onSubmit = (event) => {
    event.preventDefault();
    if (!validation.canonical) return;
    props.onSave?.(validation.canonical);
  };

  return (
    <section className={styles.editor} aria-labelledby={`${editorId}-title`} data-testid="cad-geometry-template-editor">
      <header className={styles.header}>
        <div>
          <p className={styles.eyebrow}>Flujo guiado · plantilla privada</p>
          <h2 id={`${editorId}-title`}>Editor guiado de plantilla CAD</h2>
          <p className={styles.subtitle}>Define el tipo, sus medidas y verifica la geometría antes de guardar.</p>
        </div>
        <span className={styles.statusBadge}>{source !== null ? 'Edición' : 'Nueva'}</span>
      </header>

      <form onSubmit={onSubmit} onKeyDown={(event) => { if (event.key === 'Enter' && event.target.tagName !== 'BUTTON') event.preventDefault(); }}>
        <div className={styles.layout}>
          <div className={styles.formColumn}>
            <section className={styles.panel} aria-labelledby={`${editorId}-details`}>
              <p className={styles.eyebrow}>Paso 1 · Datos</p>
              <h3 id={`${editorId}-details`}>Identifica la plantilla</h3>
              <label className={styles.field} htmlFor={`${editorId}-name`}>
                <span>Nombre de la plantilla</span>
                <input id={`${editorId}-name`} type="text" value={editor.form.name} onChange={(event) => updateForm('name', event.target.value)} autoComplete="off" autoFocus={source === null} />
              </label>
              <label className={styles.field} htmlFor={`${editorId}-primitive`}>
                <span>Tipo de geometría (Primitiva)</span>
                <select id={`${editorId}-primitive`} value={editor.form.primitive} onChange={(event) => changePrimitive(event.target.value)}>
                  {SERVICE_GEOMETRY_PRIMITIVES.map((primitive) => <option value={primitive} key={primitive}>{PRIMITIVE_LABELS[primitive]}</option>)}
                </select>
              </label>
            </section>

            <section className={styles.panel} aria-labelledby={`${editorId}-parameters`}>
              <p className={styles.eyebrow}>Paso 2 · Dimensiones</p>
              <h3 id={`${editorId}-parameters`}>Parámetros físicos</h3>
              {editor.form.primitive === 'circle' && (
                <label className={styles.field} htmlFor={`${editorId}-circle-key`}>
                  <span>Semántica del círculo · Medida física</span>
                  <select id={`${editorId}-circle-key`} value={editor.form.parameterKey} onChange={(event) => changeCircleParameter(event.target.value)}>
                    <option value="radiusMm">Radio</option>
                    <option value="diameterMm">Diámetro</option>
                  </select>
                </label>
              )}
              <label className={styles.field} htmlFor={`${editorId}-value`}>
                <span>{parameterLabelFor(editor.form.parameterKey)} · {legacyParameterLabelFor(editor.form.parameterKey)}</span>
                <input
                  id={`${editorId}-value`}
                  type="number"
                  min="0.001"
                  step="any"
                  value={editor.form.parameterValue}
                  onChange={(event) => updateForm('parameterValue', event.target.value)}
                  inputMode="decimal"
                  aria-label={`${parameterLabelFor(editor.form.parameterKey)} · ${legacyParameterLabelFor(editor.form.parameterKey)}`}
                />
              </label>
            </section>
          </div>

          <section className={styles.previewPanel} aria-labelledby={`${editorId}-preview-title`}>
            <div className={styles.panelHeading}>
              <div><p className={styles.eyebrow}>Paso 3 · Verificar</p><h3 id={`${editorId}-preview-title`}>Vista previa en vivo</h3></div>
              <span className={styles.unitBadge}>mm</span>
            </div>
            <div className={styles.previewFrame} data-testid="cad-geometry-template-preview">
              <GeometryTemplatePreview
                template={previewTemplate}
                physicalWidthMm={props.physicalWidthMm ?? props.widthMm ?? 600}
                physicalHeightMm={props.physicalHeightMm ?? props.heightMm ?? 400}
                viewport={props.viewport}
              />
            </div>
            <p className={styles.previewHelp} role="status" aria-label={previewHelp}>{previewHelp}</p>
          </section>
        </div>

        <section className={styles.validation} aria-labelledby={`${editorId}-validation-title`}>
          <div>
            <p className={styles.eyebrow}>Paso 4 · Validación</p>
            <h3 id={`${editorId}-validation-title`}>Resumen de validación</h3>
          </div>
          {validation.errors.length ? (
            <div className={styles.error} role="alert"><strong>No se puede guardar todavía.</strong><ul>{validation.errors.map((error) => <li key={error}>{error}</li>)}</ul></div>
          ) : <p className={styles.valid} role="status">✓ Datos completos. La plantilla cumple el esquema canónico.</p>}
          {props.errorMessage && <p className={styles.error} role="alert">{props.errorMessage}</p>}
        </section>

        <footer className={styles.actions}>
          <button className={styles.cancel} type="button" onClick={props.onCancel}>{props.cancelLabel || 'Cancelar'}</button>
          <button className={styles.save} type="submit" disabled={!validation.canonical || props.saving}>
            {props.saving ? (props.savingLabel || 'Guardando…') : (props.saveLabel || 'Guardar plantilla')}
          </button>
        </footer>
      </form>
    </section>
  );
};

export { CadGeometryTemplateEditor };
export default CadGeometryTemplateEditor;
