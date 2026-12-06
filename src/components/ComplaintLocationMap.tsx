import React, { useEffect, useRef } from 'react';
import L from 'leaflet';
import 'leaflet/dist/leaflet.css';
import { Crosshair, Loader2, MapPin } from 'lucide-react';

interface ComplaintLocationMapProps {
  latitude: number | null;
  longitude: number | null;
  accuracyMeters: number | null;
  gpsSource: 'gps' | 'adjusted' | 'preset' | null;
  gpsFocusTick: number;
  locationAddress: string;
  isGeocoding: boolean;
  onMarkerPositionChange: (lat: number, lng: number) => void;
}

const GREEN_PIN_ICON = L.divIcon({
  className: '',
  html: `
    <div style="width:30px;height:38px;display:flex;align-items:center;justify-content:center;filter:drop-shadow(0 3px 6px rgba(6,95,70,0.35));cursor:grab;">
      <svg xmlns="http://www.w3.org/2000/svg" width="30" height="38" viewBox="0 0 30 38" fill="none">
        <path d="M15 1C7.268 1 1 7.268 1 15c0 9.78 11.96 20.66 13.32 21.86a1 1 0 0 0 1.36 0C17.04 35.66 29 24.78 29 15 29 7.268 22.732 1 15 1Z" fill="#059669" stroke="#ffffff" stroke-width="2"/>
        <circle cx="15" cy="14.5" r="5" fill="#ffffff"/>
      </svg>
    </div>
  `,
  iconSize: [30, 38],
  iconAnchor: [15, 38],
});

export const ComplaintLocationMap: React.FC<ComplaintLocationMapProps> = ({
  latitude,
  longitude,
  accuracyMeters,
  gpsSource,
  gpsFocusTick,
  locationAddress,
  isGeocoding,
  onMarkerPositionChange,
}) => {
  const hasCoords =
    typeof latitude === 'number' &&
    typeof longitude === 'number' &&
    Number.isFinite(latitude) &&
    Number.isFinite(longitude);

  const mapContainerRef = useRef<HTMLDivElement>(null);
  const mapRef = useRef<L.Map | null>(null);
  const markerRef = useRef<L.Marker | null>(null);
  const circleRef = useRef<L.Circle | null>(null);
  const onPositionChangeRef = useRef(onMarkerPositionChange);
  const lastFocusTickRef = useRef<number>(-1);

  useEffect(() => {
    onPositionChangeRef.current = onMarkerPositionChange;
  }, [onMarkerPositionChange]);

  useEffect(() => {
    if (!hasCoords || !mapContainerRef.current) {
      if (mapRef.current) {
        mapRef.current.remove();
        mapRef.current = null;
        markerRef.current = null;
        circleRef.current = null;
      }
      return;
    }

    const latLng: L.LatLngExpression = [latitude!, longitude!];

    if (!mapRef.current) {
      const map = L.map(mapContainerRef.current, {
        center: latLng,
        zoom: 17,
        zoomControl: true,
      });

      L.tileLayer('https://{s}.tile.openstreetmap.org/{z}/{x}/{y}.png', {
        attribution: '&copy; OpenStreetMap contributors',
        maxZoom: 19,
      }).addTo(map);

      const marker = L.marker(latLng, {
        icon: GREEN_PIN_ICON,
        draggable: true,
        title: 'Drag pin to fine-tune waste site location',
      }).addTo(map);

      marker.on('dragend', () => {
        const pos = marker.getLatLng();
        onPositionChangeRef.current(
          Number(pos.lat.toFixed(6)),
          Number(pos.lng.toFixed(6))
        );
      });

      map.on('click', (ev: L.LeafletMouseEvent) => {
        onPositionChangeRef.current(
          Number(ev.latlng.lat.toFixed(6)),
          Number(ev.latlng.lng.toFixed(6))
        );
      });

      mapRef.current = map;
      markerRef.current = marker;
      lastFocusTickRef.current = gpsFocusTick;

      setTimeout(() => {
        map.invalidateSize();
      }, 60);
    } else {
      markerRef.current?.setLatLng(latLng);
      if (lastFocusTickRef.current !== gpsFocusTick) {
        mapRef.current.setView(latLng, Math.max(mapRef.current.getZoom(), 17), {
          animate: true,
        });
        lastFocusTickRef.current = gpsFocusTick;
      } else {
        mapRef.current.panTo(latLng, { animate: true });
      }
    }

    if (circleRef.current) {
      circleRef.current.remove();
      circleRef.current = null;
    }
    if (
      mapRef.current &&
      typeof accuracyMeters === 'number' &&
      Number.isFinite(accuracyMeters) &&
      accuracyMeters > 0
    ) {
      circleRef.current = L.circle(latLng, {
        radius: accuracyMeters,
        color: '#059669',
        fillColor: '#10b981',
        fillOpacity: 0.12,
        weight: 1.5,
      }).addTo(mapRef.current);
    }
  }, [hasCoords, latitude, longitude, accuracyMeters, gpsFocusTick]);

  useEffect(() => {
    return () => {
      if (mapRef.current) {
        mapRef.current.remove();
        mapRef.current = null;
        markerRef.current = null;
        circleRef.current = null;
      }
    };
  }, []);

  if (!hasCoords) {
    return (
      <div className="rounded-2xl border border-dashed border-slate-300 bg-slate-50/80 p-4 text-center space-y-1.5">
        <div className="w-9 h-9 rounded-xl bg-emerald-50 border border-emerald-200 text-emerald-700 flex items-center justify-center mx-auto">
          <MapPin className="w-4 h-4" />
        </div>
        <p className="text-xs font-bold text-slate-800">OpenStreetMap Pin Not Set Yet</p>
        <p className="text-[11px] text-slate-500 max-w-sm mx-auto">
          Click <span className="font-semibold text-emerald-700">Detect My Current Location</span> above to read your live GPS coordinates and pin the waste site on OpenStreetMap.
        </p>
      </div>
    );
  }

  return (
    <div className="rounded-2xl border border-slate-200 overflow-hidden bg-white shadow-xs">
      <div className="px-3.5 py-2.5 bg-emerald-50/70 border-b border-emerald-100 flex flex-wrap items-center justify-between gap-2 text-[11px]">
        <div className="flex items-center gap-2 flex-wrap">
          <span className="inline-flex items-center gap-1 px-2 py-0.5 rounded bg-emerald-700 text-white font-bold">
            <Crosshair className="w-3 h-3" />
            <span>
              {gpsSource === 'adjusted'
                ? 'Adjusted Pin'
                : gpsSource === 'preset'
                  ? 'Registered Site'
                  : 'Live GPS'}
            </span>
          </span>
          <span className="font-mono font-bold text-slate-800 tabular-nums">
            Lat: {latitude!.toFixed(6)}, Lng: {longitude!.toFixed(6)}
          </span>
          {accuracyMeters !== null && Number.isFinite(accuracyMeters) && (
            <span className="font-mono text-emerald-800 bg-white border border-emerald-200 px-1.5 py-0.5 rounded">
              ±{accuracyMeters.toFixed(1)}m
            </span>
          )}
        </div>
        {isGeocoding && (
          <span className="inline-flex items-center gap-1 text-emerald-800 font-semibold">
            <Loader2 className="w-3 h-3 animate-spin" />
            <span>Resolving address...</span>
          </span>
        )}
      </div>

      <div
        ref={mapContainerRef}
        className="h-60 sm:h-64 w-full relative z-0 bg-slate-100"
      />

      <div className="px-3.5 py-2 bg-slate-50 border-t border-slate-200 flex flex-wrap items-center justify-between gap-2 text-[11px] text-slate-600">
        <span>Drag the green pin or click on OpenStreetMap to adjust the waste location.</span>
        {locationAddress && (
          <span className="font-medium text-slate-700 truncate max-w-full" title={locationAddress}>
            Address: {locationAddress}
          </span>
        )}
      </div>
    </div>
  );
};
