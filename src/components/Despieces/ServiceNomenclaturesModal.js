import React, { useEffect, useMemo, useRef, useState } from 'react';
import styles from './ServiceNomenclaturesModal.module.css';

const EMPTY_TEMPLATE_DRAFT = {
  name: '',
  primitive: 'circle',
  parameterKey: 'radiusMm',
  parameterValue: ''
};

const parameterKeyForPrimitive = (primitive) => {
  if (primitive === 'rounded-corners') return 'radiusMm';
  if (primitive === 'chamfer') return 'sizeMm';
  return 'radiusMm';
};

const templateDraftFromRecord = (template) => {
  const primitive = template?.payload?.primitive || 'circle';
  const parameters = template?.payload?.parameters || {};
  const parameterKey = primitive === 'circle'
    ? (parameters.radiusMm !== undefined ? 'radiusMm' : 'diameterMm')
    : parameterKeyForPrimitive(primitive);
  const value = parameters[parameterKey] ?? parameters.radiusMm ?? parameters.sizeMm ?? '';
  return {
    name: template?.name || '',
    primitive,
    parameterKey,
    parameterValue: value === '' ? '' : String(value)
  };
};

const parameterLabel = (parameterKey) => {
  if (parameterKey === 'diameterMm') return 'Diámetro en mm';
  if (parameterKey === 'sizeMm') return 'Tamaño en mm';
  return 'Radio en mm';
};

const serviceName = (service) => service?.nombreOriginal || service?.name || '';
const serviceCode = (service) => service?.nomenclatura || service?.code || '';
const FOCUSABLE_SELECTOR = 'a[href], button:not([disabled]), input:not([disabled]), select:not([disabled]), textarea:not([disabled]), [tabindex]:not([tabindex="-1"])';

const ServiceNomenclaturesModal = ({
  isOpen,
  services = [],
  serviceForm = {},
  editingService,
  searchTerm = '',
  templates = [],
  templatesLoading = false,
  templatesError = '',
  templatesWarning = '',
  templateActionError = '',
  templateSaving = false,
  onRetryTemplates,
  onClose,
  onOpenServiceDictionaryImport,
  onServiceFormChange,
  onSubmitService,
  onCancelServiceEdit,
  onSearchChange,
  onToggleServiceActive,
  onToggleAllServices,
  onSaveUserServicesAsDefault,
  onRestoreDefaultServices,
  onEditService,
  onRemoveService,
  onCreateTemplate,
  onSaveTemplate,
  onDuplicateTemplate,
  onDeleteTemplate
}) => {
  const [templateMode, setTemplateMode] = useState('library');
  const [templateBeingEdited, setTemplateBeingEdited] = useState(null);
  const [templateDraft, setTemplateDraft] = useState(EMPTY_TEMPLATE_DRAFT);
  const [templateFormError, setTemplateFormError] = useState('');
  const [pendingDeleteId, setPendingDeleteId] = useState(null);
  const dialogRef = useRef(null);
  const previouslyFocusedElementRef = useRef(null);
  const onCloseRef = useRef(onClose);
  onCloseRef.current = onClose;

  useEffect(() => {
    const restoreFocus = () => {
      const previouslyFocusedElement = previouslyFocusedElementRef.current;
      previouslyFocusedElementRef.current = null;
      if (
        previouslyFocusedElement
        && previouslyFocusedElement.isConnected !== false
        && typeof previouslyFocusedElement.focus === 'function'
      ) {
        previouslyFocusedElement.focus();
      }
    };

    if (!isOpen) {
      restoreFocus();
      return undefined;
    }

    previouslyFocusedElementRef.current = document.activeElement;
    dialogRef.current?.focus();

    const handleDocumentKeyDown = (event) => {
      if (event.key === 'Escape') {
        event.preventDefault();
        onCloseRef.current?.();
        return;
      }
      if (event.key !== 'Tab') return;

      const dialog = dialogRef.current;
      if (!dialog) return;
      const focusableElements = Array.from(dialog.querySelectorAll(FOCUSABLE_SELECTOR));
      if (focusableElements.length === 0) {
        event.preventDefault();
        dialog.focus();
        return;
      }

      const firstFocusableElement = focusableElements[0];
      const lastFocusableElement = focusableElements[focusableElements.length - 1];
      const currentElement = document.activeElement;
      const shouldMoveToBoundary = !dialog.contains(currentElement) || currentElement === dialog;
      const shouldWrap = event.shiftKey
        ? currentElement === firstFocusableElement
        : currentElement === lastFocusableElement;

      if (shouldMoveToBoundary || shouldWrap) {
        event.preventDefault();
        (event.shiftKey ? lastFocusableElement : firstFocusableElement).focus();
      }
    };

    document.addEventListener('keydown', handleDocumentKeyDown);
    return () => {
      document.removeEventListener('keydown', handleDocumentKeyDown);
      restoreFocus();
    };
  }, [isOpen]);

  useEffect(() => {
    if (!isOpen) {
      setTemplateMode('library');
      setTemplateBeingEdited(null);
      setTemplateDraft(EMPTY_TEMPLATE_DRAFT);
      setTemplateFormError('');
      setPendingDeleteId(null);
    }
  }, [isOpen]);

  const filteredServices = useMemo(() => {
    const term = String(searchTerm || '').toLowerCase();
    return services.filter((service) => (
      serviceName(service).toLowerCase().includes(term)
      || serviceCode(service).toLowerCase().includes(term)
    ));
  }, [searchTerm, services]);

  if (!isOpen) return null;

  const beginCreateTemplate = () => {
    setTemplateBeingEdited(null);
    setTemplateDraft(EMPTY_TEMPLATE_DRAFT);
    setTemplateFormError('');
    setPendingDeleteId(null);
    setTemplateMode('create');
  };

  const beginEditTemplate = (template) => {
    setTemplateBeingEdited(template);
    setTemplateDraft(templateDraftFromRecord(template));
    setTemplateFormError('');
    setPendingDeleteId(null);
    setTemplateMode('edit');
  };

  const cancelTemplateEdit = () => {
    setTemplateMode('library');
    setTemplateBeingEdited(null);
    setTemplateDraft(EMPTY_TEMPLATE_DRAFT);
    setTemplateFormError('');
  };

  const updateTemplateDraft = (field, value) => {
    setTemplateDraft((current) => {
      if (field === 'primitive') {
        return {
          ...current,
          primitive: value,
          parameterKey: value === 'circle' ? current.parameterKey : parameterKeyForPrimitive(value)
        };
      }
      return { ...current, [field]: value };
    });
    setTemplateFormError('');
  };

  const submitTemplate = async (event) => {
    event.preventDefault();
    const name = String(templateDraft.name || '').trim();
    const parameterValue = Number(templateDraft.parameterValue);
    if (!name) {
      setTemplateFormError('Escribe un nombre para la plantilla.');
      return;
    }
    if (!Number.isFinite(parameterValue) || parameterValue <= 0) {
      setTemplateFormError('Indica un parámetro físico positivo en milímetros.');
      return;
    }

    const details = {
      name,
      primitive: templateDraft.primitive,
      parameterKey: templateDraft.parameterKey,
      parameterValue
    };
    try {
      if (templateMode === 'edit') {
        if (typeof onSaveTemplate !== 'function') {
          throw new Error('La operación de edición no está disponible.');
        }
        await onSaveTemplate(templateBeingEdited, details);
      } else {
        if (typeof onCreateTemplate !== 'function') {
          throw new Error('La operación de creación no está disponible.');
        }
        await onCreateTemplate(details);
      }
      setTemplateMode('library');
      setTemplateBeingEdited(null);
      setTemplateDraft(EMPTY_TEMPLATE_DRAFT);
      setTemplateFormError('');
    } catch (error) {
      setTemplateFormError(error.message || 'No se pudo guardar la plantilla.');
    }
  };

  const confirmDelete = async () => {
    if (!pendingDeleteId) return;
    try {
      if (typeof onDeleteTemplate !== 'function') {
        throw new Error('La operación de eliminación no está disponible.');
      }
      await onDeleteTemplate(pendingDeleteId);
      setPendingDeleteId(null);
      setTemplateFormError('');
    } catch (error) {
      setTemplateFormError(error.message || 'No se pudo eliminar la plantilla.');
    }
  };

  const duplicateTemplate = async (template) => {
    try {
      if (typeof onDuplicateTemplate !== 'function') {
        throw new Error('La operación de duplicación no está disponible.');
      }
      await onDuplicateTemplate(template);
      setTemplateFormError('');
    } catch (error) {
      setTemplateFormError(error.message || 'No se pudo duplicar la plantilla.');
    }
  };

  const selectedTemplate = templates.find((template) => template.id === serviceForm.geometryTemplateId);

  return (
    <div className={styles.overlay} onMouseDown={(event) => { if (event.target === event.currentTarget) onClose?.(); }}>
      <div
        ref={dialogRef}
        className={styles.dialog}
        role="dialog"
        aria-modal="true"
        aria-labelledby="service-nomenclatures-title"
        tabIndex="-1"
      >
        <header className={styles.header}>
          <div>
            <p className={styles.eyebrow}>Flujo guiado</p>
            <h2 id="service-nomenclatures-title">Gestión de Nomenclaturas (Servicios)</h2>
            <p className={styles.subtitle}>Define el servicio, asocia una geometría privada y conserva el catálogo existente.</p>
          </div>
          <button type="button" className={styles.closeButton} onClick={onClose} aria-label="Cerrar">×</button>
        </header>

        <nav className={styles.stepper} aria-label="Pasos del formulario">
          <a href="#service-identity">1 · Servicio</a>
          <a href="#geometry-association">2 · Asociación</a>
          <a href="#template-library">3 · Biblioteca</a>
        </nav>

        <div className={styles.content}>
          <section id="service-identity" className={styles.section} aria-labelledby="service-identity-title">
            <div className={styles.sectionHeading}>
              <div>
                <p className={styles.eyebrow}>Paso 1</p>
                <h3 id="service-identity-title">Identidad del servicio</h3>
              </div>
              <button type="button" className={styles.secondaryButton} onClick={onOpenServiceDictionaryImport}>
                Importar diccionario JSON
              </button>
            </div>
            <p className={styles.help}>La importación sigue disponible y reemplaza el catálogo sólo después de una confirmación explícita.</p>
            <form className={styles.serviceForm} onSubmit={(event) => { event.preventDefault(); onSubmitService?.(event); }}>
              <div className={styles.formGrid}>
                <label className={styles.field} htmlFor="service-name">
                  <span>Nombre Original</span>
                  <input id="service-name" type="text" value={serviceForm.nombre || ''} onChange={(event) => onServiceFormChange?.('nombre', event.target.value)} placeholder="Nombre Original (ej: Calado)" />
                </label>
                <label className={styles.field} htmlFor="service-code">
                  <span>Nomenclatura</span>
                  <input id="service-code" type="text" value={serviceForm.nomenclatura || ''} onChange={(event) => onServiceFormChange?.('nomenclatura', event.target.value)} placeholder="Nomenclatura (ej: CAL)" />
                </label>
                <label className={styles.field} htmlFor="service-aliases">
                  <span>Alias del servicio</span>
                  <input id="service-aliases" type="text" value={serviceForm.aliases || ''} onChange={(event) => onServiceFormChange?.('aliases', event.target.value)} placeholder="Alias (separados por coma)" />
                </label>
                <label className={styles.field} htmlFor="service-charge-type">
                  <span>Tipo de cobro</span>
                  <select id="service-charge-type" value={serviceForm.tipoCobro || 'unidad'} onChange={(event) => onServiceFormChange?.('tipoCobro', event.target.value)}>
                    <option value="unidad">Por Unidad / Hueco</option>
                    <option value="ml_largo">Metro Lineal (Largo)</option>
                    <option value="ml_ancho">Metro Lineal (Ancho)</option>
                    <option value="ml_largo_ancho">Metro Lineal (Largo + Ancho)</option>
                    <option value="ml_perimetro">Metro Lineal (Perímetro)</option>
                    <option value="m2">Metro Cuadrado (m²)</option>
                    <option value="escala_60">Escala Tamaño (cada 60cm)</option>
                  </select>
                </label>
              </div>
              <div className={styles.actionRow}>
                <button type="submit" className={styles.primaryButton}>{editingService ? 'Actualizar' : 'Agregar'}</button>
                {editingService && <button type="button" className={styles.dangerButton} onClick={onCancelServiceEdit}>Cancelar</button>}
              </div>
            </form>
          </section>

          <section id="geometry-association" className={styles.section} aria-labelledby="geometry-association-title">
            <div className={styles.sectionHeading}>
              <div>
                <p className={styles.eyebrow}>Paso 2</p>
                <h3 id="geometry-association-title">Asociación de geometría</h3>
              </div>
              {selectedTemplate && <span className={styles.badge}>Asociada: {selectedTemplate.name}</span>}
            </div>
            <p className={styles.help}>La asociación es opcional. No modifica todavía el planProfile; esa resolución queda para T4/T5.</p>
            <div className={styles.associationRow}>
              <label className={styles.field} htmlFor="service-geometry-template">
                <span>Geometría asociada (opcional)</span>
                <select id="service-geometry-template" aria-label="Geometría asociada" value={serviceForm.geometryTemplateId || ''} onChange={(event) => onServiceFormChange?.('geometryTemplateId', event.target.value)}>
                  <option value="">Sin geometría</option>
                  {templates.map((template) => <option key={template.id} value={template.id}>{template.name}</option>)}
                </select>
              </label>
              {serviceForm.geometryTemplateId && <button type="button" className={styles.secondaryButton} onClick={() => onServiceFormChange?.('geometryTemplateId', '')}>Quitar geometría</button>}
            </div>
          </section>

          <section id="template-library" className={styles.section} aria-labelledby="template-library-title">
            <div className={styles.sectionHeading}>
              <div>
                <p className={styles.eyebrow}>Paso 3</p>
                <h3 id="template-library-title">Biblioteca de plantillas</h3>
              </div>
              {templateMode === 'library' && <button type="button" className={styles.primaryButton} onClick={beginCreateTemplate}>Crear plantilla</button>}
            </div>
            <p className={styles.help}>Plantillas privadas, versionadas y editables sin escribir JSON.</p>
            {templatesError && (
              <div className={styles.actionRow}>
                <p className={styles.alert} role="alert">{templatesError}</p>
                {typeof onRetryTemplates === 'function' ? (
                  <button type="button" className={styles.secondaryButton} onClick={onRetryTemplates}>
                    Reintentar carga de plantillas
                  </button>
                ) : (
                  <p className={styles.alert} role="alert">
                    El reintento de carga no está disponible. Recarga la página para volver a intentarlo.
                  </p>
                )}
              </div>
            )}
            {templateActionError && <p className={styles.alert} role="alert">{templateActionError}</p>}
            {templateFormError && templateMode === 'library' && !templateActionError && <p className={styles.alert} role="alert">{templateFormError}</p>}
            {templatesWarning && <p className={styles.warning} role="status">{templatesWarning}</p>}

            {templateMode !== 'library' && (
              <form className={styles.templateForm} onSubmit={submitTemplate}>
                <div className={styles.formGrid}>
                  <label className={styles.field} htmlFor="template-name">
                    <span>Nombre de la plantilla</span>
                    <input id="template-name" type="text" value={templateDraft.name} onChange={(event) => updateTemplateDraft('name', event.target.value)} autoFocus />
                  </label>
                  <label className={styles.field} htmlFor="template-primitive">
                    <span>Primitiva</span>
                    <select id="template-primitive" value={templateDraft.primitive} onChange={(event) => updateTemplateDraft('primitive', event.target.value)}>
                      <option value="circle">Círculo</option>
                      <option value="rounded-corners">Esquinas redondeadas</option>
                      <option value="chamfer">Chaflán</option>
                    </select>
                  </label>
                  {templateDraft.primitive === 'circle' && (
                    <label className={styles.field} htmlFor="template-parameter-kind">
                      <span>Medida física</span>
                      <select id="template-parameter-kind" value={templateDraft.parameterKey} onChange={(event) => updateTemplateDraft('parameterKey', event.target.value)}>
                        <option value="radiusMm">Radio</option>
                        <option value="diameterMm">Diámetro</option>
                      </select>
                    </label>
                  )}
                  <label className={styles.field} htmlFor="template-parameter-value">
                    <span>{parameterLabel(templateDraft.parameterKey)}</span>
                    <input id="template-parameter-value" type="number" min="0.001" step="any" value={templateDraft.parameterValue} onChange={(event) => updateTemplateDraft('parameterValue', event.target.value)} />
                  </label>
                </div>
                <p className={styles.help}>El registro se guarda con schema/version/owner y un único parámetro físico compatible.</p>
                {templateFormError && !templateActionError && <p className={styles.alert} role="alert">{templateFormError}</p>}
                <div className={styles.actionRow}>
                  <button type="submit" className={styles.primaryButton} disabled={templateSaving}>
                    {templateSaving ? 'Guardando…' : templateMode === 'edit' ? 'Guardar cambios de plantilla' : 'Guardar nueva plantilla'}
                  </button>
                  <button type="button" className={styles.secondaryButton} onClick={cancelTemplateEdit}>Cancelar plantilla</button>
                </div>
              </form>
            )}

            {templatesLoading && <p className={styles.emptyState}>Cargando plantillas privadas…</p>}
            {!templatesLoading && templates.length === 0 && templateMode === 'library' && (
              <div className={styles.emptyState}><strong>No hay plantillas privadas</strong><span>Crea una geometría para asociarla a un servicio.</span></div>
            )}
            {!templatesLoading && templates.length > 0 && (
              <div className={styles.templateList} aria-live="polite">
                {templates.map((template) => {
                  const primitive = template.payload?.primitive || 'geometría';
                  const parameters = template.payload?.parameters || {};
                  const parameter = Object.entries(parameters).map(([key, value]) => `${key}: ${value} mm`).join(', ');
                  return (
                    <article className={styles.templateCard} key={template.id}>
                      <div>
                        <h4>{template.name}</h4>
                        <p>{primitive} · {parameter} · versión {template.templateVersion}</p>
                        {serviceForm.geometryTemplateId === template.id && <span className={styles.associated}>Seleccionada para este servicio</span>}
                      </div>
                      <div className={styles.cardActions}>
                        <button type="button" className={styles.secondaryButton} onClick={() => onServiceFormChange?.('geometryTemplateId', template.id)}>Usar {template.name}</button>
                        <button type="button" className={styles.secondaryButton} aria-label={`Editar ${template.name}`} onClick={() => beginEditTemplate(template)}>Editar</button>
                        <button type="button" className={styles.secondaryButton} aria-label={`Duplicar ${template.name}`} onClick={() => duplicateTemplate(template)}>Duplicar</button>
                        <button type="button" className={styles.dangerButton} aria-label={`Eliminar ${template.name}`} onClick={() => setPendingDeleteId(template.id)}>Eliminar</button>
                      </div>
                      {pendingDeleteId === template.id && (
                        <div className={styles.confirmation} role="group" aria-label={`Confirmación de eliminación de ${template.name}`}>
                          <span>¿Confirma la eliminación de {template.name}? Las asociaciones existentes conservarán su identificador.</span>
                          <button type="button" className={styles.dangerButton} aria-label={`Confirmar eliminación de ${template.name}`} onClick={confirmDelete}>Confirmar eliminación</button>
                          <button type="button" className={styles.secondaryButton} onClick={() => setPendingDeleteId(null)}>No eliminar</button>
                        </div>
                      )}
                    </article>
                  );
                })}
              </div>
            )}
          </section>

          <section className={styles.section} aria-labelledby="catalog-title">
            <div className={styles.sectionHeading}>
              <div>
                <p className={styles.eyebrow}>Catálogo</p>
                <h3 id="catalog-title">Servicios guardados</h3>
              </div>
              <label className={styles.searchField} htmlFor="service-search"><span>Buscar servicio</span><input id="service-search" type="search" placeholder="Buscar servicio..." value={searchTerm} onChange={(event) => onSearchChange?.(event.target.value)} /></label>
            </div>
            <div className={styles.catalogActions}>
              <button
                type="button"
                className={styles.secondaryButton}
                disabled={services.length === 0}
                onClick={onToggleAllServices}
              >
                {services.length === 0 ? 'Sin servicios' : services.every((service) => service.activo !== false) ? 'Ocultar Todos' : 'Mostrar Todos'}
              </button>
              <button type="button" className={styles.secondaryButton} onClick={onSaveUserServicesAsDefault}>Guardar como Mis Defaults</button>
              <button type="button" className={styles.secondaryButton} onClick={onRestoreDefaultServices}>Restaurar Servicios Excel</button>
            </div>
            {filteredServices.length === 0 ? <p className={styles.emptyState}>No hay nomenclaturas agregadas.</p> : (
              <div className={styles.serviceList}>
                {filteredServices.map((service) => (
                  <article className={styles.serviceCard} key={service.nomenclatura || service.code}>
                    <label className={styles.activeToggle}><input type="checkbox" checked={service.activo !== false} onChange={() => onToggleServiceActive?.(serviceCode(service))} /><span>Activo</span></label>
                    <div><strong>{serviceName(service)}</strong><span>{serviceCode(service)}</span><small>{Array.isArray(service.aliases) ? service.aliases.join(', ') : ''}</small>{service.geometryTemplateId && <small>Geometría: {templates.find((template) => template.id === service.geometryTemplateId)?.name || service.geometryTemplateId}</small>}</div>
                    <div className={styles.cardActions}><button type="button" className={styles.secondaryButton} aria-label={`Editar servicio ${serviceName(service)}`} onClick={() => onEditService?.(service)}>Editar</button><button type="button" className={styles.dangerButton} aria-label={`Eliminar servicio ${serviceName(service)}`} onClick={() => onRemoveService?.(serviceCode(service))}>Eliminar</button></div>
                  </article>
                ))}
              </div>
            )}
          </section>
        </div>
        <footer className={styles.footer}>
          <button type="button" className={styles.secondaryButton} onClick={onClose}>Cancelar y cerrar</button>
        </footer>
      </div>
    </div>
  );
};

export default ServiceNomenclaturesModal;
export { parameterKeyForPrimitive, templateDraftFromRecord };
