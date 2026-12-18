import React, { useId } from 'react';
import { renderGeometryTemplate } from '../../utils/geometryTemplateRendering';
import styles from './GeometryTemplatePreview.module.css';

const safeId = (value) => String(value || 'template').replace(/[^A-Za-z0-9_-]/g, '-');

const activateFromKeyboard = (event, callback, id) => {
  if (event.key !== 'Enter' && event.key !== ' ') return;
  event.preventDefault();
  callback?.(id);
};

const getClassName = (...names) => names.filter(Boolean).join(' ');

const combineCallbacks = (...callbacks) => {
  const uniqueCallbacks = [...new Set(callbacks.filter((callback) => typeof callback === 'function'))];
  if (!uniqueCallbacks.length) return null;
  return (id) => uniqueCallbacks.forEach((callback) => callback(id));
};

const GeometryTemplatePreview = ({
  template,
  widthMm = 1000,
  heightMm = 700,
  physicalWidthMm,
  physicalHeightMm,
  viewport,
  className = '',
  selectedSegmentId,
  focusedSegmentId,
  selectedHandleId,
  focusedHandleId,
  onSegmentSelect,
  onSegmentClick,
  onSegmentFocus,
  onSegmentBlur,
  onHandleSelect,
  onHandleClick,
  onHandleFocus,
  onHandleBlur
}) => {
  const instanceId = safeId(useId());
  const result = renderGeometryTemplate(template, {
    widthMm: physicalWidthMm ?? widthMm,
    heightMm: physicalHeightMm ?? heightMm,
    viewport
  });

  if (!result.ok) {
    const unsupported = result.status === 'unsupported';
    const message = unsupported ? 'Geometría no soportada.' : 'Geometría inválida.';
    return (
      <div
        aria-label={unsupported ? 'Vista previa de geometría no soportada' : 'Vista previa de geometría inválida'}
        className={getClassName(styles.emptyState, className)}
        data-status={result.status}
        role="status"
      >
        <strong>{message}</strong>
        <span>No se puede mostrar esta plantilla sin modificar sus datos.</span>
      </div>
    );
  }

  const templateLabel = template?.name || template?.id || 'geometría';
  const idPrefix = `geometry-template-preview-${safeId(template?.id)}-${instanceId}`;
  const titleId = `${idPrefix}-title`;
  const descriptionId = `${idPrefix}-description`;
  const segmentCallback = combineCallbacks(onSegmentSelect, onSegmentClick);
  const handleCallback = combineCallbacks(onHandleSelect, onHandleClick);
  const segmentsInteractive = Boolean(segmentCallback);
  const handlesInteractive = Boolean(handleCallback);
  const interactive = segmentsInteractive || handlesInteractive;
  const hitStrokeWidth = 44;

  const renderSegment = (segment) => {
    const selected = segment.id === selectedSegmentId;
    const focused = segment.id === focusedSegmentId;
    const segmentClassName = getClassName(
      styles.segment,
      selected && styles.selected,
      focused && styles.focused
    );
    const segmentProps = segmentsInteractive
      ? {
        'aria-label': segment.ariaLabel,
        'data-hit-target': '44px',
        'data-hit-segment-id': segment.id,
        className: styles.hitArea,
        onBlur: () => onSegmentBlur?.(segment.id),
        onClick: () => segmentCallback?.(segment.id),
        onFocus: () => onSegmentFocus?.(segment.id),
        onKeyDown: (event) => activateFromKeyboard(event, segmentCallback, segment.id),
        role: 'button',
        tabIndex: 0
      }
      : {};

    return (
      <g key={segment.id}>
        <path
          className={segmentClassName}
          d={segment.path}
          data-focused={focused ? 'true' : 'false'}
          data-segment-id={segment.id}
          data-testid={`geometry-template-segment-${segment.id}`}
          data-selected={selected ? 'true' : 'false'}
          fill="none"
        />
        {segmentsInteractive && (
          <path
            {...segmentProps}
            d={segment.path}
            fill="none"
            strokeWidth={hitStrokeWidth}
            vectorEffect="non-scaling-stroke"
          />
        )}
      </g>
    );
  };

  const renderHandles = () => {
    if (result.kind !== 'piece-contour') return null;
    if (!handlesInteractive && !selectedHandleId && !focusedHandleId) return null;
    return result.points.map((point) => {
      const selected = point.id === selectedHandleId;
      const focused = point.id === focusedHandleId;
      const handleProps = handlesInteractive
        ? {
          'aria-label': `Punto ${point.id}`,
          'data-focused': focused ? 'true' : 'false',
          'data-selected': selected ? 'true' : 'false',
          'data-testid': `geometry-template-handle-hit-${point.id}`,
          className: styles.handleHitArea,
          onBlur: () => onHandleBlur?.(point.id),
          onClick: () => handleCallback?.(point.id),
          onFocus: () => onHandleFocus?.(point.id),
          onKeyDown: (event) => activateFromKeyboard(event, handleCallback, point.id),
          role: 'button',
          tabIndex: 0
        }
        : {};
      return (
        <g key={point.id}>
          <circle
            className={getClassName(
              styles.handle,
              selected && styles.selected,
              focused && styles.focused
            )}
            cx={point.x}
            cy={point.y}
            data-focused={focused ? 'true' : 'false'}
            data-handle-id={point.id}
            data-selected={selected ? 'true' : 'false'}
            data-testid={`geometry-template-handle-${point.id}`}
            r="5"
          />
          {handlesInteractive && (
            <circle
              {...handleProps}
              cx={point.x}
              cy={point.y}
              fill="transparent"
              pointerEvents="all"
              r="1"
              stroke="transparent"
              strokeWidth={hitStrokeWidth}
              vectorEffect="non-scaling-stroke"
            />
          )}
        </g>
      );
    });
  };

  return (
    <svg
      aria-describedby={descriptionId}
      aria-labelledby={titleId}
      className={getClassName(styles.preview, className)}
      data-template-id={result.templateId}
      data-template-kind={result.kind}
      height="auto"
      preserveAspectRatio="xMidYMid meet"
      role={interactive ? 'group' : 'img'}
      viewBox={result.viewBox}
      width="100%"
    >
      <title id={titleId}>Vista previa de {templateLabel}</title>
      <desc id={descriptionId}>
        {result.kind === 'piece-contour'
          ? `Contorno cerrado de ${result.points.length} puntos, con segmentos seleccionables.`
          : `Geometría ${result.primitive} de ${result.widthMm} por ${result.heightMm} milímetros.`}
      </desc>
      <g aria-label={result.kind === 'piece-contour' ? 'Contorno de la pieza' : `Geometría ${result.primitive}`}>
        {result.kind === 'piece-contour' && (
          <path
            className={styles.contour}
            d={result.path}
            data-closed="true"
            data-testid="geometry-template-contour"
            fillRule="evenodd"
          />
        )}
        {result.kind === 'service-geometry' && result.primitive === 'circle' && (
          <circle
            className={styles.serviceGeometry}
            cx={result.geometry.cx}
            cy={result.geometry.cy}
            data-geometry-primitive="circle"
            data-testid="geometry-template-service-circle"
            r={result.geometry.r}
          />
        )}
        {result.kind === 'service-geometry' && result.primitive !== 'circle' && (
          <path
            className={styles.serviceGeometry}
            d={result.path}
            data-geometry-primitive={result.primitive}
            data-testid={`geometry-template-service-${result.primitive}`}
          />
        )}
        {result.segments.map(renderSegment)}
        {renderHandles()}
      </g>
    </svg>
  );
};

export { GeometryTemplatePreview };
export default GeometryTemplatePreview;
