import React, { useState, useEffect, useCallback } from 'react';
import {
  Page,
  WasteComplaint,
  OperationalNotification,
  CollectionAssignment,
} from '../types';
import { useAuth } from '../contexts/AuthContext';
import { useTranslation } from '../contexts/LanguageContext';
import { LocationMapPreview } from './LocationMapPreview';
import {
  Truck,
  CheckCircle2,
  XCircle,
  Play,
  Camera,
  Bell,
  Lock,
  RefreshCw,
  Clock,
  MapPin,
  AlertCircle,
  Trash2,
  LayoutDashboard,
  ClipboardList,
  History,
  CheckCheck,
  Search,
  ExternalLink,
  Phone,
  User,
  AlertTriangle,
  Send,
} from 'lucide-react';

interface CollectorDashboardProps {
  onNavigate: (page: Page) => void;
  focusedComplaintId?: string | null;
  onClearFocusedComplaint?: () => void;
}

type CollectorSection = 'overview' | 'complaints' | 'notifications' | 'bins' | 'history';

function compressPhoto(file: File): Promise<string> {
  return new Promise((resolve) => {
    const reader = new FileReader();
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

export const CollectorDashboard: React.FC<CollectorDashboardProps> = ({
  onNavigate,
  focusedComplaintId,
  onClearFocusedComplaint,
}) => {
  const { user, isLoading, realtimeTick, authFetch, refreshUser, refreshNotifCount } = useAuth();
  const { t } = useTranslation();

  const [activeSection, setActiveSection] = useState<CollectorSection>('overview');
  const [assignments, setAssignments] = useState<CollectionAssignment[]>([]);
  const [complaints, setComplaints] = useState<WasteComplaint[]>([]);
  const [notifications, setNotifications] = useState<OperationalNotification[]>([]);

  // Complaint workspace filters & selection
  const [complaintFilter, setComplaintFilter] = useState<string>('ALL');
  const [complaintSearch, setComplaintSearch] = useState<string>('');
  const [selectedComplaintId, setSelectedComplaintId] = useState<string | null>(null);

  // Notification Center filter
  const [notifFilter, setNotifFilter] = useState<'all' | 'unread' | 'read' | 'assignments'>('all');

  // Inline rejection, field issue, progress note & completion proof state per complaint
  const [rejectDraftOpenId, setRejectDraftOpenId] = useState<string | null>(null);
  const [issueDraftOpenId, setIssueDraftOpenId] = useState<string | null>(null);
  const [rejectionReasons, setRejectionReasons] = useState<Record<string, string>>({});
  const [issueReasons, setIssueReasons] = useState<Record<string, string>>({});
  const [progressNotes, setProgressNotes] = useState<Record<string, string>>({});
  const [complaintBeforePhotos, setComplaintBeforePhotos] = useState<Record<string, string>>({});
  const [complaintAfterPhotos, setComplaintAfterPhotos] = useState<Record<string, string>>({});
  const [completionNotes, setCompletionNotes] = useState<Record<string, string>>({});

  // Verified bin completion form states keyed by assignment id
  const [beforePhotos, setBeforePhotos] = useState<Record<string, string>>({});
  const [afterPhotos, setAfterPhotos] = useState<Record<string, string>>({});
  const [remainingCapacities, setRemainingCapacities] = useState<Record<string, string>>({});
  const [binRemarks, setBinRemarks] = useState<Record<string, string>>({});

  const [busyId, setBusyId] = useState<string | null>(null);
  const [actionMsg, setActionMsg] = useState<{ type: 'success' | 'error'; text: string } | null>(null);

  const loadData = useCallback(async () => {
    if (!user || user.role !== 'collector') return;
    try {
      const [aRes, cRes, nRes] = await Promise.all([
        authFetch('/api/assignments'),
        authFetch('/api/complaints'),
        authFetch('/api/notifications'),
      ]);
      if (aRes.ok) {
        const aData = await aRes.json();
        setAssignments(aData.assignments || []);
      }
      if (cRes.ok) {
        const cData = await cRes.json();
        const rows: WasteComplaint[] = cData.complaints || [];
        setComplaints(rows);
        setSelectedComplaintId((prev) => {
          if (prev && rows.some((r) => r.id === prev)) return prev;
          return rows[0]?.id ?? null;
        });
      }
      if (nRes.ok) {
        const nData = await nRes.json();
        setNotifications(nData.notifications || []);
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
      setActiveSection('complaints');
      setComplaintFilter('ALL');
      setSelectedComplaintId(focusedComplaintId);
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
          <Lock className="w-8 h-8 text-emerald-600 mx-auto" />
          <h2 className="text-xl font-bold text-slate-900">{t('collectorTitle')}</h2>
          <p className="text-sm text-slate-600">{t('authPleaseLogin')}</p>
          <div className="flex flex-wrap items-center justify-center gap-2.5 pt-2">
            <button
              type="button"
              onClick={() => onNavigate('collector-auth')}
              className="px-6 py-2.5 rounded-xl bg-slate-900 hover:bg-slate-800 text-white font-bold text-sm cursor-pointer"
            >
              Collector Login &amp; Onboarding
            </button>
            <button
              type="button"
              onClick={() => onNavigate('auth')}
              className="px-5 py-2.5 rounded-xl border border-slate-200 hover:bg-slate-50 text-slate-800 font-bold text-sm cursor-pointer"
            >
              Citizen / Admin Sign In
            </button>
          </div>
        </div>
      </div>
    );
  }

  if (user.role !== 'collector') {
    return (
      <div className="max-w-xl mx-auto px-4 py-16">
        <div className="bg-white rounded-3xl border border-rose-200 p-8 text-center space-y-4">
          <Lock className="w-8 h-8 text-rose-600 mx-auto" />
          <h2 className="text-xl font-bold text-slate-900">{t('authAccessDenied')}</h2>
          <p className="text-sm text-slate-600">
            The Collector Dispatch Workspace is restricted exclusively to approved municipal collector accounts.
          </p>
          <div className="flex flex-wrap items-center justify-center gap-2.5">
            {user.role === 'admin' && (
              <button
                type="button"
                onClick={() => onNavigate('admin')}
                className="px-5 py-2.5 rounded-xl bg-emerald-600 hover:bg-emerald-700 text-white text-xs font-bold cursor-pointer"
              >
                Return to Admin Console
              </button>
            )}
            {user.role === 'citizen' && (
              <button
                type="button"
                onClick={() => onNavigate('citizen')}
                className="px-5 py-2.5 rounded-xl bg-emerald-600 hover:bg-emerald-700 text-white text-xs font-bold cursor-pointer"
              >
                Return to Citizen Portal
              </button>
            )}
            <button
              type="button"
              onClick={() => onNavigate('collector-auth')}
              className="px-5 py-2.5 rounded-xl bg-slate-900 text-white text-xs font-bold cursor-pointer"
            >
              Collector Login Portal
            </button>
          </div>
        </div>
      </div>
    );
  }

  const handleToggleAvailability = async () => {
    const res = await authFetch('/api/collector/availability', {
      method: 'PATCH',
      headers: { 'Content-Type': 'application/json' },
      body: JSON.stringify({ isAvailable: !user.isAvailable }),
    });
    if (res.ok) await refreshUser();
  };

  const handleAcceptAssignment = async (id: string) => {
    setActionMsg(null);
    setBusyId(id);
    try {
      const res = await authFetch(`/api/assignments/${encodeURIComponent(id)}/accept`, { method: 'PATCH' });
      const data = await res.json().catch(() => ({}));
      if (!res.ok) {
        setActionMsg({ type: 'error', text: data.error || 'Could not accept assignment.' });
        return;
      }
      setActionMsg({ type: 'success', text: `Assignment ${id} accepted.` });
      loadData();
    } finally {
      setBusyId(null);
    }
  };

  const handleStartAssignment = async (id: string) => {
    setActionMsg(null);
    setBusyId(id);
    try {
      const res = await authFetch(`/api/assignments/${encodeURIComponent(id)}/start`, { method: 'PATCH' });
      const data = await res.json().catch(() => ({}));
      if (!res.ok) {
        setActionMsg({ type: 'error', text: data.error || 'Could not start assignment.' });
        return;
      }
      setActionMsg({ type: 'success', text: `Collection started for assignment ${id}.` });
      loadData();
    } finally {
      setBusyId(null);
    }
  };

  const handleCompleteAssignment = async (task: CollectionAssignment) => {
    setActionMsg(null);
    const beforePhotoUrl = beforePhotos[task.id];
    const afterPhotoUrl = afterPhotos[task.id];
    const rawCap = remainingCapacities[task.id];

    if (!beforePhotoUrl || !afterPhotoUrl) {
      setActionMsg({
        type: 'error',
        text: 'Both Before-Collection and After-Collection photographs are required for verification.',
      });
      return;
    }

    const capNum = Number(rawCap);
    if (rawCap === undefined || rawCap === '' || !Number.isFinite(capNum) || capNum < 0 || capNum > 100) {
      setActionMsg({
        type: 'error',
        text: 'Enter the verified actual remaining bin capacity percentage (0–100%).',
      });
      return;
    }

    setBusyId(task.id);
    try {
      const res = await authFetch(`/api/assignments/${encodeURIComponent(task.id)}/complete`, {
        method: 'POST',
        headers: { 'Content-Type': 'application/json' },
        body: JSON.stringify({
          beforePhotoUrl,
          afterPhotoUrl,
          actualRemainingCapacity: Math.round(capNum),
          remarks: binRemarks[task.id] || '',
        }),
      });
      const data = await res.json().catch(() => ({}));
      if (!res.ok) {
        setActionMsg({ type: 'error', text: data.error || 'Verification submission failed.' });
        return;
      }
      setActionMsg({
        type: 'success',
        text: `Verified completion logged for bin ${task.bin_id}. Updated remaining capacity: ${Math.round(capNum)}%.`,
      });
      refreshNotifCount();
      loadData();
    } catch {
      setActionMsg({ type: 'error', text: 'Network error submitting completion verification.' });
    } finally {
      setBusyId(null);
    }
  };

  const handleComplaintAction = async (
    complaintId: string,
    action: 'accept' | 'reject' | 'start' | 'progress_update' | 'report_issue' | 'complete'
  ) => {
    setActionMsg(null);

    if (action === 'reject') {
      const reason = (rejectionReasons[complaintId] || '').trim();
      if (reason.length < 3) {
        setActionMsg({
          type: 'error',
          text: 'Please provide a brief rejection reason (at least 3 characters) before declining.',
        });
        return;
      }
    }

    if (action === 'report_issue') {
      const reason = (issueReasons[complaintId] || '').trim();
      if (reason.length < 3) {
        setActionMsg({
          type: 'error',
          text: 'Please describe the field issue (at least 3 characters) before submitting.',
        });
        return;
      }
    }

    if (action === 'progress_update') {
      const note = (progressNotes[complaintId] || '').trim();
      if (note.length < 3) {
        setActionMsg({
          type: 'error',
          text: 'Please enter a progress update note (at least 3 characters).',
        });
        return;
      }
    }

    if (action === 'complete') {
      if (!complaintAfterPhotos[complaintId]) {
        setActionMsg({
          type: 'error',
          text: 'Please upload the After-Cleaning completion proof photo to mark this complaint completed.',
        });
        return;
      }
    }

    setBusyId(complaintId);
    try {
      const res = await authFetch(`/api/complaints/${encodeURIComponent(complaintId)}/collector-action`, {
        method: 'PATCH',
        headers: { 'Content-Type': 'application/json' },
        body: JSON.stringify({
          action,
          rejectionReason: rejectionReasons[complaintId] || '',
          issueReason: issueReasons[complaintId] || '',
          beforePhotoUrl: complaintBeforePhotos[complaintId] || undefined,
          afterPhotoUrl: complaintAfterPhotos[complaintId] || undefined,
          completionNotes:
            action === 'progress_update'
              ? progressNotes[complaintId] || ''
              : completionNotes[complaintId] || '',
        }),
      });
      const data = await res.json().catch(() => ({}));
      if (!res.ok) {
        setActionMsg({ type: 'error', text: data.error || 'Complaint update failed.' });
        return;
      }
      setRejectDraftOpenId(null);
      setIssueDraftOpenId(null);
      if (action === 'progress_update') {
        setProgressNotes((prev) => ({ ...prev, [complaintId]: '' }));
      }
      setActionMsg({
        type: 'success',
        text:
          action === 'reject'
            ? `Complaint ${complaintId} declined and returned to Admin dispatch queue.`
            : action === 'report_issue'
              ? `Field issue logged on complaint ${complaintId} and escalated to Admin.`
              : action === 'progress_update'
                ? `Progress update published for complaint ${complaintId}.`
                : `Complaint ${complaintId} updated to ${data.complaint?.status}.`,
      });
      await Promise.all([loadData(), refreshNotifCount()]);
    } finally {
      setBusyId(null);
    }
  };

  const handleMarkNotificationRead = async (id: string) => {
    await authFetch(`/api/notifications/${encodeURIComponent(id)}/read`, { method: 'PATCH' });
    refreshNotifCount();
    loadData();
  };

  const handleMarkAllRead = async () => {
    await authFetch('/api/notifications/read-all', { method: 'POST' });
    refreshNotifCount();
    loadData();
  };

  const handleOpenNotificationComplaint = async (n: OperationalNotification) => {
    if (!n.is_read) {
      await handleMarkNotificationRead(n.id);
    }
    if (n.complaint_id) {
      setComplaintFilter('ALL');
      setSelectedComplaintId(n.complaint_id);
      setActiveSection('complaints');
    } else if (n.bin_id) {
      setActiveSection('bins');
    }
  };

  // Metrics
  const pendingAcceptanceComplaints = complaints.filter((c) => c.status === 'Assigned');
  const acceptedComplaints = complaints.filter((c) => c.status === 'Accepted');
  const inProgressComplaints = complaints.filter((c) => c.status === 'In Progress');
  const reportedIssueComplaints = complaints.filter((c) => c.status === 'Reported Issue');
  const completedComplaints = complaints.filter((c) => c.status === 'Completed');

  const activeBinAssignments = assignments.filter((a) =>
    ['ASSIGNED', 'ACCEPTED', 'IN_PROGRESS'].includes(a.status)
  );
  const completedBinAssignments = assignments.filter((a) => a.status === 'COMPLETED');

  const unreadNotifs = notifications.filter((n) => !n.is_read);
  const readNotifs = notifications.filter((n) => Boolean(n.is_read));

  const filteredComplaints = complaints.filter((c) => {
    if (complaintFilter === 'ACTIVE_TASKS') {
      if (!['Accepted', 'In Progress', 'Reported Issue'].includes(c.status)) return false;
    } else if (complaintFilter !== 'ALL' && c.status !== complaintFilter) {
      return false;
    }
    if (complaintSearch.trim()) {
      const q = complaintSearch.toLowerCase();
      return (
        c.id.toLowerCase().includes(q) ||
        c.title.toLowerCase().includes(q) ||
        c.location_text.toLowerCase().includes(q) ||
        c.waste_category.toLowerCase().includes(q) ||
        c.citizen_name.toLowerCase().includes(q)
      );
    }
    return true;
  });

  const activeSelectedComplaint =
    complaints.find((c) => c.id === selectedComplaintId) || filteredComplaints[0] || null;

  const filteredNotifs = notifications.filter((n) => {
    if (notifFilter === 'unread') return !n.is_read;
    if (notifFilter === 'read') return Boolean(n.is_read);
    if (notifFilter === 'assignments') {
      return ['COMPLAINT_ASSIGNED', 'COLLECTION_ASSIGNED', 'COMPLAINT_REASSIGNED'].includes(
        n.notification_type
      );
    }
    return true;
  });

  const chartBars = [
    { label: 'Pending', count: pendingAcceptanceComplaints.length, color: '#d97706' },
    { label: 'Accepted', count: acceptedComplaints.length, color: '#2563eb' },
    { label: 'In Progress', count: inProgressComplaints.length, color: '#0f172a' },
    { label: 'Completed', count: completedComplaints.length, color: '#059669' },
  ];
  const maxBarCount = Math.max(1, ...chartBars.map((b) => b.count));

  const sidebarItems: {
    id: CollectorSection;
    label: string;
    icon: React.ComponentType<{ className?: string }>;
    badge?: number;
  }[] = [
    { id: 'overview', label: 'Overview', icon: LayoutDashboard },
    {
      id: 'complaints',
      label: 'Assigned Complaints',
      icon: ClipboardList,
      badge: complaints.filter((c) => !['Completed', 'Cancelled'].includes(c.status)).length,
    },
    {
      id: 'notifications',
      label: 'Notifications Center',
      icon: Bell,
      badge: unreadNotifs.length,
    },
    {
      id: 'bins',
      label: 'Smart Bin Tasks',
      icon: Trash2,
      badge: activeBinAssignments.length,
    },
    {
      id: 'history',
      label: 'Collection History',
      icon: History,
      badge: completedComplaints.length + completedBinAssignments.length,
    },
  ];

  const getStatusStyle = (status: string) => {
    switch (status) {
      case 'Assigned':
        return 'bg-amber-50 text-amber-800 border-amber-200';
      case 'Accepted':
        return 'bg-blue-50 text-blue-800 border-blue-200';
      case 'In Progress':
        return 'bg-slate-900 text-white border-slate-900';
      case 'Reported Issue':
        return 'bg-orange-50 text-orange-800 border-orange-200';
      case 'Completed':
        return 'bg-emerald-50 text-emerald-800 border-emerald-200';
      case 'Rejected':
        return 'bg-rose-50 text-rose-800 border-rose-200';
      case 'Cancelled':
        return 'bg-slate-200 text-slate-700 border-slate-300';
      default:
        return 'bg-slate-100 text-slate-700 border-slate-200';
    }
  };

  return (
    <div className="max-w-7xl mx-auto px-4 sm:px-6 lg:px-8 py-8 space-y-6">
      {/* Header */}
      <div className="flex flex-col sm:flex-row sm:items-center justify-between gap-4 border-b border-slate-200 pb-5">
        <div>
          <h1 className="text-2xl sm:text-3xl font-extrabold text-slate-900 tracking-tight flex items-center gap-2.5">
            <Truck className="w-7 h-7 text-emerald-600" />
            <span>{t('collectorTitle')}</span>
          </h1>
          <p className="text-sm text-slate-600 mt-1">
            {user.fullName} · {user.assignedZone} · {t('collectorSubtitle')}
          </p>
        </div>

        <div className="flex items-center gap-2.5">
          <button
            type="button"
            id="collector-availability-btn"
            onClick={handleToggleAvailability}
            className={`px-4 py-2 rounded-xl text-xs font-bold border cursor-pointer ${
              user.isAvailable
                ? 'bg-emerald-50 border-emerald-300 text-emerald-800'
                : 'bg-slate-100 border-slate-300 text-slate-700'
            }`}
          >
            {user.isAvailable ? t('collectorAvailable') : t('collectorBusy')}
          </button>
          <button
            type="button"
            onClick={loadData}
            className="p-2.5 rounded-xl border border-slate-200 bg-white hover:bg-slate-50 text-slate-700 cursor-pointer"
            title={t('btnRefresh')}
          >
            <RefreshCw className="w-4 h-4" />
          </button>
        </div>
      </div>

      {actionMsg && (
        <div
          className={`p-4 rounded-2xl border text-xs flex items-center gap-2.5 ${
            actionMsg.type === 'success'
              ? 'bg-emerald-50 border-emerald-200 text-emerald-900'
              : 'bg-rose-50 border-rose-200 text-rose-900'
          }`}
        >
          {actionMsg.type === 'success' ? (
            <CheckCircle2 className="w-4 h-4 text-emerald-600 shrink-0" />
          ) : (
            <AlertCircle className="w-4 h-4 text-rose-600 shrink-0" />
          )}
          <span className="font-medium">{actionMsg.text}</span>
        </div>
      )}

      {/* Municipal Sidebar + Main Workspace */}
      <div className="grid grid-cols-1 lg:grid-cols-12 gap-6 items-start">
        <aside className="lg:col-span-3 bg-white rounded-3xl border border-slate-200 p-3 space-y-1 lg:sticky lg:top-20">
          {sidebarItems.map((item) => {
            const Icon = item.icon;
            const active = activeSection === item.id;
            return (
              <button
                key={item.id}
                type="button"
                id={`collector-nav-${item.id}`}
                onClick={() => setActiveSection(item.id)}
                className={`w-full flex items-center justify-between gap-2 px-3.5 py-2.5 rounded-2xl text-xs font-bold transition-colors cursor-pointer ${
                  active
                    ? 'bg-slate-900 text-white'
                    : 'text-slate-700 hover:bg-slate-100'
                }`}
              >
                <span className="flex items-center gap-2.5">
                  <Icon className={`w-4 h-4 ${active ? 'text-emerald-400' : 'text-slate-500'}`} />
                  <span>{item.label}</span>
                </span>
                {typeof item.badge === 'number' && item.badge > 0 && (
                  <span
                    className={`px-2 py-0.5 rounded font-mono text-[10px] tabular-nums ${
                      active ? 'bg-white/15 text-white' : 'bg-slate-100 text-slate-700'
                    }`}
                  >
                    {item.badge}
                  </span>
                )}
              </button>
            );
          })}
        </aside>

        <div className="lg:col-span-9 space-y-6">
          {/* SECTION 1: OVERVIEW */}
          {activeSection === 'overview' && (
            <div className="space-y-6">
              {/* 7 KPI Cards */}
              <div className="grid grid-cols-2 sm:grid-cols-3 lg:grid-cols-4 gap-3.5">
                <div className="bg-white rounded-2xl border border-slate-200 p-4 space-y-1">
                  <span className="text-[11px] font-semibold text-slate-500">Total Assigned Complaints</span>
                  <div className="text-2xl font-black font-mono tabular-nums text-slate-900">
                    {complaints.length}
                  </div>
                </div>
                <div className="bg-white rounded-2xl border border-slate-200 p-4 space-y-1">
                  <span className="text-[11px] font-semibold text-slate-500">Pending Acceptance</span>
                  <div className="text-2xl font-black font-mono tabular-nums text-amber-700">
                    {pendingAcceptanceComplaints.length}
                  </div>
                </div>
                <div className="bg-white rounded-2xl border border-slate-200 p-4 space-y-1">
                  <span className="text-[11px] font-semibold text-slate-500">Accepted</span>
                  <div className="text-2xl font-black font-mono tabular-nums text-blue-700">
                    {acceptedComplaints.length}
                  </div>
                </div>
                <div className="bg-white rounded-2xl border border-slate-200 p-4 space-y-1">
                  <span className="text-[11px] font-semibold text-slate-500">In Progress</span>
                  <div className="text-2xl font-black font-mono tabular-nums text-slate-900">
                    {inProgressComplaints.length}
                  </div>
                </div>
                <div className="bg-white rounded-2xl border border-slate-200 p-4 space-y-1">
                  <span className="text-[11px] font-semibold text-slate-500">Completed Complaints</span>
                  <div className="text-2xl font-black font-mono tabular-nums text-emerald-700">
                    {completedComplaints.length}
                  </div>
                </div>
                <div className="bg-white rounded-2xl border border-slate-200 p-4 space-y-1">
                  <span className="text-[11px] font-semibold text-slate-500">Unread Notifications</span>
                  <div className="text-2xl font-black font-mono tabular-nums text-rose-700">
                    {unreadNotifs.length}
                  </div>
                </div>
                <div className="bg-white rounded-2xl border border-slate-200 p-4 space-y-1">
                  <span className="text-[11px] font-semibold text-slate-500">Active Bin Pickups</span>
                  <div className="text-2xl font-black font-mono tabular-nums text-slate-800">
                    {activeBinAssignments.length}
                  </div>
                </div>
                <div className="bg-white rounded-2xl border border-slate-200 p-4 space-y-1">
                  <span className="text-[11px] font-semibold text-slate-500">Collection History</span>
                  <div className="text-2xl font-black font-mono tabular-nums text-emerald-700">
                    {completedComplaints.length + completedBinAssignments.length}
                  </div>
                </div>
              </div>

              <div className="grid grid-cols-1 lg:grid-cols-12 gap-6">
                {/* Real-Time Dispatch Notification Stream */}
                <div className="lg:col-span-7 bg-white rounded-3xl border border-slate-200 p-6 space-y-4">
                  <div className="flex items-center justify-between border-b border-slate-100 pb-3">
                    <h2 className="text-base font-bold text-slate-900 flex items-center gap-2">
                      <Bell className="w-4 h-4 text-emerald-600" />
                      <span>Real-Time Task Notifications ({unreadNotifs.length} unread)</span>
                    </h2>
                    <button
                      type="button"
                      onClick={() => setActiveSection('notifications')}
                      className="text-xs font-bold text-emerald-700 hover:underline cursor-pointer"
                    >
                      Open Notification Center
                    </button>
                  </div>

                  {notifications.length === 0 ? (
                    <p className="text-xs text-slate-500 py-8 text-center">
                      No task alerts yet. Assigned citizen complaints and smart bin dispatches appear here in real time.
                    </p>
                  ) : (
                    <div className="space-y-3 max-h-96 overflow-y-auto pr-1">
                      {notifications.slice(0, 8).map((n) => (
                        <div
                          key={n.id}
                          className={`p-3.5 rounded-2xl border text-xs space-y-2 ${
                            !n.is_read ? 'bg-blue-50/50 border-blue-200' : 'bg-slate-50/70 border-slate-200'
                          }`}
                        >
                          <div className="flex items-start justify-between gap-2">
                            <div className="space-y-0.5 min-w-0">
                              <div className="font-bold text-slate-900 flex items-center gap-2 flex-wrap">
                                <span>{n.title}</span>
                                {!n.is_read && (
                                  <span className="px-1.5 py-0.5 rounded bg-blue-600 text-white text-[10px] font-bold">
                                    NEW
                                  </span>
                                )}
                              </div>
                              <div className="text-[11px] font-mono text-slate-500">
                                {n.complaint_id || n.bin_id || n.notification_type}
                                {(n.complaint_waste_category || n.waste_category)
                                  ? ` · ${n.complaint_waste_category || n.waste_category}`
                                  : ''}
                                {n.complaint_priority ? ` · Priority: ${n.complaint_priority}` : ''}
                              </div>
                            </div>
                            {n.complaint_photo_url && (
                              <img
                                src={n.complaint_photo_url}
                                alt="Complaint preview"
                                className="w-12 h-12 rounded-xl object-cover border border-slate-200 shrink-0"
                              />
                            )}
                          </div>

                          <p className="text-slate-600 leading-snug">{n.message}</p>

                          <div className="flex items-center justify-between gap-2 pt-1">
                            <span className="text-[10px] font-mono text-slate-400">
                              {new Date(n.created_at).toLocaleString()}
                            </span>
                            <div className="flex items-center gap-2">
                              {!n.is_read && (
                                <button
                                  type="button"
                                  onClick={() => handleMarkNotificationRead(n.id)}
                                  className="text-[11px] font-bold text-slate-700 hover:underline cursor-pointer"
                                >
                                  Mark read
                                </button>
                              )}
                              {n.complaint_id && (
                                <button
                                  type="button"
                                  onClick={() => handleOpenNotificationComplaint(n)}
                                  className="px-2.5 py-1 rounded-lg bg-slate-900 hover:bg-slate-800 text-white text-[11px] font-bold inline-flex items-center gap-1 cursor-pointer"
                                >
                                  <span>View Complaint</span>
                                  <ExternalLink className="w-3 h-3" />
                                </button>
                              )}
                            </div>
                          </div>
                        </div>
                      ))}
                    </div>
                  )}
                </div>

                {/* SVG Pipeline Breakdown Chart */}
                <div className="lg:col-span-5 bg-white rounded-3xl border border-slate-200 p-6 space-y-4">
                  <h2 className="text-base font-bold text-slate-900">
                    Assigned Complaint Pipeline
                  </h2>
                  <svg viewBox="0 0 320 185" className="w-full h-44" role="img" aria-label="Complaint pipeline breakdown">
                    {chartBars.map((bar, idx) => {
                      const x = 18 + idx * 74;
                      const barH = Math.round((bar.count / maxBarCount) * 110);
                      const y = 140 - barH;
                      return (
                        <g key={bar.label}>
                          <rect
                            x={x}
                            y={30}
                            width={48}
                            height={110}
                            rx={8}
                            fill="#f1f5f9"
                          />
                          <rect
                            x={x}
                            y={y}
                            width={48}
                            height={barH}
                            rx={8}
                            fill={bar.color}
                          />
                          <text
                            x={x + 24}
                            y={22}
                            textAnchor="middle"
                            fontSize="12"
                            fontWeight="700"
                            fill="#0f172a"
                            fontFamily="monospace"
                          >
                            {bar.count}
                          </text>
                          <text
                            x={x + 24}
                            y={162}
                            textAnchor="middle"
                            fontSize="11"
                            fontWeight="600"
                            fill="#475569"
                          >
                            {bar.label}
                          </text>
                        </g>
                      );
                    })}
                  </svg>
                  <p className="text-xs text-slate-500">
                    Real-time counts for all complaints currently assigned to your collector account.
                  </p>
                </div>
              </div>
            </div>
          )}

          {/* SECTION 2: ASSIGNED COMPLAINTS WORKSPACE */}
          {activeSection === 'complaints' && (
            <div className="space-y-5">
              <div className="bg-white rounded-3xl border border-slate-200 p-5 space-y-4">
                <div className="flex flex-col md:flex-row md:items-center justify-between gap-3">
                  <div className="flex flex-wrap gap-1.5">
                    {[
                      { id: 'ALL', label: `All (${complaints.length})` },
                      {
                        id: 'Assigned',
                        label: `New Assignments (${pendingAcceptanceComplaints.length})`,
                      },
                      {
                        id: 'ACTIVE_TASKS',
                        label: `My Active Tasks (${acceptedComplaints.length + inProgressComplaints.length + reportedIssueComplaints.length})`,
                      },
                      { id: 'Accepted', label: `Accepted (${acceptedComplaints.length})` },
                      { id: 'In Progress', label: `In Progress (${inProgressComplaints.length})` },
                      { id: 'Reported Issue', label: `Issues (${reportedIssueComplaints.length})` },
                      { id: 'Completed', label: `Completed (${completedComplaints.length})` },
                    ].map((st) => (
                      <button
                        key={st.id}
                        type="button"
                        onClick={() => setComplaintFilter(st.id)}
                        className={`px-3 py-1.5 rounded-xl text-xs font-bold cursor-pointer ${
                          complaintFilter === st.id
                            ? 'bg-slate-900 text-white'
                            : 'bg-slate-100 text-slate-700 hover:bg-slate-200'
                        }`}
                      >
                        {st.label}
                      </button>
                    ))}
                  </div>

                  <div className="relative w-full md:w-64">
                    <Search className="w-4 h-4 text-slate-400 absolute left-3 top-2.5" />
                    <input
                      type="text"
                      value={complaintSearch}
                      onChange={(e) => setComplaintSearch(e.target.value)}
                      placeholder="Search complaint ID, location..."
                      className="w-full pl-9 pr-3 py-2 rounded-xl border border-slate-200 text-xs"
                    />
                  </div>
                </div>
              </div>

              {filteredComplaints.length === 0 ? (
                <div className="bg-white rounded-3xl border border-dashed border-slate-200 p-12 text-center text-xs text-slate-500 space-y-2">
                  <ClipboardList className="w-7 h-7 text-slate-300 mx-auto" />
                  <p className="font-semibold text-slate-700">No assigned complaints match this view.</p>
                  <p>When an administrator dispatches a citizen complaint to you, it appears here immediately.</p>
                </div>
              ) : (
                <div className="grid grid-cols-1 lg:grid-cols-12 gap-5 items-start">
                  {/* Complaint Selector List */}
                  <div className="lg:col-span-5 space-y-2.5">
                    {filteredComplaints.map((c) => {
                      const isSelected = activeSelectedComplaint?.id === c.id;
                      return (
                        <button
                          key={c.id}
                          type="button"
                          onClick={() => setSelectedComplaintId(c.id)}
                          className={`w-full text-left p-4 rounded-2xl border transition-colors cursor-pointer space-y-2 ${
                            isSelected
                              ? 'bg-slate-900 text-white border-slate-900'
                              : 'bg-white text-slate-900 border-slate-200 hover:bg-slate-50'
                          }`}
                        >
                          <div className="flex items-center justify-between gap-2">
                            <span
                              className={`font-mono text-[11px] font-bold ${
                                isSelected ? 'text-emerald-300' : 'text-slate-500'
                              }`}
                            >
                              {c.id}
                            </span>
                            <span
                              className={`px-2 py-0.5 rounded border text-[10px] font-bold ${
                                isSelected
                                  ? 'bg-white/15 border-white/20 text-white'
                                  : getStatusStyle(c.status)
                              }`}
                            >
                              {c.status === 'Assigned' ? 'Pending Acceptance' : c.status}
                            </span>
                          </div>
                          <div className="font-bold text-sm leading-snug">{c.title}</div>
                          <div className={`text-xs ${isSelected ? 'text-slate-300' : 'text-slate-600'}`}>
                            {c.waste_category} · Priority: {c.priority || 'Medium'} · {c.zone}
                          </div>
                          <div className={`text-[11px] truncate ${isSelected ? 'text-slate-400' : 'text-slate-500'}`}>
                            {c.location_text}
                          </div>
                        </button>
                      );
                    })}
                  </div>

                  {/* Active Complaint Workspace */}
                  {activeSelectedComplaint && (
                    <div className="lg:col-span-7 bg-white rounded-3xl border border-slate-200 p-6 space-y-5 text-xs">
                      <div className="flex flex-col sm:flex-row sm:items-start justify-between gap-3 border-b border-slate-100 pb-4">
                        <div className="space-y-1">
                          <div className="flex items-center gap-2 flex-wrap">
                            <span className="font-mono font-bold text-slate-500">
                              {activeSelectedComplaint.id}
                            </span>
                            <span
                              className={`px-2.5 py-0.5 rounded border font-bold text-[11px] ${getStatusStyle(
                                activeSelectedComplaint.status
                              )}`}
                            >
                              {activeSelectedComplaint.status === 'Assigned'
                                ? 'Pending Acceptance'
                                : activeSelectedComplaint.status}
                            </span>
                            <span className="px-2 py-0.5 rounded border border-slate-200 bg-slate-50 font-bold text-slate-700">
                              Priority: {activeSelectedComplaint.priority || 'Medium'}
                            </span>
                          </div>
                          <h3 className="text-lg font-extrabold text-slate-900">
                            {activeSelectedComplaint.title}
                          </h3>
                          <p className="text-slate-600">
                            {activeSelectedComplaint.waste_category} · {activeSelectedComplaint.zone}
                          </p>
                        </div>
                        <span className="font-mono text-[11px] text-slate-500">
                          {new Date(activeSelectedComplaint.created_at).toLocaleString()}
                        </span>
                      </div>

                      <div className="grid grid-cols-1 sm:grid-cols-2 gap-3 bg-slate-50 rounded-2xl border border-slate-200 p-4">
                        <div className="space-y-1">
                          <span className="text-[11px] font-bold text-slate-500 uppercase">Citizen Reporter</span>
                          <div className="font-bold text-slate-900 flex items-center gap-1.5">
                            <User className="w-3.5 h-3.5 text-emerald-600" />
                            <span>{activeSelectedComplaint.citizen_name}</span>
                          </div>
                          <div className="font-mono text-slate-600 flex items-center gap-1.5">
                            <Phone className="w-3.5 h-3.5 text-slate-400" />
                            <span>{activeSelectedComplaint.citizen_phone}</span>
                          </div>
                        </div>
                        <div className="space-y-1">
                          <span className="text-[11px] font-bold text-slate-500 uppercase">Collection Location</span>
                          <div className="font-semibold text-slate-900 flex items-start gap-1.5">
                            <MapPin className="w-3.5 h-3.5 text-emerald-600 shrink-0 mt-0.5" />
                            <span>{activeSelectedComplaint.location_text}</span>
                          </div>
                          {activeSelectedComplaint.latitude !== null &&
                            activeSelectedComplaint.longitude !== null && (
                              <div className="font-mono text-[11px] text-slate-500 tabular-nums">
                                {activeSelectedComplaint.latitude.toFixed(6)},{' '}
                                {activeSelectedComplaint.longitude.toFixed(6)}
                                {activeSelectedComplaint.gps_accuracy_meters !== null &&
                                activeSelectedComplaint.gps_accuracy_meters !== undefined
                                  ? ` (±${Number(activeSelectedComplaint.gps_accuracy_meters).toFixed(1)}m)`
                                  : ''}
                              </div>
                            )}
                        </div>
                      </div>

                      {activeSelectedComplaint.description && (
                        <div className="space-y-1">
                          <span className="font-bold text-slate-700 block">Complaint Details</span>
                          <p className="text-slate-600 bg-slate-50 border border-slate-200 rounded-xl p-3 leading-relaxed">
                            {activeSelectedComplaint.description}
                          </p>
                        </div>
                      )}

                      {activeSelectedComplaint.photo_data_url && (
                        <div className="space-y-2">
                          <span className="font-bold text-slate-700 block">Citizen Uploaded Waste Photo</span>
                          <img
                            src={activeSelectedComplaint.photo_data_url}
                            alt={`Waste at ${activeSelectedComplaint.location_text}`}
                            className="w-full max-h-60 object-cover rounded-2xl border border-slate-200"
                          />
                          {activeSelectedComplaint.photo_metadata && (
                            <div className="rounded-xl bg-slate-50 border border-slate-200 px-3 py-2 text-[11px] text-slate-700 space-y-1">
                              <div className="flex flex-wrap items-center justify-between gap-2">
                                <span className="font-bold text-slate-900">
                                  {activeSelectedComplaint.photo_metadata.source === 'camera'
                                    ? 'Live Camera Capture'
                                    : 'Gallery Upload'}
                                </span>
                                <span className="font-mono text-[10px] text-slate-500">
                                  {activeSelectedComplaint.photo_metadata.captureDate} ·{' '}
                                  {activeSelectedComplaint.photo_metadata.captureTime}
                                </span>
                              </div>
                              {activeSelectedComplaint.photo_metadata.latitude !== null &&
                              activeSelectedComplaint.photo_metadata.longitude !== null ? (
                                <div className="font-mono text-[11px] text-emerald-800 tabular-nums">
                                  Photo GPS: {activeSelectedComplaint.photo_metadata.latitude.toFixed(6)},{' '}
                                  {activeSelectedComplaint.photo_metadata.longitude.toFixed(6)}
                                  {activeSelectedComplaint.photo_metadata.accuracyMeters !== null
                                    ? ` (±${activeSelectedComplaint.photo_metadata.accuracyMeters.toFixed(1)}m)`
                                    : ''}
                                </div>
                              ) : (
                                <div className="text-amber-800">
                                  {activeSelectedComplaint.photo_metadata.gpsNote ||
                                    'GPS tagging unavailable for this photo.'}
                                </div>
                              )}
                              {activeSelectedComplaint.photo_metadata.gpsStatus ===
                                'current_location_for_gallery' && (
                                <div className="text-[10px] text-amber-800">
                                  Tagged using current complaint location (original gallery capture GPS may differ).
                                </div>
                              )}
                            </div>
                          )}
                        </div>
                      )}

                      <LocationMapPreview
                        latitude={activeSelectedComplaint.latitude}
                        longitude={activeSelectedComplaint.longitude}
                        locationText={activeSelectedComplaint.location_text}
                        compact
                      />

                      {activeSelectedComplaint.status === 'Reported Issue' &&
                        activeSelectedComplaint.rejected_reason && (
                          <div className="p-3.5 rounded-2xl bg-orange-50 border border-orange-200 text-orange-900 space-y-1">
                            <div className="font-bold flex items-center gap-1.5">
                              <AlertTriangle className="w-4 h-4 text-orange-600" />
                              <span>Reported Field Issue</span>
                            </div>
                            <p>{activeSelectedComplaint.rejected_reason}</p>
                          </div>
                        )}

                      {/* Action Bar */}
                      {!['Completed', 'Cancelled'].includes(activeSelectedComplaint.status) && (
                        <div className="space-y-4 pt-2 border-t border-slate-100">
                          <div className="flex flex-wrap gap-2.5">
                            {activeSelectedComplaint.status === 'Assigned' && (
                              <>
                                <button
                                  type="button"
                                  disabled={busyId === activeSelectedComplaint.id}
                                  onClick={() => handleComplaintAction(activeSelectedComplaint.id, 'accept')}
                                  className="px-4 py-2 rounded-xl bg-blue-600 hover:bg-blue-700 text-white font-bold inline-flex items-center gap-1.5 cursor-pointer disabled:opacity-50"
                                >
                                  <CheckCircle2 className="w-4 h-4" />
                                  <span>{t('collectorAccept')}</span>
                                </button>
                                <button
                                  type="button"
                                  disabled={busyId === activeSelectedComplaint.id}
                                  onClick={() => {
                                    setIssueDraftOpenId(null);
                                    setRejectDraftOpenId((prev) =>
                                      prev === activeSelectedComplaint.id ? null : activeSelectedComplaint.id
                                    );
                                  }}
                                  className="px-4 py-2 rounded-xl border border-rose-300 text-rose-700 hover:bg-rose-50 font-bold inline-flex items-center gap-1.5 cursor-pointer disabled:opacity-50"
                                >
                                  <XCircle className="w-4 h-4" />
                                  <span>Reject Assignment</span>
                                </button>
                              </>
                            )}

                            {activeSelectedComplaint.status === 'Accepted' && (
                              <button
                                type="button"
                                disabled={busyId === activeSelectedComplaint.id}
                                onClick={() => handleComplaintAction(activeSelectedComplaint.id, 'start')}
                                className="px-4 py-2 rounded-xl bg-slate-900 hover:bg-slate-800 text-white font-bold inline-flex items-center gap-1.5 cursor-pointer disabled:opacity-50"
                              >
                                <Play className="w-4 h-4" />
                                <span>Start Collection</span>
                              </button>
                            )}

                            {['Assigned', 'Accepted', 'In Progress'].includes(activeSelectedComplaint.status) && (
                              <button
                                type="button"
                                disabled={busyId === activeSelectedComplaint.id}
                                onClick={() => {
                                  setRejectDraftOpenId(null);
                                  setIssueDraftOpenId((prev) =>
                                    prev === activeSelectedComplaint.id ? null : activeSelectedComplaint.id
                                  );
                                }}
                                className="px-4 py-2 rounded-xl border border-orange-300 text-orange-800 hover:bg-orange-50 font-bold inline-flex items-center gap-1.5 cursor-pointer disabled:opacity-50"
                              >
                                <AlertTriangle className="w-4 h-4" />
                                <span>Report Issue</span>
                              </button>
                            )}
                          </div>

                          {/* Inline Reject Form */}
                          {rejectDraftOpenId === activeSelectedComplaint.id &&
                            activeSelectedComplaint.status === 'Assigned' && (
                              <div className="p-4 rounded-2xl bg-rose-50 border border-rose-200 space-y-3">
                                <label className="font-bold text-rose-900 block">
                                  Rejection Reason (Required for Admin Reassignment)
                                </label>
                                <input
                                  type="text"
                                  value={rejectionReasons[activeSelectedComplaint.id] || ''}
                                  onChange={(e) =>
                                    setRejectionReasons((prev) => ({
                                      ...prev,
                                      [activeSelectedComplaint.id]: e.target.value,
                                    }))
                                  }
                                  placeholder="e.g. Vehicle capacity full, outside active route..."
                                  className="w-full px-3 py-2 rounded-xl border border-rose-300 bg-white text-xs"
                                />
                                <div className="flex items-center gap-2">
                                  <button
                                    type="button"
                                    disabled={busyId === activeSelectedComplaint.id}
                                    onClick={() => handleComplaintAction(activeSelectedComplaint.id, 'reject')}
                                    className="px-4 py-2 rounded-xl bg-rose-600 hover:bg-rose-700 text-white font-bold cursor-pointer disabled:opacity-50"
                                  >
                                    Confirm Decline
                                  </button>
                                  <button
                                    type="button"
                                    onClick={() => setRejectDraftOpenId(null)}
                                    className="px-3 py-2 rounded-xl border border-slate-200 bg-white text-slate-700 font-bold cursor-pointer"
                                  >
                                    Cancel
                                  </button>
                                </div>
                              </div>
                            )}

                          {/* Inline Report Field Issue Form */}
                          {issueDraftOpenId === activeSelectedComplaint.id &&
                            ['Assigned', 'Accepted', 'In Progress'].includes(activeSelectedComplaint.status) && (
                              <div className="p-4 rounded-2xl bg-orange-50 border border-orange-200 space-y-3">
                                <label className="font-bold text-orange-900 block">
                                  Describe Field Issue (Required — Notifies Admin &amp; Citizen)
                                </label>
                                <input
                                  type="text"
                                  value={issueReasons[activeSelectedComplaint.id] || ''}
                                  onChange={(e) =>
                                    setIssueReasons((prev) => ({
                                      ...prev,
                                      [activeSelectedComplaint.id]: e.target.value,
                                    }))
                                  }
                                  placeholder="e.g. Road blocked for construction, locked gate, hazardous waste..."
                                  className="w-full px-3 py-2 rounded-xl border border-orange-300 bg-white text-xs"
                                />
                                <div className="flex items-center gap-2">
                                  <button
                                    type="button"
                                    disabled={busyId === activeSelectedComplaint.id}
                                    onClick={() => handleComplaintAction(activeSelectedComplaint.id, 'report_issue')}
                                    className="px-4 py-2 rounded-xl bg-orange-600 hover:bg-orange-700 text-white font-bold cursor-pointer disabled:opacity-50"
                                  >
                                    Submit Field Issue
                                  </button>
                                  <button
                                    type="button"
                                    onClick={() => setIssueDraftOpenId(null)}
                                    className="px-3 py-2 rounded-xl border border-slate-200 bg-white text-slate-700 font-bold cursor-pointer"
                                  >
                                    Cancel
                                  </button>
                                </div>
                              </div>
                            )}

                          {/* Live Field Progress Note Bar */}
                          {['Accepted', 'In Progress'].includes(activeSelectedComplaint.status) && (
                            <div className="p-3.5 rounded-2xl bg-blue-50/60 border border-blue-200 space-y-2">
                              <label className="font-bold text-slate-800 block">
                                Post Live Progress Update (Visible to Citizen &amp; Admin)
                              </label>
                              <div className="flex flex-col sm:flex-row gap-2">
                                <input
                                  type="text"
                                  value={progressNotes[activeSelectedComplaint.id] || ''}
                                  onChange={(e) =>
                                    setProgressNotes((prev) => ({
                                      ...prev,
                                      [activeSelectedComplaint.id]: e.target.value,
                                    }))
                                  }
                                  placeholder="e.g. Truck arrived on site, clearing wet waste first..."
                                  className="flex-1 px-3 py-2 rounded-xl border border-blue-200 bg-white text-xs"
                                />
                                <button
                                  type="button"
                                  disabled={busyId === activeSelectedComplaint.id}
                                  onClick={() => handleComplaintAction(activeSelectedComplaint.id, 'progress_update')}
                                  className="px-4 py-2 rounded-xl bg-blue-600 hover:bg-blue-700 text-white font-bold inline-flex items-center justify-center gap-1.5 cursor-pointer disabled:opacity-50 shrink-0"
                                >
                                  <Send className="w-3.5 h-3.5" />
                                  <span>Send Progress Note</span>
                                </button>
                              </div>
                            </div>
                          )}

                          {/* Completion Evidence Upload (After-Cleaning Photo Required, Before Optional) */}
                          {['Accepted', 'In Progress', 'Reported Issue'].includes(activeSelectedComplaint.status) && (
                            <div className="p-4 rounded-2xl bg-slate-50 border border-slate-200 space-y-4">
                              <div className="font-bold text-slate-900 flex items-center gap-1.5">
                                <Camera className="w-4 h-4 text-emerald-600" />
                                <span>Completion Evidence Upload (After-Cleaning Photo Required)</span>
                              </div>
                              <div className="grid grid-cols-1 sm:grid-cols-2 gap-3">
                                <div className="p-3 rounded-xl bg-white border border-slate-200 space-y-2">
                                  <label className="font-bold text-slate-800 block">
                                    1. Before-Collection Photo (Optional)
                                  </label>
                                  <input
                                    type="file"
                                    accept="image/*"
                                    onChange={async (e) => {
                                      const f = e.target.files?.[0];
                                      if (f) {
                                        const url = await compressPhoto(f);
                                        setComplaintBeforePhotos((prev) => ({
                                          ...prev,
                                          [activeSelectedComplaint.id]: url,
                                        }));
                                      }
                                    }}
                                  />
                                  {complaintBeforePhotos[activeSelectedComplaint.id] && (
                                    <img
                                      src={complaintBeforePhotos[activeSelectedComplaint.id]}
                                      alt="Before complaint cleanup"
                                      className="w-full h-28 object-cover rounded-lg border border-slate-200"
                                    />
                                  )}
                                </div>

                                <div className="p-3 rounded-xl bg-white border border-slate-200 space-y-2">
                                  <label className="font-bold text-slate-800 block">
                                    2. After-Cleaning Proof Photo (Required) *
                                  </label>
                                  <input
                                    type="file"
                                    accept="image/*"
                                    onChange={async (e) => {
                                      const f = e.target.files?.[0];
                                      if (f) {
                                        const url = await compressPhoto(f);
                                        setComplaintAfterPhotos((prev) => ({
                                          ...prev,
                                          [activeSelectedComplaint.id]: url,
                                        }));
                                      }
                                    }}
                                  />
                                  {complaintAfterPhotos[activeSelectedComplaint.id] && (
                                    <img
                                      src={complaintAfterPhotos[activeSelectedComplaint.id]}
                                      alt="After complaint cleanup"
                                      className="w-full h-28 object-cover rounded-lg border border-slate-200"
                                    />
                                  )}
                                </div>
                              </div>

                              <div>
                                <label className="font-bold text-slate-800 block mb-1">
                                  Completion Notes
                                </label>
                                <input
                                  type="text"
                                  placeholder="Area swept clean, waste loaded for MRF transport..."
                                  value={completionNotes[activeSelectedComplaint.id] || ''}
                                  onChange={(e) =>
                                    setCompletionNotes((prev) => ({
                                      ...prev,
                                      [activeSelectedComplaint.id]: e.target.value,
                                    }))
                                  }
                                  className="w-full px-3 py-2 rounded-xl border border-slate-300 bg-white"
                                />
                              </div>

                              <button
                                type="button"
                                disabled={busyId === activeSelectedComplaint.id}
                                onClick={() => handleComplaintAction(activeSelectedComplaint.id, 'complete')}
                                className="px-5 py-2.5 rounded-xl bg-emerald-600 hover:bg-emerald-700 text-white font-bold inline-flex items-center gap-2 cursor-pointer disabled:opacity-50"
                              >
                                <CheckCircle2 className="w-4 h-4" />
                                <span>Mark Collection Completed</span>
                              </button>
                            </div>
                          )}
                        </div>
                      )}

                      {/* Completed Proof Display */}
                      {activeSelectedComplaint.status === 'Completed' && (
                        <div className="p-4 rounded-2xl bg-emerald-50 border border-emerald-200 space-y-3">
                          <div className="font-bold text-emerald-900">
                            Verified Collection Complete
                          </div>
                          {activeSelectedComplaint.completion_notes && (
                            <p className="text-emerald-800">{activeSelectedComplaint.completion_notes}</p>
                          )}
                          <div className="grid grid-cols-2 gap-3">
                            {activeSelectedComplaint.before_photo_url && (
                              <div className="space-y-1">
                                <span className="text-[10px] font-bold uppercase text-emerald-700">Before</span>
                                <img
                                  src={activeSelectedComplaint.before_photo_url}
                                  alt="Before"
                                  className="w-full h-28 object-cover rounded-xl border border-emerald-200 bg-white"
                                />
                              </div>
                            )}
                            {activeSelectedComplaint.completion_photo_url && (
                              <div className="space-y-1">
                                <span className="text-[10px] font-bold uppercase text-emerald-700">After</span>
                                <img
                                  src={activeSelectedComplaint.completion_photo_url}
                                  alt="After"
                                  className="w-full h-28 object-cover rounded-xl border border-emerald-200 bg-white"
                                />
                              </div>
                            )}
                          </div>
                        </div>
                      )}

                      {/* Complaint Status History Timeline */}
                      {activeSelectedComplaint.status_history &&
                        activeSelectedComplaint.status_history.length > 0 && (
                          <div className="pt-2 border-t border-slate-100 space-y-2.5">
                            <h4 className="font-bold text-slate-900 flex items-center gap-1.5">
                              <Clock className="w-3.5 h-3.5 text-slate-500" />
                              <span>Status History</span>
                            </h4>
                            <div className="space-y-2">
                              {activeSelectedComplaint.status_history.map((h) => (
                                <div
                                  key={h.id}
                                  className="flex items-start justify-between gap-3 p-2.5 rounded-xl bg-slate-50 border border-slate-200"
                                >
                                  <div className="space-y-0.5">
                                    <div className="font-bold text-slate-900">
                                      {h.previous_status ? `${h.previous_status} → ${h.new_status}` : h.new_status}
                                    </div>
                                    <div className="text-slate-600">
                                      {h.changed_by_name || h.changed_by_role} ({h.changed_by_role})
                                      {h.notes ? ` · ${h.notes}` : ''}
                                    </div>
                                  </div>
                                  <span className="font-mono text-[10px] text-slate-500 whitespace-nowrap">
                                    {new Date(h.created_at).toLocaleString()}
                                  </span>
                                </div>
                              ))}
                            </div>
                          </div>
                        )}
                    </div>
                  )}
                </div>
              )}
            </div>
          )}

          {/* SECTION 3: COLLECTOR NOTIFICATION CENTER */}
          {activeSection === 'notifications' && (
            <div className="bg-white rounded-3xl border border-slate-200 p-6 space-y-5">
              <div className="flex flex-col sm:flex-row sm:items-center justify-between gap-3 border-b border-slate-100 pb-4">
                <div>
                  <h2 className="text-lg font-bold text-slate-900 flex items-center gap-2">
                    <Bell className="w-5 h-5 text-emerald-600" />
                    <span>Collector Notification Center</span>
                  </h2>
                  <p className="text-xs text-slate-500 mt-0.5">
                    {unreadNotifs.length} unread · {readNotifs.length} read · {notifications.length} total alerts
                  </p>
                </div>

                {unreadNotifs.length > 0 && (
                  <button
                    type="button"
                    onClick={handleMarkAllRead}
                    className="px-4 py-2 rounded-xl bg-emerald-600 hover:bg-emerald-700 text-white text-xs font-bold inline-flex items-center gap-1.5 cursor-pointer self-start"
                  >
                    <CheckCheck className="w-4 h-4" />
                    <span>Mark All as Read</span>
                  </button>
                )}
              </div>

              <div className="flex flex-wrap gap-1.5">
                {[
                  { id: 'all' as const, label: `All (${notifications.length})` },
                  { id: 'unread' as const, label: `Unread (${unreadNotifs.length})` },
                  { id: 'read' as const, label: `Read (${readNotifs.length})` },
                  { id: 'assignments' as const, label: 'Task Assignments' },
                ].map((tab) => (
                  <button
                    key={tab.id}
                    type="button"
                    onClick={() => setNotifFilter(tab.id)}
                    className={`px-3 py-1.5 rounded-xl text-xs font-bold cursor-pointer ${
                      notifFilter === tab.id
                        ? 'bg-slate-900 text-white'
                        : 'bg-slate-100 text-slate-700 hover:bg-slate-200'
                    }`}
                  >
                    {tab.label}
                  </button>
                ))}
              </div>

              {filteredNotifs.length === 0 ? (
                <div className="p-10 rounded-2xl border border-dashed border-slate-200 text-center text-xs text-slate-500">
                  No notifications match this filter.
                </div>
              ) : (
                <div className="divide-y divide-slate-100">
                  {filteredNotifs.map((n) => (
                    <div
                      key={n.id}
                      className={`py-4 px-4 rounded-2xl flex flex-col md:flex-row md:items-center justify-between gap-4 ${
                        !n.is_read ? 'bg-blue-50/40' : 'bg-white'
                      }`}
                    >
                      <div className="flex items-start gap-3 min-w-0">
                        {n.complaint_photo_url && (
                          <img
                            src={n.complaint_photo_url}
                            alt="Complaint"
                            className="w-14 h-14 rounded-xl object-cover border border-slate-200 shrink-0"
                          />
                        )}
                        <div className="space-y-1 min-w-0 text-xs">
                          <div className="flex items-center gap-2 flex-wrap">
                            <span className="font-bold text-slate-900">{n.title}</span>
                            {!n.is_read ? (
                              <span className="px-2 py-0.5 rounded bg-blue-600 text-white text-[10px] font-bold">
                                UNREAD
                              </span>
                            ) : (
                              <span className="px-2 py-0.5 rounded bg-slate-100 text-slate-600 text-[10px] font-bold">
                                READ
                              </span>
                            )}
                          </div>
                          <p className="text-slate-600 leading-relaxed">{n.message}</p>
                          <div className="flex flex-wrap items-center gap-3 text-[11px] font-mono text-slate-500">
                            {n.complaint_id && <span>Complaint: {n.complaint_id}</span>}
                            {n.bin_id && <span>Bin: {n.bin_id}</span>}
                            {(n.complaint_waste_category || n.waste_category) && (
                              <span>Category: {n.complaint_waste_category || n.waste_category}</span>
                            )}
                            <span>{new Date(n.created_at).toLocaleString()}</span>
                          </div>
                        </div>
                      </div>

                      <div className="flex items-center gap-2 shrink-0">
                        {!n.is_read && (
                          <button
                            type="button"
                            onClick={() => handleMarkNotificationRead(n.id)}
                            className="px-3 py-1.5 rounded-lg border border-slate-200 bg-white hover:bg-slate-50 text-xs font-bold text-slate-700 cursor-pointer"
                          >
                            Mark Read
                          </button>
                        )}
                        {(n.complaint_id || n.bin_id) && (
                          <button
                            type="button"
                            onClick={() => handleOpenNotificationComplaint(n)}
                            className="px-3.5 py-1.5 rounded-lg bg-slate-900 hover:bg-slate-800 text-white text-xs font-bold inline-flex items-center gap-1 cursor-pointer"
                          >
                            <span>{n.complaint_id ? 'Open Complaint' : 'Open Bin Task'}</span>
                            <ExternalLink className="w-3.5 h-3.5" />
                          </button>
                        )}
                      </div>
                    </div>
                  ))}
                </div>
              )}
            </div>
          )}

          {/* SECTION 4: SMART BIN TASKS (PRESERVED FULL FLOW) */}
          {activeSection === 'bins' && (
            <section className="space-y-4">
              <div className="flex items-center justify-between border-b border-slate-200 pb-3">
                <h2 className="text-lg font-bold text-slate-900 flex items-center gap-2">
                  <Trash2 className="w-5 h-5 text-emerald-600" />
                  <span>{t('collectorActiveTasks')}</span>
                </h2>
                <span className="text-xs font-mono text-slate-500">{activeBinAssignments.length} assigned</span>
              </div>

              {activeBinAssignments.length === 0 ? (
                <div className="bg-white rounded-3xl border border-dashed border-slate-200 p-10 text-center text-xs text-slate-500">
                  {t('collectorNoTasks')}
                </div>
              ) : (
                <div className="space-y-5">
                  {activeBinAssignments.map((task) => {
                    const isBusy = busyId === task.id;
                    return (
                      <div
                        key={task.id}
                        className="bg-white rounded-3xl border border-slate-200 p-6 shadow-xs space-y-5"
                      >
                        <div className="flex flex-col md:flex-row md:items-center justify-between gap-3 border-b border-slate-100 pb-4">
                          <div className="space-y-1">
                            <div className="flex items-center gap-2 flex-wrap">
                              <span className="font-mono text-xs font-black text-slate-900">{task.id}</span>
                              <span
                                className={`px-2 py-0.5 rounded text-[11px] font-bold border ${
                                  task.priority === 'Critical'
                                    ? 'bg-rose-50 text-rose-800 border-rose-200'
                                    : 'bg-amber-50 text-amber-800 border-amber-200'
                                }`}
                              >
                                {task.priority}
                              </span>
                              <span className="px-2 py-0.5 rounded bg-slate-100 text-slate-800 text-[11px] font-mono font-bold">
                                {task.status}
                              </span>
                            </div>
                            <h3 className="text-base font-bold text-slate-900">
                              {task.bin_id} — {task.bin_name} ({task.waste_category})
                            </h3>
                            <p className="text-xs text-slate-600 flex items-center gap-1.5">
                              <MapPin className="w-3.5 h-3.5 text-emerald-600" />
                              <span>{task.location} · {task.zone}</span>
                            </p>
                            {task.notes && <p className="text-xs text-slate-500">Dispatch note: {task.notes}</p>}
                          </div>

                          <div className="text-right">
                            <div className="text-2xl font-black font-mono tabular-nums text-slate-900">
                              {task.current_capacity ?? 0}%
                            </div>
                            <span
                              className={`text-[11px] font-bold block ${
                                (task.current_capacity ?? 0) >= 100
                                  ? 'text-rose-700'
                                  : (task.current_capacity ?? 0) >= 80
                                    ? 'text-amber-700'
                                    : 'text-emerald-700'
                              }`}
                            >
                              {(task.current_capacity ?? 0) >= 100
                                ? 'Full — Collection Required'
                                : (task.current_capacity ?? 0) >= 80
                                  ? 'Almost Full'
                                  : 'Normal'}
                            </span>
                          </div>
                        </div>

                        {task.latitude && task.longitude && (
                          <LocationMapPreview
                            latitude={task.latitude}
                            longitude={task.longitude}
                            locationText={task.location || task.bin_id}
                            compact
                          />
                        )}

                        <div className="space-y-4">
                          <div className="flex flex-wrap gap-2.5">
                            {task.status === 'ASSIGNED' && (
                              <button
                                type="button"
                                disabled={isBusy}
                                onClick={() => handleAcceptAssignment(task.id)}
                                className="px-4 py-2 rounded-xl bg-blue-600 hover:bg-blue-700 text-white text-xs font-bold flex items-center gap-1.5 cursor-pointer disabled:opacity-50"
                              >
                                <CheckCircle2 className="w-4 h-4" />
                                <span>{t('collectorAccept')}</span>
                              </button>
                            )}
                            {['ASSIGNED', 'ACCEPTED'].includes(task.status) && (
                              <button
                                type="button"
                                disabled={isBusy}
                                onClick={() => handleStartAssignment(task.id)}
                                className="px-4 py-2 rounded-xl bg-slate-900 hover:bg-slate-800 text-white text-xs font-bold flex items-center gap-1.5 cursor-pointer disabled:opacity-50"
                              >
                                <Play className="w-4 h-4" />
                                <span>{t('collectorStart')}</span>
                              </button>
                            )}
                          </div>

                          <div className="p-4 rounded-2xl border border-slate-200 bg-slate-50/80 space-y-4">
                            <h4 className="text-xs font-bold text-slate-900 uppercase tracking-wider">
                              Verified Collection Submission (Required Before Closing)
                            </h4>

                            <div className="grid grid-cols-1 md:grid-cols-2 gap-4 text-xs">
                              <div className="p-3 rounded-xl bg-white border border-slate-200 space-y-2">
                                <label className="font-bold text-slate-800 block">
                                  1. Before-Collection Photo (Required)
                                </label>
                                <input
                                  type="file"
                                  accept="image/*"
                                  onChange={async (e) => {
                                    const file = e.target.files?.[0];
                                    if (file) {
                                      const url = await compressPhoto(file);
                                      setBeforePhotos((prev) => ({ ...prev, [task.id]: url }));
                                    }
                                  }}
                                  className="text-xs"
                                />
                                {beforePhotos[task.id] && (
                                  <img
                                    src={beforePhotos[task.id]}
                                    alt="Before collection"
                                    className="w-full h-28 object-cover rounded-lg border border-slate-200"
                                  />
                                )}
                              </div>

                              <div className="p-3 rounded-xl bg-white border border-slate-200 space-y-2">
                                <label className="font-bold text-slate-800 block">
                                  2. After-Collection Photo (Required)
                                </label>
                                <input
                                  type="file"
                                  accept="image/*"
                                  onChange={async (e) => {
                                    const file = e.target.files?.[0];
                                    if (file) {
                                      const url = await compressPhoto(file);
                                      setAfterPhotos((prev) => ({ ...prev, [task.id]: url }));
                                    }
                                  }}
                                  className="text-xs"
                                />
                                {afterPhotos[task.id] && (
                                  <img
                                    src={afterPhotos[task.id]}
                                    alt="After collection"
                                    className="w-full h-28 object-cover rounded-lg border border-slate-200"
                                  />
                                )}
                              </div>
                            </div>

                            <div className="grid grid-cols-1 md:grid-cols-2 gap-4 text-xs">
                              <div>
                                <label className="block font-bold text-slate-800 mb-1">
                                  3. Actual Remaining Capacity % (0–100)
                                </label>
                                <input
                                  type="number"
                                  min={0}
                                  max={100}
                                  value={remainingCapacities[task.id] ?? ''}
                                  onChange={(e) =>
                                    setRemainingCapacities((prev) => ({ ...prev, [task.id]: e.target.value }))
                                  }
                                  placeholder="Enter verified remaining fill % (e.g. 5)"
                                  className="w-full px-3 py-2 rounded-xl border border-slate-300 bg-white font-mono font-bold"
                                />
                              </div>

                              <div>
                                <label className="block font-bold text-slate-800 mb-1">
                                  4. Field Remarks
                                </label>
                                <input
                                  type="text"
                                  value={binRemarks[task.id] ?? ''}
                                  onChange={(e) =>
                                    setBinRemarks((prev) => ({ ...prev, [task.id]: e.target.value }))
                                  }
                                  placeholder={t('collectorNotesPh')}
                                  className="w-full px-3 py-2 rounded-xl border border-slate-300 bg-white"
                                />
                              </div>
                            </div>

                            <button
                              type="button"
                              disabled={isBusy}
                              onClick={() => handleCompleteAssignment(task)}
                              className="px-5 py-2.5 rounded-xl bg-emerald-600 hover:bg-emerald-700 text-white text-xs font-bold flex items-center gap-2 cursor-pointer disabled:opacity-50"
                            >
                              <CheckCircle2 className="w-4 h-4" />
                              <span>{t('collectorComplete')}</span>
                            </button>
                          </div>
                        </div>
                      </div>
                    );
                  })}
                </div>
              )}
            </section>
          )}

          {/* SECTION 5: UNIFIED COLLECTION HISTORY */}
          {activeSection === 'history' && (
            <div className="space-y-6">
              <div className="bg-white rounded-3xl border border-slate-200 p-6 space-y-4">
                <h2 className="text-base font-bold text-slate-900 flex items-center gap-2">
                  <CheckCircle2 className="w-4 h-4 text-emerald-600" />
                  <span>Completed Citizen Complaints ({completedComplaints.length})</span>
                </h2>
                {completedComplaints.length === 0 ? (
                  <p className="text-xs text-slate-500 py-4">No completed citizen complaints recorded yet.</p>
                ) : (
                  <div className="grid grid-cols-1 md:grid-cols-2 gap-4">
                    {completedComplaints.map((c) => (
                      <div key={c.id} className="p-4 rounded-2xl border border-slate-200 bg-slate-50/70 space-y-2.5 text-xs">
                        <div className="flex items-center justify-between gap-2">
                          <span className="font-mono font-bold text-slate-900">{c.id}</span>
                          <span className="font-mono text-[11px] text-emerald-700 font-bold">
                            {c.completed_at ? new Date(c.completed_at).toLocaleString() : 'Completed'}
                          </span>
                        </div>
                        <div className="font-bold text-slate-900">{c.title}</div>
                        <div className="text-slate-600">{c.location_text} · {c.waste_category}</div>
                        {c.completion_notes && (
                          <div className="text-slate-700 bg-white rounded-xl border border-slate-200 p-2">
                            {c.completion_notes}
                          </div>
                        )}
                        <div className="flex items-center gap-3">
                          {c.before_photo_url && (
                            <img src={c.before_photo_url} alt="Before" className="w-20 h-14 rounded object-cover border border-slate-200" />
                          )}
                          {c.completion_photo_url && (
                            <img src={c.completion_photo_url} alt="After" className="w-20 h-14 rounded object-cover border border-slate-200" />
                          )}
                        </div>
                      </div>
                    ))}
                  </div>
                )}
              </div>

              <div className="bg-white rounded-3xl border border-slate-200 p-6 space-y-4">
                <h2 className="text-base font-bold text-slate-900 flex items-center gap-2">
                  <Clock className="w-4 h-4 text-emerald-600" />
                  <span>{t('collectorHistory')} ({completedBinAssignments.length})</span>
                </h2>
                {completedBinAssignments.length === 0 ? (
                  <p className="text-xs text-slate-500 py-4">{t('collectorNoHistory')}</p>
                ) : (
                  <div className="space-y-3">
                    {completedBinAssignments.map((item) => (
                      <div key={item.id} className="p-4 rounded-2xl border border-slate-200 bg-slate-50/70 space-y-2 text-xs">
                        <div className="flex items-center justify-between">
                          <span className="font-mono font-bold text-slate-900">
                            {item.bin_id} · {item.location}
                          </span>
                          <span className="font-mono font-bold text-emerald-700">
                            Remaining: {item.actual_remaining_capacity ?? 0}%
                          </span>
                        </div>
                        <p className="text-slate-600">{item.history_remarks || 'Verified collection complete'}</p>
                        <div className="flex items-center gap-3">
                          {item.before_photo_url && (
                            <img src={item.before_photo_url} alt="Before" className="w-16 h-12 rounded object-cover border border-slate-200" />
                          )}
                          {item.after_photo_url && (
                            <img src={item.after_photo_url} alt="After" className="w-16 h-12 rounded object-cover border border-slate-200" />
                          )}
                          <span className="text-[11px] font-mono text-slate-500 ml-auto">
                            {item.completed_at ? new Date(item.completed_at).toLocaleString() : ''}
                          </span>
                        </div>
                      </div>
                    ))}
                  </div>
                )}
              </div>
            </div>
          )}
        </div>
      </div>
    </div>
  );
};
