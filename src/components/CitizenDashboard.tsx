import React, { useState, useEffect, useCallback, useRef } from 'react';
import {
  Page,
  WasteComplaint,
  OperationalNotification,
  CollectionLocation,
  ComplaintPriority,
  PhotoGpsMetadata,
} from '../types';
import { useAuth } from '../contexts/AuthContext';
import { useTranslation } from '../contexts/LanguageContext';
import { ComplaintLocationMap } from './ComplaintLocationMap';
import {
  MapPin,
  Camera,
  ImagePlus,
  Send,
  CheckCircle2,
  Clock,
  AlertCircle,
  Bell,
  Truck,
  Sparkles,
  Lock,
  Navigation,
  Check,
  RefreshCw,
  ChevronDown,
  ChevronUp,
  Phone,
  X,
  Aperture,
  Calendar,
  AlertTriangle,
} from 'lucide-react';

interface CitizenDashboardProps {
  onNavigate: (page: Page) => void;
  focusedComplaintId?: string | null;
  onClearFocusedComplaint?: () => void;
}

const CATEGORIES = ['Plastic', 'Paper', 'Metal', 'Glass', 'Organic/Wet Waste', 'Other'];
const PRIORITIES: ComplaintPriority[] = ['Low', 'Medium', 'High', 'Critical'];
const PROGRESS_STEPS = ['Submitted', 'Assigned', 'Accepted', 'In Progress', 'Completed'] as const;

interface GeolocationFix {
  latitude: number;
  longitude: number;
  accuracyMeters: number | null;
}

type GeolocationFailureReason = 'unsupported' | 'permission_denied' | 'position_unavailable' | 'timeout';

function formatGeolocationError(err: GeolocationPositionError | null, unsupported = false): {
  reason: GeolocationFailureReason;
  message: string;
} {
  if (unsupported) {
    return {
      reason: 'unsupported',
      message: 'Geolocation is not supported in this browser. Please enter the waste location address manually.',
    };
  }
  if (!err) {
    return {
      reason: 'position_unavailable',
      message: 'Unable to determine your GPS location. Please enter the address manually.',
    };
  }
  switch (err.code) {
    case err.PERMISSION_DENIED:
      return {
        reason: 'permission_denied',
        message: 'Location permission was denied. Enable browser location access or enter the waste address manually.',
      };
    case err.POSITION_UNAVAILABLE:
      return {
        reason: 'position_unavailable',
        message: 'GPS signal unavailable on this device. Move to an open area or enter the address manually.',
      };
    case err.TIMEOUT:
      return {
        reason: 'timeout',
        message: 'GPS location lookup timed out. Click Detect My Current Location to try again.',
      };
    default:
      return {
        reason: 'position_unavailable',
        message: 'Unable to retrieve GPS coordinates. Please enter the address manually.',
      };
  }
}

function formatPhotoTimestamps(timestampMs: number) {
  const d = new Date(timestampMs);
  return {
    captureDate: d.toLocaleDateString('en-IN', {
      year: 'numeric',
      month: 'short',
      day: '2-digit',
    }),
    captureTime: d.toLocaleTimeString('en-IN', {
      hour: '2-digit',
      minute: '2-digit',
      second: '2-digit',
      hour12: true,
    }),
  };
}

function compressImageDataUrl(file: File): Promise<string> {
  return new Promise((resolve, reject) => {
    const reader = new FileReader();
    reader.onerror = () => reject(new Error('Failed to read image file'));
    reader.onload = () => {
      const img = new Image();
      img.onload = () => {
        const maxDim = 960;
        let { width, height } = img;
        if (width > maxDim || height > maxDim) {
          const ratio = Math.min(maxDim / width, maxDim / height);
          width = Math.round(width * ratio);
          height = Math.round(height * ratio);
        }
        const canvas = document.createElement('canvas');
        canvas.width = width;
        canvas.height = height;
        const ctx = canvas.getContext('2d');
        if (!ctx) {
          resolve(String(reader.result));
          return;
        }
        ctx.drawImage(img, 0, 0, width, height);
        resolve(canvas.toDataURL('image/jpeg', 0.8));
      };
      img.onerror = () => resolve(String(reader.result));
      img.src = String(reader.result);
    };
    reader.readAsDataURL(file);
  });
}

export const CitizenDashboard: React.FC<CitizenDashboardProps> = ({
  onNavigate,
  focusedComplaintId,
  onClearFocusedComplaint,
}) => {
  const { user, isLoading, realtimeTick, authFetch, refreshNotifCount } = useAuth();
  const { t } = useTranslation();

  const [complaints, setComplaints] = useState<WasteComplaint[]>([]);
  const [notifications, setNotifications] = useState<OperationalNotification[]>([]);
  const [locations, setLocations] = useState<CollectionLocation[]>([]);
  const [activeTab, setActiveTab] = useState<'all' | 'completed'>('all');
  const [expandedHistoryId, setExpandedHistoryId] = useState<string | null>(null);

  const [title, setTitle] = useState('');
  const [wasteCategory, setWasteCategory] = useState('Plastic');
  const [priority, setPriority] = useState<ComplaintPriority>('Medium');
  const [zone, setZone] = useState('Zone A');
  const [presetLocationId, setPresetLocationId] = useState('');
  const [locationText, setLocationText] = useState('');
  const [latitude, setLatitude] = useState<number | null>(null);
  const [longitude, setLongitude] = useState<number | null>(null);
  const [gpsAccuracyMeters, setGpsAccuracyMeters] = useState<number | null>(null);
  const [gpsSource, setGpsSource] = useState<'gps' | 'adjusted' | 'preset' | null>(null);
  const [gpsFocusTick, setGpsFocusTick] = useState(0);
  const [description, setDescription] = useState('');
  const [photoDataUrl, setPhotoDataUrl] = useState<string | null>(null);
  const [photoMetadata, setPhotoMetadata] = useState<PhotoGpsMetadata | null>(null);

  const [isDetectingGps, setIsDetectingGps] = useState(false);
  const [isGeocodingAddress, setIsGeocodingAddress] = useState(false);
  const [gpsError, setGpsError] = useState<string | null>(null);
  const [geocodeWarning, setGeocodeWarning] = useState<string | null>(null);

  const [isCameraOpen, setIsCameraOpen] = useState(false);
  const [isCapturingPhoto, setIsCapturingPhoto] = useState(false);
  const [cameraError, setCameraError] = useState<string | null>(null);

  const [isSubmitting, setIsSubmitting] = useState(false);
  const [feedback, setFeedback] = useState<{ type: 'success' | 'error'; text: string } | null>(null);

  const galleryInputRef = useRef<HTMLInputElement>(null);
  const cameraFallbackInputRef = useRef<HTMLInputElement>(null);
  const videoRef = useRef<HTMLVideoElement>(null);
  const streamRef = useRef<MediaStream | null>(null);
  const geocodeRequestSeqRef = useRef(0);
  const complaintRefs = useRef<Record<string, HTMLDivElement | null>>({});

  const stopCamera = useCallback(() => {
    if (streamRef.current) {
      streamRef.current.getTracks().forEach((track) => track.stop());
      streamRef.current = null;
    }
    if (videoRef.current) {
      videoRef.current.srcObject = null;
    }
    setIsCameraOpen(false);
  }, []);

  useEffect(() => {
    return () => {
      if (streamRef.current) {
        streamRef.current.getTracks().forEach((track) => track.stop());
        streamRef.current = null;
      }
    };
  }, []);

  useEffect(() => {
    if (isCameraOpen && videoRef.current && streamRef.current) {
      videoRef.current.srcObject = streamRef.current;
      videoRef.current.play().catch(() => {});
    }
  }, [isCameraOpen]);

  const loadData = useCallback(async () => {
    if (!user || (user.role !== 'citizen' && user.role !== 'admin')) return;
    try {
      const [cRes, nRes, lRes] = await Promise.all([
        authFetch('/api/complaints'),
        authFetch('/api/notifications'),
        authFetch('/api/locations'),
      ]);
      if (cRes.ok) {
        const cData = await cRes.json();
        setComplaints(cData.complaints || []);
      }
      if (nRes.ok) {
        const nData = await nRes.json();
        setNotifications(nData.notifications || []);
      }
      if (lRes.ok) {
        const lData = await lRes.json();
        setLocations(lData.locations || []);
      }
    } catch {
      // non-blocking
    }
  }, [user, authFetch]);

  useEffect(() => {
    loadData();
  }, [loadData, realtimeTick]);

  useEffect(() => {
    if (focusedComplaintId) {
      setActiveTab('all');
      setExpandedHistoryId(focusedComplaintId);
      onClearFocusedComplaint?.();
    }
  }, [focusedComplaintId, onClearFocusedComplaint]);

  const reverseGeocodeCoordinates = useCallback(
    async (lat: number, lng: number): Promise<string | null> => {
      const reqSeq = ++geocodeRequestSeqRef.current;
      setIsGeocodingAddress(true);
      setGeocodeWarning(null);
      try {
        const res = await authFetch('/api/geocode/reverse', {
          method: 'POST',
          headers: { 'Content-Type': 'application/json' },
          body: JSON.stringify({ latitude: lat, longitude: lng }),
        });
        const data = await res.json().catch(() => ({}));
        if (reqSeq !== geocodeRequestSeqRef.current) {
          return null;
        }
        if (!res.ok || !data?.formattedAddress) {
          setGeocodeWarning(
            data?.error ||
              'Could not auto-resolve street address for these coordinates. Please type or refine the address manually.'
          );
          return null;
        }
        const resolvedAddress = String(data.formattedAddress).trim();
        setLocationText(resolvedAddress);
        setPhotoMetadata((prev) =>
          prev
            ? {
                ...prev,
                locationAddress: resolvedAddress,
              }
            : null
        );
        return resolvedAddress;
      } catch {
        if (reqSeq === geocodeRequestSeqRef.current) {
          setGeocodeWarning(
            'Network error while resolving street address. Coordinates are saved — you can edit the address manually.'
          );
        }
        return null;
      } finally {
        if (reqSeq === geocodeRequestSeqRef.current) {
          setIsGeocodingAddress(false);
        }
      }
    },
    [authFetch]
  );

  const requestDeviceGps = useCallback((): Promise<{
    fix: GeolocationFix | null;
    failureReason?: GeolocationFailureReason;
    failureMessage?: string;
  }> => {
    return new Promise((resolve) => {
      if (typeof navigator === 'undefined' || !navigator.geolocation) {
        const formatted = formatGeolocationError(null, true);
        resolve({
          fix: null,
          failureReason: formatted.reason,
          failureMessage: formatted.message,
        });
        return;
      }
      navigator.geolocation.getCurrentPosition(
        (pos) => {
          const lat = Number(pos.coords.latitude.toFixed(6));
          const lng = Number(pos.coords.longitude.toFixed(6));
          const acc =
            typeof pos.coords.accuracy === 'number' && Number.isFinite(pos.coords.accuracy)
              ? Math.round(pos.coords.accuracy * 10) / 10
              : null;
          resolve({
            fix: { latitude: lat, longitude: lng, accuracyMeters: acc },
          });
        },
        (err) => {
          const formatted = formatGeolocationError(err, false);
          resolve({
            fix: null,
            failureReason: formatted.reason,
            failureMessage: formatted.message,
          });
        },
        { enableHighAccuracy: true, timeout: 12000, maximumAge: 0 }
      );
    });
  }, []);

  if (isLoading) {
    return (
      <div className="max-w-5xl mx-auto px-4 py-16 text-center text-sm text-slate-500">
        {t('loadingText')}
      </div>
    );
  }

  if (!user) {
    return (
      <div className="max-w-xl mx-auto px-4 py-16">
        <div className="bg-white rounded-3xl border border-slate-200 p-8 text-center space-y-4">
          <div className="w-12 h-12 rounded-2xl bg-emerald-50 text-emerald-600 flex items-center justify-center mx-auto">
            <Lock className="w-6 h-6" />
          </div>
          <h2 className="text-xl font-bold text-slate-900">{t('citizenTitle')}</h2>
          <p className="text-sm text-slate-600">{t('authPleaseLogin')}</p>
          <button
            type="button"
            onClick={() => onNavigate('auth')}
            className="px-6 py-2.5 rounded-xl bg-emerald-600 hover:bg-emerald-700 text-white font-bold text-sm cursor-pointer"
          >
            {t('navLogin')}
          </button>
        </div>
      </div>
    );
  }

  if (user.role !== 'citizen' && user.role !== 'admin') {
    return (
      <div className="max-w-xl mx-auto px-4 py-16">
        <div className="bg-white rounded-3xl border border-rose-200 p-8 text-center space-y-3">
          <Lock className="w-8 h-8 text-rose-600 mx-auto" />
          <h2 className="text-xl font-bold text-slate-900">{t('authAccessDenied')}</h2>
          <p className="text-sm text-slate-600">{t('authAccessDeniedDesc')}</p>
        </div>
      </div>
    );
  }

  const handleDetectGps = async () => {
    setFeedback(null);
    setGpsError(null);
    setGeocodeWarning(null);
    setPresetLocationId('');
    setIsDetectingGps(true);

    const result = await requestDeviceGps();
    setIsDetectingGps(false);

    if (!result.fix) {
      setGpsError(result.failureMessage || t('gpsError'));
      return;
    }

    const { latitude: lat, longitude: lng, accuracyMeters: acc } = result.fix;
    setLatitude(lat);
    setLongitude(lng);
    setGpsAccuracyMeters(acc);
    setGpsSource('gps');
    setGpsFocusTick((prev) => prev + 1);

    const resolvedAddress = await reverseGeocodeCoordinates(lat, lng);

    // If a gallery image was already attached without GPS, update its location tag honestly
    setPhotoMetadata((prev) => {
      if (!prev || prev.source !== 'gallery') return prev;
      return {
        ...prev,
        gpsStatus: 'current_location_for_gallery',
        gpsNote:
          'Tagged with current detected complaint location; original gallery image capture location may differ.',
        latitude: lat,
        longitude: lng,
        accuracyMeters: acc,
        locationAddress: resolvedAddress || locationText.trim() || null,
      };
    });
  };

  const handleMarkerPositionChange = useCallback(
    async (newLat: number, newLng: number) => {
      setGpsError(null);
      setPresetLocationId('');
      setLatitude(newLat);
      setLongitude(newLng);
      setGpsAccuracyMeters(null);
      setGpsSource('adjusted');

      const resolvedAddress = await reverseGeocodeCoordinates(newLat, newLng);

      setPhotoMetadata((prev) => {
        if (!prev || prev.source !== 'gallery') return prev;
        return {
          ...prev,
          gpsStatus: 'current_location_for_gallery',
          gpsNote:
            'Tagged with adjusted complaint map location; original gallery image capture location may differ.',
          latitude: newLat,
          longitude: newLng,
          accuracyMeters: null,
          locationAddress: resolvedAddress || locationText.trim() || null,
        };
      });
    },
    [reverseGeocodeCoordinates, locationText]
  );

  const applyCameraPhotoWithGpsTag = async (dataUrl: string) => {
    setIsCapturingPhoto(true);
    setCameraError(null);
    const now = Date.now();
    const { captureDate, captureTime } = formatPhotoTimestamps(now);

    const gpsResult = await requestDeviceGps();
    let finalAddress = locationText.trim() || null;

    if (gpsResult.fix) {
      const { latitude: lat, longitude: lng, accuracyMeters: acc } = gpsResult.fix;
      setLatitude(lat);
      setLongitude(lng);
      setGpsAccuracyMeters(acc);
      setGpsSource('gps');
      setGpsError(null);
      setGpsFocusTick((prev) => prev + 1);

      const resolved = await reverseGeocodeCoordinates(lat, lng);
      if (resolved) {
        finalAddress = resolved;
      }

      setPhotoDataUrl(dataUrl);
      setPhotoMetadata({
        source: 'camera',
        gpsStatus: 'live_captured',
        gpsNote: 'Live GPS coordinates recorded when this waste photo was captured.',
        latitude: lat,
        longitude: lng,
        accuracyMeters: acc,
        capturedAt: now,
        captureDate,
        captureTime,
        locationAddress: finalAddress,
      });
    } else {
      const denied = gpsResult.failureReason === 'permission_denied';
      setPhotoDataUrl(dataUrl);
      setPhotoMetadata({
        source: 'camera',
        gpsStatus: denied ? 'permission_denied' : 'gps_unavailable',
        gpsNote: denied
          ? 'GPS tagging unavailable — location permission was denied.'
          : 'GPS tagging unavailable — device GPS could not be read.',
        latitude: null,
        longitude: null,
        accuracyMeters: null,
        capturedAt: now,
        captureDate,
        captureTime,
        locationAddress: finalAddress,
      });
    }
    setIsCapturingPhoto(false);
  };

  const handleOpenCamera = async () => {
    setCameraError(null);
    setFeedback(null);
    stopCamera();

    if (
      typeof navigator === 'undefined' ||
      !navigator.mediaDevices ||
      typeof navigator.mediaDevices.getUserMedia !== 'function'
    ) {
      // Fallback to native mobile/device camera capture input
      cameraFallbackInputRef.current?.click();
      return;
    }

    try {
      let stream: MediaStream;
      try {
        stream = await navigator.mediaDevices.getUserMedia({
          video: { facingMode: { ideal: 'environment' }, width: { ideal: 1280 }, height: { ideal: 720 } },
          audio: false,
        });
      } catch {
        stream = await navigator.mediaDevices.getUserMedia({ video: true, audio: false });
      }
      streamRef.current = stream;
      setIsCameraOpen(true);
    } catch {
      setCameraError(
        'Camera permission denied or no camera detected. You can use "Device Camera" or choose a photo from gallery.'
      );
      setIsCameraOpen(false);
    }
  };

  const handleCaptureFromViewfinder = async () => {
    if (!videoRef.current) return;
    const video = videoRef.current;
    const rawW = video.videoWidth || 640;
    const rawH = video.videoHeight || 480;
    const maxDim = 960;
    const ratio = rawW > maxDim || rawH > maxDim ? Math.min(maxDim / rawW, maxDim / rawH) : 1;
    const width = Math.round(rawW * ratio);
    const height = Math.round(rawH * ratio);

    const canvas = document.createElement('canvas');
    canvas.width = width;
    canvas.height = height;
    const ctx = canvas.getContext('2d');
    if (!ctx) return;

    ctx.drawImage(video, 0, 0, width, height);
    const dataUrl = canvas.toDataURL('image/jpeg', 0.8);
    stopCamera();
    await applyCameraPhotoWithGpsTag(dataUrl);
  };

  const handleCameraFallbackInput = async (e: React.ChangeEvent<HTMLInputElement>) => {
    const file = e.target.files?.[0];
    e.target.value = '';
    if (!file) return;
    if (!file.type.startsWith('image/')) {
      setCameraError('Please capture a valid image file.');
      return;
    }
    try {
      const compressed = await compressImageDataUrl(file);
      await applyCameraPhotoWithGpsTag(compressed);
    } catch {
      setCameraError('Could not process captured camera photo.');
    }
  };

  const handleGalleryPhotoChange = async (e: React.ChangeEvent<HTMLInputElement>) => {
    const file = e.target.files?.[0];
    e.target.value = '';
    if (!file) return;
    setCameraError(null);
    if (!file.type.startsWith('image/')) {
      setCameraError('Please select a valid image file (JPG, PNG, or WEBP).');
      return;
    }
    try {
      stopCamera();
      const compressed = await compressImageDataUrl(file);
      const now = Date.now();
      const { captureDate, captureTime } = formatPhotoTimestamps(now);
      const hasCurrentLocation =
        typeof latitude === 'number' &&
        typeof longitude === 'number' &&
        Number.isFinite(latitude) &&
        Number.isFinite(longitude);

      setPhotoDataUrl(compressed);
      setPhotoMetadata(
        hasCurrentLocation
          ? {
              source: 'gallery',
              gpsStatus: 'current_location_for_gallery',
              gpsNote:
                'Using current complaint/device location; original gallery image capture GPS may differ.',
              latitude,
              longitude,
              accuracyMeters: gpsAccuracyMeters,
              capturedAt: now,
              captureDate,
              captureTime,
              locationAddress: locationText.trim() || null,
            }
          : {
              source: 'gallery',
              gpsStatus: 'not_captured',
              gpsNote:
                'GPS tagging unavailable — click "Detect Current Location" to attach current complaint GPS or capture live via camera.',
              latitude: null,
              longitude: null,
              accuracyMeters: null,
              capturedAt: now,
              captureDate,
              captureTime,
              locationAddress: locationText.trim() || null,
            }
      );
    } catch {
      setFeedback({ type: 'error', text: 'Could not process selected photo.' });
    }
  };

  const handleRemovePhoto = () => {
    setPhotoDataUrl(null);
    setPhotoMetadata(null);
    setCameraError(null);
  };

  const handleSelectPresetLocation = (locId: string) => {
    setPresetLocationId(locId);
    const found = locations.find((l) => l.id === locId);
    if (found) {
      setGpsError(null);
      setGeocodeWarning(null);
      setLocationText(found.name);
      setZone(found.zone);
      setLatitude(found.latitude);
      setLongitude(found.longitude);
      setGpsAccuracyMeters(null);
      setGpsSource('preset');
      setGpsFocusTick((prev) => prev + 1);
    }
  };

  const handleSubmitComplaint = async (e: React.FormEvent) => {
    e.preventDefault();
    setFeedback(null);
    setIsSubmitting(true);
    try {
      const metadataToSave: PhotoGpsMetadata | null =
        photoDataUrl && photoMetadata
          ? {
              ...photoMetadata,
              locationAddress:
                photoMetadata.locationAddress || locationText.trim() || null,
            }
          : null;

      const res = await authFetch('/api/complaints', {
        method: 'POST',
        headers: { 'Content-Type': 'application/json' },
        body: JSON.stringify({
          title,
          wasteCategory,
          priority,
          description,
          locationText,
          latitude,
          longitude,
          gpsAccuracyMeters,
          zone: zone.trim() || 'General',
          photoDataUrl,
          photoMetadata: metadataToSave,
        }),
      });
      const data = await res.json();
      if (!res.ok) {
        setFeedback({ type: 'error', text: data.error || 'Failed to submit complaint.' });
        return;
      }
      stopCamera();
      setTitle('');
      setDescription('');
      setLocationText('');
      setPresetLocationId('');
      setLatitude(null);
      setLongitude(null);
      setGpsAccuracyMeters(null);
      setGpsSource(null);
      setGpsError(null);
      setGeocodeWarning(null);
      setPriority('Medium');
      setPhotoDataUrl(null);
      setPhotoMetadata(null);
      setFeedback({
        type: 'success',
        text: `Report ${data.complaint?.id} submitted and routed to Admin dispatch.`,
      });
      await Promise.all([loadData(), refreshNotifCount()]);
    } catch {
      setFeedback({ type: 'error', text: 'Network error submitting report.' });
    } finally {
      setIsSubmitting(false);
    }
  };

  const handleMarkAllRead = async () => {
    await authFetch('/api/notifications/read-all', { method: 'POST' });
    refreshNotifCount();
    loadData();
  };

  const handleOpenNotification = async (n: OperationalNotification) => {
    if (!n.is_read) {
      await authFetch(`/api/notifications/${encodeURIComponent(n.id)}/read`, { method: 'PATCH' });
      refreshNotifCount();
      loadData();
    }
    if (n.complaint_id) {
      setActiveTab('all');
      setExpandedHistoryId(n.complaint_id);
      setTimeout(() => {
        complaintRefs.current[n.complaint_id!]?.scrollIntoView({ behavior: 'smooth', block: 'nearest' });
      }, 60);
    }
  };

  const displayedComplaints =
    activeTab === 'completed'
      ? complaints.filter((c) => c.status === 'Completed')
      : complaints;

  return (
    <div className="max-w-7xl mx-auto px-4 sm:px-6 lg:px-8 py-8 space-y-8">
      <div className="flex flex-col sm:flex-row sm:items-center justify-between gap-4 border-b border-slate-200 pb-5">
        <div>
          <h1 className="text-2xl sm:text-3xl font-extrabold text-slate-900 tracking-tight">
            {t('citizenTitle')}
          </h1>
          <p className="text-sm text-slate-600 mt-1">{t('citizenSubtitle')}</p>
        </div>

        <button
          type="button"
          onClick={loadData}
          className="px-3.5 py-2 rounded-xl border border-slate-200 bg-white hover:bg-slate-50 text-xs font-semibold text-slate-700 inline-flex items-center gap-1.5 self-start sm:self-auto cursor-pointer"
        >
          <RefreshCw className="w-3.5 h-3.5" />
          <span>{t('btnRefresh')}</span>
        </button>
      </div>

      <div className="grid grid-cols-1 lg:grid-cols-12 gap-8 items-start">
        {/* Submit Complaint Form */}
        <div className="lg:col-span-5 bg-white rounded-3xl border border-slate-200 p-6 shadow-xs space-y-5">
          <div className="flex items-center gap-2.5 border-b border-slate-100 pb-3">
            <MapPin className="w-5 h-5 text-emerald-600" />
            <h2 className="text-base font-bold text-slate-900">{t('citizenSubmitTitle')}</h2>
          </div>

          {feedback && (
            <div
              className={`p-3.5 rounded-2xl border text-xs flex items-start gap-2 ${
                feedback.type === 'success'
                  ? 'bg-emerald-50 border-emerald-200 text-emerald-900'
                  : 'bg-rose-50 border-rose-200 text-rose-900'
              }`}
            >
              {feedback.type === 'success' ? (
                <CheckCircle2 className="w-4 h-4 text-emerald-600 shrink-0 mt-0.5" />
              ) : (
                <AlertCircle className="w-4 h-4 text-rose-600 shrink-0 mt-0.5" />
              )}
              <span>{feedback.text}</span>
            </div>
          )}

          <form onSubmit={handleSubmitComplaint} className="space-y-4">
            <div>
              <label className="block text-xs font-bold text-slate-700 mb-1">
                {t('citizenComplaintTitleLabel')}
              </label>
              <input
                type="text"
                value={title}
                onChange={(e) => setTitle(e.target.value)}
                placeholder={t('citizenComplaintTitlePh')}
                className="w-full px-3.5 py-2.5 rounded-xl border border-slate-300 text-sm focus:ring-2 focus:ring-emerald-500"
                required
              />
            </div>

            <div className="grid grid-cols-1 sm:grid-cols-3 gap-3">
              <div>
                <label className="block text-xs font-bold text-slate-700 mb-1">
                  {t('citizenCategoryLabel')}
                </label>
                <select
                  value={wasteCategory}
                  onChange={(e) => setWasteCategory(e.target.value)}
                  className="w-full px-3 py-2 rounded-xl border border-slate-300 text-xs bg-white"
                >
                  {CATEGORIES.map((c) => (
                    <option key={c} value={c}>
                      {c}
                    </option>
                  ))}
                </select>
              </div>
              <div>
                <label className="block text-xs font-bold text-slate-700 mb-1">
                  Priority
                </label>
                <select
                  value={priority}
                  onChange={(e) => setPriority(e.target.value as ComplaintPriority)}
                  className="w-full px-3 py-2 rounded-xl border border-slate-300 text-xs bg-white"
                >
                  {PRIORITIES.map((p) => (
                    <option key={p} value={p}>
                      {p}
                    </option>
                  ))}
                </select>
              </div>
              <div>
                <label className="block text-xs font-bold text-slate-700 mb-1">
                  {t('citizenZoneLabel')}
                </label>
                <input
                  type="text"
                  value={zone}
                  onChange={(e) => setZone(e.target.value)}
                  className="w-full px-3 py-2 rounded-xl border border-slate-300 text-xs"
                />
              </div>
            </div>

            {locations.length > 0 && (
              <div>
                <label className="block text-xs font-bold text-slate-700 mb-1">
                  Registered Drop-Off / Site Preset
                </label>
                <select
                  value={presetLocationId}
                  onChange={(e) => handleSelectPresetLocation(e.target.value)}
                  className="w-full px-3 py-2 rounded-xl border border-slate-300 text-xs bg-white"
                >
                  <option value="" disabled>
                    Choose registered location...
                  </option>
                  {locations.map((loc) => (
                    <option key={loc.id} value={loc.id}>
                      {loc.name} ({loc.zone})
                    </option>
                  ))}
                </select>
              </div>
            )}

            {/* FEATURE 1: LIVE GPS LOCATION DETECTION + GOOGLE MAPS */}
            <div className="space-y-2.5">
              <div className="flex flex-wrap items-center justify-between gap-2">
                <label className="block text-xs font-bold text-slate-700">
                  {t('citizenLocationLabel')}
                </label>
                <div className="flex items-center gap-2">
                  <button
                    type="button"
                    onClick={handleDetectGps}
                    disabled={isDetectingGps}
                    className="px-2.5 py-1 rounded-lg bg-emerald-50 border border-emerald-200 text-xs font-semibold text-emerald-700 hover:bg-emerald-100 inline-flex items-center gap-1 cursor-pointer disabled:opacity-60"
                  >
                    <Navigation className="w-3.5 h-3.5" />
                    <span>
                      {isDetectingGps ? t('citizenDetectingGps') : t('citizenDetectGps')}
                    </span>
                  </button>
                </div>
              </div>

              <input
                type="text"
                value={locationText}
                onChange={(e) => setLocationText(e.target.value)}
                placeholder={t('citizenLocationPh')}
                className="w-full px-3.5 py-2.5 rounded-xl border border-slate-300 text-sm focus:ring-2 focus:ring-emerald-500"
                required
              />

              {gpsError && (
                <div className="p-2.5 rounded-xl bg-rose-50 border border-rose-200 text-[11px] text-rose-800 flex items-start gap-2">
                  <AlertCircle className="w-3.5 h-3.5 text-rose-600 shrink-0 mt-0.5" />
                  <span>{gpsError}</span>
                </div>
              )}

              {geocodeWarning && (
                <div className="p-2.5 rounded-xl bg-amber-50 border border-amber-200 text-[11px] text-amber-900 flex items-start gap-2">
                  <AlertTriangle className="w-3.5 h-3.5 text-amber-600 shrink-0 mt-0.5" />
                  <span>{geocodeWarning}</span>
                </div>
              )}

              <ComplaintLocationMap
                latitude={latitude}
                longitude={longitude}
                accuracyMeters={gpsAccuracyMeters}
                gpsSource={gpsSource}
                gpsFocusTick={gpsFocusTick}
                locationAddress={locationText}
                isGeocoding={isGeocodingAddress}
                onMarkerPositionChange={handleMarkerPositionChange}
              />
            </div>

            <div>
              <label className="block text-xs font-bold text-slate-700 mb-1">
                {t('citizenDescLabel')}
              </label>
              <textarea
                rows={3}
                value={description}
                onChange={(e) => setDescription(e.target.value)}
                placeholder={t('citizenDescPh')}
                className="w-full px-3.5 py-2.5 rounded-xl border border-slate-300 text-xs focus:ring-2 focus:ring-emerald-500"
              />
            </div>

            {/* FEATURE 2: WASTE PHOTO CAPTURE WITH GPS TAGGING */}
            <div className="space-y-3">
              <div className="flex items-center justify-between gap-2">
                <label className="block text-xs font-bold text-slate-700">
                  {t('citizenPhotoLabel')}
                </label>
                {isCapturingPhoto && (
                  <span className="text-[11px] font-semibold text-emerald-700">
                    Recording photo & GPS tag...
                  </span>
                )}
              </div>

              <div className="flex flex-wrap items-center gap-2.5">
                <button
                  type="button"
                  onClick={handleOpenCamera}
                  disabled={isCapturingPhoto}
                  className="px-3.5 py-2 rounded-xl bg-emerald-50 border border-emerald-200 hover:bg-emerald-100 text-xs font-semibold text-emerald-800 inline-flex items-center gap-1.5 cursor-pointer disabled:opacity-60"
                >
                  <Camera className="w-4 h-4 text-emerald-600" />
                  <span>{photoDataUrl ? 'Retake Camera Photo' : 'Capture Photo (Camera)'}</span>
                </button>

                <button
                  type="button"
                  onClick={() => galleryInputRef.current?.click()}
                  disabled={isCapturingPhoto}
                  className="px-3.5 py-2 rounded-xl border border-slate-300 bg-slate-50 hover:bg-slate-100 text-xs font-semibold text-slate-800 inline-flex items-center gap-1.5 cursor-pointer disabled:opacity-60"
                >
                  <ImagePlus className="w-4 h-4 text-slate-600" />
                  <span>{photoDataUrl ? 'Replace from Gallery' : 'Choose from Gallery'}</span>
                </button>

                <input
                  ref={cameraFallbackInputRef}
                  type="file"
                  accept="image/*"
                  capture="environment"
                  className="hidden"
                  onChange={handleCameraFallbackInput}
                />
                <input
                  ref={galleryInputRef}
                  type="file"
                  accept="image/*"
                  className="hidden"
                  onChange={handleGalleryPhotoChange}
                />
              </div>

              {cameraError && (
                <div className="p-2.5 rounded-xl bg-amber-50 border border-amber-200 text-[11px] text-amber-900 flex items-center justify-between gap-2">
                  <span>{cameraError}</span>
                  <button
                    type="button"
                    onClick={() => cameraFallbackInputRef.current?.click()}
                    className="px-2.5 py-1 rounded-lg bg-amber-200/70 hover:bg-amber-200 font-bold text-[10px] shrink-0 cursor-pointer"
                  >
                    Device Camera
                  </button>
                </div>
              )}

              {isCameraOpen && (
                <div className="rounded-2xl border border-emerald-300 bg-slate-950 overflow-hidden space-y-2 p-2.5">
                  <video
                    ref={videoRef}
                    autoPlay
                    playsInline
                    muted
                    className="w-full h-56 object-cover rounded-xl bg-black"
                  />
                  <div className="flex items-center justify-between gap-2">
                    <span className="text-[11px] text-slate-300">
                      Rear camera viewfinder · GPS tagged on capture
                    </span>
                    <div className="flex items-center gap-2">
                      <button
                        type="button"
                        onClick={stopCamera}
                        className="px-3 py-1.5 rounded-lg bg-slate-800 hover:bg-slate-700 text-slate-200 text-xs font-semibold cursor-pointer"
                      >
                        Cancel
                      </button>
                      <button
                        type="button"
                        onClick={handleCaptureFromViewfinder}
                        className="px-3.5 py-1.5 rounded-lg bg-emerald-600 hover:bg-emerald-500 text-white text-xs font-bold inline-flex items-center gap-1.5 cursor-pointer"
                      >
                        <Aperture className="w-3.5 h-3.5" />
                        <span>Take Photo</span>
                      </button>
                    </div>
                  </div>
                </div>
              )}

              {photoDataUrl && photoMetadata && (
                <div className="rounded-2xl border border-slate-200 bg-slate-50/70 p-3.5 space-y-3">
                  <div className="flex items-start justify-between gap-3">
                    <div className="flex items-center gap-2">
                      <span
                        className={`px-2 py-0.5 rounded text-[10px] font-bold border ${
                          photoMetadata.source === 'camera'
                            ? 'bg-emerald-50 border-emerald-200 text-emerald-800'
                            : 'bg-blue-50 border-blue-200 text-blue-800'
                        }`}
                      >
                        {photoMetadata.source === 'camera'
                          ? 'Live Camera Capture'
                          : 'Gallery Photo'}
                      </span>
                      <span className="text-[11px] text-slate-500 font-medium inline-flex items-center gap-1">
                        <Calendar className="w-3 h-3" />
                        {photoMetadata.captureDate} · {photoMetadata.captureTime}
                      </span>
                    </div>
                    <button
                      type="button"
                      onClick={handleRemovePhoto}
                      title="Remove photo"
                      className="p-1 rounded-lg text-slate-500 hover:text-rose-700 hover:bg-rose-50 cursor-pointer"
                    >
                      <X className="w-4 h-4" />
                    </button>
                  </div>

                  <img
                    src={photoDataUrl}
                    alt="Waste evidence preview"
                    className="w-full max-h-52 object-cover rounded-xl border border-slate-200 bg-white"
                  />

                  <div className="rounded-xl bg-white border border-slate-200 p-2.5 text-[11px] space-y-1">
                    {photoMetadata.latitude !== null && photoMetadata.longitude !== null ? (
                      <>
                        <div className="flex flex-wrap items-center justify-between gap-2 font-semibold text-slate-800">
                          <span className="inline-flex items-center gap-1 text-emerald-700">
                            <MapPin className="w-3.5 h-3.5" />
                            GPS Tag Recorded
                          </span>
                          <span className="font-mono text-slate-700 tabular-nums">
                            {photoMetadata.latitude.toFixed(6)}, {photoMetadata.longitude.toFixed(6)}
                            {photoMetadata.accuracyMeters !== null
                              ? ` (±${photoMetadata.accuracyMeters.toFixed(1)}m)`
                              : ''}
                          </span>
                        </div>
                        {(photoMetadata.locationAddress || locationText) && (
                          <div className="text-slate-600">
                            Location: {photoMetadata.locationAddress || locationText}
                          </div>
                        )}
                        {photoMetadata.gpsStatus === 'current_location_for_gallery' && (
                          <div className="text-amber-800 bg-amber-50 border border-amber-200 rounded-lg px-2 py-1">
                            Tagged with your current complaint/device location; original gallery image capture GPS may differ.
                          </div>
                        )}
                      </>
                    ) : (
                      <div className="text-amber-800 bg-amber-50 border border-amber-200 rounded-lg px-2.5 py-1.5 flex items-start gap-1.5">
                        <AlertTriangle className="w-3.5 h-3.5 text-amber-600 shrink-0 mt-0.5" />
                        <span>
                          {photoMetadata.gpsNote ||
                            'GPS tagging unavailable — coordinates were not attached to this photo.'}
                        </span>
                      </div>
                    )}
                    <div className="text-[10px] text-slate-400">
                      Capture timestamp and location metadata are saved alongside the image in the complaint record.
                    </div>
                  </div>
                </div>
              )}
            </div>

            <button
              type="submit"
              disabled={isSubmitting}
              className="w-full py-3 rounded-xl bg-emerald-600 hover:bg-emerald-700 text-white text-sm font-bold flex items-center justify-center gap-2 cursor-pointer disabled:opacity-50"
            >
              <Send className="w-4 h-4" />
              <span>{isSubmitting ? t('citizenSubmitting') : t('citizenSubmitBtn')}</span>
            </button>
          </form>
        </div>

        {/* Notifications + Complaint Progress List */}
        <div className="lg:col-span-7 space-y-6">
          <div className="bg-white rounded-3xl border border-slate-200 p-6 shadow-xs space-y-4">
            <div className="flex items-center justify-between border-b border-slate-100 pb-3">
              <div className="flex items-center gap-2">
                <Bell className="w-4 h-4 text-emerald-600" />
                <h2 className="text-base font-bold text-slate-900">{t('citizenNotificationsTitle')}</h2>
              </div>
              {notifications.some((n) => !n.is_read) && (
                <button
                  type="button"
                  onClick={handleMarkAllRead}
                  className="text-xs font-semibold text-emerald-700 hover:underline inline-flex items-center gap-1 cursor-pointer"
                >
                  <Check className="w-3.5 h-3.5" />
                  <span>{t('citizenMarkAllRead')}</span>
                </button>
              )}
            </div>

            {notifications.length === 0 ? (
              <p className="text-xs text-slate-500 py-4 text-center">{t('citizenNoNotifications')}</p>
            ) : (
              <div className="space-y-2 max-h-60 overflow-y-auto">
                {notifications.slice(0, 10).map((n) => (
                  <button
                    key={n.id}
                    type="button"
                    onClick={() => handleOpenNotification(n)}
                    className={`w-full text-left p-3 rounded-2xl border text-xs space-y-1 transition-colors cursor-pointer ${
                      n.is_read
                        ? 'bg-slate-50 border-slate-200 hover:bg-slate-100/80'
                        : 'bg-blue-50/60 border-blue-200 hover:bg-blue-50'
                    }`}
                  >
                    <div className="flex items-center justify-between gap-2">
                      <span className="font-bold text-slate-900 flex items-center gap-1.5">
                        {!n.is_read && <span className="w-2 h-2 rounded-full bg-blue-600 inline-block" />}
                        <span>{n.title}</span>
                      </span>
                      <span className="font-mono text-[10px] text-slate-500 whitespace-nowrap">
                        {new Date(n.created_at).toLocaleString()}
                      </span>
                    </div>
                    <p className="text-slate-600">{n.message}</p>
                  </button>
                ))}
              </div>
            )}
          </div>

          <div className="bg-white rounded-3xl border border-slate-200 p-6 shadow-xs space-y-4">
            <div className="flex items-center justify-between border-b border-slate-100 pb-3">
              <div className="flex items-center gap-2">
                <Clock className="w-4 h-4 text-blue-600" />
                <h2 className="text-base font-bold text-slate-900">{t('citizenMyComplaints')}</h2>
              </div>
              <div className="flex gap-1.5 text-xs">
                <button
                  type="button"
                  onClick={() => setActiveTab('all')}
                  className={`px-3 py-1 rounded-lg font-semibold cursor-pointer ${
                    activeTab === 'all' ? 'bg-slate-900 text-white' : 'bg-slate-100 text-slate-700'
                  }`}
                >
                  All ({complaints.length})
                </button>
                <button
                  type="button"
                  onClick={() => setActiveTab('completed')}
                  className={`px-3 py-1 rounded-lg font-semibold cursor-pointer ${
                    activeTab === 'completed' ? 'bg-emerald-600 text-white' : 'bg-slate-100 text-slate-700'
                  }`}
                >
                  {t('citizenCompletedCollections')}
                </button>
              </div>
            </div>

            {displayedComplaints.length === 0 ? (
              <div className="p-8 rounded-2xl border border-dashed border-slate-200 text-center text-xs text-slate-500 space-y-1.5">
                <Sparkles className="w-6 h-6 text-slate-300 mx-auto" />
                <p>{t('citizenNoComplaints')}</p>
              </div>
            ) : (
              <div className="space-y-4">
                {displayedComplaints.map((c) => {
                  const directIdx = PROGRESS_STEPS.indexOf(c.status as (typeof PROGRESS_STEPS)[number]);
                  const fallbackIdx =
                    c.status === 'Reported Issue'
                      ? c.started_at
                        ? 3
                        : c.accepted_at
                          ? 2
                          : c.assigned_collector_id
                            ? 1
                            : 0
                      : directIdx;
                  const stepIdx = directIdx >= 0 ? directIdx : fallbackIdx;
                  const isHistoryOpen = expandedHistoryId === c.id;

                  return (
                    <div
                      key={c.id}
                      ref={(el) => {
                        complaintRefs.current[c.id] = el;
                      }}
                      className={`p-4 rounded-2xl border space-y-3 text-xs transition-colors ${
                        isHistoryOpen
                          ? 'border-emerald-400 bg-emerald-50/30'
                          : 'border-slate-200 bg-slate-50/70'
                      }`}
                    >
                      <div className="flex items-start justify-between gap-3">
                        <div>
                          <div className="flex items-center gap-2 flex-wrap">
                            <span className="font-mono text-[11px] font-bold text-slate-500">{c.id}</span>
                            <span className="px-2 py-0.5 rounded bg-white border border-slate-200 text-[10px] font-bold text-slate-700">
                              {c.priority || 'Medium'}
                            </span>
                          </div>
                          <h3 className="text-sm font-bold text-slate-900 mt-0.5">{c.title}</h3>
                        </div>
                        <span
                          className={`px-2.5 py-0.5 rounded font-bold border ${
                            c.status === 'Completed'
                              ? 'bg-emerald-50 border-emerald-200 text-emerald-800'
                              : c.status === 'In Progress'
                                ? 'bg-slate-900 border-slate-900 text-white'
                                : c.status === 'Accepted'
                                  ? 'bg-blue-50 border-blue-200 text-blue-800'
                                  : c.status === 'Assigned'
                                    ? 'bg-amber-50 border-amber-200 text-amber-800'
                                    : c.status === 'Reported Issue'
                                      ? 'bg-orange-50 border-orange-200 text-orange-800'
                                      : c.status === 'Cancelled'
                                        ? 'bg-slate-200 border-slate-300 text-slate-700'
                                        : c.status === 'Rejected'
                                          ? 'bg-rose-50 border-rose-200 text-rose-800'
                                          : 'bg-white border-slate-200 text-slate-800'
                          }`}
                        >
                          {c.status}
                        </span>
                      </div>

                      <div className="space-y-1">
                        <p className="text-slate-600">
                          {c.location_text} · {c.waste_category} · {c.zone}
                        </p>
                        {c.latitude !== null && c.longitude !== null && (
                          <p className="font-mono text-[11px] text-slate-500 tabular-nums">
                            GPS: {c.latitude.toFixed(6)}, {c.longitude.toFixed(6)}
                            {c.gps_accuracy_meters !== null && c.gps_accuracy_meters !== undefined
                              ? ` (±${Number(c.gps_accuracy_meters).toFixed(1)}m)`
                              : ''}
                          </p>
                        )}
                      </div>

                      {c.status === 'Cancelled' ? (
                        <div className="p-2.5 rounded-xl bg-slate-200/70 border border-slate-300 text-slate-700 font-medium">
                          Cancelled{c.rejected_reason ? `: ${c.rejected_reason}` : '.'}
                        </div>
                      ) : (
                        <>
                          {/* Visual 5-Step Progress Pipeline */}
                          <div className="grid grid-cols-5 gap-1.5 pt-1">
                            {PROGRESS_STEPS.map((step, i) => {
                              const reached = stepIdx >= i;
                              return (
                                <div key={step} className="space-y-1">
                                  <div
                                    className={`h-1.5 rounded-full ${
                                      reached
                                        ? c.status === 'Reported Issue' && i === stepIdx
                                          ? 'bg-orange-500'
                                          : 'bg-emerald-600'
                                        : 'bg-slate-200'
                                    }`}
                                  />
                                  <div
                                    className={`text-[10px] font-semibold truncate ${
                                      reached ? 'text-emerald-800' : 'text-slate-400'
                                    }`}
                                  >
                                    {step}
                                  </div>
                                </div>
                              );
                            })}
                          </div>

                          {c.status === 'Reported Issue' && (
                            <div className="p-2.5 rounded-xl bg-orange-50 border border-orange-200 text-orange-900 font-medium">
                              Field issue reported: {c.rejected_reason || 'Administrator review underway.'}
                            </div>
                          )}

                          {c.status === 'In Progress' && c.completion_notes && (
                            <div className="p-2.5 rounded-xl bg-blue-50 border border-blue-200 text-blue-900 font-medium">
                              Live collector update: {c.completion_notes}
                            </div>
                          )}
                        </>
                      )}

                      <div className="flex flex-wrap items-center justify-between gap-2 text-[11px] text-slate-600 pt-1">
                        <span className="inline-flex items-center gap-1.5">
                          <Truck className="w-3.5 h-3.5 text-emerald-600" />
                          <span>{c.assigned_collector_name || t('citizenNotAssignedYet')}</span>
                          {c.assigned_collector_phone && (
                            <span className="font-mono text-slate-500 inline-flex items-center gap-1">
                              · <Phone className="w-3 h-3" /> {c.assigned_collector_phone}
                            </span>
                          )}
                        </span>
                        <span className="font-mono text-slate-500">
                          {new Date(c.created_at).toLocaleString()}
                        </span>
                      </div>

                      {/* Citizen photo + Completion proof */}
                      {(c.photo_data_url || c.before_photo_url || c.completion_photo_url) && (
                        <div className="pt-2 border-t border-slate-200/80 space-y-2">
                          <div className="flex flex-wrap items-center gap-3">
                            {c.photo_data_url && (
                              <div className="space-y-1">
                                <span className="text-[10px] font-bold text-slate-500 uppercase block">
                                  Reported
                                </span>
                                <img
                                  src={c.photo_data_url}
                                  alt="Reported waste"
                                  className="w-16 h-14 rounded-lg object-cover border border-slate-200 bg-white"
                                />
                              </div>
                            )}
                            {c.before_photo_url && (
                              <div className="space-y-1">
                                <span className="text-[10px] font-bold text-slate-500 uppercase block">
                                  Before Pickup
                                </span>
                                <img
                                  src={c.before_photo_url}
                                  alt="Before pickup"
                                  className="w-16 h-14 rounded-lg object-cover border border-slate-200 bg-white"
                                />
                              </div>
                            )}
                            {c.completion_photo_url && (
                              <div className="flex items-center gap-3">
                                <div className="space-y-1">
                                  <span className="text-[10px] font-bold text-emerald-700 uppercase block">
                                    After Pickup
                                  </span>
                                  <img
                                    src={c.completion_photo_url}
                                    alt="Completion proof"
                                    className="w-16 h-14 rounded-lg object-cover border border-emerald-200 bg-white"
                                  />
                                </div>
                                <div className="text-[11px] text-emerald-800 font-semibold max-w-xs">
                                  {t('citizenCompletionProof')}: {c.completion_notes || 'Collection verified complete.'}
                                </div>
                              </div>
                            )}
                          </div>

                          {c.photo_metadata && (
                            <div className="text-[10px] text-slate-600 bg-white border border-slate-200 rounded-lg px-2.5 py-1.5 flex flex-wrap items-center gap-x-3 gap-y-1">
                              <span className="font-bold text-slate-700">
                                {c.photo_metadata.source === 'camera' ? 'Camera Photo' : 'Gallery Photo'}
                              </span>
                              <span>
                                {c.photo_metadata.captureDate} · {c.photo_metadata.captureTime}
                              </span>
                              {c.photo_metadata.latitude !== null && c.photo_metadata.longitude !== null ? (
                                <span className="font-mono text-emerald-800">
                                  Tag: {c.photo_metadata.latitude.toFixed(6)}, {c.photo_metadata.longitude.toFixed(6)}
                                  {c.photo_metadata.accuracyMeters !== null
                                    ? ` (±${c.photo_metadata.accuracyMeters.toFixed(1)}m)`
                                    : ''}
                                </span>
                              ) : (
                                <span className="text-amber-700">GPS tagging unavailable</span>
                              )}
                            </div>
                          )}
                        </div>
                      )}

                      {/* Status History Drawer */}
                      {c.status_history && c.status_history.length > 0 && (
                        <div className="pt-1">
                          <button
                            type="button"
                            onClick={() => setExpandedHistoryId(isHistoryOpen ? null : c.id)}
                            className="inline-flex items-center gap-1 text-[11px] font-bold text-slate-700 hover:text-slate-900 cursor-pointer"
                          >
                            {isHistoryOpen ? (
                              <ChevronUp className="w-3.5 h-3.5" />
                            ) : (
                              <ChevronDown className="w-3.5 h-3.5" />
                            )}
                            <span>Status History ({c.status_history.length})</span>
                          </button>

                          {isHistoryOpen && (
                            <div className="mt-2 space-y-1.5 pl-2 border-l border-slate-300">
                              {c.status_history.map((h) => (
                                <div key={h.id} className="text-[11px] text-slate-600 flex items-start justify-between gap-2">
                                  <div>
                                    <span className="font-bold text-slate-900">{h.new_status}</span>
                                    {h.notes ? ` — ${h.notes}` : ''}
                                  </div>
                                  <span className="font-mono text-[10px] text-slate-400 whitespace-nowrap">
                                    {new Date(h.created_at).toLocaleString()}
                                  </span>
                                </div>
                              ))}
                            </div>
                          )}
                        </div>
                      )}
                    </div>
                  );
                })}
              </div>
            )}
          </div>
        </div>
      </div>
    </div>
  );
};
