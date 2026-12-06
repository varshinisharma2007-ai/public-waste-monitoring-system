import React, { useState, useEffect, useCallback } from 'react';
import {
  Page,
  OperationalNotification,
  NotificationSummary,
} from '../types';
import { useTranslation } from '../contexts/LanguageContext';
import { useAuth } from '../contexts/AuthContext';
import {
  Bell,
  ShieldAlert,
  AlertTriangle,
  Info,
  CheckCircle2,
  CheckCheck,
  Search,
  ExternalLink,
  Lock,
  RefreshCw,
  Trash2,
} from 'lucide-react';

interface NotificationsDashboardPageProps {
  onNavigate: (page: Page) => void;
  onOpenBin: (binId: string) => void;
  onOpenComplaint?: (complaintId: string) => void;
}

type FilterMode = 'all' | 'unread' | 'critical' | 'warning' | 'resolved';

export const NotificationsDashboardPage: React.FC<NotificationsDashboardPageProps> = ({
  onNavigate,
  onOpenBin,
  onOpenComplaint,
}) => {
  const { t } = useTranslation();
  const { user, isLoading, realtimeTick, authFetch, refreshNotifCount } = useAuth();

  const [notifications, setNotifications] = useState<OperationalNotification[]>([]);
  const [summary, setSummary] = useState<NotificationSummary>({
    total: 0,
    unread: 0,
    read: 0,
    critical: 0,
    warning: 0,
    resolved: 0,
  });
  const [loading, setLoading] = useState<boolean>(true);
  const [filterMode, setFilterMode] = useState<FilterMode>('all');
  const [searchQuery, setSearchQuery] = useState<string>('');

  const loadNotifications = useCallback(async () => {
    if (!user) {
      setLoading(false);
      return;
    }
    try {
      const [listRes, sumRes] = await Promise.all([
        authFetch('/api/notifications'),
        authFetch('/api/notifications/summary'),
      ]);
      if (listRes.ok) {
        const listData = await listRes.json();
        setNotifications(listData.notifications || []);
      }
      if (sumRes.ok) {
        const sumData = await sumRes.json();
        if (sumData.summary) setSummary(sumData.summary);
      }
    } catch {
      // non-blocking
    } finally {
      setLoading(false);
    }
  }, [user, authFetch]);

  useEffect(() => {
    loadNotifications();
  }, [loadNotifications, realtimeTick]);

  const handleMarkRead = async (id: string) => {
    await authFetch(`/api/notifications/${encodeURIComponent(id)}/read`, { method: 'PATCH' });
    refreshNotifCount();
    loadNotifications();
  };

  const handleMarkAllRead = async () => {
    await authFetch('/api/notifications/read-all', { method: 'POST' });
    refreshNotifCount();
    loadNotifications();
  };

  const handleDeleteNotification = async (id: string) => {
    await authFetch(`/api/notifications/${encodeURIComponent(id)}`, { method: 'DELETE' });
    refreshNotifCount();
    loadNotifications();
  };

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
          <h2 className="text-xl font-bold text-slate-900">{t('notifTitle')}</h2>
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

  const filtered = notifications.filter((n) => {
    if (filterMode === 'unread' && n.is_read) return false;
    if (filterMode === 'critical' && n.priority !== 'Critical') return false;
    if (filterMode === 'warning' && !['High', 'Warning'].includes(n.priority)) return false;
    if (filterMode === 'resolved' && n.status !== 'RESOLVED') return false;

    if (searchQuery.trim()) {
      const q = searchQuery.toLowerCase();
      return (
        n.title.toLowerCase().includes(q) ||
        n.message.toLowerCase().includes(q) ||
        (n.bin_id || '').toLowerCase().includes(q) ||
        (n.complaint_id || '').toLowerCase().includes(q) ||
        (n.complaint_waste_category || '').toLowerCase().includes(q) ||
        (n.location || '').toLowerCase().includes(q)
      );
    }
    return true;
  });

  const getIcon = (n: OperationalNotification) => {
    if (n.priority === 'Critical') return <ShieldAlert className="w-5 h-5 text-rose-600 shrink-0" />;
    if (n.priority === 'High' || n.priority === 'Warning') {
      return <AlertTriangle className="w-5 h-5 text-amber-600 shrink-0" />;
    }
    if (
      n.notification_type === 'BIN_CLEARED' ||
      n.notification_type === 'COLLECTION_COMPLETED' ||
      n.notification_type === 'COLLECTOR_APPLICATION_APPROVED'
    ) {
      return <CheckCircle2 className="w-5 h-5 text-emerald-600 shrink-0" />;
    }
    return <Info className="w-5 h-5 text-blue-600 shrink-0" />;
  };

  return (
    <div id="notifications-dashboard-page" className="max-w-7xl mx-auto px-4 sm:px-6 lg:px-8 py-8 sm:py-10 space-y-6">
      <div className="bg-white rounded-3xl border border-slate-200 p-6 sm:p-8 shadow-xs flex flex-col lg:flex-row lg:items-center justify-between gap-5">
        <div className="flex items-start gap-4">
          <div className="w-12 h-12 rounded-2xl bg-slate-900 text-white flex items-center justify-center shrink-0">
            <Bell className="w-6 h-6" />
          </div>
          <div className="space-y-1">
            <h1 className="text-2xl sm:text-3xl font-extrabold text-slate-900 tracking-tight">
              {t('notifTitle')}
            </h1>
            <p className="text-sm text-slate-600 max-w-2xl">{t('notifSubtitle')}</p>
          </div>
        </div>

        <div className="flex flex-wrap items-center gap-2.5">
          {summary.unread > 0 && (
            <button
              type="button"
              onClick={handleMarkAllRead}
              className="px-4 py-2.5 rounded-xl bg-emerald-600 hover:bg-emerald-700 text-white text-xs font-bold flex items-center gap-2 cursor-pointer"
            >
              <CheckCheck className="w-4 h-4" />
              <span>{t('notifMarkAllRead')}</span>
            </button>
          )}
          <button
            type="button"
            onClick={loadNotifications}
            className="p-2.5 rounded-xl border border-slate-200 bg-white hover:bg-slate-50 text-slate-700 cursor-pointer"
            title={t('btnRefresh')}
          >
            <RefreshCw className={`w-4 h-4 ${loading ? 'animate-spin' : ''}`} />
          </button>
        </div>
      </div>

      {/* KPI Strip */}
      <div className="grid grid-cols-2 lg:grid-cols-5 gap-4">
        {[
          { label: t('notifTotal'), value: summary.total, cls: 'text-slate-900' },
          { label: t('notifUnread'), value: summary.unread, cls: 'text-blue-700' },
          { label: t('notifCritical'), value: summary.critical, cls: 'text-rose-700' },
          { label: t('notifAlmostFull'), value: summary.warning, cls: 'text-amber-700' },
          { label: t('notifResolved'), value: summary.resolved, cls: 'text-emerald-700' },
        ].map((kpi) => (
          <div key={kpi.label} className="bg-white rounded-2xl border border-slate-200 p-4 space-y-1">
            <span className="text-xs font-semibold text-slate-500">{kpi.label}</span>
            <div className={`text-2xl font-black font-mono tabular-nums ${kpi.cls}`}>{kpi.value}</div>
          </div>
        ))}
      </div>

      {/* Filters + List */}
      <div className="bg-white rounded-3xl border border-slate-200 p-6 space-y-5">
        <div className="flex flex-col md:flex-row md:items-center justify-between gap-4 border-b border-slate-100 pb-4">
          <div className="flex flex-wrap gap-1.5">
            {(
              [
                { id: 'all', label: t('notifFilterAll') },
                { id: 'unread', label: `${t('notifFilterUnread')} (${summary.unread})` },
                { id: 'critical', label: `${t('notifFilterCritical')} (${summary.critical})` },
                { id: 'warning', label: `${t('notifFilterAlmostFull')} (${summary.warning})` },
                { id: 'resolved', label: t('notifFilterResolved') },
              ] as const
            ).map((tab) => (
              <button
                key={tab.id}
                type="button"
                onClick={() => setFilterMode(tab.id)}
                className={`px-3.5 py-2 rounded-xl text-xs font-semibold transition-colors cursor-pointer ${
                  filterMode === tab.id
                    ? 'bg-slate-900 text-white'
                    : 'bg-slate-100 text-slate-700 hover:bg-slate-200'
                }`}
              >
                {tab.label}
              </button>
            ))}
          </div>

          <div className="relative w-full md:w-72">
            <Search className="w-4 h-4 text-slate-400 absolute left-3 top-2.5" />
            <input
              type="text"
              value={searchQuery}
              onChange={(e) => setSearchQuery(e.target.value)}
              placeholder="Search bin ID, location, message..."
              className="w-full pl-9 pr-4 py-2 rounded-xl border border-slate-200 text-xs focus:ring-2 focus:ring-emerald-500"
            />
          </div>
        </div>

        {loading ? (
          <p className="text-xs text-slate-500 py-10 text-center">{t('loadingText')}</p>
        ) : filtered.length === 0 ? (
          <div className="p-10 rounded-2xl border border-dashed border-slate-200 text-center space-y-2">
            <Bell className="w-8 h-8 text-slate-300 mx-auto" />
            <p className="text-sm font-semibold text-slate-700">{t('notifEmpty')}</p>
          </div>
        ) : (
          <div className="divide-y divide-slate-100">
            {filtered.map((n) => (
              <div
                key={n.id}
                className={`py-4 px-4 rounded-2xl transition-colors flex flex-col md:flex-row md:items-start justify-between gap-4 ${
                  !n.is_read ? 'bg-blue-50/40' : 'bg-white'
                }`}
              >
                <div className="flex items-start gap-3.5 min-w-0">
                  <div className="mt-0.5">{getIcon(n)}</div>
                  <div className="space-y-1.5 min-w-0">
                    <div className="flex items-center gap-2 flex-wrap">
                      <span className="text-sm font-bold text-slate-900">{n.title}</span>
                      <span
                        className={`px-2 py-0.5 rounded text-[10px] font-bold font-mono border ${
                          n.status === 'ACTIVE'
                            ? 'bg-amber-50 text-amber-800 border-amber-200'
                            : 'bg-emerald-50 text-emerald-800 border-emerald-200'
                        }`}
                      >
                        {n.status}
                      </span>
                      {!n.is_read && (
                        <span className="px-2 py-0.5 rounded bg-blue-600 text-white text-[10px] font-bold">
                          UNREAD
                        </span>
                      )}
                    </div>

                    <p className="text-xs text-slate-600 leading-relaxed">{n.message}</p>

                    <div className="flex flex-wrap items-center gap-3 text-[11px] text-slate-500 font-mono tabular-nums">
                      {n.complaint_id && <span>Complaint: {n.complaint_id}</span>}
                      {n.bin_id && <span>Bin: {n.bin_id}</span>}
                      {(n.complaint_waste_category || n.waste_category) && (
                        <span>Category: {n.complaint_waste_category || n.waste_category}</span>
                      )}
                      {n.location && <span>Location: {n.location}</span>}
                      {typeof n.capacity_reading === 'number' && (
                        <span>Reading: {n.capacity_reading}%</span>
                      )}
                      <span>{new Date(n.created_at).toLocaleString()}</span>
                    </div>
                  </div>
                </div>

                <div className="flex items-center gap-2 shrink-0 self-end md:self-center">
                  {n.complaint_id && onOpenComplaint && (
                    <button
                      type="button"
                      onClick={() => {
                        if (!n.is_read) handleMarkRead(n.id);
                        onOpenComplaint(n.complaint_id!);
                      }}
                      className="px-3 py-1.5 rounded-lg border border-slate-200 bg-white hover:bg-slate-50 text-xs font-semibold text-slate-700 inline-flex items-center gap-1 cursor-pointer"
                    >
                      <ExternalLink className="w-3.5 h-3.5" />
                      <span>Open Complaint</span>
                    </button>
                  )}
                  {n.bin_id && (
                    <button
                      type="button"
                      onClick={() => {
                        if (!n.is_read) handleMarkRead(n.id);
                        onOpenBin(n.bin_id!);
                      }}
                      className="px-3 py-1.5 rounded-lg border border-slate-200 bg-white hover:bg-slate-50 text-xs font-semibold text-slate-700 inline-flex items-center gap-1 cursor-pointer"
                    >
                      <ExternalLink className="w-3.5 h-3.5" />
                      <span>{t('notifViewDetails')}</span>
                    </button>
                  )}
                  {!n.is_read && (
                    <button
                      type="button"
                      onClick={() => handleMarkRead(n.id)}
                      className="px-3 py-1.5 rounded-lg bg-slate-900 hover:bg-slate-800 text-white text-xs font-bold cursor-pointer"
                    >
                      {t('notifMarkRead')}
                    </button>
                  )}
                  {user.role === 'admin' && (
                    <button
                      type="button"
                      onClick={() => handleDeleteNotification(n.id)}
                      className="p-1.5 rounded-lg text-slate-400 hover:text-rose-600 hover:bg-rose-50 cursor-pointer"
                      title={t('btnDelete')}
                    >
                      <Trash2 className="w-4 h-4" />
                    </button>
                  )}
                </div>
              </div>
            ))}
          </div>
        )}
      </div>
    </div>
  );
};
