import React, { useState, useEffect, useCallback } from 'react';
import {
  Page,
  WasteComplaint,
  CollectionLocation,
  RegisteredBin,
  CollectionAssignment,
  CollectionHistoryRecord,
  OperationalNotification,
  AuditLogEntry,
  UserRole,
  ApprovalStatus,
  WasteCategory,
  BinOperationalStatus,
  MonitoringMethod,
  AssignmentPriority,
  ComplaintPriority,
  AdminComplaintMonitoringStats,
  CollectorApplication,
  CollectorApplicationSummary,
} from '../types';
import { useAuth } from '../contexts/AuthContext';
import { useTranslation } from '../contexts/LanguageContext';
import { AdminMonthlyReportPanel } from './AdminMonthlyReportPanel';
import {
  Shield,
  Users,
  MapPin,
  Trash2,
  ClipboardList,
  BarChart3,
  Lock,
  RefreshCw,
  CheckCircle2,
  AlertCircle,
  Plus,
  Bell,
  Truck,
  FileText,
  Wifi,
  WifiOff,
  Edit3,
  X,
  Camera,
  Check,
  Activity,
  ChevronDown,
  ChevronUp,
  UserPlus,
  Mail,
  Clock,
  XCircle,
} from 'lucide-react';

interface AdminDashboardProps {
  onNavigate: (page: Page) => void;
  focusedComplaintId?: string | null;
  onClearFocusedComplaint?: () => void;
}

interface AdminUserRow {
  id: string;
  phone_number: string;
  email?: string | null;
  full_name: string;
  role: UserRole;
  assigned_zone: string;
  is_available: number;
  is_active: number;
  approval_status?: ApprovalStatus;
  language_pref: string;
  created_at: number;
}

interface AdminOverviewKpis {
  totalBins: number;
  activeBins: number;
  binsRequiringCollection: number;
  fullBins: number;
  almostFullBins: number;
  activeAssignments: number;
  completedCollections: number;
  offlineSensors: number;
  unreadCriticalAlerts: number;
}

const WASTE_CATEGORIES: WasteCategory[] = [
  'Plastic',
  'Paper',
  'Metal',
  'Glass',
  'Organic/Wet Waste',
  'Other',
];

const CAPACITY_SOURCE_LABELS: Record<string, { label: string; style: string }> = {
  sensor: {
    label: 'IoT Sensor Verified',
    style: 'bg-emerald-50 text-emerald-800 border-emerald-200',
  },
  manual: {
    label: 'Manual Verified',
    style: 'bg-sky-50 text-sky-800 border-sky-200',
  },
  estimated: {
    label: 'AI Optical Estimate',
    style: 'bg-amber-50 text-amber-800 border-amber-200',
  },
  unmeasured: {
    label: 'Awaiting First Reading',
    style: 'bg-slate-100 text-slate-600 border-slate-200',
  },
};

export const AdminDashboard: React.FC<AdminDashboardProps> = ({
  onNavigate,
  focusedComplaintId,
  onClearFocusedComplaint,
}) => {
  const { user, isLoading, realtimeTick, authFetch, refreshNotifCount } = useAuth();
  const { t } = useTranslation();

  const [activeTab, setActiveTab] = useState<
    'overview' | 'bins' | 'assignments' | 'users' | 'complaints' | 'reports'
  >('overview');

  const [kpis, setKpis] = useState<AdminOverviewKpis>({
    totalBins: 0,
    activeBins: 0,
    binsRequiringCollection: 0,
    fullBins: 0,
    almostFullBins: 0,
    activeAssignments: 0,
    completedCollections: 0,
    offlineSensors: 0,
    unreadCriticalAlerts: 0,
  });
  const [users, setUsers] = useState<AdminUserRow[]>([]);
  const [collectorApplications, setCollectorApplications] = useState<CollectorApplication[]>([]);
  const [collectorAppSummary, setCollectorAppSummary] = useState<CollectorApplicationSummary>({
    total: 0,
    pending: 0,
    approved: 0,
    rejected: 0,
  });
  const [applicationFilter, setApplicationFilter] = useState<'all' | 'pending' | 'approved' | 'rejected'>('all');
  const [applicationsLoading, setApplicationsLoading] = useState<boolean>(false);
  const [applicationsError, setApplicationsError] = useState<string | null>(null);
  const [busyApplicationId, setBusyApplicationId] = useState<string | null>(null);
  const [rejectingAppId, setRejectingAppId] = useState<string | null>(null);
  const [rejectReasons, setRejectReasons] = useState<Record<string, string>>({});
  const [bins, setBins] = useState<RegisteredBin[]>([]);
  const [assignments, setAssignments] = useState<CollectionAssignment[]>([]);
  const [collectionHistory, setCollectionHistory] = useState<CollectionHistoryRecord[]>([]);
  const [notifications, setNotifications] = useState<OperationalNotification[]>([]);
  const [auditLogs, setAuditLogs] = useState<AuditLogEntry[]>([]);
  const [complaints, setComplaints] = useState<WasteComplaint[]>([]);
  const [complaintStats, setComplaintStats] = useState<AdminComplaintMonitoringStats>({
    total: 0,
    newSubmitted: 0,
    pendingUnassigned: 0,
    assigned: 0,
    accepted: 0,
    inProgress: 0,
    completed: 0,
    reportedIssue: 0,
    cancelled: 0,
    overdue: 0,
    availableCollectors: 0,
    busyCollectors: 0,
  });
  const [locations, setLocations] = useState<CollectionLocation[]>([]);

  const [overviewLoading, setOverviewLoading] = useState<boolean>(false);
  const [overviewError, setOverviewError] = useState<string | null>(null);
  const [feedback, setFeedback] = useState<{ type: 'success' | 'error'; text: string } | null>(null);

  // Register Bin Form State
  const [showAddBin, setShowAddBin] = useState(false);
  const [newBinId, setNewBinId] = useState('');
  const [newBinName, setNewBinName] = useState('');
  const [newBinCat, setNewBinCat] = useState<WasteCategory>('Plastic');
  const [newBinLocation, setNewBinLocation] = useState('');
  const [newBinZone, setNewBinZone] = useState('');
  const [newBinWard, setNewBinWard] = useState('');
  const [newBinMonitoringMethod, setNewBinMonitoringMethod] = useState<MonitoringMethod>('manual');
  const [newBinLat, setNewBinLat] = useState('');
  const [newBinLng, setNewBinLng] = useState('');
  const [newBinSensorId, setNewBinSensorId] = useState('');
  const [newBinStatus, setNewBinStatus] = useState<BinOperationalStatus>('active');
  const [newBinWorkerId, setNewBinWorkerId] = useState('');
  const [isSubmittingBin, setIsSubmittingBin] = useState(false);

  // Edit Bin Inline State
  const [editingBinId, setEditingBinId] = useState<string | null>(null);
  const [editBinName, setEditBinName] = useState('');
  const [editBinCat, setEditBinCat] = useState<WasteCategory>('Plastic');
  const [editBinLocation, setEditBinLocation] = useState('');
  const [editBinZone, setEditBinZone] = useState('');
  const [editBinWard, setEditBinWard] = useState('');
  const [editBinMonitoringMethod, setEditBinMonitoringMethod] = useState<MonitoringMethod>('manual');
  const [editBinSensorId, setEditBinSensorId] = useState('');
  const [editBinStatus, setEditBinStatus] = useState<BinOperationalStatus>('active');

  // Inline Delete Confirmation State (never window.confirm)
  const [confirmDeleteBinId, setConfirmDeleteBinId] = useState<string | null>(null);

  // Dispatch Worker State per bin
  const [dispatchBinId, setDispatchBinId] = useState<string | null>(null);
  const [dispatchWorkerId, setDispatchWorkerId] = useState('');
  const [dispatchPriority, setDispatchPriority] = useState<AssignmentPriority>('High');
  const [dispatchNotes, setDispatchNotes] = useState('');

  // Assignment Status Filter
  const [assignmentFilter, setAssignmentFilter] = useState<string>('ALL');

  // Zone Editing per user
  const [zoneDrafts, setZoneDrafts] = useState<Record<string, string>>({});

  // Collection Location Add Form
  const [newLocName, setNewLocName] = useState('');
  const [newLocZone, setNewLocZone] = useState('');
  const [newLocLat, setNewLocLat] = useState('');
  const [newLocLng, setNewLocLng] = useState('');
  const [newLocBinCount, setNewLocBinCount] = useState('1');

  // Create Collector Form State
  const [showAddCollector, setShowAddCollector] = useState(false);
  const [newColName, setNewColName] = useState('');
  const [newColPhone, setNewColPhone] = useState('');
  const [newColZone, setNewColZone] = useState('Zone A');
  const [newColEmail, setNewColEmail] = useState('');
  const [newColPassword, setNewColPassword] = useState('');
  const [isCreatingCollector, setIsCreatingCollector] = useState(false);

  // Complaint history drawer, status filter, priority draft & inline cancel state
  const [expandedComplaintId, setExpandedComplaintId] = useState<string | null>(null);
  const [complaintStatusFilter, setComplaintStatusFilter] = useState<string>('ALL');
  const [complaintPriorityDrafts, setComplaintPriorityDrafts] = useState<Record<string, ComplaintPriority>>({});
  const [cancelDraftId, setCancelDraftId] = useState<string | null>(null);
  const [cancelReasons, setCancelReasons] = useState<Record<string, string>>({});

  const loadCollectorApplications = useCallback(async () => {
    if (!user || user.role !== 'admin') return;
    setApplicationsLoading(true);
    try {
      const res = await authFetch('/api/admin/collector-applications');
      const data = await res.json().catch(() => ({}));
      if (!res.ok) {
        setApplicationsError(
          data.error || `Failed to fetch collector applications (HTTP ${res.status}).`
        );
        return;
      }
      const apps: CollectorApplication[] = data.applications || [];
      setCollectorApplications(apps);
      setCollectorAppSummary(
        data.summary || {
          total: apps.length,
          pending: apps.filter((a) => a.status === 'pending').length,
          approved: apps.filter((a) => a.status === 'approved').length,
          rejected: apps.filter((a) => a.status === 'rejected').length,
        }
      );
      setApplicationsError(null);
    } catch {
      setApplicationsError('Network error while loading collector applications.');
    } finally {
      setApplicationsLoading(false);
    }
  }, [user, authFetch]);

  const loadOverview = useCallback(async () => {
    if (!user || user.role !== 'admin') return;
    setOverviewLoading(true);
    try {
      const res = await authFetch('/api/admin/overview');
      const data = await res.json().catch(() => ({}));
      if (!res.ok) {
        setOverviewError(
          data.error || `Failed to load administrator overview (HTTP ${res.status}).`
        );
        return;
      }
      setOverviewError(null);
      setKpis(
        data.kpis || {
          totalBins: 0,
          activeBins: 0,
          binsRequiringCollection: 0,
          fullBins: 0,
          almostFullBins: 0,
          activeAssignments: 0,
          completedCollections: 0,
          offlineSensors: 0,
          unreadCriticalAlerts: 0,
        }
      );
      setComplaintStats(
        data.complaintStats || {
          total: 0,
          newSubmitted: 0,
          pendingUnassigned: 0,
          assigned: 0,
          accepted: 0,
          inProgress: 0,
          completed: 0,
          reportedIssue: 0,
          cancelled: 0,
          overdue: 0,
          availableCollectors: 0,
          busyCollectors: 0,
        }
      );
      setUsers(data.users || []);
      const apps: CollectorApplication[] = data.collectorApplications || [];
      setCollectorApplications(apps);
      setCollectorAppSummary(
        data.collectorApplicationSummary || {
          total: apps.length,
          pending: apps.filter((a) => a.status === 'pending').length,
          approved: apps.filter((a) => a.status === 'approved').length,
          rejected: apps.filter((a) => a.status === 'rejected').length,
        }
      );
      setApplicationsError(null);
      setBins(data.bins || []);
      setAssignments(data.assignments || []);
      setCollectionHistory(data.collectionHistory || []);
      setNotifications(data.notifications || []);
      setAuditLogs(data.auditLogs || []);
      setComplaints(data.complaints || []);
      setLocations(data.locations || []);
    } catch {
      setOverviewError('Network error while loading administrator dashboard data.');
    } finally {
      setOverviewLoading(false);
    }
  }, [user, authFetch]);

  useEffect(() => {
    loadOverview();
  }, [loadOverview, realtimeTick]);

  useEffect(() => {
    if (activeTab === 'users') {
      loadCollectorApplications();
    }
  }, [activeTab, loadCollectorApplications, realtimeTick]);

  useEffect(() => {
    if (!user || user.role !== 'admin' || activeTab !== 'users') return;
    const interval = setInterval(() => {
      loadCollectorApplications();
    }, 15000);
    return () => clearInterval(interval);
  }, [user, activeTab, loadCollectorApplications]);

  useEffect(() => {
    if (focusedComplaintId) {
      setActiveTab('complaints');
      setExpandedComplaintId(focusedComplaintId);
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
          <h2 className="text-xl font-bold text-slate-900">{t('adminTitle')}</h2>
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

  if (user.role !== 'admin') {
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

  const activeWorkers = users.filter(
    (u) => u.role === 'collector' && u.is_active === 1 && (u.approval_status || 'approved') === 'approved'
  );
  const allCollectors = users.filter((u) => u.role === 'collector');
  const filteredCollectorApplications = collectorApplications.filter((app) =>
    applicationFilter === 'all' ? true : app.status === applicationFilter
  );

  const handleRegisterBin = async (e: React.FormEvent) => {
    e.preventDefault();
    setFeedback(null);
    setIsSubmittingBin(true);
    try {
      const latNum = newBinLat.trim() ? Number(newBinLat) : null;
      const lngNum = newBinLng.trim() ? Number(newBinLng) : null;

      const res = await authFetch('/api/admin/bins', {
        method: 'POST',
        headers: { 'Content-Type': 'application/json' },
        body: JSON.stringify({
          binId: newBinId.trim().toUpperCase(),
          binName: newBinName.trim(),
          wasteCategory: newBinCat,
          location: newBinLocation.trim(),
          zone: newBinZone.trim() || newBinWard.trim() || 'General',
          ward: newBinWard.trim() || newBinZone.trim() || 'General',
          monitoringMethod: newBinMonitoringMethod,
          latitude: latNum !== null && Number.isFinite(latNum) ? latNum : null,
          longitude: lngNum !== null && Number.isFinite(lngNum) ? lngNum : null,
          sensorId: newBinSensorId.trim() || null,
          operationalStatus: newBinStatus,
          assignedWorkerId: newBinWorkerId || null,
        }),
      });
      const data = await res.json().catch(() => ({}));
      if (!res.ok) {
        setFeedback({ type: 'error', text: data.error || 'Failed to register bin.' });
      } else {
        setFeedback({
          type: 'success',
          text: `Bin ${data.bin?.bin_id || newBinId.toUpperCase()} registered successfully.`,
        });
        setNewBinId('');
        setNewBinName('');
        setNewBinLocation('');
        setNewBinZone('');
        setNewBinWard('');
        setNewBinMonitoringMethod('manual');
        setNewBinLat('');
        setNewBinLng('');
        setNewBinSensorId('');
        setNewBinWorkerId('');
        setShowAddBin(false);
        await loadOverview();
      }
    } finally {
      setIsSubmittingBin(false);
    }
  };

  const startEditBin = (b: RegisteredBin) => {
    setEditingBinId(b.bin_id);
    setEditBinName(b.bin_name);
    setEditBinCat(b.waste_category);
    setEditBinLocation(b.location);
    setEditBinZone(b.zone);
    setEditBinWard(b.ward || b.zone || 'General');
    setEditBinMonitoringMethod(b.monitoring_method || (b.sensor_id ? 'iot' : 'manual'));
    setEditBinSensorId(b.sensor_id || '');
    setEditBinStatus(b.operational_status);
  };

  const handleSaveEditBin = async (binId: string) => {
    setFeedback(null);
    const res = await authFetch(`/api/admin/bins/${encodeURIComponent(binId)}`, {
      method: 'PATCH',
      headers: { 'Content-Type': 'application/json' },
      body: JSON.stringify({
        binName: editBinName.trim(),
        wasteCategory: editBinCat,
        location: editBinLocation.trim(),
        zone: editBinZone.trim() || editBinWard.trim() || 'General',
        ward: editBinWard.trim() || editBinZone.trim() || 'General',
        monitoringMethod: editBinMonitoringMethod,
        sensorId: editBinSensorId.trim() || null,
        operationalStatus: editBinStatus,
      }),
    });
    const data = await res.json().catch(() => ({}));
    if (!res.ok) {
      setFeedback({ type: 'error', text: data.error || 'Failed to update bin.' });
    } else {
      setFeedback({ type: 'success', text: `Bin ${binId} configuration saved.` });
      setEditingBinId(null);
      await loadOverview();
    }
  };

  const handleDeleteBin = async (binId: string) => {
    setFeedback(null);
    const res = await authFetch(`/api/admin/bins/${encodeURIComponent(binId)}`, {
      method: 'DELETE',
    });
    const data = await res.json().catch(() => ({}));
    if (!res.ok) {
      setFeedback({ type: 'error', text: data.error || 'Failed to delete bin.' });
    } else {
      setFeedback({ type: 'success', text: `Bin ${binId} removed from active inventory.` });
      setConfirmDeleteBinId(null);
      await loadOverview();
    }
  };

  const openDispatchForm = (b: RegisteredBin) => {
    setDispatchBinId(b.bin_id);
    setDispatchWorkerId(b.assigned_worker_id || activeWorkers[0]?.id || '');
    setDispatchPriority(
      b.current_capacity >= 100 ? 'Critical' : b.current_capacity >= 80 ? 'High' : 'Medium'
    );
    setDispatchNotes('');
  };

  const handleDispatchWorker = async (e: React.FormEvent) => {
    e.preventDefault();
    if (!dispatchBinId || !dispatchWorkerId) return;
    setFeedback(null);
    const res = await authFetch('/api/admin/assignments', {
      method: 'POST',
      headers: { 'Content-Type': 'application/json' },
      body: JSON.stringify({
        binId: dispatchBinId,
        workerId: dispatchWorkerId,
        priority: dispatchPriority,
        notes: dispatchNotes.trim(),
      }),
    });
    const data = await res.json().catch(() => ({}));
    if (!res.ok) {
      setFeedback({ type: 'error', text: data.error || 'Failed to assign worker.' });
    } else {
      setFeedback({
        type: 'success',
        text: `Assignment ${data.assignmentId} dispatched for bin ${dispatchBinId}.`,
      });
      setDispatchBinId(null);
      setDispatchNotes('');
      await Promise.all([loadOverview(), refreshNotifCount()]);
    }
  };

  const handleCreateCollector = async (e: React.FormEvent) => {
    e.preventDefault();
    setFeedback(null);
    setIsCreatingCollector(true);
    try {
      const res = await authFetch('/api/admin/collectors', {
        method: 'POST',
        headers: { 'Content-Type': 'application/json' },
        body: JSON.stringify({
          fullName: newColName.trim(),
          phoneNumber: newColPhone.trim(),
          email: newColEmail.trim() || undefined,
          assignedZone: newColZone.trim() || 'General',
          password: newColPassword,
          isAvailable: true,
        }),
      });
      const data = await res.json().catch(() => ({}));
      if (!res.ok) {
        setFeedback({ type: 'error', text: data.error || 'Failed to create collector account.' });
        return;
      }
      setFeedback({
        type: 'success',
        text: `Approved collector ${data.collector?.fullName || newColName} created and ready for dispatch.`,
      });
      setNewColName('');
      setNewColPhone('');
      setNewColEmail('');
      setNewColPassword('');
      setShowAddCollector(false);
      await loadOverview();
    } finally {
      setIsCreatingCollector(false);
    }
  };

  const handleApproveApplication = async (applicationId: string) => {
    if (busyApplicationId) return;
    setFeedback(null);
    setBusyApplicationId(applicationId);
    try {
      const res = await authFetch(
        `/api/admin/collector-applications/${encodeURIComponent(applicationId)}/approve`,
        {
          method: 'POST',
          headers: { 'Content-Type': 'application/json' },
          body: JSON.stringify({}),
        }
      );
      const data = await res.json().catch(() => ({}));
      if (!res.ok) {
        setFeedback({ type: 'error', text: data.error || 'Failed to approve collector application.' });
      } else {
        setFeedback({
          type: 'success',
          text: `Approved ${data.application?.applicant_name || 'collector'} (${data.application?.applied_zone || ''}). Account is now active and notified.`,
        });
        setRejectingAppId(null);
        await Promise.all([loadOverview(), loadCollectorApplications(), refreshNotifCount()]);
      }
    } catch {
      setFeedback({ type: 'error', text: 'Network error while approving application.' });
    } finally {
      setBusyApplicationId(null);
    }
  };

  const handleRejectApplication = async (applicationId: string) => {
    if (busyApplicationId) return;
    setFeedback(null);
    setBusyApplicationId(applicationId);
    try {
      const reason = (rejectReasons[applicationId] || '').trim();
      const res = await authFetch(
        `/api/admin/collector-applications/${encodeURIComponent(applicationId)}/reject`,
        {
          method: 'POST',
          headers: { 'Content-Type': 'application/json' },
          body: JSON.stringify({ rejectionReason: reason }),
        }
      );
      const data = await res.json().catch(() => ({}));
      if (!res.ok) {
        setFeedback({ type: 'error', text: data.error || 'Failed to reject collector application.' });
      } else {
        setFeedback({
          type: 'success',
          text: `Rejected application for ${data.application?.applicant_name || 'applicant'} and sent notification.`,
        });
        setRejectingAppId(null);
        setRejectReasons((prev) => {
          const next = { ...prev };
          delete next[applicationId];
          return next;
        });
        await Promise.all([loadOverview(), loadCollectorApplications(), refreshNotifCount()]);
      }
    } catch {
      setFeedback({ type: 'error', text: 'Network error while rejecting application.' });
    } finally {
      setBusyApplicationId(null);
    }
  };

  const handleUpdateUser = async (
    targetId: string,
    patch: {
      role?: UserRole;
      assignedZone?: string;
      isAvailable?: boolean;
      isActive?: boolean;
      approvalStatus?: ApprovalStatus;
    }
  ) => {
    setFeedback(null);
    const res = await authFetch(`/api/admin/users/${targetId}`, {
      method: 'PATCH',
      headers: { 'Content-Type': 'application/json' },
      body: JSON.stringify(patch),
    });
    const data = await res.json().catch(() => ({}));
    if (!res.ok) {
      setFeedback({ type: 'error', text: data.error || 'Failed to update user.' });
    } else {
      setFeedback({ type: 'success', text: 'User profile updated in database.' });
      await Promise.all([loadOverview(), loadCollectorApplications(), refreshNotifCount()]);
    }
  };

  const handleAssignComplaint = async (
    complaintId: string,
    collectorId: string,
    priority?: ComplaintPriority
  ) => {
    if (!collectorId) return;
    setFeedback(null);
    const res = await authFetch(`/api/admin/complaints/${encodeURIComponent(complaintId)}/assign`, {
      method: 'POST',
      headers: { 'Content-Type': 'application/json' },
      body: JSON.stringify({ collectorId, priority }),
    });
    const data = await res.json().catch(() => ({}));
    if (res.ok) {
      setFeedback({
        type: 'success',
        text: `Complaint ${complaintId} dispatched to ${data.complaint?.assigned_collector_name || 'collector'}.`,
      });
      await Promise.all([loadOverview(), refreshNotifCount()]);
    } else {
      setFeedback({ type: 'error', text: data.error || 'Failed to assign collector.' });
    }
  };

  const handleCancelComplaint = async (complaintId: string) => {
    setFeedback(null);
    const reason = (cancelReasons[complaintId] || '').trim() || 'Cancelled by municipal administrator.';
    const res = await authFetch(`/api/admin/complaints/${encodeURIComponent(complaintId)}/cancel`, {
      method: 'PATCH',
      headers: { 'Content-Type': 'application/json' },
      body: JSON.stringify({ reason }),
    });
    const data = await res.json().catch(() => ({}));
    if (res.ok) {
      setCancelDraftId(null);
      setFeedback({
        type: 'success',
        text: `Complaint ${complaintId} cancelled and parties notified.`,
      });
      await Promise.all([loadOverview(), refreshNotifCount()]);
    } else {
      setFeedback({ type: 'error', text: data.error || 'Failed to cancel complaint.' });
    }
  };

  const handleAddLocation = async (e: React.FormEvent) => {
    e.preventDefault();
    setFeedback(null);
    const latNum = Number(newLocLat);
    const lngNum = Number(newLocLng);
    if (!newLocName.trim() || !newLocZone.trim()) {
      setFeedback({ type: 'error', text: 'Location name and zone are required.' });
      return;
    }
    if (!Number.isFinite(latNum) || !Number.isFinite(lngNum)) {
      setFeedback({ type: 'error', text: 'Valid numeric latitude and longitude coordinates are required.' });
      return;
    }

    const res = await authFetch('/api/admin/locations', {
      method: 'POST',
      headers: { 'Content-Type': 'application/json' },
      body: JSON.stringify({
        name: newLocName.trim(),
        zone: newLocZone.trim(),
        latitude: latNum,
        longitude: lngNum,
        binCount: Math.max(1, Number(newLocBinCount) || 1),
      }),
    });
    const data = await res.json().catch(() => ({}));
    if (res.ok) {
      setNewLocName('');
      setNewLocZone('');
      setNewLocLat('');
      setNewLocLng('');
      setNewLocBinCount('1');
      setFeedback({ type: 'success', text: 'Collection location saved.' });
      await loadOverview();
    } else {
      setFeedback({ type: 'error', text: data.error || 'Failed to add collection location.' });
    }
  };

  const handleToggleLocation = async (id: string, currentActive: number) => {
    const res = await authFetch(`/api/admin/locations/${id}`, {
      method: 'PATCH',
      headers: { 'Content-Type': 'application/json' },
      body: JSON.stringify({ active: !currentActive }),
    });
    if (res.ok) {
      await loadOverview();
    }
  };

  const handleMarkNotificationRead = async (id: string) => {
    await authFetch(`/api/notifications/${id}/read`, { method: 'PATCH' });
    await Promise.all([loadOverview(), refreshNotifCount()]);
  };

  const filteredAssignments = assignments.filter((a) =>
    assignmentFilter === 'ALL' ? true : a.status === assignmentFilter
  );

  return (
    <div className="max-w-7xl mx-auto px-4 sm:px-6 lg:px-8 py-8 space-y-6">
      {/* Header */}
      <div className="flex flex-col sm:flex-row sm:items-center justify-between gap-4 border-b border-slate-200 pb-5">
        <div>
          <h1 className="text-2xl sm:text-3xl font-extrabold text-slate-900 tracking-tight flex items-center gap-2.5">
            <Shield className="w-7 h-7 text-emerald-600" />
            <span>{t('adminTitle')}</span>
          </h1>
          <p className="text-sm text-slate-600 mt-1">{t('adminSubtitle')}</p>
        </div>

        <div className="flex items-center gap-2.5 flex-wrap">
          <button
            type="button"
            onClick={() => onNavigate('notifications')}
            className="px-3.5 py-2 rounded-xl bg-white border border-slate-200 hover:bg-slate-50 text-xs font-bold text-slate-700 flex items-center gap-1.5 cursor-pointer"
          >
            <Bell className="w-4 h-4 text-slate-600" />
            <span>Notifications</span>
            {kpis.unreadCriticalAlerts > 0 && (
              <span className="px-1.5 py-0.5 rounded-md bg-rose-600 text-white font-mono text-[10px] tabular-nums">
                {kpis.unreadCriticalAlerts}
              </span>
            )}
          </button>
          <button
            type="button"
            id="admin-quick-reports-btn"
            onClick={() => setActiveTab('reports')}
            className="px-3.5 py-2 rounded-xl bg-emerald-600 hover:bg-emerald-700 text-white text-xs font-bold flex items-center gap-1.5 cursor-pointer"
          >
            <FileText className="w-4 h-4" />
            <span>{t('adminTabReports')}</span>
          </button>
          <button
            type="button"
            onClick={() => {
              loadOverview();
              if (activeTab === 'users') {
                loadCollectorApplications();
              }
            }}
            className="p-2.5 rounded-xl bg-white border border-slate-200 hover:bg-slate-50 text-slate-600 cursor-pointer"
            title={t('btnRefresh')}
          >
            <RefreshCw className={`w-4 h-4 ${overviewLoading ? 'animate-spin' : ''}`} />
          </button>
        </div>
      </div>

      {overviewError && (
        <div className="p-3.5 rounded-2xl border bg-rose-50 border-rose-200 text-rose-900 text-xs flex items-center justify-between gap-3">
          <div className="flex items-center gap-2">
            <AlertCircle className="w-4 h-4 text-rose-600 shrink-0" />
            <span>{overviewError}</span>
          </div>
          <button
            type="button"
            onClick={loadOverview}
            className="px-3 py-1 rounded-lg bg-white border border-rose-200 text-rose-800 font-bold hover:bg-rose-100 cursor-pointer shrink-0"
          >
            Retry
          </button>
        </div>
      )}

      {feedback && (
        <div
          className={`p-3.5 rounded-2xl border text-xs flex items-center justify-between gap-2 ${
            feedback.type === 'success'
              ? 'bg-emerald-50 border-emerald-200 text-emerald-900'
              : 'bg-rose-50 border-rose-200 text-rose-900'
          }`}
        >
          <div className="flex items-center gap-2">
            {feedback.type === 'success' ? (
              <CheckCircle2 className="w-4 h-4 text-emerald-600 shrink-0" />
            ) : (
              <AlertCircle className="w-4 h-4 text-rose-600 shrink-0" />
            )}
            <span>{feedback.text}</span>
          </div>
          <button
            type="button"
            onClick={() => setFeedback(null)}
            className="p-1 rounded hover:bg-black/5 cursor-pointer"
          >
            <X className="w-3.5 h-3.5" />
          </button>
        </div>
      )}

      {/* Navigation Tabs */}
      <div className="flex flex-wrap gap-1.5 p-1.5 bg-slate-100 rounded-2xl w-fit">
        {[
          { id: 'overview' as const, label: t('adminTabOverview'), icon: BarChart3 },
          { id: 'bins' as const, label: `${t('adminTabBins')} (${bins.length})`, icon: Trash2 },
          {
            id: 'assignments' as const,
            label: `Assignments & History (${assignments.length})`,
            icon: Truck,
          },
          {
            id: 'users' as const,
            label: `${t('adminTabUsers')} (${users.length})`,
            icon: Users,
            badge: collectorAppSummary.pending,
          },
          {
            id: 'complaints' as const,
            label: `Complaints & Locations (${complaints.length})`,
            icon: MapPin,
          },
          { id: 'reports' as const, label: t('adminTabReports'), icon: FileText },
        ].map((tab) => {
          const Icon = tab.icon;
          const active = activeTab === tab.id;
          return (
            <button
              key={tab.id}
              type="button"
              id={`admin-tab-${tab.id}`}
              onClick={() => setActiveTab(tab.id)}
              className={`px-3.5 py-2 rounded-xl text-xs font-bold flex items-center gap-1.5 transition-colors cursor-pointer ${
                active ? 'bg-white text-slate-900 shadow-xs' : 'text-slate-600 hover:text-slate-900'
              }`}
            >
              <Icon className="w-3.5 h-3.5" />
              <span>{tab.label}</span>
              {'badge' in tab && typeof tab.badge === 'number' && tab.badge > 0 && (
                <span className="px-1.5 py-0.5 rounded bg-amber-500 text-white font-mono text-[10px] tabular-nums">
                  {tab.badge}
                </span>
              )}
            </button>
          );
        })}
      </div>

      {/* TAB 1: OVERVIEW, KPI CARDS, ACTIVE ALERTS & AUDIT LOG */}
      {activeTab === 'overview' && (
        <div className="space-y-6">
          <div className="grid grid-cols-2 lg:grid-cols-4 gap-4">
            <div className="bg-white rounded-2xl border border-slate-200 p-5 space-y-1">
              <span className="text-xs font-semibold text-slate-500">Registered Smart Bins</span>
              <div className="text-3xl font-black font-mono tabular-nums text-slate-900">
                {kpis.totalBins}
              </div>
              <span className="text-[11px] text-slate-500">
                {kpis.activeBins} active · {kpis.offlineSensors} offline sensors
              </span>
            </div>

            <div className="bg-white rounded-2xl border border-slate-200 p-5 space-y-1">
              <span className="text-xs font-semibold text-slate-500">Bins Requiring Collection</span>
              <div className="text-3xl font-black font-mono tabular-nums text-rose-700">
                {kpis.binsRequiringCollection}
              </div>
              <span className="text-[11px] text-slate-500">
                {kpis.fullBins} at 100% · {kpis.almostFullBins} at 80–99%
              </span>
            </div>

            <div className="bg-white rounded-2xl border border-slate-200 p-5 space-y-1">
              <span className="text-xs font-semibold text-slate-500">Active Dispatches</span>
              <div className="text-3xl font-black font-mono tabular-nums text-amber-700">
                {kpis.activeAssignments}
              </div>
              <span className="text-[11px] text-slate-500">
                {activeWorkers.length} active workers available
              </span>
            </div>

            <div className="bg-white rounded-2xl border border-slate-200 p-5 space-y-1">
              <span className="text-xs font-semibold text-slate-500">Verified Collections</span>
              <div className="text-3xl font-black font-mono tabular-nums text-emerald-700">
                {kpis.completedCollections}
              </div>
              <span className="text-[11px] text-slate-500">
                With before/after proof in database
              </span>
            </div>
          </div>

          {/* Real-Time Complaint & Collector Operations Strip */}
          <div className="bg-white rounded-3xl border border-slate-200 p-5 space-y-4">
            <div className="flex flex-col sm:flex-row sm:items-center justify-between gap-2">
              <div>
                <h2 className="text-sm font-bold text-slate-900">
                  Real-Time Complaint &amp; Collector Dispatch Monitoring
                </h2>
                <p className="text-[11px] text-slate-500">
                  Live totals computed from SQLite operational records.
                </p>
              </div>
              <button
                type="button"
                onClick={() => setActiveTab('complaints')}
                className="px-3.5 py-1.5 rounded-xl bg-slate-900 hover:bg-slate-800 text-white text-xs font-bold self-start cursor-pointer"
              >
                Manage Complaints ({complaintStats.total})
              </button>
            </div>
            <div className="grid grid-cols-2 sm:grid-cols-4 lg:grid-cols-6 gap-3 text-xs">
              <div className="p-3 rounded-2xl bg-slate-50 border border-slate-200">
                <div className="text-[11px] text-slate-500 font-semibold">Total Complaints</div>
                <div className="text-xl font-black font-mono text-slate-900">{complaintStats.total}</div>
              </div>
              <div className="p-3 rounded-2xl bg-amber-50/70 border border-amber-200">
                <div className="text-[11px] text-amber-800 font-semibold">Unassigned / New</div>
                <div className="text-xl font-black font-mono text-amber-800">
                  {complaintStats.pendingUnassigned}
                </div>
              </div>
              <div className="p-3 rounded-2xl bg-blue-50/70 border border-blue-200">
                <div className="text-[11px] text-blue-800 font-semibold">Assigned / Accepted</div>
                <div className="text-xl font-black font-mono text-blue-800">
                  {complaintStats.assigned + complaintStats.accepted}
                </div>
              </div>
              <div className="p-3 rounded-2xl bg-slate-900 text-white border border-slate-900">
                <div className="text-[11px] text-slate-300 font-semibold">In Progress</div>
                <div className="text-xl font-black font-mono">{complaintStats.inProgress}</div>
              </div>
              <div className="p-3 rounded-2xl bg-emerald-50/70 border border-emerald-200">
                <div className="text-[11px] text-emerald-800 font-semibold">Completed</div>
                <div className="text-xl font-black font-mono text-emerald-800">
                  {complaintStats.completed}
                </div>
              </div>
              <div className="p-3 rounded-2xl bg-orange-50/70 border border-orange-200">
                <div className="text-[11px] text-orange-800 font-semibold">
                  Issues / Overdue (&gt;24h)
                </div>
                <div className="text-xl font-black font-mono text-orange-800">
                  {complaintStats.reportedIssue} / {complaintStats.overdue}
                </div>
              </div>
            </div>
            <div className="text-[11px] text-slate-600 flex flex-wrap gap-4 pt-1">
              <span>
                Available Collectors:{' '}
                <strong className="font-mono text-emerald-700">{complaintStats.availableCollectors}</strong>
              </span>
              <span>
                Busy Collectors:{' '}
                <strong className="font-mono text-slate-800">{complaintStats.busyCollectors}</strong>
              </span>
              <span>
                Cancelled: <strong className="font-mono text-slate-700">{complaintStats.cancelled}</strong>
              </span>
            </div>
          </div>

          <div className="grid grid-cols-1 lg:grid-cols-2 gap-6">
            {/* Operational Notifications Panel */}
            <div className="bg-white rounded-3xl border border-slate-200 p-6 space-y-4">
              <div className="flex items-center justify-between">
                <h2 className="text-base font-bold text-slate-900 flex items-center gap-2">
                  <Bell className="w-4 h-4 text-emerald-600" />
                  <span>Recent Operational Alerts ({notifications.length})</span>
                </h2>
                <button
                  type="button"
                  onClick={() => onNavigate('notifications')}
                  className="text-xs font-bold text-emerald-700 hover:underline cursor-pointer"
                >
                  Open Full Center
                </button>
              </div>

              {notifications.length === 0 ? (
                <p className="text-xs text-slate-500 py-8 text-center">
                  No operational alerts recorded yet. Register bins and connect sensors or manual readings to begin monitoring.
                </p>
              ) : (
                <div className="space-y-2.5 max-h-96 overflow-y-auto pr-1">
                  {notifications.slice(0, 12).map((n) => (
                    <div
                      key={n.id}
                      className={`p-3.5 rounded-2xl border text-xs space-y-1.5 ${
                        n.priority === 'Critical' && n.status === 'ACTIVE'
                          ? 'bg-rose-50/70 border-rose-200'
                          : n.status === 'RESOLVED'
                            ? 'bg-slate-50 border-slate-200 text-slate-600'
                            : 'bg-amber-50/60 border-amber-200'
                      }`}
                    >
                      <div className="flex items-center justify-between gap-2">
                        <span className="font-bold text-slate-900">{n.title}</span>
                        <span className="px-2 py-0.5 rounded border border-slate-200 bg-white font-bold text-[10px] text-slate-700">
                          {n.status}
                        </span>
                      </div>
                      <p className="text-slate-700">{n.message}</p>
                      <div className="flex items-center justify-between text-[11px] text-slate-500 pt-1 gap-2">
                        <span className="font-mono tabular-nums">
                          {new Date(n.created_at).toLocaleString()}
                        </span>
                        <div className="flex items-center gap-2.5">
                          {!n.is_read && (
                            <button
                              type="button"
                              onClick={() => handleMarkNotificationRead(n.id)}
                              className="text-emerald-700 font-bold hover:underline cursor-pointer"
                            >
                              Mark read
                            </button>
                          )}
                          {n.complaint_id && (
                            <button
                              type="button"
                              onClick={async () => {
                                if (!n.is_read) await handleMarkNotificationRead(n.id);
                                setActiveTab('complaints');
                                setExpandedComplaintId(n.complaint_id);
                              }}
                              className="px-2.5 py-1 rounded-lg bg-slate-900 hover:bg-slate-800 text-white font-bold cursor-pointer"
                            >
                              Open Complaint
                            </button>
                          )}
                        </div>
                      </div>
                    </div>
                  ))}
                </div>
              )}
            </div>

            {/* Real Database Audit Logs */}
            <div className="bg-white rounded-3xl border border-slate-200 p-6 space-y-4">
              <h2 className="text-base font-bold text-slate-900 flex items-center gap-2">
                <Activity className="w-4 h-4 text-emerald-600" />
                <span>System Audit Trail ({auditLogs.length})</span>
              </h2>
              {auditLogs.length === 0 ? (
                <p className="text-xs text-slate-500 py-8 text-center">
                  No operational events recorded yet.
                </p>
              ) : (
                <div className="overflow-x-auto max-h-96 overflow-y-auto">
                  <table className="w-full text-left text-xs border-collapse">
                    <thead>
                      <tr className="border-b border-slate-200 text-slate-500 font-semibold">
                        <th className="py-2 px-2">Time</th>
                        <th className="py-2 px-2">Actor</th>
                        <th className="py-2 px-2">Action</th>
                        <th className="py-2 px-2">Details</th>
                      </tr>
                    </thead>
                    <tbody className="divide-y divide-slate-100">
                      {auditLogs.slice(0, 20).map((log) => (
                        <tr key={log.id}>
                          <td className="py-2 px-2 font-mono text-[11px] text-slate-500 whitespace-nowrap tabular-nums">
                            {new Date(log.created_at).toLocaleTimeString()}
                          </td>
                          <td className="py-2 px-2 font-semibold text-slate-700 whitespace-nowrap">
                            {log.actor_name || log.actor_role}
                          </td>
                          <td className="py-2 px-2 font-mono text-[10px] font-bold text-slate-800 whitespace-nowrap">
                            {log.action}
                          </td>
                          <td className="py-2 px-2 text-slate-600">{log.details}</td>
                        </tr>
                      ))}
                    </tbody>
                  </table>
                </div>
              )}
            </div>
          </div>
        </div>
      )}

      {/* TAB 2: SMART BIN FLEET MANAGEMENT & DISPATCH */}
      {activeTab === 'bins' && (
        <div className="space-y-6">
          <div className="flex flex-col sm:flex-row sm:items-center justify-between gap-3 bg-white rounded-3xl border border-slate-200 p-5">
            <div>
              <h2 className="text-lg font-bold text-slate-900">Smart Bin Inventory &amp; Dispatch</h2>
              <p className="text-xs text-slate-500">
                Register physical waste bins, bind IoT ultrasonic sensors, manage maintenance state, and dispatch workers.
              </p>
            </div>
            <div className="flex items-center gap-2">
              <button
                type="button"
                onClick={() => onNavigate('monitor')}
                className="px-3.5 py-2 rounded-xl border border-slate-200 hover:bg-slate-50 text-xs font-bold text-slate-700 cursor-pointer"
              >
                Open Bin Monitor
              </button>
              <button
                type="button"
                onClick={() => setShowAddBin((prev) => !prev)}
                className="px-4 py-2 rounded-xl bg-emerald-600 hover:bg-emerald-700 text-white text-xs font-bold flex items-center gap-1.5 cursor-pointer"
              >
                <Plus className="w-4 h-4" />
                <span>{showAddBin ? 'Cancel' : 'Register Smart Bin'}</span>
              </button>
            </div>
          </div>

          {/* Register New Bin Form */}
          {showAddBin && (
            <form
              onSubmit={handleRegisterBin}
              className="bg-white rounded-3xl border border-emerald-200 p-6 space-y-4 text-xs"
            >
              <h3 className="text-sm font-bold text-slate-900">Register New Physical Smart Bin</h3>
              <div className="grid grid-cols-1 sm:grid-cols-2 lg:grid-cols-4 gap-3">
                <div className="space-y-1">
                  <label className="font-semibold text-slate-700">Bin ID *</label>
                  <input
                    type="text"
                    value={newBinId}
                    onChange={(e) => setNewBinId(e.target.value)}
                    placeholder="e.g. BIN-PLASTIC-01"
                    className="w-full px-3 py-2 rounded-xl border border-slate-300 font-mono uppercase"
                    required
                  />
                </div>
                <div className="space-y-1">
                  <label className="font-semibold text-slate-700">Display Name *</label>
                  <input
                    type="text"
                    value={newBinName}
                    onChange={(e) => setNewBinName(e.target.value)}
                    placeholder="e.g. North Gate Plastic Unit"
                    className="w-full px-3 py-2 rounded-xl border border-slate-300"
                    required
                  />
                </div>
                <div className="space-y-1">
                  <label className="font-semibold text-slate-700">Waste Category *</label>
                  <select
                    value={newBinCat}
                    onChange={(e) => setNewBinCat(e.target.value as WasteCategory)}
                    className="w-full px-3 py-2 rounded-xl border border-slate-300 bg-white"
                  >
                    {WASTE_CATEGORIES.map((cat) => (
                      <option key={cat} value={cat}>
                        {cat}
                      </option>
                    ))}
                  </select>
                </div>
                <div className="space-y-1">
                  <label className="font-semibold text-slate-700">Operational Status</label>
                  <select
                    value={newBinStatus}
                    onChange={(e) => setNewBinStatus(e.target.value as BinOperationalStatus)}
                    className="w-full px-3 py-2 rounded-xl border border-slate-300 bg-white"
                  >
                    <option value="active">Active</option>
                    <option value="maintenance">Maintenance</option>
                    <option value="inactive">Inactive</option>
                  </select>
                </div>
                <div className="space-y-1">
                  <label className="font-semibold text-slate-700">Assigned Ward *</label>
                  <input
                    type="text"
                    value={newBinWard}
                    onChange={(e) => setNewBinWard(e.target.value)}
                    placeholder="e.g. Ward 12"
                    className="w-full px-3 py-2 rounded-xl border border-slate-300"
                    required
                  />
                </div>
                <div className="space-y-1">
                  <label className="font-semibold text-slate-700">Monitoring Method *</label>
                  <select
                    value={newBinMonitoringMethod}
                    onChange={(e) => setNewBinMonitoringMethod(e.target.value as MonitoringMethod)}
                    className="w-full px-3 py-2 rounded-xl border border-slate-300 bg-white"
                  >
                    <option value="manual">Manual Inspection</option>
                    <option value="iot">IoT Ultrasonic Sensor</option>
                  </select>
                </div>
                <div className="space-y-1">
                  <label className="font-semibold text-slate-700">Physical Location *</label>
                  <input
                    type="text"
                    value={newBinLocation}
                    onChange={(e) => setNewBinLocation(e.target.value)}
                    placeholder="e.g. Building B Courtyard Entrance"
                    className="w-full px-3 py-2 rounded-xl border border-slate-300"
                    required
                  />
                </div>
                <div className="space-y-1">
                  <label className="font-semibold text-slate-700">Zone / Sector (optional)</label>
                  <input
                    type="text"
                    value={newBinZone}
                    onChange={(e) => setNewBinZone(e.target.value)}
                    placeholder="e.g. Zone A"
                    className="w-full px-3 py-2 rounded-xl border border-slate-300"
                  />
                </div>
                <div className="space-y-1">
                  <label className="font-semibold text-slate-700">Sensor / Device ID (optional)</label>
                  <input
                    type="text"
                    value={newBinSensorId}
                    onChange={(e) => setNewBinSensorId(e.target.value)}
                    placeholder="e.g. SNR-ULT-001"
                    className="w-full px-3 py-2 rounded-xl border border-slate-300 font-mono"
                  />
                </div>
                <div className="space-y-1">
                  <label className="font-semibold text-slate-700">Latitude (optional)</label>
                  <input
                    type="text"
                    value={newBinLat}
                    onChange={(e) => setNewBinLat(e.target.value)}
                    placeholder="e.g. 12.9716"
                    className="w-full px-3 py-2 rounded-xl border border-slate-300 font-mono"
                  />
                </div>
                <div className="space-y-1">
                  <label className="font-semibold text-slate-700">Longitude (optional)</label>
                  <input
                    type="text"
                    value={newBinLng}
                    onChange={(e) => setNewBinLng(e.target.value)}
                    placeholder="e.g. 77.5946"
                    className="w-full px-3 py-2 rounded-xl border border-slate-300 font-mono"
                  />
                </div>
                <div className="space-y-1 sm:col-span-2">
                  <label className="font-semibold text-slate-700">Default Assigned Worker (optional)</label>
                  <select
                    value={newBinWorkerId}
                    onChange={(e) => setNewBinWorkerId(e.target.value)}
                    className="w-full px-3 py-2 rounded-xl border border-slate-300 bg-white"
                  >
                    <option value="">-- Unassigned --</option>
                    {activeWorkers.map((w) => (
                      <option key={w.id} value={w.id}>
                        {w.full_name} ({w.assigned_zone})
                      </option>
                    ))}
                  </select>
                </div>
              </div>
              <div className="flex justify-end gap-2 pt-2">
                <button
                  type="button"
                  onClick={() => setShowAddBin(false)}
                  className="px-4 py-2 rounded-xl border border-slate-200 text-slate-700 font-bold cursor-pointer"
                >
                  Cancel
                </button>
                <button
                  type="submit"
                  disabled={isSubmittingBin}
                  className="px-5 py-2 rounded-xl bg-emerald-600 hover:bg-emerald-700 text-white font-bold cursor-pointer disabled:opacity-60"
                >
                  {isSubmittingBin ? 'Saving...' : 'Save Smart Bin'}
                </button>
              </div>
            </form>
          )}

          {/* Dispatch Worker Panel */}
          {dispatchBinId && (
            <form
              onSubmit={handleDispatchWorker}
              className="bg-slate-900 text-white rounded-3xl p-6 space-y-4 text-xs"
            >
              <div className="flex items-center justify-between">
                <h3 className="text-sm font-bold flex items-center gap-2">
                  <Truck className="w-4 h-4 text-emerald-400" />
                  <span>Dispatch Worker to Bin {dispatchBinId}</span>
                </h3>
                <button
                  type="button"
                  onClick={() => setDispatchBinId(null)}
                  className="p-1 rounded hover:bg-white/10 cursor-pointer"
                >
                  <X className="w-4 h-4" />
                </button>
              </div>

              {activeWorkers.length === 0 ? (
                <p className="text-amber-300">
                  No active collection workers found. Register or activate a worker in the Users &amp; Workers tab first.
                </p>
              ) : (
                <div className="grid grid-cols-1 sm:grid-cols-3 gap-3">
                  <div className="space-y-1">
                    <label className="text-slate-300 font-semibold">Select Worker *</label>
                    <select
                      value={dispatchWorkerId}
                      onChange={(e) => setDispatchWorkerId(e.target.value)}
                      className="w-full px-3 py-2 rounded-xl bg-slate-800 border border-slate-700 text-white"
                      required
                    >
                      <option value="">-- Choose worker --</option>
                      {activeWorkers.map((w) => (
                        <option key={w.id} value={w.id}>
                          {w.full_name} ({w.assigned_zone}) {w.is_available ? '· Available' : '· Busy'}
                        </option>
                      ))}
                    </select>
                  </div>
                  <div className="space-y-1">
                    <label className="text-slate-300 font-semibold">Priority</label>
                    <select
                      value={dispatchPriority}
                      onChange={(e) => setDispatchPriority(e.target.value as AssignmentPriority)}
                      className="w-full px-3 py-2 rounded-xl bg-slate-800 border border-slate-700 text-white"
                    >
                      <option value="Critical">Critical (100% Full)</option>
                      <option value="High">High (80–99%)</option>
                      <option value="Medium">Medium</option>
                      <option value="Low">Low</option>
                    </select>
                  </div>
                  <div className="space-y-1">
                    <label className="text-slate-300 font-semibold">Dispatch Notes</label>
                    <input
                      type="text"
                      value={dispatchNotes}
                      onChange={(e) => setDispatchNotes(e.target.value)}
                      placeholder="Access gate, safety note..."
                      className="w-full px-3 py-2 rounded-xl bg-slate-800 border border-slate-700 text-white"
                    />
                  </div>
                </div>
              )}

              <div className="flex justify-end gap-2">
                <button
                  type="button"
                  onClick={() => setDispatchBinId(null)}
                  className="px-4 py-2 rounded-xl border border-slate-700 text-slate-300 font-bold cursor-pointer"
                >
                  Cancel
                </button>
                {activeWorkers.length > 0 && (
                  <button
                    type="submit"
                    className="px-5 py-2 rounded-xl bg-emerald-500 hover:bg-emerald-400 text-slate-950 font-bold cursor-pointer"
                  >
                    Confirm &amp; Dispatch
                  </button>
                )}
              </div>
            </form>
          )}

          {/* Bins Fleet Grid */}
          {bins.length === 0 ? (
            <div className="bg-white rounded-3xl border border-slate-200 p-10 text-center space-y-3">
              <Trash2 className="w-8 h-8 text-slate-300 mx-auto" />
              <h3 className="text-base font-bold text-slate-900">No Smart Bins Registered Yet</h3>
              <p className="text-xs text-slate-500 max-w-md mx-auto">
                Click &ldquo;Register Smart Bin&rdquo; above to add your real physical waste receptacles and connect hardware sensors or field verification readings.
              </p>
            </div>
          ) : (
            <div className="grid grid-cols-1 md:grid-cols-2 lg:grid-cols-3 gap-4">
              {bins.map((b) => {
                const sourceBadge =
                  CAPACITY_SOURCE_LABELS[b.capacity_source] || CAPACITY_SOURCE_LABELS.unmeasured;
                const isEditing = editingBinId === b.bin_id;
                const openAssignment = assignments.find(
                  (a) =>
                    a.bin_id === b.bin_id &&
                    ['PENDING', 'ASSIGNED', 'ACCEPTED', 'IN_PROGRESS'].includes(a.status)
                );
                const hasDispatchedAssignment = Boolean(
                  openAssignment && openAssignment.status !== 'PENDING'
                );
                const hasPendingAssignment = openAssignment?.status === 'PENDING';

                return (
                  <div
                    key={b.bin_id}
                    className="bg-white rounded-2xl border border-slate-200 p-5 space-y-3 text-xs flex flex-col justify-between"
                  >
                    {isEditing ? (
                      <div className="space-y-2.5">
                        <div className="flex items-center justify-between">
                          <span className="font-mono font-bold text-slate-900">{b.bin_id}</span>
                          <button
                            type="button"
                            onClick={() => setEditingBinId(null)}
                            className="p-1 rounded hover:bg-slate-100 cursor-pointer"
                          >
                            <X className="w-4 h-4 text-slate-500" />
                          </button>
                        </div>
                        <input
                          type="text"
                          value={editBinName}
                          onChange={(e) => setEditBinName(e.target.value)}
                          placeholder="Bin Name"
                          className="w-full px-2.5 py-1.5 rounded-lg border border-slate-300"
                        />
                        <div className="grid grid-cols-2 gap-2">
                          <select
                            value={editBinCat}
                            onChange={(e) => setEditBinCat(e.target.value as WasteCategory)}
                            className="px-2.5 py-1.5 rounded-lg border border-slate-300 bg-white"
                          >
                            {WASTE_CATEGORIES.map((c) => (
                              <option key={c} value={c}>
                                {c}
                              </option>
                            ))}
                          </select>
                          <select
                            value={editBinStatus}
                            onChange={(e) => setEditBinStatus(e.target.value as BinOperationalStatus)}
                            className="px-2.5 py-1.5 rounded-lg border border-slate-300 bg-white"
                          >
                            <option value="active">Active</option>
                            <option value="maintenance">Maintenance</option>
                            <option value="inactive">Inactive</option>
                          </select>
                        </div>
                        <input
                          type="text"
                          value={editBinLocation}
                          onChange={(e) => setEditBinLocation(e.target.value)}
                          placeholder="Location"
                          className="w-full px-2.5 py-1.5 rounded-lg border border-slate-300"
                        />
                        <div className="grid grid-cols-2 gap-2">
                          <input
                            type="text"
                            value={editBinWard}
                            onChange={(e) => setEditBinWard(e.target.value)}
                            placeholder="Assigned Ward"
                            className="px-2.5 py-1.5 rounded-lg border border-slate-300"
                          />
                          <select
                            value={editBinMonitoringMethod}
                            onChange={(e) => setEditBinMonitoringMethod(e.target.value as MonitoringMethod)}
                            className="px-2.5 py-1.5 rounded-lg border border-slate-300 bg-white"
                          >
                            <option value="manual">Manual Inspection</option>
                            <option value="iot">IoT Sensor</option>
                          </select>
                        </div>
                        <div className="grid grid-cols-2 gap-2">
                          <input
                            type="text"
                            value={editBinZone}
                            onChange={(e) => setEditBinZone(e.target.value)}
                            placeholder="Zone"
                            className="px-2.5 py-1.5 rounded-lg border border-slate-300"
                          />
                          <input
                            type="text"
                            value={editBinSensorId}
                            onChange={(e) => setEditBinSensorId(e.target.value)}
                            placeholder="Sensor ID"
                            className="px-2.5 py-1.5 rounded-lg border border-slate-300 font-mono"
                          />
                        </div>
                        <div className="flex justify-end gap-2 pt-1">
                          <button
                            type="button"
                            onClick={() => setEditingBinId(null)}
                            className="px-3 py-1.5 rounded-lg border border-slate-200 font-bold cursor-pointer"
                          >
                            Cancel
                          </button>
                          <button
                            type="button"
                            onClick={() => handleSaveEditBin(b.bin_id)}
                            className="px-3 py-1.5 rounded-lg bg-emerald-600 text-white font-bold flex items-center gap-1 cursor-pointer"
                          >
                            <Check className="w-3.5 h-3.5" />
                            <span>Save</span>
                          </button>
                        </div>
                      </div>
                    ) : (
                      <>
                        <div className="space-y-2.5">
                          <div className="flex items-start justify-between gap-2">
                            <div>
                              <div className="font-mono font-bold text-slate-900">{b.bin_id}</div>
                              <div className="font-semibold text-slate-800">{b.bin_name}</div>
                            </div>
                            <span
                              className={`px-2 py-0.5 rounded border text-[10px] font-bold uppercase ${
                                b.operational_status === 'active'
                                  ? 'bg-emerald-50 text-emerald-800 border-emerald-200'
                                  : b.operational_status === 'maintenance'
                                    ? 'bg-amber-50 text-amber-800 border-amber-200'
                                    : 'bg-slate-100 text-slate-600 border-slate-200'
                              }`}
                            >
                              {b.operational_status}
                            </span>
                          </div>

                          <div className="text-slate-600 space-y-0.5">
                            <div>
                              {b.waste_category} · Ward: <span className="font-semibold text-slate-800">{b.ward || b.zone}</span> ·{' '}
                              {(b.monitoring_method || (b.sensor_id ? 'iot' : 'manual')) === 'iot'
                                ? 'IoT Sensor'
                                : 'Manual Inspection'}
                            </div>
                            <div className="text-slate-500">{b.location}</div>
                          </div>

                          {/* Capacity Progress */}
                          <div className="space-y-1">
                            <div className="flex items-center justify-between font-mono tabular-nums">
                              <span className="font-bold text-slate-900">{b.current_capacity}%</span>
                              <span
                                className={`text-[11px] font-bold ${
                                  b.current_capacity >= 100
                                    ? 'text-rose-700'
                                    : b.current_capacity >= 80
                                      ? 'text-amber-700'
                                      : 'text-emerald-700'
                                }`}
                              >
                                {b.current_capacity >= 100
                                  ? 'Full'
                                  : b.current_capacity >= 80
                                    ? 'Almost Full'
                                    : 'Normal'}
                              </span>
                            </div>
                            <div className="w-full bg-slate-100 rounded-full h-2.5 overflow-hidden border border-slate-200">
                              <div
                                className={`h-full rounded-full ${
                                  b.current_capacity >= 100
                                    ? 'bg-rose-600'
                                    : b.current_capacity >= 80
                                      ? 'bg-amber-500'
                                      : 'bg-emerald-600'
                                }`}
                                style={{ width: `${Math.min(100, Math.max(0, b.current_capacity))}%` }}
                              />
                            </div>
                          </div>

                          {/* Badges */}
                          <div className="flex flex-wrap gap-1.5">
                            <span className={`px-2 py-0.5 rounded border text-[10px] font-bold ${sourceBadge.style}`}>
                              {sourceBadge.label}
                            </span>
                            <span className="px-2 py-0.5 rounded border border-slate-200 bg-slate-50 text-slate-700 text-[10px] font-semibold flex items-center gap-1">
                              {b.sensor_status === 'online' ? (
                                <Wifi className="w-3 h-3 text-emerald-600" />
                              ) : (
                                <WifiOff className="w-3 h-3 text-slate-400" />
                              )}
                              <span>
                                {b.sensor_id ? `${b.sensor_id} (${b.sensor_status})` : 'No Sensor'}
                              </span>
                            </span>
                          </div>

                          {b.assigned_worker_name && (
                            <div className="text-[11px] text-slate-600">
                              Assigned Worker: <span className="font-semibold text-slate-900">{b.assigned_worker_name}</span>
                            </div>
                          )}

                          <div className="text-[10px] text-slate-400 font-mono">
                            {b.last_capacity_update
                              ? `Last reading: ${new Date(b.last_capacity_update).toLocaleString()}`
                              : 'No capacity readings yet'}
                          </div>
                        </div>

                        {/* Actions */}
                        <div className="pt-2 border-t border-slate-100 flex items-center justify-between gap-2 flex-wrap">
                          {hasDispatchedAssignment ? (
                            <span className="px-2.5 py-1 rounded-lg bg-amber-50 border border-amber-200 text-amber-800 text-[11px] font-bold">
                              {openAssignment?.status === 'IN_PROGRESS'
                                ? 'Collection In Progress'
                                : openAssignment?.status === 'ACCEPTED'
                                  ? 'Worker Accepted'
                                  : 'Worker Assigned'}
                            </span>
                          ) : (
                            <div className="flex items-center gap-1.5 flex-wrap">
                              {hasPendingAssignment && (
                                <span className="px-2 py-1 rounded-lg bg-rose-50 border border-rose-200 text-rose-800 text-[10px] font-bold">
                                  Pending
                                </span>
                              )}
                              <button
                                type="button"
                                onClick={() => openDispatchForm(b)}
                                className="px-3 py-1.5 rounded-lg bg-slate-900 hover:bg-slate-800 text-white text-[11px] font-bold flex items-center gap-1 cursor-pointer"
                              >
                                <Truck className="w-3.5 h-3.5" />
                                <span>Assign Worker</span>
                              </button>
                            </div>
                          )}

                          <div className="flex items-center gap-1.5">
                            <button
                              type="button"
                              onClick={() => startEditBin(b)}
                              className="p-1.5 rounded-lg border border-slate-200 hover:bg-slate-50 text-slate-600 cursor-pointer"
                              title="Edit bin"
                            >
                              <Edit3 className="w-3.5 h-3.5" />
                            </button>

                            {confirmDeleteBinId === b.bin_id ? (
                              <div className="flex items-center gap-1">
                                <button
                                  type="button"
                                  onClick={() => handleDeleteBin(b.bin_id)}
                                  className="px-2 py-1 rounded-lg bg-rose-600 text-white text-[10px] font-bold cursor-pointer"
                                >
                                  Confirm Delete
                                </button>
                                <button
                                  type="button"
                                  onClick={() => setConfirmDeleteBinId(null)}
                                  className="px-2 py-1 rounded-lg border border-slate-200 text-[10px] font-bold cursor-pointer"
                                >
                                  No
                                </button>
                              </div>
                            ) : (
                              <button
                                type="button"
                                onClick={() => setConfirmDeleteBinId(b.bin_id)}
                                className="p-1.5 rounded-lg border border-rose-200 hover:bg-rose-50 text-rose-600 cursor-pointer"
                                title="Delete bin"
                              >
                                <Trash2 className="w-3.5 h-3.5" />
                              </button>
                            )}
                          </div>
                        </div>
                      </>
                    )}
                  </div>
                );
              })}
            </div>
          )}
        </div>
      )}

      {/* TAB 3: COLLECTION ASSIGNMENTS & VERIFIED PHOTO HISTORY */}
      {activeTab === 'assignments' && (
        <div className="space-y-6">
          <div className="bg-white rounded-3xl border border-slate-200 p-6 space-y-4">
            <div className="flex flex-col sm:flex-row sm:items-center justify-between gap-3">
              <h2 className="text-lg font-bold text-slate-900">
                Collection Dispatch Assignments ({filteredAssignments.length})
              </h2>
              <div className="flex flex-wrap gap-1.5">
                {['ALL', 'PENDING', 'ASSIGNED', 'ACCEPTED', 'IN_PROGRESS', 'COMPLETED'].map((st) => (
                  <button
                    key={st}
                    type="button"
                    onClick={() => setAssignmentFilter(st)}
                    className={`px-3 py-1.5 rounded-xl text-[11px] font-bold border cursor-pointer ${
                      assignmentFilter === st
                        ? 'bg-slate-900 text-white border-slate-900'
                        : 'bg-white text-slate-600 border-slate-200 hover:bg-slate-50'
                    }`}
                  >
                    {st}
                  </button>
                ))}
              </div>
            </div>

            {filteredAssignments.length === 0 ? (
              <p className="text-xs text-slate-500 py-8 text-center">
                No collection assignments match this filter yet.
              </p>
            ) : (
              <div className="overflow-x-auto">
                <table className="w-full text-left text-xs border-collapse">
                  <thead>
                    <tr className="border-b border-slate-200 text-slate-500 font-semibold">
                      <th className="py-3 px-3">Assignment / Bin</th>
                      <th className="py-3 px-3">Location</th>
                      <th className="py-3 px-3">Worker</th>
                      <th className="py-3 px-3">Priority</th>
                      <th className="py-3 px-3">Status</th>
                      <th className="py-3 px-3">Timestamps</th>
                    </tr>
                  </thead>
                  <tbody className="divide-y divide-slate-100">
                    {filteredAssignments.map((a) => {
                      const targetBin = bins.find((bin) => bin.bin_id === a.bin_id);
                      return (
                        <tr key={a.id} className="hover:bg-slate-50">
                          <td className="py-3 px-3">
                            <div className="font-mono font-bold text-slate-900">{a.bin_id}</div>
                            <div className="text-[11px] text-slate-500 font-mono">{a.id}</div>
                          </td>
                          <td className="py-3 px-3">
                            <div className="font-semibold text-slate-800">{a.location}</div>
                            <div className="text-[11px] text-slate-500">{a.waste_category}</div>
                          </td>
                          <td className="py-3 px-3 font-semibold text-slate-800">
                            {a.worker_name || (
                              <span className="text-rose-700 font-bold">Unassigned (Pending)</span>
                            )}
                          </td>
                          <td className="py-3 px-3">
                            <span
                              className={`px-2 py-0.5 rounded font-bold text-[10px] border ${
                                a.priority === 'Critical'
                                  ? 'bg-rose-50 text-rose-800 border-rose-200'
                                  : a.priority === 'High'
                                    ? 'bg-amber-50 text-amber-800 border-amber-200'
                                    : 'bg-slate-100 text-slate-700 border-slate-200'
                              }`}
                            >
                              {a.priority}
                            </span>
                          </td>
                          <td className="py-3 px-3">
                            <div className="flex items-center gap-2 flex-wrap">
                              <span
                                className={`px-2.5 py-1 rounded-md border font-bold ${
                                  a.status === 'PENDING'
                                    ? 'bg-rose-50 border-rose-200 text-rose-800'
                                    : 'bg-slate-100 border-slate-200 text-slate-800'
                                }`}
                              >
                                {a.status}
                              </span>
                              {a.status === 'PENDING' && targetBin && (
                                <button
                                  type="button"
                                  onClick={() => {
                                    setActiveTab('bins');
                                    openDispatchForm(targetBin);
                                  }}
                                  className="px-2.5 py-1 rounded-lg bg-slate-900 text-white text-[11px] font-bold cursor-pointer"
                                >
                                  Assign Worker
                                </button>
                              )}
                            </div>
                          </td>
                          <td className="py-3 px-3 text-[11px] font-mono text-slate-500 whitespace-nowrap">
                            <div>Queued: {new Date(a.assigned_at).toLocaleString()}</div>
                            {a.completed_at && (
                              <div className="text-emerald-700">
                                Done: {new Date(a.completed_at).toLocaleString()}
                              </div>
                            )}
                          </td>
                        </tr>
                      );
                    })}
                  </tbody>
                </table>
              </div>
            )}
          </div>

          {/* Verified Collection History with Before & After Photos */}
          <div className="bg-white rounded-3xl border border-slate-200 p-6 space-y-4">
            <h2 className="text-lg font-bold text-slate-900 flex items-center gap-2">
              <Camera className="w-5 h-5 text-emerald-600" />
              <span>Verified Collection Proof History ({collectionHistory.length})</span>
            </h2>

            {collectionHistory.length === 0 ? (
              <p className="text-xs text-slate-500 py-8 text-center">
                No completed worker verifications recorded yet. Completed tasks with before/after photos and remaining capacity appear here.
              </p>
            ) : (
              <div className="grid grid-cols-1 lg:grid-cols-2 gap-4">
                {collectionHistory.map((h) => (
                  <div
                    key={h.id}
                    className="p-4 rounded-2xl border border-slate-200 bg-slate-50/70 space-y-3 text-xs"
                  >
                    <div className="flex items-start justify-between gap-2">
                      <div>
                        <div className="font-mono font-bold text-slate-900">
                          {h.bin_id} · {h.location}
                        </div>
                        <div className="text-slate-600">
                          Worker: <span className="font-semibold">{h.worker_name}</span> · {h.waste_category}
                        </div>
                      </div>
                      <span className="px-2.5 py-1 rounded-lg bg-emerald-50 border border-emerald-200 font-mono font-bold text-emerald-800 tabular-nums">
                        {h.capacity_before}% → {h.actual_remaining_capacity}%
                      </span>
                    </div>

                    <div className="grid grid-cols-2 gap-3">
                      <div className="space-y-1">
                        <span className="text-[10px] font-bold uppercase tracking-wide text-slate-500">
                          Before Photo
                        </span>
                        <img
                          src={h.before_photo_url}
                          alt={`Before collection ${h.bin_id}`}
                          className="w-full h-32 object-cover rounded-xl border border-slate-200 bg-white"
                        />
                      </div>
                      <div className="space-y-1">
                        <span className="text-[10px] font-bold uppercase tracking-wide text-slate-500">
                          After Photo
                        </span>
                        <img
                          src={h.after_photo_url}
                          alt={`After collection ${h.bin_id}`}
                          className="w-full h-32 object-cover rounded-xl border border-slate-200 bg-white"
                        />
                      </div>
                    </div>

                    {h.remarks && (
                      <div className="text-slate-700 bg-white rounded-xl border border-slate-200 p-2.5">
                        {h.remarks}
                      </div>
                    )}

                    <div className="text-[11px] font-mono text-slate-400">
                      Verified: {new Date(h.completed_at).toLocaleString()}
                    </div>
                  </div>
                ))}
              </div>
            )}
          </div>
        </div>
      )}

      {/* TAB 4: USERS & COLLECTORS MANAGEMENT */}
      {activeTab === 'users' && (
        <div className="space-y-6">
          {/* Header & Add Collector CTA */}
          <div className="bg-white rounded-3xl border border-slate-200 p-6 space-y-5">
            <div className="flex flex-col sm:flex-row sm:items-center justify-between gap-3">
              <div>
                <h2 className="text-lg font-bold text-slate-900">
                  Users &amp; Municipal Collectors ({users.length})
                </h2>
                <p className="text-xs text-slate-500">
                  Approve collector applications, create pre-approved field workers, manage availability, or suspend accounts.
                </p>
              </div>
              <button
                type="button"
                id="admin-toggle-create-collector"
                onClick={() => setShowAddCollector((prev) => !prev)}
                className="px-4 py-2 rounded-xl bg-slate-900 hover:bg-slate-800 text-white text-xs font-bold inline-flex items-center gap-1.5 self-start cursor-pointer"
              >
                <UserPlus className="w-4 h-4" />
                <span>{showAddCollector ? 'Cancel' : 'Create Collector Account'}</span>
              </button>
            </div>

            {showAddCollector && (
              <form
                onSubmit={handleCreateCollector}
                className="p-5 rounded-2xl border border-emerald-200 bg-emerald-50/40 space-y-4 text-xs"
              >
                <h3 className="text-sm font-bold text-slate-900">
                  Register Pre-Approved Municipal Collector
                </h3>
                <div className="grid grid-cols-1 sm:grid-cols-2 lg:grid-cols-5 gap-3">
                  <input
                    type="text"
                    value={newColName}
                    onChange={(e) => setNewColName(e.target.value)}
                    placeholder="Collector Full Name *"
                    className="px-3 py-2 rounded-xl border border-slate-300 bg-white"
                    required
                  />
                  <input
                    type="tel"
                    value={newColPhone}
                    onChange={(e) => setNewColPhone(e.target.value)}
                    placeholder="+91 98765 43210 *"
                    className="px-3 py-2 rounded-xl border border-slate-300 bg-white font-mono"
                    required
                  />
                  <input
                    type="text"
                    value={newColZone}
                    onChange={(e) => setNewColZone(e.target.value)}
                    placeholder="Assigned Zone *"
                    className="px-3 py-2 rounded-xl border border-slate-300 bg-white"
                    required
                  />
                  <input
                    type="email"
                    value={newColEmail}
                    onChange={(e) => setNewColEmail(e.target.value)}
                    placeholder="Email (optional)"
                    className="px-3 py-2 rounded-xl border border-slate-300 bg-white"
                  />
                  <input
                    type="password"
                    value={newColPassword}
                    onChange={(e) => setNewColPassword(e.target.value)}
                    placeholder="Password (min 8 chars) *"
                    minLength={8}
                    className="px-3 py-2 rounded-xl border border-slate-300 bg-white"
                    required
                  />
                </div>
                <div className="flex justify-end gap-2">
                  <button
                    type="button"
                    onClick={() => setShowAddCollector(false)}
                    className="px-4 py-2 rounded-xl border border-slate-200 bg-white font-bold cursor-pointer"
                  >
                    Cancel
                  </button>
                  <button
                    type="submit"
                    disabled={isCreatingCollector}
                    className="px-5 py-2 rounded-xl bg-emerald-600 hover:bg-emerald-700 text-white font-bold cursor-pointer disabled:opacity-50"
                  >
                    {isCreatingCollector ? 'Creating...' : 'Create Approved Collector'}
                  </button>
                </div>
              </form>
            )}

            {/* Dedicated Collector Applications Section */}
            <div
              id="admin-collector-applications-section"
              className="rounded-2xl border border-slate-200 bg-slate-50/70 p-5 space-y-4 text-xs"
            >
              <div className="flex flex-col lg:flex-row lg:items-center justify-between gap-3 border-b border-slate-200 pb-3.5">
                <div className="space-y-0.5">
                  <div className="flex items-center gap-2">
                    <ClipboardList className="w-4 h-4 text-emerald-700" />
                    <h3 className="text-sm font-bold text-slate-900">
                      Collector Applications ({collectorAppSummary.total})
                    </h3>
                    {collectorAppSummary.pending > 0 && (
                      <span className="px-2 py-0.5 rounded bg-amber-100 text-amber-900 border border-amber-200 font-bold text-[10px]">
                        {collectorAppSummary.pending} Pending Review
                      </span>
                    )}
                  </div>
                  <p className="text-xs text-slate-500">
                    Review collector onboarding applications, approve eligible municipal collectors, or decline with a reason.
                  </p>
                </div>

                <div className="flex flex-wrap items-center gap-1.5">
                  <button
                    type="button"
                    id="btn-refresh-collector-apps"
                    onClick={loadCollectorApplications}
                    disabled={applicationsLoading}
                    className="px-3 py-1.5 rounded-lg text-[11px] font-bold bg-white border border-slate-200 text-slate-700 hover:bg-slate-100 inline-flex items-center gap-1.5 cursor-pointer disabled:opacity-50"
                  >
                    <RefreshCw className={`w-3 h-3 ${applicationsLoading ? 'animate-spin' : ''}`} />
                    <span>Refresh</span>
                  </button>
                  {(
                    [
                      { id: 'all', label: `All (${collectorAppSummary.total})` },
                      { id: 'pending', label: `Pending (${collectorAppSummary.pending})` },
                      { id: 'approved', label: `Approved (${collectorAppSummary.approved})` },
                      { id: 'rejected', label: `Rejected (${collectorAppSummary.rejected})` },
                    ] as const
                  ).map((tab) => (
                    <button
                      key={tab.id}
                      type="button"
                      id={`collector-apps-filter-${tab.id}`}
                      onClick={() => setApplicationFilter(tab.id)}
                      className={`px-3 py-1.5 rounded-lg text-[11px] font-bold transition-colors cursor-pointer ${
                        applicationFilter === tab.id
                          ? 'bg-slate-900 text-white'
                          : 'bg-white border border-slate-200 text-slate-700 hover:bg-slate-100'
                      }`}
                    >
                      {tab.label}
                    </button>
                  ))}
                </div>
              </div>

              {applicationsError && (
                <div className="p-3.5 rounded-xl border border-rose-200 bg-rose-50 text-rose-900 text-xs flex items-center justify-between gap-2">
                  <div className="flex items-center gap-2">
                    <AlertCircle className="w-4 h-4 text-rose-600 shrink-0" />
                    <span>{applicationsError}</span>
                  </div>
                  <button
                    type="button"
                    onClick={loadCollectorApplications}
                    className="px-3 py-1 rounded-lg bg-white border border-rose-200 text-rose-800 font-bold hover:bg-rose-100 cursor-pointer shrink-0"
                  >
                    Retry
                  </button>
                </div>
              )}

              {applicationsLoading && collectorApplications.length === 0 ? (
                <div className="p-8 rounded-2xl border border-slate-200 bg-white text-center space-y-2">
                  <RefreshCw className="w-5 h-5 text-emerald-600 animate-spin mx-auto" />
                  <p className="text-xs font-semibold text-slate-700">
                    Loading collector applications from database...
                  </p>
                </div>
              ) : filteredCollectorApplications.length === 0 ? (
                <div className="p-8 rounded-2xl border border-dashed border-slate-300 bg-white text-center space-y-1.5">
                  <ClipboardList className="w-6 h-6 text-slate-300 mx-auto" />
                  <p className="text-xs font-semibold text-slate-700">
                    {applicationFilter === 'all'
                      ? 'No collector applications recorded yet.'
                      : `No ${applicationFilter} collector applications.`}
                  </p>
                  <p className="text-[11px] text-slate-500">
                    When new applicants apply through the Collector Login &amp; Onboarding portal, their applications appear here in real time.
                  </p>
                </div>
              ) : (
                <div className="space-y-3">
                  {filteredCollectorApplications.map((app) => {
                    const isPending = app.status === 'pending';
                    const isApproved = app.status === 'approved';
                    const isBusy = busyApplicationId === app.id;
                    const isRejectOpen = rejectingAppId === app.id;

                    return (
                      <div
                        key={app.id}
                        id={`collector-application-${app.id}`}
                        className="p-4 rounded-2xl border border-slate-200 bg-white space-y-3"
                      >
                        <div className="flex flex-col md:flex-row md:items-center justify-between gap-3">
                          <div className="space-y-1.5">
                            <div className="flex items-center gap-2 flex-wrap">
                              <span className="text-sm font-bold text-slate-900">
                                {app.applicant_name}
                              </span>
                              <span
                                className={`px-2 py-0.5 rounded text-[10px] font-bold uppercase tracking-wide border ${
                                  isPending
                                    ? 'bg-amber-50 text-amber-800 border-amber-200'
                                    : isApproved
                                      ? 'bg-emerald-50 text-emerald-800 border-emerald-200'
                                      : 'bg-rose-50 text-rose-800 border-rose-200'
                                }`}
                              >
                                {app.status === 'pending'
                                  ? 'Pending'
                                  : app.status === 'approved'
                                    ? 'Approved'
                                    : 'Rejected'}
                              </span>
                              <span className="text-[10px] font-mono text-slate-400">
                                {app.id}
                              </span>
                            </div>

                            <div className="flex flex-wrap items-center gap-x-4 gap-y-1 text-xs text-slate-600">
                              <span className="font-mono font-semibold text-slate-800">
                                {app.phone_number}
                              </span>
                              <span className="inline-flex items-center gap-1">
                                <Mail className="w-3.5 h-3.5 text-slate-400" />
                                <span>{app.email || 'No email provided'}</span>
                              </span>
                              <span className="inline-flex items-center gap-1">
                                <MapPin className="w-3.5 h-3.5 text-emerald-600" />
                                <span className="font-semibold text-slate-800">
                                  Zone: {app.applied_zone}
                                </span>
                              </span>
                              <span className="inline-flex items-center gap-1 font-mono text-[11px] text-slate-500">
                                <Clock className="w-3.5 h-3.5 text-slate-400" />
                                <span>Applied: {new Date(app.created_at).toLocaleString()}</span>
                              </span>
                            </div>

                            {!isPending && (
                              <div className="text-[11px] text-slate-500 flex flex-wrap items-center gap-3 pt-0.5">
                                {app.decision_at && (
                                  <span className="font-mono">
                                    Reviewed: {new Date(app.decision_at).toLocaleString()}
                                  </span>
                                )}
                                {app.reviewed_by_admin_name && (
                                  <span>By: {app.reviewed_by_admin_name}</span>
                                )}
                              </div>
                            )}

                            {app.status === 'rejected' && app.rejection_reason && (
                              <div className="p-2.5 rounded-xl bg-rose-50 border border-rose-200 text-rose-900 text-xs">
                                <span className="font-bold">Rejection Reason: </span>
                                <span>{app.rejection_reason}</span>
                              </div>
                            )}
                          </div>

                          {isPending && (
                            <div className="flex items-center gap-2 shrink-0 self-start md:self-center">
                              <button
                                type="button"
                                id={`btn-approve-app-${app.id}`}
                                disabled={isBusy}
                                onClick={() => handleApproveApplication(app.id)}
                                className="px-4 py-2 rounded-xl bg-emerald-600 hover:bg-emerald-700 text-white font-bold text-xs inline-flex items-center gap-1.5 cursor-pointer disabled:opacity-50"
                              >
                                <CheckCircle2 className="w-3.5 h-3.5" />
                                <span>{isBusy ? 'Processing...' : 'APPROVE'}</span>
                              </button>
                              <button
                                type="button"
                                id={`btn-reject-app-${app.id}`}
                                disabled={isBusy}
                                onClick={() =>
                                  setRejectingAppId((prev) => (prev === app.id ? null : app.id))
                                }
                                className="px-4 py-2 rounded-xl border border-rose-300 bg-white hover:bg-rose-50 text-rose-700 font-bold text-xs inline-flex items-center gap-1.5 cursor-pointer disabled:opacity-50"
                              >
                                <XCircle className="w-3.5 h-3.5" />
                                <span>REJECT</span>
                              </button>
                            </div>
                          )}
                        </div>

                        {isPending && isRejectOpen && (
                          <div className="p-3.5 rounded-xl bg-rose-50/70 border border-rose-200 space-y-2.5">
                            <label className="block text-[11px] font-bold text-rose-900">
                              Rejection Reason (optional — sent to applicant notification)
                            </label>
                            <div className="flex flex-col sm:flex-row gap-2">
                              <input
                                type="text"
                                id={`input-reject-reason-${app.id}`}
                                value={rejectReasons[app.id] || ''}
                                onChange={(e) =>
                                  setRejectReasons((prev) => ({
                                    ...prev,
                                    [app.id]: e.target.value,
                                  }))
                                }
                                placeholder="e.g. Zone staffing currently full or incomplete credentials"
                                maxLength={500}
                                className="flex-1 px-3 py-2 rounded-xl border border-rose-200 bg-white text-xs text-slate-900"
                              />
                              <div className="flex items-center gap-2 shrink-0">
                                <button
                                  type="button"
                                  id={`btn-confirm-reject-app-${app.id}`}
                                  disabled={isBusy}
                                  onClick={() => handleRejectApplication(app.id)}
                                  className="px-4 py-2 rounded-xl bg-rose-600 hover:bg-rose-700 text-white font-bold text-xs cursor-pointer disabled:opacity-50"
                                >
                                  {isBusy ? 'Rejecting...' : 'Confirm Reject'}
                                </button>
                                <button
                                  type="button"
                                  onClick={() => setRejectingAppId(null)}
                                  className="px-3 py-2 rounded-xl border border-slate-200 bg-white text-slate-700 font-bold text-xs cursor-pointer"
                                >
                                  Cancel
                                </button>
                              </div>
                            </div>
                          </div>
                        )}
                      </div>
                    );
                  })}
                </div>
              )}
            </div>

            {/* Collector Live Performance Summary */}
            {allCollectors.length > 0 && (
              <div className="space-y-2.5">
                <h3 className="text-xs font-bold uppercase tracking-wider text-slate-500">
                  Collector Workload &amp; Performance
                </h3>
                <div className="grid grid-cols-1 sm:grid-cols-2 lg:grid-cols-3 gap-3 text-xs">
                  {allCollectors.map((col) => {
                    const colComplaints = complaints.filter((c) => c.assigned_collector_id === col.id);
                    const doneComplaints = colComplaints.filter((c) => c.status === 'Completed').length;
                    const activeColComplaints = colComplaints.filter((c) =>
                      ['Assigned', 'Accepted', 'In Progress'].includes(c.status)
                    ).length;
                    const doneBins = assignments.filter(
                      (a) => a.assigned_worker_id === col.id && a.status === 'COMPLETED'
                    ).length;
                    return (
                      <div
                        key={col.id}
                        className="p-3.5 rounded-2xl border border-slate-200 bg-slate-50/70 space-y-1.5"
                      >
                        <div className="flex items-center justify-between gap-2">
                          <span className="font-bold text-slate-900">{col.full_name}</span>
                          <span
                            className={`px-2 py-0.5 rounded text-[10px] font-bold border ${
                              (col.approval_status || 'approved') === 'approved' && col.is_active
                                ? 'bg-emerald-50 text-emerald-800 border-emerald-200'
                                : 'bg-amber-50 text-amber-800 border-amber-200'
                            }`}
                          >
                            {col.approval_status === 'pending'
                              ? 'Pending Approval'
                              : col.approval_status === 'rejected'
                                ? 'Rejected'
                                : col.is_active
                                  ? col.is_available
                                    ? 'On Duty'
                                    : 'Off Duty'
                                  : 'Deactivated'}
                          </span>
                        </div>
                        <div className="text-slate-500">
                          {col.assigned_zone} · {col.phone_number}
                        </div>
                        <div className="font-mono text-[11px] text-slate-700 pt-1">
                          Complaints: {doneComplaints} done / {activeColComplaints} active · Bins: {doneBins} cleared
                        </div>
                      </div>
                    );
                  })}
                </div>
              </div>
            )}

            {users.length === 0 ? (
              <p className="text-xs text-slate-500 py-8 text-center">No registered users yet.</p>
            ) : (
              <div className="overflow-x-auto">
                <table className="w-full text-left text-xs border-collapse">
                  <thead>
                    <tr className="border-b border-slate-200 text-slate-500 font-semibold">
                      <th className="py-3 px-3">Name &amp; Mobile</th>
                      <th className="py-3 px-3">Role</th>
                      <th className="py-3 px-3">Assigned Zone</th>
                      <th className="py-3 px-3">Shift Availability</th>
                      <th className="py-3 px-3">Approval &amp; Account Status</th>
                    </tr>
                  </thead>
                  <tbody className="divide-y divide-slate-100">
                    {users.map((u) => {
                      const draftZone = zoneDrafts[u.id] ?? u.assigned_zone;
                      const approval = u.approval_status || 'approved';
                      return (
                        <tr key={u.id}>
                          <td className="py-3 px-3">
                            <div className="font-bold text-slate-900">{u.full_name}</div>
                            <div className="font-mono text-slate-500">{u.phone_number}</div>
                          </td>
                          <td className="py-3 px-3">
                            <select
                              value={u.role}
                              disabled={u.id === user.id}
                              onChange={(e) =>
                                handleUpdateUser(u.id, { role: e.target.value as UserRole })
                              }
                              className="px-2.5 py-1.5 rounded-lg border border-slate-300 bg-white font-semibold disabled:opacity-60"
                            >
                              <option value="citizen">{t('roleCitizen')}</option>
                              <option value="collector">{t('roleCollector')}</option>
                              <option value="admin">{t('roleAdmin')}</option>
                            </select>
                          </td>
                          <td className="py-3 px-3">
                            <div className="flex items-center gap-1.5">
                              <input
                                type="text"
                                value={draftZone}
                                onChange={(e) =>
                                  setZoneDrafts((prev) => ({ ...prev, [u.id]: e.target.value }))
                                }
                                className="px-2.5 py-1.5 rounded-lg border border-slate-300 bg-white w-36"
                              />
                              {draftZone !== u.assigned_zone && (
                                <button
                                  type="button"
                                  onClick={() => handleUpdateUser(u.id, { assignedZone: draftZone })}
                                  className="px-2 py-1.5 rounded-lg bg-emerald-600 text-white font-bold cursor-pointer"
                                >
                                  Save
                                </button>
                              )}
                            </div>
                          </td>
                          <td className="py-3 px-3">
                            <button
                              type="button"
                              onClick={() =>
                                handleUpdateUser(u.id, { isAvailable: !Boolean(u.is_available) })
                              }
                              className={`px-3 py-1 rounded-lg font-bold border cursor-pointer ${
                                u.is_available
                                  ? 'bg-emerald-50 text-emerald-800 border-emerald-200'
                                  : 'bg-slate-100 text-slate-600 border-slate-200'
                              }`}
                            >
                              {u.is_available ? 'Available' : 'Unavailable'}
                            </button>
                          </td>
                          <td className="py-3 px-3">
                            <div className="flex items-center gap-1.5 flex-wrap">
                              {approval === 'pending' && (
                                <>
                                  <button
                                    type="button"
                                    onClick={() =>
                                      handleUpdateUser(u.id, { approvalStatus: 'approved', isActive: true })
                                    }
                                    className="px-2.5 py-1 rounded-lg bg-emerald-600 text-white font-bold cursor-pointer"
                                  >
                                    Approve
                                  </button>
                                  <button
                                    type="button"
                                    onClick={() =>
                                      handleUpdateUser(u.id, { approvalStatus: 'rejected', isActive: false })
                                    }
                                    className="px-2.5 py-1 rounded-lg border border-rose-300 text-rose-700 font-bold cursor-pointer"
                                  >
                                    Reject
                                  </button>
                                </>
                              )}
                              {approval !== 'pending' && (
                                <button
                                  type="button"
                                  disabled={u.id === user.id}
                                  onClick={() =>
                                    handleUpdateUser(u.id, {
                                      isActive: !Boolean(u.is_active),
                                      approvalStatus: !Boolean(u.is_active) ? 'approved' : approval,
                                    })
                                  }
                                  className={`px-3 py-1 rounded-lg font-bold border cursor-pointer disabled:opacity-60 ${
                                    u.is_active && approval === 'approved'
                                      ? 'bg-slate-50 text-slate-800 border-slate-200'
                                      : 'bg-rose-50 text-rose-800 border-rose-200'
                                  }`}
                                >
                                  {approval === 'rejected'
                                    ? 'Rejected (Reactivate)'
                                    : u.is_active
                                      ? 'Active'
                                      : 'Deactivated'}
                                </button>
                              )}
                            </div>
                          </td>
                        </tr>
                      );
                    })}
                  </tbody>
                </table>
              </div>
            )}
          </div>
        </div>
      )}

      {/* TAB 5: CITIZEN COMPLAINTS & COLLECTION LOCATIONS */}
      {activeTab === 'complaints' && (
        <div className="space-y-6">
          {/* Monitoring Metrics Summary */}
          <div className="grid grid-cols-2 sm:grid-cols-3 lg:grid-cols-6 gap-3 text-xs">
            <div className="bg-white rounded-2xl border border-slate-200 p-3.5">
              <div className="text-slate-500 font-semibold">Total</div>
              <div className="text-2xl font-black font-mono text-slate-900">{complaintStats.total}</div>
            </div>
            <div className="bg-white rounded-2xl border border-amber-200 p-3.5">
              <div className="text-amber-800 font-semibold">New / Unassigned</div>
              <div className="text-2xl font-black font-mono text-amber-800">
                {complaintStats.newSubmitted} / {complaintStats.pendingUnassigned}
              </div>
            </div>
            <div className="bg-white rounded-2xl border border-blue-200 p-3.5">
              <div className="text-blue-800 font-semibold">Assigned / Accepted</div>
              <div className="text-2xl font-black font-mono text-blue-800">
                {complaintStats.assigned} / {complaintStats.accepted}
              </div>
            </div>
            <div className="bg-white rounded-2xl border border-slate-200 p-3.5">
              <div className="text-slate-700 font-semibold">In Progress</div>
              <div className="text-2xl font-black font-mono text-slate-900">{complaintStats.inProgress}</div>
            </div>
            <div className="bg-white rounded-2xl border border-emerald-200 p-3.5">
              <div className="text-emerald-800 font-semibold">Completed</div>
              <div className="text-2xl font-black font-mono text-emerald-700">{complaintStats.completed}</div>
            </div>
            <div className="bg-white rounded-2xl border border-orange-200 p-3.5">
              <div className="text-orange-800 font-semibold">Issues / Overdue</div>
              <div className="text-2xl font-black font-mono text-orange-700">
                {complaintStats.reportedIssue} / {complaintStats.overdue}
              </div>
            </div>
          </div>

          <div className="bg-white rounded-3xl border border-slate-200 p-6 space-y-4">
            <div className="flex flex-col md:flex-row md:items-center justify-between gap-3">
              <div>
                <h2 className="text-lg font-bold text-slate-900">
                  {t('adminTabComplaints')} ({complaints.length})
                </h2>
                <p className="text-xs text-slate-500">
                  Collectors: {complaintStats.availableCollectors} available · {complaintStats.busyCollectors} busy
                </p>
              </div>
              <div className="flex flex-wrap gap-1.5">
                {[
                  { id: 'ALL', label: `All (${complaints.length})` },
                  { id: 'Submitted', label: `New (${complaintStats.newSubmitted})` },
                  { id: 'Assigned', label: `Assigned (${complaintStats.assigned})` },
                  { id: 'Accepted', label: `Accepted (${complaintStats.accepted})` },
                  { id: 'In Progress', label: `In Progress (${complaintStats.inProgress})` },
                  { id: 'Reported Issue', label: `Issues (${complaintStats.reportedIssue})` },
                  { id: 'Completed', label: `Completed (${complaintStats.completed})` },
                  { id: 'Cancelled', label: `Cancelled (${complaintStats.cancelled})` },
                ].map((f) => (
                  <button
                    key={f.id}
                    type="button"
                    onClick={() => setComplaintStatusFilter(f.id)}
                    className={`px-2.5 py-1 rounded-lg text-[11px] font-bold cursor-pointer ${
                      complaintStatusFilter === f.id
                        ? 'bg-slate-900 text-white'
                        : 'bg-slate-100 text-slate-700 hover:bg-slate-200'
                    }`}
                  >
                    {f.label}
                  </button>
                ))}
              </div>
            </div>

            {complaints.filter((c) =>
              complaintStatusFilter === 'ALL' ? true : c.status === complaintStatusFilter
            ).length === 0 ? (
              <p className="text-xs text-slate-500 py-6 text-center">{t('citizenNoComplaints')}</p>
            ) : (
              <div className="space-y-3">
                {complaints
                  .filter((c) =>
                    complaintStatusFilter === 'ALL' ? true : c.status === complaintStatusFilter
                  )
                  .map((c) => {
                    const isExpanded = expandedComplaintId === c.id;
                    const draftPrio = complaintPriorityDrafts[c.id] || c.priority || 'Medium';

                    return (
                      <div
                        key={c.id}
                        className="p-4 rounded-2xl border border-slate-200 bg-slate-50/70 space-y-3 text-xs"
                      >
                        <div className="flex flex-col lg:flex-row lg:items-center justify-between gap-4">
                          <div className="flex items-start gap-3.5 min-w-0">
                            {c.photo_data_url && (
                              <img
                                src={c.photo_data_url}
                                alt={c.title}
                                className="w-16 h-16 rounded-xl object-cover border border-slate-200 shrink-0 bg-white"
                              />
                            )}
                            <div className="space-y-1 min-w-0">
                              <div className="flex items-center gap-2 flex-wrap">
                                <span className="font-mono font-bold text-slate-900">{c.id}</span>
                                <span
                                  className={`px-2 py-0.5 rounded border font-bold ${
                                    c.status === 'Completed'
                                      ? 'bg-emerald-50 border-emerald-200 text-emerald-800'
                                      : c.status === 'In Progress'
                                        ? 'bg-slate-900 border-slate-900 text-white'
                                        : c.status === 'Reported Issue'
                                          ? 'bg-orange-50 border-orange-200 text-orange-800'
                                          : c.status === 'Cancelled'
                                            ? 'bg-slate-200 border-slate-300 text-slate-700'
                                            : c.status === 'Assigned'
                                              ? 'bg-amber-50 border-amber-200 text-amber-800'
                                              : c.status === 'Accepted'
                                                ? 'bg-blue-50 border-blue-200 text-blue-800'
                                                : 'bg-white border-slate-200 text-slate-800'
                                  }`}
                                >
                                  {c.status}
                                </span>
                                <span className="px-2 py-0.5 rounded bg-white border border-slate-200 font-bold text-slate-700">
                                  Priority: {c.priority || 'Medium'}
                                </span>
                              </div>
                              <div className="text-sm font-bold text-slate-900">{c.title}</div>
                              <div className="text-slate-600">
                                {c.citizen_name} ({c.citizen_phone}) · {c.waste_category} · {c.location_text} ({c.zone})
                              </div>
                              {c.latitude !== null && c.longitude !== null && (
                                <div className="font-mono text-[11px] text-slate-500 tabular-nums">
                                  GPS: {c.latitude.toFixed(6)}, {c.longitude.toFixed(6)}
                                  {c.gps_accuracy_meters !== null && c.gps_accuracy_meters !== undefined
                                    ? ` (±${Number(c.gps_accuracy_meters).toFixed(1)}m)`
                                    : ''}
                                </div>
                              )}
                              {c.assigned_collector_name && (
                                <div className="text-slate-700 font-semibold">
                                  Assigned Collector: {c.assigned_collector_name} ({c.assigned_collector_phone})
                                </div>
                              )}
                              {c.rejected_reason && (
                                <div
                                  className={`font-semibold ${
                                    c.status === 'Reported Issue' ? 'text-orange-800' : 'text-rose-700'
                                  }`}
                                >
                                  {c.status === 'Reported Issue'
                                    ? `Field issue note: ${c.rejected_reason}`
                                    : c.status === 'Cancelled'
                                      ? `Cancellation note: ${c.rejected_reason}`
                                      : `Previous decline note: ${c.rejected_reason}`}
                                </div>
                              )}
                            </div>
                          </div>

                          <div className="flex flex-wrap items-center gap-2 shrink-0">
                            {!['Completed', 'Cancelled'].includes(c.status) && (
                              <>
                                <select
                                  value={draftPrio}
                                  onChange={(e) =>
                                    setComplaintPriorityDrafts((prev) => ({
                                      ...prev,
                                      [c.id]: e.target.value as ComplaintPriority,
                                    }))
                                  }
                                  aria-label="Priority"
                                  className="px-2.5 py-1.5 rounded-lg border border-slate-300 bg-white text-xs font-semibold"
                                >
                                  <option value="Low">Low</option>
                                  <option value="Medium">Medium</option>
                                  <option value="High">High</option>
                                  <option value="Critical">Critical</option>
                                </select>
                                <select
                                  value={c.assigned_collector_id || ''}
                                  onChange={(e) => handleAssignComplaint(c.id, e.target.value, draftPrio)}
                                  className="px-2.5 py-1.5 rounded-lg border border-slate-300 bg-white text-xs font-semibold"
                                >
                                  <option value="">
                                    {c.assigned_collector_id ? 'Reassign Collector...' : t('adminSelectCollector')}
                                  </option>
                                  {activeWorkers.map((col) => {
                                    const activeCount = complaints.filter(
                                      (comp) =>
                                        comp.assigned_collector_id === col.id &&
                                        ['Assigned', 'Accepted', 'In Progress', 'Reported Issue'].includes(
                                          comp.status
                                        )
                                    ).length;
                                    return (
                                      <option key={col.id} value={col.id}>
                                        {col.full_name} ({col.assigned_zone}) · {activeCount} active ·{' '}
                                        {col.is_available ? 'Avail' : 'Busy'}
                                      </option>
                                    );
                                  })}
                                </select>
                                <button
                                  type="button"
                                  onClick={() =>
                                    setCancelDraftId((prev) => (prev === c.id ? null : c.id))
                                  }
                                  className="px-2.5 py-1.5 rounded-lg border border-rose-300 text-rose-700 hover:bg-rose-50 font-bold cursor-pointer"
                                >
                                  Cancel
                                </button>
                              </>
                            )}
                            {c.status === 'Completed' && (
                              <span className="text-emerald-700 font-bold">
                                Collected by {c.assigned_collector_name}
                              </span>
                            )}
                            <button
                              type="button"
                              onClick={() => setExpandedComplaintId(isExpanded ? null : c.id)}
                              className="px-2.5 py-1.5 rounded-lg border border-slate-200 bg-white hover:bg-slate-100 text-slate-700 font-bold inline-flex items-center gap-1 cursor-pointer"
                            >
                              {isExpanded ? <ChevronUp className="w-3.5 h-3.5" /> : <ChevronDown className="w-3.5 h-3.5" />}
                              <span>Details</span>
                            </button>
                          </div>
                        </div>

                        {cancelDraftId === c.id && !['Completed', 'Cancelled'].includes(c.status) && (
                          <div className="p-3 rounded-xl bg-rose-50 border border-rose-200 flex flex-col sm:flex-row items-stretch sm:items-center gap-2">
                            <input
                              type="text"
                              value={cancelReasons[c.id] || ''}
                              onChange={(e) =>
                                setCancelReasons((prev) => ({ ...prev, [c.id]: e.target.value }))
                              }
                              placeholder="Reason for cancellation (e.g. Duplicate report, invalid address)..."
                              className="flex-1 px-3 py-1.5 rounded-lg border border-rose-300 bg-white text-xs"
                            />
                            <div className="flex items-center gap-2">
                              <button
                                type="button"
                                onClick={() => handleCancelComplaint(c.id)}
                                className="px-3 py-1.5 rounded-lg bg-rose-600 hover:bg-rose-700 text-white font-bold cursor-pointer"
                              >
                                Confirm Cancel
                              </button>
                              <button
                                type="button"
                                onClick={() => setCancelDraftId(null)}
                                className="px-3 py-1.5 rounded-lg border border-slate-200 bg-white text-slate-700 font-bold cursor-pointer"
                              >
                                Keep
                              </button>
                            </div>
                          </div>
                        )}

                        {isExpanded && (
                          <div className="pt-3 border-t border-slate-200 space-y-3">
                            {c.description && <p className="text-slate-700">{c.description}</p>}
                            {c.photo_metadata && (
                              <div className="p-3 rounded-xl bg-white border border-slate-200 space-y-1 text-[11px]">
                                <div className="flex flex-wrap items-center justify-between gap-2">
                                  <span className="font-bold text-slate-900">
                                    Photo Metadata:{' '}
                                    {c.photo_metadata.source === 'camera'
                                      ? 'Live Camera Capture'
                                      : 'Gallery Photo'}
                                  </span>
                                  <span className="font-mono text-slate-500">
                                    {c.photo_metadata.captureDate} · {c.photo_metadata.captureTime}
                                  </span>
                                </div>
                                {c.photo_metadata.latitude !== null && c.photo_metadata.longitude !== null ? (
                                  <div className="font-mono text-emerald-800 tabular-nums">
                                    Photo GPS: {c.photo_metadata.latitude.toFixed(6)},{' '}
                                    {c.photo_metadata.longitude.toFixed(6)}
                                    {c.photo_metadata.accuracyMeters !== null
                                      ? ` (±${c.photo_metadata.accuracyMeters.toFixed(1)}m)`
                                      : ''}
                                  </div>
                                ) : (
                                  <div className="text-amber-800">
                                    {c.photo_metadata.gpsNote || 'GPS tagging unavailable for this photo.'}
                                  </div>
                                )}
                                {c.photo_metadata.locationAddress && (
                                  <div className="text-slate-600">
                                    Tagged Address: {c.photo_metadata.locationAddress}
                                  </div>
                                )}
                              </div>
                            )}
                            {(c.before_photo_url || c.completion_photo_url) && (
                              <div className="grid grid-cols-1 sm:grid-cols-2 gap-3">
                                {c.before_photo_url && (
                                  <div className="space-y-1">
                                    <span className="text-[10px] font-bold uppercase text-slate-500">
                                      Before Pickup Proof
                                    </span>
                                    <img
                                      src={c.before_photo_url}
                                      alt="Before pickup"
                                      className="w-full h-36 object-cover rounded-xl border border-slate-200 bg-white"
                                    />
                                  </div>
                                )}
                                {c.completion_photo_url && (
                                  <div className="space-y-1">
                                    <span className="text-[10px] font-bold uppercase text-emerald-700">
                                      After Pickup Proof
                                    </span>
                                    <img
                                      src={c.completion_photo_url}
                                      alt="After pickup"
                                      className="w-full h-36 object-cover rounded-xl border border-emerald-200 bg-white"
                                    />
                                  </div>
                                )}
                              </div>
                            )}
                            {c.completion_notes && (
                              <div className="p-2.5 rounded-xl bg-white border border-slate-200 text-slate-700">
                                Completion notes: {c.completion_notes}
                              </div>
                            )}
                            {c.status_history && c.status_history.length > 0 && (
                              <div className="space-y-1.5">
                                <div className="font-bold text-slate-800">Audit Timeline</div>
                                {c.status_history.map((h) => (
                                  <div
                                    key={h.id}
                                    className="flex items-start justify-between gap-2 text-[11px] bg-white p-2 rounded-lg border border-slate-200"
                                  >
                                    <div>
                                      <span className="font-bold text-slate-900">{h.new_status}</span>
                                      {' · '}
                                      <span>{h.changed_by_name || h.changed_by_role}</span>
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

          <form
            onSubmit={handleAddLocation}
            className="bg-white rounded-3xl border border-slate-200 p-6 space-y-4 text-xs"
          >
            <h2 className="text-base font-bold text-slate-900 flex items-center gap-2">
              <Plus className="w-4 h-4 text-emerald-600" />
              <span>{t('adminAddLocation')}</span>
            </h2>
            <div className="grid grid-cols-1 sm:grid-cols-2 lg:grid-cols-5 gap-3">
              <input
                type="text"
                value={newLocName}
                onChange={(e) => setNewLocName(e.target.value)}
                placeholder={t('adminLocName')}
                className="px-3 py-2 rounded-xl border border-slate-300"
                required
              />
              <input
                type="text"
                value={newLocZone}
                onChange={(e) => setNewLocZone(e.target.value)}
                placeholder="Zone (e.g. Zone A)"
                className="px-3 py-2 rounded-xl border border-slate-300"
                required
              />
              <input
                type="text"
                value={newLocLat}
                onChange={(e) => setNewLocLat(e.target.value)}
                placeholder="Latitude (e.g. 12.9716)"
                className="px-3 py-2 rounded-xl border border-slate-300 font-mono"
                required
              />
              <input
                type="text"
                value={newLocLng}
                onChange={(e) => setNewLocLng(e.target.value)}
                placeholder="Longitude (e.g. 77.5946)"
                className="px-3 py-2 rounded-xl border border-slate-300 font-mono"
                required
              />
              <input
                type="number"
                min={1}
                value={newLocBinCount}
                onChange={(e) => setNewLocBinCount(e.target.value)}
                placeholder="Bin Count"
                className="px-3 py-2 rounded-xl border border-slate-300 font-mono"
              />
            </div>
            <button
              type="submit"
              className="px-4 py-2 rounded-xl bg-emerald-600 hover:bg-emerald-700 text-white font-bold cursor-pointer"
            >
              {t('adminSaveLoc')}
            </button>
          </form>

          {locations.length > 0 && (
            <div className="bg-white rounded-3xl border border-slate-200 p-6 grid grid-cols-1 md:grid-cols-2 gap-4">
              {locations.map((loc) => (
                <div
                  key={loc.id}
                  className="p-4 rounded-2xl border border-slate-200 flex items-center justify-between gap-3 text-xs"
                >
                  <div>
                    <h3 className="font-bold text-slate-900">{loc.name}</h3>
                    <p className="text-slate-500">{loc.zone}</p>
                    <p className="font-mono text-[11px] text-slate-400 tabular-nums mt-0.5">
                      {loc.latitude.toFixed(4)}, {loc.longitude.toFixed(4)}
                    </p>
                  </div>
                  <button
                    type="button"
                    onClick={() => handleToggleLocation(loc.id, loc.active)}
                    className={`px-3 py-1.5 rounded-lg font-bold border cursor-pointer ${
                      loc.active
                        ? 'bg-emerald-50 text-emerald-800 border-emerald-200'
                        : 'bg-slate-100 text-slate-600 border-slate-200'
                    }`}
                  >
                    {loc.active ? 'Active' : 'Disabled'}
                  </button>
                </div>
              ))}
            </div>
          )}
        </div>
      )}

      {/* TAB 6: MONTHLY PDF REPORTS */}
      {activeTab === 'reports' && <AdminMonthlyReportPanel />}
    </div>
  );
};
