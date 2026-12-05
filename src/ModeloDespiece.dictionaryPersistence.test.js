jest.mock('firebase/firestore', () => ({
  collection: jest.fn(),
  addDoc: jest.fn(),
  doc: jest.fn(),
  getDoc: jest.fn(),
  updateDoc: jest.fn(),
  query: jest.fn(),
  where: jest.fn(),
  getDocs: jest.fn(),
  setDoc: jest.fn(),
  deleteDoc: jest.fn(),
  getFirestore: jest.fn(() => ({ name: 'mock-db' }))
}));

const mockCurrentUser = { uid: 'user-1' };
jest.mock('react-router-dom', () => ({ useParams: () => ({ id: 'project-1' }) }));
jest.mock('./credenciales', () => ({ db: {} }));
jest.mock('./authContext', () => ({ useAuth: () => ({ currentUser: mockCurrentUser }) }));
jest.mock('./ThemeContext', () => ({ useTheme: () => ({ darkMode: false }) }));
jest.mock('./menu', () => () => null);
jest.mock('./components/Despieces/TabsDespiece', () => () => null);
jest.mock('./components/Despieces/PanelResumen', () => () => null);
jest.mock('./components/Despieces/FindReplaceModal', () => () => null);
jest.mock('./components/Despieces/ModuleRenameModal', () => () => null);
jest.mock('./components/Despieces/ModuleDetectionSettingsModal', () => () => null);
jest.mock('./components/Despieces/SuperGroupDialog', () => () => null);
jest.mock('./components/Despieces/ServicesCarousel', () => () => null);
jest.mock('./components/Despieces/TablaPiezas', () => ({ despieces, activeDespieceId, onOpenServicePlan }) => {
  const row = despieces.find((despiece) => despiece.id === activeDespieceId)?.filas?.[0];
  return <button type="button" onClick={() => onOpenServicePlan(row, 0)}>Open plan</button>;
});
jest.mock('./components/Despieces/ServicePlanEditor', () => ({ isOpen, plan, onClose }) => {
  if (!isOpen) return null;
  const operation = plan?.groups?.[0]?.operations?.[0];
  const geometry = operation?.planProfile?.geometries?.find(
    (candidate) => candidate.id === operation.geometryId
  );
  return (
    <div data-testid="runtime-service-plan">
      {[
        operation?.id,
        plan?.groups?.[0]?.id,
        operation?.geometryId,
        operation?.parameters?.radius,
        geometry?.label,
        geometry?.primitive
      ].join('|')}
      <button type="button" onClick={onClose}>Close plan</button>
    </div>
  );
});
jest.mock('./components/Despieces/ServiceDictionaryImport', () => ({ onConfirm }) => (
  <button
    type="button"
    onClick={() => onConfirm([{
      nomenclatura: 'CURVE',
      nombreOriginal: 'Curva actualizada',
      aliases: ['curva'],
      tipoCobro: 'unidad',
      planProfile: {
        scope: 'outer-contour',
        mode: 'selectable',
        geometries: [{
          id: 'rounded-corners',
          label: 'Geometría nueva',
          primitive: 'chamfer',
          parameters: []
        }]
      }
    }])}
  >Change catalog</button>
));

import React from 'react';
import { act, fireEvent, render, screen, waitFor } from '@testing-library/react';
import { doc, getDoc, getDocs, setDoc } from 'firebase/firestore';
import ModeloDespiece, {
  buildVersionSnapshot,
  persistUserServiceCatalog,
  shouldApplyHydratedServiceCatalog
} from './ModeloDespiece';

const services = [{
  nomenclatura: 'COR',
  nombreOriginal: 'Corte',
  tipoCobro: 'unidad'
}];

const legacyService = {
  nomenclatura: 'CURVE',
  nombreOriginal: 'Curva',
  aliases: ['curva'],
  tipoCobro: 'unidad',
  planProfile: {
    scope: 'outer-contour',
    mode: 'selectable',
    geometries: [{
      id: 'rounded-corners',
      label: 'Geometría original',
      primitive: 'rounded-corners',
      parameters: []
    }]
  }
};

const legacyPlan = {
  version: 1,
  rowId: 'row-1',
  piece: { quantity: 1, lengthMm: 600, widthMm: 400, edges: {} },
  groups: [{
    id: 'saved-group',
    unitIndexes: [1],
    operations: [{
      id: 'saved-operation',
      serviceId: 'CURVE',
      detectedQuantity: 1,
      hasExplicitQuantity: false,
      geometryId: 'rounded-corners',
      parameters: { radius: 80 },
      planProfile: legacyService.planProfile
    }]
  }]
};

const legacyProject = {
  proyecto: 'Proyecto legado',
  cliente: 'Cliente legado',
  serviciosGuardados: [legacyService],
  despieces: [{
    id: 'tab-1',
    nombre: 'Despiece 1',
    filas: [{
      id: 'row-1',
      cant: '1',
      largo: '600',
      ancho: '400',
      detalle: 'Curva',
      servicePlan: legacyPlan
    }],
    superGroups: []
  }]
};

describe('service catalog persistence ordering', () => {
  test('rejects a stale hydration result after a newer confirmed import', () => {
    expect(shouldApplyHydratedServiceCatalog(0, 1)).toBe(false);
    expect(shouldApplyHydratedServiceCatalog(1, 1)).toBe(true);
  });
});

describe('version snapshot service-plan persistence', () => {
  test('compacts embedded plans before version history writes', () => {
    const plan = {
      groups: [{
        operations: [{
          serviceId: 'CURVE',
          geometryId: 'rounded-corners',
          parameters: { radius: 80 },
          planProfile: {
            geometries: [{ id: 'rounded-corners', primitive: 'rounded-corners', parameters: [] }]
          }
        }]
      }]
    };

    const snapshot = buildVersionSnapshot({
      despieces: [{ filas: [{ servicePlan: plan }] }],
      servicios: []
    });
    const operation = snapshot.datos[0].filas[0].servicePlan.groups[0].operations[0];

    expect(operation.planProfile).toBeUndefined();
    expect(operation.geometryDefinition).toEqual({
      id: 'rounded-corners',
      primitive: 'rounded-corners',
      parameters: []
    });
    expect(plan.groups[0].operations[0].planProfile).toBeDefined();
  });
});

describe('public service-plan open flow', () => {
  test('preserves legacy authored geometry after the catalog profile changes', async () => {
    jest.clearAllMocks();
    doc.mockImplementation((_db, ...path) => ({ path }));
    getDoc.mockImplementation(async (reference) => {
      if (reference.path?.[0] === 'despieces') {
        return { exists: () => true, data: () => legacyProject };
      }
      if (reference.path?.[0] === 'userServices') {
        return { exists: () => true, data: () => ({ servicios: [legacyService] }) };
      }
      return { exists: () => false };
    });
    getDocs.mockResolvedValue({ empty: true, docs: [], size: 0 });
    setDoc.mockResolvedValue(undefined);

    render(<ModeloDespiece />);
    const openButton = await screen.findByRole('button', { name: 'Open plan' });

    await act(async () => fireEvent.click(openButton));
    expect(screen.getByTestId('runtime-service-plan')).toHaveTextContent(
      'saved-operation|saved-group|rounded-corners|80|Geometría original|rounded-corners'
    );

    fireEvent.click(screen.getByRole('button', { name: 'Close plan' }));
    await act(async () => fireEvent.click(screen.getByRole('button', { name: 'Change catalog' })));
    await waitFor(() => expect(setDoc).toHaveBeenCalled());

    await act(async () => fireEvent.click(openButton));
    expect(screen.getByTestId('runtime-service-plan')).toHaveTextContent(
      'saved-operation|saved-group|rounded-corners|80|Geometría original|rounded-corners'
    );
  });
});

describe('persistUserServiceCatalog', () => {
  beforeEach(() => {
    jest.clearAllMocks();
    doc.mockReturnValue({ path: 'userServices/uid-1' });
    setDoc.mockResolvedValue(undefined);
  });

  test('writes the confirmed catalog to the user global document', async () => {
    await persistUserServiceCatalog('uid-1', services);

    expect(doc).toHaveBeenCalledWith(
      {},
      'userServices',
      'uid-1'
    );
    expect(setDoc).toHaveBeenCalledWith(
      { path: 'userServices/uid-1' },
      expect.objectContaining({
        userId: 'uid-1',
        servicios: services
      })
    );
  });

  test('does not hide Firestore write failures', async () => {
    const error = new Error('permission-denied');
    setDoc.mockRejectedValueOnce(error);

    await expect(persistUserServiceCatalog('uid-1', services)).rejects.toBe(error);
  });
});
