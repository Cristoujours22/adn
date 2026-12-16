import React from 'react';
import { render, screen } from '@testing-library/react';
import ServicePlanCanvas from './ServicePlanCanvas';

const lContour = {
  id: 'piece-l-contour',
  schemaVersion: 1,
  templateVersion: 1,
  name: 'Pieza L',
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

describe('ServicePlanCanvas', () => {
  test('renders an accessible, fitted CAD piece with external millimetre dimensions', () => {
    render(
      <ServicePlanCanvas
        piece={{ lengthMm: 1200, widthMm: 800 }}
        operation={{
          primitive: 'circle',
          serviceName: 'A company-specific service name',
          parameters: { diameter: 240 }
        }}
      />
    );

    const canvas = screen.getByRole('img', { name: /plano cad de pieza/i });

    expect(canvas).toHaveAttribute('viewBox', '0 0 520 400');
    expect(canvas).toHaveAttribute('width', '520');
    expect(canvas).toHaveAttribute('height', '400');
    expect(canvas).toHaveTextContent('1200 mm');
    expect(canvas).toHaveTextContent('800 mm');
    expect(screen.getByTestId('service-plan-geometry-circle')).toBeInTheDocument();
    expect(canvas).not.toHaveTextContent('A company-specific service name');
  });

  test('preserves the explicit single-operation canvas contract without a plan wrapper', () => {
    render(
      <ServicePlanCanvas
        piece={{ lengthMm: 600, widthMm: 600 }}
        operation={{ primitive: 'circle', parameters: { diameter: 120 } }}
      />
    );

    expect(screen.getAllByTestId('service-plan-operation-layer')).toHaveLength(1);
    expect(screen.getByTestId('service-plan-geometry-circle')).toBeInTheDocument();
  });

  test('keeps internal circle geometry finite for extreme aspect ratios', () => {
    render(
      <ServicePlanCanvas
        piece={{ lengthMm: 2400, widthMm: 10 }}
        operation={{ primitive: 'circle', parameters: { diameter: 8 } }}
      />
    );

    const circle = screen.getByTestId('service-plan-geometry-circle');
    ['cx', 'cy', 'r'].forEach((attribute) => {
      expect(Number(circle.getAttribute(attribute))).toBeGreaterThan(0);
      expect(Number.isFinite(Number(circle.getAttribute(attribute)))).toBe(true);
    });
  });

  test.each(['circle', 'rounded-corners', 'chamfer'])(
    'renders the neutral %s primitive without service-name rules',
    (primitive) => {
      render(
        <ServicePlanCanvas
          piece={{ lengthMm: 600, widthMm: 600 }}
          operation={{ primitive, serviceName: 'Curva', parameters: { radius: 80 } }}
        />
      );

      expect(screen.getByTestId(`service-plan-geometry-${primitive}`)).toBeInTheDocument();
    }
  );

  test('renders a compact historical geometry definition after its reusable profile is gone', () => {
    render(
      <ServicePlanCanvas
        piece={{ lengthMm: 600, widthMm: 400 }}
        operation={{
          id: 'historical-operation',
          geometryId: 'legacy-rounded',
          geometryDefinition: {
            id: 'legacy-rounded',
            label: 'Radio histórico',
            primitive: 'rounded-corners',
            parameters: []
          },
          parameters: { radius: 80 }
        }}
      />
    );

    expect(screen.getByTestId('service-plan-geometry-rounded-corners')).toBeInTheDocument();
  });

  test('renders a full circle as the exterior contour when declared by the profile scope', () => {
    render(
      <ServicePlanCanvas
        piece={{ lengthMm: 600, widthMm: 600 }}
        operation={{
          geometryId: 'full-circle',
          parameters: {},
          planProfile: {
            scope: 'outer-contour',
            geometries: [{ id: 'full-circle', primitive: 'circle' }]
          }
        }}
      />
    );

    expect(screen.getByTestId('service-plan-geometry-outer-circle')).toHaveAttribute('data-diameter-mm', '600');
    expect(screen.queryByTestId('service-plan-geometry-circle')).not.toBeInTheDocument();
  });

  test('rejects a circular exterior contour when piece dimensions are not square', () => {
    render(
      <ServicePlanCanvas
        piece={{ lengthMm: 600, widthMm: 450 }}
        operation={{
          geometryId: 'full-circle',
          parameters: {},
          planProfile: {
            scope: 'outer-contour',
            geometries: [{ id: 'full-circle', primitive: 'circle' }]
          }
        }}
      />
    );

    expect(screen.getByRole('status')).toHaveTextContent(/círculo exterior.*largo y ancho iguales/i);
  });

  test('renders every configured service and selected edge target over the real contour at once', () => {
    render(
      <ServicePlanCanvas
        plan={{
          piece: { lengthMm: 600, widthMm: 400, contourSnapshot: lContour },
          groups: [{
            operations: [
              {
                id: 'operation-curve',
                serviceId: 'CURVE',
                geometryId: 'rounded-corners',
                parameters: { radius: 80 },
                planProfile: {
                  geometries: [{ id: 'rounded-corners', primitive: 'rounded-corners' }]
                }
              },
              {
                id: 'operation-edge',
                serviceId: 'ENCHAPE',
                geometryId: 'edge-treatment',
                edgeTargets: ['s-2', 's-4'],
                planProfile: {
                  scope: 'edge',
                  geometries: [{ id: 'edge-treatment', primitive: 'edge-treatment' }]
                }
              }
            ]
          }]
        }}
      />
    );

    const canvas = screen.getByRole('img', { name: /plano cad de pieza/i });
    expect(screen.getByTestId('service-plan-piece-contour')).toBeInTheDocument();
    expect(screen.getByTestId('service-plan-geometry-rounded-corners')).toBeInTheDocument();
    expect(screen.getAllByTestId('service-plan-edge-selection')).toHaveLength(2);
    expect(screen.getByTestId('service-plan-edge-selection-s-2')).toHaveAttribute(
      'data-service-operation-id',
      'operation-edge'
    );
    expect(screen.getByTestId('service-plan-edge-selection-s-4')).toBeInTheDocument();
    expect(canvas.innerHTML.indexOf('service-plan-piece-contour')).toBeLessThan(
      canvas.innerHTML.indexOf('service-plan-geometry-rounded-corners')
    );
  });

  test('resolves a selected primitive from a declarative plan profile', () => {
    render(
      <ServicePlanCanvas
        plan={{
          piece: { lengthMm: 600, widthMm: 450 },
          groups: [{
            operations: [{
              geometryId: 'corner-cut',
              parameters: { size: 40 },
              planProfile: {
                geometries: [{ id: 'corner-cut', primitive: 'chamfer' }]
              }
            }]
          }]
        }}
      />
    );

    expect(screen.getByRole('img', { name: /plano cad de pieza/i })).toHaveTextContent('600 mm');
    expect(screen.getByTestId('service-plan-geometry-chamfer')).toBeInTheDocument();
  });

  test('renders a valid piece snapshot as the scaled L base contour above the rectangle fallback', () => {
    render(
      <ServicePlanCanvas
        piece={{ lengthMm: 600, widthMm: 400, contourSnapshot: lContour }}
        operation={{ primitive: 'circle', parameters: { diameter: 80 } }}
      />
    );

    const canvas = screen.getByRole('img', { name: /plano cad de pieza/i });
    const contour = screen.getByTestId('service-plan-piece-contour');
    expect(contour).toHaveAttribute('d', 'M 0 8.333333 L 320 8.333333 L 320 115 L 160 115 L 160 221.666666 L 0 221.666666 Z');
    expect(contour.parentElement).toHaveAttribute('transform', 'translate(90 64)');
    expect(canvas.querySelector('[data-testid="service-plan-piece-rectangle"]')).not.toBeInTheDocument();
    expect(canvas.innerHTML.indexOf('service-plan-piece-contour')).toBeLessThan(
      canvas.innerHTML.indexOf('service-plan-geometry-circle')
    );
  });

  test.each([undefined, null])('keeps the exact rectangular fallback for a %s contour snapshot', (contourSnapshot) => {
    const piece = { lengthMm: 600, widthMm: 400 };
    if (contourSnapshot !== undefined) piece.contourSnapshot = contourSnapshot;
    render(<ServicePlanCanvas piece={piece} />);

    const canvas = screen.getByRole('img', { name: /plano cad de pieza/i });
    expect(screen.getByTestId('service-plan-piece-rectangle')).toBeInTheDocument();
    expect(screen.queryByTestId('service-plan-piece-contour')).not.toBeInTheDocument();
    expect(screen.queryByRole('status')).not.toBeInTheDocument();
    expect(canvas).toHaveTextContent('Pieza rectangular de 600 por 400 milímetros');
  });

  test('falls back to the rectangle and warns accessibly for an invalid snapshot without mutating it', () => {
    const invalidSnapshot = { ...lContour, payload: { ...lContour.payload, segments: [] } };
    const original = JSON.stringify(invalidSnapshot);
    render(
      <ServicePlanCanvas
        piece={{ lengthMm: 600, widthMm: 400, contourSnapshot: invalidSnapshot }}
      />
    );

    expect(screen.getByTestId('service-plan-piece-rectangle')).toBeInTheDocument();
    expect(screen.queryByTestId('service-plan-piece-contour')).not.toBeInTheDocument();
    expect(screen.getByRole('status')).toHaveTextContent(/contorno personalizado.*rectángulo/i);
    expect(JSON.stringify(invalidSnapshot)).toBe(original);
  });

  test('keeps empty, invalid, and unsupported inputs safe and understandable', () => {
    const { rerender } = render(<ServicePlanCanvas />);

    expect(screen.getByRole('status')).toHaveTextContent(/no hay dimensiones/i);

    rerender(<ServicePlanCanvas piece={{ lengthMm: -10, widthMm: 0 }} />);
    expect(screen.getByRole('status')).toHaveTextContent(/dimensiones.*mayores que cero/i);

    rerender(
      <ServicePlanCanvas
        piece={{ lengthMm: 400, widthMm: 300 }}
        operation={{ primitive: 'unsupported' }}
      />
    );
    expect(screen.getByRole('status')).toHaveTextContent(/geometría no soportada/i);
  });
});
