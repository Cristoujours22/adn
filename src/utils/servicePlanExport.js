const SVG_NAMESPACE = 'http://www.w3.org/2000/svg';
const DEFAULT_FILENAME = 'plano-servicios.svg';
const MISSING_SVG_ERROR = 'No se pudo descargar el plano SVG porque el plano no está renderizado.';
const EXPORT_ERROR = 'No se pudo descargar el plano SVG.';

const isSvgElement = (element) => {
  const nodeName = String(element?.localName || element?.nodeName || '').toLowerCase();
  return nodeName === 'svg';
};

const makeStandaloneSvg = (serializedSvg) => {
  const source = String(serializedSvg || '').trim();
  const svgStart = source.search(/<svg(?:\s|>)/i);
  if (svgStart < 0) throw new Error('Serialized value is not an SVG.');

  const openingTagEnd = source.indexOf('>', svgStart);
  if (openingTagEnd < 0) throw new Error('Serialized SVG is incomplete.');

  let standaloneSvg = source;
  const openingTag = source.slice(svgStart, openingTagEnd + 1);
  if (!/\sxmlns\s*=/.test(openingTag)) {
    const namespacedOpeningTag = openingTag.replace(
      /^<svg\b/i,
      `<svg xmlns="${SVG_NAMESPACE}"`
    );
    standaloneSvg = `${source.slice(0, svgStart)}${namespacedOpeningTag}${source.slice(openingTagEnd + 1)}`;
  }

  return /^<\?xml\b/i.test(standaloneSvg)
    ? standaloneSvg
    : `<?xml version="1.0" encoding="UTF-8"?>\n${standaloneSvg}`;
};

const normalizeFilename = (filename) => {
  const candidate = String(filename || DEFAULT_FILENAME)
    .normalize('NFD')
    .replace(/[\u0300-\u036f]/g, '')
    .trim()
    .replace(/[^a-zA-Z0-9._-]+/g, '-')
    .replace(/^[.-]+|[.-]+$/g, '');
  const safeCandidate = candidate || DEFAULT_FILENAME;
  return safeCandidate.toLowerCase().endsWith('.svg')
    ? safeCandidate
    : `${safeCandidate}.svg`;
};

export const createServicePlanFilename = (detail) => {
  const safeDetail = String(detail || '')
    .normalize('NFD')
    .replace(/[\u0300-\u036f]/g, '')
    .toLowerCase()
    .replace(/[^a-z0-9]+/g, '-')
    .replace(/^-+|-+$/g, '');

  return `${safeDetail ? `plano-servicios-${safeDetail}` : 'plano-servicios'}.svg`;
};

export const downloadServicePlanSvg = (svgElement, filename = DEFAULT_FILENAME, platform = {}) => {
  if (!isSvgElement(svgElement)) return { ok: false, error: MISSING_SVG_ERROR };

  const XmlSerializer = platform.XMLSerializer
    || (typeof XMLSerializer === 'undefined' ? undefined : XMLSerializer);
  const BlobConstructor = platform.Blob
    || (typeof Blob === 'undefined' ? undefined : Blob);
  const Url = platform.URL
    || (typeof URL === 'undefined' ? undefined : URL);
  const documentApi = platform.document
    || (typeof document === 'undefined' ? undefined : document);
  let objectUrl = null;
  let anchor = null;

  try {
    if (typeof XmlSerializer !== 'function') throw new Error('XMLSerializer is unavailable.');
    if (typeof BlobConstructor !== 'function') throw new Error('Blob is unavailable.');
    if (!Url || typeof Url.createObjectURL !== 'function' || typeof Url.revokeObjectURL !== 'function') {
      throw new Error('Object URLs are unavailable.');
    }
    if (!documentApi?.body || typeof documentApi.createElement !== 'function') {
      throw new Error('The document is unavailable.');
    }

    const serializedSvg = makeStandaloneSvg(new XmlSerializer().serializeToString(svgElement));
    const blob = new BlobConstructor([serializedSvg], { type: 'image/svg+xml;charset=utf-8' });
    objectUrl = Url.createObjectURL(blob);
    anchor = documentApi.createElement('a');
    anchor.href = objectUrl;
    anchor.download = normalizeFilename(filename);
    anchor.setAttribute('aria-hidden', 'true');
    anchor.style.display = 'none';
    documentApi.body.appendChild(anchor);
    anchor.click();

    return { ok: true, filename: anchor.download };
  } catch {
    return { ok: false, error: EXPORT_ERROR };
  } finally {
    if (anchor) {
      if (typeof anchor.remove === 'function') anchor.remove();
      else if (typeof documentApi?.body?.removeChild === 'function') documentApi.body.removeChild(anchor);
    }
    if (objectUrl) Url.revokeObjectURL(objectUrl);
  }
};
