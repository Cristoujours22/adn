import {
  createServicePlanFilename,
  downloadServicePlanSvg
} from './servicePlanExport';

describe('servicePlanExport', () => {
  test('creates a deterministic safe Spanish filename', () => {
    expect(createServicePlanFilename('Divisor curva / módulo 2')).toBe('plano-servicios-divisor-curva-modulo-2.svg');
    expect(createServicePlanFilename('')).toBe('plano-servicios.svg');
  });

  test('serializes the rendered SVG and cleans up the temporary download resources', () => {
    const svg = { nodeName: 'svg' };
    const serializeToString = jest.fn(() => '<svg viewBox="0 0 520 400"><circle /></svg>');
    const XMLSerializerMock = jest.fn(() => ({ serializeToString }));
    const blobs = [];
    const BlobMock = jest.fn((parts, options) => {
      const blob = { parts, options };
      blobs.push(blob);
      return blob;
    });
    const anchor = {
      click: jest.fn(),
      remove: jest.fn(),
      setAttribute: jest.fn(),
      style: {}
    };
    const documentApi = {
      createElement: jest.fn(() => anchor),
      body: { appendChild: jest.fn() }
    };
    const URLApi = {
      createObjectURL: jest.fn(() => 'blob:service-plan'),
      revokeObjectURL: jest.fn()
    };

    const result = downloadServicePlanSvg(svg, 'plano-servicios.svg', {
      Blob: BlobMock,
      URL: URLApi,
      XMLSerializer: XMLSerializerMock,
      document: documentApi
    });

    expect(result).toEqual({ ok: true, filename: 'plano-servicios.svg' });
    expect(serializeToString).toHaveBeenCalledWith(svg);
    expect(blobs[0].parts[0]).toContain('<?xml version="1.0" encoding="UTF-8"?>');
    expect(blobs[0].parts[0]).toContain('xmlns="http://www.w3.org/2000/svg"');
    expect(blobs[0].parts[0]).toContain('viewBox="0 0 520 400"');
    expect(anchor.href).toBe('blob:service-plan');
    expect(anchor.download).toBe('plano-servicios.svg');
    expect(anchor.click).toHaveBeenCalledTimes(1);
    expect(anchor.remove).toHaveBeenCalledTimes(1);
    expect(URLApi.revokeObjectURL).toHaveBeenCalledWith('blob:service-plan');
  });

  test('does not download a missing or unrenderable SVG and returns an accessible Spanish error', () => {
    const XMLSerializerMock = jest.fn();
    const BlobMock = jest.fn();
    const URLApi = {
      createObjectURL: jest.fn(),
      revokeObjectURL: jest.fn()
    };
    const documentApi = {
      createElement: jest.fn(),
      body: { appendChild: jest.fn() }
    };

    const result = downloadServicePlanSvg(null, 'plano-servicios.svg', {
      Blob: BlobMock,
      URL: URLApi,
      XMLSerializer: XMLSerializerMock,
      document: documentApi
    });

    expect(result.ok).toBe(false);
    expect(result.error).toMatch(/no se pudo descargar el plano svg/i);
    expect(XMLSerializerMock).not.toHaveBeenCalled();
    expect(BlobMock).not.toHaveBeenCalled();
    expect(URLApi.createObjectURL).not.toHaveBeenCalled();
    expect(documentApi.createElement).not.toHaveBeenCalled();

    const unsupportedResult = downloadServicePlanSvg({ nodeName: 'div' }, 'plano-servicios.svg', {
      Blob: BlobMock,
      URL: URLApi,
      XMLSerializer: XMLSerializerMock,
      document: documentApi
    });

    expect(unsupportedResult.ok).toBe(false);
    expect(unsupportedResult.error).toMatch(/no se pudo descargar el plano svg/i);
    expect(XMLSerializerMock).not.toHaveBeenCalled();
  });
});
