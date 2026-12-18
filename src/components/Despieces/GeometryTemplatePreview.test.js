import React from 'react';
import { fireEvent, render, screen } from '@testing-library/react';
import GeometryTemplatePreview from './GeometryTemplatePreview';

const pieceTemplate = {
  id: 'preview-piece-l',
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
      { id: 'top', startPointId: 'p-1', endPointId: 'p-2', kind: 'line' },
      { id: 'right', startPointId: 'p-2', endPointId: 'p-3', kind: 'line' },
      { id: 'inner-top', startPointId: 'p-3', endPointId: 'p-4', kind: 'line' },
      { id: 'inner-left', startPointId: 'p-4', endPointId: 'p-5', kind: 'line' },
      { id: 'bottom', startPointId: 'p-5', endPointId: 'p-6', kind: 'line' },
      { id: 'left', startPointId: 'p-6', endPointId: 'p-1', kind: 'line' }
    ]
  }
};

describe('GeometryTemplatePreview', () => {
  test('renders a labelled responsive SVG with semantic title and description', () => {
    render(
      <GeometryTemplatePreview
        template={pieceTemplate}
        widthMm={2400}
        heightMm={1800}
        viewport={{ width: 520, height: 400 }}
      />
    );

    const svg = screen.getByRole('img', { name: /vista previa.*pieza l/i });
    expect(svg).toHaveAttribute('viewBox', '0 0 520 400');
    expect(svg).toHaveAttribute('preserveAspectRatio', 'xMidYMid meet');
    expect(svg.querySelector('title')).toHaveTextContent('Pieza L');
    expect(svg.querySelector('desc')).toHaveTextContent(/contorno cerrado/i);
    expect(svg.querySelectorAll('[data-segment-id]')).toHaveLength(6);
  });

  test('uses an accessible group instead of an atomic image when controls are interactive', () => {
    render(
      <GeometryTemplatePreview
        template={pieceTemplate}
        widthMm={2400}
        heightMm={1800}
        onSegmentSelect={jest.fn()}
      />
    );

    expect(screen.getByRole('group', { name: /vista previa.*pieza l/i })).toBeInTheDocument();
    expect(screen.queryByRole('img')).not.toBeInTheDocument();
    expect(screen.getByRole('button', { name: /segmento top/i })).toBeInTheDocument();
  });

  test('makes segments keyboard and pointer accessible only when a callback is supplied', () => {
    const onSegmentSelect = jest.fn();
    render(
      <GeometryTemplatePreview
        template={pieceTemplate}
        widthMm={2400}
        heightMm={1800}
        onSegmentSelect={onSegmentSelect}
      />
    );

    const segment = screen.getByRole('button', { name: /segmento top/i });
    expect(segment).toHaveAttribute('tabindex', '0');
    expect(segment).toHaveAttribute('data-hit-target', '44px');

    fireEvent.click(segment);
    fireEvent.keyDown(segment, { key: 'Enter' });
    fireEvent.keyDown(segment, { key: ' ' });

    expect(onSegmentSelect).toHaveBeenCalledTimes(3);
    expect(onSegmentSelect).toHaveBeenLastCalledWith('top');
  });

  test('invokes both segment callback aliases and deduplicates identical references', () => {
    const onSegmentSelect = jest.fn();
    const onSegmentClick = jest.fn();
    const { rerender } = render(
      <GeometryTemplatePreview
        template={pieceTemplate}
        widthMm={2400}
        heightMm={1800}
        onSegmentSelect={onSegmentSelect}
        onSegmentClick={onSegmentClick}
      />
    );

    fireEvent.click(screen.getByRole('button', { name: /segmento top/i }));
    expect(onSegmentSelect).toHaveBeenCalledTimes(1);
    expect(onSegmentClick).toHaveBeenCalledTimes(1);

    const sameCallback = jest.fn();
    rerender(
      <GeometryTemplatePreview
        template={pieceTemplate}
        widthMm={2400}
        heightMm={1800}
        onSegmentSelect={sameCallback}
        onSegmentClick={sameCallback}
      />
    );
    fireEvent.click(screen.getByRole('button', { name: /segmento top/i }));
    expect(sameCallback).toHaveBeenCalledTimes(1);
  });

  test('does not expose keyboard controls when interaction callbacks are absent', () => {
    render(
      <GeometryTemplatePreview
        template={pieceTemplate}
        widthMm={2400}
        heightMm={1800}
      />
    );

    expect(screen.queryByRole('button')).not.toBeInTheDocument();
  });

  test('does not create controls when only focus and blur callbacks are supplied', () => {
    render(
      <GeometryTemplatePreview
        template={pieceTemplate}
        widthMm={2400}
        heightMm={1800}
        onSegmentFocus={jest.fn()}
        onSegmentBlur={jest.fn()}
        onHandleFocus={jest.fn()}
        onHandleBlur={jest.fn()}
      />
    );

    expect(screen.queryAllByRole('button')).toHaveLength(0);
    expect(screen.getByTestId('geometry-template-segment-top')).not.toHaveAttribute('tabindex');
    expect(screen.queryByTestId('geometry-template-handle-hit-p-1')).not.toBeInTheDocument();
  });

  test('uses a non-scaling 44px stroke for responsive handle hit targets', () => {
    render(
      <GeometryTemplatePreview
        template={pieceTemplate}
        widthMm={2400}
        heightMm={1800}
        onHandleSelect={jest.fn()}
      />
    );

    const handle = screen.getByTestId('geometry-template-handle-hit-p-1');
    expect(handle).toHaveAttribute('r', '1');
    expect(handle).toHaveAttribute('stroke-width', '44');
    expect(handle).toHaveAttribute('vector-effect', 'non-scaling-stroke');
    expect(handle).toHaveAttribute('fill', 'transparent');
    expect(handle).toHaveAttribute('pointer-events', 'all');
    expect(handle).toHaveAttribute('stroke', 'transparent');
    expect(handle).not.toHaveAttribute('data-hit-target');
  });

  test('exposes selected and focused segment and handle states', () => {
    const onHandleSelect = jest.fn();
    render(
      <GeometryTemplatePreview
        template={pieceTemplate}
        widthMm={2400}
        heightMm={1800}
        selectedSegmentId="right"
        focusedSegmentId="right"
        selectedHandleId="p-3"
        focusedHandleId="p-3"
        onHandleSelect={onHandleSelect}
      />
    );

    expect(screen.getByTestId('geometry-template-segment-right')).toHaveAttribute('data-selected', 'true');
    expect(screen.getByTestId('geometry-template-segment-right')).toHaveAttribute('data-focused', 'true');
    const handle = screen.getByRole('button', { name: /punto p-3/i });
    expect(handle).toHaveAttribute('data-selected', 'true');
    expect(handle).toHaveAttribute('data-focused', 'true');
    fireEvent.keyDown(handle, { key: 'Enter' });
    expect(onHandleSelect).toHaveBeenCalledWith('p-3');
  });

  test('distinguishes invalid and unsupported empty states', () => {
    const { rerender } = render(
      <GeometryTemplatePreview
        template={{ kind: 'unsupported', name: 'Desconocida' }}
        widthMm={1000}
        heightMm={800}
      />
    );

    expect(screen.getByRole('status')).toHaveTextContent(/geometría no soportada/i);
    expect(screen.queryByRole('img')).not.toBeInTheDocument();

    rerender(
      <GeometryTemplatePreview
        template={{ kind: 'piece-contour', name: 'Rota', payload: {} }}
        widthMm={1000}
        heightMm={800}
      />
    );

    expect(screen.getByRole('status')).toHaveTextContent(/geometría inválida/i);
    expect(screen.getByRole('status')).not.toHaveTextContent(/no soportada/i);
  });

  test('uses instance-unique title and description ids for colliding template ids', () => {
    render(
      <>
        <GeometryTemplatePreview
          template={{ ...pieceTemplate, id: 'pieza:a' }}
          widthMm={2400}
          heightMm={1800}
        />
        <GeometryTemplatePreview
          template={{ ...pieceTemplate, id: 'pieza-a' }}
          widthMm={2400}
          heightMm={1800}
        />
      </>
    );

    const previews = screen.getAllByRole('img');
    const titleIds = previews.map((preview) => preview.querySelector('title').id);
    const descriptionIds = previews.map((preview) => preview.querySelector('desc').id);

    expect(new Set(titleIds).size).toBe(2);
    expect(new Set(descriptionIds).size).toBe(2);
    previews.forEach((preview, index) => {
      expect(preview).toHaveAttribute('aria-labelledby', titleIds[index]);
      expect(preview).toHaveAttribute('aria-describedby', descriptionIds[index]);
    });
  });
});
