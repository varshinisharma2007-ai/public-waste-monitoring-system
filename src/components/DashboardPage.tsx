import React, { useState, useEffect, useCallback } from 'react';
import { Page, RegisteredBin, CapacityReading, WasteClassificationResult } from '../types';
import {
  BarChart3,
  Trash2,
  Sparkles,
  CheckCircle2,
  AlertTriangle,
  RefreshCw,
  Clock,
  ArrowRight,
  Database,
} from 'lucide-react';
import { useTranslation } from '../contexts/LanguageContext';
import { useAuth } from '../contexts/AuthContext';

interface DashboardPageProps {
  onNavigate: (page: Page) => void;
  onOpenBin: (binId: string) => void;
}

interface AnalyticsSummary {
  kpis: {
    totalScans: number;
    totalBins: number;
    activeBins: number;
    avgCapacity: number;
    binsRequiringCollection: number;
    fullBins: number;
    completedCollections: number;
    activeAlerts: number;
  };
  categoryBreakdown: Array<{ category: string; count: number }>;
  bins: RegisteredBin[];
  recentReadings: CapacityReading[];
  recentClassifications: Array<{
    id: string;
    category: string;
    confidence: number;
    detected_item: string;
    recommended_bin: string;
    suggested_bin_id: string | null;
    created_at: number;
  }>;
}

export const DashboardPage: React.FC<DashboardPageProps> = ({ onNavigate, onOpenBin }) => {
  const { t } = useTranslation();
  const { authFetch, realtimeTick } = useAuth();

  const [summary, setSummary] = useState<AnalyticsSummary | null>(null);
  const [loading, setLoading] = useState<boolean>(true);

  const loadAnalytics = useCallback(async () => {
    try {
      const res = await authFetch('/api/analytics/summary');
      if (res.ok) {
        setSummary(await res.json());
      }
    } catch {
      // non-blocking
    } finally {
      setLoading(false);
    }
  }, [authFetch]);

  useEffect(() => {
    loadAnalytics();
  }, [loadAnalytics, realtimeTick]);

  const kpis = summary?.kpis;
  const maxCategoryCount = Math.max(
    1,
    ...(summary?.categoryBreakdown.map((c) => c.count) || [0])
  );

  return (
    <div id="analytics-dashboard-page" className="max-w-7xl mx-auto px-4 sm:px-6 lg:px-8 py-8 sm:py-10 space-y-8">
      <div className="bg-white rounded-3xl border border-slate-200 p-6 sm:p-8 shadow-xs flex flex-col lg:flex-row lg:items-center justify-between gap-5">
        <div className="flex items-start gap-4">
          <div className="w-12 h-12 rounded-2xl bg-emerald-600 text-white flex items-center justify-center shrink-0">
            <BarChart3 className="w-6 h-6" />
          </div>
          <div className="space-y-1">
            <h1 className="text-2xl sm:text-3xl font-extrabold text-slate-900 tracking-tight">
              {t('dashboardTitle')}
            </h1>
            <p className="text-sm text-slate-600">
              Aggregated strictly from persisted SQLite classifications, physical bin readings, verified collections, and active operational alerts.
            </p>
          </div>
        </div>

        <div className="flex items-center gap-2.5">
          <button
            type="button"
            onClick={loadAnalytics}
            className="p-2.5 rounded-xl border border-slate-200 bg-white hover:bg-slate-50 text-slate-700 cursor-pointer"
            title={t('btnRefresh')}
          >
            <RefreshCw className={`w-4 h-4 ${loading ? 'animate-spin' : ''}`} />
          </button>
          <button
            type="button"
            onClick={() => onNavigate('monitor')}
            className="px-4 py-2.5 rounded-xl bg-slate-900 hover:bg-slate-800 text-white text-xs font-bold flex items-center gap-2 cursor-pointer"
          >
            <span>{t('navMonitor')}</span>
            <ArrowRight className="w-4 h-4" />
          </button>
        </div>
      </div>

      {/* Real Database KPI Grid */}
      <div className="grid grid-cols-2 lg:grid-cols-4 gap-4">
        <div className="bg-white rounded-2xl border border-slate-200 p-5 space-y-1">
          <span className="text-xs font-semibold text-slate-500 flex items-center gap-1.5">
            <Trash2 className="w-4 h-4 text-emerald-600" />
            <span>Registered Smart Bins</span>
          </span>
          <div className="text-3xl font-black font-mono tabular-nums text-slate-900">
            {kpis?.totalBins ?? 0}
          </div>
          <span className="text-[11px] text-slate-500 font-mono">
            {kpis?.activeBins ?? 0} active · {kpis?.avgCapacity ?? 0}% avg capacity
          </span>
        </div>

        <div className="bg-white rounded-2xl border border-slate-200 p-5 space-y-1">
          <span className="text-xs font-semibold text-slate-500 flex items-center gap-1.5">
            <AlertTriangle className="w-4 h-4 text-rose-600" />
            <span>Bins Requiring Collection</span>
          </span>
          <div className="text-3xl font-black font-mono tabular-nums text-rose-700">
            {kpis?.binsRequiringCollection ?? 0}
          </div>
          <span className="text-[11px] text-slate-500 font-mono">
            {kpis?.fullBins ?? 0} at 100% · {kpis?.activeAlerts ?? 0} active alerts
          </span>
        </div>

        <div className="bg-white rounded-2xl border border-slate-200 p-5 space-y-1">
          <span className="text-xs font-semibold text-slate-500 flex items-center gap-1.5">
            <CheckCircle2 className="w-4 h-4 text-blue-600" />
            <span>Verified Collections</span>
          </span>
          <div className="text-3xl font-black font-mono tabular-nums text-blue-700">
            {kpis?.completedCollections ?? 0}
          </div>
          <span className="text-[11px] text-slate-500">Completed with photo proof</span>
        </div>

        <div className="bg-white rounded-2xl border border-slate-200 p-5 space-y-1">
          <span className="text-xs font-semibold text-slate-500 flex items-center gap-1.5">
            <Sparkles className="w-4 h-4 text-emerald-600" />
            <span>AI Waste Scans Logged</span>
          </span>
          <div className="text-3xl font-black font-mono tabular-nums text-slate-900">
            {kpis?.totalScans ?? 0}
          </div>
          <span className="text-[11px] text-slate-500">Gemini multimodal database logs</span>
        </div>
      </div>

      <div className="grid grid-cols-1 lg:grid-cols-12 gap-6 items-start">
        {/* Category Distribution */}
        <div className="lg:col-span-5 bg-white rounded-3xl border border-slate-200 p-6 space-y-4">
          <div className="flex items-center justify-between border-b border-slate-100 pb-3">
            <h2 className="text-base font-bold text-slate-900">Waste Stream Classifications</h2>
            <span className="text-xs font-mono text-slate-500 tabular-nums">
              {kpis?.totalScans ?? 0} total
            </span>
          </div>

          <div className="space-y-3">
            {(summary?.categoryBreakdown || []).map((item) => {
              const pct = Math.round((item.count / maxCategoryCount) * 100);
              return (
                <div key={item.category} className="space-y-1 text-xs">
                  <div className="flex items-center justify-between">
                    <span className="font-semibold text-slate-800">{item.category}</span>
                    <span className="font-mono font-bold text-slate-700 tabular-nums">{item.count}</span>
                  </div>
                  <div className="w-full h-2.5 rounded-full bg-slate-100 overflow-hidden">
                    <div className="h-full bg-emerald-600 transition-all" style={{ width: `${pct}%` }} />
                  </div>
                </div>
              );
            })}
          </div>
        </div>

        {/* Registered Bin Capacity Overview */}
        <div className="lg:col-span-7 bg-white rounded-3xl border border-slate-200 p-6 space-y-4">
          <div className="flex items-center justify-between border-b border-slate-100 pb-3">
            <h2 className="text-base font-bold text-slate-900">Registered Bin Fleet Levels</h2>
            <span className="text-xs font-mono text-slate-500 tabular-nums">
              {summary?.bins.length ?? 0} registered
            </span>
          </div>

          {!summary || summary.bins.length === 0 ? (
            <div className="p-8 rounded-2xl border border-dashed border-slate-200 text-center space-y-2 text-xs text-slate-500">
              <Database className="w-7 h-7 text-slate-300 mx-auto" />
              <p>No physical smart bins have been registered yet.</p>
            </div>
          ) : (
            <div className="space-y-2.5 max-h-80 overflow-y-auto">
              {summary.bins.map((b) => {
                const cap = Number(b.current_capacity || 0);
                const barCls =
                  cap >= 100 ? 'bg-rose-600' : cap >= 80 ? 'bg-amber-500' : 'bg-emerald-600';
                return (
                  <button
                    key={b.bin_id}
                    type="button"
                    onClick={() => onOpenBin(b.bin_id)}
                    className="w-full text-left p-3.5 rounded-2xl border border-slate-200 hover:border-emerald-400 bg-slate-50/70 space-y-1.5 cursor-pointer transition-colors"
                  >
                    <div className="flex items-center justify-between text-xs">
                      <span className="font-mono font-bold text-slate-900">
                        {b.bin_id} · <span className="font-sans font-semibold text-slate-700">{b.location}</span>
                      </span>
                      <span className="font-mono font-black text-slate-900 tabular-nums">{cap}%</span>
                    </div>
                    <div className="w-full h-2 rounded-full bg-slate-200 overflow-hidden">
                      <div className={`h-full ${barCls}`} style={{ width: `${cap}%` }} />
                    </div>
                    <div className="flex items-center justify-between text-[11px] text-slate-500">
                      <span>{b.waste_category} · Source: {b.capacity_source}</span>
                      <span>Sensor: {b.sensor_status}</span>
                    </div>
                  </button>
                );
              })}
            </div>
          )}
        </div>
      </div>

      {/* Recent Database Capacity Readings */}
      <div className="bg-white rounded-3xl border border-slate-200 p-6 space-y-4">
        <div className="flex items-center justify-between border-b border-slate-100 pb-3">
          <div className="flex items-center gap-2">
            <Clock className="w-4 h-4 text-emerald-600" />
            <h2 className="text-base font-bold text-slate-900">Recent Telemetry &amp; Inspection Readings</h2>
          </div>
          <span className="text-xs font-mono text-slate-500">
            {summary?.recentReadings.length ?? 0} recent
          </span>
        </div>

        {!summary || summary.recentReadings.length === 0 ? (
          <div className="p-8 rounded-2xl border border-dashed border-slate-200 text-center text-xs text-slate-500">
            No bin capacity readings recorded yet.
          </div>
        ) : (
          <div className="overflow-x-auto">
            <table className="w-full text-left text-xs border-collapse">
              <thead>
                <tr className="border-b border-slate-200 text-slate-500 font-semibold">
                  <th className="py-2 px-3">Bin ID</th>
                  <th className="py-2 px-3">Location</th>
                  <th className="py-2 px-3">Source</th>
                  <th className="py-2 px-3">Reading</th>
                  <th className="py-2 px-3">Notes</th>
                  <th className="py-2 px-3">Recorded At</th>
                </tr>
              </thead>
              <tbody className="divide-y divide-slate-100">
                {summary.recentReadings.map((r) => (
                  <tr key={r.id}>
                    <td className="py-2 px-3 font-mono font-bold text-slate-900">{r.bin_id}</td>
                    <td className="py-2 px-3 text-slate-700">{r.location}</td>
                    <td className="py-2 px-3 font-mono uppercase text-[11px]">{r.source_type}</td>
                    <td className="py-2 px-3 font-mono font-bold tabular-nums">{r.capacity_percentage}%</td>
                    <td className="py-2 px-3 text-slate-600 max-w-xs truncate">{r.notes || '—'}</td>
                    <td className="py-2 px-3 font-mono text-slate-500 tabular-nums">
                      {new Date(r.recorded_at).toLocaleString()}
                    </td>
                  </tr>
                ))}
              </tbody>
            </table>
          </div>
        )}
      </div>
    </div>
  );
};
