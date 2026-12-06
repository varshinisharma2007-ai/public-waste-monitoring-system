import 'dotenv/config';
import express, { Request, Response, NextFunction } from 'express';
import path from 'path';
import crypto from 'node:crypto';
import { GoogleGenAI, Type } from '@google/genai';
import { createServer as createViteServer } from 'vite';
import db, { hashValue, hashPassword, verifyPassword, DbUser } from './server/db.ts';

type WasteCategory =
  | 'Plastic'
  | 'Paper'
  | 'Metal'
  | 'Glass'
  | 'Organic/Wet Waste'
  | 'Other';

const BIN_MAP: Record<WasteCategory, string> = {
  Plastic: 'Plastic/Recyclable Bin',
  Paper: 'Paper Bin',
  Metal: 'Metal Bin',
  Glass: 'Glass Bin',
  'Organic/Wet Waste': 'Wet Waste Bin',
  Other: 'Dry Waste / Other Bin',
};

const VALID_CATEGORIES: WasteCategory[] = [
  'Plastic',
  'Paper',
  'Metal',
  'Glass',
  'Organic/Wet Waste',
  'Other',
];

const GEMINI_VISION_MODELS = ['gemini-4-hydrogen', 'gemini-3.1-flash-lite'] as const;

let aiClient: GoogleGenAI | null = null;

function getGenAI(): GoogleGenAI {
  const apiKey = process.env.GEMINI_API_KEY?.trim();
  if (!apiKey) {
    throw new Error('GEMINI_API_KEY is not configured on the server.');
  }
  if (!aiClient) {
    aiClient = new GoogleGenAI({
      apiKey,
      httpOptions: {
        headers: {
          'User-Agent': 'aistudio-build',
        },
      },
    });
  }
  return aiClient;
}

function getStaleThresholdMinutes(): number {
  const raw = Number(process.env.SENSOR_STALE_MINUTES || '15');
  if (!Number.isFinite(raw) || raw < 1) return 15;
  return Math.min(raw, 1440);
}

function timingSafeCompare(a: string, b: string): boolean {
  const hashA = crypto.createHash('sha256').update(a).digest();
  const hashB = crypto.createHash('sha256').update(b).digest();
  return crypto.timingSafeEqual(hashA, hashB);
}

function normalizeIndianPhone(input: string): string | null {
  if (!input || typeof input !== 'string') return null;
  const cleaned = input.trim().replace(/[\s\-()]/g, '');
  let tenDigit = '';
  if (/^\+91[6-9]\d{9}$/.test(cleaned)) {
    tenDigit = cleaned.slice(3);
  } else if (/^91[6-9]\d{9}$/.test(cleaned)) {
    tenDigit = cleaned.slice(2);
  } else if (/^0[6-9]\d{9}$/.test(cleaned)) {
    tenDigit = cleaned.slice(1);
  } else if (/^[6-9]\d{9}$/.test(cleaned)) {
    tenDigit = cleaned;
  } else {
    return null;
  }
  return `+91${tenDigit}`;
}

function getBinStatusLabel(capacity: number): 'Normal' | 'Almost Full' | 'Full' {
  if (capacity >= 100) return 'Full';
  if (capacity >= 80) return 'Almost Full';
  return 'Normal';
}

function getDefaultBinAction(capacity: number): string {
  if (capacity >= 100) return 'Bin has reached 100% capacity. Immediate waste collection required.';
  if (capacity >= 80) return 'Bin is almost full (80–99%). Schedule waste collection soon.';
  return 'Bin capacity is normal (0–79%).';
}

function writeAuditLog(params: {
  actorUserId: string | null;
  actorRole: string;
  action: string;
  entityType: string;
  entityId: string;
  details: string;
}) {
  const id = `aud-${Date.now()}-${crypto.randomBytes(4).toString('hex')}`;
  db.prepare(`
    INSERT INTO audit_logs (id, actor_user_id, actor_role, action, entity_type, entity_id, details, created_at)
    VALUES (?, ?, ?, ?, ?, ?, ?, ?)
  `).run(
    id,
    params.actorUserId,
    params.actorRole,
    params.action,
    params.entityType,
    params.entityId,
    params.details,
    Date.now()
  );
}

interface AuthedRequest extends Request {
  user?: DbUser | null;
  tokenHash?: string | null;
}

const SESSION_DURATION_MS = 7 * 24 * 60 * 60 * 1000;

function parseCookieHeader(cookieStr?: string): Record<string, string> {
  const result: Record<string, string> = {};
  if (!cookieStr) return result;
  cookieStr.split(';').forEach((part) => {
    const idx = part.indexOf('=');
    if (idx > -1) {
      const k = part.slice(0, idx).trim();
      const v = decodeURIComponent(part.slice(idx + 1).trim());
      result[k] = v;
    }
  });
  return result;
}

function extractRawToken(req: Request): string | null {
  const authHeader = req.headers.authorization;
  if (authHeader && authHeader.startsWith('Bearer ')) {
    const token = authHeader.slice(7).trim();
    if (token) return token;
  }
  const cookies = parseCookieHeader(req.headers.cookie);
  if (cookies['sw_session']) return cookies['sw_session'];
  if (typeof req.query.token === 'string' && req.query.token.trim()) {
    return req.query.token.trim();
  }
  return null;
}

function resolveSessionUser(req: Request): { user: DbUser | null; tokenHash: string | null } {
  const rawToken = extractRawToken(req);
  if (!rawToken) return { user: null, tokenHash: null };
  const tokenHash = hashValue(rawToken);
  const now = Date.now();
  const row = db
    .prepare(`
      SELECT u.* FROM sessions s
      JOIN users u ON u.id = s.user_id
      WHERE s.token_hash = ? AND s.expires_at > ? AND u.is_active = 1 AND LOWER(COALESCE(u.approval_status, 'approved')) = 'approved'
    `)
    .get(tokenHash, now) as unknown as DbUser | undefined;
  if (!row) return { user: null, tokenHash: null };
  return { user: row, tokenHash };
}

function requireAuth(roles?: Array<'citizen' | 'collector' | 'admin'>) {
  return (req: AuthedRequest, res: Response, next: NextFunction) => {
    const { user, tokenHash } = resolveSessionUser(req);
    if (!user) {
      return res.status(401).json({ error: 'Authentication required. Please sign in.' });
    }
    if (roles && !roles.includes(user.role)) {
      return res.status(403).json({
        error: `Access denied. This action requires ${roles.join(' or ')} authorization.`,
      });
    }
    req.user = user;
    req.tokenHash = tokenHash;
    next();
  };
}

function getSessionCookieOptions(req: Request, includeMaxAge = true) {
  const forwardedProto = String(req.headers['x-forwarded-proto'] || '').toLowerCase();
  const isHttps = req.secure || forwardedProto === 'https';
  return {
    httpOnly: true,
    secure: isHttps,
    sameSite: (isHttps ? 'none' : 'lax') as 'none' | 'lax',
    ...(isHttps ? { partitioned: true } : {}),
    ...(includeMaxAge ? { maxAge: SESSION_DURATION_MS } : {}),
  };
}

function issueSession(user: DbUser, req: Request, res: Response): string {
  const rawToken = crypto.randomBytes(32).toString('hex');
  const tokenHash = hashValue(rawToken);
  const now = Date.now();
  db.prepare(`
    INSERT INTO sessions (token_hash, user_id, expires_at, created_at)
    VALUES (?, ?, ?, ?)
  `).run(tokenHash, user.id, now + SESSION_DURATION_MS, now);

  res.cookie('sw_session', rawToken, getSessionCookieOptions(req, true));
  return rawToken;
}

function sanitizeUser(user: DbUser) {
  return {
    id: user.id,
    phoneNumber: user.phone_number,
    email: user.email || null,
    fullName: user.full_name,
    role: user.role,
    assignedZone: user.assigned_zone,
    isAvailable: Boolean(user.is_available),
    isActive: Boolean(user.is_active),
    approvalStatus: (user.approval_status || 'approved') as 'pending' | 'approved' | 'rejected',
    languagePref: (user.language_pref || 'en') as 'en' | 'kn' | 'hi',
    createdAt: user.created_at,
  };
}

// =========================================================================
// REAL-TIME SSE HUB
// =========================================================================
interface SSEClient {
  id: string;
  res: Response;
}

const sseClients = new Map<string, SSEClient>();

function broadcastRealtime(event: string, data: any) {
  const payload = `event: ${event}\ndata: ${JSON.stringify(data)}\n\n`;
  for (const [id, client] of sseClients.entries()) {
    try {
      client.res.write(payload);
    } catch {
      sseClients.delete(id);
    }
  }
}

// =========================================================================
// THRESHOLD & NOTIFICATION HELPERS (Deduplicated & Backend-Driven)
// =========================================================================
function createOperationalNotification(params: {
  binId?: string | null;
  location?: string | null;
  wasteCategory?: string | null;
  capacityReading?: number | null;
  notificationType:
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
  priority: 'Critical' | 'High' | 'Warning' | 'Info';
  title: string;
  message: string;
  targetRole: 'admin' | 'collector' | 'citizen' | 'all';
  targetUserId?: string | null;
  relatedAssignmentId?: string | null;
  complaintId?: string | null;
  status?: 'ACTIVE' | 'RESOLVED';
  deferBroadcast?: boolean;
}) {
  const now = Date.now();

  if (params.complaintId) {
    const duplicate = db
      .prepare(`
        SELECT id FROM notifications
        WHERE complaint_id = ?
          AND notification_type = ?
          AND target_role = ?
          AND COALESCE(target_user_id, '') = COALESCE(?, '')
          AND (
            (status = 'ACTIVE' AND notification_type IN ('NEW_COMPLAINT', 'COMPLAINT_ASSIGNED'))
            OR (title = ? AND created_at >= ?)
          )
        LIMIT 1
      `)
      .get(
        params.complaintId,
        params.notificationType,
        params.targetRole,
        params.targetUserId || null,
        params.title,
        now - 10_000
      ) as { id: string } | undefined;

    if (duplicate) {
      return duplicate.id;
    }
  }

  const id = `ntf-${now}-${crypto.randomBytes(4).toString('hex')}`;
  const status = params.status || 'ACTIVE';
  const resolvedAt = status === 'RESOLVED' ? now : null;

  db.prepare(`
    INSERT INTO notifications (
      id, bin_id, location, waste_category, capacity_reading,
      notification_type, priority, title, message,
      target_role, target_user_id, related_assignment_id, complaint_id,
      status, created_at, resolved_at
    ) VALUES (?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?)
  `).run(
    id,
    params.binId || null,
    params.location || null,
    params.wasteCategory || null,
    typeof params.capacityReading === 'number' ? params.capacityReading : null,
    params.notificationType,
    params.priority,
    params.title,
    params.message,
    params.targetRole,
    params.targetUserId || null,
    params.relatedAssignmentId || null,
    params.complaintId || null,
    status,
    now,
    resolvedAt
  );

  if (!params.deferBroadcast) {
    broadcastRealtime('notification:new', {
      id,
      binId: params.binId || null,
      complaintId: params.complaintId || null,
      notificationType: params.notificationType,
      priority: params.priority,
      targetRole: params.targetRole,
      targetUserId: params.targetUserId || null,
      timestamp: now,
    });
  }

  return id;
}

function recordComplaintStatusHistory(params: {
  complaintId: string;
  previousStatus: string | null;
  newStatus: string;
  changedByUserId: string | null;
  changedByName: string | null;
  changedByRole: string;
  notes?: string | null;
  photoUrl?: string | null;
  createdAt?: number;
}) {
  const ts = params.createdAt || Date.now();
  const id = `csh-${ts}-${crypto.randomBytes(4).toString('hex')}`;
  db.prepare(`
    INSERT INTO complaint_status_history (
      id, complaint_id, previous_status, new_status,
      changed_by_user_id, changed_by_name, changed_by_role,
      notes, photo_url, created_at
    ) VALUES (?, ?, ?, ?, ?, ?, ?, ?, ?, ?)
  `).run(
    id,
    params.complaintId,
    params.previousStatus,
    params.newStatus,
    params.changedByUserId,
    params.changedByName,
    params.changedByRole,
    params.notes || null,
    params.photoUrl || null,
    ts
  );
  return id;
}

function parseComplaintPhotoMetadata(raw: unknown): Record<string, any> | null {
  if (typeof raw !== 'string' || !raw.trim()) return null;
  try {
    const parsed = JSON.parse(raw);
    return parsed && typeof parsed === 'object' ? parsed : null;
  } catch {
    return null;
  }
}

function attachComplaintHistory(complaints: Array<any>): Array<any> {
  if (!complaints.length) return complaints;
  const historyRows = db
    .prepare('SELECT * FROM complaint_status_history ORDER BY created_at ASC')
    .all() as Array<any>;
  const map = new Map<string, Array<any>>();
  for (const row of historyRows) {
    const list = map.get(row.complaint_id) || [];
    list.push(row);
    map.set(row.complaint_id, list);
  }
  return complaints.map((c) => {
    const { photo_metadata_json, ...rest } = c;
    return {
      ...rest,
      photo_metadata: parseComplaintPhotoMetadata(photo_metadata_json),
      status_history: map.get(c.id) || [],
    };
  });
}

function evaluateThresholdAndNotify(bin: any, newCapacity: number, now: number) {
  let updated = false;
  let createdPendingTaskId: string | null = null;

  if (newCapacity >= 100) {
    // Close active ALMOST_FULL if escalated to 100%
    const resolveAlmost = db
      .prepare(`
        UPDATE notifications
        SET status = 'RESOLVED', resolved_at = ?
        WHERE bin_id = ? AND notification_type = 'ALMOST_FULL' AND status = 'ACTIVE'
      `)
      .run(now, bin.bin_id);
    if (resolveAlmost.changes > 0) updated = true;

    const existingCritical = db
      .prepare(`
        SELECT id FROM notifications
        WHERE bin_id = ? AND notification_type = 'CRITICAL_FULL_BIN' AND status = 'ACTIVE'
        LIMIT 1
      `)
      .get(bin.bin_id);

    if (!existingCritical) {
      createOperationalNotification({
        binId: bin.bin_id,
        location: bin.location,
        wasteCategory: bin.waste_category,
        capacityReading: newCapacity,
        notificationType: 'CRITICAL_FULL_BIN',
        priority: 'Critical',
        title: `Critical Full Bin Alert: ${bin.bin_id}`,
        message: `Bin ${bin.bin_id} (${bin.waste_category}) at ${bin.location} has reached 100% capacity. Immediate waste collection is recommended.`,
        targetRole: 'admin',
      });
    }

    // Ensure a PENDING collection task exists when reaching 100% (never auto-resets capacity)
    const openTask = db
      .prepare(`
        SELECT id FROM collection_assignments
        WHERE bin_id = ? AND status IN ('PENDING', 'ASSIGNED', 'ACCEPTED', 'IN_PROGRESS')
        LIMIT 1
      `)
      .get(bin.bin_id);

    if (!openTask) {
      createdPendingTaskId = `ASN-${now}-${crypto.randomBytes(3).toString('hex').toUpperCase()}`;
      db.prepare(`
        INSERT INTO collection_assignments (
          id, bin_id, assigned_worker_id, assigned_by_admin_id,
          priority, status, notes, assigned_at
        ) VALUES (?, ?, NULL, NULL, 'Critical', 'PENDING', ?, ?)
      `).run(
        createdPendingTaskId,
        bin.bin_id,
        'Automatically queued when bin reached 100% capacity. Assign a worker for collection.',
        now
      );

      writeAuditLog({
        actorUserId: null,
        actorRole: 'system',
        action: 'COLLECTION_TASK_PENDING',
        entityType: 'collection_assignment',
        entityId: createdPendingTaskId,
        details: `Created Pending collection task for full bin ${bin.bin_id} at ${bin.location}.`,
      });
    }
  } else if (newCapacity >= 80) {
    // Resolve CRITICAL_FULL_BIN only if drifting into 80-99 before completion
    const resolveCritical = db
      .prepare(`
        UPDATE notifications
        SET status = 'RESOLVED', resolved_at = ?
        WHERE bin_id = ? AND notification_type = 'CRITICAL_FULL_BIN' AND status = 'ACTIVE'
      `)
      .run(now, bin.bin_id);
    if (resolveCritical.changes > 0) updated = true;

    const existingAlmost = db
      .prepare(`
        SELECT id FROM notifications
        WHERE bin_id = ? AND notification_type = 'ALMOST_FULL' AND status = 'ACTIVE'
        LIMIT 1
      `)
      .get(bin.bin_id);

    if (!existingAlmost) {
      createOperationalNotification({
        binId: bin.bin_id,
        location: bin.location,
        wasteCategory: bin.waste_category,
        capacityReading: newCapacity,
        notificationType: 'ALMOST_FULL',
        priority: 'Warning',
        title: `Almost Full Bin Warning: ${bin.bin_id}`,
        message: `Bin ${bin.bin_id} (${bin.waste_category}) at ${bin.location} is at ${newCapacity}% capacity. Schedule collection soon.`,
        targetRole: 'admin',
      });
    }
  } else {
    const resolved = db
      .prepare(`
        UPDATE notifications
        SET status = 'RESOLVED', resolved_at = ?
        WHERE bin_id = ? AND notification_type IN ('ALMOST_FULL', 'CRITICAL_FULL_BIN') AND status = 'ACTIVE'
      `)
      .run(now, bin.bin_id);
    if (resolved.changes > 0) {
      updated = true;
    }
  }

  if (updated) {
    broadcastRealtime('notification:updated', { binId: bin.bin_id, timestamp: now });
  }
  if (createdPendingTaskId) {
    broadcastRealtime('assignment:updated', {
      assignmentId: createdPendingTaskId,
      binId: bin.bin_id,
      status: 'PENDING',
      timestamp: now,
    });
  }
}

function checkStaleSensors() {
  const now = Date.now();
  const staleMs = getStaleThresholdMinutes() * 60 * 1000;
  const candidateBins = db
    .prepare(`
      SELECT * FROM bins
      WHERE operational_status = 'active'
        AND sensor_id IS NOT NULL
        AND sensor_id != ''
        AND sensor_status = 'online'
        AND last_sensor_heartbeat IS NOT NULL
        AND (? - last_sensor_heartbeat) > ?
    `)
    .all(now, staleMs) as Array<any>;

  for (const bin of candidateBins) {
    db.prepare(`
      UPDATE bins
      SET sensor_status = 'offline', updated_at = ?
      WHERE bin_id = ?
    `).run(now, bin.bin_id);

    const existingAlert = db
      .prepare(`
        SELECT id FROM notifications
        WHERE bin_id = ? AND notification_type = 'SENSOR_OFFLINE' AND status = 'ACTIVE'
        LIMIT 1
      `)
      .get(bin.bin_id);

    if (!existingAlert) {
      createOperationalNotification({
        binId: bin.bin_id,
        location: bin.location,
        wasteCategory: bin.waste_category,
        capacityReading: bin.current_capacity,
        notificationType: 'SENSOR_OFFLINE',
        priority: 'Warning',
        title: `Sensor Offline: ${bin.bin_id}`,
        message: `Telemetry sensor ${bin.sensor_id} on bin ${bin.bin_id} (${bin.location}) has not reported for over ${getStaleThresholdMinutes()} minutes.`,
        targetRole: 'admin',
      });
    }

    writeAuditLog({
      actorUserId: null,
      actorRole: 'system',
      action: 'SENSOR_MARKED_OFFLINE',
      entityType: 'bin',
      entityId: bin.bin_id,
      details: `Sensor ${bin.sensor_id} missed heartbeat window (${getStaleThresholdMinutes()}m).`,
    });

    broadcastRealtime('bin:updated', { binId: bin.bin_id, sensorStatus: 'offline', timestamp: now });
  }
}

async function startServer() {
  const app = express();
  const PORT = 3000;

  app.use(express.json({ limit: '25mb' }));
  app.use(express.urlencoded({ extended: true, limit: '25mb' }));

  // Background stale-sensor watchdog check every 60 seconds
  setInterval(() => {
    try {
      checkStaleSensors();
    } catch (err) {
      console.error('Sensor watchdog check error:', err);
    }
  }, 60 * 1000);

  // =========================================================================
  // HEALTH & TELEMETRY STATUS
  // =========================================================================
  app.get('/api/health', (_req, res) => {
    res.json({
      status: 'ok',
      service: 'SmartWaste AI Operational Server',
      geminiConfigured: Boolean(process.env.GEMINI_API_KEY?.trim()),
      sensorGatewayConfigured: Boolean(process.env.IOT_SENSOR_API_KEY?.trim()),
      staleThresholdMinutes: getStaleThresholdMinutes(),
    });
  });

  app.get('/api/sensors/status', (_req, res) => {
    const activeSensorBins = db
      .prepare(`
        SELECT COUNT(*) as totalSensors,
               SUM(CASE WHEN sensor_status = 'online' THEN 1 ELSE 0 END) as onlineSensors,
               SUM(CASE WHEN sensor_status IN ('offline', 'stale') THEN 1 ELSE 0 END) as offlineSensors
        FROM bins
        WHERE sensor_id IS NOT NULL AND sensor_id != '' AND operational_status = 'active'
      `)
      .get() as { totalSensors: number; onlineSensors: number | null; offlineSensors: number | null };

    res.json({
      sensorGatewayConfigured: Boolean(process.env.IOT_SENSOR_API_KEY?.trim()),
      staleThresholdMinutes: getStaleThresholdMinutes(),
      totalSensors: activeSensorBins?.totalSensors || 0,
      onlineSensors: activeSensorBins?.onlineSensors || 0,
      offlineSensors: activeSensorBins?.offlineSensors || 0,
    });
  });

  // =========================================================================
  // SSE REAL-TIME EVENTS
  // =========================================================================
  app.get('/api/events', (req, res) => {
    res.setHeader('Content-Type', 'text/event-stream');
    res.setHeader('Cache-Control', 'no-cache');
    res.setHeader('Connection', 'keep-alive');
    res.flushHeaders();

    const clientId = `sse-${Date.now()}-${crypto.randomBytes(3).toString('hex')}`;
    sseClients.set(clientId, { id: clientId, res });

    res.write(`event: connected\ndata: ${JSON.stringify({ clientId, timestamp: Date.now() })}\n\n`);

    const keepAlive = setInterval(() => {
      try {
        res.write(': ping\n\n');
      } catch {
        clearInterval(keepAlive);
        sseClients.delete(clientId);
      }
    }, 25000);

    req.on('close', () => {
      clearInterval(keepAlive);
      sseClients.delete(clientId);
    });
  });

  // =========================================================================
  // AUTHENTICATION (Password + First-Run Admin Bootstrap)
  // =========================================================================
  app.get('/api/auth/bootstrap-status', (_req, res) => {
    const adminRow = db.prepare("SELECT COUNT(*) as cnt FROM users WHERE role = 'admin'").get() as { cnt: number };
    const totalRow = db.prepare('SELECT COUNT(*) as cnt FROM users').get() as { cnt: number };
    res.json({
      needsBootstrap: adminRow.cnt === 0,
      userCount: totalRow.cnt,
    });
  });

  app.post('/api/auth/bootstrap-admin', (req, res) => {
    try {
      const { phoneNumber, fullName, password, email } = req.body;
      const existingAdmin = db.prepare("SELECT COUNT(*) as cnt FROM users WHERE role = 'admin'").get() as { cnt: number };
      if (existingAdmin.cnt > 0) {
        return res.status(403).json({
          error: 'An administrator account already exists. Please sign in or contact an existing administrator.',
        });
      }

      const normalizedPhone = normalizeIndianPhone(phoneNumber);
      if (!normalizedPhone) {
        return res.status(400).json({ error: 'Please enter a valid 10-digit Indian mobile number (+91).' });
      }
      if (!fullName || typeof fullName !== 'string' || fullName.trim().length < 2) {
        return res.status(400).json({ error: 'Please enter the administrator full name.' });
      }
      if (!password || typeof password !== 'string' || password.length < 8) {
        return res.status(400).json({ error: 'Password must be at least 8 characters long.' });
      }

      const dupPhone = db.prepare('SELECT id FROM users WHERE phone_number = ?').get(normalizedPhone);
      if (dupPhone) {
        return res.status(409).json({ error: 'This mobile number is already registered.' });
      }

      const { salt, hash } = hashPassword(password);
      const userId = `usr-adm-${Date.now()}-${crypto.randomBytes(3).toString('hex')}`;
      const now = Date.now();

      db.prepare(`
        INSERT INTO users (
          id, phone_number, email, full_name, password_hash, password_salt,
          role, assigned_zone, is_available, is_active, approval_status, language_pref, created_at, updated_at
        ) VALUES (?, ?, ?, ?, ?, ?, 'admin', 'All Zones', 1, 1, 'approved', 'en', ?, ?)
      `).run(
        userId,
        normalizedPhone,
        typeof email === 'string' && email.trim() ? email.trim() : null,
        fullName.trim(),
        hash,
        salt,
        now,
        now
      );

      const createdUser = db.prepare('SELECT * FROM users WHERE id = ?').get(userId) as unknown as DbUser;
      const token = issueSession(createdUser, req, res);

      writeAuditLog({
        actorUserId: userId,
        actorRole: 'admin',
        action: 'ADMIN_BOOTSTRAPPED',
        entityType: 'user',
        entityId: userId,
        details: `Initial administrator account initialized for ${fullName.trim()}.`,
      });

      return res.status(201).json({
        authenticated: true,
        user: sanitizeUser(createdUser),
        token,
      });
    } catch (err: any) {
      console.error('Error bootstrapping admin:', err);
      return res.status(500).json({ error: 'Failed to create initial administrator account.' });
    }
  });

  app.post('/api/auth/register', (req, res) => {
    try {
      const {
        phoneNumber,
        fullName,
        password,
        email,
        role = 'citizen',
        assignedZone = 'General',
        languagePref = 'en',
      } = req.body;

      if (role === 'admin' || role === 'collector') {
        return res.status(403).json({
          error:
            role === 'admin'
              ? 'Public administrator registration is disabled.'
              : 'Citizens cannot self-register as active collectors. Use the Collector Portal application form for administrator approval.',
        });
      }

      const normalizedPhone = normalizeIndianPhone(phoneNumber);
      if (!normalizedPhone) {
        return res.status(400).json({ error: 'Please enter a valid 10-digit Indian mobile number (+91).' });
      }
      if (!fullName || typeof fullName !== 'string' || fullName.trim().length < 2) {
        return res.status(400).json({ error: 'Please enter your full name.' });
      }
      if (!password || typeof password !== 'string' || password.length < 8) {
        return res.status(400).json({ error: 'Password must be at least 8 characters long.' });
      }

      const existing = db.prepare('SELECT id FROM users WHERE phone_number = ?').get(normalizedPhone);
      if (existing) {
        return res.status(409).json({
          error: 'An account with this mobile number already exists. Please sign in instead.',
        });
      }

      const { salt, hash } = hashPassword(password);
      const now = Date.now();
      const userId = `usr-cit-${now}-${crypto.randomBytes(3).toString('hex')}`;
      const lang = ['en', 'kn', 'hi'].includes(languagePref) ? languagePref : 'en';
      const cleanZone = typeof assignedZone === 'string' && assignedZone.trim() ? assignedZone.trim() : 'General';

      db.prepare(`
        INSERT INTO users (
          id, phone_number, email, full_name, password_hash, password_salt,
          role, assigned_zone, is_available, is_active, approval_status, language_pref, created_at, updated_at
        ) VALUES (?, ?, ?, ?, ?, ?, 'citizen', ?, 1, 1, 'approved', ?, ?, ?)
      `).run(
        userId,
        normalizedPhone,
        typeof email === 'string' && email.trim() ? email.trim() : null,
        fullName.trim(),
        hash,
        salt,
        cleanZone,
        lang,
        now,
        now
      );

      const user = db.prepare('SELECT * FROM users WHERE id = ?').get(userId) as unknown as DbUser;
      const token = issueSession(user, req, res);

      writeAuditLog({
        actorUserId: userId,
        actorRole: 'citizen',
        action: 'USER_REGISTERED',
        entityType: 'user',
        entityId: userId,
        details: `Registered new citizen account (${fullName.trim()}).`,
      });
      broadcastRealtime('admin:updated', { entity: 'users', userId });

      return res.status(201).json({
        authenticated: true,
        user: sanitizeUser(user),
        token,
      });
    } catch (err: any) {
      console.error('Error in /api/auth/register:', err);
      return res.status(500).json({ error: 'Registration failed.' });
    }
  });

  app.post('/api/auth/collector-register', (req, res) => {
    try {
      const {
        phoneNumber,
        fullName,
        password,
        email,
        assignedZone = 'Zone A',
        languagePref = 'en',
      } = req.body;

      const normalizedPhone = normalizeIndianPhone(phoneNumber);
      if (!normalizedPhone) {
        return res.status(400).json({ error: 'Please enter a valid 10-digit Indian mobile number (+91).' });
      }
      if (!fullName || typeof fullName !== 'string' || fullName.trim().length < 2) {
        return res.status(400).json({ error: 'Please enter the collector full name.' });
      }
      if (!password || typeof password !== 'string' || password.length < 8) {
        return res.status(400).json({ error: 'Password must be at least 8 characters long.' });
      }

      const cleanEmail = typeof email === 'string' && email.trim() ? email.trim() : null;
      if (cleanEmail && !/^[^\s@]+@[^\s@]+\.[^\s@]+$/.test(cleanEmail)) {
        return res.status(400).json({ error: 'Please enter a valid email address.' });
      }

      const existing = db.prepare('SELECT id FROM users WHERE phone_number = ?').get(normalizedPhone);
      if (existing) {
        return res.status(409).json({
          error: 'An account with this mobile number already exists.',
        });
      }

      const { salt, hash } = hashPassword(password);
      const now = Date.now();
      const userId = `usr-col-${now}-${crypto.randomBytes(3).toString('hex')}`;
      const applicationId = `app-${now}-${crypto.randomBytes(3).toString('hex')}`;
      const lang = ['en', 'kn', 'hi'].includes(languagePref) ? languagePref : 'en';
      const cleanZone = typeof assignedZone === 'string' && assignedZone.trim() ? assignedZone.trim() : 'General';
      const cleanName = fullName.trim();

      db.exec('BEGIN;');
      try {
        db.prepare(`
          INSERT INTO users (
            id, phone_number, email, full_name, password_hash, password_salt,
            role, assigned_zone, is_available, is_active, approval_status, language_pref, created_at, updated_at
          ) VALUES (?, ?, ?, ?, ?, ?, 'collector', ?, 0, 0, 'pending', ?, ?, ?)
        `).run(
          userId,
          normalizedPhone,
          cleanEmail,
          cleanName,
          hash,
          salt,
          cleanZone,
          lang,
          now,
          now
        );

        db.prepare(`
          INSERT INTO collector_applications (
            id, applicant_id, applicant_name, phone_number, email, applied_zone,
            status, reviewed_by_admin_id, reviewed_by_admin_name, rejection_reason,
            decision_at, created_at, updated_at
          ) VALUES (?, ?, ?, ?, ?, ?, 'pending', NULL, NULL, NULL, NULL, ?, ?)
        `).run(
          applicationId,
          userId,
          cleanName,
          normalizedPhone,
          cleanEmail,
          cleanZone,
          now,
          now
        );

        createOperationalNotification({
          location: cleanZone,
          notificationType: 'COLLECTOR_APPLICATION',
          priority: 'High',
          title: `Collector Account Pending Approval: ${cleanName}`,
          message: `${cleanName} (${normalizedPhone}) applied as a collector for ${cleanZone}. Review and approve in Admin Console -> Users & Collectors.`,
          targetRole: 'admin',
          deferBroadcast: true,
        });

        writeAuditLog({
          actorUserId: userId,
          actorRole: 'collector',
          action: 'COLLECTOR_APPLIED',
          entityType: 'collector_application',
          entityId: applicationId,
          details: `Collector application ${applicationId} submitted for ${cleanName} (${cleanZone}), awaiting admin approval.`,
        });

        db.exec('COMMIT;');
      } catch (err) {
        db.exec('ROLLBACK;');
        throw err;
      }

      broadcastRealtime('notification:new', {
        notificationType: 'COLLECTOR_APPLICATION',
        targetRole: 'admin',
        applicantId: userId,
        applicationId,
        timestamp: now,
      });
      broadcastRealtime('notification:updated', { applicationId, timestamp: now });
      broadcastRealtime('collector_application:created', {
        applicationId,
        applicantId: userId,
        applicantName: cleanName,
        appliedZone: cleanZone,
        status: 'pending',
        timestamp: now,
      });
      broadcastRealtime('admin:updated', {
        entity: 'users',
        subEntity: 'collector_applications',
        userId,
        applicationId,
      });

      return res.status(201).json({
        success: true,
        pendingApproval: true,
        applicationId,
        message: 'Collector registration submitted. An administrator must approve and activate your account before you can sign in.',
      });
    } catch (err: any) {
      console.error('Error in /api/auth/collector-register:', err);
      return res.status(500).json({ error: 'Collector application failed.' });
    }
  });

  app.post('/api/collector-applications', requireAuth(['citizen']), (req: AuthedRequest, res) => {
    try {
      const applicant = req.user!;
      const { appliedZone, email } = req.body || {};
      const cleanZone =
        typeof appliedZone === 'string' && appliedZone.trim()
          ? appliedZone.trim()
          : applicant.assigned_zone || 'General';
      const cleanEmail =
        typeof email === 'string' && email.trim() ? email.trim() : applicant.email || null;

      if (cleanEmail && !/^[^\s@]+@[^\s@]+\.[^\s@]+$/.test(cleanEmail)) {
        return res.status(400).json({ error: 'Please enter a valid email address.' });
      }

      const existingPending = db
        .prepare("SELECT id FROM collector_applications WHERE applicant_id = ? AND status = 'pending' LIMIT 1")
        .get(applicant.id);
      if (existingPending) {
        return res.status(409).json({
          error: 'You already have a pending collector application awaiting administrator review.',
        });
      }

      const now = Date.now();
      const applicationId = `app-${now}-${crypto.randomBytes(3).toString('hex')}`;

      db.exec('BEGIN;');
      try {
        db.prepare(`
          INSERT INTO collector_applications (
            id, applicant_id, applicant_name, phone_number, email, applied_zone,
            status, reviewed_by_admin_id, reviewed_by_admin_name, rejection_reason,
            decision_at, created_at, updated_at
          ) VALUES (?, ?, ?, ?, ?, ?, 'pending', NULL, NULL, NULL, NULL, ?, ?)
        `).run(
          applicationId,
          applicant.id,
          applicant.full_name,
          applicant.phone_number,
          cleanEmail,
          cleanZone,
          now,
          now
        );

        createOperationalNotification({
          location: cleanZone,
          notificationType: 'COLLECTOR_APPLICATION',
          priority: 'High',
          title: `Collector Account Pending Approval: ${applicant.full_name}`,
          message: `${applicant.full_name} (${applicant.phone_number}) applied as a collector for ${cleanZone}. Review and approve in Admin Console -> Users & Collectors.`,
          targetRole: 'admin',
          deferBroadcast: true,
        });

        writeAuditLog({
          actorUserId: applicant.id,
          actorRole: applicant.role,
          action: 'COLLECTOR_APPLIED',
          entityType: 'collector_application',
          entityId: applicationId,
          details: `Citizen ${applicant.full_name} submitted collector application ${applicationId} for ${cleanZone}.`,
        });

        db.exec('COMMIT;');
      } catch (err) {
        db.exec('ROLLBACK;');
        throw err;
      }

      const application = db.prepare('SELECT * FROM collector_applications WHERE id = ?').get(applicationId);
      broadcastRealtime('notification:new', {
        notificationType: 'COLLECTOR_APPLICATION',
        targetRole: 'admin',
        applicantId: applicant.id,
        applicationId,
        timestamp: now,
      });
      broadcastRealtime('notification:updated', { applicationId, timestamp: now });
      broadcastRealtime('collector_application:created', {
        applicationId,
        applicantId: applicant.id,
        applicantName: applicant.full_name,
        appliedZone: cleanZone,
        status: 'pending',
        timestamp: now,
      });
      broadcastRealtime('admin:updated', {
        entity: 'users',
        subEntity: 'collector_applications',
        userId: applicant.id,
        applicationId,
      });

      return res.status(201).json({ success: true, application });
    } catch (err: any) {
      console.error('Error in /api/collector-applications:', err);
      return res.status(500).json({ error: 'Failed to submit collector application.' });
    }
  });

  app.get('/api/collector-applications/my', requireAuth(), (req: AuthedRequest, res) => {
    const applications = db
      .prepare('SELECT * FROM collector_applications WHERE applicant_id = ? ORDER BY created_at DESC')
      .all(req.user!.id);
    return res.json({ applications });
  });

  app.post('/api/auth/collector-application-status', (req, res) => {
    try {
      const { phoneNumber, password } = req.body || {};
      const normalizedPhone = normalizeIndianPhone(phoneNumber);
      if (!normalizedPhone) {
        return res.status(400).json({ error: 'Please enter a valid 10-digit Indian mobile number (+91).' });
      }
      if (!password || typeof password !== 'string') {
        return res.status(400).json({ error: 'Password is required to verify your application status.' });
      }

      const rawTenDigits = normalizedPhone.slice(3);
      const user = db
        .prepare('SELECT * FROM users WHERE phone_number = ? OR phone_number = ? LIMIT 1')
        .get(normalizedPhone, rawTenDigits) as unknown as DbUser | undefined;

      if (!user || !verifyPassword(password, user.password_salt, user.password_hash)) {
        return res.status(401).json({ error: 'Invalid mobile number or password.' });
      }

      const latestApp = db
        .prepare('SELECT * FROM collector_applications WHERE applicant_id = ? ORDER BY created_at DESC LIMIT 1')
        .get(user.id) as any;

      if (!latestApp) {
        return res.status(404).json({ error: 'No collector application was found for this account.' });
      }

      return res.json({
        application: {
          id: latestApp.id,
          applicantName: latestApp.applicant_name,
          phoneNumber: latestApp.phone_number,
          email: latestApp.email,
          appliedZone: latestApp.applied_zone,
          status: latestApp.status,
          rejectionReason: latestApp.rejection_reason || null,
          reviewedByAdminName: latestApp.reviewed_by_admin_name || null,
          decisionAt: latestApp.decision_at || null,
          createdAt: latestApp.created_at,
        },
      });
    } catch (err: any) {
      console.error('Error checking collector application status:', err);
      return res.status(500).json({ error: 'Failed to check application status.' });
    }
  });

  app.post('/api/auth/login', (req, res) => {
    try {
      const { phoneNumber, password, portalRole } = req.body;
      const normalizedPhone = normalizeIndianPhone(phoneNumber);
      if (!normalizedPhone) {
        return res.status(400).json({
          code: 'INVALID_PHONE',
          error: 'Please enter a valid 10-digit Indian mobile number (+91).',
        });
      }
      if (!password || typeof password !== 'string') {
        return res.status(400).json({
          code: 'PASSWORD_REQUIRED',
          error: 'Password is required.',
        });
      }

      const rawTenDigits = normalizedPhone.slice(3);
      const user = db
        .prepare('SELECT * FROM users WHERE phone_number = ? OR phone_number = ? LIMIT 1')
        .get(normalizedPhone, rawTenDigits) as unknown as DbUser | undefined;

      if (!user || !verifyPassword(password, user.password_salt, user.password_hash)) {
        return res.status(401).json({
          code: 'INVALID_CREDENTIALS',
          error: 'Invalid mobile number or password.',
        });
      }

      const cleanRole = String(user.role || '').trim().toLowerCase() as DbUser['role'];
      const cleanApproval = String(user.approval_status || 'approved').trim().toLowerCase();
      const latestApp = db
        .prepare('SELECT * FROM collector_applications WHERE applicant_id = ? ORDER BY created_at DESC LIMIT 1')
        .get(user.id) as any;

      if (portalRole === 'collector' && cleanRole !== 'collector') {
        if (latestApp?.status === 'pending') {
          return res.status(403).json({
            code: 'COLLECTOR_PENDING_APPROVAL',
            applicationStatus: 'pending',
            appliedZone: latestApp.applied_zone,
            error: 'Your collector application is awaiting administrator approval. Please wait for an administrator to approve your request.',
          });
        }
        if (latestApp?.status === 'rejected') {
          return res.status(403).json({
            code: 'COLLECTOR_REJECTED',
            applicationStatus: 'rejected',
            rejectionReason: latestApp.rejection_reason || null,
            decisionAt: latestApp.decision_at || null,
            error: latestApp.rejection_reason
              ? `Your collector application was declined by an administrator: ${latestApp.rejection_reason}`
              : 'Your collector application was declined by an administrator.',
          });
        }
        return res.status(403).json({
          code: 'ROLE_MISMATCH',
          error: 'This sign-in portal is exclusively for registered municipal collectors. Citizens and administrators must use the standard Sign In page.',
        });
      }

      if (cleanRole === 'collector' && cleanApproval === 'pending') {
        return res.status(403).json({
          code: 'COLLECTOR_PENDING_APPROVAL',
          applicationStatus: 'pending',
          appliedZone: latestApp?.applied_zone || user.assigned_zone,
          error: 'Your collector account is awaiting administrator approval. Please contact an administrator to approve and activate your account.',
        });
      }

      if (cleanRole === 'collector' && cleanApproval === 'rejected') {
        const rejectionReason = latestApp?.rejection_reason || null;
        return res.status(403).json({
          code: 'COLLECTOR_REJECTED',
          applicationStatus: 'rejected',
          rejectionReason,
          decisionAt: latestApp?.decision_at || null,
          error: rejectionReason
            ? `Your collector application was declined by an administrator: ${rejectionReason}`
            : 'Your collector application was declined by an administrator.',
        });
      }

      if (!user.is_active) {
        return res.status(403).json({
          code: 'ACCOUNT_INACTIVE',
          error: 'This account has been deactivated by an administrator.',
        });
      }

      if (user.phone_number !== normalizedPhone) {
        db.prepare('UPDATE users SET phone_number = ?, updated_at = ? WHERE id = ?').run(
          normalizedPhone,
          Date.now(),
          user.id
        );
        user.phone_number = normalizedPhone;
      }

      const token = issueSession(user, req, res);
      return res.json({
        authenticated: true,
        user: sanitizeUser(user),
        token,
      });
    } catch (err: any) {
      console.error('Error in /api/auth/login:', err);
      return res.status(500).json({ error: 'Sign in failed.' });
    }
  });

  app.get('/api/auth/me', (req, res) => {
    const { user } = resolveSessionUser(req);
    if (!user) {
      return res.status(401).json({ authenticated: false, user: null });
    }
    return res.json({
      authenticated: true,
      user: sanitizeUser(user),
    });
  });

  app.post('/api/auth/logout', (req, res) => {
    const { tokenHash } = resolveSessionUser(req);
    if (tokenHash) {
      db.prepare('DELETE FROM sessions WHERE token_hash = ?').run(tokenHash);
    }
    res.clearCookie('sw_session', getSessionCookieOptions(req, false));
    return res.json({ success: true });
  });

  app.patch('/api/auth/language', requireAuth(), (req: AuthedRequest, res) => {
    const { language } = req.body;
    if (!['en', 'kn', 'hi'].includes(language)) {
      return res.status(400).json({ error: 'Unsupported language code.' });
    }
    db.prepare('UPDATE users SET language_pref = ?, updated_at = ? WHERE id = ?').run(
      language,
      Date.now(),
      req.user!.id
    );
    return res.json({ success: true, language });
  });

  // =========================================================================
  // GEMINI AI WASTE CLASSIFICATION (Persists scan, NEVER modifies bin capacity)
  // =========================================================================
  app.get('/api/classifications', (_req, res) => {
    const rows = db
      .prepare(`
        SELECT wc.*, b.bin_name as suggested_bin_name, b.location as suggested_bin_location, b.current_capacity as suggested_bin_capacity
        FROM waste_classifications wc
        LEFT JOIN bins b ON b.bin_id = wc.suggested_bin_id
        ORDER BY wc.created_at DESC
        LIMIT 100
      `)
      .all() as Array<any>;

    const formatted = rows.map((r) => ({
      id: r.id,
      userId: r.user_id,
      timestamp: r.created_at,
      category: r.category,
      confidence: r.confidence,
      recommendedBin: r.recommended_bin,
      recyclingRecommendation: r.disposal_instructions,
      environmentalTip: r.environmental_tip,
      imageUrl: r.image_preview || '',
      itemName: r.detected_item,
      suggestedBin: r.suggested_bin_id
        ? {
            binId: r.suggested_bin_id,
            binName: r.suggested_bin_name,
            location: r.suggested_bin_location,
            currentCapacity: r.suggested_bin_capacity,
          }
        : null,
    }));

    return res.json({ classifications: formatted });
  });

  app.delete('/api/classifications/:id', requireAuth(), (req: AuthedRequest, res) => {
    const existing = db
      .prepare('SELECT id, user_id FROM waste_classifications WHERE id = ?')
      .get(req.params.id) as { id: string; user_id: string | null } | undefined;

    if (!existing) {
      return res.status(404).json({ error: 'Classification record not found.' });
    }
    if (req.user!.role !== 'admin' && existing.user_id !== req.user!.id) {
      return res.status(403).json({ error: 'You may only delete your own classification records.' });
    }

    db.prepare('DELETE FROM waste_classifications WHERE id = ?').run(req.params.id);
    return res.json({ success: true });
  });

  app.post('/api/classify-waste', async (req, res) => {
    try {
      const { image } = req.body;
      if (!image || typeof image !== 'string') {
        return res.status(400).json({ error: 'An image is required for classification.' });
      }

      if (!process.env.GEMINI_API_KEY?.trim()) {
        return res.status(503).json({
          error: 'GEMINI_API_KEY is not configured on the server. Add your Gemini API key to classify waste images.',
        });
      }

      let mimeType = 'image/jpeg';
      let base64Data = '';
      const match = image.match(/^data:([^;]+);base64,(.+)$/s);
      if (match) {
        mimeType = match[1];
        base64Data = match[2];
      } else {
        base64Data = image.replace(/^data:[^;]+;base64,/, '').trim();
      }

      const supportedMimes = ['image/jpeg', 'image/png', 'image/webp', 'image/heic', 'image/heif'];
      if (!supportedMimes.includes(mimeType)) {
        mimeType = 'image/jpeg';
      }

      const ai = getGenAI();
      const prompt = `You are an automated visual waste sorting AI for SmartWaste AI operational waste management.
Analyze the provided image and classify the primary waste item.

Identify which ONE of these six categories best matches the object:
1. Plastic (e.g., plastic water bottles, PET/HDPE jugs, food containers, shampoo bottles, rigid plastic packaging, cups, caps)
2. Paper (e.g., cardboard boxes, corrugated cartons, newspapers, notebooks, office paper, paper bags, paper cups)
3. Metal (e.g., aluminum soda/beverage cans, steel/tin food cans, clean aluminum foil, metal lids/caps)
4. Glass (e.g., glass bottles, glass jars, beverage glass containers)
5. Organic/Wet Waste (e.g., fruit & vegetable peels, food leftovers, kitchen scraps, coffee grounds, tea leaves, eggshells, garden clippings)
6. Other (e.g., multi-layer composite snack wrappers, chips packets, ceramics, footwear, textiles, mixed residual waste)

Return strictly JSON matching the provided schema:
- detectedObjectName: concise plain-language name of the visible item
- wasteCategory: exactly one of Plastic, Paper, Metal, Glass, Organic/Wet Waste, Other
- confidence: integer between 50 and 100
- explanation: 1 concise sentence explaining the visual classification
- recyclingRecommendation: practical preparation & disposal instruction (e.g., rinse/flatten/keep dry)
- environmentalTip: concise environmental impact benefit`;

      let rawText = '';
      let lastModelError: any = null;

      for (const model of GEMINI_VISION_MODELS) {
        try {
          const response = await ai.models.generateContent({
            model,
            contents: [
              {
                role: 'user',
                parts: [
                  { inlineData: { data: base64Data, mimeType } },
                  { text: prompt },
                ],
              },
            ],
            config: {
              temperature: 0.1,
              responseMimeType: 'application/json',
              responseSchema: {
                type: Type.OBJECT,
                properties: {
                  detectedObjectName: { type: Type.STRING },
                  wasteCategory: { type: Type.STRING, enum: VALID_CATEGORIES },
                  confidence: { type: Type.INTEGER },
                  explanation: { type: Type.STRING },
                  recyclingRecommendation: { type: Type.STRING },
                  environmentalTip: { type: Type.STRING },
                },
                required: [
                  'detectedObjectName',
                  'wasteCategory',
                  'confidence',
                  'explanation',
                  'recyclingRecommendation',
                  'environmentalTip',
                ],
              },
            },
          });

          if (response.text) {
            rawText = response.text;
            break;
          }
        } catch (err: any) {
          lastModelError = err;
          console.error(`Gemini classify error (${model}):`, err?.message || err);
        }
      }

      if (!rawText) {
        return res.status(502).json({
          error: lastModelError?.message || 'Gemini AI returned an empty response while classifying the image.',
        });
      }

      const parsed = JSON.parse(rawText);
      const category: WasteCategory = VALID_CATEGORIES.includes(parsed.wasteCategory)
        ? parsed.wasteCategory
        : 'Other';
      const recommendedBin = BIN_MAP[category];
      const confidence = Math.min(100, Math.max(0, Math.round(Number(parsed.confidence) || 85)));

      // Suggest an active registered bin matching this waste category (without mutating its capacity)
      const matchedBin = db
        .prepare(`
          SELECT bin_id, bin_name, location, zone, current_capacity
          FROM bins
          WHERE operational_status = 'active' AND waste_category = ?
          ORDER BY current_capacity ASC, updated_at DESC
          LIMIT 1
        `)
        .get(category) as
        | { bin_id: string; bin_name: string; location: string; zone: string; current_capacity: number }
        | undefined;

      const { user } = resolveSessionUser(req);
      const id = `cls-${Date.now()}-${crypto.randomBytes(3).toString('hex')}`;
      const now = Date.now();
      const thumbnailPreview = image.length <= 350_000 ? image : null;

      db.prepare(`
        INSERT INTO waste_classifications (
          id, user_id, image_preview, detected_item, category, confidence,
          recommended_bin, disposal_instructions, environmental_tip, suggested_bin_id, created_at
        ) VALUES (?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?)
      `).run(
        id,
        user?.id || null,
        thumbnailPreview,
        parsed.detectedObjectName || category,
        category,
        confidence,
        recommendedBin,
        parsed.recyclingRecommendation || parsed.explanation || 'Dispose cleanly in the designated waste stream.',
        parsed.environmentalTip || 'Source segregation reduces landfill contamination.',
        matchedBin?.bin_id || null,
        now
      );

      broadcastRealtime('classification:created', { id, category, timestamp: now });

      return res.json({
        id,
        timestamp: now,
        detectedObjectName: parsed.detectedObjectName || category,
        wasteCategory: category,
        confidence,
        recommendedBin,
        explanation: parsed.explanation,
        recyclingRecommendation: parsed.recyclingRecommendation,
        environmentalTip: parsed.environmentalTip,
        suggestedBin: matchedBin
          ? {
              binId: matchedBin.bin_id,
              binName: matchedBin.bin_name,
              location: matchedBin.location,
              zone: matchedBin.zone,
              currentCapacity: matchedBin.current_capacity,
            }
          : null,
      });
    } catch (err: any) {
      console.error('Error in /api/classify-waste:', err);
      return res.status(500).json({
        error: err?.message || 'Failed to classify waste image.',
      });
    }
  });

  // =========================================================================
  // AI VISUAL BIN FILL ESTIMATE (Explicitly tagged 'estimated', never physical IoT)
  // =========================================================================
  app.post('/api/analyze-bin', async (req, res) => {
    try {
      const { image, binId, saveEstimate } = req.body;
      if (!image || typeof image !== 'string') {
        return res.status(400).json({ error: 'A bin photograph is required for optical visual estimation.' });
      }

      if (!process.env.GEMINI_API_KEY?.trim()) {
        return res.status(503).json({
          error: 'GEMINI_API_KEY is not configured on the server. Add your Gemini API key to analyze bin photos.',
        });
      }

      let mimeType = 'image/jpeg';
      let base64Data = '';
      const match = image.match(/^data:([^;]+);base64,(.+)$/s);
      if (match) {
        mimeType = match[1];
        base64Data = match[2];
      } else {
        base64Data = image.replace(/^data:[^;]+;base64,/, '').trim();
      }
      const supportedMimes = ['image/jpeg', 'image/png', 'image/webp', 'image/heic', 'image/heif'];
      if (!supportedMimes.includes(mimeType)) {
        mimeType = 'image/jpeg';
      }

      const ai = getGenAI();
      const prompt = `You are a visual waste bin inspection assistant.
Examine the uploaded image and estimate the volumetric fill level of the waste bin if a real waste receptacle is clearly visible.
If the image does NOT show a waste bin clearly, set isClearBinView to false.

Return JSON matching the schema:
- isClearBinView: boolean
- fillPercentage: integer 0..100 (optical estimate of how full the bin appears)
- message: short description of visible waste level or why the bin is unclear
- action: short operational recommendation based on the estimated level`;

      let rawText = '';
      let lastModelError: any = null;

      for (const model of GEMINI_VISION_MODELS) {
        try {
          const response = await ai.models.generateContent({
            model,
            contents: [
              {
                role: 'user',
                parts: [
                  { inlineData: { data: base64Data, mimeType } },
                  { text: prompt },
                ],
              },
            ],
            config: {
              temperature: 0.1,
              responseMimeType: 'application/json',
              responseSchema: {
                type: Type.OBJECT,
                properties: {
                  isClearBinView: { type: Type.BOOLEAN },
                  fillPercentage: { type: Type.INTEGER },
                  message: { type: Type.STRING },
                  action: { type: Type.STRING },
                },
                required: ['isClearBinView', 'fillPercentage', 'message', 'action'],
              },
            },
          });

          if (response.text) {
            rawText = response.text;
            break;
          }
        } catch (err: any) {
          lastModelError = err;
          console.error(`Gemini bin analysis error (${model}):`, err?.message || err);
        }
      }

      if (!rawText) {
        return res.status(502).json({
          error: lastModelError?.message || 'Gemini AI failed to analyze the bin photograph.',
        });
      }

      const parsed = JSON.parse(rawText);
      const isClear = Boolean(parsed.isClearBinView);
      const estimatedPct = isClear
        ? Math.min(100, Math.max(0, Math.round(Number(parsed.fillPercentage) || 0)))
        : 0;
      const now = Date.now();
      const status = getBinStatusLabel(estimatedPct);

      let persistedToBin = false;
      if (saveEstimate && binId && isClear) {
        const { user } = resolveSessionUser(req);
        if (!user || !['admin', 'collector'].includes(user.role)) {
          return res.status(403).json({
            error: 'Collector or Administrator authorization is required to update a registered bin capacity.',
          });
        }

        const binRow = db.prepare('SELECT * FROM bins WHERE bin_id = ?').get(binId) as any;
        if (!binRow) {
          return res.status(404).json({ error: `Registered bin "${binId}" not found.` });
        }

        const readingId = `rdg-${now}-${crypto.randomBytes(3).toString('hex')}`;
        const photoPreview = image.length <= 350_000 ? image : null;

        db.exec('BEGIN;');
        try {
          db.prepare(`
            INSERT INTO bin_capacity_readings (
              id, bin_id, source_type, capacity_percentage, worker_id, photo_url, notes, is_valid, recorded_at
            ) VALUES (?, ?, 'estimated', ?, ?, ?, ?, 1, ?)
          `).run(
            readingId,
            binId,
            estimatedPct,
            user.id,
            photoPreview,
            `AI optical estimate: ${parsed.message || status}`,
            now
          );

          db.prepare(`
            UPDATE bins
            SET current_capacity = ?, capacity_source = 'estimated', last_capacity_update = ?, updated_at = ?
            WHERE bin_id = ?
          `).run(estimatedPct, now, now, binId);

          evaluateThresholdAndNotify(binRow, estimatedPct, now);

          writeAuditLog({
            actorUserId: user.id,
            actorRole: user.role,
            action: 'AI_OPTICAL_ESTIMATE_RECORDED',
            entityType: 'bin',
            entityId: binId,
            details: `Saved AI visual capacity estimate of ${estimatedPct}% for bin ${binId}.`,
          });
          db.exec('COMMIT;');
        } catch (err) {
          db.exec('ROLLBACK;');
          throw err;
        }

        persistedToBin = true;
        broadcastRealtime('bin:updated', {
          binId,
          capacity: estimatedPct,
          capacitySource: 'estimated',
          timestamp: now,
        });
      }

      return res.json({
        id: `est-${now}-${crypto.randomBytes(2).toString('hex')}`,
        timestamp: now,
        isClearBinView: isClear,
        fillPercentage: estimatedPct,
        status,
        capacitySource: 'estimated',
        sourceLabel: 'Estimated (AI Visual Inspection — not physical IoT sensor)',
        message: parsed.message || 'Visual inspection complete.',
        action: parsed.action || getDefaultBinAction(estimatedPct),
        persistedToBin,
      });
    } catch (err: any) {
      console.error('Error in /api/analyze-bin:', err);
      return res.status(500).json({ error: err?.message || 'Failed to analyze bin photograph.' });
    }
  });

  // =========================================================================
  // PHYSICAL IOT SENSOR TELEMETRY INGESTION (Authenticated via x-sensor-api-key)
  // =========================================================================
  app.post('/api/sensors/readings', (req, res) => {
    try {
      const configuredKey = process.env.IOT_SENSOR_API_KEY?.trim();
      if (!configuredKey) {
        return res.status(503).json({
          error: 'IOT_SENSOR_API_KEY is not configured on the server. Physical sensor ingestion is disabled until configured.',
        });
      }

      const providedKey = String(req.headers['x-sensor-api-key'] || '').trim();
      if (!providedKey || !timingSafeCompare(providedKey, configuredKey)) {
        return res.status(401).json({ error: 'Invalid or missing x-sensor-api-key header.' });
      }

      const { binId, sensorId, capacityPercentage, recordedAt } = req.body;
      if (!binId && !sensorId) {
        return res.status(400).json({ error: 'Either binId or sensorId is required.' });
      }

      const pctNum = Number(capacityPercentage);
      if (!Number.isFinite(pctNum) || pctNum < 0 || pctNum > 100) {
        return res.status(400).json({ error: 'capacityPercentage must be a valid number between 0 and 100.' });
      }
      const cleanPct = Math.round(pctNum);

      const now = Date.now();
      let eventTs = now;
      if (recordedAt !== undefined) {
        const parsedTs = Number(recordedAt);
        if (!Number.isFinite(parsedTs) || parsedTs > now + 5 * 60 * 1000 || parsedTs < now - 7 * 24 * 60 * 60 * 1000) {
          return res.status(400).json({ error: 'recordedAt timestamp is out of acceptable range.' });
        }
        eventTs = Math.round(parsedTs);
      }

      const binRow = (binId
        ? db.prepare('SELECT * FROM bins WHERE bin_id = ?').get(String(binId).trim())
        : db.prepare('SELECT * FROM bins WHERE sensor_id = ?').get(String(sensorId).trim())) as any;

      if (!binRow) {
        return res.status(404).json({ error: 'No registered bin matches the supplied binId/sensorId.' });
      }
      if (binRow.monitoring_method === 'manual' && !binRow.sensor_id) {
        return res.status(409).json({
          error: `Bin ${binRow.bin_id} is configured for Manual Inspection without a bound IoT sensor.`,
        });
      }
      if (sensorId && binRow.sensor_id && binRow.sensor_id !== String(sensorId).trim()) {
        return res.status(409).json({
          error: `Sensor ID mismatch: bin ${binRow.bin_id} is bound to ${binRow.sensor_id}.`,
        });
      }
      if (binRow.operational_status !== 'active') {
        return res.status(409).json({
          error: `Bin ${binRow.bin_id} is currently marked "${binRow.operational_status}". Telemetry ignored.`,
        });
      }

      // Duplicate suppression within 10 seconds with identical capacity
      const recentReading = db
        .prepare(`
          SELECT capacity_percentage, recorded_at FROM bin_capacity_readings
          WHERE bin_id = ? AND source_type = 'sensor'
          ORDER BY recorded_at DESC LIMIT 1
        `)
        .get(binRow.bin_id) as { capacity_percentage: number; recorded_at: number } | undefined;

      if (
        recentReading &&
        recentReading.capacity_percentage === cleanPct &&
        Math.abs(now - recentReading.recorded_at) < 10_000
      ) {
        // Still update heartbeat so sensor stays online
        db.prepare(`
          UPDATE bins SET sensor_status = 'online', last_sensor_heartbeat = ?, updated_at = ? WHERE bin_id = ?
        `).run(now, now, binRow.bin_id);
        return res.json({ success: true, deduplicated: true, binId: binRow.bin_id, currentCapacity: cleanPct });
      }

      const readingId = `rdg-${now}-${crypto.randomBytes(3).toString('hex')}`;
      db.exec('BEGIN;');
      try {
        db.prepare(`
          INSERT INTO bin_capacity_readings (
            id, bin_id, source_type, capacity_percentage, sensor_id, notes, is_valid, recorded_at
          ) VALUES (?, ?, 'sensor', ?, ?, ?, 1, ?)
        `).run(
          readingId,
          binRow.bin_id,
          cleanPct,
          sensorId ? String(sensorId).trim() : binRow.sensor_id,
          'Automated IoT sensor reading',
          eventTs
        );

        db.prepare(`
          UPDATE bins
          SET current_capacity = ?,
              capacity_source = 'sensor',
              sensor_status = 'online',
              last_sensor_heartbeat = ?,
              last_capacity_update = ?,
              updated_at = ?
          WHERE bin_id = ?
        `).run(cleanPct, now, eventTs, now, binRow.bin_id);

        // Resolve any open SENSOR_OFFLINE notification for this bin
        const resolvedOffline = db
          .prepare(`
            UPDATE notifications
            SET status = 'RESOLVED', resolved_at = ?
            WHERE bin_id = ? AND notification_type = 'SENSOR_OFFLINE' AND status = 'ACTIVE'
          `)
          .run(now, binRow.bin_id);

        if (resolvedOffline.changes > 0) {
          broadcastRealtime('notification:updated', { binId: binRow.bin_id, timestamp: now });
        }

        evaluateThresholdAndNotify(binRow, cleanPct, now);
        db.exec('COMMIT;');
      } catch (err) {
        db.exec('ROLLBACK;');
        throw err;
      }

      broadcastRealtime('bin:updated', {
        binId: binRow.bin_id,
        capacity: cleanPct,
        capacitySource: 'sensor',
        sensorStatus: 'online',
        timestamp: now,
      });

      return res.status(201).json({
        success: true,
        readingId,
        binId: binRow.bin_id,
        currentCapacity: cleanPct,
        capacitySource: 'sensor',
        sensorStatus: 'online',
      });
    } catch (err: any) {
      console.error('Error in POST /api/sensors/readings:', err);
      return res.status(500).json({ error: 'Failed to ingest sensor telemetry.' });
    }
  });

  // =========================================================================
  // REAL BIN MANAGEMENT & CAPACITY MONITORING
  // =========================================================================
  app.get('/api/bins', (_req, res) => {
    try {
      checkStaleSensors();
    } catch {
      // non-blocking
    }

    const rows = db
      .prepare(`
        SELECT b.*,
               w.full_name as assigned_worker_name,
               w.assigned_zone as assigned_worker_zone,
               (
                 SELECT a.id FROM collection_assignments a
                 WHERE a.bin_id = b.bin_id AND a.status IN ('PENDING', 'ASSIGNED', 'ACCEPTED', 'IN_PROGRESS')
                 ORDER BY a.assigned_at DESC LIMIT 1
               ) as active_assignment_id,
               (
                 SELECT a.status FROM collection_assignments a
                 WHERE a.bin_id = b.bin_id AND a.status IN ('PENDING', 'ASSIGNED', 'ACCEPTED', 'IN_PROGRESS')
                 ORDER BY a.assigned_at DESC LIMIT 1
               ) as active_assignment_status,
               (
                 SELECT a.assigned_worker_id FROM collection_assignments a
                 WHERE a.bin_id = b.bin_id AND a.status IN ('PENDING', 'ASSIGNED', 'ACCEPTED', 'IN_PROGRESS')
                 ORDER BY a.assigned_at DESC LIMIT 1
               ) as active_assignment_worker_id,
               (
                 SELECT uw.full_name FROM collection_assignments a
                 LEFT JOIN users uw ON uw.id = a.assigned_worker_id
                 WHERE a.bin_id = b.bin_id AND a.status IN ('PENDING', 'ASSIGNED', 'ACCEPTED', 'IN_PROGRESS')
                 ORDER BY a.assigned_at DESC LIMIT 1
               ) as active_assignment_worker_name
        FROM bins b
        LEFT JOIN users w ON w.id = b.assigned_worker_id
        ORDER BY b.current_capacity DESC, b.bin_id ASC
      `)
      .all() as Array<any>;

    const bins = rows.map((r) => ({
      ...r,
      ward: r.ward || r.zone || 'General',
      monitoring_method: r.monitoring_method || (r.sensor_id ? 'iot' : 'manual'),
      status_label: getBinStatusLabel(Number(r.current_capacity || 0)),
      recommended_action: getDefaultBinAction(Number(r.current_capacity || 0)),
    }));

    return res.json({ bins });
  });

  app.get('/api/bins/:binId/readings', (req, res) => {
    const bin = db.prepare('SELECT bin_id FROM bins WHERE bin_id = ?').get(req.params.binId);
    if (!bin) {
      return res.status(404).json({ error: 'Bin not found.' });
    }
    const readings = db
      .prepare(`
        SELECT r.*, u.full_name as worker_name
        FROM bin_capacity_readings r
        LEFT JOIN users u ON u.id = r.worker_id
        WHERE r.bin_id = ?
        ORDER BY r.recorded_at DESC
        LIMIT 50
      `)
      .all(req.params.binId);
    return res.json({ readings });
  });

  app.post('/api/bins/:binId/manual-reading', requireAuth(['collector', 'admin']), (req: AuthedRequest, res) => {
    try {
      const binId = req.params.binId;
      const { capacityPercentage, notes, photoUrl } = req.body;

      const pctNum = Number(capacityPercentage);
      if (!Number.isFinite(pctNum) || pctNum < 0 || pctNum > 100) {
        return res.status(400).json({ error: 'Capacity percentage must be an integer between 0 and 100.' });
      }
      const cleanPct = Math.round(pctNum);

      const binRow = db.prepare('SELECT * FROM bins WHERE bin_id = ?').get(binId) as any;
      if (!binRow) {
        return res.status(404).json({ error: `Registered bin "${binId}" not found.` });
      }
      if (binRow.operational_status !== 'active') {
        return res.status(409).json({
          error: `Bin ${binId} is marked "${binRow.operational_status}". Re-activate the bin before logging capacity readings.`,
        });
      }

      if (req.user!.role === 'collector') {
        const activeTaskForWorker = db
          .prepare(`
            SELECT id FROM collection_assignments
            WHERE bin_id = ? AND assigned_worker_id = ? AND status IN ('ASSIGNED', 'ACCEPTED', 'IN_PROGRESS')
            LIMIT 1
          `)
          .get(binId, req.user!.id);

        if (
          binRow.assigned_worker_id &&
          binRow.assigned_worker_id !== req.user!.id &&
          !activeTaskForWorker
        ) {
          return res.status(403).json({
            error: `Access denied: bin ${binId} is assigned to another worker. Only an administrator or the assigned worker can log manual inspection readings.`,
          });
        }
      }

      const now = Date.now();
      const readingId = `rdg-${now}-${crypto.randomBytes(3).toString('hex')}`;
      const cleanPhoto = typeof photoUrl === 'string' && photoUrl.length <= 1_500_000 ? photoUrl : null;
      const cleanNotes = typeof notes === 'string' && notes.trim() ? notes.trim() : 'Manual field capacity verification';

      db.exec('BEGIN;');
      try {
        db.prepare(`
          INSERT INTO bin_capacity_readings (
            id, bin_id, source_type, capacity_percentage, worker_id, photo_url, notes, is_valid, recorded_at
          ) VALUES (?, ?, 'manual', ?, ?, ?, ?, 1, ?)
        `).run(readingId, binId, cleanPct, req.user!.id, cleanPhoto, cleanNotes, now);

        db.prepare(`
          UPDATE bins
          SET current_capacity = ?,
              capacity_source = 'manual',
              last_capacity_update = ?,
              updated_at = ?
          WHERE bin_id = ?
        `).run(cleanPct, now, now, binId);

        evaluateThresholdAndNotify(binRow, cleanPct, now);

        writeAuditLog({
          actorUserId: req.user!.id,
          actorRole: req.user!.role,
          action: 'MANUAL_CAPACITY_RECORDED',
          entityType: 'bin',
          entityId: binId,
          details: `Recorded verified manual capacity of ${cleanPct}% (${cleanNotes}).`,
        });
        db.exec('COMMIT;');
      } catch (err) {
        db.exec('ROLLBACK;');
        throw err;
      }

      const updated = db.prepare('SELECT * FROM bins WHERE bin_id = ?').get(binId);
      broadcastRealtime('bin:updated', {
        binId,
        capacity: cleanPct,
        capacitySource: 'manual',
        timestamp: now,
      });

      return res.status(201).json({
        success: true,
        readingId,
        bin: updated,
      });
    } catch (err: any) {
      console.error('Error in manual-reading:', err);
      return res.status(500).json({ error: 'Failed to record verified capacity reading.' });
    }
  });

  app.get('/api/admin/workers', requireAuth(['admin']), (_req, res) => {
    const workers = db
      .prepare(`
        SELECT id, full_name, phone_number, assigned_zone, is_available
        FROM users
        WHERE role = 'collector' AND is_active = 1 AND LOWER(COALESCE(approval_status, 'approved')) = 'approved'
        ORDER BY full_name ASC
      `)
      .all();
    return res.json({ workers });
  });

  app.post('/api/admin/bins', requireAuth(['admin']), (req: AuthedRequest, res) => {
    try {
      const {
        binId,
        binName,
        wasteCategory,
        location,
        zone,
        ward,
        assignedWard,
        monitoringMethod,
        latitude = null,
        longitude = null,
        sensorId = null,
        operationalStatus = 'active',
        assignedWorkerId = null,
      } = req.body;

      const cleanBinId = typeof binId === 'string' ? binId.trim().toUpperCase() : '';
      if (!cleanBinId || cleanBinId.length < 3) {
        return res.status(400).json({ error: 'A unique Bin ID (min 3 characters) is required (e.g. BIN-PLASTIC-01).' });
      }
      if (!binName || typeof binName !== 'string' || binName.trim().length < 2) {
        return res.status(400).json({ error: 'Bin display name is required.' });
      }
      if (!VALID_CATEGORIES.includes(wasteCategory)) {
        return res.status(400).json({ error: 'Please select a valid waste category.' });
      }
      if (!location || typeof location !== 'string' || location.trim().length < 2) {
        return res.status(400).json({ error: 'Bin physical location is required.' });
      }

      const rawWard = assignedWard || ward || zone;
      const cleanWard = typeof rawWard === 'string' && rawWard.trim() ? rawWard.trim() : 'General';

      const existingId = db.prepare('SELECT id FROM bins WHERE bin_id = ?').get(cleanBinId);
      if (existingId) {
        return res.status(409).json({ error: `Bin ID "${cleanBinId}" is already registered.` });
      }

      const cleanSensorId = typeof sensorId === 'string' && sensorId.trim() ? sensorId.trim() : null;
      if (cleanSensorId) {
        const dupSensor = db.prepare('SELECT bin_id FROM bins WHERE sensor_id = ?').get(cleanSensorId) as any;
        if (dupSensor) {
          return res.status(409).json({
            error: `Sensor ID "${cleanSensorId}" is already assigned to bin ${dupSensor.bin_id}.`,
          });
        }
      }

      const cleanMethod =
        monitoringMethod === 'iot' || monitoringMethod === 'manual'
          ? monitoringMethod
          : cleanSensorId
            ? 'iot'
            : 'manual';

      let validWorkerId: string | null = null;
      if (assignedWorkerId) {
        const w = db
          .prepare(
            "SELECT id FROM users WHERE id = ? AND role = 'collector' AND is_active = 1 AND LOWER(COALESCE(approval_status, 'approved')) = 'approved'"
          )
          .get(assignedWorkerId);
        if (!w) {
          return res.status(400).json({ error: 'Selected worker is not an active approved collection worker.' });
        }
        validWorkerId = assignedWorkerId;
      }

      const safeStatus = ['active', 'inactive', 'maintenance'].includes(operationalStatus)
        ? operationalStatus
        : 'active';
      const now = Date.now();
      const id = `bin-${now}-${crypto.randomBytes(3).toString('hex')}`;

      db.prepare(`
        INSERT INTO bins (
          id, bin_id, bin_name, waste_category, location, zone, ward, latitude, longitude,
          current_capacity, capacity_source, monitoring_method, sensor_id, sensor_status,
          operational_status, assigned_worker_id, created_at, updated_at
        ) VALUES (?, ?, ?, ?, ?, ?, ?, ?, ?, 0, 'unmeasured', ?, ?, ?, ?, ?, ?, ?)
      `).run(
        id,
        cleanBinId,
        binName.trim(),
        wasteCategory,
        location.trim(),
        cleanWard,
        cleanWard,
        typeof latitude === 'number' && Number.isFinite(latitude) ? latitude : null,
        typeof longitude === 'number' && Number.isFinite(longitude) ? longitude : null,
        cleanMethod,
        cleanSensorId,
        cleanSensorId ? 'offline' : 'unconfigured',
        safeStatus,
        validWorkerId,
        now,
        now
      );

      writeAuditLog({
        actorUserId: req.user!.id,
        actorRole: 'admin',
        action: 'BIN_REGISTERED',
        entityType: 'bin',
        entityId: cleanBinId,
        details: `Registered bin ${cleanBinId} (${wasteCategory}, Ward: ${cleanWard}, Method: ${cleanMethod}) at ${location.trim()}.`,
      });

      const created = db.prepare('SELECT * FROM bins WHERE id = ?').get(id);
      broadcastRealtime('bin:updated', { binId: cleanBinId, timestamp: now });
      broadcastRealtime('admin:updated', { entity: 'bins', binId: cleanBinId });

      return res.status(201).json({ success: true, bin: created });
    } catch (err: any) {
      console.error('Error registering bin:', err);
      return res.status(500).json({ error: 'Failed to register bin.' });
    }
  });

  app.patch('/api/admin/bins/:binId', requireAuth(['admin']), (req: AuthedRequest, res) => {
    try {
      const binId = req.params.binId;
      const existing = db.prepare('SELECT * FROM bins WHERE bin_id = ?').get(binId) as any;
      if (!existing) {
        return res.status(404).json({ error: `Bin "${binId}" not found.` });
      }

      const {
        binName,
        wasteCategory,
        location,
        zone,
        ward,
        assignedWard,
        monitoringMethod,
        latitude,
        longitude,
        sensorId,
        operationalStatus,
        assignedWorkerId,
      } = req.body;

      const nextName = typeof binName === 'string' && binName.trim() ? binName.trim() : existing.bin_name;
      const nextCat = VALID_CATEGORIES.includes(wasteCategory) ? wasteCategory : existing.waste_category;
      const nextLoc = typeof location === 'string' && location.trim() ? location.trim() : existing.location;
      const rawWard = assignedWard ?? ward ?? zone;
      const nextWard = typeof rawWard === 'string' && rawWard.trim() ? rawWard.trim() : (existing.ward || existing.zone);
      const nextMethod = ['iot', 'manual'].includes(monitoringMethod)
        ? monitoringMethod
        : existing.monitoring_method || 'manual';
      const nextLat = latitude === null ? null : (typeof latitude === 'number' && Number.isFinite(latitude) ? latitude : existing.latitude);
      const nextLng = longitude === null ? null : (typeof longitude === 'number' && Number.isFinite(longitude) ? longitude : existing.longitude);
      const nextOp = ['active', 'inactive', 'maintenance'].includes(operationalStatus)
        ? operationalStatus
        : existing.operational_status;

      let nextSensorId = existing.sensor_id;
      let nextSensorStatus = existing.sensor_status;
      if (sensorId !== undefined) {
        const cleanSensor = typeof sensorId === 'string' && sensorId.trim() ? sensorId.trim() : null;
        if (cleanSensor && cleanSensor !== existing.sensor_id) {
          const dup = db.prepare('SELECT bin_id FROM bins WHERE sensor_id = ? AND bin_id != ?').get(cleanSensor, binId) as any;
          if (dup) {
            return res.status(409).json({ error: `Sensor ID "${cleanSensor}" is already bound to ${dup.bin_id}.` });
          }
        }
        nextSensorId = cleanSensor;
        if (!cleanSensor) {
          nextSensorStatus = 'unconfigured';
        } else if (cleanSensor !== existing.sensor_id) {
          nextSensorStatus = 'offline';
        }
      }

      let nextWorkerId = existing.assigned_worker_id;
      if (assignedWorkerId !== undefined) {
        if (!assignedWorkerId) {
          nextWorkerId = null;
        } else {
          const w = db
            .prepare(
              "SELECT id FROM users WHERE id = ? AND role = 'collector' AND is_active = 1 AND LOWER(COALESCE(approval_status, 'approved')) = 'approved'"
            )
            .get(assignedWorkerId);
          if (!w) {
            return res.status(400).json({ error: 'Selected worker is not an active approved collector.' });
          }
          nextWorkerId = assignedWorkerId;
        }
      }

      const now = Date.now();
      db.prepare(`
        UPDATE bins
        SET bin_name = ?, waste_category = ?, location = ?, zone = ?, ward = ?,
            latitude = ?, longitude = ?, monitoring_method = ?, sensor_id = ?, sensor_status = ?,
            operational_status = ?, assigned_worker_id = ?, updated_at = ?
        WHERE bin_id = ?
      `).run(
        nextName,
        nextCat,
        nextLoc,
        nextWard,
        nextWard,
        nextLat,
        nextLng,
        nextMethod,
        nextSensorId,
        nextSensorStatus,
        nextOp,
        nextWorkerId,
        now,
        binId
      );

      writeAuditLog({
        actorUserId: req.user!.id,
        actorRole: 'admin',
        action: 'BIN_UPDATED',
        entityType: 'bin',
        entityId: binId,
        details: `Updated bin ${binId} (status=${nextOp}, ward=${nextWard}, method=${nextMethod}, location=${nextLoc}).`,
      });

      const updated = db.prepare('SELECT * FROM bins WHERE bin_id = ?').get(binId);
      broadcastRealtime('bin:updated', { binId, timestamp: now });
      broadcastRealtime('admin:updated', { entity: 'bins', binId });

      return res.json({ success: true, bin: updated });
    } catch (err: any) {
      console.error('Error updating bin:', err);
      return res.status(500).json({ error: 'Failed to update bin configuration.' });
    }
  });

  app.delete('/api/admin/bins/:binId', requireAuth(['admin']), (req: AuthedRequest, res) => {
    const binId = req.params.binId;
    const existing = db.prepare('SELECT bin_id FROM bins WHERE bin_id = ?').get(binId);
    if (!existing) {
      return res.status(404).json({ error: 'Bin not found.' });
    }

    db.prepare('DELETE FROM bins WHERE bin_id = ?').run(binId);
    writeAuditLog({
      actorUserId: req.user!.id,
      actorRole: 'admin',
      action: 'BIN_DELETED',
      entityType: 'bin',
      entityId: binId,
      details: `Removed bin ${binId} from active inventory.`,
    });

    broadcastRealtime('bin:updated', { binId, deleted: true, timestamp: Date.now() });
    broadcastRealtime('admin:updated', { entity: 'bins', binId });
    return res.json({ success: true });
  });

  // =========================================================================
  // COLLECTION ASSIGNMENTS & VERIFIED WORKER COMPLETION WORKFLOW
  // =========================================================================
  app.get('/api/assignments', requireAuth(['collector', 'admin']), (req: AuthedRequest, res) => {
    const user = req.user!;
    const query = `
      SELECT a.*,
             b.bin_name, b.waste_category, b.location, b.zone, b.ward, b.current_capacity,
             b.capacity_source, b.monitoring_method, b.latitude, b.longitude, b.sensor_status,
             w.full_name as worker_name, w.phone_number as worker_phone, w.assigned_zone as worker_zone,
             adm.full_name as assigned_by_name,
             ch.before_photo_url, ch.after_photo_url, ch.capacity_before,
             ch.actual_remaining_capacity, ch.remarks as history_remarks
      FROM collection_assignments a
      JOIN bins b ON b.bin_id = a.bin_id
      LEFT JOIN users w ON w.id = a.assigned_worker_id
      LEFT JOIN users adm ON adm.id = a.assigned_by_admin_id
      LEFT JOIN collection_history ch ON ch.assignment_id = a.id
      ${user.role === 'collector' ? 'WHERE a.assigned_worker_id = ?' : ''}
      ORDER BY
        CASE a.status
          WHEN 'PENDING' THEN 1
          WHEN 'IN_PROGRESS' THEN 2
          WHEN 'ACCEPTED' THEN 3
          WHEN 'ASSIGNED' THEN 4
          WHEN 'COMPLETED' THEN 5
          ELSE 6
        END,
        CASE a.priority
          WHEN 'Critical' THEN 1
          WHEN 'High' THEN 2
          WHEN 'Medium' THEN 3
          ELSE 4
        END,
        a.assigned_at DESC
    `;

    const assignments = user.role === 'collector'
      ? db.prepare(query).all(user.id)
      : db.prepare(query).all();

    return res.json({ assignments });
  });

  app.post('/api/admin/assignments', requireAuth(['admin']), (req: AuthedRequest, res) => {
    try {
      const { binId, workerId, priority, notes = '' } = req.body;
      if (!binId) {
        return res.status(400).json({ error: 'binId is required to create or update a collection task.' });
      }

      const bin = db.prepare('SELECT * FROM bins WHERE bin_id = ?').get(binId) as any;
      if (!bin) {
        return res.status(404).json({ error: `Bin "${binId}" not found.` });
      }

      let worker: DbUser | undefined;
      if (workerId) {
        worker = db
          .prepare(
            "SELECT * FROM users WHERE id = ? AND role = 'collector' AND is_active = 1 AND LOWER(COALESCE(approval_status, 'approved')) = 'approved'"
          )
          .get(workerId) as unknown as DbUser | undefined;
        if (!worker) {
          return res.status(404).json({ error: 'Selected worker is not an active approved collection worker.' });
        }
      }

      const openTask = db
        .prepare(`
          SELECT * FROM collection_assignments
          WHERE bin_id = ? AND status IN ('PENDING', 'ASSIGNED', 'ACCEPTED', 'IN_PROGRESS')
          LIMIT 1
        `)
        .get(binId) as any;

      const cleanPriority = ['Critical', 'High', 'Medium', 'Low'].includes(priority)
        ? priority
        : bin.current_capacity >= 100
          ? 'Critical'
          : bin.current_capacity >= 80
            ? 'High'
            : 'Medium';

      const now = Date.now();
      const cleanNotes = typeof notes === 'string' && notes.trim() ? notes.trim() : null;

      // Transition an existing PENDING task -> ASSIGNED when worker is selected
      if (openTask) {
        if (openTask.status === 'PENDING' && worker) {
          db.exec('BEGIN;');
          try {
            db.prepare(`
              UPDATE collection_assignments
              SET assigned_worker_id = ?,
                  assigned_by_admin_id = ?,
                  priority = ?,
                  status = 'ASSIGNED',
                  notes = COALESCE(?, notes),
                  assigned_at = ?
              WHERE id = ?
            `).run(worker.id, req.user!.id, cleanPriority, cleanNotes, now, openTask.id);

            db.prepare(`UPDATE bins SET assigned_worker_id = ?, updated_at = ? WHERE bin_id = ?`).run(
              worker.id,
              now,
              binId
            );

            createOperationalNotification({
              binId,
              location: bin.location,
              wasteCategory: bin.waste_category,
              capacityReading: bin.current_capacity,
              notificationType: 'COLLECTION_ASSIGNED',
              priority: cleanPriority === 'Critical' ? 'Critical' : 'High',
              title: `New Collection Task: ${binId}`,
              message: `You have been assigned to collect bin ${binId} (${bin.waste_category}) at ${bin.location}. Current capacity: ${bin.current_capacity}%.`,
              targetRole: 'collector',
              targetUserId: worker.id,
              relatedAssignmentId: openTask.id,
            });

            writeAuditLog({
              actorUserId: req.user!.id,
              actorRole: 'admin',
              action: 'COLLECTION_ASSIGNED',
              entityType: 'collection_assignment',
              entityId: openTask.id,
              details: `Assigned pending task ${openTask.id} for ${binId} (${bin.current_capacity}%) to ${worker.full_name}.`,
            });

            db.exec('COMMIT;');
          } catch (err) {
            db.exec('ROLLBACK;');
            throw err;
          }

          broadcastRealtime('assignment:updated', { assignmentId: openTask.id, binId, status: 'ASSIGNED', timestamp: now });
          broadcastRealtime('bin:updated', { binId, assignedWorkerId: worker.id, timestamp: now });
          broadcastRealtime('admin:updated', { entity: 'assignments', assignmentId: openTask.id });
          return res.status(200).json({ success: true, assignmentId: openTask.id, status: 'ASSIGNED' });
        }

        return res.status(409).json({
          error: `Bin ${binId} already has an open collection task (${openTask.id} – ${openTask.status}).`,
        });
      }

      const assignmentId = `ASN-${now}-${crypto.randomBytes(3).toString('hex').toUpperCase()}`;
      const targetStatus = worker ? 'ASSIGNED' : 'PENDING';

      db.exec('BEGIN;');
      try {
        db.prepare(`
          INSERT INTO collection_assignments (
            id, bin_id, assigned_worker_id, assigned_by_admin_id,
            priority, status, notes, assigned_at
          ) VALUES (?, ?, ?, ?, ?, ?, ?, ?)
        `).run(
          assignmentId,
          binId,
          worker ? worker.id : null,
          req.user!.id,
          cleanPriority,
          targetStatus,
          cleanNotes,
          now
        );

        if (worker) {
          db.prepare(`
            UPDATE bins SET assigned_worker_id = ?, updated_at = ? WHERE bin_id = ?
          `).run(worker.id, now, binId);

          createOperationalNotification({
            binId,
            location: bin.location,
            wasteCategory: bin.waste_category,
            capacityReading: bin.current_capacity,
            notificationType: 'COLLECTION_ASSIGNED',
            priority: cleanPriority === 'Critical' ? 'Critical' : 'High',
            title: `New Collection Task: ${binId}`,
            message: `You have been assigned to collect bin ${binId} (${bin.waste_category}) at ${bin.location}. Current capacity: ${bin.current_capacity}%.`,
            targetRole: 'collector',
            targetUserId: worker.id,
            relatedAssignmentId: assignmentId,
          });
        }

        writeAuditLog({
          actorUserId: req.user!.id,
          actorRole: 'admin',
          action: worker ? 'COLLECTION_ASSIGNED' : 'COLLECTION_TASK_PENDING',
          entityType: 'collection_assignment',
          entityId: assignmentId,
          details: worker
            ? `Assigned ${binId} (${bin.current_capacity}%) to ${worker.full_name} [${cleanPriority}].`
            : `Queued Pending collection task for ${binId} (${bin.current_capacity}%) [${cleanPriority}].`,
        });

        db.exec('COMMIT;');
      } catch (err) {
        db.exec('ROLLBACK;');
        throw err;
      }

      broadcastRealtime('assignment:updated', { assignmentId, binId, status: targetStatus, timestamp: now });
      if (worker) {
        broadcastRealtime('bin:updated', { binId, assignedWorkerId: worker.id, timestamp: now });
      }
      broadcastRealtime('admin:updated', { entity: 'assignments', assignmentId });

      return res.status(201).json({ success: true, assignmentId, status: targetStatus });
    } catch (err: any) {
      console.error('Error creating assignment:', err);
      return res.status(500).json({ error: 'Failed to create collection task.' });
    }
  });

  app.patch('/api/assignments/:id/accept', requireAuth(['collector', 'admin']), (req: AuthedRequest, res) => {
    const id = req.params.id;
    const task = db.prepare('SELECT * FROM collection_assignments WHERE id = ?').get(id) as any;
    if (!task) return res.status(404).json({ error: 'Collection assignment not found.' });
    if (req.user!.role === 'collector' && task.assigned_worker_id !== req.user!.id) {
      return res.status(403).json({ error: 'You are not authorized to accept another worker\'s assignment.' });
    }
    if (task.status !== 'ASSIGNED') {
      return res.status(409).json({ error: `Cannot accept task in "${task.status}" status.` });
    }

    const now = Date.now();
    db.prepare(`UPDATE collection_assignments SET status = 'ACCEPTED', accepted_at = ? WHERE id = ?`).run(now, id);
    writeAuditLog({
      actorUserId: req.user!.id,
      actorRole: req.user!.role,
      action: 'COLLECTION_ACCEPTED',
      entityType: 'collection_assignment',
      entityId: id,
      details: `Worker accepted assignment ${id} for bin ${task.bin_id}.`,
    });

    broadcastRealtime('assignment:updated', { assignmentId: id, binId: task.bin_id, status: 'ACCEPTED', timestamp: now });
    return res.json({ success: true, status: 'ACCEPTED' });
  });

  app.patch('/api/assignments/:id/start', requireAuth(['collector', 'admin']), (req: AuthedRequest, res) => {
    const id = req.params.id;
    const task = db.prepare('SELECT * FROM collection_assignments WHERE id = ?').get(id) as any;
    if (!task) return res.status(404).json({ error: 'Collection assignment not found.' });
    if (req.user!.role === 'collector' && task.assigned_worker_id !== req.user!.id) {
      return res.status(403).json({ error: 'You are not authorized to start another worker\'s assignment.' });
    }
    if (!['ASSIGNED', 'ACCEPTED'].includes(task.status)) {
      return res.status(409).json({ error: `Cannot start task in "${task.status}" status.` });
    }

    const now = Date.now();
    db.prepare(`
      UPDATE collection_assignments
      SET status = 'IN_PROGRESS', accepted_at = COALESCE(accepted_at, ?), started_at = ?
      WHERE id = ?
    `).run(now, now, id);

    writeAuditLog({
      actorUserId: req.user!.id,
      actorRole: req.user!.role,
      action: 'COLLECTION_STARTED',
      entityType: 'collection_assignment',
      entityId: id,
      details: `Worker started collection on bin ${task.bin_id}.`,
    });

    broadcastRealtime('assignment:updated', { assignmentId: id, binId: task.bin_id, status: 'IN_PROGRESS', timestamp: now });
    return res.json({ success: true, status: 'IN_PROGRESS' });
  });

  app.post('/api/assignments/:id/complete', requireAuth(['collector', 'admin']), (req: AuthedRequest, res) => {
    try {
      const id = req.params.id;
      const { beforePhotoUrl, afterPhotoUrl, actualRemainingCapacity, remarks = '' } = req.body;

      const task = db.prepare('SELECT * FROM collection_assignments WHERE id = ?').get(id) as any;
      if (!task) return res.status(404).json({ error: 'Collection assignment not found.' });

      if (req.user!.role === 'collector' && task.assigned_worker_id !== req.user!.id) {
        return res.status(403).json({
          error: 'Authorization denied: only the assigned worker or an administrator may verify completion.',
        });
      }

      if (!['PENDING', 'ASSIGNED', 'ACCEPTED', 'IN_PROGRESS'].includes(task.status)) {
        return res.status(409).json({ error: `Assignment ${id} is already "${task.status}".` });
      }

      if (!beforePhotoUrl || typeof beforePhotoUrl !== 'string' || !beforePhotoUrl.startsWith('data:image/')) {
        return res.status(400).json({ error: 'A valid before-collection photograph is required for verification.' });
      }
      if (!afterPhotoUrl || typeof afterPhotoUrl !== 'string' || !afterPhotoUrl.startsWith('data:image/')) {
        return res.status(400).json({ error: 'A valid after-collection photograph is required for verification.' });
      }

      const capNum = Number(actualRemainingCapacity);
      if (!Number.isFinite(capNum) || capNum < 0 || capNum > 100) {
        return res.status(400).json({
          error: 'Actual remaining capacity percentage must be entered as a number between 0 and 100.',
        });
      }
      const cleanRemainingCap = Math.round(capNum);

      const binRow = db.prepare('SELECT * FROM bins WHERE bin_id = ?').get(task.bin_id) as any;
      if (!binRow) return res.status(404).json({ error: 'Associated bin record no longer exists.' });

      const now = Date.now();
      const historyId = `HST-${now}-${crypto.randomBytes(3).toString('hex').toUpperCase()}`;
      const readingId = `rdg-${now}-${crypto.randomBytes(3).toString('hex')}`;
      const cleanRemarks = typeof remarks === 'string' && remarks.trim()
        ? remarks.trim()
        : `Verified collection completed; remaining capacity ${cleanRemainingCap}%.`;

      db.exec('BEGIN;');
      try {
        db.prepare(`
          UPDATE collection_assignments
          SET status = 'COMPLETED',
              assigned_worker_id = COALESCE(assigned_worker_id, ?),
              accepted_at = COALESCE(accepted_at, ?),
              started_at = COALESCE(started_at, ?),
              completed_at = ?
          WHERE id = ?
        `).run(req.user!.id, now, now, now, id);

        db.prepare(`
          INSERT INTO collection_history (
            id, assignment_id, bin_id, worker_id,
            before_photo_url, after_photo_url,
            capacity_before, actual_remaining_capacity,
            remarks, started_at, completed_at, created_at
          ) VALUES (?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?)
        `).run(
          historyId,
          id,
          task.bin_id,
          task.assigned_worker_id || req.user!.id,
          beforePhotoUrl,
          afterPhotoUrl,
          binRow.current_capacity,
          cleanRemainingCap,
          cleanRemarks,
          task.started_at || now,
          now,
          now
        );

        db.prepare(`
          INSERT INTO bin_capacity_readings (
            id, bin_id, source_type, capacity_percentage, worker_id, photo_url, notes, is_valid, recorded_at
          ) VALUES (?, ?, 'manual', ?, ?, ?, ?, 1, ?)
        `).run(
          readingId,
          task.bin_id,
          cleanRemainingCap,
          req.user!.id,
          afterPhotoUrl,
          `Post-collection verified reading (${id}): ${cleanRemarks}`,
          now
        );

        db.prepare(`
          UPDATE bins
          SET current_capacity = ?,
              capacity_source = 'manual',
              last_capacity_update = ?,
              last_collection_at = ?,
              updated_at = ?
          WHERE bin_id = ?
        `).run(cleanRemainingCap, now, now, now, task.bin_id);

        // Close active assignment notification for this task
        db.prepare(`
          UPDATE notifications
          SET status = 'RESOLVED', resolved_at = ?
          WHERE related_assignment_id = ? AND notification_type = 'COLLECTION_ASSIGNED' AND status = 'ACTIVE'
        `).run(now, id);

        if (cleanRemainingCap < 80) {
          db.prepare(`
            UPDATE notifications
            SET status = 'RESOLVED', resolved_at = ?
            WHERE bin_id = ? AND notification_type IN ('ALMOST_FULL', 'CRITICAL_FULL_BIN') AND status = 'ACTIVE'
          `).run(now, task.bin_id);

          createOperationalNotification({
            binId: task.bin_id,
            location: binRow.location,
            wasteCategory: binRow.waste_category,
            capacityReading: cleanRemainingCap,
            notificationType: 'BIN_CLEARED',
            priority: 'Info',
            title: `Bin Cleared & Verified: ${task.bin_id}`,
            message: `Bin ${task.bin_id} at ${binRow.location} was emptied by ${req.user!.full_name}. Verified remaining capacity: ${cleanRemainingCap}%.`,
            targetRole: 'admin',
            relatedAssignmentId: id,
            status: 'RESOLVED',
          });
        } else {
          evaluateThresholdAndNotify(binRow, cleanRemainingCap, now);
        }

        createOperationalNotification({
          binId: task.bin_id,
          location: binRow.location,
          wasteCategory: binRow.waste_category,
          capacityReading: cleanRemainingCap,
          notificationType: 'COLLECTION_COMPLETED',
          priority: 'Info',
          title: `Collection Completed: ${task.bin_id}`,
          message: `Worker ${req.user!.full_name} completed assignment ${id} for bin ${task.bin_id} (${binRow.location}) with verified photos. Remaining capacity: ${cleanRemainingCap}%.`,
          targetRole: 'admin',
          relatedAssignmentId: id,
        });

        writeAuditLog({
          actorUserId: req.user!.id,
          actorRole: req.user!.role,
          action: 'COLLECTION_COMPLETED_VERIFIED',
          entityType: 'collection_history',
          entityId: historyId,
          details: `Completed ${id} for bin ${task.bin_id}. Before=${binRow.current_capacity}%, Verified After=${cleanRemainingCap}%.`,
        });

        db.exec('COMMIT;');
      } catch (err) {
        db.exec('ROLLBACK;');
        throw err;
      }

      broadcastRealtime('assignment:updated', { assignmentId: id, binId: task.bin_id, status: 'COMPLETED', timestamp: now });
      broadcastRealtime('collection:completed', { historyId, assignmentId: id, binId: task.bin_id, remainingCapacity: cleanRemainingCap, timestamp: now });
      broadcastRealtime('bin:updated', { binId: task.bin_id, capacity: cleanRemainingCap, capacitySource: 'manual', emptied: cleanRemainingCap < 80, timestamp: now });
      broadcastRealtime('notification:updated', { binId: task.bin_id, timestamp: now });
      broadcastRealtime('admin:updated', { entity: 'collections', binId: task.bin_id });

      return res.json({
        success: true,
        historyId,
        binId: task.bin_id,
        actualRemainingCapacity: cleanRemainingCap,
      });
    } catch (err: any) {
      console.error('Error completing collection assignment:', err);
      return res.status(500).json({ error: 'Failed to submit verified collection completion.' });
    }
  });

  // =========================================================================
  // NOTIFICATIONS DASHBOARD & PER-USER READ TRACKING
  // =========================================================================
  function buildNotificationVisibilityClause(user: DbUser): { where: string; params: any[] } {
    if (user.role === 'admin') {
      return {
        where: `(n.target_user_id = ? OR (n.target_user_id IS NULL AND n.target_role IN ('admin', 'all')))`,
        params: [user.id],
      };
    }
    if (user.role === 'collector') {
      return {
        where: `(n.target_user_id = ? OR (n.target_user_id IS NULL AND n.target_role IN ('collector', 'all')))`,
        params: [user.id],
      };
    }
    return {
      where: `(n.target_user_id = ? OR (n.target_user_id IS NULL AND n.target_role = 'all'))`,
      params: [user.id],
    };
  }

  app.get('/api/notifications', requireAuth(), (req: AuthedRequest, res) => {
    const user = req.user!;
    const vis = buildNotificationVisibilityClause(user);
    const filterStatus = typeof req.query.status === 'string' ? req.query.status.toUpperCase() : '';
    const filterType = typeof req.query.type === 'string' ? req.query.type.toUpperCase() : '';

    const extraConditions: string[] = [];
    const extraParams: any[] = [];
    if (['ACTIVE', 'RESOLVED'].includes(filterStatus)) {
      extraConditions.push('n.status = ?');
      extraParams.push(filterStatus);
    }
    if (filterType && filterType !== 'ALL') {
      extraConditions.push('n.notification_type = ?');
      extraParams.push(filterType);
    }

    const whereClause = [vis.where, ...extraConditions].join(' AND ');
    const rows = db
      .prepare(`
        SELECT n.*,
               CASE WHEN r.read_at IS NOT NULL THEN 1 ELSE 0 END as is_read,
               r.read_at as read_at,
               wc.title as complaint_title,
               wc.description as complaint_description,
               wc.waste_category as complaint_waste_category,
               wc.photo_data_url as complaint_photo_url,
               wc.location_text as complaint_location,
               wc.priority as complaint_priority,
               wc.status as complaint_status,
               wc.completion_photo_url as complaint_completion_photo_url
        FROM notifications n
        LEFT JOIN notification_read_status r
          ON r.notification_id = n.id AND r.user_id = ?
        LEFT JOIN waste_complaints wc
          ON wc.id = n.complaint_id
        WHERE ${whereClause}
        ORDER BY n.created_at DESC
        LIMIT 200
      `)
      .all(user.id, ...vis.params, ...extraParams);

    return res.json({ notifications: rows });
  });

  app.get('/api/notifications/summary', (req, res) => {
    const { user } = resolveSessionUser(req);
    if (!user) {
      return res.json({
        summary: { total: 0, unread: 0, read: 0, critical: 0, warning: 0, resolved: 0 },
      });
    }
    const vis = buildNotificationVisibilityClause(user);
    const rows = db
      .prepare(`
        SELECT n.priority, n.status, n.notification_type,
               CASE WHEN r.read_at IS NOT NULL THEN 1 ELSE 0 END as is_read
        FROM notifications n
        LEFT JOIN notification_read_status r
          ON r.notification_id = n.id AND r.user_id = ?
        WHERE ${vis.where}
      `)
      .all(user.id, ...vis.params) as Array<{
        priority: string;
        status: string;
        notification_type: string;
        is_read: number;
      }>;

    const total = rows.length;
    const unread = rows.filter((r) => !r.is_read).length;
    const read = total - unread;
    const critical = rows.filter((r) => r.priority === 'Critical' && r.status === 'ACTIVE').length;
    const warning = rows.filter((r) => (r.priority === 'High' || r.priority === 'Warning') && r.status === 'ACTIVE').length;
    const resolved = rows.filter((r) => r.status === 'RESOLVED').length;

    return res.json({
      summary: { total, unread, read, critical, warning, resolved },
    });
  });

  app.patch('/api/notifications/:id/read', requireAuth(), (req: AuthedRequest, res) => {
    const existing = db.prepare('SELECT id FROM notifications WHERE id = ?').get(req.params.id);
    if (!existing) return res.status(404).json({ error: 'Notification not found.' });

    const now = Date.now();
    db.prepare(`
      INSERT OR IGNORE INTO notification_read_status (notification_id, user_id, read_at)
      VALUES (?, ?, ?)
    `).run(req.params.id, req.user!.id, now);

    broadcastRealtime('notification:updated', { id: req.params.id, userId: req.user!.id, timestamp: now });
    return res.json({ success: true });
  });

  app.post('/api/notifications/read-all', requireAuth(), (req: AuthedRequest, res) => {
    const user = req.user!;
    const vis = buildNotificationVisibilityClause(user);
    const now = Date.now();
    const visibleIds = db
      .prepare(`SELECT n.id FROM notifications n WHERE ${vis.where}`)
      .all(...vis.params) as Array<{ id: string }>;

    const stmt = db.prepare(`
      INSERT OR IGNORE INTO notification_read_status (notification_id, user_id, read_at)
      VALUES (?, ?, ?)
    `);
    db.exec('BEGIN;');
    try {
      for (const row of visibleIds) {
        stmt.run(row.id, user.id, now);
      }
      db.exec('COMMIT;');
    } catch (err) {
      db.exec('ROLLBACK;');
      throw err;
    }

    broadcastRealtime('notification:updated', { userId: user.id, readAll: true, timestamp: now });
    return res.json({ success: true });
  });

  app.delete('/api/notifications/:id', requireAuth(['admin']), (req: AuthedRequest, res) => {
    const existing = db.prepare('SELECT id FROM notifications WHERE id = ?').get(req.params.id);
    if (!existing) return res.status(404).json({ error: 'Notification not found.' });
    db.prepare('DELETE FROM notifications WHERE id = ?').run(req.params.id);
    broadcastRealtime('notification:updated', { deletedId: req.params.id, timestamp: Date.now() });
    return res.json({ success: true });
  });

  // =========================================================================
  // CITIZEN WASTE COMPLAINTS & COLLECTION LOCATIONS
  // =========================================================================
  app.get('/api/locations', (_req, res) => {
    const rows = db.prepare('SELECT * FROM collection_locations WHERE active = 1 ORDER BY name ASC').all();
    return res.json({ locations: rows });
  });

  app.post('/api/admin/locations', requireAuth(['admin']), (req: AuthedRequest, res) => {
    const { name, zone, latitude, longitude, binCount = 1 } = req.body;
    if (!name || !zone) {
      return res.status(400).json({ error: 'Location name and zone are required.' });
    }
    const latNum = Number(latitude);
    const lngNum = Number(longitude);
    if (!Number.isFinite(latNum) || !Number.isFinite(lngNum)) {
      return res.status(400).json({ error: 'Valid latitude and longitude coordinates are required.' });
    }
    const id = `loc-${Date.now()}-${crypto.randomBytes(2).toString('hex')}`;
    const now = Date.now();
    db.prepare(`
      INSERT INTO collection_locations (id, name, zone, latitude, longitude, bin_count, active, created_at)
      VALUES (?, ?, ?, ?, ?, ?, 1, ?)
    `).run(id, String(name).trim(), String(zone).trim(), latNum, lngNum, Math.max(1, Number(binCount) || 1), now);

    writeAuditLog({
      actorUserId: req.user!.id,
      actorRole: 'admin',
      action: 'LOCATION_ADDED',
      entityType: 'collection_location',
      entityId: id,
      details: `Added collection location ${name.trim()} (${zone.trim()}).`,
    });
    broadcastRealtime('admin:updated', { entity: 'locations', id });
    return res.status(201).json({ success: true, id });
  });

  app.patch('/api/admin/locations/:id', requireAuth(['admin']), (req: AuthedRequest, res) => {
    const id = req.params.id;
    const existing = db.prepare('SELECT * FROM collection_locations WHERE id = ?').get(id) as any;
    if (!existing) {
      return res.status(404).json({ error: 'Collection location not found.' });
    }
    const { active } = req.body;
    const nextActive = typeof active === 'boolean' ? (active ? 1 : 0) : (existing.active ? 0 : 1);
    db.prepare('UPDATE collection_locations SET active = ? WHERE id = ?').run(nextActive, id);
    writeAuditLog({
      actorUserId: req.user!.id,
      actorRole: 'admin',
      action: 'LOCATION_STATUS_UPDATED',
      entityType: 'collection_location',
      entityId: id,
      details: `Set location "${existing.name}" active=${Boolean(nextActive)}.`,
    });
    broadcastRealtime('admin:updated', { entity: 'locations', id });
    return res.json({ success: true, active: Boolean(nextActive) });
  });

  app.post('/api/geocode/reverse', requireAuth(['citizen', 'admin']), async (req: AuthedRequest, res) => {
    try {
      const { latitude, longitude } = req.body || {};
      const validLat =
        typeof latitude === 'number' && Number.isFinite(latitude) && latitude >= -90 && latitude <= 90
          ? Number(latitude.toFixed(6))
          : null;
      const validLng =
        typeof longitude === 'number' && Number.isFinite(longitude) && longitude >= -180 && longitude <= 180
          ? Number(longitude.toFixed(6))
          : null;

      if (validLat === null || validLng === null) {
        return res.status(400).json({ error: 'Valid numeric latitude and longitude coordinates are required.' });
      }

      const nominatimUrl = new URL('https://nominatim.openstreetmap.org/reverse');
      nominatimUrl.searchParams.set('format', 'jsonv2');
      nominatimUrl.searchParams.set('lat', String(validLat));
      nominatimUrl.searchParams.set('lon', String(validLng));
      nominatimUrl.searchParams.set('zoom', '18');
      nominatimUrl.searchParams.set('addressdetails', '1');

      const controller = new AbortController();
      const timeoutHandle = setTimeout(() => controller.abort(), 7000);

      let osmResponse: globalThis.Response;
      try {
        osmResponse = await fetch(nominatimUrl.toString(), {
          method: 'GET',
          headers: {
            Accept: 'application/json',
            'Accept-Language': 'en',
            'User-Agent': 'SmartWasteAI-CleanCity/1.0',
          },
          signal: controller.signal,
        });
      } finally {
        clearTimeout(timeoutHandle);
      }

      if (osmResponse.status === 429) {
        return res.status(429).json({
          error: 'OpenStreetMap address lookup is temporarily busy. Coordinates are captured — please enter the address manually.',
        });
      }

      if (!osmResponse.ok) {
        return res.status(502).json({
          error: 'Could not look up street address automatically. Please enter the waste address manually.',
        });
      }

      const osmData = (await osmResponse.json().catch(() => null)) as any;
      const formattedAddress =
        typeof osmData?.display_name === 'string' && osmData.display_name.trim()
          ? osmData.display_name.trim()
          : null;

      if (!formattedAddress) {
        return res.status(404).json({
          error: 'No street address found for these coordinates. Please enter the address manually.',
        });
      }

      const addr = osmData?.address || {};
      const suggestedArea =
        addr.suburb ||
        addr.neighbourhood ||
        addr.quarter ||
        addr.city_district ||
        addr.town ||
        addr.city ||
        null;

      return res.json({
        formattedAddress,
        placeId: osmData?.place_id ? String(osmData.place_id) : null,
        suggestedArea: typeof suggestedArea === 'string' ? suggestedArea : null,
        provider: 'openstreetmap_nominatim',
      });
    } catch (err: any) {
      console.error('Error in /api/geocode/reverse:', err);
      return res.status(502).json({
        error: 'Unable to reach address lookup service. Coordinates are saved — enter the address manually.',
      });
    }
  });

  app.post('/api/complaints', requireAuth(['citizen', 'admin']), (req: AuthedRequest, res) => {
    try {
      const {
        title,
        wasteCategory = 'Other',
        description,
        locationText,
        latitude = null,
        longitude = null,
        gpsAccuracyMeters = null,
        zone = 'General',
        priority = 'Medium',
        photoDataUrl = null,
        photoMetadata = null,
      } = req.body;

      if (!title || typeof title !== 'string' || title.trim().length < 3) {
        return res.status(400).json({ error: 'Please provide a brief complaint title.' });
      }
      if (!locationText || typeof locationText !== 'string' || locationText.trim().length < 3) {
        return res.status(400).json({ error: 'Please provide the waste location.' });
      }

      const now = Date.now();
      const complaintId = `CMP-${now}-${crypto.randomBytes(2).toString('hex').toUpperCase()}`;
      const cleanCategory = VALID_CATEGORIES.includes(wasteCategory) ? wasteCategory : 'Other';
      const cleanPriority = ['Critical', 'High', 'Medium', 'Low'].includes(priority) ? priority : 'Medium';
      const cleanDesc = (description || '').trim() || 'Waste collection requested by citizen.';
      const cleanLoc = locationText.trim();
      const cleanZone = typeof zone === 'string' && zone.trim() ? zone.trim() : 'General';
      const cleanPhoto =
        typeof photoDataUrl === 'string' &&
        photoDataUrl.startsWith('data:image/') &&
        photoDataUrl.length <= 2_000_000
          ? photoDataUrl
          : null;

      const validLat =
        typeof latitude === 'number' && Number.isFinite(latitude) && latitude >= -90 && latitude <= 90
          ? Number(latitude.toFixed(6))
          : null;
      const validLng =
        typeof longitude === 'number' && Number.isFinite(longitude) && longitude >= -180 && longitude <= 180
          ? Number(longitude.toFixed(6))
          : null;
      const validAccuracy =
        typeof gpsAccuracyMeters === 'number' &&
        Number.isFinite(gpsAccuracyMeters) &&
        gpsAccuracyMeters >= 0 &&
        gpsAccuracyMeters <= 100000
          ? Math.round(gpsAccuracyMeters * 10) / 10
          : null;

      let cleanPhotoMetadataJson: string | null = null;
      if (cleanPhoto && photoMetadata && typeof photoMetadata === 'object') {
        const metaLat =
          typeof photoMetadata.latitude === 'number' &&
          Number.isFinite(photoMetadata.latitude) &&
          photoMetadata.latitude >= -90 &&
          photoMetadata.latitude <= 90
            ? Number(photoMetadata.latitude.toFixed(6))
            : null;
        const metaLng =
          typeof photoMetadata.longitude === 'number' &&
          Number.isFinite(photoMetadata.longitude) &&
          photoMetadata.longitude >= -180 &&
          photoMetadata.longitude <= 180
            ? Number(photoMetadata.longitude.toFixed(6))
            : null;
        const metaAcc =
          typeof photoMetadata.accuracyMeters === 'number' &&
          Number.isFinite(photoMetadata.accuracyMeters) &&
          photoMetadata.accuracyMeters >= 0 &&
          photoMetadata.accuracyMeters <= 100000
            ? Math.round(photoMetadata.accuracyMeters * 10) / 10
            : null;
        const capturedAt =
          typeof photoMetadata.capturedAt === 'number' && Number.isFinite(photoMetadata.capturedAt)
            ? photoMetadata.capturedAt
            : now;
        const allowedSources = ['camera', 'gallery'];
        const allowedStatuses = [
          'live_captured',
          'current_location_for_gallery',
          'permission_denied',
          'gps_unavailable',
          'not_captured',
        ];
        const sanitizedMeta = {
          source: allowedSources.includes(photoMetadata.source) ? photoMetadata.source : 'gallery',
          gpsStatus: allowedStatuses.includes(photoMetadata.gpsStatus)
            ? photoMetadata.gpsStatus
            : metaLat !== null && metaLng !== null
              ? 'live_captured'
              : 'not_captured',
          gpsNote:
            typeof photoMetadata.gpsNote === 'string' && photoMetadata.gpsNote.trim()
              ? photoMetadata.gpsNote.trim().slice(0, 300)
              : null,
          latitude: metaLat,
          longitude: metaLng,
          accuracyMeters: metaAcc,
          capturedAt,
          captureDate:
            typeof photoMetadata.captureDate === 'string' && photoMetadata.captureDate.trim()
              ? photoMetadata.captureDate.trim().slice(0, 60)
              : new Date(capturedAt).toLocaleDateString(),
          captureTime:
            typeof photoMetadata.captureTime === 'string' && photoMetadata.captureTime.trim()
              ? photoMetadata.captureTime.trim().slice(0, 60)
              : new Date(capturedAt).toLocaleTimeString(),
          locationAddress:
            typeof photoMetadata.locationAddress === 'string' && photoMetadata.locationAddress.trim()
              ? photoMetadata.locationAddress.trim().slice(0, 300)
              : cleanLoc,
        };
        cleanPhotoMetadataJson = JSON.stringify(sanitizedMeta);
      }

      db.exec('BEGIN;');
      try {
        db.prepare(`
          INSERT INTO waste_complaints (
            id, citizen_id, citizen_name, citizen_phone, title, waste_category,
            description, location_text, latitude, longitude, gps_accuracy_meters,
            zone, priority, photo_data_url, photo_metadata_json,
            status, assigned_collector_id, assigned_collector_name, assigned_collector_phone,
            created_at, updated_at
          ) VALUES (?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?, 'Submitted', NULL, NULL, NULL, ?, ?)
        `).run(
          complaintId,
          req.user!.id,
          req.user!.full_name,
          req.user!.phone_number,
          title.trim(),
          cleanCategory,
          cleanDesc,
          cleanLoc,
          validLat,
          validLng,
          validAccuracy,
          cleanZone,
          cleanPriority,
          cleanPhoto,
          cleanPhotoMetadataJson,
          now,
          now
        );

        recordComplaintStatusHistory({
          complaintId,
          previousStatus: null,
          newStatus: 'Submitted',
          changedByUserId: req.user!.id,
          changedByName: req.user!.full_name,
          changedByRole: req.user!.role,
          notes: `Submitted by ${req.user!.full_name} (${cleanCategory}, Priority: ${cleanPriority}).`,
          photoUrl: cleanPhoto,
          createdAt: now,
        });

        // Confirmation notification to citizen
        createOperationalNotification({
          complaintId,
          location: cleanLoc,
          wasteCategory: cleanCategory,
          notificationType: 'COMPLAINT_UPDATE',
          priority: 'Info',
          title: `Complaint Registered (${complaintId})`,
          message: `Your complaint "${title.trim()}" at ${cleanLoc} has been submitted and sent to the municipal administrator for collector assignment.`,
          targetRole: 'citizen',
          targetUserId: req.user!.id,
          deferBroadcast: true,
        });

        // Real-time alert to administrator so admin can assign a collector
        createOperationalNotification({
          complaintId,
          location: cleanLoc,
          wasteCategory: cleanCategory,
          notificationType: 'NEW_COMPLAINT',
          priority: cleanPriority === 'Critical' ? 'Critical' : cleanPriority === 'High' ? 'High' : 'Warning',
          title: `New Citizen Complaint (${complaintId})`,
          message: `${req.user!.full_name} reported ${cleanCategory} waste (${cleanPriority} priority) at ${cleanLoc}. Assign a municipal collector.`,
          targetRole: 'admin',
          deferBroadcast: true,
        });

        writeAuditLog({
          actorUserId: req.user!.id,
          actorRole: req.user!.role,
          action: 'COMPLAINT_SUBMITTED',
          entityType: 'waste_complaint',
          entityId: complaintId,
          details: `Citizen ${req.user!.full_name} submitted ${cleanCategory} complaint at ${cleanLoc} (${cleanPriority}).`,
        });

        db.exec('COMMIT;');
      } catch (err) {
        db.exec('ROLLBACK;');
        throw err;
      }

      const created = db.prepare('SELECT * FROM waste_complaints WHERE id = ?').get(complaintId) as any;
      const [withHistory] = attachComplaintHistory([created]);
      broadcastRealtime('complaint:updated', { complaintId, status: 'Submitted', timestamp: now });
      broadcastRealtime('notification:new', {
        complaintId,
        notificationType: 'NEW_COMPLAINT',
        targetRole: 'admin',
        timestamp: now,
      });
      broadcastRealtime('notification:updated', { complaintId, timestamp: now });
      broadcastRealtime('admin:updated', { entity: 'complaints', complaintId });
      return res.status(201).json({ success: true, complaint: withHistory });
    } catch (err: any) {
      console.error('Error creating complaint:', err);
      return res.status(500).json({ error: 'Failed to submit waste complaint.' });
    }
  });

  app.get('/api/complaints', requireAuth(), (req: AuthedRequest, res) => {
    const user = req.user!;
    let rows: Array<any> = [];
    if (user.role === 'admin') {
      rows = db.prepare('SELECT * FROM waste_complaints ORDER BY created_at DESC').all() as Array<any>;
    } else if (user.role === 'collector') {
      rows = db
        .prepare('SELECT * FROM waste_complaints WHERE assigned_collector_id = ? ORDER BY updated_at DESC')
        .all(user.id) as Array<any>;
    } else {
      rows = db
        .prepare('SELECT * FROM waste_complaints WHERE citizen_id = ? ORDER BY created_at DESC')
        .all(user.id) as Array<any>;
    }
    return res.json({ complaints: attachComplaintHistory(rows) });
  });

  app.get('/api/complaints/:id/history', requireAuth(), (req: AuthedRequest, res) => {
    const complaint = db.prepare('SELECT * FROM waste_complaints WHERE id = ?').get(req.params.id) as any;
    if (!complaint) {
      return res.status(404).json({ error: 'Complaint not found.' });
    }
    if (
      req.user!.role === 'citizen' &&
      complaint.citizen_id !== req.user!.id
    ) {
      return res.status(403).json({ error: 'Access denied.' });
    }
    if (
      req.user!.role === 'collector' &&
      complaint.assigned_collector_id !== req.user!.id
    ) {
      return res.status(403).json({ error: 'Access denied.' });
    }

    const history = db
      .prepare('SELECT * FROM complaint_status_history WHERE complaint_id = ? ORDER BY created_at ASC')
      .all(req.params.id);
    return res.json({ history });
  });

  app.patch('/api/complaints/:id/collector-action', requireAuth(['collector']), (req: AuthedRequest, res) => {
    try {
      const complaintId = req.params.id;
      const {
        action,
        beforePhotoUrl,
        afterPhotoUrl,
        completionPhotoUrl,
        completionNotes = '',
        rejectionReason = '',
        issueReason = '',
      } = req.body;
      const complaint = db.prepare('SELECT * FROM waste_complaints WHERE id = ?').get(complaintId) as any;
      if (!complaint) return res.status(404).json({ error: 'Complaint not found.' });
      if (complaint.assigned_collector_id !== req.user!.id) {
        return res.status(403).json({ error: 'You are not assigned to this complaint.' });
      }

      const now = Date.now();
      const prevStatus = complaint.status;
      let newStatus = complaint.status;

      if (action === 'accept') {
        if (prevStatus !== 'Assigned') {
          return res.status(409).json({ error: `Cannot accept complaint in "${prevStatus}" status.` });
        }
        newStatus = 'Accepted';
        db.exec('BEGIN;');
        try {
          db.prepare('UPDATE waste_complaints SET status = ?, accepted_at = ?, updated_at = ? WHERE id = ?').run(
            newStatus,
            now,
            now,
            complaintId
          );

          recordComplaintStatusHistory({
            complaintId,
            previousStatus: prevStatus,
            newStatus,
            changedByUserId: req.user!.id,
            changedByName: req.user!.full_name,
            changedByRole: req.user!.role,
            notes: `Collector ${req.user!.full_name} accepted the complaint task.`,
            createdAt: now,
          });

          db.prepare(`
            UPDATE notifications SET status = 'RESOLVED', resolved_at = ?
            WHERE complaint_id = ? AND notification_type = 'COMPLAINT_ASSIGNED' AND status = 'ACTIVE'
          `).run(now, complaintId);

          createOperationalNotification({
            complaintId,
            location: complaint.location_text,
            wasteCategory: complaint.waste_category,
            notificationType: 'COMPLAINT_ACCEPTED',
            priority: 'Info',
            title: `Collector Accepted Complaint (${complaintId})`,
            message: `${req.user!.full_name} accepted complaint ${complaintId} at ${complaint.location_text}.`,
            targetRole: 'admin',
            deferBroadcast: true,
          });

          createOperationalNotification({
            complaintId,
            location: complaint.location_text,
            wasteCategory: complaint.waste_category,
            notificationType: 'COMPLAINT_UPDATE',
            priority: 'Info',
            title: `Collector Accepted Your Complaint (${complaintId})`,
            message: `Collector ${req.user!.full_name} accepted your waste complaint at ${complaint.location_text} and is preparing for pickup.`,
            targetRole: 'citizen',
            targetUserId: complaint.citizen_id,
            deferBroadcast: true,
          });

          writeAuditLog({
            actorUserId: req.user!.id,
            actorRole: req.user!.role,
            action: 'COMPLAINT_ACCEPTED',
            entityType: 'waste_complaint',
            entityId: complaintId,
            details: `${req.user!.full_name} accepted complaint ${complaintId}.`,
          });

          db.exec('COMMIT;');
        } catch (err) {
          db.exec('ROLLBACK;');
          throw err;
        }
      } else if (action === 'start') {
        if (!['Assigned', 'Accepted'].includes(prevStatus)) {
          return res.status(409).json({ error: `Cannot start collection in "${prevStatus}" status.` });
        }
        newStatus = 'In Progress';
        db.exec('BEGIN;');
        try {
          db.prepare(`
            UPDATE waste_complaints
            SET status = ?, accepted_at = COALESCE(accepted_at, ?), started_at = ?, updated_at = ?
            WHERE id = ?
          `).run(newStatus, now, now, now, complaintId);

          recordComplaintStatusHistory({
            complaintId,
            previousStatus: prevStatus,
            newStatus,
            changedByUserId: req.user!.id,
            changedByName: req.user!.full_name,
            changedByRole: req.user!.role,
            notes: `Collector ${req.user!.full_name} started waste collection at ${complaint.location_text}.`,
            createdAt: now,
          });

          createOperationalNotification({
            complaintId,
            location: complaint.location_text,
            wasteCategory: complaint.waste_category,
            notificationType: 'COMPLAINT_IN_PROGRESS',
            priority: 'Info',
            title: `Collection In Progress (${complaintId})`,
            message: `${req.user!.full_name} started cleanup for complaint ${complaintId} at ${complaint.location_text}.`,
            targetRole: 'admin',
            deferBroadcast: true,
          });

          createOperationalNotification({
            complaintId,
            location: complaint.location_text,
            wasteCategory: complaint.waste_category,
            notificationType: 'COMPLAINT_UPDATE',
            priority: 'Info',
            title: `Collection Started (${complaintId})`,
            message: `Collector ${req.user!.full_name} has started collecting garbage at ${complaint.location_text}.`,
            targetRole: 'citizen',
            targetUserId: complaint.citizen_id,
            deferBroadcast: true,
          });

          writeAuditLog({
            actorUserId: req.user!.id,
            actorRole: req.user!.role,
            action: 'COMPLAINT_STARTED',
            entityType: 'waste_complaint',
            entityId: complaintId,
            details: `${req.user!.full_name} started work on complaint ${complaintId}.`,
          });

          db.exec('COMMIT;');
        } catch (err) {
          db.exec('ROLLBACK;');
          throw err;
        }
      } else if (action === 'progress_update') {
        if (!['Accepted', 'In Progress'].includes(prevStatus)) {
          return res.status(409).json({ error: `Cannot post progress update in "${prevStatus}" status.` });
        }
        const progressNote = typeof completionNotes === 'string' ? completionNotes.trim() : '';
        if (progressNote.length < 3) {
          return res.status(400).json({ error: 'Enter a brief field progress note (min 3 characters).' });
        }
        newStatus = 'In Progress';
        db.exec('BEGIN;');
        try {
          db.prepare(`
            UPDATE waste_complaints
            SET status = 'In Progress',
                started_at = COALESCE(started_at, ?),
                completion_notes = ?,
                updated_at = ?
            WHERE id = ?
          `).run(now, progressNote, now, complaintId);

          recordComplaintStatusHistory({
            complaintId,
            previousStatus: prevStatus,
            newStatus: 'In Progress',
            changedByUserId: req.user!.id,
            changedByName: req.user!.full_name,
            changedByRole: req.user!.role,
            notes: progressNote,
            createdAt: now,
          });

          createOperationalNotification({
            complaintId,
            location: complaint.location_text,
            wasteCategory: complaint.waste_category,
            notificationType: 'COMPLAINT_IN_PROGRESS',
            priority: 'Info',
            title: `Field Progress Update (${complaintId})`,
            message: `${req.user!.full_name}: ${progressNote}`,
            targetRole: 'admin',
            deferBroadcast: true,
          });

          createOperationalNotification({
            complaintId,
            location: complaint.location_text,
            wasteCategory: complaint.waste_category,
            notificationType: 'COMPLAINT_UPDATE',
            priority: 'Info',
            title: `Collection Progress Update (${complaintId})`,
            message: `${req.user!.full_name} updated your complaint: ${progressNote}`,
            targetRole: 'citizen',
            targetUserId: complaint.citizen_id,
            deferBroadcast: true,
          });

          writeAuditLog({
            actorUserId: req.user!.id,
            actorRole: req.user!.role,
            action: 'COMPLAINT_PROGRESS_UPDATED',
            entityType: 'waste_complaint',
            entityId: complaintId,
            details: `${req.user!.full_name} posted progress update on ${complaintId}: ${progressNote}`,
          });

          db.exec('COMMIT;');
        } catch (err) {
          db.exec('ROLLBACK;');
          throw err;
        }
      } else if (action === 'complete') {
        if (!['Assigned', 'Accepted', 'In Progress'].includes(prevStatus)) {
          return res.status(409).json({ error: `Complaint ${complaintId} is already "${prevStatus}".` });
        }
        const finalAfterPhoto =
          (typeof afterPhotoUrl === 'string' && afterPhotoUrl.startsWith('data:image/') && afterPhotoUrl) ||
          (typeof completionPhotoUrl === 'string' && completionPhotoUrl.startsWith('data:image/') && completionPhotoUrl) ||
          '';
        const finalBeforePhoto =
          typeof beforePhotoUrl === 'string' && beforePhotoUrl.startsWith('data:image/')
            ? beforePhotoUrl
            : complaint.before_photo_url || null;

        if (!finalAfterPhoto) {
          return res.status(400).json({ error: 'An after-cleaning completion photograph is required for completion proof.' });
        }

        const cleanNotes = typeof completionNotes === 'string' && completionNotes.trim()
          ? completionNotes.trim()
          : 'Waste collected and site cleared cleanly.';

        newStatus = 'Completed';
        db.exec('BEGIN;');
        try {
          db.prepare(`
            UPDATE waste_complaints
            SET status = ?,
                before_photo_url = ?,
                completion_photo_url = ?,
                completion_notes = ?,
                accepted_at = COALESCE(accepted_at, ?),
                started_at = COALESCE(started_at, ?),
                updated_at = ?,
                completed_at = ?
            WHERE id = ?
          `).run(
            newStatus,
            finalBeforePhoto,
            finalAfterPhoto,
            cleanNotes,
            now,
            now,
            now,
            now,
            complaintId
          );

          recordComplaintStatusHistory({
            complaintId,
            previousStatus: prevStatus,
            newStatus,
            changedByUserId: req.user!.id,
            changedByName: req.user!.full_name,
            changedByRole: req.user!.role,
            notes: cleanNotes,
            photoUrl: finalAfterPhoto,
            createdAt: now,
          });

          db.prepare(`
            UPDATE notifications SET status = 'RESOLVED', resolved_at = ?
            WHERE complaint_id = ? AND status = 'ACTIVE'
          `).run(now, complaintId);

          createOperationalNotification({
            complaintId,
            location: complaint.location_text,
            wasteCategory: complaint.waste_category,
            notificationType: 'COMPLAINT_COMPLETED',
            priority: 'Info',
            title: `Complaint Completed (${complaintId})`,
            message: `${req.user!.full_name} completed waste collection for ${complaintId} (${complaint.location_text}) with verified completion proof.`,
            targetRole: 'admin',
            status: 'RESOLVED',
            deferBroadcast: true,
          });

          createOperationalNotification({
            complaintId,
            location: complaint.location_text,
            wasteCategory: complaint.waste_category,
            notificationType: 'COMPLAINT_COMPLETED',
            priority: 'Info',
            title: `Waste Collection Completed (${complaintId})`,
            message: `Your complaint at ${complaint.location_text} has been completed by ${req.user!.full_name}. View the completion proof photo in your dashboard.`,
            targetRole: 'citizen',
            targetUserId: complaint.citizen_id,
            status: 'RESOLVED',
            deferBroadcast: true,
          });

          writeAuditLog({
            actorUserId: req.user!.id,
            actorRole: req.user!.role,
            action: 'COMPLAINT_COMPLETED',
            entityType: 'waste_complaint',
            entityId: complaintId,
            details: `${req.user!.full_name} completed complaint ${complaintId} with verified completion proof.`,
          });

          db.exec('COMMIT;');
        } catch (err) {
          db.exec('ROLLBACK;');
          throw err;
        }
      } else if (action === 'reject') {
        if (!['Assigned', 'Accepted'].includes(prevStatus)) {
          return res.status(409).json({ error: `Cannot reject complaint in "${prevStatus}" status.` });
        }
        const reason = typeof rejectionReason === 'string' ? rejectionReason.trim() : '';
        if (reason.length < 3) {
          return res.status(400).json({ error: 'Please provide a clear reason for rejecting this complaint.' });
        }

        newStatus = 'Submitted';
        db.exec('BEGIN;');
        try {
          db.prepare(`
            UPDATE waste_complaints
            SET status = 'Submitted',
                assigned_collector_id = NULL,
                assigned_collector_name = NULL,
                assigned_collector_phone = NULL,
                accepted_at = NULL,
                started_at = NULL,
                rejected_reason = ?,
                updated_at = ?
            WHERE id = ?
          `).run(reason, now, complaintId);

          recordComplaintStatusHistory({
            complaintId,
            previousStatus: prevStatus,
            newStatus: 'Rejected',
            changedByUserId: req.user!.id,
            changedByName: req.user!.full_name,
            changedByRole: req.user!.role,
            notes: `Declined by ${req.user!.full_name}: ${reason}`,
            createdAt: now,
          });

          db.prepare(`
            UPDATE notifications SET status = 'RESOLVED', resolved_at = ?
            WHERE complaint_id = ? AND notification_type = 'COMPLAINT_ASSIGNED' AND target_user_id = ? AND status = 'ACTIVE'
          `).run(now, complaintId, req.user!.id);

          createOperationalNotification({
            complaintId,
            location: complaint.location_text,
            wasteCategory: complaint.waste_category,
            notificationType: 'COMPLAINT_REJECTED',
            priority: 'High',
            title: `Complaint Declined — Reassignment Needed (${complaintId})`,
            message: `${req.user!.full_name} declined complaint ${complaintId} at ${complaint.location_text}. Reason: ${reason}. Please assign another collector.`,
            targetRole: 'admin',
            deferBroadcast: true,
          });

          createOperationalNotification({
            complaintId,
            location: complaint.location_text,
            wasteCategory: complaint.waste_category,
            notificationType: 'COMPLAINT_UPDATE',
            priority: 'Info',
            title: `Complaint Reassignment Pending (${complaintId})`,
            message: `Your complaint at ${complaint.location_text} is being reassigned to another available municipal collector.`,
            targetRole: 'citizen',
            targetUserId: complaint.citizen_id,
            deferBroadcast: true,
          });

          writeAuditLog({
            actorUserId: req.user!.id,
            actorRole: req.user!.role,
            action: 'COMPLAINT_REJECTED',
            entityType: 'waste_complaint',
            entityId: complaintId,
            details: `${req.user!.full_name} declined complaint ${complaintId}. Reason: ${reason}`,
          });

          db.exec('COMMIT;');
        } catch (err) {
          db.exec('ROLLBACK;');
          throw err;
        }
      } else if (action === 'report_issue') {
        if (!['Assigned', 'Accepted', 'In Progress'].includes(prevStatus)) {
          return res.status(409).json({ error: `Cannot report field issue in "${prevStatus}" status.` });
        }
        const reason = String(issueReason || rejectionReason || '').trim();
        if (reason.length < 3) {
          return res.status(400).json({ error: 'Please describe the field issue (at least 3 characters).' });
        }

        newStatus = 'Reported Issue';
        db.exec('BEGIN;');
        try {
          db.prepare(`
            UPDATE waste_complaints
            SET status = 'Reported Issue',
                rejected_reason = ?,
                updated_at = ?
            WHERE id = ?
          `).run(reason, now, complaintId);

          recordComplaintStatusHistory({
            complaintId,
            previousStatus: prevStatus,
            newStatus: 'Reported Issue',
            changedByUserId: req.user!.id,
            changedByName: req.user!.full_name,
            changedByRole: req.user!.role,
            notes: `Field issue reported by ${req.user!.full_name}: ${reason}`,
            createdAt: now,
          });

          createOperationalNotification({
            complaintId,
            location: complaint.location_text,
            wasteCategory: complaint.waste_category,
            notificationType: 'COMPLAINT_ISSUE_REPORTED',
            priority: 'High',
            title: `Field Issue Reported (${complaintId})`,
            message: `${req.user!.full_name} reported an issue at ${complaint.location_text}: ${reason}. Review or reassign in Admin Console.`,
            targetRole: 'admin',
            deferBroadcast: true,
          });

          createOperationalNotification({
            complaintId,
            location: complaint.location_text,
            wasteCategory: complaint.waste_category,
            notificationType: 'COMPLAINT_UPDATE',
            priority: 'Warning',
            title: `Collection Delay / Field Issue (${complaintId})`,
            message: `Collector ${req.user!.full_name} reported a site issue at ${complaint.location_text}: ${reason}. Administrator review is underway.`,
            targetRole: 'citizen',
            targetUserId: complaint.citizen_id,
            deferBroadcast: true,
          });

          writeAuditLog({
            actorUserId: req.user!.id,
            actorRole: req.user!.role,
            action: 'COMPLAINT_ISSUE_REPORTED',
            entityType: 'waste_complaint',
            entityId: complaintId,
            details: `${req.user!.full_name} reported issue on ${complaintId}: ${reason}`,
          });

          db.exec('COMMIT;');
        } catch (err) {
          db.exec('ROLLBACK;');
          throw err;
        }
      } else {
        return res.status(400).json({ error: 'Invalid complaint action.' });
      }

      const updated = db.prepare('SELECT * FROM waste_complaints WHERE id = ?').get(complaintId) as any;
      const [withHistory] = attachComplaintHistory([updated]);
      broadcastRealtime('complaint:updated', { complaintId, status: newStatus, timestamp: now });
      broadcastRealtime('notification:new', { complaintId, status: newStatus, timestamp: now });
      broadcastRealtime('notification:updated', { complaintId, timestamp: now });
      if (newStatus === 'Completed') {
        broadcastRealtime('collection:completed', { complaintId, timestamp: now });
      }
      broadcastRealtime('admin:updated', { entity: 'complaints', complaintId });
      return res.json({ success: true, complaint: withHistory });
    } catch (err: any) {
      console.error('Error updating complaint:', err);
      return res.status(500).json({ error: 'Failed to update complaint.' });
    }
  });

  app.post('/api/admin/complaints/:id/assign', requireAuth(['admin']), (req: AuthedRequest, res) => {
    const complaintId = req.params.id;
    const { collectorId, priority } = req.body;
    const complaint = db.prepare('SELECT * FROM waste_complaints WHERE id = ?').get(complaintId) as any;
    if (!complaint) return res.status(404).json({ error: 'Complaint not found.' });
    if (['Completed', 'Cancelled'].includes(complaint.status)) {
      return res.status(409).json({ error: `${complaint.status} complaints cannot be reassigned.` });
    }

    const collector = db
      .prepare(
        "SELECT * FROM users WHERE id = ? AND role = 'collector' AND is_active = 1 AND LOWER(COALESCE(approval_status, 'approved')) = 'approved'"
      )
      .get(collectorId) as unknown as DbUser | undefined;
    if (!collector) {
      return res.status(404).json({ error: 'Selected collector is not an active approved collector.' });
    }

    const now = Date.now();
    const prevStatus = complaint.status;
    const prevCollectorId = complaint.assigned_collector_id as string | null;
    const prevCollectorName = complaint.assigned_collector_name as string | null;
    const isReassignment = Boolean(prevCollectorId && prevCollectorId !== collector.id);
    const nextPriority = ['Critical', 'High', 'Medium', 'Low'].includes(priority)
      ? priority
      : complaint.priority || 'Medium';

    db.exec('BEGIN;');
    try {
      db.prepare(`
        UPDATE waste_complaints
        SET status = 'Assigned',
            priority = ?,
            assigned_collector_id = ?,
            assigned_collector_name = ?,
            assigned_collector_phone = ?,
            rejected_reason = NULL,
            accepted_at = NULL,
            started_at = NULL,
            updated_at = ?
        WHERE id = ?
      `).run(nextPriority, collector.id, collector.full_name, collector.phone_number, now, complaintId);

      recordComplaintStatusHistory({
        complaintId,
        previousStatus: prevStatus,
        newStatus: isReassignment ? 'Reassigned' : 'Assigned',
        changedByUserId: req.user!.id,
        changedByName: req.user!.full_name,
        changedByRole: 'admin',
        notes: isReassignment
          ? `Reassigned by administrator ${req.user!.full_name} from ${prevCollectorName || 'previous collector'} to ${collector.full_name} (${nextPriority} priority).`
          : `Assigned by administrator ${req.user!.full_name} to collector ${collector.full_name} (${nextPriority} priority).`,
        createdAt: now,
      });

      db.prepare(`
        UPDATE notifications SET status = 'RESOLVED', resolved_at = ?
        WHERE complaint_id = ? AND notification_type IN ('NEW_COMPLAINT', 'COMPLAINT_REJECTED', 'COMPLAINT_ISSUE_REPORTED') AND status = 'ACTIVE'
      `).run(now, complaintId);

      db.prepare(`
        UPDATE notifications SET status = 'RESOLVED', resolved_at = ?
        WHERE complaint_id = ? AND notification_type = 'COMPLAINT_ASSIGNED' AND target_user_id != ? AND status = 'ACTIVE'
      `).run(now, complaintId, collector.id);

      if (isReassignment && prevCollectorId) {
        createOperationalNotification({
          complaintId,
          location: complaint.location_text,
          wasteCategory: complaint.waste_category,
          notificationType: 'COMPLAINT_REASSIGNED',
          priority: 'Info',
          title: `Complaint Reassigned (${complaintId})`,
          message: `Administrator reassigned complaint ${complaintId} at ${complaint.location_text} to another collector.`,
          targetRole: 'collector',
          targetUserId: prevCollectorId,
          status: 'RESOLVED',
          deferBroadcast: true,
        });
      }

      createOperationalNotification({
        complaintId,
        location: complaint.location_text,
        wasteCategory: complaint.waste_category,
        notificationType: 'COMPLAINT_ASSIGNED',
        priority: nextPriority === 'Critical' ? 'Critical' : 'High',
        title: `New Garbage Collection Task Assigned! (${complaintId})`,
        message: `New Garbage Collection Task Assigned! A citizen has reported ${complaint.waste_category} garbage (${nextPriority} priority) at ${complaint.location_text}. Please review the complaint and take necessary action.`,
        targetRole: 'collector',
        targetUserId: collector.id,
        deferBroadcast: true,
      });

      createOperationalNotification({
        complaintId,
        location: complaint.location_text,
        wasteCategory: complaint.waste_category,
        notificationType: 'COMPLAINT_UPDATE',
        priority: 'Info',
        title: isReassignment
          ? `New Collector Assigned (${complaintId})`
          : `Collector Assigned to Your Complaint (${complaintId})`,
        message: `Collector ${collector.full_name} (${collector.assigned_zone}) has been assigned to collect the reported ${complaint.waste_category} waste at ${complaint.location_text}.`,
        targetRole: 'citizen',
        targetUserId: complaint.citizen_id,
        deferBroadcast: true,
      });

      writeAuditLog({
        actorUserId: req.user!.id,
        actorRole: 'admin',
        action: isReassignment ? 'COMPLAINT_REASSIGNED' : 'COMPLAINT_ASSIGNED',
        entityType: 'waste_complaint',
        entityId: complaintId,
        details: `${isReassignment ? 'Reassigned' : 'Assigned'} complaint ${complaintId} to collector ${collector.full_name} (${nextPriority}).`,
      });

      db.exec('COMMIT;');
    } catch (err) {
      db.exec('ROLLBACK;');
      throw err;
    }

    const updated = db.prepare('SELECT * FROM waste_complaints WHERE id = ?').get(complaintId) as any;
    const [withHistory] = attachComplaintHistory([updated]);
    broadcastRealtime('complaint:updated', { complaintId, status: 'Assigned', collectorId: collector.id, timestamp: now });
    broadcastRealtime('notification:new', { complaintId, collectorId: collector.id, timestamp: now });
    broadcastRealtime('notification:updated', { complaintId, timestamp: now });
    broadcastRealtime('admin:updated', { entity: 'complaints', complaintId });
    return res.json({ success: true, complaint: withHistory });
  });

  app.patch('/api/admin/complaints/:id/cancel', requireAuth(['admin']), (req: AuthedRequest, res) => {
    const complaintId = req.params.id;
    const reason = typeof req.body?.reason === 'string' && req.body.reason.trim()
      ? req.body.reason.trim()
      : 'Cancelled by municipal administrator.';

    const complaint = db.prepare('SELECT * FROM waste_complaints WHERE id = ?').get(complaintId) as any;
    if (!complaint) return res.status(404).json({ error: 'Complaint not found.' });
    if (['Completed', 'Cancelled'].includes(complaint.status)) {
      return res.status(409).json({ error: `Complaint is already "${complaint.status}".` });
    }

    const now = Date.now();
    const prevStatus = complaint.status;

    db.exec('BEGIN;');
    try {
      db.prepare(`
        UPDATE waste_complaints
        SET status = 'Cancelled',
            rejected_reason = ?,
            updated_at = ?
        WHERE id = ?
      `).run(reason, now, complaintId);

      recordComplaintStatusHistory({
        complaintId,
        previousStatus: prevStatus,
        newStatus: 'Cancelled',
        changedByUserId: req.user!.id,
        changedByName: req.user!.full_name,
        changedByRole: 'admin',
        notes: reason,
        createdAt: now,
      });

      db.prepare(`
        UPDATE notifications SET status = 'RESOLVED', resolved_at = ?
        WHERE complaint_id = ? AND status = 'ACTIVE'
      `).run(now, complaintId);

      createOperationalNotification({
        complaintId,
        location: complaint.location_text,
        wasteCategory: complaint.waste_category,
        notificationType: 'COMPLAINT_CANCELLED',
        priority: 'Info',
        title: `Complaint Cancelled (${complaintId})`,
        message: `Your complaint at ${complaint.location_text} was cancelled by administrator: ${reason}`,
        targetRole: 'citizen',
        targetUserId: complaint.citizen_id,
        status: 'RESOLVED',
        deferBroadcast: true,
      });

      if (complaint.assigned_collector_id) {
        createOperationalNotification({
          complaintId,
          location: complaint.location_text,
          wasteCategory: complaint.waste_category,
          notificationType: 'COMPLAINT_CANCELLED',
          priority: 'Info',
          title: `Assigned Task Cancelled (${complaintId})`,
          message: `Complaint ${complaintId} at ${complaint.location_text} was cancelled by administrator (${reason}).`,
          targetRole: 'collector',
          targetUserId: complaint.assigned_collector_id,
          status: 'RESOLVED',
          deferBroadcast: true,
        });
      }

      writeAuditLog({
        actorUserId: req.user!.id,
        actorRole: 'admin',
        action: 'COMPLAINT_CANCELLED',
        entityType: 'waste_complaint',
        entityId: complaintId,
        details: `Administrator cancelled complaint ${complaintId}: ${reason}`,
      });

      db.exec('COMMIT;');
    } catch (err) {
      db.exec('ROLLBACK;');
      throw err;
    }

    const updated = db.prepare('SELECT * FROM waste_complaints WHERE id = ?').get(complaintId) as any;
    const [withHistory] = attachComplaintHistory([updated]);
    broadcastRealtime('complaint:updated', { complaintId, status: 'Cancelled', timestamp: now });
    broadcastRealtime('notification:new', { complaintId, status: 'Cancelled', timestamp: now });
    broadcastRealtime('notification:updated', { complaintId, timestamp: now });
    broadcastRealtime('admin:updated', { entity: 'complaints', complaintId });
    return res.json({ success: true, complaint: withHistory });
  });

  app.patch('/api/collector/availability', requireAuth(['collector']), (req: AuthedRequest, res) => {
    const val = req.body.isAvailable ? 1 : 0;
    db.prepare('UPDATE users SET is_available = ?, updated_at = ? WHERE id = ?').run(val, Date.now(), req.user!.id);
    broadcastRealtime('collector:availability', { collectorId: req.user!.id, isAvailable: Boolean(val) });
    broadcastRealtime('admin:updated', { entity: 'users', targetId: req.user!.id });
    return res.json({ success: true, isAvailable: Boolean(val) });
  });

  // =========================================================================
  // ANALYTICS SUMMARY (Public-Safe Real Database Aggregation)
  // =========================================================================
  app.get('/api/analytics/summary', (_req, res) => {
    try {
      checkStaleSensors();
    } catch {
      // non-blocking
    }

    const classifications = db
      .prepare('SELECT id, category, confidence, detected_item, recommended_bin, suggested_bin_id, created_at FROM waste_classifications ORDER BY created_at DESC LIMIT 200')
      .all() as Array<any>;

    const bins = db
      .prepare(`
        SELECT bin_id, bin_name, waste_category, location, zone, ward, current_capacity,
               capacity_source, monitoring_method, sensor_status, operational_status,
               last_capacity_update, last_collection_at
        FROM bins
        ORDER BY current_capacity DESC, bin_id ASC
      `)
      .all() as Array<any>;

    const recentReadings = db
      .prepare(`
        SELECT r.id, r.bin_id, r.source_type, r.capacity_percentage, r.notes, r.recorded_at, b.location, b.waste_category
        FROM bin_capacity_readings r
        JOIN bins b ON b.bin_id = r.bin_id
        ORDER BY r.recorded_at DESC
        LIMIT 30
      `)
      .all() as Array<any>;

    const completedCollectionsRow = db
      .prepare('SELECT COUNT(*) as cnt FROM collection_history')
      .get() as { cnt: number };

    const activeAlertsRow = db
      .prepare(`SELECT COUNT(*) as cnt FROM notifications WHERE status = 'ACTIVE' AND priority IN ('Critical', 'High', 'Warning')`)
      .get() as { cnt: number };

    const categoryBreakdown = VALID_CATEGORIES.map((category) => ({
      category,
      count: classifications.filter((c) => c.category === category).length,
    }));

    const activeBins = bins.filter((b) => b.operational_status === 'active');
    const avgCapacity = activeBins.length
      ? Math.round(activeBins.reduce((s, b) => s + Number(b.current_capacity || 0), 0) / activeBins.length)
      : 0;

    return res.json({
      kpis: {
        totalScans: classifications.length,
        totalBins: bins.length,
        activeBins: activeBins.length,
        avgCapacity,
        binsRequiringCollection: activeBins.filter((b) => b.current_capacity >= 80).length,
        fullBins: activeBins.filter((b) => b.current_capacity >= 100).length,
        completedCollections: completedCollectionsRow.cnt,
        activeAlerts: activeAlertsRow.cnt,
      },
      categoryBreakdown,
      bins,
      recentReadings,
      recentClassifications: classifications.slice(0, 20),
    });
  });

  // =========================================================================
  // ADMINISTRATOR OVERVIEW & USER MANAGEMENT & MONTHLY PDF REPORT API
  // =========================================================================
  function syncMissingCollectorApplications() {
    const missingApplicants = db
      .prepare(`
        SELECT u.*
        FROM users u
        WHERE LOWER(COALESCE(u.approval_status, 'approved')) IN ('pending', 'rejected')
          AND NOT EXISTS (
            SELECT 1 FROM collector_applications ca WHERE ca.applicant_id = u.id
          )
      `)
      .all() as unknown as DbUser[];

    if (missingApplicants.length === 0) return;

    const insertStmt = db.prepare(`
      INSERT INTO collector_applications (
        id, applicant_id, applicant_name, phone_number, email, applied_zone,
        status, reviewed_by_admin_id, reviewed_by_admin_name, rejection_reason,
        decision_at, created_at, updated_at
      ) VALUES (?, ?, ?, ?, ?, ?, ?, NULL, NULL, NULL, ?, ?, ?)
    `);

    for (const applicant of missingApplicants) {
      const cleanStatus =
        String(applicant.approval_status || '').toLowerCase() === 'rejected'
          ? 'rejected'
          : 'pending';
      const createdAt = applicant.created_at || Date.now();
      const updatedAt = applicant.updated_at || createdAt;
      const appId = `app-${createdAt}-${crypto.randomBytes(3).toString('hex')}`;
      insertStmt.run(
        appId,
        applicant.id,
        applicant.full_name,
        applicant.phone_number,
        applicant.email || null,
        applicant.assigned_zone || 'General',
        cleanStatus,
        cleanStatus === 'pending' ? null : updatedAt,
        createdAt,
        updatedAt
      );
    }
  }

  function fetchAllCollectorApplicationsWithSummary() {
    syncMissingCollectorApplications();

    const applications = db
      .prepare(`
        SELECT
          ca.id,
          ca.applicant_id,
          COALESCE(NULLIF(u.full_name, ''), ca.applicant_name) AS applicant_name,
          COALESCE(NULLIF(u.phone_number, ''), ca.phone_number) AS phone_number,
          COALESCE(NULLIF(u.email, ''), ca.email) AS email,
          COALESCE(NULLIF(ca.applied_zone, ''), NULLIF(u.assigned_zone, ''), 'General') AS applied_zone,
          ca.status,
          ca.reviewed_by_admin_id,
          ca.reviewed_by_admin_name,
          ca.rejection_reason,
          ca.decision_at,
          ca.created_at,
          ca.updated_at
        FROM collector_applications ca
        LEFT JOIN users u ON u.id = ca.applicant_id
        ORDER BY
          CASE ca.status WHEN 'pending' THEN 0 WHEN 'approved' THEN 1 ELSE 2 END,
          ca.created_at DESC
      `)
      .all() as Array<any>;

    const summary = {
      total: applications.length,
      pending: applications.filter((a) => a.status === 'pending').length,
      approved: applications.filter((a) => a.status === 'approved').length,
      rejected: applications.filter((a) => a.status === 'rejected').length,
    };

    return { applications, summary };
  }

  app.get('/api/admin/overview', requireAuth(['admin']), (req: AuthedRequest, res) => {
    try {
      try {
        checkStaleSensors();
      } catch {
        // non-blocking
      }

    const users = db
      .prepare(`
        SELECT id, phone_number, email, full_name, role, assigned_zone, is_available, is_active, approval_status, language_pref, created_at
        FROM users
        ORDER BY created_at DESC
      `)
      .all();

    const bins = db
      .prepare(`
        SELECT b.*, w.full_name as assigned_worker_name
        FROM bins b
        LEFT JOIN users w ON w.id = b.assigned_worker_id
        ORDER BY b.current_capacity DESC, b.bin_id ASC
      `)
      .all() as Array<any>;

    const assignments = db
      .prepare(`
        SELECT a.*,
               b.bin_name, b.waste_category, b.location, b.zone, b.ward, b.current_capacity,
               w.full_name as worker_name, w.phone_number as worker_phone,
               ch.before_photo_url, ch.after_photo_url, ch.capacity_before,
               ch.actual_remaining_capacity, ch.remarks as history_remarks
        FROM collection_assignments a
        JOIN bins b ON b.bin_id = a.bin_id
        LEFT JOIN users w ON w.id = a.assigned_worker_id
        LEFT JOIN collection_history ch ON ch.assignment_id = a.id
        ORDER BY a.assigned_at DESC
        LIMIT 150
      `)
      .all() as Array<any>;

    const collectionHistory = db
      .prepare(`
        SELECT ch.*, b.bin_name, b.waste_category, b.location, b.zone, w.full_name as worker_name
        FROM collection_history ch
        JOIN bins b ON b.bin_id = ch.bin_id
        LEFT JOIN users w ON w.id = ch.worker_id
        ORDER BY ch.completed_at DESC
        LIMIT 100
      `)
      .all();

    const adminVis = buildNotificationVisibilityClause(req.user!);
    const notifications = db
      .prepare(`
        SELECT n.*,
               CASE WHEN r.read_at IS NOT NULL THEN 1 ELSE 0 END as is_read,
               wc.title as complaint_title,
               wc.description as complaint_description,
               wc.waste_category as complaint_waste_category,
               wc.photo_data_url as complaint_photo_url,
               wc.location_text as complaint_location,
               wc.priority as complaint_priority,
               wc.status as complaint_status
        FROM notifications n
        LEFT JOIN notification_read_status r
          ON r.notification_id = n.id AND r.user_id = ?
        LEFT JOIN waste_complaints wc
          ON wc.id = n.complaint_id
        WHERE ${adminVis.where}
        ORDER BY n.created_at DESC
        LIMIT 150
      `)
      .all(req.user!.id, ...adminVis.params) as Array<any>;

    const auditLogs = db
      .prepare(`
        SELECT al.*, u.full_name as actor_name
        FROM audit_logs al
        LEFT JOIN users u ON u.id = al.actor_user_id
        ORDER BY al.created_at DESC
        LIMIT 100
      `)
      .all();

    const rawComplaints = db.prepare('SELECT * FROM waste_complaints ORDER BY created_at DESC LIMIT 100').all() as Array<any>;
    const complaints = attachComplaintHistory(rawComplaints);
    const locations = db.prepare('SELECT * FROM collection_locations ORDER BY created_at DESC').all();

    const overdueThresholdMs = Date.now() - 24 * 60 * 60 * 1000;
    const allComplaintCounts = db
      .prepare('SELECT status, assigned_collector_id, created_at FROM waste_complaints')
      .all() as Array<{ status: string; assigned_collector_id: string | null; created_at: number }>;

    const approvedCollectors = (users as Array<any>).filter(
      (u) =>
        u.role === 'collector' &&
        u.is_active === 1 &&
        String(u.approval_status || 'approved').toLowerCase() === 'approved'
    );

    const complaintStats = {
      total: allComplaintCounts.length,
      newSubmitted: allComplaintCounts.filter((c) => c.status === 'Submitted').length,
      pendingUnassigned: allComplaintCounts.filter(
        (c) => !c.assigned_collector_id && !['Completed', 'Cancelled'].includes(c.status)
      ).length,
      assigned: allComplaintCounts.filter((c) => c.status === 'Assigned').length,
      accepted: allComplaintCounts.filter((c) => c.status === 'Accepted').length,
      inProgress: allComplaintCounts.filter((c) => c.status === 'In Progress').length,
      completed: allComplaintCounts.filter((c) => c.status === 'Completed').length,
      reportedIssue: allComplaintCounts.filter((c) => c.status === 'Reported Issue').length,
      cancelled: allComplaintCounts.filter((c) => c.status === 'Cancelled').length,
      overdue: allComplaintCounts.filter(
        (c) => !['Completed', 'Cancelled'].includes(c.status) && c.created_at < overdueThresholdMs
      ).length,
      availableCollectors: approvedCollectors.filter((c) => Boolean(c.is_available)).length,
      busyCollectors: approvedCollectors.filter((c) => !c.is_available).length,
    };

    const {
      applications: collectorApplications,
      summary: collectorApplicationSummary,
    } = fetchAllCollectorApplicationsWithSummary();

    const activeBins = bins.filter((b) => b.operational_status === 'active');
    const kpis = {
      totalBins: bins.length,
      activeBins: activeBins.length,
      binsRequiringCollection: activeBins.filter((b) => b.current_capacity >= 80).length,
      fullBins: activeBins.filter((b) => b.current_capacity >= 100).length,
      almostFullBins: activeBins.filter((b) => b.current_capacity >= 80 && b.current_capacity < 100).length,
      activeAssignments: assignments.filter((a) => ['PENDING', 'ASSIGNED', 'ACCEPTED', 'IN_PROGRESS'].includes(a.status)).length,
      completedCollections: collectionHistory.length,
      offlineSensors: activeBins.filter((b) => b.sensor_id && ['offline', 'stale'].includes(b.sensor_status)).length,
      unreadCriticalAlerts: notifications.filter(
        (n) => n.priority === 'Critical' && n.status === 'ACTIVE' && !n.is_read
      ).length,
    };

    return res.json({
      kpis,
      complaintStats,
      users,
      collectorApplications,
      collectorApplicationSummary,
      bins,
      assignments,
      collectionHistory,
      notifications,
      auditLogs,
      complaints,
      locations,
    });
    } catch (err: any) {
      console.error('Error loading admin overview:', err);
      return res.status(500).json({ error: 'Failed to load administrator overview data.' });
    }
  });

  app.post('/api/admin/collectors', requireAuth(['admin']), (req: AuthedRequest, res) => {
    try {
      const { phoneNumber, fullName, password, email, assignedZone = 'General', isAvailable = true } = req.body;
      const normalizedPhone = normalizeIndianPhone(phoneNumber);
      if (!normalizedPhone) {
        return res.status(400).json({ error: 'Please enter a valid 10-digit Indian mobile number (+91).' });
      }
      if (!fullName || typeof fullName !== 'string' || fullName.trim().length < 2) {
        return res.status(400).json({ error: 'Collector full name is required.' });
      }
      if (!password || typeof password !== 'string' || password.length < 8) {
        return res.status(400).json({ error: 'Password must be at least 8 characters long.' });
      }

      const dup = db.prepare('SELECT id FROM users WHERE phone_number = ?').get(normalizedPhone);
      if (dup) {
        return res.status(409).json({ error: 'A user with this mobile number already exists.' });
      }

      const { salt, hash } = hashPassword(password);
      const now = Date.now();
      const userId = `usr-col-${now}-${crypto.randomBytes(3).toString('hex')}`;
      const cleanZone = typeof assignedZone === 'string' && assignedZone.trim() ? assignedZone.trim() : 'General';

      db.prepare(`
        INSERT INTO users (
          id, phone_number, email, full_name, password_hash, password_salt,
          role, assigned_zone, is_available, is_active, approval_status, language_pref, created_at, updated_at
        ) VALUES (?, ?, ?, ?, ?, ?, 'collector', ?, ?, 1, 'approved', 'en', ?, ?)
      `).run(
        userId,
        normalizedPhone,
        typeof email === 'string' && email.trim() ? email.trim() : null,
        fullName.trim(),
        hash,
        salt,
        cleanZone,
        isAvailable ? 1 : 0,
        now,
        now
      );

      writeAuditLog({
        actorUserId: req.user!.id,
        actorRole: 'admin',
        action: 'COLLECTOR_CREATED',
        entityType: 'user',
        entityId: userId,
        details: `Administrator created approved collector ${fullName.trim()} (${cleanZone}).`,
      });

      broadcastRealtime('admin:updated', { entity: 'users', userId });
      const created = db.prepare('SELECT * FROM users WHERE id = ?').get(userId) as unknown as DbUser;
      return res.status(201).json({ success: true, collector: sanitizeUser(created) });
    } catch (err: any) {
      console.error('Error creating collector:', err);
      return res.status(500).json({ error: 'Failed to create collector account.' });
    }
  });

  app.get('/api/admin/collector-applications', requireAuth(['admin']), (_req, res) => {
    try {
      const { applications, summary } = fetchAllCollectorApplicationsWithSummary();
      return res.json({ applications, summary });
    } catch (err: any) {
      console.error('Error loading collector applications:', err);
      return res.status(500).json({ error: 'Failed to load collector applications.' });
    }
  });

  app.post('/api/admin/collector-applications/:id/approve', requireAuth(['admin']), (req: AuthedRequest, res) => {
    try {
      const applicationId = req.params.id;
      const appRow = db
        .prepare('SELECT * FROM collector_applications WHERE id = ?')
        .get(applicationId) as any;

      if (!appRow) {
        return res.status(404).json({ error: 'Collector application not found.' });
      }
      if (appRow.applicant_id === req.user!.id) {
        return res.status(400).json({ error: 'Administrators cannot approve their own application.' });
      }
      if (appRow.status !== 'pending') {
        return res.status(409).json({
          error: `This collector application has already been ${appRow.status}.`,
        });
      }

      const applicantUser = db
        .prepare('SELECT * FROM users WHERE id = ?')
        .get(appRow.applicant_id) as unknown as DbUser | undefined;
      if (!applicantUser) {
        return res.status(404).json({ error: 'Applicant user account no longer exists.' });
      }
      if (applicantUser.role === 'admin') {
        return res.status(400).json({
          error: 'Administrator accounts cannot be modified through collector application approval.',
        });
      }

      const now = Date.now();
      const targetZone =
        typeof req.body?.assignedZone === 'string' && req.body.assignedZone.trim()
          ? req.body.assignedZone.trim()
          : appRow.applied_zone || applicantUser.assigned_zone || 'General';

      db.exec('BEGIN;');
      try {
        const appUpdate = db
          .prepare(`
            UPDATE collector_applications
            SET status = 'approved',
                applied_zone = ?,
                reviewed_by_admin_id = ?,
                reviewed_by_admin_name = ?,
                rejection_reason = NULL,
                decision_at = ?,
                updated_at = ?
            WHERE id = ? AND status = 'pending'
          `)
          .run(targetZone, req.user!.id, req.user!.full_name, now, now, applicationId);

        if (appUpdate.changes === 0) {
          db.exec('ROLLBACK;');
          return res.status(409).json({
            error: 'Collector application was already reviewed by another administrator.',
          });
        }

        db.prepare(`
          UPDATE users
          SET role = 'collector',
              assigned_zone = ?,
              is_available = 1,
              is_active = 1,
              approval_status = 'approved',
              updated_at = ?
          WHERE id = ?
        `).run(targetZone, now, appRow.applicant_id);

        db.prepare(`
          UPDATE notifications
          SET status = 'RESOLVED', resolved_at = ?
          WHERE notification_type = 'COLLECTOR_APPLICATION'
            AND status = 'ACTIVE'
            AND message LIKE ?
        `).run(now, `%${appRow.phone_number}%`);

        createOperationalNotification({
          location: targetZone,
          notificationType: 'COLLECTOR_APPLICATION_APPROVED',
          priority: 'Info',
          title: 'Collector Application Approved',
          message: `Congratulations ${appRow.applicant_name}! Your collector application for ${targetZone} was approved by ${req.user!.full_name}. You can now access the Collector Dashboard and receive citizen complaints.`,
          targetRole: 'collector',
          targetUserId: appRow.applicant_id,
          deferBroadcast: true,
        });

        writeAuditLog({
          actorUserId: req.user!.id,
          actorRole: 'admin',
          action: 'COLLECTOR_APPLICATION_APPROVED',
          entityType: 'collector_application',
          entityId: applicationId,
          details: `Administrator ${req.user!.full_name} approved collector application ${applicationId} for ${appRow.applicant_name} (${targetZone}).`,
        });

        db.exec('COMMIT;');
      } catch (err) {
        db.exec('ROLLBACK;');
        throw err;
      }

      const updatedApplication = db
        .prepare('SELECT * FROM collector_applications WHERE id = ?')
        .get(applicationId);
      const updatedUser = db
        .prepare('SELECT * FROM users WHERE id = ?')
        .get(appRow.applicant_id) as unknown as DbUser;

      broadcastRealtime('notification:new', {
        notificationType: 'COLLECTOR_APPLICATION_APPROVED',
        targetRole: 'collector',
        targetUserId: appRow.applicant_id,
        applicationId,
        timestamp: now,
      });
      broadcastRealtime('notification:updated', { applicationId, timestamp: now });
      broadcastRealtime('collector_application:updated', {
        applicationId,
        userId: appRow.applicant_id,
        status: 'approved',
        timestamp: now,
      });
      broadcastRealtime('admin:updated', {
        entity: 'users',
        subEntity: 'collector_applications',
        applicationId,
        userId: appRow.applicant_id,
        status: 'approved',
        timestamp: now,
      });

      return res.json({
        success: true,
        application: updatedApplication,
        user: sanitizeUser(updatedUser),
      });
    } catch (err: any) {
      console.error('Error approving collector application:', err);
      return res.status(500).json({ error: 'Failed to approve collector application.' });
    }
  });

  app.post('/api/admin/collector-applications/:id/reject', requireAuth(['admin']), (req: AuthedRequest, res) => {
    try {
      const applicationId = req.params.id;
      const appRow = db
        .prepare('SELECT * FROM collector_applications WHERE id = ?')
        .get(applicationId) as any;

      if (!appRow) {
        return res.status(404).json({ error: 'Collector application not found.' });
      }
      if (appRow.applicant_id === req.user!.id) {
        return res.status(400).json({ error: 'Administrators cannot reject their own application.' });
      }
      if (appRow.status !== 'pending') {
        return res.status(409).json({
          error: `This collector application has already been ${appRow.status}.`,
        });
      }

      const applicantUser = db
        .prepare('SELECT * FROM users WHERE id = ?')
        .get(appRow.applicant_id) as unknown as DbUser | undefined;
      if (!applicantUser) {
        return res.status(404).json({ error: 'Applicant user account no longer exists.' });
      }

      const rawReason = typeof req.body?.rejectionReason === 'string' ? req.body.rejectionReason.trim() : '';
      const cleanReason =
        rawReason.length > 0
          ? rawReason.slice(0, 500)
          : 'Application declined after administrator verification review.';

      const now = Date.now();
      const targetNotifRole: 'citizen' | 'collector' =
        applicantUser.role === 'citizen' ? 'citizen' : 'collector';

      db.exec('BEGIN;');
      try {
        const appUpdate = db
          .prepare(`
            UPDATE collector_applications
            SET status = 'rejected',
                reviewed_by_admin_id = ?,
                reviewed_by_admin_name = ?,
                rejection_reason = ?,
                decision_at = ?,
                updated_at = ?
            WHERE id = ? AND status = 'pending'
          `)
          .run(req.user!.id, req.user!.full_name, cleanReason, now, now, applicationId);

        if (appUpdate.changes === 0) {
          db.exec('ROLLBACK;');
          return res.status(409).json({
            error: 'Collector application was already reviewed by another administrator.',
          });
        }

        if (applicantUser.role === 'collector') {
          db.prepare(`
            UPDATE users
            SET approval_status = 'rejected',
                is_active = 0,
                is_available = 0,
                updated_at = ?
            WHERE id = ?
          `).run(now, appRow.applicant_id);

          db.prepare('DELETE FROM sessions WHERE user_id = ?').run(appRow.applicant_id);
        }

        db.prepare(`
          UPDATE notifications
          SET status = 'RESOLVED', resolved_at = ?
          WHERE notification_type = 'COLLECTOR_APPLICATION'
            AND status = 'ACTIVE'
            AND message LIKE ?
        `).run(now, `%${appRow.phone_number}%`);

        createOperationalNotification({
          location: appRow.applied_zone,
          notificationType: 'COLLECTOR_APPLICATION_REJECTED',
          priority: 'Warning',
          title: 'Collector Application Declined',
          message: `Your collector application for ${appRow.applied_zone} was declined by ${req.user!.full_name}. Reason: ${cleanReason}`,
          targetRole: targetNotifRole,
          targetUserId: appRow.applicant_id,
          deferBroadcast: true,
        });

        writeAuditLog({
          actorUserId: req.user!.id,
          actorRole: 'admin',
          action: 'COLLECTOR_APPLICATION_REJECTED',
          entityType: 'collector_application',
          entityId: applicationId,
          details: `Administrator ${req.user!.full_name} rejected collector application ${applicationId} for ${appRow.applicant_name}. Reason: ${cleanReason}`,
        });

        db.exec('COMMIT;');
      } catch (err) {
        db.exec('ROLLBACK;');
        throw err;
      }

      const updatedApplication = db
        .prepare('SELECT * FROM collector_applications WHERE id = ?')
        .get(applicationId);

      broadcastRealtime('notification:new', {
        notificationType: 'COLLECTOR_APPLICATION_REJECTED',
        targetRole: targetNotifRole,
        targetUserId: appRow.applicant_id,
        applicationId,
        timestamp: now,
      });
      broadcastRealtime('notification:updated', { applicationId, timestamp: now });
      broadcastRealtime('collector_application:updated', {
        applicationId,
        userId: appRow.applicant_id,
        status: 'rejected',
        timestamp: now,
      });
      broadcastRealtime('admin:updated', {
        entity: 'users',
        subEntity: 'collector_applications',
        applicationId,
        userId: appRow.applicant_id,
        status: 'rejected',
        timestamp: now,
      });

      return res.json({
        success: true,
        application: updatedApplication,
      });
    } catch (err: any) {
      console.error('Error rejecting collector application:', err);
      return res.status(500).json({ error: 'Failed to reject collector application.' });
    }
  });

  app.patch('/api/admin/users/:id', requireAuth(['admin']), (req: AuthedRequest, res) => {
    const { role, assignedZone, isAvailable, isActive, approvalStatus, rejectionReason } = req.body;
    const targetId = req.params.id;
    const existing = db.prepare('SELECT * FROM users WHERE id = ?').get(targetId) as unknown as DbUser | undefined;
    if (!existing) {
      return res.status(404).json({ error: 'User not found.' });
    }

    if (targetId === req.user!.id && approvalStatus && approvalStatus !== existing.approval_status) {
      return res.status(400).json({ error: 'You cannot alter your own approval status.' });
    }

    const nextRole = ['citizen', 'collector', 'admin'].includes(role) ? role : existing.role;
    const nextZone = typeof assignedZone === 'string' && assignedZone.trim() ? assignedZone.trim() : existing.assigned_zone;
    const nextApproval = ['pending', 'approved', 'rejected'].includes(approvalStatus)
      ? approvalStatus
      : existing.approval_status || 'approved';

    let nextActive = typeof isActive === 'boolean' ? (isActive ? 1 : 0) : existing.is_active;
    if (approvalStatus === 'approved' && typeof isActive !== 'boolean') {
      nextActive = 1;
    } else if (approvalStatus === 'rejected') {
      nextActive = 0;
    }

    let nextAvail = typeof isAvailable === 'boolean' ? (isAvailable ? 1 : 0) : existing.is_available;
    if (approvalStatus === 'approved' && existing.approval_status === 'pending' && typeof isAvailable !== 'boolean') {
      nextAvail = 1;
    } else if (approvalStatus === 'rejected') {
      nextAvail = 0;
    }

    if (targetId === req.user!.id && (!nextActive || nextRole !== 'admin')) {
      return res.status(400).json({ error: 'You cannot deactivate or demote your own administrator session.' });
    }

    const now = Date.now();
    const cleanReason =
      typeof rejectionReason === 'string' && rejectionReason.trim()
        ? rejectionReason.trim().slice(0, 500)
        : 'Application declined by administrator.';
    let notifEmitted: { type: 'COLLECTOR_APPLICATION_APPROVED' | 'COLLECTOR_APPLICATION_REJECTED' } | null = null;

    db.exec('BEGIN;');
    try {
      db.prepare(`
        UPDATE users
        SET role = ?, assigned_zone = ?, is_available = ?, is_active = ?, approval_status = ?, updated_at = ?
        WHERE id = ?
      `).run(nextRole, nextZone, nextAvail, nextActive, nextApproval, now, targetId);

      if (!nextActive || nextApproval !== 'approved') {
        db.prepare('DELETE FROM sessions WHERE user_id = ?').run(targetId);
      }

      if (approvalStatus === 'approved' && existing.approval_status !== 'approved') {
        db.prepare(`
          UPDATE collector_applications
          SET status = 'approved',
              applied_zone = ?,
              reviewed_by_admin_id = ?,
              reviewed_by_admin_name = ?,
              rejection_reason = NULL,
              decision_at = ?,
              updated_at = ?
          WHERE applicant_id = ? AND status = 'pending'
        `).run(nextZone, req.user!.id, req.user!.full_name, now, now, targetId);

        db.prepare(`
          UPDATE notifications SET status = 'RESOLVED', resolved_at = ?
          WHERE notification_type = 'COLLECTOR_APPLICATION' AND status = 'ACTIVE' AND message LIKE ?
        `).run(now, `%${existing.phone_number}%`);

        if (nextRole === 'collector') {
          createOperationalNotification({
            location: nextZone,
            notificationType: 'COLLECTOR_APPLICATION_APPROVED',
            priority: 'Info',
            title: 'Collector Application Approved',
            message: `Congratulations ${existing.full_name}! Your collector account for ${nextZone} has been approved and activated by ${req.user!.full_name}.`,
            targetRole: 'collector',
            targetUserId: targetId,
            deferBroadcast: true,
          });
          notifEmitted = { type: 'COLLECTOR_APPLICATION_APPROVED' };
        }
      } else if (approvalStatus === 'rejected' && existing.approval_status !== 'rejected') {
        db.prepare(`
          UPDATE collector_applications
          SET status = 'rejected',
              reviewed_by_admin_id = ?,
              reviewed_by_admin_name = ?,
              rejection_reason = ?,
              decision_at = ?,
              updated_at = ?
          WHERE applicant_id = ? AND status = 'pending'
        `).run(req.user!.id, req.user!.full_name, cleanReason, now, now, targetId);

        db.prepare(`
          UPDATE notifications SET status = 'RESOLVED', resolved_at = ?
          WHERE notification_type = 'COLLECTOR_APPLICATION' AND status = 'ACTIVE' AND message LIKE ?
        `).run(now, `%${existing.phone_number}%`);

        createOperationalNotification({
          location: nextZone,
          notificationType: 'COLLECTOR_APPLICATION_REJECTED',
          priority: 'Warning',
          title: 'Collector Application Declined',
          message: `Your collector application for ${nextZone} was declined by ${req.user!.full_name}. Reason: ${cleanReason}`,
          targetRole: 'collector',
          targetUserId: targetId,
          deferBroadcast: true,
        });
        notifEmitted = { type: 'COLLECTOR_APPLICATION_REJECTED' };
      }

      writeAuditLog({
        actorUserId: req.user!.id,
        actorRole: 'admin',
        action: 'USER_UPDATED',
        entityType: 'user',
        entityId: targetId,
        details: `Updated user ${existing.full_name} (role=${nextRole}, approval=${nextApproval}, active=${Boolean(nextActive)}).`,
      });

      db.exec('COMMIT;');
    } catch (err) {
      db.exec('ROLLBACK;');
      throw err;
    }

    if (notifEmitted) {
      broadcastRealtime('notification:new', {
        notificationType: notifEmitted.type,
        targetUserId: targetId,
        timestamp: now,
      });
      broadcastRealtime('notification:updated', { userId: targetId, timestamp: now });
      broadcastRealtime('collector_application:updated', {
        userId: targetId,
        status: nextApproval,
        timestamp: now,
      });
    }
    broadcastRealtime('admin:updated', { entity: 'users', subEntity: 'collector_applications', targetId });
    return res.json({ success: true });
  });

  app.get('/api/admin/reports/monthly', requireAuth(['admin']), (req: AuthedRequest, res) => {
    try {
      const nowDate = new Date();
      const defaultMonth = `${nowDate.getFullYear()}-${String(nowDate.getMonth() + 1).padStart(2, '0')}`;
      const rawMonth = typeof req.query.month === 'string' && req.query.month.trim()
        ? req.query.month.trim()
        : defaultMonth;

      if (!/^\d{4}-(0[1-9]|1[0-2])$/.test(rawMonth)) {
        return res.status(400).json({ error: 'Invalid month parameter. Expected YYYY-MM format.' });
      }

      const [yearStr, monthStr] = rawMonth.split('-');
      const yearNum = Number(yearStr);
      const monthNum = Number(monthStr);
      const startMs = new Date(yearNum, monthNum - 1, 1, 0, 0, 0, 0).getTime();
      const endMs = new Date(yearNum, monthNum, 1, 0, 0, 0, 0).getTime();
      const monthLabel = new Date(yearNum, monthNum - 1, 1).toLocaleString('en-US', {
        month: 'long',
        year: 'numeric',
      });

      const complaints = db
        .prepare('SELECT * FROM waste_complaints WHERE created_at >= ? AND created_at < ? ORDER BY created_at DESC')
        .all(startMs, endMs) as Array<any>;

      const assignments = db
        .prepare(`
          SELECT a.*, b.bin_name, b.waste_category, b.location, b.zone, w.full_name as worker_name,
                 ch.actual_remaining_capacity, ch.remarks as completion_notes
          FROM collection_assignments a
          JOIN bins b ON b.bin_id = a.bin_id
          LEFT JOIN users w ON w.id = a.assigned_worker_id
          LEFT JOIN collection_history ch ON ch.assignment_id = a.id
          WHERE a.assigned_at >= ? AND a.assigned_at < ?
          ORDER BY a.assigned_at DESC
        `)
        .all(startMs, endMs) as Array<any>;

      const binAlerts = db
        .prepare(`
          SELECT * FROM notifications
          WHERE created_at >= ? AND created_at < ?
            AND notification_type IN ('ALMOST_FULL', 'CRITICAL_FULL_BIN', 'SENSOR_OFFLINE')
          ORDER BY created_at DESC
        `)
        .all(startMs, endMs) as Array<any>;

      const classifications = db
        .prepare('SELECT * FROM waste_classifications WHERE created_at >= ? AND created_at < ? ORDER BY created_at DESC')
        .all(startMs, endMs) as Array<any>;

      const readingsCountRow = db
        .prepare('SELECT COUNT(*) as cnt FROM bin_capacity_readings WHERE recorded_at >= ? AND recorded_at < ?')
        .get(startMs, endMs) as { cnt: number };

      const bins = db.prepare('SELECT * FROM bins ORDER BY bin_id ASC').all() as Array<any>;
      const collectors = db
        .prepare("SELECT id, full_name, assigned_zone, is_available FROM users WHERE role = 'collector' AND LOWER(COALESCE(approval_status, 'approved')) = 'approved' ORDER BY full_name ASC")
        .all() as Array<any>;

      const completedComplaints = complaints.filter((c) => c.status === 'Completed');
      const completedTasks = assignments.filter((t) => t.status === 'COMPLETED');

      const totalWorkItems = complaints.length + assignments.length;
      const totalCompletedWork = completedComplaints.length + completedTasks.length;

      const acceptDiffs = assignments
        .filter((t) => typeof t.accepted_at === 'number' && t.accepted_at >= t.assigned_at)
        .map((t) => Math.round((t.accepted_at - t.assigned_at) / 60000));
      const avgBinDispatchMinutes = acceptDiffs.length
        ? Math.round((acceptDiffs.reduce((a, b) => a + b, 0) / acceptDiffs.length) * 10) / 10
        : null;

      const turnaroundDiffs = completedTasks
        .filter((t) => typeof t.completed_at === 'number' && t.completed_at >= t.assigned_at)
        .map((t) => Math.round((t.completed_at - t.assigned_at) / 60000));
      const avgBinTurnaroundMinutes = turnaroundDiffs.length
        ? Math.round((turnaroundDiffs.reduce((a, b) => a + b, 0) / turnaroundDiffs.length) * 10) / 10
        : null;

      const complaintResHours = completedComplaints
        .filter((c) => typeof c.completed_at === 'number' && c.completed_at >= c.created_at)
        .map((c) => (c.completed_at - c.created_at) / 3600000);
      const avgComplaintResolutionHours = complaintResHours.length
        ? Math.round((complaintResHours.reduce((a, b) => a + b, 0) / complaintResHours.length) * 10) / 10
        : null;

      const almostFullAlerts = binAlerts.filter((a) => a.notification_type === 'ALMOST_FULL').length;
      const criticalAlerts = binAlerts.filter((a) => a.notification_type === 'CRITICAL_FULL_BIN').length;
      const resolvedAlerts = binAlerts.filter((a) => a.status === 'RESOLVED').length;

      const fleetAvgFillPercentage = bins.length
        ? Math.round((bins.reduce((sum, b) => sum + Number(b.current_capacity || 0), 0) / bins.length) * 10) / 10
        : 0;

      const binEfficiency = bins.map((b) => {
        const bAlerts = binAlerts.filter((a) => a.bin_id === b.bin_id);
        const bTasks = assignments.filter((t) => t.bin_id === b.bin_id);
        const bCompleted = bTasks.filter((t) => t.status === 'COMPLETED');
        const bActive = bTasks.filter((t) => ['ASSIGNED', 'ACCEPTED', 'IN_PROGRESS'].includes(t.status));
        const bTurnarounds = bCompleted
          .filter((t) => typeof t.completed_at === 'number' && t.completed_at >= t.assigned_at)
          .map((t) => Math.round((t.completed_at - t.assigned_at) / 60000));
        const avgMin = bTurnarounds.length
          ? Math.round((bTurnarounds.reduce((x, y) => x + y, 0) / bTurnarounds.length) * 10) / 10
          : null;

        let efficiencyScore = 100;
        if (bActive.length > 0) efficiencyScore -= 25 * bActive.length;
        else if (Number(b.current_capacity || 0) >= 80) efficiencyScore -= 15;
        efficiencyScore = Math.max(20, Math.min(100, efficiencyScore));

        let efficiencyRating = 'Optimal';
        if (bActive.length > 0 || Number(b.current_capacity || 0) >= 100) efficiencyRating = 'Action Needed';
        else if (Number(b.current_capacity || 0) >= 80 || bAlerts.length >= 3) efficiencyRating = 'High Load';
        else if (bCompleted.length > 0 || bAlerts.length > 0) efficiencyRating = 'Well Managed';

        return {
          binId: b.bin_id,
          binName: b.bin_name,
          location: b.location,
          zone: b.zone,
          category: b.waste_category,
          currentFillPercentage: Number(b.current_capacity || 0),
          currentStatus: getBinStatusLabel(Number(b.current_capacity || 0)),
          capacitySource: b.capacity_source,
          almostFullAlerts: bAlerts.filter((a) => a.notification_type === 'ALMOST_FULL').length,
          criticalAlerts: bAlerts.filter((a) => a.notification_type === 'CRITICAL_FULL_BIN').length,
          totalAlerts: bAlerts.length,
          collectionsTriggered: bTasks.length,
          collectionsCompleted: bCompleted.length,
          avgTurnaroundMinutes: avgMin,
          efficiencyScore,
          efficiencyRating,
        };
      });

      const categoryBreakdown = VALID_CATEGORIES.map((cat) => {
        const cList = complaints.filter((c) => c.waste_category === cat);
        const cDone = cList.filter((c) => c.status === 'Completed');
        const tList = assignments.filter((t) => t.waste_category === cat);
        const tDone = tList.filter((t) => t.status === 'COMPLETED');
        const aList = binAlerts.filter((a) => a.waste_category === cat);
        const scansCount = classifications.filter((sc) => sc.category === cat).length;
        const totalCat = cList.length + tList.length;
        const doneCat = cDone.length + tDone.length;

        return {
          category: cat,
          scansCount,
          complaintsCount: cList.length,
          completedComplaints: cDone.length,
          binTasksTriggered: tList.length,
          binTasksCompleted: tDone.length,
          alertsCount: aList.length,
          completionRate: totalCat ? Math.round((doneCat / totalCat) * 100) : 100,
        };
      });

      const zoneNames = Array.from(
        new Set([...bins.map((b) => b.zone), ...complaints.map((c) => c.zone), ...assignments.map((t) => t.zone)].filter(Boolean))
      );

      const zoneBreakdown = zoneNames.map((zone) => {
        const zBins = bins.filter((b) => b.zone === zone);
        const zComplaints = complaints.filter((c) => c.zone === zone);
        const zTasks = assignments.filter((t) => t.zone === zone);
        const zAlerts = binAlerts.filter((a) => {
          const matchedBin = bins.find((b) => b.bin_id === a.bin_id);
          return matchedBin?.zone === zone;
        });
        const avgFill = zBins.length
          ? Math.round((zBins.reduce((s, b) => s + Number(b.current_capacity || 0), 0) / zBins.length) * 10) / 10
          : 0;

        return {
          zone,
          binCount: zBins.length,
          avgFillPercentage: avgFill,
          complaintsCount: zComplaints.length,
          completedComplaints: zComplaints.filter((c) => c.status === 'Completed').length,
          binCollectionsTriggered: zTasks.length,
          binCollectionsCompleted: zTasks.filter((t) => t.status === 'COMPLETED').length,
          alertsCount: zAlerts.length,
        };
      });

      const collectorPerformance = collectors.map((col) => {
        const colTasks = assignments.filter((t) => t.assigned_worker_id === col.id);
        const colTasksDone = colTasks.filter((t) => t.status === 'COMPLETED');
        const colComplaints = complaints.filter((c) => c.assigned_collector_id === col.id);
        const colComplaintsDone = colComplaints.filter((c) => c.status === 'Completed');

        const turnarounds = colTasksDone
          .filter((t) => typeof t.completed_at === 'number' && t.completed_at >= t.assigned_at)
          .map((t) => Math.round((t.completed_at - t.assigned_at) / 60000));

        return {
          collectorId: col.id,
          fullName: col.full_name,
          assignedZone: col.assigned_zone,
          isAvailable: Boolean(col.is_available),
          binTasksAssigned: colTasks.length,
          binTasksCompleted: colTasksDone.length,
          complaintsAssigned: colComplaints.length,
          complaintsCompleted: colComplaintsDone.length,
          totalCompleted: colTasksDone.length + colComplaintsDone.length,
          avgTurnaroundMinutes: turnarounds.length
            ? Math.round((turnarounds.reduce((a, b) => a + b, 0) / turnarounds.length) * 10) / 10
            : null,
        };
      });

      const recentCompletedCollections = completedTasks.slice(0, 25).map((t) => ({
        taskId: t.id,
        binId: t.bin_id,
        binName: t.bin_name,
        category: t.waste_category,
        location: t.location,
        collectorName: t.worker_name || 'Assigned Worker',
        triggeredAt: t.assigned_at,
        completedAt: t.completed_at,
        turnaroundMinutes:
          typeof t.completed_at === 'number' && t.completed_at >= t.assigned_at
            ? Math.round((t.completed_at - t.assigned_at) / 60000)
            : null,
        actualRemainingCapacity: t.actual_remaining_capacity,
        completionNotes: t.completion_notes || '',
      }));

      return res.json({
        month: rawMonth,
        monthLabel,
        generatedAt: Date.now(),
        generatedBy: req.user!.full_name,
        summary: {
          totalScans: classifications.length,
          totalReadingsRecorded: readingsCountRow.cnt,
          totalComplaints: complaints.length,
          completedComplaints: completedComplaints.length,
          activeComplaints: complaints.length - completedComplaints.length,
          complaintCompletionRate: complaints.length
            ? Math.round((completedComplaints.length / complaints.length) * 100)
            : 100,
          totalBinTasks: assignments.length,
          completedBinTasks: completedTasks.length,
          activeBinTasks: assignments.filter((a) => ['ASSIGNED', 'ACCEPTED', 'IN_PROGRESS'].includes(a.status)).length,
          binTaskCompletionRate: assignments.length
            ? Math.round((completedTasks.length / assignments.length) * 100)
            : 100,
          combinedCompletionRate: totalWorkItems
            ? Math.round((totalCompletedWork / totalWorkItems) * 100)
            : 100,
          avgBinDispatchMinutes,
          avgBinTurnaroundMinutes,
          avgComplaintResolutionHours,
          totalAlerts: binAlerts.length,
          almostFullAlerts,
          criticalAlerts,
          resolvedAlerts,
          alertResolutionRate: binAlerts.length
            ? Math.round((resolvedAlerts / binAlerts.length) * 100)
            : 100,
          fleetAvgFillPercentage,
          totalBins: bins.length,
        },
        binEfficiency,
        categoryBreakdown,
        zoneBreakdown,
        collectorPerformance,
        recentCompletedCollections,
      });
    } catch (err) {
      console.error('Error generating monthly admin report:', err);
      return res.status(500).json({ error: 'Failed to compile monthly operational report.' });
    }
  });

  // =========================================================================
  // VITE / STATIC SERVING
  // =========================================================================
  if (process.env.NODE_ENV !== 'production') {
    const vite = await createViteServer({
      server: { middlewareMode: true },
      appType: 'spa',
    });
    app.use(vite.middlewares);
  } else {
    const distPath = path.join(process.cwd(), 'dist');
    app.use(express.static(distPath));
    app.get('*', (_req, res) => {
      res.sendFile(path.join(distPath, 'index.html'));
    });
  }

  app.listen(PORT, '0.0.0.0', () => {
    console.log(`SmartWaste AI Operational Server running on http://0.0.0.0:${PORT}`);
  });
}

startServer().catch((err) => {
  console.error('Failed to start server:', err);
});
