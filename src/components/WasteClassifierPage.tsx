import React, { useState, useRef, useEffect, useCallback } from 'react';
import { Page, WasteClassificationResult } from '../types';
import {
  Sparkles,
  Upload,
  Camera,
  Trash2,
  RefreshCw,
  CheckCircle2,
  AlertCircle,
  Clock,
  Leaf,
  Lightbulb,
  Recycle,
  Info,
  X,
  FolderUp,
  ArrowRight,
  RotateCcw,
  MapPin,
} from 'lucide-react';
import { CATEGORY_MAPPINGS, defaultClassifierService } from '../services/classifierService';
import { useTranslation } from '../contexts/LanguageContext';
import { useAuth } from '../contexts/AuthContext';

interface WasteClassifierPageProps {
  onNavigate: (page: Page) => void;
}

export const WasteClassifierPage: React.FC<WasteClassifierPageProps> = ({ onNavigate }) => {
  const { t } = useTranslation();
  const { user, authFetch, realtimeTick } = useAuth();

  const [selectedImage, setSelectedImage] = useState<string | null>(null);
  const [selectedFileName, setSelectedFileName] = useState<string | null>(null);
  const [selectedFileSize, setSelectedFileSize] = useState<string | null>(null);
  const [isFromCamera, setIsFromCamera] = useState<boolean>(false);
  const [isDragOver, setIsDragOver] = useState<boolean>(false);

  const [fileErrorMessage, setFileErrorMessage] = useState<string | null>(null);
  const [cameraError, setCameraError] = useState<string | null>(null);
  const [analysisError, setAnalysisError] = useState<string | null>(null);

  const [isCameraActive, setIsCameraActive] = useState<boolean>(false);
  const videoRef = useRef<HTMLVideoElement | null>(null);
  const streamRef = useRef<MediaStream | null>(null);
  const fileInputRef = useRef<HTMLInputElement | null>(null);

  const [isAnalyzing, setIsAnalyzing] = useState<boolean>(false);
  const [analysisResult, setAnalysisResult] = useState<WasteClassificationResult | null>(null);
  const [history, setHistory] = useState<WasteClassificationResult[]>([]);
  const [loadingHistory, setLoadingHistory] = useState<boolean>(true);

  const loadClassifications = useCallback(async () => {
    try {
      const res = await authFetch('/api/classifications');
      if (res.ok) {
        const data = await res.json();
        setHistory(Array.isArray(data.classifications) ? data.classifications : []);
      }
    } catch {
      // non-blocking
    } finally {
      setLoadingHistory(false);
    }
  }, [authFetch]);

  useEffect(() => {
    loadClassifications();
  }, [loadClassifications, realtimeTick]);

  const stopCamera = () => {
    if (streamRef.current) {
      streamRef.current.getTracks().forEach((track) => {
        try {
          track.stop();
        } catch {
          // safe cleanup
        }
      });
      streamRef.current = null;
    }
    if (videoRef.current) {
      videoRef.current.srcObject = null;
    }
    setIsCameraActive(false);
  };

  useEffect(() => {
    return () => {
      stopCamera();
    };
  }, []);

  useEffect(() => {
    if (isCameraActive && videoRef.current && streamRef.current) {
      videoRef.current.srcObject = streamRef.current;
      videoRef.current.play().catch(() => {});
    }
  }, [isCameraActive]);

  const startCamera = async () => {
    setCameraError(null);
    setFileErrorMessage(null);
    setAnalysisError(null);
    stopCamera();

    if (
      typeof navigator === 'undefined' ||
      !navigator.mediaDevices ||
      typeof navigator.mediaDevices.getUserMedia !== 'function'
    ) {
      setCameraError('Camera access is unavailable in this browser. Please upload an image file instead.');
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
      setIsCameraActive(true);
    } catch {
      setCameraError('Camera permission denied or no camera device detected. Please upload an image instead.');
      setIsCameraActive(false);
    }
  };

  const capturePhoto = () => {
    if (!videoRef.current) return;
    const video = videoRef.current;
    const width = video.videoWidth || 640;
    const height = video.videoHeight || 480;
    const canvas = document.createElement('canvas');
    canvas.width = width;
    canvas.height = height;
    const ctx = canvas.getContext('2d');
    if (!ctx) return;

    ctx.drawImage(video, 0, 0, width, height);
    const dataUrl = canvas.toDataURL('image/jpeg', 0.9);
    stopCamera();
    setSelectedImage(dataUrl);
    setSelectedFileName(`camera-scan-${Date.now()}.jpg`);
    setSelectedFileSize(`${Math.round((dataUrl.length * 0.75) / 1024)} KB`);
    setIsFromCamera(true);
    setAnalysisResult(null);
    setAnalysisError(null);
  };

  const processFile = (file: File) => {
    setFileErrorMessage(null);
    setAnalysisError(null);
    if (!file.type.startsWith('image/')) {
      setFileErrorMessage('Invalid file type. Please upload a valid image (JPG, PNG, or WEBP).');
      return;
    }
    if (file.size > 10 * 1024 * 1024) {
      setFileErrorMessage('Image file exceeds 10 MB size limit.');
      return;
    }

    const reader = new FileReader();
    reader.onload = (ev) => {
      const dataUrl = ev.target?.result as string;
      stopCamera();
      setSelectedImage(dataUrl);
      setSelectedFileName(file.name);
      setSelectedFileSize(`${Math.max(1, Math.round(file.size / 1024))} KB`);
      setIsFromCamera(false);
      setAnalysisResult(null);
    };
    reader.readAsDataURL(file);
  };

  const handleAnalyze = async () => {
    if (!selectedImage || isAnalyzing) return;
    setIsAnalyzing(true);
    setAnalysisError(null);
    try {
      const result = await defaultClassifierService.classify(selectedImage);
      setAnalysisResult(result);
      loadClassifications();
    } catch (err: any) {
      setAnalysisError(err?.message || 'Failed to analyze waste image.');
    } finally {
      setIsAnalyzing(false);
    }
  };

  const handleDeleteRecord = async (id: string) => {
    try {
      const res = await authFetch(`/api/classifications/${encodeURIComponent(id)}`, {
        method: 'DELETE',
      });
      if (res.ok) {
        setHistory((prev) => prev.filter((item) => item.id !== id));
      }
    } catch {
      // non-blocking
    }
  };

  const handleReset = () => {
    stopCamera();
    setSelectedImage(null);
    setSelectedFileName(null);
    setSelectedFileSize(null);
    setAnalysisResult(null);
    setAnalysisError(null);
    setFileErrorMessage(null);
    setCameraError(null);
  };

  const activeMapping = analysisResult
    ? CATEGORY_MAPPINGS[analysisResult.category] || CATEGORY_MAPPINGS.Other
    : null;

  return (
    <div id="waste-classifier-page" className="max-w-7xl mx-auto px-4 sm:px-6 lg:px-8 py-8 sm:py-10 space-y-10">
      <div className="bg-white rounded-3xl border border-slate-200 p-6 sm:p-8 shadow-xs flex flex-col lg:flex-row lg:items-center justify-between gap-6">
        <div className="flex items-start gap-4">
          <div className="w-12 h-12 rounded-2xl bg-emerald-600 text-white flex items-center justify-center shrink-0">
            <Sparkles className="w-6 h-6" />
          </div>
          <div className="space-y-1">
            <h1 className="text-2xl sm:text-3xl font-extrabold text-slate-900 tracking-tight">
              {t('classifierTitle')}
            </h1>
            <p className="text-sm text-slate-600 max-w-2xl">
              Upload or capture a waste item photo to classify it server-side via Gemini AI into Plastic, Paper, Metal, Glass, Organic/Wet Waste, or Other, and locate a matching active bin.
            </p>
          </div>
        </div>

        <button
          type="button"
          onClick={() => onNavigate('monitor')}
          className="px-4 py-2.5 rounded-xl bg-slate-900 hover:bg-slate-800 text-white text-xs font-bold flex items-center gap-2 self-start lg:self-auto cursor-pointer"
        >
          <span>{t('navMonitor')}</span>
          <ArrowRight className="w-4 h-4" />
        </button>
      </div>

      <div className="grid grid-cols-1 lg:grid-cols-12 gap-8 items-start">
        <div className="lg:col-span-6 bg-white rounded-3xl border border-slate-200 p-6 sm:p-8 shadow-xs space-y-6">
          <div className="flex items-center justify-between border-b border-slate-100 pb-4">
            <div>
              <h2 className="text-lg font-bold text-slate-900">1. Capture or Upload Image</h2>
              <p className="text-xs text-slate-500">Supports camera snapshots and JPG, PNG, or WEBP uploads up to 10 MB</p>
            </div>
            {(selectedImage || isCameraActive) && (
              <button
                type="button"
                onClick={handleReset}
                className="text-xs font-semibold text-slate-500 hover:text-slate-800 flex items-center gap-1 cursor-pointer"
              >
                <RotateCcw className="w-3.5 h-3.5" />
                <span>Reset</span>
              </button>
            )}
          </div>

          <div className="flex flex-wrap gap-2.5">
            <button
              type="button"
              id="btn-classifier-open-camera"
              onClick={isCameraActive ? stopCamera : startCamera}
              className={`px-4 py-2.5 rounded-xl text-xs font-bold flex items-center gap-2 border transition-colors cursor-pointer ${
                isCameraActive
                  ? 'bg-rose-50 border-rose-300 text-rose-800'
                  : 'bg-emerald-600 hover:bg-emerald-700 border-emerald-600 text-white'
              }`}
            >
              <Camera className="w-4 h-4" />
              <span>{isCameraActive ? 'Stop Camera' : 'Open Camera'}</span>
            </button>

            <button
              type="button"
              id="btn-classifier-upload"
              onClick={() => fileInputRef.current?.click()}
              className="px-4 py-2.5 rounded-xl text-xs font-bold flex items-center gap-2 border border-slate-300 bg-white hover:bg-slate-50 text-slate-800 cursor-pointer"
            >
              <Upload className="w-4 h-4 text-emerald-600" />
              <span>Upload Photo</span>
            </button>

            <input
              ref={fileInputRef}
              type="file"
              accept="image/*"
              className="hidden"
              onChange={(e) => {
                const file = e.target.files?.[0];
                if (file) processFile(file);
                e.target.value = '';
              }}
            />
          </div>

          {cameraError && (
            <div className="p-3.5 rounded-2xl bg-rose-50 border border-rose-200 text-rose-800 text-xs flex items-start gap-2">
              <AlertCircle className="w-4 h-4 text-rose-600 shrink-0 mt-0.5" />
              <span>{cameraError}</span>
            </div>
          )}

          {fileErrorMessage && (
            <div className="p-3.5 rounded-2xl bg-rose-50 border border-rose-200 text-rose-800 text-xs flex items-start gap-2">
              <AlertCircle className="w-4 h-4 text-rose-600 shrink-0 mt-0.5" />
              <span>{fileErrorMessage}</span>
            </div>
          )}

          {isCameraActive ? (
            <div className="space-y-3">
              <div className="rounded-2xl overflow-hidden bg-slate-950 aspect-video relative border border-slate-200">
                <video
                  ref={videoRef}
                  autoPlay
                  playsInline
                  muted
                  className="w-full h-full object-cover"
                />
              </div>
              <button
                type="button"
                id="btn-classifier-capture"
                onClick={capturePhoto}
                className="w-full py-3 rounded-xl bg-emerald-600 hover:bg-emerald-700 text-white font-bold text-sm flex items-center justify-center gap-2 cursor-pointer"
              >
                <Camera className="w-4 h-4" />
                <span>Capture Frame</span>
              </button>
            </div>
          ) : selectedImage ? (
            <div className="space-y-4">
              <div className="relative rounded-2xl overflow-hidden border border-slate-200 bg-slate-100 aspect-video flex items-center justify-center">
                <img
                  src={selectedImage}
                  alt="Waste preview"
                  className="w-full h-full object-contain"
                />
                <button
                  type="button"
                  onClick={handleReset}
                  className="absolute top-3 right-3 p-1.5 rounded-lg bg-white/90 hover:bg-white border border-slate-200 text-slate-700 cursor-pointer"
                  aria-label="Clear image"
                >
                  <X className="w-4 h-4" />
                </button>
              </div>
              <div className="flex items-center justify-between text-xs text-slate-500 font-mono">
                <span className="truncate">{selectedFileName || 'Captured image'}</span>
                <span>{isFromCamera ? 'Camera' : selectedFileSize}</span>
              </div>
            </div>
          ) : (
            <div
              onDragOver={(e) => {
                e.preventDefault();
                setIsDragOver(true);
              }}
              onDragLeave={() => setIsDragOver(false)}
              onDrop={(e) => {
                e.preventDefault();
                setIsDragOver(false);
                const file = e.dataTransfer.files?.[0];
                if (file) processFile(file);
              }}
              onClick={() => fileInputRef.current?.click()}
              className={`border-2 border-dashed rounded-2xl p-10 text-center cursor-pointer transition-colors space-y-3 ${
                isDragOver
                  ? 'border-emerald-500 bg-emerald-50/70'
                  : 'border-slate-300 hover:border-emerald-400 bg-slate-50/70'
              }`}
            >
              <FolderUp className="w-10 h-10 text-slate-400 mx-auto" />
              <div className="space-y-1">
                <p className="text-sm font-bold text-slate-800">
                  Drag &amp; drop a waste photo here, or click to select
                </p>
                <p className="text-xs text-slate-500">
                  Use crisp lighting centered on a single waste object for highest accuracy.
                </p>
              </div>
            </div>
          )}

          {analysisError && (
            <div className="p-4 rounded-2xl bg-rose-50 border border-rose-200 text-rose-900 text-xs flex items-start gap-2.5">
              <AlertCircle className="w-4 h-4 text-rose-600 shrink-0 mt-0.5" />
              <div className="space-y-1">
                <span className="font-bold block">Classification Error</span>
                <span>{analysisError}</span>
              </div>
            </div>
          )}

          <button
            type="button"
            id="btn-analyze-waste"
            disabled={!selectedImage || isAnalyzing}
            onClick={handleAnalyze}
            className="w-full py-3.5 px-4 rounded-xl bg-slate-900 hover:bg-slate-800 text-white font-bold text-sm flex items-center justify-center gap-2 transition-colors disabled:opacity-40 cursor-pointer"
          >
            {isAnalyzing ? (
              <>
                <RefreshCw className="w-4 h-4 animate-spin" />
                <span>Analyzing with Gemini AI...</span>
              </>
            ) : (
              <>
                <Sparkles className="w-4 h-4 text-emerald-400" />
                <span>{t('classifierAnalyzeBtn')}</span>
              </>
            )}
          </button>
        </div>

        <div className="lg:col-span-6 space-y-6">
          <div className="bg-white rounded-3xl border border-slate-200 p-6 sm:p-8 shadow-xs space-y-5">
            <div className="border-b border-slate-100 pb-4">
              <h2 className="text-lg font-bold text-slate-900">2. Classification &amp; Segregation Result</h2>
              <p className="text-xs text-slate-500">
                Real Gemini multimodal classification logged directly to SQLite history
              </p>
            </div>

            {!analysisResult ? (
              <div className="py-12 text-center space-y-2 border border-dashed border-slate-200 rounded-2xl bg-slate-50/50">
                <Recycle className="w-9 h-9 text-slate-300 mx-auto" />
                <p className="text-sm font-semibold text-slate-700">No item analyzed in this session</p>
                <p className="text-xs text-slate-500 max-w-sm mx-auto">
                  Capture or upload a waste photograph on the left and click Analyze to view the classification and suggested registered bin.
                </p>
              </div>
            ) : (
              <div className="space-y-4">
                <div className={`p-5 rounded-2xl border-2 ${activeMapping?.binBorderClass || 'border-emerald-300'} bg-slate-50/70 space-y-3`}>
                  <div className="flex items-start justify-between gap-3 flex-wrap">
                    <div>
                      <span className="text-[11px] font-bold uppercase tracking-wider text-slate-500">
                        Detected Material
                      </span>
                      <h3 className="text-xl font-extrabold text-slate-900">
                        {analysisResult.itemName}
                      </h3>
                    </div>
                    <span className={`px-3 py-1 rounded-lg text-xs font-extrabold border ${activeMapping?.binBadgeClass}`}>
                      {analysisResult.category}
                    </span>
                  </div>

                  <div className="grid grid-cols-2 gap-3 text-xs">
                    <div className="p-3 rounded-xl bg-white border border-slate-200">
                      <span className="text-slate-500 block">Recommended Stream</span>
                      <span className="font-bold text-slate-900">{analysisResult.recommendedBin}</span>
                    </div>
                    <div className="p-3 rounded-xl bg-white border border-slate-200">
                      <span className="text-slate-500 block">Model Confidence</span>
                      <span className="font-mono font-bold text-emerald-700 tabular-nums">
                        {analysisResult.confidence}%
                      </span>
                    </div>
                  </div>

                  {analysisResult.explanation && (
                    <p className="text-xs text-slate-700 bg-white p-3 rounded-xl border border-slate-200">
                      {analysisResult.explanation}
                    </p>
                  )}
                </div>

                {analysisResult.suggestedBin ? (
                  <div className="p-4 rounded-2xl bg-emerald-50 border border-emerald-200 space-y-1.5 text-xs">
                    <div className="flex items-center justify-between gap-2">
                      <span className="font-bold text-emerald-900 flex items-center gap-1.5">
                        <MapPin className="w-4 h-4 text-emerald-600" />
                        <span>Suggested Active Registered Bin</span>
                      </span>
                      <span className="font-mono font-bold text-emerald-800">
                        {analysisResult.suggestedBin.currentCapacity}% full
                      </span>
                    </div>
                    <p className="text-emerald-950 font-semibold">
                      {analysisResult.suggestedBin.binId} — {analysisResult.suggestedBin.binName}
                    </p>
                    <p className="text-emerald-800">{analysisResult.suggestedBin.location}</p>
                  </div>
                ) : (
                  <div className="p-3.5 rounded-2xl bg-slate-50 border border-slate-200 text-xs text-slate-600 flex items-start gap-2">
                    <Info className="w-4 h-4 text-slate-400 shrink-0 mt-0.5" />
                    <span>
                      No active registered physical bin for <strong>{analysisResult.category}</strong> is currently configured in the bin fleet.
                    </span>
                  </div>
                )}

                <div className="p-4 rounded-2xl bg-white border border-slate-200 space-y-2 text-xs">
                  <div className="flex items-center gap-1.5 font-bold text-slate-900">
                    <CheckCircle2 className="w-4 h-4 text-emerald-600" />
                    <span>Disposal Instructions</span>
                  </div>
                  <p className="text-slate-600 leading-relaxed">{analysisResult.recyclingRecommendation}</p>
                </div>

                <div className="p-4 rounded-2xl bg-white border border-slate-200 space-y-2 text-xs">
                  <div className="flex items-center gap-1.5 font-bold text-slate-900">
                    <Lightbulb className="w-4 h-4 text-amber-500" />
                    <span>Environmental Impact</span>
                  </div>
                  <p className="text-slate-600 leading-relaxed">{analysisResult.environmentalTip}</p>
                </div>

                <div className="text-[11px] text-slate-500 flex items-center gap-1.5 pt-1">
                  <Leaf className="w-3.5 h-3.5 text-emerald-600 shrink-0" />
                  <span>Note: Scanning logs the classification only; physical bin fill levels are updated strictly from IoT sensors or verified inspections.</span>
                </div>
              </div>
            )}
          </div>
        </div>
      </div>

      <section className="bg-white rounded-3xl border border-slate-200 p-6 sm:p-8 shadow-xs space-y-5">
        <div className="flex items-center justify-between gap-4 border-b border-slate-100 pb-4">
          <div className="flex items-center gap-2.5">
            <Clock className="w-5 h-5 text-emerald-600" />
            <div>
              <h2 className="text-lg font-bold text-slate-900">Classification Database History</h2>
              <p className="text-xs text-slate-500">Persistent scans stored in SQLite</p>
            </div>
          </div>
          <span className="text-xs font-mono font-bold text-slate-500 tabular-nums">
            {history.length} records
          </span>
        </div>

        {loadingHistory ? (
          <p className="text-xs text-slate-500 py-6 text-center">{t('loadingText')}</p>
        ) : history.length === 0 ? (
          <div className="p-10 rounded-2xl border border-dashed border-slate-200 text-center space-y-1.5">
            <Sparkles className="w-7 h-7 text-slate-300 mx-auto" />
            <p className="text-sm font-semibold text-slate-700">No waste scans recorded yet</p>
            <p className="text-xs text-slate-500">Upload or capture an item above to log the first real classification.</p>
          </div>
        ) : (
          <div className="grid grid-cols-1 md:grid-cols-2 lg:grid-cols-3 gap-4">
            {history.slice(0, 12).map((item) => {
              const canDelete = Boolean(user && (user.role === 'admin' || user.id === item.userId));
              return (
                <div
                  key={item.id}
                  className="p-4 rounded-2xl border border-slate-200 bg-slate-50/70 flex flex-col justify-between gap-3"
                >
                  <div className="flex items-start gap-3">
                    {item.imageUrl ? (
                      <img
                        src={item.imageUrl}
                        alt={item.itemName || item.category}
                        className="w-14 h-14 rounded-xl object-cover border border-slate-200 shrink-0"
                      />
                    ) : (
                      <div className="w-14 h-14 rounded-xl bg-white border border-slate-200 flex items-center justify-center shrink-0 text-slate-400">
                        <Recycle className="w-6 h-6" />
                      </div>
                    )}
                    <div className="min-w-0 flex-1 space-y-1">
                      <div className="flex items-center justify-between gap-2">
                        <span className="text-xs font-extrabold text-slate-900 truncate">
                          {item.itemName || item.category}
                        </span>
                        <span className="text-[11px] font-mono font-bold text-emerald-700 tabular-nums shrink-0">
                          {item.confidence}%
                        </span>
                      </div>
                      <span className="inline-block text-[11px] font-bold px-2 py-0.5 rounded bg-white border border-slate-200 text-slate-700">
                        {item.category}
                      </span>
                      <p className="text-[11px] text-slate-500 line-clamp-2">{item.recyclingRecommendation}</p>
                    </div>
                  </div>

                  <div className="flex items-center justify-between text-[11px] text-slate-500 font-mono border-t border-slate-200/70 pt-2">
                    <span>{new Date(item.timestamp).toLocaleString()}</span>
                    {canDelete && (
                      <button
                        type="button"
                        onClick={() => handleDeleteRecord(item.id)}
                        className="text-rose-600 hover:text-rose-800 inline-flex items-center gap-1 cursor-pointer"
                      >
                        <Trash2 className="w-3.5 h-3.5" />
                        <span>Delete</span>
                      </button>
                    )}
                  </div>
                </div>
              );
            })}
          </div>
        )}
      </section>
    </div>
  );
};
