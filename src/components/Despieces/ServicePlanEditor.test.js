import React from 'react';
import { fireEvent, render, screen, within } from '@testing-library/react';
import ServicePlanEditor from './ServicePlanEditor';

const contourSnapshot = {
  id: 'piece-l-contour',
  schemaVersion: 1,
  templateVersion: 2,
  name: 'Contorno L histórico',
  kind: 'piece-contour',
  payload: {
    closed: true,
    points: [
      { id: 'p-1', xRatio: 0, yRatio: 0 },
      { id: 'p-2', xRatio: 1, yRatio: 0 },
      { id: 'p-3', xRatio: 1, yRatio: 0.5 },
      { id: 'p-4', xRatio: 0.5, yRatio: 0.5 },
      { id: 'p-5', xRatio: 0.5, yRatio: 1 },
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
  }
};

const invalidContourSnapshot = {
  ...contourSnapshot,
  payload: {
    ...contourSnapshot.payload,
    segments: []
  }
};

const plan = {
  version: 1,
  rowId: 'row_7',
  piece: {
    quantity: 4,
    lengthMm: 600,
    widthMm: 600,
    edges: { l1: '1', l2: '1', a1: '1', a2: '1' }
  },
  groups: [
    {
      id: 'group-1',
      unitIndexes: [1, 2, 3, 4],
      operations: [
        {
          id: 'operation-1',
          serviceId: 'GEN_CURVE',
          detectedQuantity: 1,
          geometryId: null,
          parameters: {},
          planProfile: {
            scope: 'outer-contour',
            mode: 'selectable',
            geometries: [
              {
                id: 'rounded-corners',
                label: 'Esquinas redondeadas',
                primitive: 'rounded-corners',
                parameters: [
                  { id: 'radius', label: 'Radio', kind: 'radius', unit: 'mm', required: true }
                ]
              },
              {
                id: 'full-circle',
                label: 'Círculo completo',
                primitive: 'circle',
                parameters: []
              }
            ]
          }
        }
      ]
    }
  ]
};

describe('ServicePlanEditor', () => {
  test('renders a contextual CAD drawer and applies declarative geometry values', () => {
    const onApply = jest.fn();
    render(
      <ServicePlanEditor
        isOpen
        plan={plan}
        row={{ detalle: 'Divisor curva' }}
        onApply={onApply}
        onClose={jest.fn()}
      />
    );

    expect(screen.getByRole('dialog', { name: /plano de servicios/i })).toBeInTheDocument();
    expect(screen.getByText(/600 × 600 mm/i)).toBeInTheDocument();

    fireEvent.change(screen.getByRole('combobox', { name: 'Geometría' }), { target: { value: 'rounded-corners' } });
    fireEvent.change(screen.getByLabelText('Radio (mm)'), { target: { value: '80' } });
    fireEvent.click(screen.getByRole('button', { name: /aplicar plano/i }));

    expect(onApply).toHaveBeenCalledWith(expect.objectContaining({
      groups: [expect.objectContaining({
        operations: [expect.objectContaining({
          geometryId: 'rounded-corners',
          parameters: { radius: 80 }
        })]
      })]
    }));
  });

  test('opens and saves a legacy plan without a piece through an immutable piece object', () => {
    const legacyPlan = JSON.parse(JSON.stringify(plan));
    delete legacyPlan.piece;
    const onApply = jest.fn();
    render(
      <ServicePlanEditor
        isOpen
        plan={legacyPlan}
        row={{ detalle: 'Divisor curva' }}
        onApply={onApply}
        onClose={jest.fn()}
      />
    );

    expect(screen.getByText(/1000 × 700 mm/i)).toBeInTheDocument();
    fireEvent.change(screen.getByRole('combobox', { name: 'Geometría' }), { target: { value: 'full-circle' } });
    fireEvent.click(screen.getByRole('button', { name: /crear contorno de pieza/i }));
    const contourEditor = screen.getByTestId('piece-contour-editor');
    expect(within(contourEditor).getByLabelText(/largo de la pieza/i)).toHaveValue(1000);
    expect(within(contourEditor).getByLabelText(/ancho de la pieza/i)).toHaveValue(700);
    fireEvent.click(within(contourEditor).getByRole('button', { name: /guardar contorno/i }));
    fireEvent.click(screen.getByRole('button', { name: /aplicar plano/i }));

    const appliedPlan = onApply.mock.calls[0][0];
    expect(appliedPlan).not.toBe(legacyPlan);
    expect(appliedPlan.piece).toEqual(expect.objectContaining({
      lengthMm: 1000,
      widthMm: 700,
      contourSnapshot: expect.objectContaining({ kind: 'piece-contour' })
    }));
    expect(legacyPlan).not.toHaveProperty('piece');
  });

  test('opens and cancels contour editing for a legacy plan without a piece', () => {
    const legacyPlan = JSON.parse(JSON.stringify(plan));
    delete legacyPlan.piece;
    const onApply = jest.fn();
    render(
      <ServicePlanEditor
        isOpen
        plan={legacyPlan}
        row={{ detalle: 'Divisor curva' }}
        onApply={onApply}
        onClose={jest.fn()}
      />
    );

    fireEvent.click(screen.getByRole('button', { name: /crear contorno de pieza/i }));
    fireEvent.click(within(screen.getByTestId('piece-contour-editor')).getByRole('button', { name: /^cancelar$/i }));
    expect(screen.queryByTestId('piece-contour-editor')).not.toBeInTheDocument();
    fireEvent.change(screen.getByRole('combobox', { name: 'Geometría' }), { target: { value: 'full-circle' } });
    fireEvent.click(screen.getByRole('button', { name: /aplicar plano/i }));

    expect(onApply).toHaveBeenCalledWith(expect.not.objectContaining({ piece: expect.anything() }));
    expect(legacyPlan).not.toHaveProperty('piece');
  });

  test('marks an invalid non-null contour as fallback and allows repair', () => {
    const invalidPlan = JSON.parse(JSON.stringify(plan));
    invalidPlan.piece.contourSnapshot = invalidContourSnapshot;
    const onApply = jest.fn();
    render(
      <ServicePlanEditor
        isOpen
        plan={invalidPlan}
        row={{ detalle: 'Divisor curva' }}
        onApply={onApply}
        onClose={jest.fn()}
      />
    );

    expect(screen.getByTestId('service-plan-contour-status')).toHaveTextContent(
      /no se pudo mostrar el contorno personalizado; se usa el rectángulo original/i
    );
    expect(screen.getByRole('button', { name: /reparar contorno de pieza/i })).toBeInTheDocument();
    fireEvent.change(screen.getByRole('combobox', { name: 'Geometría' }), { target: { value: 'full-circle' } });
    fireEvent.click(screen.getByRole('button', { name: /reparar contorno de pieza/i }));
    fireEvent.click(within(screen.getByTestId('piece-contour-editor')).getByRole('button', { name: /guardar contorno/i }));
    fireEvent.click(screen.getByRole('button', { name: /aplicar plano/i }));

    expect(onApply.mock.calls[0][0].piece.contourSnapshot).toMatchObject({ kind: 'piece-contour' });
  });

  test('allows explicit removal of an invalid non-null contour', () => {
    const invalidPlan = JSON.parse(JSON.stringify(plan));
    invalidPlan.piece.contourSnapshot = invalidContourSnapshot;
    const onApply = jest.fn();
    render(
      <ServicePlanEditor
        isOpen
        plan={invalidPlan}
        row={{ detalle: 'Divisor curva' }}
        onApply={onApply}
        onClose={jest.fn()}
      />
    );

    fireEvent.change(screen.getByRole('combobox', { name: 'Geometría' }), { target: { value: 'full-circle' } });
    fireEvent.click(screen.getByRole('button', { name: /restaurar rectángulo/i }));
    fireEvent.click(screen.getByRole('button', { name: /aplicar plano/i }));

    expect(onApply.mock.calls[0][0].piece.contourSnapshot).toBeNull();
    expect(invalidPlan.piece.contourSnapshot).toEqual(invalidContourSnapshot);
  });

  test('creates a real contour and applies it through the immutable plan contract', () => {
    const onApply = jest.fn();
    const original = JSON.stringify(plan);
    render(
      <ServicePlanEditor
        isOpen
        plan={plan}
        row={{ detalle: 'Divisor curva' }}
        onApply={onApply}
        onClose={jest.fn()}
      />
    );

    fireEvent.change(screen.getByRole('combobox', { name: 'Geometría' }), { target: { value: 'full-circle' } });
    fireEvent.click(screen.getByRole('button', { name: /crear contorno de pieza/i }));
    const contourEditor = screen.getByTestId('piece-contour-editor');
    expect(within(contourEditor).getByLabelText(/largo de la pieza/i)).toHaveValue(600);
    expect(within(contourEditor).getByLabelText(/ancho de la pieza/i)).toHaveValue(600);
    fireEvent.change(within(contourEditor).getByLabelText(/forma de la pieza/i), { target: { value: 'l-shape' } });
    fireEvent.change(within(contourEditor).getByRole('spinbutton', { name: /ancho del recorte/i }), { target: { value: '180' } });
    fireEvent.click(within(contourEditor).getByRole('button', { name: /guardar contorno/i }));
    fireEvent.click(screen.getByRole('button', { name: /aplicar plano/i }));

    const appliedPlan = onApply.mock.calls[0][0];
    expect(appliedPlan).not.toBe(plan);
    expect(appliedPlan.piece).not.toBe(plan.piece);
    expect(appliedPlan.piece.contourSnapshot).toMatchObject({ kind: 'piece-contour' });
    expect(appliedPlan.piece.contourSnapshot.payload.points).toHaveLength(6);
    expect(JSON.stringify(plan)).toBe(original);
  });

  test('edits and cancels a current contour without changing the draft', () => {
    const editablePlan = JSON.parse(JSON.stringify(plan));
    editablePlan.piece.contourSnapshot = contourSnapshot;
    const onApply = jest.fn();
    render(
      <ServicePlanEditor
        isOpen
        plan={editablePlan}
        row={{ detalle: 'Divisor curva' }}
        onApply={onApply}
        onClose={jest.fn()}
      />
    );

    fireEvent.change(screen.getByRole('combobox', { name: 'Geometría' }), { target: { value: 'full-circle' } });
    fireEvent.click(screen.getByRole('button', { name: /editar contorno de pieza/i }));
    const contourEditor = screen.getByTestId('piece-contour-editor');
    expect(within(contourEditor).getByLabelText(/forma de la pieza/i)).toHaveValue('l-shape');
    fireEvent.change(within(contourEditor).getByRole('spinbutton', { name: /profundidad del recorte/i }), { target: { value: '120' } });
    fireEvent.click(within(contourEditor).getByRole('button', { name: /^cancelar$/i }));
    fireEvent.click(screen.getByRole('button', { name: /aplicar plano/i }));

    expect(onApply).toHaveBeenCalledWith(expect.objectContaining({
      piece: expect.objectContaining({ contourSnapshot })
    }));
    expect(screen.queryByTestId('piece-contour-editor')).not.toBeInTheDocument();
  });

  test('restores the rectangular contour explicitly with a null snapshot', () => {
    const savedPlan = JSON.parse(JSON.stringify(plan));
    savedPlan.piece.contourSnapshot = contourSnapshot;
    const onApply = jest.fn();
    render(
      <ServicePlanEditor
        isOpen
        plan={savedPlan}
        row={{ detalle: 'Divisor curva' }}
        onApply={onApply}
        onClose={jest.fn()}
      />
    );

    fireEvent.change(screen.getByRole('combobox', { name: 'Geometría' }), { target: { value: 'full-circle' } });
    fireEvent.click(screen.getByRole('button', { name: /restaurar rectángulo/i }));
    fireEvent.click(screen.getByRole('button', { name: /aplicar plano/i }));

    expect(onApply).toHaveBeenCalledWith(expect.objectContaining({
      piece: expect.objectContaining({ contourSnapshot: null })
    }));
    expect(savedPlan.piece.contourSnapshot).toEqual(contourSnapshot);
  });

  test('closes the nested contour editor before the plan editor on Escape', () => {
    const onClose = jest.fn();
    render(
      <ServicePlanEditor
        isOpen
        plan={plan}
        row={{ detalle: 'Divisor curva' }}
        onApply={jest.fn()}
        onClose={onClose}
      />
    );

    fireEvent.click(screen.getByRole('button', { name: /crear contorno de pieza/i }));
    fireEvent.keyDown(document, { key: 'Escape' });
    expect(screen.queryByTestId('piece-contour-editor')).not.toBeInTheDocument();
    expect(onClose).not.toHaveBeenCalled();

    fireEvent.keyDown(document, { key: 'Escape' });
    expect(onClose).toHaveBeenCalledTimes(1);
  });

  test('blocks apply until every required geometry parameter has a value', () => {
    const onApply = jest.fn();
    render(
      <ServicePlanEditor
        isOpen
        plan={plan}
        row={{ detalle: 'Divisor curva' }}
        onApply={onApply}
        onClose={jest.fn()}
      />
    );

    fireEvent.change(screen.getByRole('combobox', { name: 'Geometría' }), { target: { value: 'rounded-corners' } });
    const applyButton = screen.getByRole('button', { name: /aplicar plano/i });

    expect(applyButton).toBeDisabled();
    fireEvent.click(applyButton);
    expect(onApply).not.toHaveBeenCalled();

    fireEvent.change(screen.getByLabelText('Radio (mm)'), { target: { value: '80' } });
    expect(applyButton).toBeEnabled();
  });

  test('rejects negative required geometry parameters before applying', () => {
    const onApply = jest.fn();
    render(
      <ServicePlanEditor
        isOpen
        plan={plan}
        row={{ detalle: 'Divisor curva' }}
        onApply={onApply}
        onClose={jest.fn()}
      />
    );

    fireEvent.change(screen.getByRole('combobox', { name: 'Geometría' }), { target: { value: 'rounded-corners' } });
    fireEvent.change(screen.getByLabelText('Radio (mm)'), { target: { value: '-5' } });
    const applyButton = screen.getByRole('button', { name: /aplicar plano/i });

    expect(applyButton).toBeDisabled();
    fireEvent.click(applyButton);
    expect(onApply).not.toHaveBeenCalled();

    fireEvent.change(screen.getByLabelText('Radio (mm)'), { target: { value: '0' } });
    expect(applyButton).toBeEnabled();
  });

  test('splits selected physical units while retaining the shared group', () => {
    const onApply = jest.fn();
    render(
      <ServicePlanEditor
        isOpen
        plan={plan}
        row={{ detalle: 'Divisor curva' }}
        onApply={onApply}
        onClose={jest.fn()}
      />
    );

    fireEvent.change(screen.getByRole('combobox', { name: 'Geometría' }), { target: { value: 'rounded-corners' } });
    fireEvent.change(screen.getByLabelText('Radio (mm)'), { target: { value: '80' } });
    fireEvent.click(screen.getByRole('checkbox', { name: 'Pieza 4' }));
    fireEvent.click(screen.getByRole('button', { name: /separar seleccionadas/i }));

    expect(screen.getByRole('button', { name: /piezas 1–3/i })).toBeInTheDocument();
    expect(screen.getByRole('button', { name: /pieza 4/i })).toBeInTheDocument();

    fireEvent.click(screen.getByRole('button', { name: /aplicar plano/i }));
    expect(onApply.mock.calls[0][0].groups.map((group) => group.unitIndexes)).toEqual([
      [1, 2, 3],
      [4]
    ]);
  });

  test('keeps services without a geometry profile explicit and safe', () => {
    const pendingPlan = JSON.parse(JSON.stringify(plan));
    pendingPlan.groups[0].operations[0].planProfile = null;

    render(
      <ServicePlanEditor
        isOpen
        plan={pendingPlan}
        row={{ detalle: 'Divisor servicio pendiente' }}
        onApply={jest.fn()}
        onClose={jest.fn()}
      />
    );

    expect(screen.getByRole('status')).toHaveTextContent(/no tiene geometrías declaradas/i);
    expect(screen.getByRole('button', { name: /aplicar plano/i })).toBeDisabled();
  });

  test('downloads the currently selected rendered plan as an SVG', () => {
    const originalXmlSerializer = global.XMLSerializer;
    const originalBlob = global.Blob;
    const originalUrl = global.URL;
    const originalWindowXmlSerializer = window.XMLSerializer;
    const originalWindowBlob = window.Blob;
    const originalWindowUrl = window.URL;
    const originalAnchorClick = HTMLAnchorElement.prototype.click;
    const nativeXmlSerializer = window.XMLSerializer;
    const serialized = jest.fn((svg) => new nativeXmlSerializer().serializeToString(svg));
    const blobs = [];
    const BlobMock = jest.fn((parts, options) => {
      const blob = { parts, options };
      blobs.push(blob);
      return blob;
    });
    const URLMock = {
      createObjectURL: jest.fn(() => 'blob:service-plan'),
      revokeObjectURL: jest.fn()
    };

    try {
      global.XMLSerializer = jest.fn(() => ({ serializeToString: serialized }));
      global.Blob = BlobMock;
      global.URL = URLMock;
      window.XMLSerializer = global.XMLSerializer;
      window.Blob = BlobMock;
      window.URL = URLMock;
      HTMLAnchorElement.prototype.click = jest.fn();

      const exportPlan = JSON.parse(JSON.stringify(plan));
      exportPlan.piece.contourSnapshot = contourSnapshot;
      render(
        <ServicePlanEditor
          isOpen
          plan={exportPlan}
          row={{ detalle: 'Divisor curva' }}
          onApply={jest.fn()}
          onClose={jest.fn()}
        />
      );

      fireEvent.change(screen.getByRole('combobox', { name: 'Geometría' }), { target: { value: 'rounded-corners' } });
      fireEvent.change(screen.getByLabelText('Radio (mm)'), { target: { value: '80' } });
      fireEvent.click(screen.getByRole('button', { name: /descargar svg/i }));

      expect(serialized).toHaveBeenCalledWith(screen.getByRole('img', { name: /plano cad de pieza/i }));
      expect(blobs).toHaveLength(1);
      expect(blobs[0].options).toEqual({ type: 'image/svg+xml;charset=utf-8' });
      expect(blobs[0].parts[0]).toContain('viewBox="0 0 520 400"');
      expect(blobs[0].parts[0]).toContain('width="520"');
      expect(blobs[0].parts[0]).toContain('height="400"');
      expect(blobs[0].parts[0]).toContain('data-testid="service-plan-piece-contour"');
      expect(blobs[0].parts[0]).toContain('transform="translate(90 64)"');
      expect(blobs[0].parts[0]).toContain('M 45 0 L 275 0 L 275 115 L 160 115 L 160 230 L 45 230 Z');
      expect(blobs[0].parts[0]).toContain('data-geometry-primitive="rounded-corners"');
      expect(blobs[0].parts[0]).toContain('data-radius-mm="80"');
      expect(URLMock.createObjectURL).toHaveBeenCalledWith(blobs[0]);
      expect(URLMock.revokeObjectURL).toHaveBeenCalledWith('blob:service-plan');
      expect(screen.getByText(/svg descargado/i)).toBeInTheDocument();
    } finally {
      global.XMLSerializer = originalXmlSerializer;
      global.Blob = originalBlob;
      global.URL = originalUrl;
      window.XMLSerializer = originalWindowXmlSerializer;
      window.Blob = originalWindowBlob;
      window.URL = originalWindowUrl;
      HTMLAnchorElement.prototype.click = originalAnchorClick;
    }
  });
});
