import React from 'react';
import { fireEvent, render, screen } from '@testing-library/react';
import TablaPiezas from './TablaPiezas';

const services = [
  {
    nomenclatura: 'SENCHAMANUAL',
    nombreOriginal: 'ENCHAPE MANUAL',
    aliases: ['senchamanual', 'enchape manual', 'manigaveta', 'manichaflan'],
    tipoCobro: 'ml_largo_ancho'
  },
  {
    nomenclatura: 'MANIGAVETA',
    nombreOriginal: 'MANIGAVETA',
    tipoCobro: 'unidad'
  },
  {
    nomenclatura: 'MANICHAFLAN',
    nombreOriginal: 'MANICHAFLAN',
    tipoCobro: 'unidad'
  },
  {
    nomenclatura: 'SRNAR000',
    nombreOriginal: 'NARIZ',
    aliases: ['nariz', 'nar'],
    tipoCobro: 'ml_largo_ancho'
  },
  {
    nomenclatura: 'ENGNA',
    nombreOriginal: 'Engorde Nariz',
    aliases: ['engna', 'engorde', 'engorde nariz'],
    tipoCobro: 'ml_largo_ancho'
  },
  {
    nomenclatura: 'CSCIRCULO',
    nombreOriginal: 'CIRCULOS',
    aliases: ['circulo'],
    tipoCobro: 'ml_largo_ancho'
  },
  {
    nomenclatura: 'GEN_CURVE',
    nombreOriginal: 'Curva',
    aliases: ['curva'],
    tipoCobro: 'unidad',
    planProfile: {
      scope: 'outer-contour',
      mode: 'selectable',
      geometries: []
    }
  }
];

const renderTable = (detalle, overrides = {}) => render(
  <TablaPiezas
    despieces={[{ id: 'tab-1', filas: [{ id: 'r1', cant: overrides.cant || '1', largo: '600', ancho: '400', detalle }] }]}
    activeDespieceId="tab-1"
    pieceSearchTerm=""
    pieceSearchLargo=""
    pieceSearchAncho=""
    pieceSearchType="detalle"
    handleInputChange={jest.fn()}
    handleKeyDown={jest.fn()}
    handleRemoveRow={jest.fn()}
    handleRowClick={jest.fn()}
    rowSelection={new Set()}
    handleOpenCobroModal={jest.fn()}
    darkMode={false}
    activeCell={null}
    setActiveCell={jest.fn()}
    isEditing={false}
    setIsEditing={jest.fn()}
    dragSelection={null}
    setDragSelection={jest.fn()}
    handleCellClick={jest.fn()}
    handleCellDoubleClick={jest.fn()}
    handleDragFill={jest.fn()}
    selection={null}
    showModuleColors={false}
    services={services}
    moduleDetectionConfig={{ designPrefixes: ['D'], groupIdPosition: 'afterDesign' }}
    onOpenServicePlan={overrides.onOpenServicePlan}
  />
);

describe('TablaPiezas service actions', () => {
  test('shows only EngNA for an Engorde Nariz owned span', () => {
    renderTable('engorde nariz');

    expect(screen.getByTitle('Cobrar EngNA')).toBeInTheDocument();
    expect(screen.queryByTitle('Cobrar Nariz')).not.toBeInTheDocument();
  });

  test('does not route canonical Manigaveta to Enchape', () => {
    renderTable('manigaveta');

    expect(screen.queryByTitle('Cobrar Enchape')).not.toBeInTheDocument();
  });

  test('uses singular Circulo ownership to suppress Enchape action', () => {
    renderTable('enchape manual circulo');

    expect(screen.queryByTitle('Cobrar Enchape')).not.toBeInTheDocument();
  });

  test('opens the service plan from the visible action button and sends the selected row', () => {
    const onOpenServicePlan = jest.fn();
    renderTable('Divisor curva', { onOpenServicePlan });

    const button = screen.getByRole('button', { name: 'Abrir plano de servicios' });
    expect(button).toBeVisible();
    fireEvent.click(button);

    expect(onOpenServicePlan).toHaveBeenCalledWith(expect.objectContaining({ id: 'r1' }), 0);
  });

  test('keeps the service-plan context menu available from the detail cell', () => {
    const onOpenServicePlan = jest.fn();
    renderTable('Divisor curva', { onOpenServicePlan });

    fireEvent.contextMenu(screen.getByDisplayValue('Divisor curva'), { clientX: 120, clientY: 180 });

    expect(screen.getAllByRole('menuitem')).toHaveLength(1);
    expect(screen.queryByRole('menuitem', { name: /configurar servicios/i })).not.toBeInTheDocument();
    expect(screen.queryByRole('menuitem', { name: /aplicar el mismo plano/i })).not.toBeInTheDocument();
    expect(screen.queryByRole('menuitem', { name: /separar unidades/i })).not.toBeInTheDocument();

    fireEvent.click(screen.getByRole('menuitem', { name: /abrir plano de servicios/i }));
    expect(onOpenServicePlan).toHaveBeenCalledWith(expect.objectContaining({ id: 'r1' }), 0);
  });

  test('shows the service-plan button for multiple pieces even without a detected service', () => {
    renderTable('Divisor', { cant: '2', onOpenServicePlan: jest.fn() });

    expect(screen.getByRole('button', { name: 'Abrir plano de servicios' })).toBeVisible();
  });

  test('hides the service-plan button and menu for one piece without a detected service', () => {
    renderTable('Divisor', { onOpenServicePlan: jest.fn() });

    expect(screen.queryByRole('button', { name: 'Abrir plano de servicios' })).not.toBeInTheDocument();
    fireEvent.contextMenu(screen.getByDisplayValue('Divisor'), { clientX: 120, clientY: 180 });

    expect(screen.queryByRole('menuitem', { name: /abrir plano de servicios/i })).not.toBeInTheDocument();
  });

  test('uses matcher ownership for Enchape and Nariz actions', () => {
    const { unmount } = renderTable('enchape manual');
    expect(screen.getByTitle('Cobrar Enchape')).toBeInTheDocument();
    expect(screen.queryByTitle('Cobrar Nariz')).not.toBeInTheDocument();

    unmount();
    renderTable('nariz');
    expect(screen.getByTitle('Cobrar Nariz')).toBeInTheDocument();
    expect(screen.queryByTitle('Cobrar EngNA')).not.toBeInTheDocument();
  });
});
