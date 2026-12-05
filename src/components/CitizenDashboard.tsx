import React, { useState, useEffect, useCallback, useRef } from 'react';
import {
  Page,
  WasteComplaint,
  OperationalNotification,
  CollectionLocation,
  ComplaintPriority,
} from '../types';
import { useAuth } from '../contexts/AuthContext';
import { useTranslation } from '../contexts/LanguageContext';
import {
  MapPin,
  Camera,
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
} from 'lucide-react';

interface CitizenDashboardProps {
  onNavigate: (page: Page) => void;
  focusedComplaintId?: string | null;
  onClearFocusedComplaint?: () => void;
}

const CATEGORIES = ['Plastic', 'Paper', 'Metal', 'Glass', 'Organic/Wet Waste', 'Other'];
const PRIORITIES: ComplaintPriority[] = ['Low', 'Medium', 'High', 'Critical'];
const PROGRESS_STEPS = ['Submitted', 'Assigned', 'Accepted', 'In Progress', 'Completed'] as const;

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
        resolve(canvas.toDataURL('image/jpeg', 0.78));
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
  const [locationText, setLocationText] = useState('');
  const [latitude, setLatitude] = useState<number | null>(null);
  const [longitude, setLongitude] = useState<number | null>(null);
  const [description, setDescription] = useState('');
  const [photoDataUrl, setPhotoDataUrl] = useState<string | null>(null);

  const [isDetectingGps, setIsDetectingGps] = useState(false);
  const [isSubmitting, setIsSubmitting] = useState(false);
  const [feedback, setFeedback] = useState<{ type: 'success' | 'error'; text: string } | null>(null);

  const fileInputRef = useRef<HTMLInputElement>(null);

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

  const handleDetectGps = () => {
    setFeedback(null);
    if (!navigator.geolocation) {
      setFeedback({ type: 'error', text: t('gpsUnsupported') });
      return;
    }
    setIsDetectingGps(true);
    navigator.geolocation.getCurrentPosition(
      (pos) => {
        const lat = Number(pos.coords.latitude.toFixed(6));
        const lng = Number(pos.coords.longitude.toFixed(6));
        setLatitude(lat);
        setLongitude(lng);
        if (!locationText.trim()) {
          setLocationText(`GPS Coordinates (${lat}, ${lng})`);
        }
        setIsDetectingGps(false);
      },
      () => {
        setIsDetectingGps(false);
        setFeedback({ type: 'error', text: t('gpsError') });
      },
      { enableHighAccuracy: true, timeout: 8000 }
    );
  };

  const handlePhotoChange = async (e: React.ChangeEvent<HTMLInputElement>) => {
    const file = e.target.files?.[0];
    if (!file) return;
    try {
      setPhotoDataUrl(await compressImageDataUrl(file));
    } catch {
      setFeedback({ type: 'error', text: 'Could not process selected photo.' });
    }
  };

  const handleSelectPresetLocation = (locId: string) => {
    const found = locations.find((l) => l.id === locId);
    if (found) {
      setLocationText(found.name);
      setZone(found.zone);
      setLatitude(found.latitude);
      setLongitude(found.longitude);
    }
  };

  const handleSubmitComplaint = async (e: React.FormEvent) => {
    e.preventDefault();
    setFeedback(null);
    setIsSubmitting(true);
    try {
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
          zone: zone.trim() || 'General',
          photoDataUrl,
        }),
      });
      const data = await res.json();
      if (!res.ok) {
        setFeedback({ type: 'error', text: data.error || 'Failed to submit complaint.' });
        return;
      }
      setTitle('');
      setDescription('');
      setLocationText('');
      setPriority('Medium');
      setPhotoDataUrl(null);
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
                  onChange={(e) => handleSelectPresetLocation(e.target.value)}
                  defaultValue=""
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

            <div>
              <div className="flex items-center justify-between mb-1">
                <label className="block text-xs font-bold text-slate-700">
                  {t('citizenLocationLabel')}
                </label>
                <button
                  type="button"
                  onClick={handleDetectGps}
                  disabled={isDetectingGps}
                  className="text-xs font-semibold text-emerald-700 hover:text-emerald-800 inline-flex items-center gap-1 cursor-pointer"
                >
                  <Navigation className="w-3.5 h-3.5" />
                  <span>{isDetectingGps ? t('citizenDetectingGps') : t('citizenDetectGps')}</span>
                </button>
              </div>
              <input
                type="text"
                value={locationText}
                onChange={(e) => setLocationText(e.target.value)}
                placeholder={t('citizenLocationPh')}
                className="w-full px-3.5 py-2.5 rounded-xl border border-slate-300 text-sm focus:ring-2 focus:ring-emerald-500"
                required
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

            <div>
              <label className="block text-xs font-bold text-slate-700 mb-1">
                {t('citizenPhotoLabel')}
              </label>
              <div className="flex items-center gap-3">
                <button
                  type="button"
                  onClick={() => fileInputRef.current?.click()}
                  className="px-3.5 py-2 rounded-xl border border-slate-300 bg-slate-50 hover:bg-slate-100 text-xs font-semibold text-slate-800 inline-flex items-center gap-2 cursor-pointer"
                >
                  <Camera className="w-4 h-4 text-emerald-600" />
                  <span>{t('citizenCapturePhoto')}</span>
                </button>
                <input
                  ref={fileInputRef}
                  type="file"
                  accept="image/*"
                  className="hidden"
                  onChange={handlePhotoChange}
                />
                {photoDataUrl && (
                  <img
                    src={photoDataUrl}
                    alt="Complaint"
                    className="w-12 h-12 rounded-xl object-cover border border-slate-200"
                  />
                )}
              </div>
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
              <div className="space-y-2 max-h-56 overflow-y-auto">
                {notifications.slice(0, 8).map((n) => (
                  <div
                    key={n.id}
                    className={`p-3 rounded-2xl border text-xs space-y-1 ${
                      n.is_read ? 'bg-slate-50 border-slate-200' : 'bg-blue-50/50 border-blue-200'
                    }`}
                  >
                    <div className="flex items-center justify-between gap-2">
                      <span className="font-bold text-slate-900">{n.title}</span>
                      <span className="font-mono text-[10px] text-slate-500">
                        {new Date(n.created_at).toLocaleString()}
                      </span>
                    </div>
                    <p className="text-slate-600">{n.message}</p>
                  </div>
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
                  const stepIdx = PROGRESS_STEPS.indexOf(c.status as (typeof PROGRESS_STEPS)[number]);
                  const isHistoryOpen = expandedHistoryId === c.id;

                  return (
                    <div
                      key={c.id}
                      className="p-4 rounded-2xl border border-slate-200 bg-slate-50/70 space-y-3 text-xs"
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
                                    : 'bg-white border-slate-200 text-slate-800'
                          }`}
                        >
                          {c.status}
                        </span>
                      </div>

                      <p className="text-slate-600">
                        {c.location_text} · {c.waste_category} · {c.zone}
                      </p>

                      {/* Visual 5-Step Progress Pipeline */}
                      <div className="grid grid-cols-5 gap-1.5 pt-1">
                        {PROGRESS_STEPS.map((step, i) => {
                          const reached = stepIdx >= i;
                          return (
                            <div key={step} className="space-y-1">
                              <div
                                className={`h-1.5 rounded-full ${
                                  reached ? 'bg-emerald-600' : 'bg-slate-200'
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
                        <div className="pt-2 border-t border-slate-200/80 flex flex-wrap items-center gap-3">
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
