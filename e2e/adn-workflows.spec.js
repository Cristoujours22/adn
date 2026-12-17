const fs = require('node:fs/promises');
const { test, expect } = require('./support/fixtures');
const {
  POSITIVE_SERVICE_NOMENCLATURES
} = require('./fixtures/adn-project');

const getRowNumberCell = (page, index) => page
  .locator(`#cant-${index}`)
  .locator('xpath=../../..')
  .locator(':scope > [class*="celdaDespiece"]')
  .first();

const getDetails = (page) => page
  .locator('input[id^="detalle-"]')
  .evaluateAll((inputs) => inputs.map((input) => input.value));

const getTotalPieces = async (page) => {
  const totalCard = page.getByText('Piezas Totales', { exact: true }).locator('..');
  return Number((await totalCard.locator('p').textContent()).trim());
};

const waitForProject = async (page) => {
  await expect(page.getByRole('heading', { name: 'Crear Nuevo Despiece' })).toBeVisible();
  await expect(page.locator('#detalle-0')).toHaveValue(/D1-005/);
};

const saveProject = async (page) => {
  await page.getByRole('button', { name: /Mas opciones/ }).click();
  const alertPromise = page.waitForEvent('dialog');
  const clickPromise = page.getByRole('button', { name: /Guardar Despiece/ }).click();
  const alert = await alertPromise;
  expect(alert.type()).toBe('alert');
  expect(alert.message()).toMatch(/actualizado|guardado/i);
  await alert.accept();
  await clickPromise;
};

const openServiceEditor = async (page) => {
  await page.getByRole('button', { name: 'Menu hamburguesa' }).click();
  const navigation = page.getByRole('navigation', { name: 'Menú lateral' });
  await navigation.getByText(/Nomenclaturas \/ Servicios/).click();
  const modal = page.getByRole('dialog', { name: 'Gestión de Nomenclaturas (Servicios)' });
  await expect(modal).toBeVisible();
  return modal;
};

const closeServiceEditor = async (modal) => {
  await modal.locator('button').first().click();
  await expect(modal).toBeHidden();
};

const openPlanEditor = async (page) => {
  const detail = page.locator('#detalle-0');
  const row = detail.locator('xpath=ancestor::div[contains(@class,"filaDespiece")][1]');
  const openButton = row.getByRole('button', { name: 'Abrir plano de servicios' });
  await expect(openButton).toBeVisible();
  await openButton.click();
  const editor = page.getByRole('dialog', { name: /Plano de servicios/ });
  await expect(editor).toBeVisible();
  return editor;
};

const assertGroupedOrder = async (page) => {
  const details = await getDetails(page);
  expect(details[0]).toContain('D1-005');
  expect(details[1]).toContain('D1-005');
  expect(details[2]).toContain('D1-005');
  expect(details[3]).toContain('D2-010');
  expect(details[4]).toContain('D2-010');
  expect(details[5]).toContain('D2-010');
  expect(details[6]).toContain('pieza libre');
};

const getTableRow = (page, inputId) => page
  .locator(`#${inputId}`)
  .locator('xpath=ancestor::div[contains(@class,"filaDespiece")][1]');

const getExpectedContrastColor = (hexColor) => {
  const [red, green, blue] = hexColor.slice(1).match(/../g).map((channel) => parseInt(channel, 16) / 255);
  const toLinear = (channel) => channel <= 0.03928
    ? channel / 12.92
    : ((channel + 0.055) / 1.055) ** 2.4;
  const luminance = (0.2126 * toLinear(red)) + (0.7152 * toLinear(green)) + (0.0722 * toLinear(blue));
  return 1.05 / (luminance + 0.05) > (luminance + 0.05) / 0.05
    ? 'rgb(255, 255, 255)'
    : 'rgb(0, 0, 0)';
};

const getCellGeometry = (row, cellSelector) => row.locator(cellSelector).evaluateAll((cells) => cells.map((cell) => {
  const box = cell.getBoundingClientRect();
  return {
    text: cell.textContent.trim(),
    x: box.x,
    width: box.width,
    right: box.right
  };
}));

const assertPieceTableGeometry = async (page) => {
  const expectedHeaders = ['#', 'CANT', 'LARGO', 'ANCHO', 'DETALLE', 'ROTAR', 'L1', 'L2', 'A1', 'A2', 'ACCIONES'];
  const table = page.locator('[class*="tablaDespieceViewport"] > [class*="tablaDespiece"]');
  const header = table.locator(':scope > [class*="filaDespiece"]').first();
  const headerCells = header.locator(':scope > [class*="celdaTitulo"]');

  await expect(headerCells).toHaveCount(expectedHeaders.length);
  await expect.poll(() => headerCells.allTextContents()).toEqual(expectedHeaders);

  const headerGeometry = await getCellGeometry(header, ':scope > [class*="celdaTitulo"]');
  const ancho = headerGeometry[3];
  const detalle = headerGeometry[4];
  const acciones = headerGeometry[10];
  expect(detalle.width).toBeGreaterThan(ancho.width * 1.5);
  expect(acciones.width).toBeGreaterThanOrEqual(80);
  const tableBox = await table.boundingBox();
  const tableLayout = await table.evaluate((element) => {
    const style = getComputedStyle(element);
    const headerBox = element.querySelector(':scope > [class*="filaDespiece"]').getBoundingClientRect();
    const tableRect = element.getBoundingClientRect();
    return {
      paddingTop: style.paddingTop,
      tableTop: tableRect.top,
      headerTop: headerBox.top
    };
  });
  expect(tableLayout.paddingTop).toBe('0px');
  expect(Math.abs(tableLayout.headerTop - tableLayout.tableTop)).toBeLessThanOrEqual(1);
  const tableContentRight = Math.max(tableBox.x + tableBox.width, headerGeometry.at(-1).right);
  expect(acciones.right).toBeLessThanOrEqual(tableContentRight + 1);
  for (let index = 1; index < headerGeometry.length; index += 1) {
    expect(headerGeometry[index].x).toBeGreaterThanOrEqual(headerGeometry[index - 1].x);
  }

  const dataRow = getTableRow(page, 'cant-0');
  const dataCells = dataRow.locator(':scope > [class*="celdaDespiece"]');
  await expect(dataCells).toHaveCount(expectedHeaders.length);
  const dataGeometry = await getCellGeometry(dataRow, ':scope > [class*="celdaDespiece"]');
  expect(Math.abs(dataGeometry[4].width - detalle.width)).toBeLessThanOrEqual(2);
  expect(Math.abs(dataGeometry[3].width - ancho.width)).toBeLessThanOrEqual(2);
  for (let index = 0; index < expectedHeaders.length; index += 1) {
    expect(Math.abs(dataGeometry[index].x - headerGeometry[index].x)).toBeLessThanOrEqual(2);
  }

  await page.getByTitle('Activar colores de módulos').click();
  const moduleRow = page.getByText('D1-005', { exact: true })
    .locator('xpath=ancestor::div[contains(@class,"moduleLabelRow")][1]');
  const moduleCell = moduleRow.locator(':scope > [class*="moduleLabelCell"]');
  await expect(moduleCell).toHaveCount(1);
  const moduleGeometry = await getCellGeometry(moduleRow, ':scope > [class*="moduleLabelCell"]');
  const moduleBox = await moduleRow.boundingBox();
  const headerBox = await header.boundingBox();
  expect(Math.abs(moduleGeometry[0].x - headerGeometry[0].x)).toBeLessThanOrEqual(2);
  expect(Math.abs(moduleGeometry[0].right - headerGeometry.at(-1).right)).toBeLessThanOrEqual(2);
  expect(moduleBox.y).toBeGreaterThanOrEqual(headerBox.y + headerBox.height - 1);
};

test.describe('ADN browser workflows', () => {
  test('keeps the piece-table columns aligned at desktop and mobile widths', async ({ authenticatedPage: page }) => {
    await assertPieceTableGeometry(page);
  });

  test('configures module detection with preview, conflict cancellation, and persistence', async ({ authenticatedPage: page }) => {
    const openSettings = async () => {
      await page.getByRole('button', { name: /Configurar módulos/ }).click();
      const dialog = page.getByRole('dialog', { name: 'Configuración de detección de módulos' });
      await expect(dialog).toBeVisible();
      return dialog;
    };

    let dialog = await openSettings();
    await expect(dialog.getByLabel('Prefijos de diseño')).toHaveValue('D');
    await expect(dialog.getByLabel('Posición del identificador de grupo')).toHaveValue('afterDesign');
    await expect(dialog.getByText(/Módulo reconocido:\s*D1-005/)).toBeVisible();

    await dialog.getByLabel('Prefijos de diseño').fill('X');
    await dialog.getByLabel('Posición del identificador de grupo').selectOption('beforeDesign');
    const conflict = dialog.getByRole('alert').filter({ hasText: 'Esta configuración dejará de reconocer módulos existentes' });
    await expect(conflict).toContainText('D1-005');
    await dialog.getByRole('button', { name: 'Cancelar' }).click();
    await expect(dialog).toBeHidden();

    dialog = await openSettings();
    await dialog.getByLabel('Prefijos de diseño').fill('D');
    await dialog.getByLabel('Posición del identificador de grupo').selectOption('either');
    await expect(dialog.getByText(/Módulo reconocido:\s*D1-005/)).toBeVisible();
    await dialog.getByRole('button', { name: 'Guardar configuración' }).click();
    await expect(dialog).toBeHidden();

    await page.reload();
    await waitForProject(page);
    dialog = await openSettings();
    await expect(dialog.getByLabel('Prefijos de diseño')).toHaveValue('D');
    await expect(dialog.getByLabel('Posición del identificador de grupo')).toHaveValue('either');
    await dialog.getByRole('button', { name: 'Cancelar' }).click();
  });

  test('creates, collapses, reloads, and ungroups complete super-groups', async ({ authenticatedPage: page }) => {
    const totalBefore = await getTotalPieces(page);
    expect(totalBefore).toBe(7);

    await getRowNumberCell(page, 0).click();
    await getRowNumberCell(page, 4).click({ modifiers: ['Control'] });
    const groupButton = page.getByRole('button', { name: 'Agrupar módulos', exact: true });
    await expect(groupButton).toBeEnabled();
    await groupButton.click();

    const dialog = page.getByRole('dialog', { name: 'Agrupar módulos' });
    await expect(dialog).toBeVisible();
    await expect.poll(() => page.evaluate(() => document.activeElement?.id)).toBe('super-group-dialog');
    const preview = dialog.getByRole('list', { name: 'Módulos seleccionados' });
    await expect(preview.getByRole('listitem')).toHaveCount(2);
    await expect(preview.getByRole('listitem').nth(0)).toContainText('D1-005');
    await expect(preview.getByRole('listitem').nth(0)).toContainText('3 piezas');
    await expect(preview.getByRole('listitem').nth(1)).toContainText('D2-010');
    await expect(preview.getByRole('listitem').nth(1)).toContainText('3 piezas');

    await dialog.getByRole('button', { name: 'Confirmar agrupación' }).click();
    await expect(dialog).toBeHidden();
    const header = page.getByRole('row', { name: 'Supergrupo D1-005 + D2-010' });
    await expect(header).toBeVisible();
    await expect(header).toContainText('2 módulos · 6 filas');
    const superGroupCell = header.locator('[class*="superGroupHeaderCell"]');
    await expect(superGroupCell).toHaveCount(1);
    const superGroupCellBox = await superGroupCell.boundingBox();
    const tableBox = await page.locator('[class*="tablaDespieceViewport"] > [class*="tablaDespiece"]').boundingBox();
    expect(Math.abs(superGroupCellBox.x - tableBox.x)).toBeLessThanOrEqual(2);
    expect(Math.abs(superGroupCellBox.width - tableBox.width)).toBeLessThanOrEqual(2);
    await expect(header.locator('h4')).toHaveCSS('white-space', 'nowrap');
    await page.getByTitle('Activar colores de módulos').click();
    await expect(page.locator('[class*="moduleLabelRow"]')).toHaveCount(0);

    await getRowNumberCell(page, 0).click();
    const rowNumberStyles = await page.locator('[class*="moduleRow"]').evaluateAll((rows) => rows.map((row) => {
      const numberCell = row.querySelector(':scope > [class*="celdaDespiece"]');
      return {
        moduleColor: row.style.getPropertyValue('--module-color').trim(),
        color: getComputedStyle(numberCell).color,
        backgroundColor: getComputedStyle(numberCell).backgroundColor
      };
    }));
    const selectedRowBackground = 'rgb(26, 115, 232)';
    const coloredRowNumbers = rowNumberStyles.filter(({ moduleColor, backgroundColor }) => (
      moduleColor !== 'transparent' && backgroundColor !== selectedRowBackground
    ));
    expect(coloredRowNumbers).toHaveLength(5);
    for (const rowNumber of coloredRowNumbers) {
      expect(rowNumber.color).toBe(getExpectedContrastColor(rowNumber.moduleColor));
    }
    const selectedRowNumbers = rowNumberStyles.filter(({ backgroundColor }) => backgroundColor === selectedRowBackground);
    expect(selectedRowNumbers).toHaveLength(1);
    expect(selectedRowNumbers[0].color).toBe('rgb(255, 255, 255)');

    await assertGroupedOrder(page);
    expect(await getTotalPieces(page)).toBe(totalBefore);

    const collapseButton = page.getByRole('button', { name: 'Colapsar supergrupo D1-005 + D2-010' });
    await collapseButton.focus();
    await expect.poll(() => page.evaluate(() => document.activeElement?.getAttribute('aria-label'))).toBe('Colapsar supergrupo D1-005 + D2-010');
    await page.keyboard.press('Enter');
    const expandButton = page.getByRole('button', { name: 'Expandir supergrupo D1-005 + D2-010' });
    await expect(expandButton).toHaveAttribute('aria-expanded', 'false');
    await expect(page.locator('#detalle-0')).toHaveCount(0);
    expect(await getTotalPieces(page)).toBe(totalBefore);

    await saveProject(page);
    await page.reload();
    await waitForProject(page);
    const reloadedHeader = page.getByRole('row', { name: 'Supergrupo D1-005 + D2-010' });
    await expect(reloadedHeader).toBeVisible();
    await expect(page.getByRole('button', { name: 'Colapsar supergrupo D1-005 + D2-010' })).toHaveAttribute('aria-expanded', 'true');
    await assertGroupedOrder(page);
    expect(await getTotalPieces(page)).toBe(totalBefore);

    await page.getByRole('button', { name: 'Desagrupar supergrupo D1-005 + D2-010' }).click();
    await expect(page.getByRole('row', { name: 'Supergrupo D1-005 + D2-010' })).toHaveCount(0);
    await assertGroupedOrder(page);
    expect(await getTotalPieces(page)).toBe(totalBefore);

    await saveProject(page);
    await page.reload();
    await waitForProject(page);
    await expect(page.getByRole('row', { name: /Supergrupo/ })).toHaveCount(0);
    await assertGroupedOrder(page);
    expect(await getTotalPieces(page)).toBe(totalBefore);
  });

  test('saves, reloads, and downloads the combined service plan locally as standalone SVG', async ({ authenticatedPage: page }) => {
    const observedRemoteExportRequests = [];
    page.on('request', (request) => {
      const url = request.url();
      if (/(?:127\.0\.0\.1:9199|firebasestorage\.googleapis\.com|storage\.googleapis\.com|\/exports?(?:[/?#]|$)|\.svg(?:[?#]|$))/i.test(url)) {
        observedRemoteExportRequests.push(url);
      }
    });

    const serviceModal = await openServiceEditor(page);
    await serviceModal.getByRole('button', { name: 'Importar diccionario JSON' }).click();
    const importDialog = page.getByRole('dialog', { name: 'Importar diccionario de servicios' });
    await importDialog.locator('#service-dictionary-file').setInputFiles({
      name: 't5-edge-dictionary.json',
      mimeType: 'application/json',
      buffer: Buffer.from(JSON.stringify({
        schemaVersion: '1.0',
        dictionary: {
          id: 't5-edge-dictionary',
          name: 'Diccionario E2E T5',
          kind: 'optional-general-template',
          language: 'es',
          autoload: false,
          visibility: 'product',
          description: 'Servicios para verificar la composición T5.'
        },
        services: [
          {
            code: 'SENCHACURVA',
            name: 'ENCHAPE CURVO',
            description: 'Enchape curvo.',
            aliases: ['sencha curva'],
            chargeType: 'unidad',
            measurementBasis: 'unit',
            active: true,
            requiresReview: false,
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
                  id: 'chamfer',
                  label: 'Chaflán',
                  primitive: 'chamfer',
                  parameters: [
                    { id: 'size', label: 'Tamaño', kind: 'length', unit: 'mm', required: true }
                  ]
                }
              ]
            }
          },
          {
            code: 'CSCURVA1',
            name: 'CURVA',
            description: 'Curva.',
            aliases: ['curva'],
            chargeType: 'unidad',
            measurementBasis: 'unit',
            active: true,
            requiresReview: false,
            planProfile: {
              scope: 'surface',
              mode: 'selectable',
              geometries: [
                {
                  id: 'circle',
                  label: 'Círculo',
                  primitive: 'circle',
                  parameters: [
                    { id: 'diameter', label: 'Diámetro', kind: 'diameter', unit: 'mm', required: true }
                  ]
                },
                {
                  id: 'chamfer',
                  label: 'Chaflán',
                  primitive: 'chamfer',
                  parameters: [
                    { id: 'size', label: 'Tamaño', kind: 'length', unit: 'mm', required: true }
                  ]
                }
              ]
            }
          },
          {
            code: 'ENCHAPECANTO',
            name: 'ENCHAPE MANUAL',
            description: 'Tratamiento manual de cantos.',
            aliases: ['base'],
            chargeType: 'unidad',
            measurementBasis: 'selected-sides',
            active: true,
            requiresReview: false,
            planProfile: {
              scope: 'edge',
              mode: 'selectable',
              geometries: [
                {
                  id: 'edge-treatment',
                  label: 'Tratamiento de canto',
                  primitive: 'edge-treatment',
                  parameters: []
                }
              ]
            }
          }
        ]
      }))
    });
    await expect(importDialog).toContainText('ENCHAPECANTO');
    await importDialog.getByRole('button', { name: 'Confirmar y reemplazar catálogo' }).click();
    await expect(importDialog).toBeHidden();
    await closeServiceEditor(serviceModal);

    let editor = await openPlanEditor(page);
    const editorZIndex = await editor.evaluate((element) => Number(getComputedStyle(element).zIndex));
    const appFooterZIndex = await page.locator('[class*="footerDespiece"]').evaluate(
      (element) => Number(getComputedStyle(element).zIndex)
    );
    expect(editorZIndex).toBeGreaterThan(appFooterZIndex);
    const serviceSelect = editor.locator('select').first();
    const geometrySelect = editor.getByRole('combobox', { name: 'Geometría' });

    await expect(serviceSelect.locator('option')).toHaveCount(3);
    await serviceSelect.selectOption({ label: 'SENCHACURVA' });
    await expect(serviceSelect.locator('option:checked')).toHaveText('SENCHACURVA');
    await editor.getByRole('button', { name: /crear contorno de pieza/i }).click();
    const contourEditor = editor.getByTestId('piece-contour-editor');
    await contourEditor.getByLabel('Forma de la pieza').selectOption('l-shape');
    await contourEditor.getByRole('spinbutton', { name: /ancho del recorte/i }).fill('180');
    await contourEditor.getByRole('spinbutton', { name: /profundidad del recorte/i }).fill('120');
    await contourEditor.getByRole('button', { name: /guardar contorno/i }).click();

    await geometrySelect.selectOption('rounded-corners');
    await editor.getByLabel('Radio (mm)').fill('37');
    await expect(editor.getByRole('group', { name: /líneas de canto para tratamiento de borde/i })).toHaveCount(0);

    await serviceSelect.selectOption({ label: 'ENCHAPECANTO' });
    const edgeGroup = editor.getByRole('group', { name: /líneas de canto para tratamiento de borde/i });
    await edgeGroup.getByLabel(/segmento s-2/i).check();
    await expect(editor.getByRole('button', { name: 'Aplicar plano' })).toBeDisabled();

    await serviceSelect.selectOption({ label: 'CSCURVA1' });
    await geometrySelect.selectOption('circle');
    await editor.getByLabel('Diámetro (mm)').fill('120');
    await serviceSelect.selectOption({ label: 'SENCHACURVA' });
    await expect(geometrySelect).toHaveValue('rounded-corners');
    await expect(editor.getByLabel('Radio (mm)')).toHaveValue('37');
    await expect(editor.getByRole('button', { name: 'Aplicar plano' })).toBeEnabled();

    await editor.getByRole('button', { name: 'Aplicar plano' }).click();
    await expect(editor).toBeHidden();
    await saveProject(page);

    await page.reload();
    await waitForProject(page);
    editor = await openPlanEditor(page);
    await expect(editor.locator('svg')).toHaveAttribute('data-piece-length-mm', '800');
    await expect(editor.locator('svg')).toHaveAttribute('data-piece-width-mm', '300');
    await expect(editor.locator('[data-testid="service-plan-piece-contour"]')).toHaveCount(1);
    await expect(editor.locator('[data-testid="service-plan-geometry-rounded-corners"]')).toHaveCount(1);
    await expect(editor.locator('[data-testid="service-plan-geometry-circle"]')).toHaveCount(1);
    await expect(editor.locator('[data-testid="service-plan-edge-selection"]')).toHaveCount(1);
    await expect(editor.locator('[data-radius-mm="37"]')).toHaveCount(1);

    await editor.locator('select').first().selectOption({ label: 'ENCHAPECANTO' });
    const reloadedEdgeGroup = editor.getByRole('group', { name: /líneas de canto para tratamiento de borde/i });
    await expect(reloadedEdgeGroup).toBeVisible();
    await expect(reloadedEdgeGroup.getByRole('checkbox', { name: /segmento s-2/i })).toBeChecked();
    await editor.locator('select').first().selectOption({ label: 'CSCURVA1' });
    await expect(editor.getByRole('combobox', { name: 'Geometría' })).toHaveValue('circle');
    await expect(editor.getByLabel('Diámetro (mm)')).toHaveValue('120');
    await editor.locator('select').first().selectOption({ label: 'SENCHACURVA' });
    await expect(editor.getByRole('combobox', { name: 'Geometría' })).toHaveValue('rounded-corners');
    await expect(editor.getByRole('group', { name: /líneas de canto para tratamiento de borde/i })).toHaveCount(0);

    const downloadPromise = page.waitForEvent('download');
    await editor.getByRole('button', { name: 'Descargar SVG' }).click();
    const download = await downloadPromise;
    expect(download.url()).toMatch(/^blob:/);
    expect(download.suggestedFilename()).toBe('plano-servicios-base-d1-005-pieza-sencha-curva-curva.svg');
    const downloadedPath = await download.path();
    expect(downloadedPath).toBeTruthy();
    const svg = await fs.readFile(downloadedPath, 'utf8');

    expect(svg).toMatch(/^<\?xml version="1\.0" encoding="UTF-8"\?>\s*<svg\b/i);
    expect((svg.match(/<svg\b/gi) || [])).toHaveLength(1);
    expect((svg.match(/<\/svg>/gi) || [])).toHaveLength(1);
    expect(svg).toContain('xmlns="http://www.w3.org/2000/svg"');
    expect(svg).toContain('width="520"');
    expect(svg).toContain('height="400"');
    expect(svg).toContain('viewBox="0 0 520 400"');
    expect(svg).toContain('data-piece-length-mm="800"');
    expect(svg).toContain('data-piece-width-mm="300"');
    expect(svg).toContain('800 mm');
    expect(svg).toContain('300 mm');
    expect((svg.match(/data-geometry-primitive="rounded-corners"/g) || [])).toHaveLength(1);
    expect((svg.match(/data-geometry-primitive="circle"/g) || [])).toHaveLength(1);
    expect((svg.match(/data-testid="service-plan-edge-selection-s-2"/g) || [])).toHaveLength(1);
    expect(svg).toContain('data-radius-mm="37"');
    expect(svg).not.toMatch(/<html|<body|<script|<link/i);
    expect(svg).not.toMatch(/(?:href|xlink:href)="https?:/i);
    await expect(editor.getByRole('status')).toContainText('SVG descargado.');
    expect(observedRemoteExportRequests).toEqual([]);
  });

  test('persists service aliases and counts non-overlapping details in an accessible summary', async ({ authenticatedPage: page }, testInfo) => {
    const modal = await openServiceEditor(page);
    const aliasInput = modal.getByLabel('Alias del servicio');
    await modal.getByPlaceholder('Nombre Original (ej: Calado)').fill('Servicio en conflicto');
    await modal.getByPlaceholder('Nomenclatura (ej: CAL)').fill('E2ECONFLICT');
    await aliasInput.fill('sencha curva');

    const collisionDialogPromise = page.waitForEvent('dialog');
    const addConflictPromise = modal.getByRole('button', { name: 'Agregar', exact: true }).click();
    const collisionDialog = await collisionDialogPromise;
    expect(collisionDialog.type()).toBe('alert');
    expect(collisionDialog.message()).toMatch(/alias|servicios/i);
    expect(collisionDialog.message()).toContain('sencha curva');
    await collisionDialog.dismiss();
    await addConflictPromise;

    await modal.getByPlaceholder('Nombre Original (ej: Calado)').fill('Servicio persistido');
    await modal.getByPlaceholder('Nomenclatura (ej: CAL)').fill('E2EPERSIST');
    await aliasInput.fill('persistido');
    await modal.getByRole('button', { name: 'Agregar', exact: true }).click();
    await expect(modal).toContainText('E2EPERSIST');
    await expect(modal).toContainText('persistido');
    await closeServiceEditor(modal);

    await saveProject(page);
    await page.reload();
    await waitForProject(page);
    const reloadedModal = await openServiceEditor(page);
    await expect(reloadedModal).toContainText('E2EPERSIST');
    await expect(reloadedModal).toContainText('persistido');
    await closeServiceEditor(reloadedModal);

    await expect(page.locator('#detalle-0')).toHaveValue('base D1-005 pieza sencha curva + curva');
    await expect(page.locator('#detalle-1')).toHaveValue('entrepaño D1-005 curvado naranja');
    await expect(page.locator('#detalle-4')).toHaveValue(/2Lcurva/);

    const summary = page.getByRole('region', { name: 'Conteo de Servicios' });
    await expect(summary).toBeVisible();
    await expect(summary.getByRole('listitem')).toHaveCount(POSITIVE_SERVICE_NOMENCLATURES.length);
    await expect(summary.getByRole('listitem').filter({ hasText: '(SENCHACURVA)' })).toContainText('1');
    await expect(summary.getByRole('listitem').filter({ hasText: '(CSCURVA1)' })).toContainText('4');
    await expect(summary.getByRole('listitem').filter({ hasText: '(SRNAR000)' })).toHaveCount(0);

    for (const nomenclature of POSITIVE_SERVICE_NOMENCLATURES) {
      const item = summary.getByRole('listitem').filter({ hasText: `(${nomenclature})` });
      await expect(item).toHaveCount(1);
      await item.scrollIntoViewIfNeeded();
      await expect(item).toBeVisible();
    }

    await summary.focus();
    await expect.poll(() => page.evaluate(() => document.activeElement?.getAttribute('aria-labelledby'))).toBe('service-summary-heading');
    await summary.press('Home');
    await expect.poll(() => summary.evaluate((element) => element.scrollTop)).toBe(0);
    const beforeScroll = await summary.evaluate((element) => ({
      scrollTop: element.scrollTop,
      scrollHeight: element.scrollHeight,
      clientHeight: element.clientHeight
    }));
    expect(beforeScroll.scrollHeight).toBeGreaterThan(beforeScroll.clientHeight);
    await summary.press('PageDown');
    await expect.poll(() => summary.evaluate((element) => element.scrollTop)).toBeGreaterThan(beforeScroll.scrollTop);

    const summaryPanel = page.getByRole('heading', { name: 'Resumen del Despiece' }).locator('..');
    const summaryPosition = await summaryPanel.evaluate((element) => getComputedStyle(element).position);
    expect(summaryPosition).toBe(testInfo.project.name === 'chromium-mobile' ? 'static' : 'sticky');
    if (testInfo.project.name === 'chromium-mobile') {
      const projectInfo = page.locator('#cliente').locator('xpath=ancestor::div[contains(@class,"projectInfo")]');
      await expect.poll(() => projectInfo.evaluate((element) => getComputedStyle(element).flexWrap)).toBe('wrap');
    }
  });
});
