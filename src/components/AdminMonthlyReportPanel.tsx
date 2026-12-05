import React, { useState, useEffect, useCallback } from 'react';
import { MonthlyAdminReport } from '../types';
import { useAuth } from '../contexts/AuthContext';
import { useTranslation } from '../contexts/LanguageContext';
import { downloadMonthlyPerformancePdf } from '../utils/monthlyPdfReport';
import {
  FileText,
  Download,
  RefreshCw,
  Calendar,
  CheckCircle2,
  AlertCircle,
  Gauge,
  Truck,
  Bell,
} from 'lucide-react';

function getCurrentMonthString(): string {
  const now = new Date();
  return `${now.getFullYear()}-${String(now.getMonth() + 1).padStart(2, '0')}`;
}

export const AdminMonthlyReportPanel: React.FC = () => {
  const { authFetch, realtimeTick } = useAuth();
  const { t } = useTranslation();

  const [selectedMonth, setSelectedMonth] = useState<string>(getCurrentMonthString);
  const [report, setReport] = useState<MonthlyAdminReport | null>(null);
  const [loading, setLoading] = useState<boolean>(true);
  const [isGenerating, setIsGenerating] = useState<boolean>(false);
  const [statusMsg, setStatusMsg] = useState<{ type: 'success' | 'error'; text: string } | null>(null);

  const loadReport = useCallback(async () => {
    setLoading(true);
    try {
      const res = await authFetch(`/api/admin/reports/monthly?month=${encodeURIComponent(selectedMonth)}`);
      const data = await res.json().catch(() => null);
      if (res.ok && data) {
        setReport(data);
      } else {
        setStatusMsg({
          type: 'error',
          text: data?.error || 'Failed to load monthly performance data.',
        });
      }
    } catch {
      setStatusMsg({ type: 'error', text: 'Network error while compiling monthly report.' });
    } finally {
      setLoading(false);
    }
  }, [authFetch, selectedMonth]);

  useEffect(() => {
    loadReport();
  }, [loadReport, realtimeTick]);

  const handleDownloadPdf = () => {
    if (!report) return;
    setIsGenerating(true);
    setStatusMsg(null);
    try {
      const fileName = downloadMonthlyPerformancePdf(report);
      setStatusMsg({
        type: 'success',
        text: `PDF report generated and downloaded: ${fileName}`,
      });
    } catch (err: any) {
      setStatusMsg({
        type: 'error',
        text: err?.message || 'Unable to generate PDF report.',
      });
    } finally {
      setIsGenerating(false);
    }
  };

  return (
    <div id="admin-monthly-reports-panel" className="space-y-6">
      <div className="bg-white rounded-3xl border border-slate-200 p-6 space-y-4">
        <div className="flex flex-col lg:flex-row lg:items-center justify-between gap-4 border-b border-slate-100 pb-4">
          <div className="flex items-start gap-3">
            <div className="w-11 h-11 rounded-2xl bg-emerald-50 border border-emerald-200 text-emerald-700 flex items-center justify-center shrink-0">
              <FileText className="w-5 h-5" />
            </div>
            <div>
              <h2 className="text-lg font-extrabold text-slate-900">
                Monthly Operational Performance &amp; Bin Efficiency Report
              </h2>
              <p className="text-xs text-slate-500 mt-0.5">
                Compiled strictly from verified database records: AI classifications, bin capacity readings, collection history, and alert resolution SLAs.
              </p>
            </div>
          </div>

          <div className="flex flex-wrap items-center gap-2.5">
            <div className="flex items-center gap-2 px-3 py-2 rounded-xl border border-slate-200 bg-slate-50 text-xs">
              <Calendar className="w-4 h-4 text-slate-500 shrink-0" />
              <label htmlFor="admin-report-month-input" className="font-semibold text-slate-600">
                Month:
              </label>
              <input
                id="admin-report-month-input"
                type="month"
                value={selectedMonth}
                onChange={(e) => {
                  if (e.target.value) setSelectedMonth(e.target.value);
                }}
                className="bg-transparent font-mono font-bold text-slate-900 focus:outline-none cursor-pointer"
              />
            </div>

            <button
              type="button"
              onClick={loadReport}
              className="p-2.5 rounded-xl bg-white hover:bg-slate-50 border border-slate-200 text-slate-600 cursor-pointer"
              title={t('btnRefresh')}
            >
              <RefreshCw className={`w-4 h-4 ${loading ? 'animate-spin' : ''}`} />
            </button>

            <button
              type="button"
              id="btn-download-monthly-pdf"
              disabled={!report || isGenerating || loading}
              onClick={handleDownloadPdf}
              className="px-4 py-2.5 rounded-xl bg-emerald-600 hover:bg-emerald-700 text-white text-xs font-bold flex items-center gap-2 shadow-xs transition-colors cursor-pointer disabled:opacity-50"
            >
              <Download className="w-4 h-4" />
              <span>{isGenerating ? t('adminGeneratingPdf') : t('adminDownloadPdf')}</span>
            </button>
          </div>
        </div>

        {statusMsg && (
          <div
            className={`p-3.5 rounded-2xl border text-xs flex items-center gap-2 ${
              statusMsg.type === 'success'
                ? 'bg-emerald-50 border-emerald-200 text-emerald-900'
                : 'bg-rose-50 border-rose-200 text-rose-900'
            }`}
          >
            {statusMsg.type === 'success' ? (
              <CheckCircle2 className="w-4 h-4 text-emerald-600 shrink-0" />
            ) : (
              <AlertCircle className="w-4 h-4 text-rose-600 shrink-0" />
            )}
            <span className="font-medium">{statusMsg.text}</span>
          </div>
        )}

        {report && (
          <div className="grid grid-cols-2 lg:grid-cols-4 gap-4">
            <div className="p-4 rounded-2xl border border-slate-200 bg-slate-50/70 space-y-1">
              <span className="text-xs font-semibold text-slate-500 flex items-center gap-1.5">
                <Truck className="w-3.5 h-3.5 text-emerald-600" />
                <span>Collection SLA</span>
              </span>
              <div className="text-2xl font-black font-mono tabular-nums text-slate-900">
                {report.summary.combinedCompletionRate}%
              </div>
              <span className="text-[11px] text-slate-500 font-mono">
                {report.summary.completedBinTasks + report.summary.completedComplaints} /{' '}
                {report.summary.totalBinTasks + report.summary.totalComplaints} completed
              </span>
            </div>

            <div className="p-4 rounded-2xl border border-slate-200 bg-slate-50/70 space-y-1">
              <span className="text-xs font-semibold text-slate-500 flex items-center gap-1.5">
                <Gauge className="w-3.5 h-3.5 text-blue-600" />
                <span>Avg Bin Turnaround</span>
              </span>
              <div className="text-2xl font-black font-mono tabular-nums text-slate-900">
                {report.summary.avgBinTurnaroundMinutes !== null
                  ? `${report.summary.avgBinTurnaroundMinutes}m`
                  : '—'}
              </div>
              <span className="text-[11px] text-slate-500">
                {report.summary.avgBinDispatchMinutes !== null
                  ? `Worker accept: ${report.summary.avgBinDispatchMinutes}m avg`
                  : 'Assignment to verification'}
              </span>
            </div>

            <div className="p-4 rounded-2xl border border-slate-200 bg-slate-50/70 space-y-1">
              <span className="text-xs font-semibold text-slate-500 flex items-center gap-1.5">
                <Bell className="w-3.5 h-3.5 text-amber-600" />
                <span>Capacity Alerts</span>
              </span>
              <div className="text-2xl font-black font-mono tabular-nums text-slate-900">
                {report.summary.totalAlerts}
              </div>
              <span className="text-[11px] text-slate-500 font-mono">
                {report.summary.criticalAlerts} Critical · {report.summary.almostFullAlerts} Almost Full
              </span>
            </div>

            <div className="p-4 rounded-2xl border border-slate-200 bg-slate-50/70 space-y-1">
              <span className="text-xs font-semibold text-slate-500">Database Activity</span>
              <div className="text-2xl font-black font-mono tabular-nums text-slate-900">
                {report.summary.fleetAvgFillPercentage}%
              </div>
              <span className="text-[11px] text-slate-500 font-mono">
                {report.summary.totalScans} AI scans · {report.summary.totalReadingsRecorded} readings
              </span>
            </div>
          </div>
        )}
      </div>

      {report && (
        <>
          <div className="bg-white rounded-3xl border border-slate-200 p-6 space-y-4">
            <div className="flex items-center justify-between">
              <h3 className="text-base font-bold text-slate-900">
                Registered Bin Efficiency &amp; Telemetry ({report.monthLabel})
              </h3>
              <span className="text-xs font-mono text-slate-500">
                {report.binEfficiency.length} registered bins
              </span>
            </div>

            {report.binEfficiency.length === 0 ? (
              <div className="p-8 rounded-2xl border border-dashed border-slate-200 text-center text-xs text-slate-500">
                No smart bins are registered yet. Register bins in the Fleet Management tab to track efficiency.
              </div>
            ) : (
              <div className="overflow-x-auto">
                <table className="w-full text-left text-xs border-collapse">
                  <thead>
                    <tr className="border-b border-slate-200 text-slate-500 font-semibold">
                      <th className="py-2.5 px-3">Bin ID</th>
                      <th className="py-2.5 px-3">Location &amp; Category</th>
                      <th className="py-2.5 px-3">Current Capacity</th>
                      <th className="py-2.5 px-3">Alerts (80% / 100%)</th>
                      <th className="py-2.5 px-3">Verified Cycles</th>
                      <th className="py-2.5 px-3">Efficiency Score</th>
                    </tr>
                  </thead>
                  <tbody className="divide-y divide-slate-100">
                    {report.binEfficiency.map((b) => (
                      <tr key={b.binId}>
                        <td className="py-2.5 px-3 font-mono font-bold text-slate-900 whitespace-nowrap">
                          {b.binId}
                        </td>
                        <td className="py-2.5 px-3">
                          <div className="font-semibold text-slate-800">{b.location}</div>
                          <div className="text-[11px] text-slate-500">{b.category}</div>
                        </td>
                        <td className="py-2.5 px-3 font-mono tabular-nums">
                          {b.currentFillPercentage}% ({b.capacitySource})
                        </td>
                        <td className="py-2.5 px-3 font-mono tabular-nums">
                          {b.almostFullAlerts} / {b.criticalAlerts}
                        </td>
                        <td className="py-2.5 px-3 font-mono tabular-nums">
                          {b.collectionsCompleted} / {b.collectionsTriggered}
                        </td>
                        <td className="py-2.5 px-3">
                          <span
                            className={`px-2 py-0.5 rounded font-bold font-mono text-[11px] border ${
                              b.efficiencyRating === 'Action Needed'
                                ? 'bg-rose-50 text-rose-800 border-rose-200'
                                : b.efficiencyRating === 'High Load'
                                  ? 'bg-amber-50 text-amber-800 border-amber-200'
                                  : 'bg-emerald-50 text-emerald-800 border-emerald-200'
                            }`}
                          >
                            {b.efficiencyScore}/100 · {b.efficiencyRating}
                          </span>
                        </td>
                      </tr>
                    ))}
                  </tbody>
                </table>
              </div>
            )}
          </div>

          <div className="grid grid-cols-1 lg:grid-cols-2 gap-6">
            <div className="bg-white rounded-3xl border border-slate-200 p-6 space-y-4">
              <h3 className="text-base font-bold text-slate-900">
                Waste Stream Breakdown
              </h3>
              <div className="overflow-x-auto">
                <table className="w-full text-left text-xs border-collapse">
                  <thead>
                    <tr className="border-b border-slate-200 text-slate-500 font-semibold">
                      <th className="py-2 px-2">Category</th>
                      <th className="py-2 px-2">AI Scans</th>
                      <th className="py-2 px-2">Bin Cycles</th>
                      <th className="py-2 px-2">SLA Rate</th>
                    </tr>
                  </thead>
                  <tbody className="divide-y divide-slate-100">
                    {report.categoryBreakdown.map((c) => (
                      <tr key={c.category}>
                        <td className="py-2 px-2 font-semibold text-slate-900">{c.category}</td>
                        <td className="py-2 px-2 font-mono tabular-nums">{c.scansCount}</td>
                        <td className="py-2 px-2 font-mono tabular-nums">
                          {c.binTasksCompleted}/{c.binTasksTriggered}
                        </td>
                        <td className="py-2 px-2 font-mono font-bold text-emerald-700 tabular-nums">
                          {c.completionRate}%
                        </td>
                      </tr>
                    ))}
                  </tbody>
                </table>
              </div>
            </div>

            <div className="bg-white rounded-3xl border border-slate-200 p-6 space-y-4">
              <h3 className="text-base font-bold text-slate-900">Worker Performance Summary</h3>
              {report.collectorPerformance.length === 0 ? (
                <div className="p-6 rounded-2xl border border-dashed border-slate-200 text-center text-xs text-slate-500">
                  No collection workers registered yet.
                </div>
              ) : (
                <div className="overflow-x-auto">
                  <table className="w-full text-left text-xs border-collapse">
                    <thead>
                      <tr className="border-b border-slate-200 text-slate-500 font-semibold">
                        <th className="py-2 px-2">Worker</th>
                        <th className="py-2 px-2">Bins Verified</th>
                        <th className="py-2 px-2">Complaints</th>
                        <th className="py-2 px-2">Avg Turnaround</th>
                      </tr>
                    </thead>
                    <tbody className="divide-y divide-slate-100">
                      {report.collectorPerformance.map((col) => (
                        <tr key={col.collectorId}>
                          <td className="py-2 px-2">
                            <div className="font-semibold text-slate-900">{col.fullName}</div>
                            <div className="text-[11px] text-slate-500">{col.assignedZone}</div>
                          </td>
                          <td className="py-2 px-2 font-mono tabular-nums">
                            {col.binTasksCompleted}/{col.binTasksAssigned}
                          </td>
                          <td className="py-2 px-2 font-mono tabular-nums">
                            {col.complaintsCompleted}/{col.complaintsAssigned}
                          </td>
                          <td className="py-2 px-2 font-mono tabular-nums">
                            {col.avgTurnaroundMinutes !== null ? `${col.avgTurnaroundMinutes} min` : '—'}
                          </td>
                        </tr>
                      ))}
                    </tbody>
                  </table>
                </div>
              )}
            </div>
          </div>
        </>
      )}
    </div>
  );
};
