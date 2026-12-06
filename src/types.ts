export type Page =
  | 'home'
  | 'classifier'
  | 'monitor'
  | 'notifications'
  | 'dashboard'
  | 'education'
  | 'auth'
  | 'citizen'
  | 'collector'
  | 'collector-auth'
  | 'admin';

export type LanguageCode = 'en' | 'kn' | 'hi';

export type UserRole = 'citizen' | 'collector' | 'admin';
export type ApprovalStatus = 'pending' | 'approved' | 'rejected';

export interface AuthUser {
  id: string;
  phoneNumber: string;
  email?: string | null;
  fullName: string;
  role: UserRole;
  assignedZone: string;
  isAvailable: boolean;
  isActive: boolean;
  approvalStatus?: ApprovalStatus;
  languagePref: LanguageCode;
  createdAt: number;
}

export type WasteCategory =
  | 'Plastic'
  | 'Paper'
  | 'Metal'
  | 'Glass'
  | 'Organic/Wet Waste'
  | 'Other';

export type RecommendedBin =
  | 'Plastic/Recyclable Bin'
  | 'Paper Bin'
  | 'Metal Bin'
  | 'Glass Bin'
  | 'Wet Waste Bin'
  | 'Dry Waste / Other Bin';

export type CapacitySource = 'sensor' | 'manual' | 'estimated' | 'unmeasured';
export type MonitoringMethod = 'iot' | 'manual';
export type SensorStatus = 'online' | 'offline' | 'stale' | 'unconfigured';
export type BinOperationalStatus = 'active' | 'inactive' | 'maintenance';

export interface RegisteredBin {
  id: string;
  bin_id: string;
  bin_name: string;
  waste_category: WasteCategory;
  location: string;
  zone: string;
  ward?: string;
  latitude: number | null;
  longitude: number | null;
  current_capacity: number;
  capacity_source: CapacitySource;
  monitoring_method: MonitoringMethod;
  sensor_id: string | null;
  sensor_status: SensorStatus;
  last_sensor_heartbeat: number | null;
  last_capacity_update: number | null;
  operational_status: BinOperationalStatus;
  last_collection_at: number | null;
  assigned_worker_id: string | null;
  assigned_worker_name?: string | null;
  assigned_worker_zone?: string | null;
  active_assignment_id?: string | null;
  active_assignment_status?: AssignmentStatus | null;
  active_assignment_worker_id?: string | null;
  active_assignment_worker_name?: string | null;
  status_label?: 'Normal' | 'Almost Full' | 'Full' | string;
  recommended_action?: string;
  created_at: number;
  updated_at: number;
}

export interface CapacityReading {
  id: string;
  bin_id: string;
  source_type: 'sensor' | 'manual' | 'estimated';
  capacity_percentage: number;
  sensor_id: string | null;
  worker_id: string | null;
  worker_name?: string | null;
  photo_url: string | null;
  notes: string | null;
  is_valid: number;
  recorded_at: number;
  location?: string;
  waste_category?: WasteCategory;
}

export interface SuggestedBinSummary {
  binId: string;
  binName: string;
  location: string;
  zone?: string;
  currentCapacity: number;
}

export interface WasteClassificationResult {
  id: string;
  userId?: string | null;
  timestamp: number;
  category: WasteCategory;
  confidence: number;
  recommendedBin: string;
  recyclingRecommendation: string;
  environmentalTip: string;
  explanation?: string;
  imageUrl: string;
  itemName?: string;
  suggestedBin?: SuggestedBinSummary | null;
}

export interface BinAnalysisResult {
  id: string;
  timestamp: number;
  fillPercentage: number;
  status: string;
  action: string;
  isClearBinView: boolean;
  capacitySource: 'estimated';
  sourceLabel: string;
  persistedToBin?: boolean;
  message?: string;
  imageUrl?: string;
}

export type AssignmentStatus =
  | 'PENDING'
  | 'ASSIGNED'
  | 'ACCEPTED'
  | 'IN_PROGRESS'
  | 'COMPLETED'
  | 'CANCELLED';

export type AssignmentPriority = 'Critical' | 'High' | 'Medium' | 'Low';

export interface CollectionAssignment {
  id: string;
  bin_id: string;
  assigned_worker_id: string | null;
  assigned_by_admin_id: string | null;
  priority: AssignmentPriority;
  status: AssignmentStatus;
  notes: string | null;
  assigned_at: number;
  accepted_at: number | null;
  started_at: number | null;
  completed_at: number | null;
  bin_name?: string;
  waste_category?: WasteCategory;
  location?: string;
  zone?: string;
  ward?: string;
  current_capacity?: number;
  capacity_source?: CapacitySource;
  monitoring_method?: MonitoringMethod;
  latitude?: number | null;
  longitude?: number | null;
  sensor_status?: SensorStatus;
  worker_name?: string | null;
  worker_phone?: string | null;
  worker_zone?: string | null;
  assigned_by_name?: string | null;
  before_photo_url?: string | null;
  after_photo_url?: string | null;
  capacity_before?: number | null;
  actual_remaining_capacity?: number | null;
  history_remarks?: string | null;
}

export interface CollectionHistoryRecord {
  id: string;
  assignment_id: string;
  bin_id: string;
  worker_id: string;
  before_photo_url: string;
  after_photo_url: string;
  capacity_before: number;
  actual_remaining_capacity: number;
  remarks: string | null;
  started_at: number | null;
  completed_at: number;
  created_at: number;
  bin_name?: string;
  waste_category?: WasteCategory;
  location?: string;
  zone?: string;
  worker_name?: string;
}

export type OperationalNotificationType =
  | 'ALMOST_FULL'
  | 'CRITICAL_FULL_BIN'
  | 'SENSOR_OFFLINE'
  | 'COLLECTION_ASSIGNED'
  | 'COLLECTION_COMPLETED'
  | 'BIN_CLEARED'
  | 'COMPLAINT_UPDATE'
  | 'NEW_COMPLAINT'
  | 'COMPLAINT_ASSIGNED'
  | 'COMPLAINT_ACCEPTED'
  | 'COMPLAINT_REJECTED'
  | 'COMPLAINT_IN_PROGRESS'
  | 'COMPLAINT_COMPLETED'
  | 'COMPLAINT_ISSUE_REPORTED'
  | 'COMPLAINT_CANCELLED'
  | 'COMPLAINT_REASSIGNED'
  | 'COLLECTOR_APPLICATION'
  | 'COLLECTOR_APPLICATION_APPROVED'
  | 'COLLECTOR_APPLICATION_REJECTED';

export interface CollectorApplication {
  id: string;
  applicant_id: string;
  applicant_name: string;
  phone_number: string;
  email: string | null;
  applied_zone: string;
  status: ApprovalStatus;
  reviewed_by_admin_id: string | null;
  reviewed_by_admin_name: string | null;
  rejection_reason: string | null;
  decision_at: number | null;
  created_at: number;
  updated_at: number;
}

export interface CollectorApplicationSummary {
  total: number;
  pending: number;
  approved: number;
  rejected: number;
}

export type NotificationPriority = 'Critical' | 'High' | 'Warning' | 'Info';
export type NotificationStatus = 'ACTIVE' | 'RESOLVED';

export interface OperationalNotification {
  id: string;
  bin_id: string | null;
  location: string | null;
  waste_category: string | null;
  capacity_reading: number | null;
  notification_type: OperationalNotificationType;
  priority: NotificationPriority;
  title: string;
  message: string;
  target_role: 'admin' | 'collector' | 'citizen' | 'all';
  target_user_id: string | null;
  related_assignment_id: string | null;
  complaint_id: string | null;
  status: NotificationStatus;
  is_read: number;
  read_at?: number | null;
  created_at: number;
  resolved_at: number | null;
  // Joined complaint payload for instant interactive rendering
  complaint_title?: string | null;
  complaint_description?: string | null;
  complaint_waste_category?: string | null;
  complaint_photo_url?: string | null;
  complaint_location?: string | null;
  complaint_priority?: ComplaintPriority | null;
  complaint_status?: ComplaintStatus | null;
  complaint_completion_photo_url?: string | null;
}

export interface NotificationSummary {
  total: number;
  unread: number;
  read: number;
  critical: number;
  warning: number;
  resolved: number;
}

export interface AuditLogEntry {
  id: string;
  actor_user_id: string | null;
  actor_role: string;
  actor_name?: string | null;
  action: string;
  entity_type: string;
  entity_id: string;
  details: string;
  created_at: number;
}

export type ComplaintStatus =
  | 'Submitted'
  | 'Assigned'
  | 'Accepted'
  | 'In Progress'
  | 'Completed'
  | 'Rejected'
  | 'Cancelled'
  | 'Reported Issue';

export interface AdminComplaintMonitoringStats {
  total: number;
  newSubmitted: number;
  pendingUnassigned: number;
  assigned: number;
  accepted: number;
  inProgress: number;
  completed: number;
  reportedIssue: number;
  cancelled: number;
  overdue: number;
  availableCollectors: number;
  busyCollectors: number;
}

export type ComplaintPriority = 'Critical' | 'High' | 'Medium' | 'Low';

export interface ComplaintStatusHistoryItem {
  id: string;
  complaint_id: string;
  previous_status: string | null;
  new_status: string;
  changed_by_user_id: string | null;
  changed_by_name: string | null;
  changed_by_role: string;
  notes: string | null;
  photo_url: string | null;
  created_at: number;
}

export type PhotoCaptureSource = 'camera' | 'gallery';

export type PhotoGpsStatus =
  | 'live_captured'
  | 'current_location_for_gallery'
  | 'permission_denied'
  | 'gps_unavailable'
  | 'not_captured';

export interface PhotoGpsMetadata {
  source: PhotoCaptureSource;
  gpsStatus: PhotoGpsStatus;
  gpsNote?: string | null;
  latitude: number | null;
  longitude: number | null;
  accuracyMeters: number | null;
  capturedAt: number;
  captureDate: string;
  captureTime: string;
  locationAddress: string | null;
}

export interface WasteComplaint {
  id: string;
  citizen_id: string;
  citizen_name: string;
  citizen_phone: string;
  title: string;
  waste_category: string;
  description: string;
  location_text: string;
  latitude: number | null;
  longitude: number | null;
  gps_accuracy_meters?: number | null;
  zone: string;
  priority: ComplaintPriority;
  photo_data_url: string | null;
  photo_metadata?: PhotoGpsMetadata | null;
  status: ComplaintStatus;
  assigned_collector_id: string | null;
  assigned_collector_name: string | null;
  assigned_collector_phone: string | null;
  before_photo_url: string | null;
  completion_photo_url: string | null;
  completion_notes: string | null;
  rejected_reason: string | null;
  created_at: number;
  updated_at: number;
  accepted_at?: number | null;
  started_at?: number | null;
  completed_at: number | null;
  status_history?: ComplaintStatusHistoryItem[];
}

export interface CollectionLocation {
  id: string;
  name: string;
  zone: string;
  latitude: number;
  longitude: number;
  bin_count: number;
  active: number;
  created_at: number;
}

export interface MonthlyBinEfficiencyItem {
  binId: string;
  binName: string;
  location: string;
  zone: string;
  category: string;
  currentFillPercentage: number;
  currentStatus: string;
  capacitySource: CapacitySource;
  almostFullAlerts: number;
  criticalAlerts: number;
  totalAlerts: number;
  collectionsTriggered: number;
  collectionsCompleted: number;
  avgTurnaroundMinutes: number | null;
  efficiencyScore: number;
  efficiencyRating: string;
}

export interface MonthlyCategoryBreakdownItem {
  category: string;
  scansCount: number;
  complaintsCount: number;
  completedComplaints: number;
  binTasksTriggered: number;
  binTasksCompleted: number;
  alertsCount: number;
  completionRate: number;
}

export interface MonthlyZoneBreakdownItem {
  zone: string;
  binCount: number;
  avgFillPercentage: number;
  complaintsCount: number;
  completedComplaints: number;
  binCollectionsTriggered: number;
  binCollectionsCompleted: number;
  alertsCount: number;
}

export interface MonthlyCollectorPerfItem {
  collectorId: string;
  fullName: string;
  assignedZone: string;
  isAvailable: boolean;
  binTasksAssigned: number;
  binTasksCompleted: number;
  complaintsAssigned: number;
  complaintsCompleted: number;
  totalCompleted: number;
  avgTurnaroundMinutes: number | null;
}

export interface MonthlyCompletedCollectionItem {
  taskId: string;
  binId: string;
  binName: string;
  category: string;
  location: string;
  collectorName: string;
  triggeredAt: number;
  completedAt: number | null;
  turnaroundMinutes: number | null;
  actualRemainingCapacity: number | null;
  completionNotes: string;
}

export interface MonthlyAdminReport {
  month: string;
  monthLabel: string;
  generatedAt: number;
  generatedBy: string;
  summary: {
    totalScans: number;
    totalReadingsRecorded: number;
    totalComplaints: number;
    completedComplaints: number;
    activeComplaints: number;
    complaintCompletionRate: number;
    totalBinTasks: number;
    completedBinTasks: number;
    activeBinTasks: number;
    binTaskCompletionRate: number;
    combinedCompletionRate: number;
    avgBinDispatchMinutes: number | null;
    avgBinTurnaroundMinutes: number | null;
    avgComplaintResolutionHours: number | null;
    totalAlerts: number;
    almostFullAlerts: number;
    criticalAlerts: number;
    resolvedAlerts: number;
    alertResolutionRate: number;
    fleetAvgFillPercentage: number;
    totalBins: number;
  };
  binEfficiency: MonthlyBinEfficiencyItem[];
  categoryBreakdown: MonthlyCategoryBreakdownItem[];
  zoneBreakdown: MonthlyZoneBreakdownItem[];
  collectorPerformance: MonthlyCollectorPerfItem[];
  recentCompletedCollections: MonthlyCompletedCollectionItem[];
}
