import React from 'react';
import { MapPin, Navigation } from 'lucide-react';
import { useTranslation } from '../contexts/LanguageContext';

interface LocationMapPreviewProps {
  latitude: number | null;
  longitude: number | null;
  locationText: string;
  compact?: boolean;
}

export const LocationMapPreview: React.FC<LocationMapPreviewProps> = ({
  latitude,
  longitude,
  locationText,
  compact = false,
}) => {
  const { t } = useTranslation();

  const hasValidCoords =
    typeof latitude === 'number' &&
    typeof longitude === 'number' &&
    Number.isFinite(latitude) &&
    Number.isFinite(longitude);

  // Safe bounding box for OpenStreetMap embed
  const lat = hasValidCoords ? latitude! : 12.9716;
  const lng = hasValidCoords ? longitude! : 77.5946;
  const delta = 0.006;
  const bbox = `${(lng - delta).toFixed(5)},${(lat - delta).toFixed(5)},${(lng + delta).toFixed(5)},${(lat + delta).toFixed(5)}`;
  const osmUrl = `https://www.openstreetmap.org/export/embed.html?bbox=${encodeURIComponent(bbox)}&layer=mapnik&marker=${lat.toFixed(5)},${lng.toFixed(5)}`;
  const navUrl = hasValidCoords
    ? `https://www.openstreetmap.org/directions?engine=fossgis_osrm_car&route=%3B${lat.toFixed(6)}%2C${lng.toFixed(6)}#map=17/${lat.toFixed(6)}/${lng.toFixed(6)}`
    : `https://www.openstreetmap.org/search?query=${encodeURIComponent(locationText)}`;

  return (
    <div className="rounded-2xl border border-slate-200 overflow-hidden bg-slate-50">
      <div className="px-3.5 py-2.5 bg-white border-b border-slate-200 flex items-center justify-between gap-2 flex-wrap text-xs">
        <div className="flex items-center gap-1.5 font-semibold text-slate-800 min-w-0">
          <MapPin className="w-3.5 h-3.5 text-emerald-600 shrink-0" />
          <span className="truncate">{t('collectorMapPreview')}</span>
          {hasValidCoords && (
            <span className="font-mono text-[10px] text-slate-500 tabular-nums shrink-0">
              ({lat.toFixed(4)}, {lng.toFixed(4)})
            </span>
          )}
        </div>
        <a
          href={navUrl}
          target="_blank"
          rel="noopener noreferrer"
          className="inline-flex items-center gap-1.5 px-3 py-1 rounded-lg bg-emerald-600 hover:bg-emerald-700 text-white font-bold text-[11px] transition-colors shrink-0"
        >
          <Navigation className="w-3 h-3" />
          <span>{t('collectorNavigateMap')}</span>
        </a>
      </div>
      <div className={compact ? 'h-40 w-full relative bg-slate-100' : 'h-52 w-full relative bg-slate-100'}>
        <iframe
          title={`Map for ${locationText}`}
          src={osmUrl}
          className="w-full h-full border-0"
          loading="lazy"
          referrerPolicy="no-referrer"
        />
      </div>
    </div>
  );
};
