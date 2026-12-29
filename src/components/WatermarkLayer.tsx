import { useEffect, useMemo, useState } from 'react';
import {
  buildWatermarkLines,
  buildWatermarkSvgDataUri,
  formatWatermarkTimestamp,
  getWatermarkConfigFromEnv,
  type WatermarkConfig,
  type WatermarkIdentity,
} from '../utils/watermark';

export interface WatermarkLayerProps {
  watermark?: WatermarkIdentity;
  scopeLabel?: string;
  config?: Partial<WatermarkConfig>;
  className?: string;
  printGlobal?: boolean;
}

export function WatermarkLayer({
  watermark,
  scopeLabel,
  config,
  className = '',
  printGlobal = false,
}: WatermarkLayerProps) {
  const [timestamp, setTimestamp] = useState(() => formatWatermarkTimestamp());

  useEffect(() => {
    const timer = window.setInterval(() => {
      setTimestamp(formatWatermarkTimestamp());
    }, 60_000);
    return () => {
      window.clearInterval(timer);
    };
  }, []);

  const mergedConfig = useMemo<WatermarkConfig>(() => {
    const envCfg = getWatermarkConfigFromEnv();
    return {
      enabled: config?.enabled ?? envCfg.enabled,
      label: config?.label ?? envCfg.label,
      opacity: config?.opacity ?? envCfg.opacity,
    };
  }, [config?.enabled, config?.label, config?.opacity]);

  const bgImage = useMemo(() => {
    if (!mergedConfig.enabled || !watermark) {
      return '';
    }
    const lines = buildWatermarkLines({
      userIdentity: watermark.userIdentity,
      sessionCode: watermark.sessionCode,
      timestamp,
      label: mergedConfig.label,
      scopeLabel,
    });
    return `url("${buildWatermarkSvgDataUri(lines)}")`;
  }, [
    mergedConfig.enabled,
    mergedConfig.label,
    scopeLabel,
    timestamp,
    watermark?.sessionCode,
    watermark?.userIdentity,
  ]);

  if (!mergedConfig.enabled || !watermark || !bgImage) {
    return null;
  }

  return (
    <div
      aria-hidden="true"
      data-testid={printGlobal ? 'watermark-print-global' : 'watermark-layer'}
      className={
        printGlobal
          ? `watermark-layer watermark-print-global ${className}`
          : `watermark-layer pointer-events-none select-none absolute inset-0 z-20 overflow-hidden rounded-[inherit] ${className}`
      }
      style={{
        backgroundImage: bgImage,
        opacity: mergedConfig.opacity,
      }}
    />
  );
}
