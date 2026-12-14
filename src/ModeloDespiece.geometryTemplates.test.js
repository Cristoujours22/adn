import React from 'react';
import { act, fireEvent, render, screen, waitFor } from '@testing-library/react';
import { getDoc } from 'firebase/firestore';
import ModeloDespiece from './ModeloDespiece';

const mockListGeometryTemplates = jest.fn();
const mockSaveGeometryTemplate = jest.fn();
const mockDeleteGeometryTemplate = jest.fn();
let mockAuthUser = { uid: 'user-a' };

jest.mock('react-router-dom', () => ({ useParams: () => ({ id: undefined }) }));
jest.mock('./credenciales', () => ({ db: {} }));
jest.mock('firebase/firestore', () => ({
  collection: jest.fn(() => ({})),
  addDoc: jest.fn(),
  doc: jest.fn((_db, ...path) => ({ path })),
  getDoc: jest.fn(),
  query: jest.fn(() => ({})),
  where: jest.fn(() => ({})),
  getDocs: jest.fn(async () => ({ empty: true, docs: [], size: 0 })),
  setDoc: jest.fn(),
  updateDoc: jest.fn(),
  deleteDoc: jest.fn(),
  writeBatch: jest.fn()
}));
jest.mock('./authContext', () => ({ useAuth: () => ({ currentUser: mockAuthUser }) }));
jest.mock('./ThemeContext', () => ({ useTheme: () => ({ darkMode: false }) }));
jest.mock('./menu', () => () => <div />);
jest.mock('./components/Despieces/TabsDespiece', () => () => <div />);
jest.mock('./components/Despieces/PanelResumen', () => () => <div />);
jest.mock('./components/Despieces/TablaPiezas', () => () => <div />);
jest.mock('./components/Despieces/ServicesCarousel', () => () => <div />);
jest.mock('./components/Despieces/ModuleDetectionSettingsModal', () => () => null);
jest.mock('./components/Despieces/SuperGroupDialog', () => () => null);
jest.mock('./components/Despieces/ServicePlanEditor', () => () => null);
jest.mock('./components/Despieces/ServiceDictionaryImport', () => () => null);
jest.mock('./services/despiecePersistence', () => ({ persistDespieceSnapshot: jest.fn() }));
jest.mock('./services/geometryTemplatePersistence', () => ({
  listGeometryTemplates: (...args) => mockListGeometryTemplates(...args),
  saveGeometryTemplate: (...args) => mockSaveGeometryTemplate(...args),
  deleteGeometryTemplate: (...args) => mockDeleteGeometryTemplate(...args)
}));

const template = (overrides = {}) => ({
  id: 'curve-1',
  schemaVersion: 1,
  templateVersion: 1,
  name: 'CURVA 1',
  kind: 'service-geometry',
  payload: { primitive: 'circle', parameters: { radiusMm: 120 } },
  ownerId: 'user-a',
  ...overrides
});

beforeEach(() => {
  mockAuthUser = { uid: 'user-a' };
  mockListGeometryTemplates.mockReset();
  mockListGeometryTemplates.mockResolvedValue([]);
  mockSaveGeometryTemplate.mockReset();
  mockSaveGeometryTemplate.mockImplementation(async (_uid, record) => record);
  mockDeleteGeometryTemplate.mockReset();
  mockDeleteGeometryTemplate.mockResolvedValue('curve-1');
  getDoc.mockResolvedValue({ exists: () => false });
});

const openModal = async () => {
  act(() => window.dispatchEvent(new Event('openNomenclaturesModal')));
  return screen.findByRole('dialog', { name: /gestión de nomenclaturas/i });
};

test('creates a canonical private template from the guided editor and saves explicitly', async () => {
  render(<ModeloDespiece />);
  await openModal();

  fireEvent.click(screen.getByRole('button', { name: /crear plantilla/i }));
  fireEvent.change(screen.getByLabelText(/nombre de la plantilla/i), { target: { value: 'CURVA 2' } });
  fireEvent.change(screen.getByLabelText(/primitiva/i), { target: { value: 'circle' } });
  fireEvent.change(screen.getByLabelText(/medida física/i), { target: { value: 'diameterMm' } });
  fireEvent.change(screen.getByLabelText(/diámetro en mm/i), { target: { value: '360' } });
  fireEvent.click(screen.getByRole('button', { name: /guardar nueva plantilla/i }));

  await waitFor(() => expect(mockSaveGeometryTemplate).toHaveBeenCalledTimes(1));
  const [uid, record] = mockSaveGeometryTemplate.mock.calls[0];
  expect(uid).toBe('user-a');
  expect(record).toMatchObject({
    schemaVersion: 1,
    templateVersion: 1,
    name: 'CURVA 2',
    kind: 'service-geometry',
    ownerId: 'user-a',
    payload: { primitive: 'circle', parameters: { diameterMm: 360 } }
  });
  expect(record.id).toEqual(expect.any(String));
});

test('edits with version plus one and duplicates independently with a stable target record', async () => {
  const source = template();
  mockListGeometryTemplates.mockResolvedValue([source]);
  render(<ModeloDespiece />);
  await openModal();

  fireEvent.click(screen.getByRole('button', { name: /editar curva 1/i }));
  fireEvent.change(screen.getByLabelText(/radio en mm/i), { target: { value: '140' } });
  fireEvent.click(screen.getByRole('button', { name: /guardar cambios de plantilla/i }));
  await waitFor(() => expect(mockSaveGeometryTemplate).toHaveBeenCalledTimes(1));
  expect(mockSaveGeometryTemplate.mock.calls[0][1]).toMatchObject({
    id: 'curve-1',
    templateVersion: 2,
    payload: { parameters: { radiusMm: 140 } }
  });

  fireEvent.click(screen.getByRole('button', { name: /duplicar curva 1/i }));
  await waitFor(() => expect(mockSaveGeometryTemplate).toHaveBeenCalledTimes(2));
  const duplicate = mockSaveGeometryTemplate.mock.calls[1][1];
  expect(duplicate.id).not.toBe('curve-1');
  expect(duplicate.name).toMatch(/copia/i);
  expect(duplicate.templateVersion).toBe(1);
  expect(duplicate.payload).toEqual({ primitive: 'circle', parameters: { radiusMm: 140 } });
  expect(duplicate.payload).not.toBe(source.payload);
});

test('clears a duplicate failure alert after a later duplicate succeeds', async () => {
  const source = template();
  mockListGeometryTemplates.mockResolvedValue([source]);
  mockSaveGeometryTemplate
    .mockRejectedValueOnce(new Error('duplicate temporarily unavailable'))
    .mockImplementationOnce(async (_uid, record) => record);
  render(<ModeloDespiece />);
  await openModal();

  fireEvent.click(screen.getByRole('button', { name: /duplicar curva 1/i }));
  await waitFor(() => expect(screen.getAllByRole('alert').map((alert) => alert.textContent).join(' ')).toMatch(/duplicate temporarily unavailable/i));

  fireEvent.click(screen.getByRole('button', { name: /duplicar curva 1/i }));
  await waitFor(() => expect(mockSaveGeometryTemplate).toHaveBeenCalledTimes(2));
  await waitFor(() => expect(screen.queryAllByRole('alert')).toHaveLength(0));
});

test('does not let a deferred initial list overwrite a successful template creation', async () => {
  let resolveList;
  mockListGeometryTemplates.mockImplementation(() => new Promise((resolve) => {
    resolveList = resolve;
  }));
  render(<ModeloDespiece />);
  await openModal();

  fireEvent.click(screen.getByRole('button', { name: /crear plantilla/i }));
  fireEvent.change(screen.getByLabelText(/nombre de la plantilla/i), { target: { value: 'Creada durante carga' } });
  fireEvent.change(screen.getByLabelText(/radio en mm/i), { target: { value: '25' } });
  fireEvent.click(screen.getByRole('button', { name: /guardar nueva plantilla/i }));
  await waitFor(() => expect(mockSaveGeometryTemplate).toHaveBeenCalledTimes(1));
  await waitFor(() => expect(screen.getByRole('button', { name: /editar creada durante carga/i })).toBeInTheDocument());

  await act(async () => resolveList([template({ id: 'stale-template', name: 'Carga antigua' })]));
  expect(screen.getByRole('button', { name: /editar creada durante carga/i })).toBeInTheDocument();
  expect(screen.queryByRole('button', { name: /editar carga antigua/i })).not.toBeInTheDocument();
});

test('retries a transient template-list failure from the open modal', async () => {
  mockListGeometryTemplates
    .mockRejectedValueOnce(new Error('temporary list failure'))
    .mockResolvedValueOnce([template({ id: 'retried-template', name: 'Recuperada' })]);
  render(<ModeloDespiece />);
  await openModal();

  await waitFor(() => expect(screen.getByRole('alert')).toHaveTextContent('temporary list failure'));
  fireEvent.click(screen.getByRole('button', { name: /reintentar carga de plantillas/i }));
  await waitFor(() => expect(screen.getByRole('button', { name: /editar recuperada/i })).toBeInTheDocument());
});

test('reuses a pending create target after an ambiguous failure without duplicating the draft', async () => {
  let attempts = 0;
  mockSaveGeometryTemplate.mockImplementation(async (_uid, record) => {
    attempts += 1;
    if (attempts === 1) {
      const error = new Error('ambiguous persistence result');
      error.code = 'unavailable';
      throw error;
    }
    return record;
  });
  render(<ModeloDespiece />);
  await openModal();

  fireEvent.click(screen.getByRole('button', { name: /crear plantilla/i }));
  fireEvent.change(screen.getByLabelText(/nombre de la plantilla/i), { target: { value: 'Reintento seguro' } });
  fireEvent.change(screen.getByLabelText(/radio en mm/i), { target: { value: '35' } });
  fireEvent.click(screen.getByRole('button', { name: /guardar nueva plantilla/i }));
  await waitFor(() => expect(screen.getByRole('alert')).toHaveTextContent('ambiguous persistence result'));
  const firstTargetId = mockSaveGeometryTemplate.mock.calls[0][1].id;

  fireEvent.click(screen.getByRole('button', { name: /guardar nueva plantilla/i }));
  await waitFor(() => expect(mockSaveGeometryTemplate).toHaveBeenCalledTimes(2));
  expect(mockSaveGeometryTemplate.mock.calls[1][1].id).toBe(firstTargetId);
  expect(screen.getByRole('button', { name: /editar reintento seguro/i })).toBeInTheDocument();
});

test('reuses each failed draft target independently across an A to B to A retry sequence', async () => {
  let attempts = 0;
  mockSaveGeometryTemplate.mockImplementation(async (_uid, record) => {
    attempts += 1;
    if (attempts < 3) {
      const error = new Error(`ambiguous persistence result ${attempts}`);
      error.code = 'unavailable';
      throw error;
    }
    return record;
  });
  render(<ModeloDespiece />);
  await openModal();

  fireEvent.click(screen.getByRole('button', { name: /crear plantilla/i }));
  fireEvent.change(screen.getByLabelText(/nombre de la plantilla/i), { target: { value: 'Borrador A' } });
  fireEvent.change(screen.getByLabelText(/radio en mm/i), { target: { value: '35' } });
  fireEvent.click(screen.getByRole('button', { name: /guardar nueva plantilla/i }));
  await waitFor(() => expect(mockSaveGeometryTemplate).toHaveBeenCalledTimes(1));
  await waitFor(() => expect(screen.getByRole('alert')).toHaveTextContent(/ambiguous persistence result 1/i));

  fireEvent.change(screen.getByLabelText(/nombre de la plantilla/i), { target: { value: 'Borrador B' } });
  fireEvent.click(screen.getByRole('button', { name: /guardar nueva plantilla/i }));
  await waitFor(() => expect(mockSaveGeometryTemplate).toHaveBeenCalledTimes(2));
  await waitFor(() => expect(screen.getByRole('alert')).toHaveTextContent(/ambiguous persistence result 2/i));

  fireEvent.change(screen.getByLabelText(/nombre de la plantilla/i), { target: { value: 'Borrador A' } });
  fireEvent.click(screen.getByRole('button', { name: /guardar nueva plantilla/i }));
  await waitFor(() => expect(mockSaveGeometryTemplate).toHaveBeenCalledTimes(3));

  const attemptedIds = mockSaveGeometryTemplate.mock.calls.map(([, record]) => record.id);
  expect(attemptedIds[1]).not.toBe(attemptedIds[0]);
  expect(attemptedIds[2]).toBe(attemptedIds[0]);
  expect(screen.getByRole('button', { name: /editar borrador a/i })).toBeInTheDocument();
});

test('associates and clears an optional template while preserving service metadata and planProfile', async () => {
  mockListGeometryTemplates.mockResolvedValue([template()]);
  render(<ModeloDespiece />);
  await openModal();

  fireEvent.change(screen.getByLabelText(/nombre original/i), { target: { value: 'Servicio CAD' } });
  fireEvent.change(screen.getByLabelText(/^Nomenclatura$/i), { target: { value: 'CAD' } });
  fireEvent.change(screen.getByLabelText(/geometría asociada/i), { target: { value: 'curve-1' } });
  fireEvent.click(screen.getByRole('button', { name: /agregar/i }));
  expect(screen.getByText('CAD', { exact: true })).toBeInTheDocument();
  expect(screen.getByText(/Geometría: CURVA 1/i)).toBeInTheDocument();

  fireEvent.click(screen.getByRole('button', { name: /editar servicio servicio cad/i }));
  fireEvent.click(screen.getByRole('button', { name: /quitar geometría/i }));
  expect(screen.getByLabelText(/geometría asociada/i)).toHaveValue('');
  fireEvent.click(screen.getByRole('button', { name: /actualizar/i }));
  expect(screen.getByText('CAD', { exact: true })).toBeInTheDocument();
  expect(screen.queryByText(/Geometría: CURVA 1/i)).not.toBeInTheDocument();
  expect(mockSaveGeometryTemplate).not.toHaveBeenCalled();
});

test('deletes only after explicit confirmation and surfaces failed persistence', async () => {
  mockListGeometryTemplates.mockResolvedValue([template()]);
  mockSaveGeometryTemplate.mockRejectedValue(new Error('offline persistence'));
  render(<ModeloDespiece />);
  await openModal();

  fireEvent.click(screen.getByRole('button', { name: /crear plantilla/i }));
  fireEvent.change(screen.getByLabelText(/nombre de la plantilla/i), { target: { value: 'Fallida' } });
  fireEvent.change(screen.getByLabelText(/radio en mm/i), { target: { value: '25' } });
  fireEvent.click(screen.getByRole('button', { name: /guardar nueva plantilla/i }));
  await waitFor(() => expect(screen.getAllByRole('alert').map((alert) => alert.textContent).join(' ')).toMatch(/offline persistence/i));

  fireEvent.click(screen.getByRole('button', { name: /cancelar plantilla/i }));
  fireEvent.click(screen.getByRole('button', { name: /eliminar curva 1/i }));
  expect(mockDeleteGeometryTemplate).not.toHaveBeenCalled();
  fireEvent.click(screen.getByRole('button', { name: /confirmar eliminación de curva 1/i }));
  await waitFor(() => expect(mockDeleteGeometryTemplate).toHaveBeenCalledWith('user-a', 'curve-1'));
});

test('cancel leaves catalog and template persistence untouched', async () => {
  render(<ModeloDespiece />);
  await openModal();

  fireEvent.change(screen.getByLabelText(/nombre original/i), { target: { value: 'No guardar' } });
  fireEvent.change(screen.getByLabelText(/^Nomenclatura$/i), { target: { value: 'NO_SAVE' } });
  fireEvent.click(screen.getByRole('button', { name: /crear plantilla/i }));
  fireEvent.change(screen.getByLabelText(/nombre de la plantilla/i), { target: { value: 'Borrador' } });
  fireEvent.click(screen.getByRole('button', { name: /cancelar plantilla/i }));
  fireEvent.click(screen.getByRole('button', { name: 'Cerrar' }));

  expect(mockSaveGeometryTemplate).not.toHaveBeenCalled();
  expect(mockDeleteGeometryTemplate).not.toHaveBeenCalled();
});

test('ignores stale library loads and clears templates on logout', async () => {
  let resolveA;
  let resolveB;
  mockListGeometryTemplates.mockImplementation((uid) => new Promise((resolve) => {
    if (uid === 'user-a') resolveA = resolve;
    if (uid === 'user-b') resolveB = resolve;
  }));
  const { rerender } = render(<ModeloDespiece />);
  await waitFor(() => expect(mockListGeometryTemplates).toHaveBeenCalledWith('user-a'));

  mockAuthUser = { uid: 'user-b' };
  rerender(<ModeloDespiece />);
  await waitFor(() => expect(mockListGeometryTemplates).toHaveBeenCalledWith('user-b'));
  await act(async () => resolveB([template({ id: 'b-template', name: 'B template', ownerId: 'user-b' })]));
  await act(async () => resolveA([template({ id: 'a-template', name: 'A template' })]));

  await openModal();
  expect(screen.getByRole('button', { name: /editar b template/i })).toBeInTheDocument();
  expect(screen.queryByRole('button', { name: /editar a template/i })).not.toBeInTheDocument();

  mockAuthUser = null;
  rerender(<ModeloDespiece />);
  expect(screen.queryByRole('button', { name: /editar b template/i })).not.toBeInTheDocument();
});

test('does not apply a deferred save after switching from user A to user B', async () => {
  let resolveSave;
  mockSaveGeometryTemplate.mockImplementation((_uid, record) => new Promise((resolve) => {
    resolveSave = () => resolve(record);
  }));
  const { rerender } = render(<ModeloDespiece />);
  await openModal();

  fireEvent.click(screen.getByRole('button', { name: /crear plantilla/i }));
  fireEvent.change(screen.getByLabelText(/nombre de la plantilla/i), { target: { value: 'A privada' } });
  fireEvent.change(screen.getByLabelText(/radio en mm/i), { target: { value: '25' } });
  fireEvent.click(screen.getByRole('button', { name: /guardar nueva plantilla/i }));
  await waitFor(() => expect(mockSaveGeometryTemplate).toHaveBeenCalledWith('user-a', expect.any(Object)));

  mockAuthUser = { uid: 'user-b' };
  rerender(<ModeloDespiece />);
  await waitFor(() => expect(mockListGeometryTemplates).toHaveBeenCalledWith('user-b'));
  await act(async () => resolveSave());

  expect(screen.queryByRole('button', { name: /editar a privada/i })).not.toBeInTheDocument();
  expect(screen.queryByText('A privada')).not.toBeInTheDocument();
});

test('keeps B editor state and pending save when A resolves after an auth switch', async () => {
  let resolveA;
  mockSaveGeometryTemplate.mockImplementation((uid, record) => {
    if (uid === 'user-a') {
      return new Promise((resolve) => {
        resolveA = () => resolve(record);
      });
    }
    return new Promise(() => {});
  });
  const { rerender } = render(<ModeloDespiece />);
  await openModal();

  fireEvent.click(screen.getByRole('button', { name: /crear plantilla/i }));
  fireEvent.change(screen.getByLabelText(/nombre de la plantilla/i), { target: { value: 'A pendiente' } });
  fireEvent.change(screen.getByLabelText(/radio \(mm\)/i), { target: { value: '25' } });
  fireEvent.click(screen.getByRole('button', { name: /guardar nueva plantilla/i }));
  await waitFor(() => expect(mockSaveGeometryTemplate).toHaveBeenCalledWith('user-a', expect.any(Object)));

  mockAuthUser = { uid: 'user-b' };
  rerender(<ModeloDespiece />);
  await waitFor(() => expect(mockListGeometryTemplates).toHaveBeenCalledWith('user-b'));
  await waitFor(() => expect(screen.getByRole('button', { name: /guardar nueva plantilla/i })).not.toBeDisabled());
  fireEvent.change(screen.getByLabelText(/nombre de la plantilla/i), { target: { value: 'B pendiente' } });
  fireEvent.click(screen.getByRole('button', { name: /guardar nueva plantilla/i }));
  await waitFor(() => expect(mockSaveGeometryTemplate).toHaveBeenCalledTimes(2));
  expect(mockSaveGeometryTemplate.mock.calls[1][0]).toBe('user-b');
  expect(screen.getByRole('button', { name: /guardando/i })).toBeDisabled();

  await act(async () => resolveA());

  expect(screen.getByTestId('cad-geometry-template-editor')).toBeInTheDocument();
  expect(screen.getByLabelText(/nombre de la plantilla/i)).toHaveValue('B pendiente');
  expect(screen.getByRole('button', { name: /guardando/i })).toBeDisabled();
  expect(screen.queryByText(/A pendiente/)).not.toBeInTheDocument();
});

test('keeps B editor state and pending save when A rejects after an auth switch', async () => {
  let rejectA;
  mockSaveGeometryTemplate.mockImplementation((uid) => {
    if (uid === 'user-a') {
      return new Promise((_, reject) => {
        rejectA = () => reject(new Error('A failed'));
      });
    }
    return new Promise(() => {});
  });
  const { rerender } = render(<ModeloDespiece />);
  await openModal();

  fireEvent.click(screen.getByRole('button', { name: /crear plantilla/i }));
  fireEvent.change(screen.getByLabelText(/nombre de la plantilla/i), { target: { value: 'A pendiente' } });
  fireEvent.change(screen.getByLabelText(/radio \(mm\)/i), { target: { value: '25' } });
  fireEvent.click(screen.getByRole('button', { name: /guardar nueva plantilla/i }));
  await waitFor(() => expect(mockSaveGeometryTemplate).toHaveBeenCalledWith('user-a', expect.any(Object)));

  mockAuthUser = { uid: 'user-b' };
  rerender(<ModeloDespiece />);
  await waitFor(() => expect(mockListGeometryTemplates).toHaveBeenCalledWith('user-b'));
  await waitFor(() => expect(screen.getByRole('button', { name: /guardar nueva plantilla/i })).not.toBeDisabled());
  fireEvent.change(screen.getByLabelText(/nombre de la plantilla/i), { target: { value: 'B pendiente' } });
  fireEvent.click(screen.getByRole('button', { name: /guardar nueva plantilla/i }));
  await waitFor(() => expect(mockSaveGeometryTemplate).toHaveBeenCalledTimes(2));
  expect(mockSaveGeometryTemplate.mock.calls[1][0]).toBe('user-b');
  expect(screen.getByRole('button', { name: /guardando/i })).toBeDisabled();

  await act(async () => rejectA());

  expect(screen.getByTestId('cad-geometry-template-editor')).toBeInTheDocument();
  expect(screen.getByLabelText(/nombre de la plantilla/i)).toHaveValue('B pendiente');
  expect(screen.getByRole('button', { name: /guardando/i })).toBeDisabled();
  expect(screen.queryByText('A failed')).not.toBeInTheDocument();
});

test('clears the saving state when logout interrupts a deferred save', async () => {
  let resolveSave;
  mockSaveGeometryTemplate.mockImplementation(() => new Promise((resolve) => { resolveSave = resolve; }));
  const { rerender } = render(<ModeloDespiece />);
  await openModal();
  fireEvent.click(screen.getByRole('button', { name: /crear plantilla/i }));
  fireEvent.change(screen.getByLabelText(/nombre de la plantilla/i), { target: { value: 'A pendiente' } });
  fireEvent.change(screen.getByLabelText(/radio en mm/i), { target: { value: '25' } });
  fireEvent.click(screen.getByRole('button', { name: /guardar nueva plantilla/i }));
  await waitFor(() => expect(screen.getByRole('button', { name: /guardando/i })).toBeDisabled());

  mockAuthUser = null;
  rerender(<ModeloDespiece />);
  await waitFor(() => expect(screen.getByRole('button', { name: /guardar nueva plantilla/i })).not.toBeDisabled());
  await act(async () => resolveSave());

  expect(screen.queryByText('A pendiente')).not.toBeInTheDocument();
});
