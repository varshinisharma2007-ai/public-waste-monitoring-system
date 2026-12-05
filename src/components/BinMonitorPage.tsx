import React, { useState, useRef, useEffect, useCallback } from 'react';
import {
  Page,
  RegisteredBin,
  CapacityReading,
  BinAnalysisResult,
  WasteCategory,
  MonitoringMethod,
  BinOperationalStatus,
  AssignmentPriority,
} from '../types';
import {
  Trash2,
  Camera,
  Upload,
  RefreshCw,
  AlertCircle,
  CheckCircle2,
  Clock,
  Sparkles,
  Info,
  X,
  Radio,
  WifiOff,
  ClipboardCheck,
  MapPin,
  Wrench,
  Eye,
  Plus,
  Truck,
  Search,
} from 'lucide-react';
import { defaultBinMonitorService } from '../services/binMonitorService';
import { useTranslation } from '../contexts/LanguageContext';
import { useAuth } from '../contexts/AuthContext';

interface BinMonitorPageProps {
  onNavigate: (page: Page) => void;
  focusedBinId?: string | null;
  onClearFocusedBin?: () => void;
}

interface ActiveWorkerOption {
  id: string;
  full_name: string;
  phone_number: string;
  assigned_zone: string;
  is_available: number;
}

const WASTE_CATEGORIES: WasteCategory[] = [
  'Plastic',
  'Paper',
  'Metal',
  'Glass',
  'Organic/Wet Waste',
  'Other',
];

function getExactBinStatus(capacity: number): {
  label: 'Normal' | 'Almost Full' | 'Full';
  badgeClass: string;
  barClass: string;
} {
  if (capacity >= 100) {
    return {
      label: 'Full',
      badgeClass: 'bg-rose-50 text-rose-800 border-rose-200',
      barClass: 'bg-rose-600',
    };
  }
  if (capacity >= 80) {
    return {
      label: 'Almost Full',
      badgeClass: 'bg-amber-50 text-amber-800 border-amber-200',
      barClass: 'bg-amber-500',
    };
  }
  return {
    label: 'Normal',
    badgeClass: 'bg-emerald-50 text-emerald-800 border-emerald-200',
    barClass: 'bg-emerald-600',
  };
}

export const BinMonitorPage: React.FC<BinMonitorPageProps> = ({
  onNavigate,
  focusedBinId,
  onClearFocusedBin,
}) => {
  const { t } = useTranslation();
  const { user, realtimeTick, authFetch, refreshNotifCount } = useAuth();

  const [bins, setBins] = useState<RegisteredBin[]>([]);
  const [workers, setWorkers] = useState<ActiveWorkerOption[]>([]);
  const [loadingBins, setLoadingBins] = useState<boolean>(true);
  const [sensorStatus, setSensorStatus] = useState<{
    sensorGatewayConfigured: boolean;
    staleThresholdMinutes: number;
    totalSensors: number;
    onlineSensors: number;
    offlineSensors: number;
  } | null>(null);
  const [showIotGuide, setShowIotGuide] = useState<boolean>(false);

  const [selectedBinId, setSelectedBinId] = useState<string>(focusedBinId || '');
  const [readings, setReadings] = useState<CapacityReading[]>([]);
  const [loadingReadings, setLoadingReadings] = useState<boolean>(false);

  // Fleet Filtering
  const [statusFilter, setStatusFilter] = useState<
    'all' | 'normal' | 'almost_full' | 'full' | 'active' | 'inactive'
  >('all');
  const [searchQuery, setSearchQuery] = useState<string>('');

  // Admin Inline Bin Registration Form
  const [showRegisterForm, setShowRegisterForm] = useState<boolean>(false);
  const [regBinId, setRegBinId] = useState('');
  const [regBinName, setRegBinName] = useState('');
  const [regCategory, setRegCategory] = useState<WasteCategory>('Plastic');
  const [regLocation, setRegLocation] = useState('');
  const [regWard, setRegWard] = useState('');
  const [regMethod, setRegMethod] = useState<MonitoringMethod>('manual');
  const [regSensorId, setRegSensorId] = useState('');
  const [regOpStatus, setRegOpStatus] = useState<BinOperationalStatus>('active');
  const [regWorkerId, setRegWorkerId] = useState('');
  const [submittingReg, setSubmittingReg] = useState(false);
  const [fleetFeedback, setFleetFeedback] = useState<{ type: 'success' | 'error'; text: string } | null>(
    null
  );

  // Admin Collection Task Assignment State for Focused Bin
  const [assignWorkerId, setAssignWorkerId] = useState('');
  const [assignPriority, setAssignPriority] = useState<AssignmentPriority>('High');
  const [assignNotes, setAssignNotes] = useState('');
  const [submittingAssign, setSubmittingAssign] = useState(false);

  // Worker/Admin Manual Reading Form state
  const [manualPct, setManualPct] = useState<string>('');
  const [manualNotes, setManualNotes] = useState<string>('');
  const [manualPhoto, setManualPhoto] = useState<string | null>(null);
  const [submittingManual, setSubmittingManual] = useState<boolean>(false);
  const [manualFeedback, setManualFeedback] = useState<{ type: 'success' | 'error'; text: string } | null>(
    null
  );

  // Optical AI Visual Estimation state
  const [selectedImage, setSelectedImage] = useState<string | null>(null);
  const [saveEstimateToBin, setSaveEstimateToBin] = useState<boolean>(false);
  const [isCameraActive, setIsCameraActive] = useState<boolean>(false);
  const [facingMode, setFacingMode] = useState<'environment' | 'user'>('environment');
  const [cameraError, setCameraError] = useState<string | null>(null);
  const [isAnalyzing, setIsAnalyzing] = useState<boolean>(false);
  const [analysisResult, setAnalysisResult] = useState<BinAnalysisResult | null>(null);
  const [analysisError, setAnalysisError] = useState<string | null>(null);

  const fileInputRef = useRef<HTMLInputElement>(null);
  const videoRef = useRef<HTMLVideoElement>(null);
  const streamRef = useRef<MediaStream | null>(null);

  const fetchBinsAndStatus = useCallback(async () => {
    try {
      const requests: Promise<Response>[] = [
        authFetch('/api/bins'),
        authFetch('/api/sensors/status'),
      ];
      if (user?.role === 'admin') {
        requests.push(authFetch('/api/admin/workers'));
      }

      const [binsRes, statusRes, workersRes] = await Promise.all(requests);
      if (binsRes.ok) {
        const data = await binsRes.json();
        const loaded: RegisteredBin[] = data.bins || [];
        setBins(loaded);
        if (loaded.length > 0) {
          setSelectedBinId((prev) => {
            if (focusedBinId && loaded.some((b) => b.bin_id === focusedBinId)) return focusedBinId;
            if (prev && loaded.some((b) => b.bin_id === prev)) return prev;
            return loaded[0].bin_id;
          });
        } else {
          setSelectedBinId('');
        }
      }
      if (statusRes.ok) {
        setSensorStatus(await statusRes.json());
      }
      if (workersRes && workersRes.ok) {
        const wData = await workersRes.json();
        setWorkers(wData.workers || []);
      }
    } catch {
      // non-blocking
    } finally {
      setLoadingBins(false);
    }
  }, [authFetch, focusedBinId, user?.role]);

  const fetchBinReadings = useCallback(
    async (binId: string) => {
      if (!binId) {
        setReadings([]);
        return;
      }
      setLoadingReadings(true);
      try {
        const res = await authFetch(`/api/bins/${encodeURIComponent(binId)}/readings`);
        if (res.ok) {
          const data = await res.json();
          setReadings(data.readings || []);
        }
      } catch {
        setReadings([]);
      } finally {
        setLoadingReadings(false);
      }
    },
    [authFetch]
  );

  useEffect(() => {
    fetchBinsAndStatus();
  }, [fetchBinsAndStatus, realtimeTick]);

  useEffect(() => {
    if (selectedBinId) {
      fetchBinReadings(selectedBinId);
    } else {
      setReadings([]);
    }
  }, [selectedBinId, realtimeTick, fetchBinReadings]);

  useEffect(() => {
    if (focusedBinId) {
      setSelectedBinId(focusedBinId);
    }
  }, [focusedBinId]);

  const stopCamera = useCallback(() => {
    if (streamRef.current) {
      streamRef.current.getTracks().forEach((tr) => tr.stop());
      streamRef.current = null;
    }
    if (videoRef.current) {
      videoRef.current.srcObject = null;
    }
    setIsCameraActive(false);
  }, []);

  useEffect(() => () => stopCamera(), [stopCamera]);

  const startCamera = async () => {
    setCameraError(null);
    setAnalysisError(null);
    stopCamera();
    try {
      if (!navigator.mediaDevices?.getUserMedia) {
        throw new Error('Camera API unavailable in browser.');
      }
      const stream = await navigator.mediaDevices.getUserMedia({
        video: { facingMode, width: { ideal: 1280 }, height: { ideal: 720 } },
        audio: false,
      });
      streamRef.current = stream;
      setIsCameraActive(true);
      if (videoRef.current) {
        videoRef.current.srcObject = stream;
        videoRef.current.play().catch(() => {});
      }
    } catch {
      setCameraError('Unable to access camera. Check permissions or upload a bin photo instead.');
      setIsCameraActive(false);
    }
  };

  useEffect(() => {
    if (isCameraActive && videoRef.current && streamRef.current) {
      videoRef.current.srcObject = streamRef.current;
      videoRef.current.play().catch(() => {});
    }
  }, [isCameraActive]);

  const captureFrame = () => {
    if (!videoRef.current) return;
    const video = videoRef.current;
    const canvas = document.createElement('canvas');
    canvas.width = video.videoWidth || 640;
    canvas.height = video.videoHeight || 480;
    const ctx = canvas.getContext('2d');
    if (!ctx) return;
    ctx.drawImage(video, 0, 0, canvas.width, canvas.height);
    setSelectedImage(canvas.toDataURL('image/jpeg', 0.85));
    setAnalysisResult(null);
    setAnalysisError(null);
    stopCamera();
  };

  const handleRegisterBin = async (e: React.FormEvent) => {
    e.preventDefault();
    setFleetFeedback(null);
    setSubmittingReg(true);
    try {
      const res = await authFetch('/api/admin/bins', {
        method: 'POST',
        headers: { 'Content-Type': 'application/json' },
        body: JSON.stringify({
          binId: regBinId.trim().toUpperCase(),
          binName: regBinName.trim(),
          wasteCategory: regCategory,
          location: regLocation.trim(),
          assignedWard: regWard.trim() || 'General',
          monitoringMethod: regMethod,
          sensorId: regSensorId.trim() || null,
          operationalStatus: regOpStatus,
          assignedWorkerId: regWorkerId || null,
        }),
      });
      const data = await res.json().catch(() => ({}));
      if (!res.ok) {
        setFleetFeedback({ type: 'error', text: data.error || 'Failed to register smart bin.' });
        return;
      }
      const createdId = data.bin?.bin_id || regBinId.trim().toUpperCase();
      setFleetFeedback({
        type: 'success',
        text: `Smart bin ${createdId} registered and stored in database.`,
      });
      setRegBinId('');
      setRegBinName('');
      setRegLocation('');
      setRegWard('');
      setRegSensorId('');
      setRegWorkerId('');
      setShowRegisterForm(false);
      setSelectedBinId(createdId);
      await fetchBinsAndStatus();
    } catch {
      setFleetFeedback({ type: 'error', text: 'Network error registering smart bin.' });
    } finally {
      setSubmittingReg(false);
    }
  };

  const handleToggleBinStatus = async (bin: RegisteredBin) => {
    setFleetFeedback(null);
    const nextStatus: BinOperationalStatus =
      bin.operational_status === 'active' ? 'inactive' : 'active';
    const res = await authFetch(`/api/admin/bins/${encodeURIComponent(bin.bin_id)}`, {
      method: 'PATCH',
      headers: { 'Content-Type': 'application/json' },
      body: JSON.stringify({ operationalStatus: nextStatus }),
    });
    const data = await res.json().catch(() => ({}));
    if (!res.ok) {
      setFleetFeedback({ type: 'error', text: data.error || 'Failed to update bin status.' });
      return;
    }
    setFleetFeedback({
      type: 'success',
      text: `Bin ${bin.bin_id} marked ${nextStatus}.`,
    });
    await fetchBinsAndStatus();
  };

  const handleAssignCollectionTask = async (e: React.FormEvent, bin: RegisteredBin) => {
    e.preventDefault();
    setFleetFeedback(null);
    setSubmittingAssign(true);
    try {
      const res = await authFetch('/api/admin/assignments', {
        method: 'POST',
        headers: { 'Content-Type': 'application/json' },
        body: JSON.stringify({
          binId: bin.bin_id,
          workerId: assignWorkerId || undefined,
          priority: assignPriority,
          notes: assignNotes.trim(),
        }),
      });
      const data = await res.json().catch(() => ({}));
      if (!res.ok) {
        setFleetFeedback({ type: 'error', text: data.error || 'Failed to assign collection task.' });
        return;
      }
      setFleetFeedback({
        type: 'success',
        text:
          data.status === 'ASSIGNED'
            ? `Task ${data.assignmentId} assigned for ${bin.bin_id}.`
            : `Pending collection task ${data.assignmentId} queued for ${bin.bin_id}.`,
      });
      setAssignNotes('');
      await Promise.all([fetchBinsAndStatus(), refreshNotifCount()]);
    } finally {
      setSubmittingAssign(false);
    }
  };

  const handleManualSubmit = async (e: React.FormEvent) => {
    e.preventDefault();
    if (!selectedBinId) return;
    setManualFeedback(null);

    const num = Number(manualPct);
    if (!Number.isFinite(num) || num < 0 || num > 100) {
      setManualFeedback({ type: 'error', text: 'Capacity must be between 0 and 100%.' });
      return;
    }

    setSubmittingManual(true);
    try {
      const res = await authFetch(`/api/bins/${encodeURIComponent(selectedBinId)}/manual-reading`, {
        method: 'POST',
        headers: { 'Content-Type': 'application/json' },
        body: JSON.stringify({
          capacityPercentage: Math.round(num),
          notes: manualNotes.trim() || undefined,
          photoUrl: manualPhoto || undefined,
        }),
      });
      const data = await res.json().catch(() => ({}));
      if (!res.ok) {
        setManualFeedback({ type: 'error', text: data.error || 'Failed to save manual capacity reading.' });
        return;
      }
      setManualPct('');
      setManualNotes('');
      setManualPhoto(null);
      setManualFeedback({
        type: 'success',
        text: `Verified reading of ${Math.round(num)}% saved for ${selectedBinId}.`,
      });
      await Promise.all([
        fetchBinsAndStatus(),
        fetchBinReadings(selectedBinId),
        refreshNotifCount(),
      ]);
    } catch {
      setManualFeedback({ type: 'error', text: 'Network error recording capacity reading.' });
    } finally {
      setSubmittingManual(false);
    }
  };

  const handleOpticalAnalyze = async () => {
    if (!selectedImage || isAnalyzing) return;
    setIsAnalyzing(true);
    setAnalysisError(null);
    try {
      const result = await defaultBinMonitorService.analyzeBin(selectedImage, {
        binId: saveEstimateToBin && selectedBinId ? selectedBinId : undefined,
        saveEstimate: saveEstimateToBin && Boolean(selectedBinId),
      });
      setAnalysisResult(result);
      if (result.persistedToBin && selectedBinId) {
        await Promise.all([
          fetchBinsAndStatus(),
          fetchBinReadings(selectedBinId),
          refreshNotifCount(),
        ]);
      }
    } catch (err: any) {
      setAnalysisError(err?.message || 'Optical inspection failed.');
    } finally {
      setIsAnalyzing(false);
    }
  };

  const focusedBin = bins.find((b) => b.bin_id === selectedBinId) || null;
  const canInspectOrSave = Boolean(user && (user.role === 'collector' || user.role === 'admin'));

  const filteredBins = bins.filter((b) => {
    const cap = Number(b.current_capacity || 0);
    if (statusFilter === 'normal' && cap >= 80) return false;
    if (statusFilter === 'almost_full' && (cap < 80 || cap >= 100)) return false;
    if (statusFilter === 'full' && cap < 100) return false;
    if (statusFilter === 'active' && b.operational_status !== 'active') return false;
    if (statusFilter === 'inactive' && b.operational_status === 'active') return false;

    if (searchQuery.trim()) {
      const q = searchQuery.toLowerCase();
      return (
        b.bin_id.toLowerCase().includes(q) ||
        b.bin_name.toLowerCase().includes(q) ||
        b.location.toLowerCase().includes(q) ||
        (b.ward || b.zone || '').toLowerCase().includes(q) ||
        b.waste_category.toLowerCase().includes(q)
      );
    }
    return true;
  });

  const getSourceBadge = (source: string) => {
    switch (source) {
      case 'sensor':
        return { label: 'IoT Sensor', cls: 'bg-emerald-50 text-emerald-800 border-emerald-200' };
      case 'manual':
        return { label: 'Manual Verified', cls: 'bg-blue-50 text-blue-800 border-blue-200' };
      case 'estimated':
        return { label: 'AI Visual Estimate', cls: 'bg-amber-50 text-amber-800 border-amber-200' };
      default:
        return { label: 'Unmeasured', cls: 'bg-slate-100 text-slate-600 border-slate-200' };
    }
  };

  return (
    <div id="bin-monitor-page" className="max-w-7xl mx-auto px-4 sm:px-6 lg:px-8 py-8 sm:py-10 space-y-8">
      <div className="bg-white rounded-3xl border border-slate-200 p-6 sm:p-8 shadow-xs space-y-4">
        <div className="flex flex-col lg:flex-row lg:items-center justify-between gap-6">
          <div className="flex items-start gap-4">
            <div className="w-12 h-12 rounded-2xl bg-slate-900 text-white flex items-center justify-center shrink-0">
              <Trash2 className="w-6 h-6" />
            </div>
            <div className="space-y-1">
              <h1 className="text-2xl sm:text-3xl font-extrabold text-slate-900 tracking-tight">
                {t('monitorTitle')}
              </h1>
              <p className="text-sm text-slate-600 max-w-2xl">
                Real-time capacity telemetry for registered bins sourced from authenticated IoT ultrasonic sensors or authorized field inspections.
              </p>
            </div>
          </div>

          <div className="flex flex-wrap items-center gap-2.5">
            {sensorStatus && (
              <div
                className={`px-3.5 py-2 rounded-xl border text-xs font-semibold flex items-center gap-2 ${
                  sensorStatus.sensorGatewayConfigured
                    ? 'bg-emerald-50 border-emerald-200 text-emerald-900'
                    : 'bg-amber-50 border-amber-200 text-amber-900'
                }`}
              >
                {sensorStatus.sensorGatewayConfigured ? (
                  <Radio className="w-4 h-4 text-emerald-600" />
                ) : (
                  <WifiOff className="w-4 h-4 text-amber-600" />
                )}
                <span>
                  {sensorStatus.sensorGatewayConfigured
                    ? `IoT Gateway Ready (${sensorStatus.onlineSensors}/${sensorStatus.totalSensors} online)`
                    : 'IoT API Key Unconfigured (Manual Inspection Active)'}
                </span>
              </div>
            )}

            <button
              type="button"
              onClick={() => setShowIotGuide((prev) => !prev)}
              className="px-3 py-2 rounded-xl border border-slate-200 bg-white hover:bg-slate-50 text-xs font-semibold text-slate-700 flex items-center gap-1.5 cursor-pointer"
            >
              <Info className="w-3.5 h-3.5 text-slate-500" />
              <span>IoT Connection Info</span>
            </button>

            <button
              type="button"
              onClick={fetchBinsAndStatus}
              className="p-2.5 rounded-xl border border-slate-200 bg-white hover:bg-slate-50 text-slate-700 cursor-pointer"
              title={t('btnRefresh')}
            >
              <RefreshCw className={`w-4 h-4 ${loadingBins ? 'animate-spin' : ''}`} />
            </button>
          </div>
        </div>

        {showIotGuide && (
          <div className="p-4 rounded-2xl border border-slate-200 bg-slate-50 text-xs text-slate-700 space-y-2">
            <div className="flex items-center justify-between">
              <span className="font-bold text-slate-900">Hardware IoT Gateway Specification</span>
              <button
                type="button"
                onClick={() => setShowIotGuide(false)}
                className="text-slate-500 hover:text-slate-800 cursor-pointer"
              >
                <X className="w-4 h-4" />
              </button>
            </div>
            <p>
              To enable automated sensor ingestion, set <span className="font-mono font-semibold text-slate-900">IOT_SENSOR_API_KEY</span> in your server environment (<span className="font-mono">.env</span>). Hardware devices post fill percentages to <span className="font-mono font-semibold text-slate-900">POST /api/sensors/readings</span> with header <span className="font-mono font-semibold text-slate-900">x-sensor-api-key</span> and payload <span className="font-mono">{`{ "binId": "...", "sensorId": "...", "capacityPercentage": 0..100 }`}</span>. Until configured, manual inspection and optical checks remain active without simulated sensor data.
            </p>
          </div>
        )}
      </div>

      {/* Section 1: Registered Smart Bin Fleet */}
      <section id="smart-bin-live-status-board" className="space-y-5">
        <div className="flex flex-col sm:flex-row sm:items-center justify-between gap-3 border-b border-slate-200 pb-3">
          <div>
            <h2 className="text-xl font-bold text-slate-900">
              Registered Smart Bin Fleet ({bins.length})
            </h2>
            <p className="text-xs text-slate-500">
              Only administrator-registered bins appear here. Select any bin to record inspections, track collection workflow, or view reading history.
            </p>
          </div>
          {user?.role === 'admin' && (
            <div className="flex flex-wrap items-center gap-2">
              <button
                type="button"
                onClick={() => setShowRegisterForm((prev) => !prev)}
                className="px-3.5 py-2 rounded-xl bg-emerald-600 hover:bg-emerald-700 text-white text-xs font-bold flex items-center gap-1.5 cursor-pointer"
              >
                <Plus className="w-4 h-4" />
                <span>{showRegisterForm ? 'Close Form' : 'Register Smart Bin'}</span>
              </button>
              <button
                type="button"
                onClick={() => onNavigate('admin')}
                className="px-3.5 py-2 rounded-xl border border-slate-200 bg-white hover:bg-slate-50 text-slate-700 text-xs font-bold cursor-pointer"
              >
                Open Admin Console
              </button>
            </div>
          )}
        </div>

        {fleetFeedback && (
          <div
            className={`p-3.5 rounded-2xl border text-xs flex items-center justify-between gap-2 ${
              fleetFeedback.type === 'success'
                ? 'bg-emerald-50 border-emerald-200 text-emerald-900'
                : 'bg-rose-50 border-rose-200 text-rose-900'
            }`}
          >
            <div className="flex items-center gap-2">
              {fleetFeedback.type === 'success' ? (
                <CheckCircle2 className="w-4 h-4 text-emerald-600 shrink-0" />
              ) : (
                <AlertCircle className="w-4 h-4 text-rose-600 shrink-0" />
              )}
              <span>{fleetFeedback.text}</span>
            </div>
            <button
              type="button"
              onClick={() => setFleetFeedback(null)}
              className="p-1 rounded hover:bg-black/5 cursor-pointer"
            >
              <X className="w-3.5 h-3.5" />
            </button>
          </div>
        )}

        {/* Inline Admin Registration Form */}
        {user?.role === 'admin' && showRegisterForm && (
          <form
            onSubmit={handleRegisterBin}
            className="bg-white rounded-3xl border border-emerald-200 p-6 space-y-4 text-xs"
          >
            <div className="flex items-center justify-between">
              <h3 className="text-sm font-bold text-slate-900">Register New Smart Bin</h3>
              <button
                type="button"
                onClick={() => setShowRegisterForm(false)}
                className="p-1 rounded hover:bg-slate-100 cursor-pointer"
              >
                <X className="w-4 h-4 text-slate-500" />
              </button>
            </div>

            <div className="grid grid-cols-1 sm:grid-cols-2 lg:grid-cols-4 gap-3">
              <div className="space-y-1">
                <label className="font-semibold text-slate-700">Unique Bin ID *</label>
                <input
                  type="text"
                  value={regBinId}
                  onChange={(e) => setRegBinId(e.target.value)}
                  placeholder="e.g. BIN-W04-PL01"
                  className="w-full px-3 py-2 rounded-xl border border-slate-300 font-mono uppercase"
                  required
                />
              </div>

              <div className="space-y-1">
                <label className="font-semibold text-slate-700">Bin Name *</label>
                <input
                  type="text"
                  value={regBinName}
                  onChange={(e) => setRegBinName(e.target.value)}
                  placeholder="e.g. Market Square Recyclables"
                  className="w-full px-3 py-2 rounded-xl border border-slate-300"
                  required
                />
              </div>

              <div className="space-y-1">
                <label className="font-semibold text-slate-700">Physical Location *</label>
                <input
                  type="text"
                  value={regLocation}
                  onChange={(e) => setRegLocation(e.target.value)}
                  placeholder="e.g. Main Bus Stand East Gate"
                  className="w-full px-3 py-2 rounded-xl border border-slate-300"
                  required
                />
              </div>

              <div className="space-y-1">
                <label className="font-semibold text-slate-700">Assigned Ward *</label>
                <input
                  type="text"
                  value={regWard}
                  onChange={(e) => setRegWard(e.target.value)}
                  placeholder="e.g. Ward 12"
                  className="w-full px-3 py-2 rounded-xl border border-slate-300"
                  required
                />
              </div>

              <div className="space-y-1">
                <label className="font-semibold text-slate-700">Waste Category *</label>
                <select
                  value={regCategory}
                  onChange={(e) => setRegCategory(e.target.value as WasteCategory)}
                  className="w-full px-3 py-2 rounded-xl border border-slate-300 bg-white"
                >
                  {WASTE_CATEGORIES.map((c) => (
                    <option key={c} value={c}>
                      {c}
                    </option>
                  ))}
                </select>
              </div>

              <div className="space-y-1">
                <label className="font-semibold text-slate-700">Monitoring Method *</label>
                <select
                  value={regMethod}
                  onChange={(e) => setRegMethod(e.target.value as MonitoringMethod)}
                  className="w-full px-3 py-2 rounded-xl border border-slate-300 bg-white"
                >
                  <option value="manual">Manual Inspection</option>
                  <option value="iot">IoT Sensor</option>
                </select>
              </div>

              <div className="space-y-1">
                <label className="font-semibold text-slate-700">Sensor / Device ID (optional)</label>
                <input
                  type="text"
                  value={regSensorId}
                  onChange={(e) => setRegSensorId(e.target.value)}
                  placeholder="e.g. SNR-ULT-104"
                  className="w-full px-3 py-2 rounded-xl border border-slate-300 font-mono"
                />
              </div>

              <div className="space-y-1">
                <label className="font-semibold text-slate-700">Operational Status *</label>
                <select
                  value={regOpStatus}
                  onChange={(e) => setRegOpStatus(e.target.value as BinOperationalStatus)}
                  className="w-full px-3 py-2 rounded-xl border border-slate-300 bg-white"
                >
                  <option value="active">Active</option>
                  <option value="inactive">Inactive</option>
                  <option value="maintenance">Maintenance</option>
                </select>
              </div>

              {workers.length > 0 && (
                <div className="space-y-1 sm:col-span-2">
                  <label className="font-semibold text-slate-700">Default Assigned Worker (optional)</label>
                  <select
                    value={regWorkerId}
                    onChange={(e) => setRegWorkerId(e.target.value)}
                    className="w-full px-3 py-2 rounded-xl border border-slate-300 bg-white"
                  >
                    <option value="">-- Unassigned --</option>
                    {workers.map((w) => (
                      <option key={w.id} value={w.id}>
                        {w.full_name} ({w.assigned_zone})
                      </option>
                    ))}
                  </select>
                </div>
              )}
            </div>

            <div className="flex justify-end gap-2 pt-1">
              <button
                type="button"
                onClick={() => setShowRegisterForm(false)}
                className="px-4 py-2 rounded-xl border border-slate-200 text-slate-700 font-bold cursor-pointer"
              >
                Cancel
              </button>
              <button
                type="submit"
                disabled={submittingReg}
                className="px-5 py-2 rounded-xl bg-emerald-600 hover:bg-emerald-700 text-white font-bold cursor-pointer disabled:opacity-60"
              >
                {submittingReg ? 'Saving...' : 'Save Registered Bin'}
              </button>
            </div>
          </form>
        )}

        {/* Fleet Filters (shown when bins exist) */}
        {bins.length > 0 && (
          <div className="flex flex-col md:flex-row md:items-center justify-between gap-3">
            <div className="flex flex-wrap gap-1.5">
              {[
                { id: 'all' as const, label: `All (${bins.length})` },
                { id: 'normal' as const, label: 'Normal (0–79%)' },
                { id: 'almost_full' as const, label: 'Almost Full (80–99%)' },
                { id: 'full' as const, label: 'Full (100%)' },
                { id: 'active' as const, label: 'Active' },
                { id: 'inactive' as const, label: 'Inactive' },
              ].map((f) => (
                <button
                  key={f.id}
                  type="button"
                  onClick={() => setStatusFilter(f.id)}
                  className={`px-3 py-1.5 rounded-xl text-xs font-semibold border cursor-pointer ${
                    statusFilter === f.id
                      ? 'bg-slate-900 text-white border-slate-900'
                      : 'bg-white text-slate-600 border-slate-200 hover:bg-slate-50'
                  }`}
                >
                  {f.label}
                </button>
              ))}
            </div>

            <div className="relative w-full md:w-72">
              <Search className="w-4 h-4 text-slate-400 absolute left-3 top-2.5" />
              <input
                type="text"
                value={searchQuery}
                onChange={(e) => setSearchQuery(e.target.value)}
                placeholder="Search ID, ward, location..."
                className="w-full pl-9 pr-3 py-2 rounded-xl border border-slate-200 bg-white text-xs"
              />
            </div>
          </div>
        )}

        {loadingBins ? (
          <div className="bg-white rounded-3xl border border-slate-200 p-12 text-center text-xs text-slate-500">
            {t('loadingText')}
          </div>
        ) : bins.length === 0 ? (
          <div className="bg-white rounded-3xl border border-dashed border-slate-300 p-12 text-center space-y-3">
            <Trash2 className="w-10 h-10 text-slate-300 mx-auto" />
            <h3 className="text-base font-bold text-slate-900">No Smart Bins Registered Yet</h3>
            <p className="text-xs text-slate-500 max-w-md mx-auto">
              There are currently zero registered bins in the database. Register a smart bin with a unique Bin ID, ward, waste category, and monitoring method to start live capacity telemetry.
            </p>
            <div className="pt-2">
              {user?.role === 'admin' ? (
                <button
                  type="button"
                  onClick={() => setShowRegisterForm(true)}
                  className="px-4 py-2.5 rounded-xl bg-emerald-600 hover:bg-emerald-700 text-white text-xs font-bold cursor-pointer"
                >
                  Register First Smart Bin
                </button>
              ) : (
                <button
                  type="button"
                  onClick={() => onNavigate('auth')}
                  className="px-4 py-2.5 rounded-xl bg-slate-900 text-white text-xs font-bold cursor-pointer"
                >
                  Sign In as Administrator
                </button>
              )}
            </div>
          </div>
        ) : filteredBins.length === 0 ? (
          <div className="bg-white rounded-3xl border border-slate-200 p-8 text-center text-xs text-slate-500">
            No registered bins match the active filter.
          </div>
        ) : (
          <div className="grid grid-cols-1 md:grid-cols-2 lg:grid-cols-3 gap-5">
            {filteredBins.map((bin) => {
              const isSelected = bin.bin_id === selectedBinId;
              const src = getSourceBadge(bin.capacity_source);
              const cap = Number(bin.current_capacity || 0);
              const capStatus = getExactBinStatus(cap);
              const wardLabel = bin.ward || bin.zone || 'General';
              const methodLabel = bin.monitoring_method === 'iot' ? 'IoT Sensor' : 'Manual Inspection';

              return (
                <button
                  key={bin.id}
                  type="button"
                  onClick={() => {
                    setSelectedBinId(bin.bin_id);
                    onClearFocusedBin?.();
                  }}
                  className={`text-left p-5 rounded-3xl border transition-all bg-white space-y-3.5 cursor-pointer ${
                    isSelected
                      ? 'border-emerald-600 ring-2 ring-emerald-500/20 shadow-sm'
                      : 'border-slate-200 hover:border-slate-300'
                  }`}
                >
                  <div className="flex items-start justify-between gap-2">
                    <div>
                      <span className="font-mono text-xs font-extrabold text-slate-900 block">
                        {bin.bin_id}
                      </span>
                      <h3 className="text-sm font-bold text-slate-800">{bin.bin_name}</h3>
                    </div>
                    <span className={`px-2.5 py-0.5 rounded text-[11px] font-bold border ${capStatus.badgeClass}`}>
                      {capStatus.label}
                    </span>
                  </div>

                  <div className="text-xs text-slate-600 space-y-1">
                    <div className="flex items-start gap-1.5">
                      <MapPin className="w-3.5 h-3.5 text-slate-400 shrink-0 mt-0.5" />
                      <span>
                        {bin.location} · {wardLabel}
                      </span>
                    </div>
                    <div className="text-[11px] text-slate-500">
                      {bin.waste_category} · {methodLabel}
                    </div>
                  </div>

                  <div className="space-y-1.5">
                    <div className="flex items-center justify-between text-xs">
                      <span className="font-mono font-black text-lg text-slate-900 tabular-nums">
                        {cap}%
                      </span>
                      <span className={`px-2 py-0.5 rounded text-[10px] font-bold border ${src.cls}`}>
                        {src.label}
                      </span>
                    </div>
                    <div className="w-full h-2.5 rounded-full bg-slate-100 overflow-hidden">
                      <div className={`h-full transition-all ${capStatus.barClass}`} style={{ width: `${cap}%` }} />
                    </div>
                  </div>

                  <div className="pt-2 border-t border-slate-100 flex items-center justify-between text-[11px] text-slate-500">
                    <span>
                      {bin.active_assignment_status
                        ? `Collection: ${bin.active_assignment_status.replace('_', ' ')}`
                        : bin.sensor_id
                          ? `Sensor ${bin.sensor_id} (${bin.sensor_status})`
                          : 'Manual Monitoring'}
                    </span>
                    <span className="capitalize font-semibold">{bin.operational_status}</span>
                  </div>
                </button>
              );
            })}
          </div>
        )}
      </section>

      {/* Focused Bin Telemetry, Collection Workflow, Manual Inspection & Reading History */}
      {focusedBin && (
        <section
          id="focused-bin-details-panel"
          className="bg-white rounded-3xl border border-slate-200 p-6 sm:p-8 shadow-xs space-y-6"
        >
          {(() => {
            const focusedCap = Number(focusedBin.current_capacity || 0);
            const focusedStatus = getExactBinStatus(focusedCap);
            const wardLabel = focusedBin.ward || focusedBin.zone || 'General';
            const workflowStage = focusedBin.active_assignment_status;
            return (
              <>
                <div className="flex flex-col md:flex-row md:items-center justify-between gap-4 border-b border-slate-100 pb-4">
                  <div className="space-y-1">
                    <div className="flex items-center gap-2 flex-wrap">
                      <span className="font-mono text-sm font-black text-slate-900">
                        {focusedBin.bin_id}
                      </span>
                      <span className={`px-2.5 py-0.5 rounded border text-[11px] font-bold ${focusedStatus.badgeClass}`}>
                        {focusedStatus.label}
                      </span>
                      {focusedBin.operational_status !== 'active' && (
                        <span className="px-2 py-0.5 rounded bg-amber-50 border border-amber-200 text-amber-800 text-[11px] font-bold">
                          <Wrench className="w-3 h-3 inline mr-1" />
                          {focusedBin.operational_status}
                        </span>
                      )}
                    </div>
                    <p className="text-xs text-slate-600">
                      {focusedBin.bin_name} · {focusedBin.waste_category} · {focusedBin.location} · Ward: {wardLabel} · Method:{' '}
                      {focusedBin.monitoring_method === 'iot' ? 'IoT Sensor' : 'Manual Inspection'}
                      {focusedBin.sensor_id ? ` (${focusedBin.sensor_id} – ${focusedBin.sensor_status})` : ''}
                    </p>
                    <p className="text-[11px] font-mono text-slate-400">
                      {focusedBin.last_capacity_update
                        ? `Last capacity update: ${new Date(focusedBin.last_capacity_update).toLocaleString()}`
                        : 'Awaiting first verified reading'}
                    </p>
                  </div>

                  <div className="flex items-center gap-4">
                    {user?.role === 'admin' && (
                      <button
                        type="button"
                        onClick={() => handleToggleBinStatus(focusedBin)}
                        className="px-3 py-1.5 rounded-xl border border-slate-200 hover:bg-slate-50 text-xs font-bold text-slate-700 cursor-pointer"
                      >
                        {focusedBin.operational_status === 'active' ? 'Mark Inactive' : 'Activate Bin'}
                      </button>
                    )}
                    <div className="text-right">
                      <div className="text-2xl font-black font-mono tabular-nums text-slate-900">
                        {focusedCap}%
                      </div>
                      <span className="text-[11px] text-slate-500">
                        Source: {getSourceBadge(focusedBin.capacity_source).label}
                      </span>
                    </div>
                  </div>
                </div>

                {/* Collection Workflow Tracker (Task 6) */}
                <div className="p-5 rounded-2xl border border-slate-200 bg-slate-50/70 space-y-4">
                  <div className="flex flex-col sm:flex-row sm:items-center justify-between gap-2">
                    <div>
                      <h3 className="text-sm font-bold text-slate-900 flex items-center gap-2">
                        <Truck className="w-4 h-4 text-emerald-600" />
                        <span>Collection Workflow Lifecycle</span>
                      </h3>
                      <p className="text-xs text-slate-500">
                        Pending → Assigned → In Progress → Completed (capacity updates only upon verified worker emptying or authorized manual check).
                      </p>
                    </div>
                    {focusedBin.last_collection_at && (
                      <span className="text-[11px] font-mono text-emerald-800 bg-emerald-50 border border-emerald-200 px-2.5 py-1 rounded-lg">
                        Last Emptied: {new Date(focusedBin.last_collection_at).toLocaleString()}
                      </span>
                    )}
                  </div>

                  {/* Lifecycle Step Indicator */}
                  <div className="grid grid-cols-4 gap-2 text-center text-[11px] font-bold">
                    {[
                      {
                        label: 'Pending',
                        active: workflowStage === 'PENDING',
                        passed: ['ASSIGNED', 'ACCEPTED', 'IN_PROGRESS'].includes(workflowStage || ''),
                      },
                      {
                        label: 'Assigned',
                        active: workflowStage === 'ASSIGNED' || workflowStage === 'ACCEPTED',
                        passed: workflowStage === 'IN_PROGRESS',
                      },
                      {
                        label: 'In Progress',
                        active: workflowStage === 'IN_PROGRESS',
                        passed: false,
                      },
                      {
                        label: 'Completed',
                        active: !workflowStage && Boolean(focusedBin.last_collection_at),
                        passed: false,
                      },
                    ].map((step) => (
                      <div
                        key={step.label}
                        className={`py-2 px-2 rounded-xl border ${
                          step.active
                            ? 'bg-emerald-600 text-white border-emerald-600'
                            : step.passed
                              ? 'bg-emerald-50 text-emerald-800 border-emerald-200'
                              : 'bg-white text-slate-500 border-slate-200'
                        }`}
                      >
                        {step.label}
                      </div>
                    ))}
                  </div>

                  {workflowStage && (
                    <div className="text-xs text-slate-700 flex flex-wrap items-center justify-between gap-2 bg-white rounded-xl border border-slate-200 p-3">
                      <div>
                        Open Task <span className="font-mono font-bold">{focusedBin.active_assignment_id}</span> · Stage:{' '}
                        <span className="font-bold">{workflowStage}</span>
                        {focusedBin.active_assignment_worker_name
                          ? ` · Worker: ${focusedBin.active_assignment_worker_name}`
                          : ' · Awaiting worker assignment'}
                      </div>
                      {(user?.role === 'collector' || user?.role === 'admin') && (
                        <button
                          type="button"
                          onClick={() => onNavigate('collector')}
                          className="px-3 py-1.5 rounded-lg bg-slate-900 text-white font-bold text-[11px] cursor-pointer"
                        >
                          Open Worker Verification Portal
                        </button>
                      )}
                    </div>
                  )}

                  {user?.role === 'admin' && (!workflowStage || workflowStage === 'PENDING') && (
                    <form
                      onSubmit={(e) => handleAssignCollectionTask(e, focusedBin)}
                      className="grid grid-cols-1 sm:grid-cols-4 gap-2.5 text-xs pt-1"
                    >
                      <select
                        value={assignWorkerId}
                        onChange={(e) => setAssignWorkerId(e.target.value)}
                        className="px-3 py-2 rounded-xl border border-slate-300 bg-white"
                      >
                        <option value="">
                          {workflowStage === 'PENDING' ? 'Select worker to assign...' : 'Queue Pending / Unassigned'}
                        </option>
                        {workers.map((w) => (
                          <option key={w.id} value={w.id}>
                            {w.full_name} ({w.assigned_zone})
                          </option>
                        ))}
                      </select>
                      <select
                        value={assignPriority}
                        onChange={(e) => setAssignPriority(e.target.value as AssignmentPriority)}
                        className="px-3 py-2 rounded-xl border border-slate-300 bg-white"
                      >
                        <option value="Critical">Critical</option>
                        <option value="High">High</option>
                        <option value="Medium">Medium</option>
                        <option value="Low">Low</option>
                      </select>
                      <input
                        type="text"
                        value={assignNotes}
                        onChange={(e) => setAssignNotes(e.target.value)}
                        placeholder="Collection instructions..."
                        className="px-3 py-2 rounded-xl border border-slate-300 bg-white"
                      />
                      <button
                        type="submit"
                        disabled={submittingAssign || (workflowStage === 'PENDING' && !assignWorkerId)}
                        className="px-4 py-2 rounded-xl bg-emerald-600 hover:bg-emerald-700 text-white font-bold cursor-pointer disabled:opacity-50"
                      >
                        {submittingAssign
                          ? 'Saving...'
                          : assignWorkerId
                            ? 'Assign Collection Worker'
                            : 'Create Pending Task'}
                      </button>
                    </form>
                  )}
                </div>
              </>
            );
          })()}

          <div className="grid grid-cols-1 lg:grid-cols-12 gap-6">
            {/* Manual Inspection Form (Collector / Admin) */}
            <div className="lg:col-span-5 space-y-4">
              <div className="p-5 rounded-2xl border border-slate-200 bg-slate-50/70 space-y-4">
                <div className="flex items-center gap-2">
                  <ClipboardCheck className="w-4 h-4 text-blue-600" />
                  <h3 className="text-sm font-bold text-slate-900">Record Verified Manual Inspection</h3>
                </div>

                {!canInspectOrSave ? (
                  <div className="text-xs text-slate-600 space-y-2">
                    <p>Only authenticated Collection Workers or Administrators can submit verified manual bin capacity inspections.</p>
                    <button
                      type="button"
                      onClick={() => onNavigate('auth')}
                      className="px-3.5 py-2 rounded-xl bg-slate-900 text-white font-bold cursor-pointer"
                    >
                      Sign In
                    </button>
                  </div>
                ) : (
                  <form onSubmit={handleManualSubmit} className="space-y-3">
                    {manualFeedback && (
                      <div
                        className={`p-3 rounded-xl border text-xs flex items-center gap-2 ${
                          manualFeedback.type === 'success'
                            ? 'bg-emerald-50 border-emerald-200 text-emerald-900'
                            : 'bg-rose-50 border-rose-200 text-rose-900'
                        }`}
                      >
                        {manualFeedback.type === 'success' ? (
                          <CheckCircle2 className="w-4 h-4 text-emerald-600 shrink-0" />
                        ) : (
                          <AlertCircle className="w-4 h-4 text-rose-600 shrink-0" />
                        )}
                        <span>{manualFeedback.text}</span>
                      </div>
                    )}

                    <div>
                      <label className="block text-xs font-bold text-slate-700 mb-1">
                        Verified Capacity Percentage (0–100%)
                      </label>
                      <input
                        type="number"
                        min={0}
                        max={100}
                        value={manualPct}
                        onChange={(e) => setManualPct(e.target.value)}
                        placeholder="e.g. 85"
                        className="w-full px-3 py-2 rounded-xl border border-slate-300 bg-white font-mono text-sm font-bold"
                        required
                      />
                    </div>

                    <div>
                      <label className="block text-xs font-bold text-slate-700 mb-1">
                        Inspection Notes
                      </label>
                      <input
                        type="text"
                        value={manualNotes}
                        onChange={(e) => setManualNotes(e.target.value)}
                        placeholder="Physical visual check remarks..."
                        className="w-full px-3 py-2 rounded-xl border border-slate-300 bg-white text-xs"
                      />
                    </div>

                    <div>
                      <label className="block text-xs font-bold text-slate-700 mb-1">
                        Optional Inspection Photo
                      </label>
                      <input
                        type="file"
                        accept="image/*"
                        onChange={(e) => {
                          const file = e.target.files?.[0];
                          if (!file) return;
                          const reader = new FileReader();
                          reader.onload = (ev) => setManualPhoto((ev.target?.result as string) || null);
                          reader.readAsDataURL(file);
                        }}
                        className="text-xs text-slate-600"
                      />
                    </div>

                    <button
                      type="submit"
                      disabled={submittingManual}
                      className="w-full py-2.5 rounded-xl bg-blue-600 hover:bg-blue-700 text-white text-xs font-bold cursor-pointer disabled:opacity-50"
                    >
                      {submittingManual ? 'Saving Reading...' : 'Save Verified Capacity Reading'}
                    </button>
                  </form>
                )}
              </div>
            </div>

            {/* Database Capacity Reading Timeline */}
            <div className="lg:col-span-7 space-y-3">
              <div className="flex items-center justify-between">
                <h3 className="text-sm font-bold text-slate-900 flex items-center gap-2">
                  <Clock className="w-4 h-4 text-emerald-600" />
                  <span>Capacity Reading History ({focusedBin.bin_id})</span>
                </h3>
                <span className="text-xs font-mono text-slate-500 tabular-nums">
                  {readings.length} readings
                </span>
              </div>

              {loadingReadings ? (
                <p className="text-xs text-slate-500 py-6">{t('loadingText')}</p>
              ) : readings.length === 0 ? (
                <div className="p-8 rounded-2xl border border-dashed border-slate-200 text-center text-xs text-slate-500">
                  No sensor or manual capacity readings logged yet for {focusedBin.bin_id}.
                </div>
              ) : (
                <div className="max-h-72 overflow-y-auto divide-y divide-slate-100 border border-slate-200 rounded-2xl">
                  {readings.map((r) => {
                    const src = getSourceBadge(r.source_type);
                    const readingStatus = getExactBinStatus(r.capacity_percentage);
                    return (
                      <div key={r.id} className="p-3.5 flex items-start justify-between gap-3 text-xs">
                        <div className="space-y-1 min-w-0">
                          <div className="flex items-center gap-2 flex-wrap">
                            <span className="font-mono font-black text-slate-900 tabular-nums">
                              {r.capacity_percentage}%
                            </span>
                            <span className={`px-2 py-0.5 rounded text-[10px] font-bold border ${readingStatus.badgeClass}`}>
                              {readingStatus.label}
                            </span>
                            <span className={`px-2 py-0.5 rounded text-[10px] font-bold border ${src.cls}`}>
                              {src.label}
                            </span>
                            {r.worker_name && <span className="text-slate-600">by {r.worker_name}</span>}
                            {r.sensor_id && <span className="font-mono text-slate-500">Sensor {r.sensor_id}</span>}
                          </div>
                          {r.notes && <p className="text-slate-600">{r.notes}</p>}
                        </div>
                        <span className="text-[11px] font-mono text-slate-400 shrink-0 tabular-nums">
                          {new Date(r.recorded_at).toLocaleString()}
                        </span>
                      </div>
                    );
                  })}
                </div>
              )}
            </div>
          </div>
        </section>
      )}

      {/* Section 2: Optical AI Visual Estimate Tool */}
      <section className="bg-white rounded-3xl border border-slate-200 p-6 sm:p-8 shadow-xs space-y-6">
        <div className="flex flex-col md:flex-row md:items-center justify-between gap-4 border-b border-slate-100 pb-4">
          <div className="flex items-start gap-3">
            <div className="w-10 h-10 rounded-xl bg-amber-50 border border-amber-200 text-amber-700 flex items-center justify-center shrink-0">
              <Eye className="w-5 h-5" />
            </div>
            <div>
              <h2 className="text-lg font-bold text-slate-900">
                Optical Bin Fill Estimate (AI Visual Inspection)
              </h2>
              <p className="text-xs text-slate-500">
                {t('monitorSensorNotice')}
              </p>
            </div>
          </div>
        </div>

        <div className="grid grid-cols-1 lg:grid-cols-12 gap-6 items-start">
          <div className="lg:col-span-6 space-y-4">
            <div className="flex flex-wrap gap-2">
              <button
                type="button"
                onClick={isCameraActive ? stopCamera : startCamera}
                className={`px-4 py-2 rounded-xl text-xs font-bold flex items-center gap-2 border cursor-pointer ${
                  isCameraActive
                    ? 'bg-rose-50 border-rose-300 text-rose-800'
                    : 'bg-slate-900 text-white border-slate-900'
                }`}
              >
                <Camera className="w-4 h-4" />
                <span>{isCameraActive ? 'Stop Camera' : 'Open Camera'}</span>
              </button>

              {isCameraActive && (
                <button
                  type="button"
                  onClick={() => {
                    setFacingMode((prev) => (prev === 'environment' ? 'user' : 'environment'));
                    startCamera();
                  }}
                  className="px-3 py-2 rounded-xl text-xs font-semibold border border-slate-200 bg-white text-slate-700 cursor-pointer"
                >
                  Switch Camera
                </button>
              )}

              <button
                type="button"
                onClick={() => fileInputRef.current?.click()}
                className="px-4 py-2 rounded-xl text-xs font-bold flex items-center gap-2 border border-slate-300 bg-white hover:bg-slate-50 text-slate-800 cursor-pointer"
              >
                <Upload className="w-4 h-4 text-blue-600" />
                <span>Upload Bin Photo</span>
              </button>

              <input
                ref={fileInputRef}
                type="file"
                accept="image/*"
                className="hidden"
                onChange={(e) => {
                  const file = e.target.files?.[0];
                  if (!file) return;
                  const reader = new FileReader();
                  reader.onload = (ev) => {
                    stopCamera();
                    setSelectedImage((ev.target?.result as string) || null);
                    setAnalysisResult(null);
                    setAnalysisError(null);
                  };
                  reader.readAsDataURL(file);
                  e.target.value = '';
                }}
              />
            </div>

            {cameraError && (
              <div className="p-3 rounded-xl bg-rose-50 border border-rose-200 text-xs text-rose-800">
                {cameraError}
              </div>
            )}

            {isCameraActive ? (
              <div className="space-y-3">
                <video
                  ref={videoRef}
                  autoPlay
                  playsInline
                  muted
                  className="w-full rounded-2xl bg-slate-950 aspect-video object-cover"
                />
                <button
                  type="button"
                  onClick={captureFrame}
                  className="w-full py-2.5 rounded-xl bg-emerald-600 text-white text-xs font-bold cursor-pointer"
                >
                  Capture Bin Frame
                </button>
              </div>
            ) : selectedImage ? (
              <div className="relative rounded-2xl overflow-hidden border border-slate-200 bg-slate-100 aspect-video">
                <img src={selectedImage} alt="Bin snapshot" className="w-full h-full object-contain" />
                <button
                  type="button"
                  onClick={() => {
                    setSelectedImage(null);
                    setAnalysisResult(null);
                  }}
                  className="absolute top-3 right-3 p-1.5 rounded-lg bg-white border border-slate-200 text-slate-700 cursor-pointer"
                >
                  <X className="w-4 h-4" />
                </button>
              </div>
            ) : (
              <div
                onClick={() => fileInputRef.current?.click()}
                className="border-2 border-dashed border-slate-300 rounded-2xl p-8 text-center text-xs text-slate-500 cursor-pointer hover:border-blue-400"
              >
                Click to upload or capture an image of a waste bin interior/exterior for optical capacity estimation.
              </div>
            )}

            {canInspectOrSave && focusedBin && (
              <label className="flex items-center gap-2 text-xs text-slate-700 cursor-pointer">
                <input
                  type="checkbox"
                  checked={saveEstimateToBin}
                  onChange={(e) => setSaveEstimateToBin(e.target.checked)}
                  className="rounded border-slate-300"
                />
                <span>
                  Save this visual estimate to <strong>{focusedBin.bin_id}</strong> (tagged as AI Estimate)
                </span>
              </label>
            )}

            {analysisError && (
              <div className="p-3 rounded-xl bg-rose-50 border border-rose-200 text-xs text-rose-800">
                {analysisError}
              </div>
            )}

            <button
              type="button"
              disabled={!selectedImage || isAnalyzing}
              onClick={handleOpticalAnalyze}
              className="w-full py-3 rounded-xl bg-slate-900 hover:bg-slate-800 text-white text-xs font-bold flex items-center justify-center gap-2 disabled:opacity-40 cursor-pointer"
            >
              <Sparkles className="w-4 h-4 text-amber-400" />
              <span>{isAnalyzing ? 'Estimating...' : t('monitorAnalyzeBtn')}</span>
            </button>
          </div>

          <div className="lg:col-span-6">
            {!analysisResult ? (
              <div className="p-10 rounded-2xl border border-dashed border-slate-200 bg-slate-50/50 text-center space-y-2 text-xs text-slate-500">
                <Info className="w-6 h-6 text-slate-400 mx-auto" />
                <p>No optical estimate analyzed yet. AI estimates are never presented as physical IoT hardware sensor measurements.</p>
              </div>
            ) : (
              <div className="p-5 rounded-2xl border border-amber-200 bg-amber-50/40 space-y-3 text-xs">
                <div className="flex items-center justify-between">
                  <span className="font-bold text-amber-900">{analysisResult.sourceLabel}</span>
                  <span className="font-mono font-black text-lg text-slate-900 tabular-nums">
                    {analysisResult.fillPercentage}%
                  </span>
                </div>
                <p className="text-slate-700">{analysisResult.message}</p>
                <div className="p-3 rounded-xl bg-white border border-slate-200">
                  <span className="font-bold text-slate-900 block">Recommended Action</span>
                  <span className="text-slate-600">{analysisResult.action}</span>
                </div>
                {analysisResult.persistedToBin && (
                  <div className="text-emerald-800 font-semibold flex items-center gap-1.5">
                    <CheckCircle2 className="w-4 h-4 text-emerald-600" />
                    <span>Estimate recorded in database for {selectedBinId}.</span>
                  </div>
                )}
              </div>
            )}
          </div>
        </div>
      </section>
    </div>
  );
};
