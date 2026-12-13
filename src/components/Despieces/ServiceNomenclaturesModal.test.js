import React from 'react';
import { fireEvent, render, screen, waitFor } from '@testing-library/react';
import userEvent from '@testing-library/user-event';
import ServiceNomenclaturesModal from './ServiceNomenclaturesModal';

const template = {
  id: 'curve-1',
  schemaVersion: 1,
  templateVersion: 1,
  name: 'CURVA 1',
  kind: 'service-geometry',
  payload: { primitive: 'circle', parameters: { radiusMm: 120 } },
  ownerId: 'user-1'
};

const renderModal = (overrides = {}) => {
  const props = {
    isOpen: true,
    services: [],
    serviceForm: {
      nombre: '',
      nomenclatura: '',
      aliases: '',
      tipoCobro: 'unidad',
      geometryTemplateId: ''
    },
    editingService: null,
    searchTerm: '',
    templates: [],
    templatesLoading: false,
    templatesError: '',
    templatesWarning: '',
    templateActionError: '',
    templateSaving: false,
    onClose: jest.fn(),
    onRetryTemplates: jest.fn(),
    onOpenServiceDictionaryImport: jest.fn(),
    onServiceFormChange: jest.fn(),
    onSubmitService: jest.fn(),
    onCancelServiceEdit: jest.fn(),
    onSearchChange: jest.fn(),
    onToggleServiceActive: jest.fn(),
    onToggleAllServices: jest.fn(),
    onSaveUserServicesAsDefault: jest.fn(),
    onRestoreDefaultServices: jest.fn(),
    onEditService: jest.fn(),
    onRemoveService: jest.fn(),
    onCreateTemplate: jest.fn(),
    onSaveTemplate: jest.fn(),
    onDuplicateTemplate: jest.fn(),
    onDeleteTemplate: jest.fn(),
    ...overrides
  };
  return { ...render(<ServiceNomenclaturesModal {...props} />), props };
};

test('renders an accessible guided stepper with dictionary import and responsive sections', () => {
  renderModal({ templates: [template] });

  expect(screen.getByRole('dialog', { name: /gestión de nomenclaturas/i })).toBeInTheDocument();
  expect(screen.getByRole('dialog', { name: /gestión de nomenclaturas/i })).toHaveAttribute('aria-modal', 'true');
  expect(screen.getByRole('heading', { name: /identidad del servicio/i })).toBeInTheDocument();
  expect(screen.getByRole('heading', { name: /asociación de geometría/i })).toBeInTheDocument();
  expect(screen.getByRole('heading', { name: /biblioteca de plantillas/i })).toBeInTheDocument();
  expect(screen.getByRole('button', { name: /importar diccionario json/i })).toBeInTheDocument();
  expect(screen.getByLabelText(/nombre original/i)).toBeInTheDocument();
  expect(screen.getByLabelText(/^Nomenclatura$/i)).toBeInTheDocument();
  expect(screen.getByRole('button', { name: /editar curva 1/i })).toBeInTheDocument();
});

test('moves focus into the dialog, traps Tab in both directions, and restores focus on close', () => {
  const opener = document.createElement('button');
  opener.type = 'button';
  opener.textContent = 'Abrir nomenclaturas';
  document.body.appendChild(opener);
  opener.focus();

  const { rerender, props } = renderModal({ isOpen: false });
  rerender(<ServiceNomenclaturesModal {...props} isOpen />);

  const dialog = screen.getByRole('dialog', { name: /gestión de nomenclaturas/i });
  const focusableElements = dialog.querySelectorAll('a[href], button, input, select');
  const firstFocusable = focusableElements[0];
  const lastFocusable = focusableElements[focusableElements.length - 1];

  expect(dialog).toHaveFocus();

  lastFocusable.focus();
  fireEvent.keyDown(document, { key: 'Tab' });
  expect(firstFocusable).toHaveFocus();

  firstFocusable.focus();
  fireEvent.keyDown(document, { key: 'Tab', shiftKey: true });
  expect(lastFocusable).toHaveFocus();

  rerender(<ServiceNomenclaturesModal {...props} isOpen={false} />);
  expect(opener).toHaveFocus();
  opener.remove();
});

test('closes once on Escape even when focus is outside the dialog and restores focus on unmount', () => {
  const opener = document.createElement('button');
  opener.type = 'button';
  opener.textContent = 'Abrir nomenclaturas';
  document.body.appendChild(opener);
  opener.focus();

  const onClose = jest.fn();
  const { unmount } = renderModal({ onClose });
  const outsideControl = document.createElement('button');
  outsideControl.type = 'button';
  outsideControl.textContent = 'Control externo';
  document.body.appendChild(outsideControl);
  outsideControl.focus();

  fireEvent.keyDown(document, { key: 'Escape' });
  expect(onClose).toHaveBeenCalledTimes(1);

  unmount();
  fireEvent.keyDown(document, { key: 'Escape' });
  expect(onClose).toHaveBeenCalledTimes(1);
  expect(opener).toHaveFocus();
  outsideControl.remove();
  opener.remove();
});

test('submits service identity through its form and preserves edit cancellation', () => {
  const onSubmitService = jest.fn();
  const onCancelServiceEdit = jest.fn();
  renderModal({ editingService: 'CAL', onSubmitService, onCancelServiceEdit });

  const serviceForm = screen.getByLabelText(/nombre original/i).closest('form');
  expect(serviceForm).toBeInTheDocument();
  expect(screen.getByRole('button', { name: /actualizar/i })).toHaveAttribute('type', 'submit');
  expect(screen.getByRole('button', { name: /cancelar$/i })).toHaveAttribute('type', 'button');

  userEvent.type(screen.getByLabelText(/nombre original/i), '{enter}');
  expect(onSubmitService).toHaveBeenCalledTimes(1);

  fireEvent.click(screen.getByRole('button', { name: /cancelar$/i }));
  expect(onCancelServiceEdit).toHaveBeenCalledTimes(1);
});

test('creates a service geometry from primitive and exact physical parameter without JSON', () => {
  const onCreateTemplate = jest.fn();
  renderModal({ onCreateTemplate });

  fireEvent.click(screen.getByRole('button', { name: /crear plantilla/i }));
  fireEvent.change(screen.getByLabelText(/nombre de la plantilla/i), { target: { value: 'CURVA 2' } });
  fireEvent.change(screen.getByLabelText(/primitiva/i), { target: { value: 'rounded-corners' } });
  fireEvent.change(screen.getByLabelText(/radio en mm/i), { target: { value: '180' } });
  fireEvent.click(screen.getByRole('button', { name: /guardar nueva plantilla/i }));

  expect(onCreateTemplate).toHaveBeenCalledWith({
    name: 'CURVA 2',
    primitive: 'rounded-corners',
    parameterKey: 'radiusMm',
    parameterValue: 180
  });
});

test('supports edit, duplicate, select, clear, and confirmed delete actions', () => {
  const onSaveTemplate = jest.fn();
  const onDuplicateTemplate = jest.fn();
  const onDeleteTemplate = jest.fn();
  const onServiceFormChange = jest.fn();
  renderModal({
    templates: [template],
    serviceForm: {
      nombre: '',
      nomenclatura: '',
      aliases: '',
      tipoCobro: 'unidad',
      geometryTemplateId: 'curve-1'
    },
    onSaveTemplate,
    onDuplicateTemplate,
    onDeleteTemplate,
    onServiceFormChange
  });

  fireEvent.click(screen.getByRole('button', { name: /editar curva 1/i }));
  fireEvent.change(screen.getByLabelText(/nombre de la plantilla/i), { target: { value: 'CURVA 1 EDITADA' } });
  fireEvent.change(screen.getByLabelText(/radio en mm/i), { target: { value: '140' } });
  fireEvent.click(screen.getByRole('button', { name: /guardar cambios de plantilla/i }));
  expect(onSaveTemplate).toHaveBeenCalledWith(template, {
    name: 'CURVA 1 EDITADA',
    primitive: 'circle',
    parameterKey: 'radiusMm',
    parameterValue: 140
  });

  fireEvent.click(screen.getByRole('button', { name: /duplicar curva 1/i }));
  expect(onDuplicateTemplate).toHaveBeenCalledWith(template);

  fireEvent.click(screen.getByRole('button', { name: /quitar geometría/i }));
  expect(onServiceFormChange).toHaveBeenCalledWith('geometryTemplateId', '');

  fireEvent.click(screen.getByRole('button', { name: /eliminar curva 1/i }));
  expect(screen.getByText(/confirma la eliminación/i)).toBeInTheDocument();
  fireEvent.click(screen.getByRole('button', { name: /confirmar eliminación de curva 1/i }));
  expect(onDeleteTemplate).toHaveBeenCalledWith('curve-1');
});

test('surfaces loading, catalog warning, empty, and persistence failure states', () => {
  const { rerender, props } = renderModal({ templatesLoading: true });
  expect(screen.getByText(/cargando plantillas/i)).toBeInTheDocument();

  rerender(<ServiceNomenclaturesModal {...props} templatesLoading={false} templatesError="No se pudo cargar" />);
  expect(screen.getByRole('alert')).toHaveTextContent('No se pudo cargar');

  rerender(<ServiceNomenclaturesModal {...props} templatesLoading={false} templatesError="" templatesWarning="1 registro inválido" templateActionError="No se pudo guardar" />);
  expect(screen.getByText(/no hay plantillas privadas/i)).toBeInTheDocument();
  expect(screen.getByText(/1 registro inválido/i)).toBeInTheDocument();
  expect(screen.getByRole('alert')).toHaveTextContent('No se pudo guardar');
});

test('surfaces an actionable error instead of silently ignoring a missing template retry callback', () => {
  renderModal({ templatesError: 'No se pudo cargar', onRetryTemplates: undefined });

  expect(screen.queryByRole('button', { name: /reintentar carga de plantillas/i })).not.toBeInTheDocument();
  expect(screen.getAllByRole('alert').map((alert) => alert.textContent).join(' ')).toMatch(/reintento de carga.*no está disponible/i);
});

test('keeps the create draft and reports a missing create callback', async () => {
  renderModal({ onCreateTemplate: undefined });

  fireEvent.click(screen.getByRole('button', { name: /crear plantilla/i }));
  fireEvent.change(screen.getByLabelText(/nombre de la plantilla/i), { target: { value: 'Borrador sin callback' } });
  fireEvent.change(screen.getByLabelText(/radio en mm/i), { target: { value: '20' } });
  fireEvent.click(screen.getByRole('button', { name: /guardar nueva plantilla/i }));

  await waitFor(() => expect(screen.getByRole('alert')).toHaveTextContent(/operación de creación no está disponible/i));
  expect(screen.getByLabelText(/nombre de la plantilla/i)).toHaveValue('Borrador sin callback');
});

test('keeps the edit draft and reports a missing edit callback', async () => {
  renderModal({ templates: [template], onSaveTemplate: undefined });

  fireEvent.click(screen.getByRole('button', { name: /editar curva 1/i }));
  fireEvent.change(screen.getByLabelText(/nombre de la plantilla/i), { target: { value: 'Edición sin callback' } });
  fireEvent.click(screen.getByRole('button', { name: /guardar cambios de plantilla/i }));

  await waitFor(() => expect(screen.getByRole('alert')).toHaveTextContent(/operación de edición no está disponible/i));
  expect(screen.getByLabelText(/nombre de la plantilla/i)).toHaveValue('Edición sin callback');
});

test('keeps delete confirmation and reports missing or failed delete mutations', async () => {
  const { rerender, props } = renderModal({ templates: [template], onDeleteTemplate: undefined });
  fireEvent.click(screen.getByRole('button', { name: /eliminar curva 1/i }));
  fireEvent.click(screen.getByRole('button', { name: /confirmar eliminación de curva 1/i }));

  await waitFor(() => expect(screen.getByRole('alert')).toHaveTextContent(/operación de eliminación no está disponible/i));
  expect(screen.getByRole('group', { name: /confirmación de eliminación de curva 1/i })).toBeInTheDocument();

  const onDeleteTemplate = jest.fn().mockRejectedValue(new Error('delete failed'));
  rerender(<ServiceNomenclaturesModal {...props} onDeleteTemplate={onDeleteTemplate} />);
  fireEvent.click(screen.getByRole('button', { name: /confirmar eliminación de curva 1/i }));
  await waitFor(() => expect(screen.getByRole('alert')).toHaveTextContent('delete failed'));
  expect(screen.getByRole('group', { name: /confirmación de eliminación de curva 1/i })).toBeInTheDocument();
});

test('uses service codes for code-only toggle and delete actions', () => {
  const onToggleServiceActive = jest.fn();
  const onRemoveService = jest.fn();
  renderModal({
    services: [{ code: 'CODE_ONLY', name: 'Servicio sólo código' }],
    onToggleServiceActive,
    onRemoveService
  });

  fireEvent.click(screen.getByRole('checkbox', { name: /activo/i }));
  fireEvent.click(screen.getByRole('button', { name: /eliminar servicio servicio sólo código/i }));
  expect(onToggleServiceActive).toHaveBeenCalledWith('CODE_ONLY');
  expect(onRemoveService).toHaveBeenCalledWith('CODE_ONLY');
});

test('does not offer hide-all for an empty catalog', () => {
  renderModal();

  expect(screen.queryByRole('button', { name: /ocultar todos/i })).not.toBeInTheDocument();
  expect(screen.getByRole('button', { name: /sin servicios/i })).toBeDisabled();
});
