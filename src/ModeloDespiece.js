import React, { useState, useCallback, useEffect, useMemo, useRef } from 'react';
import { useParams } from 'react-router-dom';
import { collection, addDoc, doc, getDoc, query, where, getDocs, setDoc, updateDoc, deleteDoc, writeBatch } from 'firebase/firestore';
import { db } from './credenciales';
import Menu from './menu';
import estilos from './App.module.css';
import { useAuth } from './authContext';
import TabsDespiece from './components/Despieces/TabsDespiece';
import PanelResumen from './components/Despieces/PanelResumen';
import TablaPiezas from './components/Despieces/TablaPiezas';
import { useTheme } from './ThemeContext';
import { calculateCanonicalServiceTotals, aplicarDespieceAutomatico, MODOS_DESPECIE, detectServiceOccurrences, applyValidatedService, getServiceSelectionAlert } from './utils/despieceCalculations';
import { deterministicServiceId, hydrateDespieceSchema } from './utils/moduleIdentity';
import ServicesCarousel from './components/Despieces/ServicesCarousel';
import FindReplaceModal from './components/Despieces/FindReplaceModal';
import ModuleRenameModal from './components/Despieces/ModuleRenameModal';
import {
  FIRESTORE_DOCUMENT_TOO_LARGE_ERROR_CODE,
  persistDespieceSnapshot
} from './services/despiecePersistence';
import {
  DEFAULT_MODULE_DETECTION_CONFIG,
  buildModuleDetectionMetadata,
  getProjectModuleDetectionConfig,
  getUserModuleDetectionConfig,
  getModuleKey,
  normalizeModuleDetectionConfig
} from './utils/moduleDetection';
import ModuleDetectionSettingsModal from './components/Despieces/ModuleDetectionSettingsModal';
import ServiceDictionaryImport from './components/Despieces/ServiceDictionaryImport';
import ServiceNomenclaturesModal from './components/Despieces/ServiceNomenclaturesModal';
import SuperGroupDialog from './components/Despieces/SuperGroupDialog';
import ServicePlanEditor from './components/Despieces/ServicePlanEditor';
import {
  applySuperGroupPreview,
  createSuperGroupPreview,
  reconcileSuperGroups,
  resolveSelectedModules,
  ungroupSuperGroup
} from './utils/superGrouping';
import { normalizeServiceText, validateServiceAliasCollisions } from './utils/serviceMatching';
import { resolveServiceCatalog } from './utils/serviceCatalog';
import {
  applyServicePlanToDespieces,
  cloneServicePlan,
  compactServicePlansInDespieces,
  createServicePlanSeed,
  synchronizeServicePlanWithRow
} from './utils/servicePlans';
import {
  createGeometryTemplateId,
  duplicateGeometryTemplate,
  INITIAL_TEMPLATE_VERSION,
  TEMPLATE_SCHEMA_VERSION
} from './utils/geometryTemplates';
import {
  deleteGeometryTemplate,
  listGeometryTemplates,
  saveGeometryTemplate
} from './services/geometryTemplatePersistence';

const MAX_PENDING_GEOMETRY_TEMPLATE_CREATES = 8;

export const shouldApplyHydratedServiceCatalog = (loadVersion, currentVersion) => (
  loadVersion === currentVersion
);

export const resolveServicePlanDespieceId = (editorState, activeDespieceId) => (
  editorState?.despieceId || activeDespieceId
);

export const coordinateServiceSelection = (filas, services, selection, dependencies = { detectServiceOccurrences, applyValidatedService }) => {
  const result = dependencies.detectServiceOccurrences(filas, services, selection?.serviceId);
  if (result.status !== 'valid' || result.serviceId !== selection?.serviceId || !selection?.accepted) {
    return { type: 'alert', role: 'alert', message: getServiceSelectionAlert(selection) };
  }
  return { type: 'accepted', rows: dependencies.applyValidatedService(filas, result), result };
};

export const validatePersistenceIdentity = (projectName, clientName) => {
  if (!String(projectName || '').trim() || !String(clientName || '').trim()) {
    throw new Error('Client and project names are required before saving.');
  }
};

export const updateServiceDefinition = (service, changes) => {
  const nextService = {
    ...(service || {}),
    ...changes,
    serviceId: service?.serviceId || deterministicServiceId(changes.nomenclatura)
  };

  if (
    Object.prototype.hasOwnProperty.call(changes, 'geometryTemplateId')
    && (changes.geometryTemplateId === '' || changes.geometryTemplateId == null)
  ) {
    delete nextService.geometryTemplateId;
  }

  return nextService;
};

export const coordinateSnapshotPersistence = async (snapshot, persist, { onCommit, history, defaults } = {}) => {
  const result = await persist(snapshot, { history, defaults, onPrimaryCommit: ({ documentId }) => onCommit?.(snapshot, documentId) }) || { retry: null };
  return { ...result, warning: result.retry ? 'Project saved, but a secondary backup failed. Retry is available.' : '' };
};

export const resolveDuplicateDocumentId = (existingDocs, isAutoSave, confirmOverwrite) => {
  if (existingDocs.empty || isAutoSave) return undefined;
  return confirmOverwrite() ? existingDocs.docs[0].id : null;
};

// Generador de ID único estable
let rowIdCounter = Date.now(); // Iniciar con timestamp para evitar colisiones entre sesiones
const createNewRow = () => ({
  id: `row_${rowIdCounter++}`,
  cant: '', largo: '', ancho: '', detalle: '', rotar: '', l1: '', l2: '', a1: '', a2: '', narizCobro: '', enchapeCobro: ''
});

// Generador de ID para despieces (pestañas)
let despieceIdCounter = Date.now();
const createNewDespiece = (name = "Despiece 1") => ({
  id: `tab_${despieceIdCounter++}`,
  nombre: name,
  filas: [createNewRow()],
  superGroups: []
});

export const getSelectedRowIdsForSuperGrouping = (rows = [], rowSelection) => {
  const selectedIndexes = new Set(
    rowSelection instanceof Set ? [...rowSelection] : Array.isArray(rowSelection) ? rowSelection : []
  );
  return (Array.isArray(rows) ? rows : [])
    .filter((row, index) => selectedIndexes.has(index) && row?.id != null)
    .map((row) => row.id);
};

export const canCreateSuperGroup = (rows = [], rowSelection, configuration) => (
  resolveSelectedModules(rows, getSelectedRowIdsForSuperGrouping(rows, rowSelection), configuration).length >= 2
);

export const buildVersionSnapshot = (datos = {}, configuration) => ({
  datos: compactServicePlansInDespieces(datos.despieces),
  serviciosGuardados: datos.servicios,
  proyecto: datos.proyecto,
  cliente: datos.cliente,
  ...buildModuleDetectionMetadata(configuration)
});

export const restoreVersionSnapshot = (version = {}, fallbackConfiguration) => {
  const hasSavedConfiguration = Object.prototype.hasOwnProperty.call(version, 'moduleDetectionConfig');
  const configuration = hasSavedConfiguration
    ? getProjectModuleDetectionConfig(version)
    : normalizeModuleDetectionConfig(fallbackConfiguration);
  const despieces = Array.isArray(version.datos) ? version.datos.map((despiece) => ({
    ...despiece,
    superGroups: reconcileSuperGroups(
      despiece?.filas || [],
      despiece?.superGroups || [],
      configuration
    )
  })) : [];

  return {
    despieces,
    moduleDetectionConfig: configuration,
    serviciosGuardados: version.serviciosGuardados
  };
};

const normalizeStoredCantoValue = (value) => {
  if (value === true) return '1';
  if (value === false || value == null || value === '') return '';
  const stringValue = String(value);
  return /^[1-8]$/.test(stringValue) ? stringValue : '';
};

const normalizeReglasCantoConfig = (config) => {
  if (!config || typeof config !== 'object') return config;

  return Object.fromEntries(
    Object.entries(config).map(([modo, opciones]) => [
      modo,
      Object.fromEntries(
        Object.entries(opciones || {}).map(([opcion, reglas]) => [
          opcion,
          Array.isArray(reglas)
            ? reglas.map((regla) => ({
                ...regla,
                l1: normalizeStoredCantoValue(regla.l1),
                l2: normalizeStoredCantoValue(regla.l2),
                a1: normalizeStoredCantoValue(regla.a1),
                a2: normalizeStoredCantoValue(regla.a2)
              }))
            : []
        ])
      )
    ])
  );
};

// El catálogo especial comienza vacío y sólo se completa mediante una importación explícita.
export const DEFAULT_SERVICES = [];

export const persistUserServiceCatalog = async (userId, services) => {
  if (!userId) {
    throw new Error('Debes estar autenticado para guardar el catálogo global.');
  }

  const userServicesRef = doc(db, 'userServices', userId);
  await setDoc(userServicesRef, {
    userId,
    servicios: services,
    fechaActualizacion: new Date().toLocaleDateString()
  });
};

export const normalizeServiceAliases = (value) => (
  String(value || '')
    .split(',')
    .map((alias) => alias.trim())
    .filter(Boolean)
);

export const normalizeStoredService = (service) => {
  if (typeof service === 'string') {
    return { nombreOriginal: service, nomenclatura: service, tipoCobro: 'unidad' };
  }
  if (!service || typeof service !== 'object') return service;
  return service.tipoCobro ? service : { ...service, tipoCobro: 'unidad' };
};

const getServiceCode = (service) => service?.nomenclatura || service?.code || '';

export const getServiceCollisionMessage = (collisions) => collisions
  .map((collision) => collision.message)
  .join(' ');

export const buildServiceCollection = (services, nextService, editingService = null) => (
  editingService
    ? services.map((service) => {
      if (service.nomenclatura !== editingService) return service;
      const mergedService = { ...service, ...nextService };
      if (
        Object.prototype.hasOwnProperty.call(nextService, 'geometryTemplateId')
        && (nextService.geometryTemplateId === '' || nextService.geometryTemplateId == null)
      ) {
        delete mergedService.geometryTemplateId;
      }
      return mergedService;
    })
    : [...services, nextService]
);

const hasDuplicateCanonicalServiceFields = (services) => (
  services.some((service, index) => services.slice(index + 1).some((other) => (
    ['nomenclatura', 'nombreOriginal'].some((field) => {
      const value = normalizeServiceText(service?.[field]);
      return value && value === normalizeServiceText(other?.[field]);
    })
  )))
);

const ModeloDespiece = () => {
  const { id } = useParams();
  const [despieces, setDespieces] = useState([createNewDespiece()]);
  const [activeDespieceId, setActiveDespieceId] = useState(despieces[0]?.id);
  const [projectName, setProjectName] = useState('');
  const [clientName, setClientName] = useState('');
  const [creationDate, setCreationDate] = useState(new Date().toLocaleDateString());
  const [lastModifiedDate, setLastModifiedDate] = useState(new Date().toLocaleDateString());
  const [services, setServices] = useState(() => DEFAULT_SERVICES.map((service) => ({ ...service, serviceId: deterministicServiceId(service.nomenclatura) }))); // Initialize with canonical ids
  const serviceCatalogVersionRef = useRef(0);
  const [newServiceNombre, setNewServiceNombre] = useState('');
  const [newServiceNomenclatura, setNewServiceNomenclatura] = useState('');
  const [newServiceAliases, setNewServiceAliases] = useState('');
  const [newServiceTipoCobro, setNewServiceTipoCobro] = useState('unidad');
  const [editingService, setEditingService] = useState(null);
  const [newServiceGeometryTemplateId, setNewServiceGeometryTemplateId] = useState('');
  const [showNomenclaturesModal, setShowNomenclaturesModal] = useState(false);
  const [showServiceDictionaryImport, setShowServiceDictionaryImport] = useState(false);
  const [geometryTemplates, setGeometryTemplates] = useState([]);
  const [geometryTemplatesLoading, setGeometryTemplatesLoading] = useState(false);
  const [geometryTemplatesError, setGeometryTemplatesError] = useState('');
  const [geometryTemplatesWarning, setGeometryTemplatesWarning] = useState('');
  const [geometryTemplateActionError, setGeometryTemplateActionError] = useState('');
  const [geometryTemplateSaving, setGeometryTemplateSaving] = useState(false);
  const geometryTemplatesLoadVersionRef = useRef(0);
  const geometryTemplateCreateTargetRef = useRef(new Map());
  const geometryTemplateDuplicateTargetsRef = useRef(new Map());
  const [showModuleDetectionSettings, setShowModuleDetectionSettings] = useState(false);
  const [moduleDetectionConfig, setModuleDetectionConfig] = useState(() => normalizeModuleDetectionConfig(DEFAULT_MODULE_DETECTION_CONFIG));
  const [totalPieces, setTotalPieces] = useState(0);
  const [serviceCounts, setServiceCounts] = useState({});
  const [serviceSelectionAlert, setServiceSelectionAlert] = useState('');
  const { currentUser } = useAuth();
  const geometryTemplatesAuthUidRef = useRef(currentUser?.uid);
  geometryTemplatesAuthUidRef.current = currentUser?.uid;
  const [userCargo, setUserCargo] = useState('');
  const [searchTerm, setSearchTerm] = useState('');
  const [findReplaceOpen, setFindReplaceOpen] = useState(false);
  const findReplaceOpenerRef = useRef(null);
  const [renameModule, setRenameModule] = useState(null);
  const renameOpenerRef = useRef(null);
  const persistedDocumentId = useRef(id);
  const [persistenceWarning, setPersistenceWarning] = useState('');
  const [secondaryRetry, setSecondaryRetry] = useState(null);

  // Cargar cargo del usuario
  useEffect(() => {
    const fetchUserCargo = async () => {
      if (!currentUser?.uid) {
        setUserCargo('');
        return;
      }
      try {
        const userDocRef = doc(db, 'usuarios', currentUser.uid);
        const userDocSnap = await getDoc(userDocRef);
        if (userDocSnap.exists()) {
          setUserCargo(userDocSnap.data().Cargo || '');
        } else {
          setUserCargo('');
        }
      } catch (error) {
        console.error('Error al cargar cargo:', error);
        setUserCargo('');
      }
    };
    fetchUserCargo();
  }, [currentUser]);

  const loadGeometryTemplates = useCallback((isCancelled = () => false) => {
    const uid = currentUser?.uid;
    const loadVersion = geometryTemplatesLoadVersionRef.current + 1;
    geometryTemplatesLoadVersionRef.current = loadVersion;
    const isCurrentLoad = () => (
      !isCancelled()
      && geometryTemplatesAuthUidRef.current === uid
      && geometryTemplatesLoadVersionRef.current === loadVersion
    );

    if (!uid) {
      setGeometryTemplates([]);
      setGeometryTemplatesLoading(false);
      setGeometryTemplatesError('');
      setGeometryTemplatesWarning('');
      setGeometryTemplateActionError('');
      setGeometryTemplateSaving(false);
      return Promise.resolve([]);
    }

    setGeometryTemplates([]);
    setGeometryTemplatesLoading(true);
    setGeometryTemplatesError('');
    setGeometryTemplatesWarning('');
    setGeometryTemplateActionError('');
    setGeometryTemplateSaving(false);

    return listGeometryTemplates(uid)
      .then((templates) => {
        if (!isCurrentLoad()) return templates;
        setGeometryTemplates(Array.isArray(templates) ? templates : []);
        const invalidCount = Array.isArray(templates?.invalidRecords) ? templates.invalidRecords.length : 0;
        setGeometryTemplatesWarning(
          invalidCount > 0
            ? `${invalidCount} registro${invalidCount === 1 ? '' : 's'} inválido${invalidCount === 1 ? '' : 's'} omitido${invalidCount === 1 ? '' : 's'}; las plantillas válidas siguen disponibles.`
            : ''
        );
        setGeometryTemplatesLoading(false);
        return templates;
      })
      .catch((error) => {
        if (!isCurrentLoad()) return null;
        setGeometryTemplatesError(error.message || 'No se pudo cargar la biblioteca de plantillas.');
        setGeometryTemplatesLoading(false);
        return null;
      });
  }, [currentUser?.uid]);

  useEffect(() => {
    let cancelled = false;
    loadGeometryTemplates(() => cancelled);
    return () => { cancelled = true; };
  }, [loadGeometryTemplates]);

  // Función para cargar servicios del usuario desde Firestore
  const loadUserServices = useCallback(async () => {
    if (!currentUser?.uid) return null;
    try {
      const userServicesRef = doc(db, 'userServices', currentUser.uid);
      const userServicesSnap = await getDoc(userServicesRef);
      if (userServicesSnap.exists() && Array.isArray(userServicesSnap.data()?.servicios)) {
        return userServicesSnap.data().servicios;
      }
    } catch (error) {
      console.error('Error al cargar servicios del usuario:', error);
    }
    return null;
  }, [currentUser]);

  // Función para guardar servicios como defaults del usuario
  const saveUserServicesAsDefault = useCallback(async () => {
    if (!currentUser?.uid) {
      alert('Debes estar autenticado para guardar tus servicios por defecto.');
      return;
    }
    try {
      await persistUserServiceCatalog(currentUser.uid, services);
      alert('Servicios guardados como tus valores por defecto.');
    } catch (error) {
      console.error('Error al guardar servicios del usuario:', error);
      alert('Error al guardar los servicios. Consulta la consola.');
    }
  }, [currentUser, services]);

  const saveUserModuleDetectionDefault = useCallback(async (configuration) => {
    if (!currentUser?.uid) {
      throw new Error('Debes estar autenticado para guardar un valor predeterminado.');
    }

    const userSettingsRef = doc(db, 'userSettings', currentUser.uid);
    await setDoc(userSettingsRef, {
      userId: currentUser.uid,
      moduleDetectionConfig: normalizeModuleDetectionConfig(configuration),
      fechaActualizacionModuleDetection: new Date().toLocaleDateString()
    }, { merge: true });
  }, [currentUser]);

  // Cargar servicios del usuario al iniciar (solo si no hay id - nuevo proyecto)
  useEffect(() => {
    if (!id) {
      const loadInitialServices = async () => {
        const loadVersion = serviceCatalogVersionRef.current;
        const userServices = await loadUserServices();
        if (!shouldApplyHydratedServiceCatalog(loadVersion, serviceCatalogVersionRef.current)) return;
        setServices(resolveServiceCatalog({ globalServices: userServices }).map(normalizeStoredService));
      };
      loadInitialServices();
    }
    // eslint-disable-next-line react-hooks/exhaustive-deps
  }, [id, loadUserServices]);
  const [pieceSearchTerm, setPieceSearchTerm] = useState('');
  const [pieceSearchLargo, setPieceSearchLargo] = useState('');
  const [pieceSearchAncho, setPieceSearchAncho] = useState('');
  const [pieceSearchType, setPieceSearchType] = useState('detalle'); // 'detalle' o 'medida'
  const [cobroExtraModal, setCobroExtraModal] = useState({ isOpen: false, rowIndex: null, value: '', label: '', targetField: '' });
  const [servicePlanEditor, setServicePlanEditor] = useState(null);
  const [showModuleColors, setShowModuleColors] = useState(false);
  const editingValueRef = useRef({}); // Guarda el valor original cuando se entra en edición { "0_largo": "790", "1_cant": "2" }
  const { darkMode } = useTheme();

  // Cargar preferencia de colores de módulos
  useEffect(() => {
    const loadPreference = async () => {
      if (!currentUser?.uid) return;
      try {
        const userSettingsRef = doc(db, 'userSettings', currentUser.uid);
        const userSettingsSnap = await getDoc(userSettingsRef);
        const settings = userSettingsSnap.exists() ? userSettingsSnap.data() : {};
        if (settings.showModuleColors !== undefined) {
          setShowModuleColors(settings.showModuleColors);
        }
        if (settings.despieceAutoRules) {
          setReglasCantoPorModo(normalizeReglasCantoConfig(settings.despieceAutoRules));
        }
        if (!id) {
          setModuleDetectionConfig(getUserModuleDetectionConfig(settings));
        }
      } catch (error) {
        console.error('Error al cargar preferencia de colores:', error);
      }
    };
    loadPreference();
  }, [currentUser, id]);

  // Guardar preferencia de colores de módulos
  const getModuleNameFromDetalle = (detalle) => getModuleKey(detalle, moduleDetectionConfig);

  const groupRowsByModule = (filas = []) => {
    const groupedRows = [];
    const moduleBuckets = new Map();
    const moduleOrder = [];
    const rowsWithoutModule = [];

    filas.forEach((fila) => {
      const moduleName = getModuleNameFromDetalle(fila?.detalle);

      if (!moduleName) {
        rowsWithoutModule.push(fila);
        return;
      }

      if (!moduleBuckets.has(moduleName)) {
        moduleBuckets.set(moduleName, []);
        moduleOrder.push(moduleName);
      }

      moduleBuckets.get(moduleName).push(fila);
    });

    moduleOrder.forEach((moduleName) => {
      groupedRows.push(...moduleBuckets.get(moduleName));
    });

    groupedRows.push(...rowsWithoutModule);
    return groupedRows;
  };

  const toggleModuleColors = async () => {
    const newValue = !showModuleColors;

    if (newValue) {
      saveToHistory();
      setDespieces((prevDespieces) => prevDespieces.map((despiece) => {
        if (despiece.id !== activeDespieceId) return despiece;
        return {
          ...despiece,
          filas: groupRowsByModule(despiece.filas || [])
        };
      }));
    }

    setShowModuleColors(newValue);
    if (currentUser?.uid) {
      try {
        const userSettingsRef = doc(db, 'userSettings', currentUser.uid);
        await setDoc(userSettingsRef, {
          userId: currentUser.uid,
          showModuleColors: newValue
        }, { merge: true });
      } catch (error) {
        console.error('Error al guardar preferencia de colores:', error);
      }
    }
  };

  // Excel-like table state
  const [activeCell, setActiveCell] = useState(null);
  const [isEditing, setIsEditing] = useState(false);
  const [dragSelection, setDragSelection] = useState(null); // { startIndex, endIndex, startField, endField, value }
  // eslint-disable-next-line no-unused-vars
  const [history, setHistory] = useState([]);
  const [selection, setSelection] = useState(null); // { start: { index, field }, end: { index, field } }
  const [rowSelection, setRowSelection] = useState(new Set()); // Selection of row indices (Excel-style)
  const [rowClipboard, setRowClipboard] = useState([]); // Internal clipboard for row copy/cut/paste

  const [showHistorialModal, setShowHistorialModal] = useState(false);
  const [historialVersiones, setHistorialVersiones] = useState([]);
  const [versionSeleccionada, setVersionSeleccionada] = useState(null);
  const [showMenuAcciones, setShowMenuAcciones] = useState(false);
  const [showDespieceAutoModal, setShowDespieceAutoModal] = useState(false);
  const [showSuperGroupDialog, setShowSuperGroupDialog] = useState(false);
  const [superGroupPreview, setSuperGroupPreview] = useState(null);
  const [superGroupError, setSuperGroupError] = useState('');
  const superGroupTriggerRef = useRef(null);
  const superGroupTableRef = useRef(null);
  const [despieceAutoModo, setDespieceAutoModo] = useState('cocina');
  const [despieceAutoOpcion, setDespieceAutoOpcion] = useState(1);
  
  // Estado para reglas personalizadas de canto automático (por modo y opción)
  const [reglasCantoPorModo, setReglasCantoPorModo] = useState({
    COCINA: {
      1: [
        { id: 1, tipo: 'BASE', l1: true, l2: true, a1: false, a2: false },
        { id: 2, tipo: 'ENTREPANO', l1: true, l2: true, a1: false, a2: false },
        { id: 3, tipo: 'LATERAL', l1: true, l2: true, a1: true, a2: true },
      ],
      2: [
        { id: 1, tipo: 'BASE', l1: true, l2: true, a1: false, a2: false },
        { id: 2, tipo: 'ENTREPANO', l1: false, l2: false, a1: false, a2: false },
        { id: 3, tipo: 'LATERAL', l1: true, l2: true, a1: false, a2: false },
      ],
      3: [
        { id: 1, tipo: 'BASE', l1: true, l2: true, a1: true, a2: true },
        { id: 2, tipo: 'ENTREPANO', l1: true, l2: true, a1: true, a2: true },
        { id: 3, tipo: 'LATERAL', l1: true, l2: true, a1: true, a2: true },
      ],
    },
    CLOSET: {
      1: [
        { id: 1, tipo: 'BASE', l1: true, l2: true, a1: false, a2: false },
        { id: 2, tipo: 'ENTREPANO', l1: true, l2: true, a1: false, a2: false },
        { id: 3, tipo: 'LATERAL', l1: true, l2: true, a1: true, a2: true },
      ],
      2: [
        { id: 1, tipo: 'BASE', l1: false, l2: false, a1: false, a2: false },
        { id: 2, tipo: 'ENTREPANO', l1: true, l2: true, a1: false, a2: false },
        { id: 3, tipo: 'LATERAL', l1: true, l2: false, a1: true, a2: false },
      ],
      3: [
        { id: 1, tipo: 'BASE', l1: true, l2: true, a1: true, a2: true },
        { id: 2, tipo: 'ENTREPANO', l1: false, l2: false, a1: false, a2: false },
        { id: 3, tipo: 'LATERAL', l1: true, l2: true, a1: false, a2: false },
      ],
    },
    CENTRO_TV: {
      1: [
        { id: 1, tipo: 'BASE', l1: true, l2: true, a1: false, a2: false },
        { id: 2, tipo: 'ENTREPANO', l1: true, l2: true, a1: false, a2: false },
        { id: 3, tipo: 'LATERAL', l1: true, l2: true, a1: true, a2: true },
      ],
      2: [
        { id: 1, tipo: 'BASE', l1: true, l2: false, a1: false, a2: false },
        { id: 2, tipo: 'ENTREPANO', l1: true, l2: true, a1: false, a2: false },
        { id: 3, tipo: 'LATERAL', l1: false, l2: true, a1: false, a2: true },
      ],
      3: [
        { id: 1, tipo: 'BASE', l1: true, l2: true, a1: true, a2: true },
        { id: 2, tipo: 'ENTREPANO', l1: true, l2: true, a1: true, a2: true },
        { id: 3, tipo: 'LATERAL', l1: true, l2: true, a1: true, a2: true },
      ],
    },
    ESCRITORIO: {
      1: [
        { id: 1, tipo: 'BASE', l1: true, l2: true, a1: false, a2: false },
        { id: 2, tipo: 'ENTREPANO', l1: true, l2: true, a1: false, a2: false },
        { id: 3, tipo: 'LATERAL', l1: true, l2: true, a1: true, a2: true },
      ],
      2: [
        { id: 1, tipo: 'BASE', l1: true, l2: true, a1: false, a2: false },
        { id: 2, tipo: 'ENTREPANO', l1: false, l2: false, a1: false, a2: false },
        { id: 3, tipo: 'LATERAL', l1: true, l2: true, a1: false, a2: true },
      ],
      3: [
        { id: 1, tipo: 'BASE', l1: true, l2: true, a1: true, a2: false },
        { id: 2, tipo: 'ENTREPANO', l1: true, l2: true, a1: false, a2: false },
        { id: 3, tipo: 'LATERAL', l1: true, l2: false, a1: true, a2: true },
      ],
    },
  });

  const saveToHistory = useCallback(() => {
    setHistory(prev => {
        const currentStateStr = JSON.stringify(despieces);
        if (prev.length > 0 && prev[prev.length - 1] === currentStateStr) {
            return prev;
        }
        const newHistory = [...prev, currentStateStr];
        if (newHistory.length > 50) newHistory.shift();
        return newHistory;
    });
  }, [despieces]);

  const handleOpenServicePlan = useCallback((row, rowIndex) => {
    const plan = row?.servicePlan
      ? synchronizeServicePlanWithRow(row.servicePlan, row, services)
      : createServicePlanSeed(row, services);
    setServicePlanEditor({ row, rowIndex, plan, despieceId: activeDespieceId });
  }, [activeDespieceId, services]);

  const handleApplyServicePlan = useCallback((plan) => {
    if (!servicePlanEditor) return;
    saveToHistory();
    setDespieces((previous) => applyServicePlanToDespieces(
      previous,
      resolveServicePlanDespieceId(servicePlanEditor, activeDespieceId),
      servicePlanEditor.rowIndex,
      plan
    ));
    setServicePlanEditor(null);
  }, [activeDespieceId, saveToHistory, servicePlanEditor]);

  const undo = useCallback(() => {
    setHistory(prev => {
        if (prev.length === 0) return prev;
        const newHistory = [...prev];
        const lastState = newHistory.pop();
        setDespieces(JSON.parse(lastState));
        return newHistory;
    });
  }, []);

  const closeSuperGroupDialog = useCallback(() => {
    setShowSuperGroupDialog(false);
    setSuperGroupPreview(null);
    setSuperGroupError('');
    window.setTimeout(() => {
      if (superGroupTriggerRef.current && !superGroupTriggerRef.current.disabled) {
        superGroupTriggerRef.current.focus();
      } else {
        superGroupTableRef.current?.focus();
      }
    }, 0);
  }, []);

  const handleOpenSuperGroupDialog = useCallback(() => {
    const activeDespiece = despieces.find((despiece) => despiece.id === activeDespieceId) || despieces[0];
    const rows = activeDespiece?.filas || [];
    const selectedRowIds = getSelectedRowIdsForSuperGrouping(rows, rowSelection);
    if (!canCreateSuperGroup(rows, rowSelection, moduleDetectionConfig)) return;

    const preview = createSuperGroupPreview(rows, selectedRowIds, moduleDetectionConfig, {
      groupId: `super-group:${Date.now()}`,
      existingSuperGroups: activeDespiece?.superGroups || []
    });
    setSuperGroupError('');
    setSuperGroupPreview(preview);
    setShowSuperGroupDialog(true);
  }, [despieces, activeDespieceId, rowSelection, moduleDetectionConfig]);

  const handleConfirmSuperGroup = useCallback((preview) => {
    const activeDespiece = despieces.find((despiece) => despiece.id === activeDespieceId) || despieces[0];
    if (!activeDespiece) return;

    // Keep the pre-change tab snapshot before applying the stale-safe operation.
    saveToHistory();
    try {
      const result = applySuperGroupPreview(activeDespiece.filas || [], preview, {
        configuration: moduleDetectionConfig,
        existingSuperGroups: activeDespiece.superGroups || []
      });
      setDespieces((previous) => previous.map((despiece) => (
        despiece.id === activeDespieceId
          ? { ...despiece, filas: result.rows, superGroups: result.superGroups }
          : despiece
      )));
      setRowSelection(new Set());
      setSelection(null);
      setActiveCell(null);
      setIsEditing(false);
      closeSuperGroupDialog();
    } catch (error) {
      setSuperGroupError(error?.message || 'No se pudo aplicar la agrupación.');
    }
  }, [despieces, activeDespieceId, moduleDetectionConfig, saveToHistory, closeSuperGroupDialog]);

  const handleUngroupSuperGroup = useCallback((groupId) => {
    saveToHistory();
    setDespieces((previous) => previous.map((despiece) => (
      despiece.id === activeDespieceId
        ? { ...despiece, superGroups: ungroupSuperGroup(despiece.superGroups || [], groupId) }
        : despiece
    )));
  }, [activeDespieceId, saveToHistory]);

  useEffect(() => {
    const handleOpenModal = () => {
      setGeometryTemplateActionError('');
      setShowNomenclaturesModal(true);
    };
    
    // Listen to our custom event for instant updates within the same window
    window.addEventListener("openNomenclaturesModal", handleOpenModal);
     
    return () => {
      window.removeEventListener("openNomenclaturesModal", handleOpenModal);
    };
  }, []);

  // Cargar despiece si hay id en la URL
  useEffect(() => {
    if (!id) return;
    const fetchDespiece = async () => {
      try {
        const despieceRef = doc(db, 'despieces', id);
        const despieceSnap = await getDoc(despieceRef);
        if (despieceSnap.exists()) {
          const data = despieceSnap.data();
          const projectModuleDetectionConfig = getProjectModuleDetectionConfig(data);
          setModuleDetectionConfig(projectModuleDetectionConfig);
          setProjectName(data.proyecto || '');
          setClientName(data.cliente || '');
          setCreationDate(data.fechaCreacion || new Date().toLocaleDateString());
          setLastModifiedDate(data.ultimaModificacion || new Date().toLocaleDateString());
          // IDs únicos y estables
          let usedIds = new Set();
          let maxRowId = rowIdCounter;
          // Compatibilidad hacia atrás: si tiene "filas" directamente asume formato viejo
          if (data.filas && Array.isArray(data.filas)) {
              const loadedRows = data.filas.map((row) => {
                  let rowId = row.id && /^row_\d+$/.test(row.id) ? parseInt(row.id.split('_')[1], 10) : null;
                  if (rowId === null || usedIds.has(row.id)) rowId = maxRowId++;
                  usedIds.add(`row_${rowId}`);
                  return { ...row, id: `row_${rowId}` };
              });
              const newTab = createNewDespiece("Mueble Principal");
              const hydrated = hydrateDespieceSchema({ ...newTab, filas: loadedRows }, data.serviciosGuardados || []);
              newTab.filas = hydrated.despiece.filas.length ? hydrated.despiece.filas : [createNewRow()];
              newTab.modules = hydrated.despiece.modules;
              newTab.superGroups = [];
              setDespieces([newTab]);
              setActiveDespieceId(newTab.id);
          } else if (data.despieces && Array.isArray(data.despieces)) {
              // Formato nuevo: sanitizar filas en TODAS las pestañas
              const loadedDespieces = data.despieces.map(desp => {
                  const safeRows = (desp.filas || []).map(row => {
                      let rowId = row.id && /^row_\d+$/.test(row.id) ? parseInt(row.id.split('_')[1], 10) : null;
                      if (rowId === null || usedIds.has(row.id)) rowId = maxRowId++;
                      usedIds.add(`row_${rowId}`);
                      return { ...row, id: `row_${rowId}` };
                  });
                  const hydrated = hydrateDespieceSchema({ ...desp, filas: safeRows }, data.serviciosGuardados || []);
                  const hydratedRows = hydrated.despiece.filas.length ? hydrated.despiece.filas : [createNewRow()];
                  return {
                      ...desp,
                      id: desp.id || `tab_${despieceIdCounter++}`,
                      filas: hydratedRows,
                      modules: hydrated.despiece.modules,
                      superGroups: reconcileSuperGroups(
                        hydratedRows,
                        desp.superGroups || [],
                        projectModuleDetectionConfig
                      )
                  };
              });
              setDespieces(loadedDespieces.length ? loadedDespieces : [createNewDespiece()]);
              if (loadedDespieces.length > 0) setActiveDespieceId(loadedDespieces[0].id);
          } else {
              const def = createNewDespiece();
              setDespieces([def]);
              setActiveDespieceId(def.id);
          }
          rowIdCounter = maxRowId;
          // Priorizar el catálogo global; usar serviciosGuardados sólo como fallback legado.
          const loadVersion = serviceCatalogVersionRef.current;
          const userServices = await loadUserServices();
          if (shouldApplyHydratedServiceCatalog(loadVersion, serviceCatalogVersionRef.current)) {
            const resolvedServices = resolveServiceCatalog({
              globalServices: userServices,
              projectServices: data.serviciosGuardados
            });
            const parsedServices = hydrateDespieceSchema({ filas: [] }, resolvedServices).services.map(normalizeStoredService);
            setServices(parsedServices);
          }
        }
      } catch (err) {
        alert('Error al cargar el despiece para edición.');
      }
    };
    fetchDespiece();
  }, [id, loadUserServices]);

  // Calcular totales (piezas y servicios) sólo de la pestaña activa cada vez que cambien datos o de pestaña
  useEffect(() => {
    const activeDespiece = despieces.find(d => d.id === activeDespieceId) || despieces[0];
    if (!activeDespiece) return;
    const { totalPieces, serviceCounts } = calculateCanonicalServiceTotals([activeDespiece], services);
    setTotalPieces(totalPieces);
    setServiceCounts(serviceCounts);
  }, [despieces, services, activeDespieceId]);

  const persistGeometryTemplateChange = async (record) => {
    const uid = currentUser?.uid;
    const isCurrentSession = () => geometryTemplatesAuthUidRef.current === uid;
    if (!uid) throw new Error('Debes estar autenticado para guardar una plantilla privada.');
    setGeometryTemplateSaving(true);
    setGeometryTemplateActionError('');
    try {
      const saved = await saveGeometryTemplate(uid, record);
      const nextRecord = saved || record;
      if (isCurrentSession()) {
        geometryTemplatesLoadVersionRef.current += 1;
        setGeometryTemplates((previous) => {
          const withoutRecord = previous.filter((template) => template.id !== nextRecord.id);
          return [...withoutRecord, nextRecord];
        });
        setGeometryTemplatesError('');
        setGeometryTemplatesLoading(false);
      }
      return nextRecord;
    } catch (error) {
      if (isCurrentSession()) setGeometryTemplateActionError(error.message || 'No se pudo guardar la plantilla.');
      throw error;
    } finally {
      if (isCurrentSession()) setGeometryTemplateSaving(false);
    }
  };

  const handleCreateGeometryTemplate = async ({ name, primitive, parameterKey, parameterValue }) => {
    const draftKey = JSON.stringify({ name, primitive, parameterKey, parameterValue });
    const targetKey = JSON.stringify({ uid: currentUser?.uid || null, draftKey });
    const pendingTargets = geometryTemplateCreateTargetRef.current;
    const pendingTarget = pendingTargets.get(targetKey);
    let targetId;
    if (pendingTarget) {
      targetId = pendingTarget.id;
      pendingTargets.delete(targetKey);
      pendingTargets.set(targetKey, pendingTarget);
    } else {
      targetId = createGeometryTemplateId();
      pendingTargets.set(targetKey, { id: targetId });
      while (pendingTargets.size > MAX_PENDING_GEOMETRY_TEMPLATE_CREATES) {
        const oldestKey = pendingTargets.keys().next().value;
        pendingTargets.delete(oldestKey);
      }
    }
    const record = {
      id: targetId,
      schemaVersion: TEMPLATE_SCHEMA_VERSION,
      templateVersion: INITIAL_TEMPLATE_VERSION,
      name,
      kind: 'service-geometry',
      payload: {
        primitive,
        parameters: { [parameterKey]: parameterValue }
      },
      ownerId: currentUser?.uid
    };
    const saved = await persistGeometryTemplateChange(record);
    if (pendingTargets.get(targetKey)?.id === targetId) {
      pendingTargets.delete(targetKey);
    }
    return saved;
  };

  const handleSaveGeometryTemplate = async (template, { name, primitive, parameterKey, parameterValue }) => {
    const record = {
      ...template,
      schemaVersion: TEMPLATE_SCHEMA_VERSION,
      templateVersion: (template?.templateVersion || INITIAL_TEMPLATE_VERSION) + 1,
      name,
      kind: 'service-geometry',
      payload: {
        primitive,
        parameters: { [parameterKey]: parameterValue }
      },
      ownerId: currentUser?.uid
    };
    return persistGeometryTemplateChange(record);
  };

  const handleDuplicateGeometryTemplate = async (template) => {
    let target = geometryTemplateDuplicateTargetsRef.current.get(template.id);
    if (!target) {
      const existingNames = new Set(geometryTemplates.map((item) => item.name));
      const baseName = `${template.name} copia`;
      let duplicateName = baseName;
      let suffix = 2;
      while (existingNames.has(duplicateName)) {
        duplicateName = `${baseName} ${suffix}`;
        suffix += 1;
      }
      target = { id: createGeometryTemplateId(), name: duplicateName };
      geometryTemplateDuplicateTargetsRef.current.set(template.id, target);
    }

    const duplicate = duplicateGeometryTemplate(template, target.id, { ownerId: currentUser?.uid });
    const saved = await persistGeometryTemplateChange({ ...duplicate, name: target.name });
    geometryTemplateDuplicateTargetsRef.current.delete(template.id);
    if (geometryTemplatesAuthUidRef.current === currentUser?.uid) {
      setGeometryTemplateActionError('');
    }
    return saved;
  };

  const handleDeleteGeometryTemplate = async (templateId) => {
    const uid = currentUser?.uid;
    const isCurrentSession = () => geometryTemplatesAuthUidRef.current === uid;
    if (!uid) throw new Error('Debes estar autenticado para eliminar una plantilla privada.');
    setGeometryTemplateActionError('');
    try {
      await deleteGeometryTemplate(uid, templateId);
      if (isCurrentSession()) {
        geometryTemplatesLoadVersionRef.current += 1;
        setGeometryTemplates((previous) => previous.filter((template) => template.id !== templateId));
        setGeometryTemplatesError('');
        setGeometryTemplatesLoading(false);
      }
    } catch (error) {
      if (isCurrentSession()) setGeometryTemplateActionError(error.message || 'No se pudo eliminar la plantilla.');
      throw error;
    }
  };

  const handleServiceFormChange = (field, value) => {
    if (field === 'nombre') setNewServiceNombre(value);
    if (field === 'nomenclatura') setNewServiceNomenclatura(value);
    if (field === 'aliases') setNewServiceAliases(value);
    if (field === 'tipoCobro') setNewServiceTipoCobro(value);
    if (field === 'geometryTemplateId') setNewServiceGeometryTemplateId(value);
  };

  const resetServiceDraft = () => {
    setNewServiceNombre('');
    setNewServiceNomenclatura('');
    setNewServiceAliases('');
    setNewServiceTipoCobro('unidad');
    setNewServiceGeometryTemplateId('');
    setEditingService(null);
  };

  const handleCloseNomenclaturesModal = () => {
    resetServiceDraft();
    setGeometryTemplateActionError('');
    setShowNomenclaturesModal(false);
  };

  const handleAddService = (e) => {
    e.preventDefault();
    const nombreOriginal = newServiceNombre.trim();
    const nomenclatura = newServiceNomenclatura.trim();
    const aliases = normalizeServiceAliases(newServiceAliases);

    if (!nombreOriginal || !nomenclatura) {
      alert('Debes ingresar el nombre original y la nomenclatura.');
      return;
    }

    const existingService = editingService
      ? services.find((service) => service.nomenclatura === editingService)
      : null;
    const serviceChanges = {
      nombreOriginal,
      nomenclatura,
      aliases,
      tipoCobro: newServiceTipoCobro,
      geometryTemplateId: newServiceGeometryTemplateId
    };
    const nextService = updateServiceDefinition(existingService, serviceChanges);
    const nextServices = buildServiceCollection(
      services,
      editingService && !Object.prototype.hasOwnProperty.call(nextService, 'geometryTemplateId')
        ? { ...nextService, geometryTemplateId: serviceChanges.geometryTemplateId }
        : nextService,
      editingService
    );
    if (hasDuplicateCanonicalServiceFields(nextServices)) {
      alert('Ya existe otro servicio con ese nombre o nomenclatura.');
      return;
    }

    const collisions = validateServiceAliasCollisions(nextServices);
    if (collisions.length > 0) {
      alert(getServiceCollisionMessage(collisions));
      return;
    }

    setServices(nextServices);
    setEditingService(null);
    setNewServiceNombre('');
    setNewServiceNomenclatura('');
    setNewServiceAliases('');
    setNewServiceTipoCobro('unidad');
    setNewServiceGeometryTemplateId('');
  };

  const handleEditService = (service) => {
      setNewServiceNombre(service.nombreOriginal);
      setNewServiceNomenclatura(service.nomenclatura);
      setNewServiceAliases(Array.isArray(service.aliases) ? service.aliases.join(', ') : '');
      setNewServiceTipoCobro(service.tipoCobro);
      setNewServiceGeometryTemplateId(service.geometryTemplateId || '');
      setEditingService(service.nomenclatura);
  };

  const handleRemoveService = (serviceCode) => {
    setServices(services.filter((service) => getServiceCode(service) !== serviceCode));
  };

  const handleToggleServiceActive = (serviceCode) => {
    setServices(services.map((service) => getServiceCode(service) === serviceCode
      ? { ...service, activo: service.activo === false ? true : false }
      : service));
  };

  const handleToggleAllServices = () => {
    const allActive = services.every(s => s.activo !== false);
    setServices(services.map(s => ({ ...s, activo: !allActive })));
  };

  const handleRestoreDefaultServices = () => {
    if (window.confirm("¿Seguro que deseas restaurar los servicios predeterminados? Se perderán los que hayas agregado manualmente.")) {
       setServices(DEFAULT_SERVICES.map((service) => ({ ...service, serviceId: deterministicServiceId(service.nomenclatura) })));
    }
  };

  const snapshotFor = (candidateDespieces, documentId = persistedDocumentId.current) => ({
    documentId,
    proyecto: projectName,
    cliente: clientName,
    fechaCreacion: creationDate,
    ultimaModificacion: Date.now(),
    ultimaModificacionStr: new Date().toLocaleString('es-AR'),
    despieces: candidateDespieces,
    serviciosGuardados: services,
    ...buildModuleDetectionMetadata(moduleDetectionConfig),
    userId: currentUser?.uid || null
  });

  const persistCandidate = async (candidateDespieces, includeSecondary = true, documentId = persistedDocumentId.current) => {
    validatePersistenceIdentity(projectName, clientName);
    const snapshot = snapshotFor(candidateDespieces, documentId);
    const history = includeSecondary && documentId ? () => guardarVersion(documentId, { despieces: candidateDespieces, servicios: services, proyecto: projectName, cliente: clientName }) : null;
    const defaults = null;
    const result = await coordinateSnapshotPersistence(snapshot, (value, options) => persistDespieceSnapshot(value, { db, collection, doc, writeBatch }, options), {
      history,
      defaults,
      onCommit: (_value, documentId) => { persistedDocumentId.current = documentId; }
    });
    setPersistenceWarning(result.warning);
    setSecondaryRetry(result.retry ? { failed: result.retry.failed, history, defaults } : null);
    return result;
  };

  const retrySecondaryWrites = async () => {
    const failures = [];
    for (const name of secondaryRetry?.failed || []) {
      try { await secondaryRetry[name]?.(); } catch (error) { failures.push(name); }
    }
    setSecondaryRetry(failures.length ? { ...secondaryRetry, failed: failures } : null);
    setPersistenceWarning(failures.length ? 'Secondary backup still failed. Try again.' : 'Secondary backup completed.');
  };

  const handleServiceSelection = async (service) => {
    const active = despieces.find((despiece) => despiece.id === activeDespieceId) || despieces[0];
    const outcome = coordinateServiceSelection(active?.filas || [], services, { label: service.nomenclatura, serviceId: service.serviceId || service.nomenclatura, accepted: true });
    if (outcome.type === 'accepted') {
      const candidate = despieces.map((despiece) => despiece.id === active?.id ? { ...despiece, filas: outcome.rows } : despiece);
      setDespieces(candidate);
      try {
        await persistCandidate(candidate);
        setServiceSelectionAlert('');
      } catch (error) {
        if (error.message === 'Client and project names are required before saving.') {
          setServiceSelectionAlert(error.message);
          return;
        }
        if (error.code === FIRESTORE_DOCUMENT_TOO_LARGE_ERROR_CODE) {
          setServiceSelectionAlert(error.message);
          return;
        }
        console.error('Could not persist service selection:', error);
        setServiceSelectionAlert('Could not save the service selection. Try again.');
      }
    } else {
      setServiceSelectionAlert(outcome.message);
    }
  };

  const activeDespiece = despieces.find((despiece) => despiece.id === activeDespieceId) || despieces[0];
  const commitTransformation = async (result) => {
    const candidate = despieces.map((despiece) => despiece.id === activeDespiece?.id ? result.despiece : despiece);
    setDespieces(candidate);
    try {
      await persistCandidate(candidate);
    } catch (error) {
      if (error.message === 'Client and project names are required before saving.') throw error;
      throw new Error('Could not save changes. Review your connection and try again.');
    }
  };
  const handleRenameModule = (module, opener) => { if (module) { renameOpenerRef.current = opener; setRenameModule(module); } };

  const handleOpenServiceDictionaryImport = () => {
    setShowNomenclaturesModal(false);
    setShowServiceDictionaryImport(true);
  };

  const handleCancelServiceDictionaryImport = () => {
    setShowServiceDictionaryImport(false);
    setShowNomenclaturesModal(true);
  };

  const handleConfirmServiceDictionaryImport = async (importedServices) => {
    try {
      await persistUserServiceCatalog(currentUser?.uid, importedServices);
    } catch (error) {
      console.error('Error al guardar el catálogo global:', error);
      throw new Error('No se pudo guardar el catálogo global. Verificá tu conexión y reintentá.');
    }

    serviceCatalogVersionRef.current += 1;
    setServices(importedServices);
    setShowServiceDictionaryImport(false);
    setShowNomenclaturesModal(true);
    setSearchTerm('');
  };

  const handleInputChange = useCallback((index, field, value) => {
    // La validación de cant/largo/ancho se hace al confirmar con Enter (en handleKeyDown)
    
    setDespieces((prevDespieces) => prevDespieces.map(despiece => {
      if (despiece.id !== activeDespieceId) return despiece;
      const newRows = [...(despiece.filas || [])];
      
      // Aplicar a la celda actual
      if (newRows[index]) {
        newRows[index] = { ...newRows[index], [field]: value };
      }

      // Si hay seleccion múltiple y la celda actual está en ella, aplicar a todas las celdas seleccionadas del mismo campo
      if (selection) {
        const startIdx = Math.min(selection.start.index, selection.end.index);
        const endIdx = Math.max(selection.start.index, selection.end.index);
        const fields = ['cant', 'largo', 'ancho', 'detalle', 'rotar', 'l1', 'l2', 'a1', 'a2'];
        const startFldIdx = fields.indexOf(selection.start.field);
        const endFldIdx = fields.indexOf(selection.end.field);
        const minFldIdx = Math.min(startFldIdx, endFldIdx);
        const maxFldIdx = Math.max(startFldIdx, endFldIdx);
        const currFldIdx = fields.indexOf(field);

        if (index >= startIdx && index <= endIdx && currFldIdx >= minFldIdx && currFldIdx <= maxFldIdx) {
          for (let i = startIdx; i <= endIdx; i++) {
            for (let fIdx = minFldIdx; fIdx <= maxFldIdx; fIdx++) {
               const f = fields[fIdx];
               if (newRows[i]) {
                  newRows[i] = { ...newRows[i], [f]: value };
               }
            }
          }
        }
      }

      return {
        ...despiece,
        filas: newRows,
        superGroups: reconcileSuperGroups(newRows, despiece.superGroups || [], moduleDetectionConfig)
      };
    }));
  }, [activeDespieceId, selection, despieces, moduleDetectionConfig]); // eslint-disable-line react-hooks/exhaustive-deps

  const handleRemoveRow = useCallback((indexToRemove) => {
    saveToHistory();
    setDespieces((prevDespieces) => prevDespieces.map(despiece => {
      if (despiece.id !== activeDespieceId) return despiece;
      const filas = (despiece.filas || []).filter((_, index) => index !== indexToRemove);
      return {
        ...despiece,
        filas,
        superGroups: reconcileSuperGroups(filas, despiece.superGroups || [], moduleDetectionConfig)
      };
    }));
  }, [activeDespieceId, saveToHistory, moduleDetectionConfig]);

  // Excel-style row selection: click on row number to select entire row
  const handleRowClick = useCallback((index, e) => {
    setRowSelection(prev => {
      if (e?.ctrlKey || e?.metaKey) {
        // Toggle row in selection (Ctrl+click)
        const next = new Set(prev);
        if (next.has(index)) {
          next.delete(index);
        } else {
          next.add(index);
        }
        return next;
      } else if (e?.shiftKey && prev.size > 0) {
        // Range selection (Shift+click)
        const lastIndex = Math.max(...prev);
        const start = Math.min(lastIndex, index);
        const end = Math.max(lastIndex, index);
        const range = new Set();
        for (let i = start; i <= end; i++) range.add(i);
        return range;
      } else {
        // Single row selection
        return new Set([index]);
      }
    });
  }, []);

  // Copy selected rows to internal clipboard
  const handleCopyRows = useCallback(() => {
    if (rowSelection.size === 0) return;
    const activeDespiece = despieces.find(d => d.id === activeDespieceId) || despieces[0];
    const rows = (activeDespiece?.filas || []).filter((_, i) => rowSelection.has(i));
    setRowClipboard(rows);
  }, [rowSelection, despieces, activeDespieceId]);

  // Cut selected rows (copy + remove)
  const handleCutRows = useCallback(() => {
    if (rowSelection.size === 0) return;
    saveToHistory();
    handleCopyRows();
    setDespieces((prevDespieces) => prevDespieces.map(despiece => {
      if (despiece.id !== activeDespieceId) return despiece;
      const filas = (despiece.filas || []).filter((_, i) => !rowSelection.has(i));
      return {
        ...despiece,
        filas,
        superGroups: reconcileSuperGroups(filas, despiece.superGroups || [], moduleDetectionConfig)
      };
    }));
    setRowSelection(new Set());
  }, [rowSelection, activeDespieceId, saveToHistory, handleCopyRows, moduleDetectionConfig]);

  // Paste rows from internal clipboard (insert after current position or at end)
  const handlePasteRows = useCallback(() => {
    if (rowClipboard.length === 0) return;
    saveToHistory();
    setDespieces((prevDespieces) => prevDespieces.map(despiece => {
      if (despiece.id !== activeDespieceId) return despiece;
      const insertIndex = activeCell?.index ?? despiece.filas?.length ?? 0;
      const filas = [...(despiece.filas || [])];
      // Generate new IDs for pasted rows
      const newRows = rowClipboard.map(row => ({
        ...row,
        id: Date.now() + Math.random(),
        cant: row.cant || '',
        largo: row.largo || '',
        ancho: row.ancho || '',
        detalle: row.detalle || '',
        rotar: row.rotar || '',
        l1: row.l1 || '',
        l2: row.l2 || '',
        a1: row.a1 || '',
        a2: row.a2 || '',
        ...(row.servicePlan ? { servicePlan: cloneServicePlan(row.servicePlan) } : {})
      }));
      filas.splice(insertIndex + 1, 0, ...newRows);
      return {
        ...despiece,
        filas,
        superGroups: reconcileSuperGroups(filas, despiece.superGroups || [], moduleDetectionConfig)
      };
    }));
  }, [rowClipboard, activeDespieceId, activeCell, saveToHistory, moduleDetectionConfig]);

  useEffect(() => {
    const handleGlobalKeyDown = (e) => {
        // Undo: Ctrl+Z
        if ((e.ctrlKey || e.metaKey) && e.key === 'z') {
            e.preventDefault();
            undo();
        }
        // Copy rows: Ctrl+C (when rows are selected)
        if ((e.ctrlKey || e.metaKey) && e.key === 'c' && rowSelection.size > 0) {
            e.preventDefault();
            handleCopyRows();
        }
        // Cut rows: Ctrl+X (when rows are selected)
        if ((e.ctrlKey || e.metaKey) && e.key === 'x' && rowSelection.size > 0) {
            e.preventDefault();
            handleCutRows();
        }
        // Paste rows: Ctrl+V (when clipboard has data)
        if ((e.ctrlKey || e.metaKey) && e.key === 'v' && rowClipboard.length > 0) {
            e.preventDefault();
            handlePasteRows();
        }
    };
    window.addEventListener('keydown', handleGlobalKeyDown);
    return () => window.removeEventListener('keydown', handleGlobalKeyDown);
  }, [undo, rowSelection, rowClipboard, handleCopyRows, handleCutRows, handlePasteRows]);

  const handleSubmit = (e) => {
    e.preventDefault();
    handleSaveToFirestore();
  };

  // Pegado inteligente: si se pega sobre una celda, respeta posición/selección; si no, agrega filas al final
  const handlePaste = useCallback((e) => {
    const target = e.target;
    const inputId = target.id || target.name || '';
    const isTextInput = target.tagName === 'INPUT' || target.tagName === 'TEXTAREA';
    const isSearchInput = inputId.includes('search-') || inputId === 'proyecto' || inputId === 'cliente';

    // Permitir comportamiento nativo en campos fuera de la grilla
    if (isTextInput && isSearchInput) {
      return;
    }

    const fields = ['cant', 'largo', 'ancho', 'detalle', 'rotar', 'l1', 'l2', 'a1', 'a2'];
    const cellIdRegex = /^(cant|largo|ancho|detalle|rotar|l1|l2|a1|a2)-(\d+)$/;
    const cellIdMatch = inputId.match(cellIdRegex);

    // Modo edición inmersiva (doble click/F2): permitir pegado nativo dentro del texto
    const isImmersiveEditPaste = Boolean(
      cellIdMatch &&
      isEditing &&
      activeCell?.field === cellIdMatch[1] &&
      activeCell?.index === parseInt(cellIdMatch[2], 10) &&
      document.activeElement?.id === inputId
    );

    if (isImmersiveEditPaste) {
      return;
    }

    // Detectar si el pegado viene desde una celda activa de la tabla
    const isGridCellPaste = Boolean(cellIdMatch || activeCell);

    e.preventDefault();
    saveToHistory();

    const clipboardData = e.clipboardData.getData('text') || '';
    const rowsFromClipboard = clipboardData
      .replace(/\r\n/g, '\n')
      .replace(/\r/g, '\n')
      .split('\n')
      .filter(row => row !== '');

    if (rowsFromClipboard.length === 0) return;

    // --- Caso 1: Pegado dentro de celda(s) ---
    if (isGridCellPaste) {
      const startIndex = cellIdMatch ? parseInt(cellIdMatch[2], 10) : (activeCell?.index ?? 0);
      const startField = cellIdMatch ? cellIdMatch[1] : (activeCell?.field ?? 'cant');
      const startFieldIdx = Math.max(0, fields.indexOf(startField));

      const gridValues = rowsFromClipboard.map((row) => row.split('\t'));

      setDespieces((prevDespieces) => prevDespieces.map(despiece => {
        if (despiece.id !== activeDespieceId) return despiece;

        const nextRows = [...(despiece.filas || [])];
        const requiredRows = startIndex + gridValues.length;
        while (nextRows.length < requiredRows) {
          nextRows.push(createNewRow());
        }

        gridValues.forEach((cols, rOffset) => {
          const rowIdx = startIndex + rOffset;
          const baseRow = nextRows[rowIdx] || createNewRow();
          const updatedRow = { ...baseRow };

          cols.forEach((rawValue, cOffset) => {
            const fieldIdx = startFieldIdx + cOffset;
            if (fieldIdx >= fields.length) return;
            const field = fields[fieldIdx];
            updatedRow[field] = (rawValue ?? '').trim();
          });

          nextRows[rowIdx] = updatedRow;
        });

        return {
          ...despiece,
          filas: nextRows,
          superGroups: reconcileSuperGroups(nextRows, despiece.superGroups || [], moduleDetectionConfig)
        };
      }));

      return;
    }

    // --- Caso 2: Pegado en contenedor (comportamiento histórico: agregar filas) ---
    const newRows = rowsFromClipboard.map((row) => {
      const columns = row.split('\t').map(col => col.trim());
      return {
        id: `row_${rowIdCounter++}`,
        cant: columns[0] || '',
        largo: columns[1] || '',
        ancho: columns[2] || '',
        detalle: columns[3] || '',
        rotar: columns[4] || '',
        l1: columns[5] || '',
        l2: columns[6] || '',
        a1: columns[7] || '',
        a2: columns[8] || '',
      };
    }).filter(row => Object.values(row).some(val => val !== ''));

    setDespieces((prevDespieces) => prevDespieces.map(despiece => {
      if (despiece.id !== activeDespieceId) return despiece;
      const prevRows = despiece.filas || [];

      // Si la primera fila está vacía, reemplazarla
      if (
        prevRows.length === 1 &&
        Object.values(prevRows[0] || {}).every((v, i) => v === '' || (i === 0 && (typeof v === 'string' && /^row_/.test(v))))
      ) {
        const filas = newRows.length ? newRows : [createNewRow()];
        return {
          ...despiece,
          filas,
          superGroups: reconcileSuperGroups(filas, despiece.superGroups || [], moduleDetectionConfig)
        };
      }

      // Si no, agregar normalmente
      const filas = [...prevRows, ...newRows];
      return {
        ...despiece,
        filas,
        superGroups: reconcileSuperGroups(filas, despiece.superGroups || [], moduleDetectionConfig)
      };
    }));
  }, [activeCell, activeDespieceId, isEditing, saveToHistory, moduleDetectionConfig]);

  // ==================== HISTORIAL DE VERSIONES ====================
  const guardarVersion = async (despieceId, datos) => {
    if (!despieceId) return;
    
    const historialRef = collection(db, 'historialVersiones');
    
    // Obtener número de versión actual
    const q = query(historialRef, where('despieceId', '==', despieceId));
    const snapshot = await getDocs(q);
    const numVersion = snapshot.size + 1;
    
    // Crear nueva versión junto con el parser que interpreta sus módulos.
    await addDoc(historialRef, {
      despieceId,
      version: numVersion,
      fecha: new Date().toLocaleString(),
      usuario: currentUser?.uid || 'anonimo',
      ...buildVersionSnapshot(datos, moduleDetectionConfig)
    });
    
    // Mantener solo últimas 5 versiones
    if (numVersion > 5) {
      const docsOrdenados = snapshot.docs.sort((a, b) => a.data().version - b.data().version);
      const docsAEliminar = docsOrdenados.slice(0, numVersion - 5);
      for (const docItem of docsAEliminar) {
        await deleteDoc(docItem.ref);
      }
    }
  };

  const cargarHistorialVersiones = async (despieceId) => {
    if (!despieceId) return;
    
    const q = query(collection(db, 'historialVersiones'), where('despieceId', '==', despieceId));
    const snapshot = await getDocs(q);
    const historial = snapshot.docs.map(doc => ({ id: doc.id, ...doc.data() }));
    historial.sort((a, b) => b.version - a.version);
    setHistorialVersiones(historial);
  };

  const restaurarVersion = (version) => {
    if (window.confirm(`¿Estás seguro que deseas restaurar la versión ${version.version} del ${version.fecha}? Los cambios actuales se perderán.`)) {
      const restored = restoreVersionSnapshot(version, moduleDetectionConfig);
      setDespieces(restored.despieces);
      setModuleDetectionConfig(restored.moduleDetectionConfig);
      setServices((restored.serviciosGuardados || DEFAULT_SERVICES).map(normalizeStoredService));
      setShowHistorialModal(false);
      alert('Versión restaurada exitosamente. No olvides guardar los cambios.');
    }
  };

  const normalizeCantoInputValue = (value) => {
    if (value === true) return '1';
    if (value === false || value == null) return '';
    return String(value);
  };

  const sanitizeCantoInputValue = (value) => {
    if (value === '') return '';
    return /^[1-8]$/.test(value) ? value : null;
  };

  const updateReglaCantoField = (idx, field, rawValue) => {
    const sanitizedValue = sanitizeCantoInputValue(rawValue);
    if (sanitizedValue === null) return;

    const nuevas = [...reglasCantoPorModo[despieceAutoModo.toUpperCase()][despieceAutoOpcion]];
    nuevas[idx] = {
      ...nuevas[idx],
      [field]: sanitizedValue
    };

    setReglasCantoPorModo({
      ...reglasCantoPorModo,
      [despieceAutoModo.toUpperCase()]: {
        ...reglasCantoPorModo[despieceAutoModo.toUpperCase()],
        [despieceAutoOpcion]: nuevas
      }
    });
  };

  const saveUserDespieceRules = async () => {
    if (!currentUser?.uid) {
      alert('Debes estar autenticado para guardar tu configuración de despiece automático.');
      return;
    }

    try {
      const normalizedRules = normalizeReglasCantoConfig(reglasCantoPorModo);
      const userSettingsRef = doc(db, 'userSettings', currentUser.uid);

      await setDoc(userSettingsRef, {
        userId: currentUser.uid,
        despieceAutoRules: normalizedRules,
        fechaActualizacionDespieceAuto: new Date().toLocaleString('es-AR', {
          day: '2-digit',
          month: '2-digit',
          year: 'numeric',
          hour: '2-digit',
          minute: '2-digit'
        })
      }, { merge: true });

      setReglasCantoPorModo(normalizedRules);
      alert('Configuración de despiece automático guardada.');
    } catch (error) {
      console.error('Error al guardar configuración de despiece automático:', error);
      alert('No se pudo guardar la configuración de despiece automático.');
    }
  };

  // ==================== DESPiece AUTOMÁTICO ====================
  const aplicarDespieceAuto = () => {
    const activeDespiece = despieces.find(d => d.id === activeDespieceId) || despieces[0];
    if (!activeDespiece?.filas || activeDespiece.filas.length === 0) {
      alert('No hay piezas para aplicar despiece automático.');
      return;
    }

    const filasActualizadas = aplicarDespieceAutomatico(
      activeDespiece.filas, 
      despieceAutoModo, 
      despieceAutoOpcion,
      reglasCantoPorModo[despieceAutoModo.toUpperCase()][despieceAutoOpcion]
    );
    
    setDespieces(prev => prev.map(d => {
      if (d.id === activeDespieceId) {
        return { ...d, filas: filasActualizadas };
      }
      return d;
    }));
    
    setShowDespieceAutoModal(false);
    alert('Despiece automático aplicado exitosamente. No olvides guardar los cambios.');
  };

  // ==================== GUARDAR EN FIRESTORE ====================
  const handleSaveToFirestore = useCallback(async (isAutoSave = false) => {
    const totalFilas = despieces.reduce((acc, current) => acc + (current.filas ? current.filas.length : 0), 0);
    if (totalFilas === 0) {
        if (!isAutoSave) alert('No hay datos para guardar. Por favor, agrega al menos una fila en algún despiece.');
        return;
    }
    if (!projectName || !clientName) {
        if (!isAutoSave) {
            alert('No hay nombre de cliente y proyecto para guardar. Por favor, llena esos campos.');
        } 
        return; // No permitimos guardar si faltan estos datos
    }
    try {
        let documentId = persistedDocumentId.current;
        if (!documentId) {
          const existingDocs = await getDocs(query(collection(db, 'despieces'), where('cliente', '==', clientName.trim()), where('proyecto', '==', projectName.trim()), where('userId', '==', currentUser?.uid || null)));
          const duplicateId = resolveDuplicateDocumentId(existingDocs, isAutoSave, () => window.confirm(`Ya existe un proyecto con el mismo cliente y nombre.\n\n¿Deseas sobrescribirlo?`));
          if (duplicateId === null) return;
          documentId = duplicateId;
        }
        await persistCandidate(despieces, !isAutoSave, documentId);
        if (!isAutoSave) alert(documentId ? 'Despiece actualizado exitosamente.' : 'Despiece guardado exitosamente en Firestore.');
    } catch (error) {
        console.error('Error al guardar en Firestore:', error.message, error.stack);
        if (!isAutoSave) {
            alert(error.code === FIRESTORE_DOCUMENT_TOO_LARGE_ERROR_CODE
              ? error.message
              : 'Hubo un error al guardar el despiece. Revisa la consola para más detalles.');
        }
    }
  }, [despieces, projectName, clientName, currentUser, services, moduleDetectionConfig]); // eslint-disable-line react-hooks/exhaustive-deps

  const handleModuleDetectionSave = useCallback(async (configuration, { saveAsDefault = false } = {}) => {
    const normalizedConfig = normalizeModuleDetectionConfig(configuration);
    const documentId = persistedDocumentId.current || id;

    if (documentId) {
      const despieceRef = doc(db, 'despieces', documentId);
      await updateDoc(despieceRef, buildModuleDetectionMetadata(normalizedConfig));
    }

    if (saveAsDefault) {
      await saveUserModuleDetectionDefault(normalizedConfig);
    }

    setModuleDetectionConfig(normalizedConfig);
    setDespieces((previous) => previous.map((despiece) => ({
      ...despiece,
      superGroups: reconcileSuperGroups(despiece.filas || [], despiece.superGroups || [], normalizedConfig)
    })));
  }, [id, saveUserModuleDetectionDefault]);

  // -------- SISTEMA DE AUTOGUARDADO ---------
  useEffect(() => {
    // Evitar guardar si no hay ID o datos vitales
    if (!id || !projectName || !clientName) return;

    // Retrasar el guardado por 10 segundos
    const timerId = setTimeout(() => {
        handleSaveToFirestore(true); // true = autoSave flag para no mostrar alertas
        console.log("Autoguardado completado");
    }, 10000); 

    return () => clearTimeout(timerId); // Limpiar timeout si vuelve a escribir rápido
  }, [despieces, projectName, clientName, handleSaveToFirestore, id]);
  // -------------------------------------------

  const handleProjectNameChange = (e) => {
    setProjectName(e.target.value);
    setLastModifiedDate(new Date().toLocaleDateString());
  };

  const handleClientNameChange = (e) => {
    setClientName(e.target.value);
    setLastModifiedDate(new Date().toLocaleDateString());
  };

  // Enfocar el elemento DOM cuando cambia la celda activa
  useEffect(() => {
    if (activeCell) {
        const inputId = `${activeCell.field}-${activeCell.index}`;
        const inputEl = document.getElementById(inputId);
        if (inputEl && document.activeElement !== inputEl) {
            inputEl.focus();
            if (isEditing) {
                // Si entra en edición, posicionar cursor al final del texto (opcional pero de buen uso)
                const valObj = inputEl.value;
                inputEl.setSelectionRange(valObj.length, valObj.length);
            }
        }
    }
  }, [activeCell, isEditing]);

  // Cerrar menú de acciones al hacer click fuera
  useEffect(() => {
    const handleClickOutside = (e) => {
      if (showMenuAcciones && !e.target.closest('.menu-acciones')) {
        setShowMenuAcciones(false);
      }
    };
    if (showMenuAcciones) {
      document.addEventListener('click', handleClickOutside);
      return () => document.removeEventListener('click', handleClickOutside);
    }
  }, [showMenuAcciones]);

  // --- EXCEL-LIKE NAVIGATION & EVENT HANDLERS ---
  const handleKeyDown = useCallback((e, index, field) => {
    const activeRows = (despieces.find(d => d.id === activeDespieceId) || despieces[0])?.filas || [];
    const fields = ['cant', 'largo', 'ancho', 'detalle', 'rotar', 'l1', 'l2', 'a1', 'a2'];
    const currentIndex = fields.indexOf(field);

    if (e.key === 'Tab') {
      e.preventDefault();
      setIsEditing(false); // Cancel edit on tab
      if (e.shiftKey) { // Shift+Tab
          if (currentIndex > 0) setActiveCell({ index, field: fields[currentIndex - 1] });
          else if (index > 0) setActiveCell({ index: index - 1, field: fields[fields.length - 1] });
      } else { // Tab
          if (currentIndex < fields.length - 1) setActiveCell({ index, field: fields[currentIndex + 1] });
          else if (index < activeRows.length - 1) setActiveCell({ index: index + 1, field: fields[0] });
      }
      // Al tabular, colapsamos la selección a la nueva celda activa
      setTimeout(() => {
          setActiveCell(curr => {
              if (curr) setSelection({ start: { ...curr }, end: { ...curr } });
              return curr;
          });
      }, 0);
      return;
    }

    // --- SHORTCUTS GLOBALES ---
    if ((e.ctrlKey || e.metaKey) && e.key === 'd') {
        e.preventDefault();
        saveToHistory();
        setDespieces(prev => prev.map(d => {
            if (d.id !== activeDespieceId) return d;
            const newFilas = [...d.filas];
            const rowToDuplicate = { ...newFilas[index] };
            rowToDuplicate.id = `row_${rowIdCounter++}`;
            newFilas.splice(index + 1, 0, rowToDuplicate);
            return { ...d, filas: newFilas };
        }));
        return;
    }

    if (e.key === 'Escape') {
        e.preventDefault();
        setIsEditing(false);
        // Regresar foco al contenedor principal de la tabla si se desea, por ahora mantenemos foco en celda como solo lectura
        return;
    }

    if (e.key === ' ' && !isEditing) {
        e.preventDefault();
        saveToHistory();
        const newValue = activeRows[index].rotar === 'X' ? '' : 'X';
        handleInputChange(index, 'rotar', newValue);
        return;
    }

    if (!isEditing) {
      if (e.key === 'ArrowUp') {
        e.preventDefault();
        if (index > 0) {
            const newCell = { index: index - 1, field };
            setActiveCell(newCell);
            if (e.shiftKey) setSelection(prev => ({ ...prev, end: newCell }));
            else setSelection({ start: newCell, end: newCell });
        }
      } else if (e.key === 'ArrowDown') {
        e.preventDefault();
        if (index < activeRows.length - 1) {
            const newCell = { index: index + 1, field };
            setActiveCell(newCell);
            if (e.shiftKey) setSelection(prev => ({ ...prev, end: newCell }));
            else setSelection({ start: newCell, end: newCell });
        } else {
          setDespieces((prev) => prev.map(d => d.id === activeDespieceId ? { ...d, filas: [...(d.filas || []), createNewRow()] } : d));
          setTimeout(() => {
              const newCell = { index: activeRows.length, field };
              setActiveCell(newCell);
              setSelection({ start: newCell, end: newCell });
          }, 0);
        }
      } else if (e.key === 'ArrowLeft') {
        e.preventDefault();
        if (currentIndex > 0) {
            const newCell = { index, field: fields[currentIndex - 1] };
            setActiveCell(newCell);
            if (e.shiftKey) setSelection(prev => ({ ...prev, end: newCell }));
            else setSelection({ start: newCell, end: newCell });
        } else if (index > 0 && !e.shiftKey) {
            // Saltar al final de la fila anterior si presiona izquierda en la primera columna
            const newCell = { index: index - 1, field: fields[fields.length - 1] };
            setActiveCell(newCell);
            setSelection({ start: newCell, end: newCell });
        }
      } else if (e.key === 'ArrowRight') {
        e.preventDefault();
        if (currentIndex < fields.length - 1) {
            const newCell = { index, field: fields[currentIndex + 1] };
            setActiveCell(newCell);
            if (e.shiftKey) setSelection(prev => ({ ...prev, end: newCell }));
            else setSelection({ start: newCell, end: newCell });
        } else if (!e.shiftKey) {
            // Saltar al inicio de la siguiente fila si presiona derecha en la ultima columna
            if (index < activeRows.length - 1) {
                const newCell = { index: index + 1, field: fields[0] };
                setActiveCell(newCell);
                setSelection({ start: newCell, end: newCell });
            } else {
                setDespieces((prev) => prev.map(d => d.id === activeDespieceId ? { ...d, filas: [...(d.filas || []), createNewRow()] } : d));
                setTimeout(() => {
                    const newCell = { index: activeRows.length, field: fields[0] };
                    setActiveCell(newCell);
                    setSelection({ start: newCell, end: newCell });
                }, 0);
            }
        }
      } else if (e.key === 'F2') {
        e.preventDefault();
        saveToHistory();
        saveOriginalValue(index, field);
        setIsEditing(true);
      } else if (e.key === 'Enter') {
        e.preventDefault();
        if (index < activeRows.length - 1) {
            const newCell = { index: index + 1, field };
            setActiveCell(newCell);
            setSelection({ start: newCell, end: newCell });
        } else {
          setDespieces((prev) => prev.map(d => d.id === activeDespieceId ? { ...d, filas: [...(d.filas || []), createNewRow()] } : d));
          setTimeout(() => {
              const newCell = { index: activeRows.length, field };
              setActiveCell(newCell);
              setSelection({ start: newCell, end: newCell });
          }, 0);
        }
      } else if (e.key === 'Delete' || e.key === 'Backspace') {
        e.preventDefault();
        saveToHistory();
        
        if ((e.ctrlKey || e.metaKey) && selection) {
            // Borrar FILAS completas
            const startIdx = Math.min(selection.start.index, selection.end.index);
            const endIdx = Math.max(selection.start.index, selection.end.index);
            
            setDespieces(prev => prev.map(d => {
                if (d.id !== activeDespieceId) return d;
                const newFilas = d.filas.filter((_, i) => i < startIdx || i > endIdx);
                return { ...d, filas: newFilas.length ? newFilas : [createNewRow()] };
            }));
            setSelection(null);
            if (activeRows.length > 0) setActiveCell({ index: Math.max(0, startIdx - 1), field: selection.start.field });
        } else {
            // Borrar CONTENIDO de celdas seleccionadas
            handleInputChange(index, field, '');
        }
      } else if (e.key.length === 1 && !e.ctrlKey && !e.metaKey && !e.altKey) {
        // Start editing implicitly on typing and overwrite the cell natively
        e.preventDefault();
        saveToHistory();
        saveOriginalValue(index, field);
        setIsEditing(true);
        handleInputChange(index, field, e.key);
      }
    } else {
      // Edit Mode
      if (e.key === 'Enter') {
        e.preventDefault();
        
        // Validar cant/largo/ancho antes de confirmar
        if (['cant', 'largo', 'ancho'].includes(field)) {
          const inputEl = document.getElementById(`${field}-${index}`);
          const newValue = inputEl?.value || '';
          const originalValue = editingValueRef.current[`${index}_${field}`];
          
          if (originalValue !== undefined && 
              originalValue !== '' && 
              String(originalValue) !== String(newValue)) {
            const confirmar = window.confirm(
              `¿Estás seguro que deseas editar ${field}? Esto reemplazará el valor actual (${originalValue}) por "${newValue}".`
            );
            if (!confirmar) {
              // Cancelar - restaurar valor original y salir del modo edición
              setDespieces((prev) => prev.map(d => {
                if (d.id !== activeDespieceId) return d;
                const newFilas = [...d.filas];
                if (newFilas[index]) {
                  newFilas[index] = { ...newFilas[index], [field]: originalValue };
                }
                return { ...d, filas: newFilas };
              }));
              setIsEditing(false);
              return;
            }
          }
        }
        
        setIsEditing(false);
        if (index < activeRows.length - 1) {
            const newCell = { index: index + 1, field };
            setActiveCell(newCell);
            setSelection({ start: { ...newCell }, end: { ...newCell } });
        } else {
          setDespieces((prev) => prev.map(d => d.id === activeDespieceId ? { ...d, filas: [...(d.filas || []), createNewRow()] } : d));
          setTimeout(() => {
              const newCell = { index: activeRows.length, field };
              setActiveCell(newCell);
              setSelection({ start: { ...newCell }, end: { ...newCell } });
          }, 0);
        }
      } else if (e.key === 'ArrowUp' || e.key === 'ArrowDown' || e.key === 'ArrowLeft' || e.key === 'ArrowRight') {
        e.preventDefault();
        setIsEditing(false);
        if (e.key === 'ArrowUp' && index > 0) {
            const newCell = { index: index - 1, field };
            setActiveCell(newCell);
            setSelection({ start: newCell, end: newCell });
        }
        else if (e.key === 'ArrowDown' && index < activeRows.length - 1) {
            const newCell = { index: index + 1, field };
            setActiveCell(newCell);
            setSelection({ start: newCell, end: newCell });
        }
        else if (e.key === 'ArrowLeft' && currentIndex > 0) {
            const newCell = { index, field: fields[currentIndex - 1] };
            setActiveCell(newCell);
            setSelection({ start: newCell, end: newCell });
        }
        else if (e.key === 'ArrowRight' && currentIndex < fields.length - 1) {
            const newCell = { index, field: fields[currentIndex + 1] };
            setActiveCell(newCell);
            setSelection({ start: newCell, end: newCell });
        }
      }
    }
  }, [despieces, activeDespieceId, isEditing, handleInputChange, saveToHistory, selection]); // eslint-disable-line react-hooks/exhaustive-deps

  const handleCellClick = useCallback((index, field, e) => {
     // Si ya estamos editando esta misma celda, no cerramos la edición ni interferimos
     if (isEditing && activeCell?.index === index && activeCell?.field === field) {
         return;
     }

     setActiveCell({ index, field });
     setIsEditing(false);
     
     if (e?.shiftKey && selection) {
         setSelection(prev => ({ ...prev, end: { index, field } }));
     } else {
         setSelection({ start: { index, field }, end: { index, field } });
      }
   }, [selection, isEditing, activeCell]);

  // Función helper para guardar el valor original al entrar en modo edición
  const saveOriginalValue = useCallback((index, field) => {
    const activeDespiece = despieces.find(d => d.id === activeDespieceId) || despieces[0];
    const currentValue = activeDespiece?.filas?.[index]?.[field] || '';
    editingValueRef.current[`${index}_${field}`] = currentValue;
  }, [despieces, activeDespieceId]);

  const handleCellDoubleClick = useCallback((index, field) => {
     // Si ya estamos en edición en esta celda, permitimos el doble clic nativo (para seleccionar la palabra)
     if (isEditing && activeCell?.index === index && activeCell?.field === field) {
         return;
     }

     setActiveCell({ index, field });
     setSelection({ start: { index, field }, end: { index, field } });
     saveToHistory();
     
     // Guardar valor original para validar al confirmar con Enter
     saveOriginalValue(index, field);
     
     setIsEditing(true);

     // Evitar que el *primer* doble clic (el que entra a edición) seleccione el texto
     setTimeout(() => {
        const inputEl = document.getElementById(`${field}-${index}`);
        if (inputEl) {
            const valObj = inputEl.value;
            inputEl.setSelectionRange(valObj.length, valObj.length);
        }
      }, 10);
  }, [saveToHistory, isEditing, activeCell, saveOriginalValue]); // eslint-disable-line react-hooks/exhaustive-deps

  const handleDragFill = useCallback((startIndex, endIndex, startField, endField, sourceValue) => {
    saveToHistory();
    
    // Determine valid columns to fill horizontally based on rules
    const columnGroups = {
        l1: 'edges', l2: 'edges', a1: 'edges', a2: 'edges',
        largo: 'dim', ancho: 'dim',
        cant: 'cant', detalle: 'detalle', rotar: 'rotar'
    };
    const fields = ['cant', 'largo', 'ancho', 'detalle', 'rotar', 'l1', 'l2', 'a1', 'a2'];
    
    let validFields = [startField];
    const group = columnGroups[startField];
    
    if (group !== 'cant' && group !== 'detalle' && group !== 'rotar') {
        const i1 = fields.indexOf(startField);
        const i2 = fields.indexOf(endField);
        if (i1 !== -1 && i2 !== -1) {
            const start = Math.min(i1, i2);
            const end = Math.max(i1, i2);
            validFields = [];
            for (let i = start; i <= end; i++) {
                if (columnGroups[fields[i]] === group) validFields.push(fields[i]);
            }
            if (validFields.length === 0) validFields = [startField];
        }
    }

    setDespieces((prevDespieces) => prevDespieces.map(despiece => {
      if (despiece.id !== activeDespieceId) return despiece;
      const newRows = [...(despiece.filas || [])];
      const startIdx = Math.min(startIndex, endIndex);
      const endIdx = Math.max(startIndex, endIndex);
      
      for (let i = startIdx; i <= endIdx; i++) {
        if (newRows[i]) {
            const updatedRow = { ...newRows[i] };
            validFields.forEach(f => {
                updatedRow[f] = sourceValue;
            });
            newRows[i] = updatedRow;
        }
      }
      return { ...despiece, filas: newRows };
    }));
  }, [activeDespieceId, saveToHistory]);
  // ----------------------------------------------

  const handleOpenCobroModal = useCallback((index, label, targetField) => {
    const activeRows = despieces.find(d => d.id === activeDespieceId)?.filas || [];
    const row = activeRows[index];
    if (!row) return;

    let prefill = row[targetField] !== undefined ? String(row[targetField]) : '';
    setCobroExtraModal({ isOpen: true, rowIndex: index, value: prefill, label: label, targetField: targetField });
  }, [despieces, activeDespieceId]);

  const handleCloseCobroModal = () => {
    setCobroExtraModal({ isOpen: false, rowIndex: null, value: '', label: '', targetField: '' });
  };

  const handleSaveCobroModal = () => {
    if (cobroExtraModal.rowIndex === null || !cobroExtraModal.targetField) return;
    saveToHistory();
    const value = cobroExtraModal.value.trim();
    
    setDespieces(prevDespieces => prevDespieces.map(desp => {
        if (desp.id !== activeDespieceId) return desp;
        const newFilas = [...desp.filas];
        const row = { ...newFilas[cobroExtraModal.rowIndex] };

        row[cobroExtraModal.targetField] = value; // Guardar en campo interno dinámico (narizCobro o enchapeCobro)
        
        newFilas[cobroExtraModal.rowIndex] = row;
        return { ...desp, filas: newFilas };
    }));
    handleCloseCobroModal();
  };

  const handleCopyDespiece = () => {
    const activeRows = (despieces.find(d => d.id === activeDespieceId) || despieces[0])?.filas || [];
    const rowsForExcel = activeRows.map(row => [
      row.cant,
      row.largo,
      row.ancho,
      row.detalle,
      row.rotar,
      row.l1,
      row.l2,
      row.a1,
      row.a2
    ]);

    let csvContent = '';
    rowsForExcel.forEach(row => {
      csvContent += row.join('\t') + '\n';
    });

    navigator.clipboard.writeText(csvContent)
      .then(() => alert('Despiece copiado al portapapeles.'))
      .catch(err => console.error('Error al copiar al portapapeles:', err));
  };

  const moduleDetectionDetails = useMemo(
    () => despieces.flatMap((despiece) => (despiece.filas || []).map((row) => row?.detalle)),
    [despieces]
  );
  const activeDespieceForGrouping = despieces.find((despiece) => despiece.id === activeDespieceId) || despieces[0];
  const superGroupActionEnabled = canCreateSuperGroup(
    activeDespieceForGrouping?.filas || [],
    rowSelection,
    moduleDetectionConfig
  );

  return (
    <div className={`${estilos.modeloDespieceContainer} ${darkMode ? estilos.despiecesSectionDark : ''}`} style={{ marginTop: '50px' }}>
      <Menu />
      <h2>Crear Nuevo Despiece</h2>

      <ModuleDetectionSettingsModal
        isOpen={showModuleDetectionSettings}
        initialConfig={moduleDetectionConfig}
        details={moduleDetectionDetails}
        superGroups={activeDespieceForGrouping?.superGroups || []}
        darkMode={darkMode}
        onClose={() => setShowModuleDetectionSettings(false)}
        onSave={handleModuleDetectionSave}
      />

      <SuperGroupDialog
        isOpen={showSuperGroupDialog}
        preview={superGroupPreview}
        darkMode={darkMode}
        errorMessage={superGroupError}
        onConfirm={handleConfirmSuperGroup}
        onCancel={closeSuperGroupDialog}
      />

      <ServiceDictionaryImport
        isOpen={showServiceDictionaryImport}
        currentServices={services}
        onCancel={handleCancelServiceDictionaryImport}
        onConfirm={handleConfirmServiceDictionaryImport}
      />

      <ServiceNomenclaturesModal
        isOpen={showNomenclaturesModal && !showServiceDictionaryImport}
        services={services}
        serviceForm={{
          nombre: newServiceNombre,
          nomenclatura: newServiceNomenclatura,
          aliases: newServiceAliases,
          tipoCobro: newServiceTipoCobro,
          geometryTemplateId: newServiceGeometryTemplateId
        }}
        editingService={editingService}
        searchTerm={searchTerm}
        templates={geometryTemplates}
        templatesLoading={geometryTemplatesLoading}
        templatesError={geometryTemplatesError}
        templatesWarning={geometryTemplatesWarning}
        templateActionError={geometryTemplateActionError}
        templateSaving={geometryTemplateSaving}
        templateSessionKey={currentUser?.uid || null}
        onRetryTemplates={() => loadGeometryTemplates()}
        onClose={handleCloseNomenclaturesModal}
        onOpenServiceDictionaryImport={handleOpenServiceDictionaryImport}
        onServiceFormChange={handleServiceFormChange}
        onSubmitService={handleAddService}
        onCancelServiceEdit={resetServiceDraft}
        onSearchChange={setSearchTerm}
        onToggleServiceActive={handleToggleServiceActive}
        onToggleAllServices={handleToggleAllServices}
        onSaveUserServicesAsDefault={saveUserServicesAsDefault}
        onRestoreDefaultServices={handleRestoreDefaultServices}
        onEditService={handleEditService}
        onRemoveService={handleRemoveService}
        onCreateTemplate={handleCreateGeometryTemplate}
        onSaveTemplate={handleSaveGeometryTemplate}
        onDuplicateTemplate={handleDuplicateGeometryTemplate}
        onDeleteTemplate={handleDeleteGeometryTemplate}
      />

      <div style={{ display: 'flex', gap: '20px', alignItems: 'flex-start', flexWrap: 'wrap' }}>
        {/* PARTE IZQUIERDA: FORMULARIO Y TABLA */}
        <div style={{ flex: '1 1 75%', minWidth: '300px' }}>
          <form onSubmit={handleSubmit} className={estilos.formularioDespiece} onPaste={handlePaste}>
            <div className={estilos.projectInfo} style={{ 
              display: 'flex', gap: '15px', alignItems: 'center', flexWrap: 'wrap',
              background: darkMode ? '#1c1f26' : '#f8f9fa',
              borderRadius: '8px',
              border: `1px solid ${darkMode ? '#444' : '#ddd'}`,
              padding: '12px',
              marginBottom: '12px',
              fontSize: '13px'
            }}>
              <label style={{ flex: '1 1 250px', color: darkMode ? '#f1f1f1' : '#333', fontSize: '13px' }}>
                Nombre del Cliente:
                <input
                  type="text"
                  id="cliente"
                  value={clientName}
                  onChange={handleClientNameChange}
                  className={estilos.inputLargo}
                  style={{ marginTop: '4px', fontSize: '13px', padding: '6px 8px' }}
                />
              </label>
              <label style={{ flex: '1 1 250px', color: darkMode ? '#f1f1f1' : '#333', fontSize: '13px' }}>
                Nombre del Proyecto:
                <input
                  type="text"
                  id="proyecto"
                  value={projectName}
                  onChange={handleProjectNameChange}
                  className={estilos.inputLargo}
                  style={{ marginTop: '4px', fontSize: '13px', padding: '6px 8px' }}
                />
              </label>
              <div style={{ flex: '1 1 100%' }}>
                <p style={{ color: darkMode ? '#ccc' : '#555', margin: '3px 0', fontSize: '12px' }}>Fecha de Creación: {creationDate}</p>
                <p style={{ color: darkMode ? '#ccc' : '#555', margin: '3px 0', fontSize: '12px' }}>Última Fecha de Modificación: {lastModifiedDate}</p>
              </div>
            </div>

            {/* SISTEMA DE PESTAÑAS (TABS) Y BUSCADOR DE PIEZAS */}
            <div style={{ display: 'flex', justifyContent: 'space-between', alignItems: 'flex-end', flexWrap: 'wrap', gap: '8px', marginBottom: '8px' }}>
              <div style={{ flex: '1 1 auto' }}>
                <TabsDespiece 
                  despieces={despieces}
                  setDespieces={setDespieces}
                  activeDespieceId={activeDespieceId}
                  setActiveDespieceId={setActiveDespieceId}
                  darkMode={darkMode}
                  createNewDespiece={createNewDespiece}
                />
              </div>

              {/* BUSCADOR DE PIEZAS */}
              <div style={{ display: 'flex', gap: '5px', alignItems: 'center', flexWrap: 'wrap' }}>
                <select 
                  className={estilos.controls}
                  style={{ width: 'auto', margin: 0, padding: '4px 8px', height: '28px', fontSize: '12px' }}
                  value={pieceSearchType}
                  onChange={(e) => {
                    setPieceSearchType(e.target.value);
                    setPieceSearchTerm('');
                    setPieceSearchLargo('');
                    setPieceSearchAncho('');
                  }}
                >
                  <option value="detalle">Detalle</option>
                  <option value="medida">Largo y Ancho</option>
                </select>

                {pieceSearchType === 'detalle' ? (
                  <>
                    <input 
                      id="search-detalle"
                      className={estilos.controls}
                      style={{ width: '150px', margin: 0, padding: '4px 8px', height: '28px', fontSize: '12px' }}
                      type="text"
                      placeholder="Buscar..."
                      value={pieceSearchTerm}
                      onChange={(e) => setPieceSearchTerm(e.target.value)}
                    />
                    {pieceSearchTerm && (
                      <button 
                        type="button"
                        onClick={() => setPieceSearchTerm('')}
                        style={{ background: 'transparent', border: 'none', color: darkMode ? '#ff6b6b' : '#dc3545', cursor: 'pointer', fontSize: '14px', fontWeight: 'bold' }}
                        title="Limpiar Búsqueda"
                      >
                        ×
                      </button>
                    )}
                  </>
                ) : (
                  <div style={{ display: 'flex', gap: '5px', alignItems: 'center' }}>
                    <input 
                      id="search-largo"
                      className={estilos.controls}
                      style={{ width: '70px', margin: 0, padding: '4px 6px', height: '28px', fontSize: '12px' }}
                      type="number"
                      placeholder="Largo"
                      value={pieceSearchLargo}
                      onChange={(e) => setPieceSearchLargo(e.target.value)}
                    />
                    <span style={{ color: darkMode ? '#ccc' : '#555', fontSize: '11px' }}>x</span>
                    <input 
                      id="search-ancho"
                      className={estilos.controls}
                      style={{ width: '70px', margin: 0, padding: '4px 6px', height: '28px', fontSize: '12px' }}
                      type="number"
                      placeholder="Ancho"
                      value={pieceSearchAncho}
                      onChange={(e) => setPieceSearchAncho(e.target.value)}
                    />
                    {(pieceSearchLargo || pieceSearchAncho) && (
                      <button 
                        type="button"
                        onClick={() => { setPieceSearchLargo(''); setPieceSearchAncho(''); }}
                        style={{ background: 'transparent', border: 'none', color: darkMode ? '#ff6b6b' : '#dc3545', cursor: 'pointer', fontSize: '14px', fontWeight: 'bold' }}
                        title="Limpiar Búsqueda"
                      >
                        ×
                      </button>
                    )}
                  </div>
                )}
                
                {/* Toggle Colores de Módulos */}
                <button
                  type="button"
                  onClick={toggleModuleColors}
                  style={{
                    background: showModuleColors ? '#4caf50' : 'transparent',
                    border: `1px solid ${showModuleColors ? '#4caf50' : '#ccc'}`,
                    color: showModuleColors ? '#fff' : (darkMode ? '#ccc' : '#666'),
                    padding: '4px 8px',
                    borderRadius: '4px',
                    cursor: 'pointer',
                    fontSize: '11px',
                    fontWeight: 'bold',
                    marginLeft: 'auto',
                    height: '28px'
                  }}
                  title={showModuleColors ? "Desactivar colores de módulos" : "Activar colores de módulos"}
                >
                  🎨 Módulos
                </button>
                <button
                  type="button"
                  onClick={() => setShowModuleDetectionSettings(true)}
                  aria-haspopup="dialog"
                  aria-controls="module-detection-settings-dialog"
                  style={{
                    background: 'transparent',
                    border: `1px solid ${darkMode ? '#777' : '#999'}`,
                    color: darkMode ? '#f1f1f1' : '#555',
                    padding: '4px 8px',
                    borderRadius: '4px',
                    cursor: 'pointer',
                    fontSize: '11px',
                    fontWeight: 'bold',
                    height: '28px'
                  }}
                >
                  ⚙ Configurar módulos
                </button>
                <button
                  ref={superGroupTriggerRef}
                  type="button"
                  onClick={handleOpenSuperGroupDialog}
                  disabled={!superGroupActionEnabled}
                  aria-haspopup="dialog"
                  aria-controls="super-group-dialog"
                  title={superGroupActionEnabled
                    ? 'Agrupar los módulos de las filas seleccionadas'
                    : 'Selecciona filas de al menos dos módulos'}
                  style={{
                    background: superGroupActionEnabled ? '#6f42c1' : (darkMode ? '#3a3f47' : '#e9ecef'),
                    border: `1px solid ${superGroupActionEnabled ? '#6f42c1' : (darkMode ? '#666' : '#bbb')}`,
                    color: superGroupActionEnabled ? '#fff' : (darkMode ? '#999' : '#777'),
                    padding: '4px 8px',
                    borderRadius: '4px',
                    cursor: superGroupActionEnabled ? 'pointer' : 'not-allowed',
                    fontSize: '11px',
                    fontWeight: 'bold',
                    height: '28px'
                  }}
                >
                  Agrupar módulos
                </button>
              </div>
            </div>

            <TablaPiezas
              despieces={despieces}
              activeDespieceId={activeDespieceId}
              pieceSearchTerm={pieceSearchTerm}
              pieceSearchLargo={pieceSearchLargo}
              pieceSearchAncho={pieceSearchAncho}
              pieceSearchType={pieceSearchType}
              showModuleColors={showModuleColors}
              handleInputChange={handleInputChange}
              handleKeyDown={handleKeyDown}
              handleRemoveRow={handleRemoveRow}
              handleRowClick={handleRowClick}
              rowSelection={rowSelection}
              handleOpenCobroModal={handleOpenCobroModal}
              darkMode={darkMode}
              activeCell={activeCell}
              setActiveCell={setActiveCell}
              isEditing={isEditing}
              setIsEditing={setIsEditing}
              dragSelection={dragSelection}
              setDragSelection={setDragSelection}
              handleCellClick={handleCellClick}
              handleCellDoubleClick={handleCellDoubleClick}
              handleDragFill={handleDragFill}
              selection={selection}
              services={services}
              modules={activeDespiece?.modules}
              onRenameModule={(module, event) => handleRenameModule(module, event?.currentTarget)}
              moduleDetectionConfig={moduleDetectionConfig}
              focusReturnRef={superGroupTableRef}
              superGroups={activeDespieceForGrouping?.superGroups || []}
              onUngroupSuperGroup={handleUngroupSuperGroup}
              onOpenServicePlan={handleOpenServicePlan}
            />

            <ServicePlanEditor
              isOpen={Boolean(servicePlanEditor)}
              plan={servicePlanEditor?.plan}
              row={servicePlanEditor?.row}
              onApply={handleApplyServicePlan}
              onClose={() => setServicePlanEditor(null)}
            />

          </form>
          <footer className={estilos.footerDespiece} style={{ marginTop: '40px', display: 'flex', gap: '10px', flexWrap: 'wrap', justifyContent: 'flex-start' }}>
            <div style={{ position: 'relative' }} className="menu-acciones">
              <button 
                type="button" 
                onClick={(e) => { e.stopPropagation(); setShowMenuAcciones(!showMenuAcciones); }}
                style={{ margin: 0, padding: '8px 16px', background: '#6c757d', color: 'white', border: 'none', borderRadius: '4px', cursor: 'pointer', fontWeight: 'bold', fontSize: '13px' }}
              >
                ▼ Mas opciones
              </button>
              
              {showMenuAcciones && (
                <div style={{
                  position: 'absolute',
                  bottom: '100%',
                  left: 0,
                  marginBottom: '4px',
                  background: darkMode ? '#2c303a' : '#fff',
                  border: '1px solid #ddd',
                  borderRadius: '4px',
                  boxShadow: '0 4px 12px rgba(0,0,0,0.3)',
                  zIndex: 1000,
                  minWidth: '150px',
                  overflow: 'hidden'
                }}>
                  <button 
                    type="button"
                    onClick={() => { handleSaveToFirestore(false); setShowMenuAcciones(false); }}
                    style={{ 
                      display: 'block', width: '100%', padding: '10px 14px', 
                      background: 'none', border: 'none', textAlign: 'left', cursor: 'pointer',
                      color: darkMode ? '#fff' : '#333',
                      borderBottom: '1px solid #eee',
                      fontSize: '13px'
                    }}
                    onMouseEnter={(e) => e.target.style.background = darkMode ? '#3a3f47' : '#f0f0f0'}
                    onMouseLeave={(e) => e.target.style.background = 'none'}
                  >
                    💾 Guardar Despiece
                  </button>
                  <button 
                    type="button"
                    onClick={() => { handleCopyDespiece(); setShowMenuAcciones(false); }}
                    style={{ 
                      display: 'block', width: '100%', padding: '10px 14px', 
                      background: 'none', border: 'none', textAlign: 'left', cursor: 'pointer',
                      color: darkMode ? '#fff' : '#333',
                      borderBottom: '1px solid #eee',
                      fontSize: '13px'
                    }}
                    onMouseEnter={(e) => e.target.style.background = darkMode ? '#3a3f47' : '#f0f0f0'}
                    onMouseLeave={(e) => e.target.style.background = 'none'}
                  >
                    📊 Copiar a Excel
                  </button>
                  {id && (
                    <button 
                      type="button"
                      onClick={() => { cargarHistorialVersiones(id); setShowHistorialModal(true); setShowMenuAcciones(false); }}
                      style={{ 
                        display: 'block', width: '100%', padding: '10px 14px', 
                        background: 'none', border: 'none', textAlign: 'left', cursor: 'pointer',
                        color: darkMode ? '#fff' : '#333',
                        fontSize: '13px'
                      }}
                      onMouseEnter={(e) => e.target.style.background = darkMode ? '#3a3f47' : '#f0f0f0'}
                      onMouseLeave={(e) => e.target.style.background = 'none'}
                    >
                      📜 Historial
                    </button>
                  )}
                  {userCargo.toLowerCase().includes('admin') && (
                    <button 
                      type="button"
                      onClick={() => { setShowDespieceAutoModal(true); setShowMenuAcciones(false); }}
                      style={{ 
                        display: 'block', width: '100%', padding: '10px 14px', 
                        background: 'none', border: 'none', textAlign: 'left', cursor: 'pointer',
                        color: darkMode ? '#fff' : '#333',
                        fontSize: '13px'
                      }}
                      onMouseEnter={(e) => e.target.style.background = darkMode ? '#3a3f47' : '#f0f0f0'}
                      onMouseLeave={(e) => e.target.style.background = 'none'}
                    >
                      ⚡ Despiece Auto
                    </button>
                  )}
                  <button type="button" onClick={(event) => { findReplaceOpenerRef.current = event.currentTarget; setFindReplaceOpen(true); setShowMenuAcciones(false); }}>Buscar y reemplazar</button>
                </div>
              )}
            </div>
          </footer>
        </div>

        {/* PARTE DERECHA: RESUMEN Y CONTEO DE SERVICIOS */}
        <div style={{ flex: '1 1 280px', minWidth: 0 }}>
          {serviceSelectionAlert && <div role="alert">{serviceSelectionAlert}</div>}
          {persistenceWarning && <div role="status">{persistenceWarning}{secondaryRetry && <button type="button" onClick={retrySecondaryWrites}>Retry backup</button>}</div>}
          <ServicesCarousel services={services.filter((service) => service.activo !== false)} onSelect={handleServiceSelection} />
          <PanelResumen
          darkMode={darkMode}
          totalPieces={totalPieces}
          services={services}
          serviceCounts={serviceCounts}
          />
        </div>
      </div>

      <FindReplaceModal despiece={activeDespiece} isOpen={findReplaceOpen} openerRef={findReplaceOpenerRef} onClose={() => setFindReplaceOpen(false)} onApply={commitTransformation} />
      <ModuleRenameModal despiece={activeDespiece} module={renameModule} isOpen={Boolean(renameModule)} openerRef={renameOpenerRef} onClose={() => setRenameModule(null)} onApply={commitTransformation} />

      {/* MODAL DE HISTORIAL DE VERSIONES */}
      {showHistorialModal && (
        <div className={estilos.modalOverlay}>
            <div className={estilos.modalContent} style={{ maxWidth: '600px', maxHeight: '80vh', overflow: 'auto' }}>
                <button className={estilos.closeButton} onClick={() => setShowHistorialModal(false)}>×</button>
                <h3 style={{ color: 'white', textAlign: 'center', marginBottom: '20px' }}>Historial de Versiones</h3>
                
                {historialVersiones.length === 0 ? (
                  <p style={{ color: '#ccc', textAlign: 'center' }}>No hay versiones guardadas.</p>
                ) : (
                  <div style={{ display: 'flex', flexDirection: 'column', gap: '10px' }}>
                    {historialVersiones.map((v) => (
                      <div key={v.id} style={{ 
                        background: darkMode ? '#3a3f47' : '#f8f9fa', 
                        padding: '12px', 
                        borderRadius: '6px',
                        border: versionSeleccionada?.id === v.id ? '2px solid #1a73e8' : '1px solid #ddd'
                      }}>
                        <div style={{ display: 'flex', justifyContent: 'space-between', alignItems: 'center', marginBottom: '8px' }}>
                          <div>
                            <strong style={{ color: '#1a73e8' }}>Version {v.version}</strong>
                            <span style={{ color: '#888', marginLeft: '10px' }}>{v.fecha}</span>
                          </div>
                          <div style={{ display: 'flex', gap: '5px' }}>
                            <button 
                              onClick={() => setVersionSeleccionada(versionSeleccionada?.id === v.id ? null : v)}
                              style={{ padding: '4px 8px', fontSize: '12px', cursor: 'pointer' }}
                            >
                              {versionSeleccionada?.id === v.id ? 'Ocultar' : 'Ver'}
                            </button>
                            <button 
                              onClick={() => restaurarVersion(v)}
                              style={{ padding: '4px 8px', fontSize: '12px', background: '#dc3545', color: 'white', border: 'none', borderRadius: '3px', cursor: 'pointer' }}
                            >
                              Restaurar
                            </button>
                          </div>
                        </div>
                        
                        {versionSeleccionada?.id === v.id && (
                          <div style={{ marginTop: '10px', padding: '10px', background: darkMode ? '#2a2e35' : '#fff', borderRadius: '4px', fontSize: '12px' }}>
                            <p><strong>Proyecto:</strong> {v.proyecto}</p>
                            <p><strong>Cliente:</strong> {v.cliente}</p>
                            <p><strong>Usuario:</strong> {v.usuario}</p>
                            <p><strong>Servicios:</strong> {v.serviciosGuardados?.length || 0}</p>
                            <p><strong>Despieces:</strong> {v.datos?.length || 0}</p>
                          </div>
                        )}
                      </div>
                    ))}
                  </div>
                )}
                
                <p style={{ color: '#888', fontSize: '11px', marginTop: '15px', textAlign: 'center' }}>
                  Ultimas 5 versiones. Solo se crea version al guardar manualmente.
                </p>
            </div>
        </div>
      )}

      {/* MODAL DE DESPiece AUTOMÁTICO */}
      {showDespieceAutoModal && (
        <div className={estilos.modalOverlay}>
            <div className={estilos.modalContent} style={{ maxWidth: '500px' }}>
                <button className={estilos.closeButton} onClick={() => setShowDespieceAutoModal(false)}>×</button>
                <h3 style={{ color: 'white', textAlign: 'center', marginBottom: '20px' }}>⚡ Despiece Automático</h3>
                
                <div style={{ marginBottom: '15px' }}>
                  <label style={{ display: 'block', marginBottom: '5px', color: darkMode ? '#ccc' : '#555' }}>
                    Seleccionar modo:
                  </label>
                  <select 
                    value={despieceAutoModo}
                    onChange={(e) => setDespieceAutoModo(e.target.value)}
                    className={estilos.controls}
                    style={{ width: '100%', height: '40px' }}
                  >
                    {Object.values(MODOS_DESPECIE).map(modo => (
                      <option key={modo.id} value={modo.id}>{modo.nombre}</option>
                    ))}
                  </select>
                </div>
                
                <div style={{ marginBottom: '15px' }}>
                  <label style={{ display: 'block', marginBottom: '5px', color: darkMode ? '#ccc' : '#555' }}>
                    Seleccionar canto:
                  </label>
                  <select 
                    value={despieceAutoOpcion}
                    onChange={(e) => setDespieceAutoOpcion(parseInt(e.target.value))}
                    className={estilos.controls}
                    style={{ width: '100%', height: '40px' }}
                  >
                    {MODOS_DESPECIE.COCINA.opciones.map(opcion => (
                      <option key={opcion.id} value={opcion.id}>{opcion.nombre}</option>
                    ))}
                  </select>
                </div>
                
                <div style={{ marginBottom: '15px' }}>
                  <label style={{ display: 'block', marginBottom: '5px', color: darkMode ? '#ccc' : '#555' }}>
                    Configurar cantos por tipo de pieza:
                  </label>
                  <div style={{ 
                    background: darkMode ? '#2a2e35' : '#f8f9fa', 
                    borderRadius: '4px', 
                    padding: '10px',
                    fontSize: '12px',
                    color: darkMode ? '#fff' : '#333',
                    maxHeight: '250px',
                    overflowY: 'auto'
                  }}>
                    <table style={{ width: '100%', borderCollapse: 'collapse' }}>
                      <thead>
                        <tr style={{ borderBottom: '1px solid #ddd' }}>
                          <th style={{ textAlign: 'left', padding: '4px', color: darkMode ? '#fff' : '#333', fontSize: '11px' }}>Tipo de Pieza</th>
                          <th style={{ textAlign: 'center', padding: '4px', color: darkMode ? '#fff' : '#333', fontSize: '11px' }}>L1</th>
                          <th style={{ textAlign: 'center', padding: '4px', color: darkMode ? '#fff' : '#333', fontSize: '11px' }}>L2</th>
                          <th style={{ textAlign: 'center', padding: '4px', color: darkMode ? '#fff' : '#333', fontSize: '11px' }}>A1</th>
                          <th style={{ textAlign: 'center', padding: '4px', color: darkMode ? '#fff' : '#333', fontSize: '11px' }}>A2</th>
                          <th style={{ textAlign: 'center', padding: '4px' }}></th>
                        </tr>
                      </thead>
                      <tbody>
                        {reglasCantoPorModo[despieceAutoModo.toUpperCase()][despieceAutoOpcion].map((regla, idx) => (
                          <tr key={regla.id} style={{ borderBottom: '1px solid #eee' }}>
                            <td style={{ padding: '4px' }}>
                              <input 
                                type="text" 
                                value={regla.tipo}
                                onChange={(e) => {
                                  const nuevas = [...reglasCantoPorModo[despieceAutoModo.toUpperCase()][despieceAutoOpcion]];
                                  nuevas[idx].tipo = e.target.value.toUpperCase();
                                  setReglasCantoPorModo({
                                      ...reglasCantoPorModo,
                                      [despieceAutoModo.toUpperCase()]: {
                                        ...reglasCantoPorModo[despieceAutoModo.toUpperCase()],
                                        [despieceAutoOpcion]: nuevas
                                      }
                                    });
                                }}
                                style={{ 
                                  width: '100%', 
                                  padding: '4px', 
                                  background: darkMode ? '#3a3f47' : '#fff',
                                  border: '1px solid #ddd',
                                  borderRadius: '3px',
                                  color: darkMode ? '#fff' : '#333',
                                  fontSize: '12px'
                                }}
                              />
                            </td>
                            <td style={{ textAlign: 'center', padding: '2px' }}>
                              <input 
                                type="number"
                                min="1"
                                max="8"
                                step="1"
                                value={normalizeCantoInputValue(regla.l1)}
                                onChange={(e) => updateReglaCantoField(idx, 'l1', e.target.value)}
                                style={{ width: '55px', padding: '2px', textAlign: 'center' }}
                              />
                            </td>
                            <td style={{ textAlign: 'center', padding: '2px' }}>
                              <input 
                                type="number"
                                min="1"
                                max="8"
                                step="1"
                                value={normalizeCantoInputValue(regla.l2)}
                                onChange={(e) => updateReglaCantoField(idx, 'l2', e.target.value)}
                                style={{ width: '55px', padding: '2px', textAlign: 'center' }}
                              />
                            </td>
                            <td style={{ textAlign: 'center', padding: '2px' }}>
                              <input 
                                type="number"
                                min="1"
                                max="8"
                                step="1"
                                value={normalizeCantoInputValue(regla.a1)}
                                onChange={(e) => updateReglaCantoField(idx, 'a1', e.target.value)}
                                style={{ width: '55px', padding: '2px', textAlign: 'center' }}
                              />
                            </td>
                            <td style={{ textAlign: 'center', padding: '2px' }}>
                              <input 
                                type="number"
                                min="1"
                                max="8"
                                step="1"
                                value={normalizeCantoInputValue(regla.a2)}
                                onChange={(e) => updateReglaCantoField(idx, 'a2', e.target.value)}
                                style={{ width: '55px', padding: '2px', textAlign: 'center' }}
                              />
                            </td>
                            <td style={{ textAlign: 'center', padding: '2px' }}>
                              <button 
                                onClick={() => setReglasCantoPorModo({
                                  ...reglasCantoPorModo,
                                  [despieceAutoModo.toUpperCase()]: {
                                    ...reglasCantoPorModo[despieceAutoModo.toUpperCase()],
                                    [despieceAutoOpcion]: reglasCantoPorModo[despieceAutoModo.toUpperCase()][despieceAutoOpcion].filter((_, i) => i !== idx)
                                  }
                                })}
                                style={{ 
                                  background: '#dc3545', 
                                  color: 'white', 
                                  border: 'none', 
                                  borderRadius: '3px', 
                                  padding: '2px 6px', 
                                  cursor: 'pointer',
                                  fontSize: '12px'
                                }}
                              >
                                ×
                              </button>
                            </td>
                          </tr>
                        ))}
                      </tbody>
                    </table>
                    <button 
                      onClick={() => setReglasCantoPorModo({
                        ...reglasCantoPorModo,
                        [despieceAutoModo.toUpperCase()]: {
                          ...reglasCantoPorModo[despieceAutoModo.toUpperCase()],
                          [despieceAutoOpcion]: [...reglasCantoPorModo[despieceAutoModo.toUpperCase()][despieceAutoOpcion], { 
                            id: Date.now(), 
                            tipo: 'NUEVO', 
                            l1: '', 
                            l2: '', 
                            a1: '', 
                            a2: '' 
                          }]
                        }
                      })}
                      style={{ 
                        marginTop: '10px', 
                        padding: '5px 10px', 
                        background: '#007bff', 
                        color: 'white', 
                        border: 'none', 
                        borderRadius: '3px', 
                        cursor: 'pointer',
                        fontSize: '11px'
                      }}
                    >
                      + Agregar tipo de pieza
                    </button>
                  </div>
                </div>
                
                <div style={{ display: 'flex', gap: '10px', justifyContent: 'flex-end' }}>
                  <button 
                    onClick={saveUserDespieceRules}
                    style={{ 
                      padding: '10px 20px', 
                      background: '#17a2b8', 
                      color: 'white', 
                      border: 'none', 
                      borderRadius: '4px', 
                      cursor: 'pointer' 
                    }}
                  >
                    Guardar configuración
                  </button>
                  <button 
                    onClick={() => setShowDespieceAutoModal(false)}
                    style={{ 
                      padding: '10px 20px', 
                      background: '#6c757d', 
                      color: 'white', 
                      border: 'none', 
                      borderRadius: '4px', 
                      cursor: 'pointer' 
                    }}
                  >
                    Cancelar
                  </button>
                  <button 
                    onClick={aplicarDespieceAuto}
                    style={{ 
                      padding: '10px 20px', 
                      background: '#28a745', 
                      color: 'white', 
                      border: 'none', 
                      borderRadius: '4px', 
                      cursor: 'pointer' 
                    }}
                  >
                    Aplicar
                  </button>
                </div>
            </div>
        </div>
      )}

      {/* MODAL DINAMICO PARA COBROS EXACTOS (NARIZ, ENCHAPE) */}
      {cobroExtraModal.isOpen && (
        <div style={{
          position: 'fixed', top: 0, left: 0, width: '100%', height: '100%',
          backgroundColor: 'rgba(0,0,0,0.7)', zIndex: 1000,
          display: 'flex', justifyContent: 'center', alignItems: 'center'
        }}>
          <div style={{
            background: darkMode ? '#2c303a' : '#fff',
            padding: '20px', borderRadius: '8px', minWidth: '300px',
            boxShadow: '0 4px 6px rgba(0,0,0,0.3)'
          }}>
            <h3 style={{ marginTop: 0, color: darkMode ? '#fff' : '#333' }}>Cantidad para {cobroExtraModal.label}</h3>
            <p style={{ fontSize: '13px', color: darkMode ? '#aaa' : '#666', marginBottom: '15px' }}>
              {cobroExtraModal.targetField === 'narizCobro' 
                ? "Ingresa la cantidad exacta de unidades de Nariz a cobrar para esta pieza."
                : "Ingresa el valor total en MILÍMETROS de enchape manual para esta pieza."}
            </p>
            <input
              type="number"
              step="any"
              autoFocus
              className={estilos.controls}
              value={cobroExtraModal.value}
              onChange={(e) => setCobroExtraModal({ ...cobroExtraModal, value: e.target.value })}
              onKeyDown={(e) => {
                if (e.key === 'Enter') {
                  e.preventDefault();
                  handleSaveCobroModal();
                } else if (e.key === 'Escape') {
                  handleCloseCobroModal();
                }
              }}
              placeholder={cobroExtraModal.targetField === 'narizCobro' ? "Ej: 2" : "Ej: 1350"}
              style={{ width: '100%', margin: '15px 0', padding: '10px' }}
            />
            <div style={{ display: 'flex', justifyContent: 'flex-end', gap: '10px' }}>
              <button 
                type="button" 
                onClick={handleCloseCobroModal} 
                className={estilos.botonEliminar}
                style={{ padding: '8px 15px', margin: 0 }}
              >
                Cancelar
              </button>
              <button 
                type="button" 
                onClick={handleSaveCobroModal} 
                className={estilos.botonGuardar}
                style={{ background: '#28a745', border: 'none', color: '#fff', padding: '8px 15px', borderRadius: '4px', cursor: 'pointer', fontWeight: 'bold' }}
              >
                Guardar Valor
              </button>
            </div>
          </div>
        </div>
      )}

    </div>
  );
};

export default ModeloDespiece;
