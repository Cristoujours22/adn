import fs from 'fs'; import path from 'path'; import React from 'react'; import { fireEvent, render, screen } from '@testing-library/react'; import PieceContourEditor from './PieceContourEditor';
const makeContour = (overrides = {}) => ({
  id: 'piece-contour-1',
  schemaVersion: 1,
  templateVersion: 4,
  name: 'Pieza L existente',
  kind: 'piece-contour',
  ownerId: 'user-1',
  payload: {
    closed: true,
    points: [
      { id: 'p-1', xRatio: 0, yRatio: 0 },
      { id: 'p-2', xRatio: 1, yRatio: 0 },
      { id: 'p-3', xRatio: 1, yRatio: 0.75 },
      { id: 'p-4', xRatio: 0.75, yRatio: 0.75 },
      { id: 'p-5', xRatio: 0.75, yRatio: 1 },
      { id: 'p-6', xRatio: 0, yRatio: 1 }
    ],
    segments: [
      { id: 's-1', startPointId: 'p-1', endPointId: 'p-2', kind: 'line' },
      { id: 's-2', startPointId: 'p-2', endPointId: 'p-3', kind: 'line' },
      { id: 's-3', startPointId: 'p-3', endPointId: 'p-4', kind: 'line' },
      { id: 's-4', startPointId: 'p-4', endPointId: 'p-5', kind: 'line' },
      { id: 's-5', startPointId: 'p-5', endPointId: 'p-6', kind: 'line' },
      { id: 's-6', startPointId: 'p-6', endPointId: 'p-1', kind: 'line' }
    ]
  },
  ...overrides
});
const renderEditor = (props = {}) => render(<PieceContourEditor lengthMm={1200} widthMm={800} onCancel={jest.fn()} onSave={jest.fn()} {...props} />);
const save = () => fireEvent.click(screen.getByRole('button', { name: /guardar contorno/i }));
describe('PieceContourEditor', () => {
  test('saves a closed canonical rectangle without mutating inputs', () => {
    const onSave = jest.fn();
    const onCancel = jest.fn();
    const initial = { lengthMm: 1200, widthMm: 800 };
    const snapshot = JSON.stringify(initial);
    renderEditor({ ...initial, onSave, onCancel });
    expect(screen.getByRole('heading', { name: /editor de contorno de pieza/i })).toBeInTheDocument();
    expect(screen.getByLabelText(/largo de la pieza/i)).toHaveValue(1200);
    expect(screen.getByLabelText(/ancho de la pieza/i)).toHaveValue(800);
    expect(screen.getByLabelText(/forma de la pieza/i)).toHaveValue('rectangle');
    expect(screen.getByRole('img', { name: /vista previa.*contorno/i })).toBeInTheDocument();
    save();
    expect(onSave).toHaveBeenCalledWith(expect.objectContaining({
      id: expect.any(String),
      schemaVersion: 1,
      templateVersion: 1,
      kind: 'piece-contour',
      payload: expect.objectContaining({ closed: true, points: expect.any(Array), segments: expect.any(Array) })
    }));
    const saved = onSave.mock.calls[0][0];
    expect(saved.payload.points).toHaveLength(4);
    expect(saved.payload.segments).toHaveLength(4);
    expect(saved.payload.points.map(({ xRatio, yRatio }) => [xRatio, yRatio])).toEqual([[0, 0], [1, 0], [1, 1], [0, 1]]);
    expect(saved.payload.segments[3]).toMatchObject({ startPointId: 'p-4', endPointId: 'p-1' });
    expect(JSON.stringify(initial)).toBe(snapshot);
  });
  test('creates a real six-point L with asymmetric physical-to-normalized ratios and a changed preview path', () => {
    const onSave = jest.fn();
    renderEditor({ onSave });
    fireEvent.change(screen.getByLabelText(/forma de la pieza/i), { target: { value: 'l-shape' } });
    fireEvent.change(screen.getByLabelText(/largo de la pieza/i), { target: { value: '1300' } });
    fireEvent.change(screen.getByLabelText(/ancho de la pieza/i), { target: { value: '1000' } });
    const beforeNotchPath = screen.getByTestId('geometry-template-contour').getAttribute('d');
    fireEvent.change(screen.getByRole('spinbutton', { name: /ancho del recorte/i }), { target: { value: '287.25' } });
    fireEvent.change(screen.getByRole('spinbutton', { name: /profundidad del recorte/i }), { target: { value: '138.5' } });
    expect(screen.getByRole('img', { name: /vista previa.*contorno/i })).toBeInTheDocument();
    expect(screen.getByTestId('geometry-template-contour')).toHaveAttribute('data-closed', 'true');
    expect(screen.queryByTestId('geometry-template-handle-hit-p-1')).not.toBeInTheDocument();
    const afterNotchPath = screen.getByTestId('geometry-template-contour').getAttribute('d');
    expect(afterNotchPath).not.toBe(beforeNotchPath);
    expect(afterNotchPath).toBe('M 0 0.000046 L 520 0.000046 L 520 344.599967 L 405.09976 344.599967 L 405.09976 399.999954 L 0 399.999954 Z');
    save();
    const saved = onSave.mock.calls[0][0];
    expect(saved.payload.points).toHaveLength(6);
    expect(saved.payload.points.map(({ xRatio, yRatio }) => [xRatio, yRatio])).toEqual([
      [0, 0], [1, 0], [1, 0.8615], [0.779038, 0.8615], [0.779038, 1], [0, 1]
    ]);
    expect(saved.payload.segments.map(({ startPointId, endPointId }) => [startPointId, endPointId])).toEqual([
      ['p-1', 'p-2'], ['p-2', 'p-3'], ['p-3', 'p-4'], ['p-4', 'p-5'], ['p-5', 'p-6'], ['p-6', 'p-1']
    ]);
  });
  test('rejects dimension and notch boundary values visibly before save', () => {
    const onSave = jest.fn();
    renderEditor({ onSave });
    fireEvent.change(screen.getByLabelText(/forma de la pieza/i), { target: { value: 'l-shape' } });
    fireEvent.change(screen.getByLabelText(/largo de la pieza/i), { target: { value: '0' } });
    fireEvent.change(screen.getByRole('spinbutton', { name: /ancho del recorte/i }), { target: { value: '1200' } });
    save();
    expect(onSave).not.toHaveBeenCalled();
    expect(screen.getByRole('alert')).toHaveTextContent(/largo|mayor|recorte/i);
    expect(screen.getByRole('button', { name: /guardar contorno/i })).toBeDisabled();
  });
  test('updates the rendered closed path when dimensions or notch controls change', () => {
    renderEditor();
    fireEvent.change(screen.getByLabelText(/forma de la pieza/i), { target: { value: 'l-shape' } });
    const before = screen.getByTestId('geometry-template-contour').getAttribute('d');
    fireEvent.change(screen.getByLabelText(/largo de la pieza/i), { target: { value: '2400' } });
    fireEvent.change(screen.getByRole('spinbutton', { name: /ancho del recorte/i }), { target: { value: '450' } });
    expect(screen.getByTestId('geometry-template-contour')).not.toHaveAttribute('d', before);
  });
  test('preserves edit identity/version metadata and excludes UI-only state', () => {
    const onSave = jest.fn();
    const initial = makeContour();
    renderEditor({ initialContour: initial, onSave });
    fireEvent.change(screen.getByRole('spinbutton', { name: /profundidad del recorte/i }), { target: { value: '160' } });
    save();
    expect(onSave).toHaveBeenCalledWith(expect.objectContaining({
      id: 'piece-contour-1', schemaVersion: 1, templateVersion: 4, ownerId: 'user-1', name: 'Pieza L existente'
    }));
    expect(onSave.mock.calls[0][0]).not.toHaveProperty('shape');
    expect(onSave.mock.calls[0][0].payload).not.toHaveProperty('notchWidthMm');
    expect(JSON.stringify(initial)).toContain('0.75');
  });
  test('saves without submitting an ancestor project form', () => {
    const onSave = jest.fn();
    const onProjectSubmit = jest.fn((event) => event.preventDefault());

    render(
      <form aria-label="Proyecto" onSubmit={onProjectSubmit}>
        <PieceContourEditor lengthMm={1200} widthMm={800} onSave={onSave} />
      </form>
    );

    save();

    expect(onSave).toHaveBeenCalledTimes(1);
    expect(onProjectSubmit).not.toHaveBeenCalled();
  });
  test('prevents cancelable native Enter on numeric and select controls without saving', () => {
    const onSave = jest.fn();
    renderEditor({ onSave });
    const dispatchEnter = (element) => {
      const event = new KeyboardEvent('keydown', { bubbles: true, cancelable: true, key: 'Enter' });
      element.dispatchEvent(event);
      return event;
    };
    expect(dispatchEnter(screen.getByLabelText(/forma de la pieza/i)).defaultPrevented).toBe(true);
    expect(dispatchEnter(screen.getByLabelText(/largo de la pieza/i)).defaultPrevented).toBe(true);
    expect(onSave).not.toHaveBeenCalled();
  });
  test('cancels without saving or mutating the initial contour', () => {
    const onSave = jest.fn();
    const onCancel = jest.fn();
    const initial = makeContour();
    renderEditor({ initialContour: initial, onSave, onCancel });
    fireEvent.change(screen.getByLabelText(/forma de la pieza/i), { target: { value: 'l-shape' } });
    fireEvent.click(screen.getByRole('button', { name: /aumentar medida horizontal/i }));
    fireEvent.click(screen.getByRole('button', { name: /cancelar/i }));
    expect(onCancel).toHaveBeenCalledTimes(1);
    expect(onSave).not.toHaveBeenCalled();
    expect(JSON.stringify(initial)).toBe(JSON.stringify(makeContour()));
  });
  test.each([
    ['physicalLengthMm', { lengthMm: undefined, widthMm: 1000, physicalLengthMm: 1300 }],
    ['pieceLengthMm', { lengthMm: undefined, widthMm: 1000, pieceLengthMm: 1300 }],
    ['longMm', { lengthMm: undefined, widthMm: 1000, longMm: 1300 }],
    ['physicalWidthMm', { lengthMm: 1300, widthMm: undefined, physicalWidthMm: 1000 }],
    ['physicalHeightMm', { lengthMm: 1300, widthMm: undefined, physicalHeightMm: 1000 }],
    ['pieceWidthMm', { lengthMm: 1300, widthMm: undefined, pieceWidthMm: 1000 }],
    ['heightMm', { lengthMm: 1300, widthMm: undefined, heightMm: 1000 }]
  ])('resolves %s on its physical axis in the preview and canonical ratios', (_alias, props) => {
    const onSave = jest.fn();
    renderEditor({ ...props, onSave });
    fireEvent.change(screen.getByLabelText(/forma de la pieza/i), { target: { value: 'l-shape' } });
    fireEvent.change(screen.getByRole('spinbutton', { name: /ancho del recorte/i }), { target: { value: '287.25' } });
    fireEvent.change(screen.getByRole('spinbutton', { name: /profundidad del recorte/i }), { target: { value: '138.5' } });
    expect(screen.getByLabelText(/largo de la pieza/i)).toHaveValue(1300);
    expect(screen.getByLabelText(/ancho de la pieza/i)).toHaveValue(1000);
    expect(screen.getByTestId('geometry-template-contour')).toHaveAttribute('d', 'M 0 0.000046 L 520 0.000046 L 520 344.599967 L 405.09976 344.599967 L 405.09976 399.999954 L 0 399.999954 Z');
    save();
    expect(onSave.mock.calls[0][0].payload.points.map(({ xRatio, yRatio }) => [xRatio, yRatio])).toEqual([
      [0, 0], [1, 0], [1, 0.8615], [0.779038, 0.8615], [0.779038, 1], [0, 1]
    ]);
  });
  test('keeps canonical lengthMm and widthMm authoritative over aliases', () => {
    renderEditor({ lengthMm: 1300, widthMm: 1000, physicalLengthMm: 900, physicalWidthMm: 600 });
    expect(screen.getByLabelText(/largo de la pieza/i)).toHaveValue(1300);
    expect(screen.getByLabelText(/ancho de la pieza/i)).toHaveValue(1000);
  });
  test('keeps physicalWidthMm and heightMm on the width axis instead of treating them as a positional pair', () => {
    renderEditor({ lengthMm: undefined, widthMm: undefined, physicalWidthMm: 1300, heightMm: 1000 });
    expect(screen.getByLabelText(/largo de la pieza/i)).toHaveValue(1000);
    expect(screen.getByLabelText(/ancho de la pieza/i)).toHaveValue(1300);
  });
  test('keeps input and action controls touch-sized and focus-visible in the CSS module', () => {
    const cssSource = fs.readFileSync(path.resolve(__dirname, 'PieceContourEditor.module.css'), 'utf8');
    expect(cssSource).toMatch(/\.field input,\s*\.field select,\s*\.stepper button,\s*\.cornerChoices button\s*\{[^}]*min-height:\s*44px;/s);
    expect(cssSource).toMatch(/\.actions button\s*\{[^}]*min-height:\s*44px;/s);
    expect(cssSource).toMatch(/\.field input:focus-visible[^}]*\.field select:focus-visible/s);
    expect(cssSource).toMatch(/\.actions button:focus-visible/);
  });
});
