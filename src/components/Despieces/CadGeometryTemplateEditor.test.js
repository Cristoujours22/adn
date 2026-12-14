import React from 'react';
import { fireEvent, render, screen } from '@testing-library/react';
import CadGeometryTemplateEditor from './CadGeometryTemplateEditor';

const makeTemplate = (overrides = {}) => ({
  id: 'template-circle-1',
  schemaVersion: 1,
  templateVersion: 3,
  name: 'Curva existente',
  kind: 'service-geometry',
  ownerId: 'user-1',
  payload: {
    primitive: 'circle',
    parameters: { radiusMm: 120 }
  },
  ...overrides
});

const renderEditor = (initialTemplate = makeTemplate(), props = {}) => render(
  <CadGeometryTemplateEditor
    initialTemplate={initialTemplate}
    onCancel={jest.fn()}
    onSave={jest.fn()}
    {...props}
  />
);

test('creates and edits a canonical circle without mutating the initial template', () => {
  const initialTemplate = makeTemplate();
  const snapshot = JSON.stringify(initialTemplate);
  const onSave = jest.fn();
  renderEditor(initialTemplate, { onSave });

  expect(screen.getByRole('heading', { name: /editor guiado de plantilla/i })).toBeInTheDocument();
  expect(screen.getByLabelText(/nombre de la plantilla/i)).toHaveValue('Curva existente');
  expect(screen.getByLabelText(/tipo de geometría/i)).toHaveValue('circle');
  expect(screen.getByLabelText(/radio \(mm\)/i)).toHaveValue(120);
  expect(screen.getByRole('img', { name: /vista previa.*curva existente/i })).toBeInTheDocument();
  const circle = screen.getByTestId('geometry-template-service-circle');
  const initialRadius = circle.getAttribute('r');

  fireEvent.change(screen.getByLabelText(/nombre de la plantilla/i), { target: { value: 'Curva editada' } });
  fireEvent.change(screen.getByLabelText(/radio \(mm\)/i), { target: { value: '140' } });
  expect(screen.getByTestId('geometry-template-service-circle')).not.toHaveAttribute('r', initialRadius);
  fireEvent.click(screen.getByRole('button', { name: /guardar plantilla/i }));

  expect(onSave).toHaveBeenCalledWith({
    id: 'template-circle-1',
    schemaVersion: 1,
    templateVersion: 3,
    name: 'Curva editada',
    kind: 'service-geometry',
    ownerId: 'user-1',
    payload: { primitive: 'circle', parameters: { radiusMm: 140 } }
  });
  expect(onSave.mock.calls[0][0]).not.toBe(initialTemplate);
  expect(JSON.stringify(initialTemplate)).toBe(snapshot);
});

test('supports circle diameter semantics and all supported service types', () => {
  const onSave = jest.fn();
  renderEditor(makeTemplate(), { onSave });

  fireEvent.change(screen.getByLabelText(/semántica del círculo/i), { target: { value: 'diameterMm' } });
  expect(screen.getByLabelText(/diámetro \(mm\)/i)).toBeInTheDocument();
  fireEvent.change(screen.getByLabelText(/diámetro \(mm\)/i), { target: { value: '300' } });
  fireEvent.click(screen.getByRole('button', { name: /guardar plantilla/i }));
  expect(onSave).toHaveBeenLastCalledWith(expect.objectContaining({
    payload: { primitive: 'circle', parameters: { diameterMm: 300 } }
  }));

  fireEvent.change(screen.getByLabelText(/tipo de geometría/i), { target: { value: 'rounded-corners' } });
  expect(screen.getByLabelText(/radio \(mm\)/i)).toHaveValue(null);
  expect(screen.queryByLabelText(/diámetro \(mm\)/i)).not.toBeInTheDocument();
  expect(screen.getByTestId('geometry-template-service-rounded-corners')).toBeInTheDocument();
  fireEvent.change(screen.getByLabelText(/radio \(mm\)/i), { target: { value: '80' } });
  fireEvent.click(screen.getByRole('button', { name: /guardar plantilla/i }));
  expect(onSave).toHaveBeenLastCalledWith(expect.objectContaining({
    payload: { primitive: 'rounded-corners', parameters: { radiusMm: 80 } }
  }));

  fireEvent.change(screen.getByLabelText(/tipo de geometría/i), { target: { value: 'chamfer' } });
  expect(screen.getByLabelText(/tamaño \(mm\)/i)).toHaveValue(null);
  expect(screen.queryByLabelText(/radio \(mm\)/i)).not.toBeInTheDocument();
  expect(screen.getByTestId('geometry-template-service-chamfer')).toBeInTheDocument();
  fireEvent.change(screen.getByLabelText(/tamaño \(mm\)/i), { target: { value: '35' } });
  fireEvent.click(screen.getByRole('button', { name: /guardar plantilla/i }));
  expect(onSave).toHaveBeenLastCalledWith(expect.objectContaining({
    payload: { primitive: 'chamfer', parameters: { sizeMm: 35 } }
  }));
});

test.each([
  ['rounded-corners', /radio \(mm\)/i, 'radiusMm', 80],
  ['chamfer', /tamaño \(mm\)/i, 'sizeMm', 35]
])('saves %s drafts with canonical fields and applies the treatment to every corner', (primitive, parameterLabel, parameterKey, value) => {
  const onSave = jest.fn();
  renderEditor(makeTemplate({ payload: { primitive, parameters: { [parameterKey]: 60 } } }), { onSave });

  expect(screen.queryByRole('checkbox')).not.toBeInTheDocument();
  expect(screen.getByTestId('cad-geometry-template-preview')).not.toHaveAttribute('data-selected-corners');
  expect(screen.getByRole('status', { name: /se aplica a las cuatro esquinas/i })).toBeInTheDocument();
  fireEvent.change(screen.getByLabelText(parameterLabel), { target: { value: String(value) } });
  fireEvent.click(screen.getByRole('button', { name: /guardar plantilla/i }));

  expect(onSave).toHaveBeenCalledWith({
    id: 'template-circle-1',
    schemaVersion: 1,
    templateVersion: 3,
    name: 'Curva existente',
    kind: 'service-geometry',
    ownerId: 'user-1',
    payload: { primitive, parameters: { [parameterKey]: value } }
  });
  expect(onSave.mock.calls[0][0]).not.toHaveProperty('selectedCorners');
});

test('shows create state without an initial value and edit state for every supported initial alias', () => {
  render(
    <CadGeometryTemplateEditor
      onCancel={jest.fn()}
      onSave={jest.fn()}
    />
  );
  expect(screen.getByText('Nueva')).toBeInTheDocument();
});

test.each(['initialTemplate', 'initialDraft', 'value', 'template', 'initialCanonicalDraft'])(
  'shows edit state when the initial value is supplied through %s', (alias) => {
    render(
      <CadGeometryTemplateEditor
        {...{ [alias]: makeTemplate() }}
        onCancel={jest.fn()}
        onSave={jest.fn()}
      />
    );
    expect(screen.getByText('Edición')).toBeInTheDocument();
  }
);

test('shows validation summary and rejects invalid drafts before saving', () => {
  const onSave = jest.fn();
  renderEditor(makeTemplate({ name: '', payload: { primitive: 'circle', parameters: { radiusMm: 0 } } }), { onSave });

  const saveButton = screen.getByRole('button', { name: /guardar plantilla/i });
  expect(saveButton).toBeDisabled();
  expect(screen.getByRole('alert')).toHaveTextContent(/nombre|radio/i);
  fireEvent.click(saveButton);
  expect(onSave).not.toHaveBeenCalled();

  fireEvent.change(screen.getByLabelText(/nombre de la plantilla/i), { target: { value: 'Válida' } });
  fireEvent.change(screen.getByLabelText(/radio \(mm\)/i), { target: { value: '25' } });
  expect(saveButton).toBeEnabled();
});

test('does not submit on Enter in an intermediate control and cancellation never saves', () => {
  const onSave = jest.fn();
  const onCancel = jest.fn();
  const initialTemplate = makeTemplate();
  renderEditor(initialTemplate, { onSave, onCancel });

  const name = screen.getByLabelText(/nombre de la plantilla/i);
  fireEvent.keyDown(name, { key: 'Enter' });
  fireEvent.keyDown(screen.getByLabelText(/radio \(mm\)/i), { key: 'Enter' });
  expect(onSave).not.toHaveBeenCalled();

  fireEvent.click(screen.getByRole('button', { name: /cancelar/i }));
  expect(onCancel).toHaveBeenCalledTimes(1);
  expect(onSave).not.toHaveBeenCalled();
  expect(initialTemplate).toEqual(makeTemplate());
});
