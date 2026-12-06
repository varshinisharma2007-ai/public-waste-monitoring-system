import fs from 'node:fs';
import path from 'node:path';
import crypto from 'node:crypto';
import { DatabaseSync } from 'node:sqlite';

const DATA_DIR = path.join(process.cwd(), 'data');
if (!fs.existsSync(DATA_DIR)) {
  fs.mkdirSync(DATA_DIR, { recursive: true });
}

const DB_PATH = path.join(DATA_DIR, 'smartwaste.db');
const db = new DatabaseSync(DB_PATH);

db.exec('PRAGMA foreign_keys = ON;');
db.exec('PRAGMA journal_mode = WAL;');

function loadOrCreateSessionSecret(): string {
  const envSecret = process.env.SESSION_SECRET?.trim();
  if (envSecret && envSecret.length >= 16) {
    return envSecret;
  }
  const secretPath = path.join(DATA_DIR, '.session_secret');
  try {
    if (fs.existsSync(secretPath)) {
      const existing = fs.readFileSync(secretPath, 'utf8').trim();
      if (existing.length >= 32) {
        return existing;
      }
    }
  } catch {
    // fallback to generating a new secret below
  }
  const generated = crypto.randomBytes(32).toString('hex');
  try {
    fs.writeFileSync(secretPath, generated, { encoding: 'utf8', mode: 0o600 });
  } catch {
    // non-fatal if filesystem is read-only
  }
  return generated;
}

const SERVER_SECRET = loadOrCreateSessionSecret();

export function hashValue(value: string): string {
  return crypto.createHmac('sha256', SERVER_SECRET).update(value).digest('hex');
}

export function hashPassword(password: string): { salt: string; hash: string } {
  const salt = crypto.randomBytes(16).toString('hex');
  const hash = crypto.scryptSync(password, salt, 64).toString('hex');
  return { salt, hash };
}

export function verifyPassword(password: string, salt: string, expectedHash: string): boolean {
  if (!password || !salt || !expectedHash) return false;
  try {
    const derived = crypto.scryptSync(password, salt, 64);
    const expectedBuf = Buffer.from(expectedHash, 'hex');
    if (derived.length !== expectedBuf.length) return false;
    return crypto.timingSafeEqual(derived, expectedBuf);
  } catch {
    return false;
  }
}

db.exec(`
  CREATE TABLE IF NOT EXISTS schema_migrations (
    key TEXT PRIMARY KEY,
    applied_at INTEGER NOT NULL
  );
`);

function runOneTimeOperationalMigration() {
  const alreadyMigrated = db
    .prepare("SELECT key FROM schema_migrations WHERE key = 'v2_operational_clean'")
    .get() as { key: string } | undefined;

  if (alreadyMigrated) return;

  const now = Date.now();
  db.exec('BEGIN;');
  try {
    // Drop legacy prototype tables so operational schema replaces them cleanly
    db.exec('DROP TABLE IF EXISTS otp_verifications;');
    db.exec('DROP TABLE IF EXISTS bin_collection_tasks;');
    db.exec('DROP TABLE IF EXISTS bin_notifications;');
    db.exec('DROP TABLE IF EXISTS bin_records;');

    // Legacy notifications table used recipient_phone/delivery_mode for simulated SMS; rebuild clean
    const notifTable = db
      .prepare("SELECT name FROM sqlite_master WHERE type='table' AND name='notifications'")
      .get();
    if (notifTable) {
      const cols = db.prepare('PRAGMA table_info(notifications)').all() as Array<{ name: string }>;
      const colNames = new Set(cols.map((c) => c.name));
      if (!colNames.has('notification_type')) {
        db.exec('DROP TABLE IF EXISTS notifications;');
      }
    }

    // Upgrade users table if pre-existing
    const usersTable = db
      .prepare("SELECT name FROM sqlite_master WHERE type='table' AND name='users'")
      .get();
    if (usersTable) {
      const userCols = db.prepare('PRAGMA table_info(users)').all() as Array<{ name: string }>;
      const uNames = new Set(userCols.map((c) => c.name));
      if (!uNames.has('email')) {
        db.exec('ALTER TABLE users ADD COLUMN email TEXT;');
      }
      if (!uNames.has('password_hash')) {
        db.exec("ALTER TABLE users ADD COLUMN password_hash TEXT NOT NULL DEFAULT '';");
      }
      if (!uNames.has('password_salt')) {
        db.exec("ALTER TABLE users ADD COLUMN password_salt TEXT NOT NULL DEFAULT '';");
      }
      if (!uNames.has('is_active')) {
        db.exec('ALTER TABLE users ADD COLUMN is_active INTEGER NOT NULL DEFAULT 1;');
      }
      if (!uNames.has('updated_at')) {
        db.exec('ALTER TABLE users ADD COLUMN updated_at INTEGER NOT NULL DEFAULT 0;');
      }
      // Remove legacy hardcoded prototype accounts that have no password credentials
      db.exec(`
        DELETE FROM users
        WHERE (password_hash = '' OR password_hash IS NULL)
          AND id IN ('usr-admin-01', 'usr-col-01', 'usr-col-02', 'usr-col-03', 'usr-cit-01');
      `);
    }

    // Remove legacy hardcoded prototype locations if present
    const locTable = db
      .prepare("SELECT name FROM sqlite_master WHERE type='table' AND name='collection_locations'")
      .get();
    if (locTable) {
      db.exec("DELETE FROM collection_locations WHERE id IN ('loc-01', 'loc-02', 'loc-03', 'loc-04', 'loc-05');");
    }

    db.prepare('INSERT INTO schema_migrations (key, applied_at) VALUES (?, ?)').run(
      'v2_operational_clean',
      now
    );
    db.exec('COMMIT;');
  } catch (err) {
    db.exec('ROLLBACK;');
    throw err;
  }
}

runOneTimeOperationalMigration();

function runTelemetryWorkflowMigration() {
  const alreadyMigrated = db
    .prepare("SELECT key FROM schema_migrations WHERE key = 'v3_telemetry_monitoring_workflow'")
    .get() as { key: string } | undefined;

  if (alreadyMigrated) return;

  const now = Date.now();
  db.exec('PRAGMA foreign_keys = OFF;');
  db.exec('BEGIN;');
  try {
    const binsTable = db
      .prepare("SELECT name FROM sqlite_master WHERE type='table' AND name='bins'")
      .get();
    if (binsTable) {
      const cols = db.prepare('PRAGMA table_info(bins)').all() as Array<{ name: string }>;
      const colNames = new Set(cols.map((c) => c.name));
      if (!colNames.has('ward')) {
        db.exec("ALTER TABLE bins ADD COLUMN ward TEXT NOT NULL DEFAULT 'General';");
        db.exec("UPDATE bins SET ward = COALESCE(NULLIF(TRIM(zone), ''), 'General');");
      }
      if (!colNames.has('monitoring_method')) {
        db.exec(
          "ALTER TABLE bins ADD COLUMN monitoring_method TEXT NOT NULL DEFAULT 'manual' CHECK(monitoring_method IN ('iot', 'manual'));"
        );
        db.exec(
          "UPDATE bins SET monitoring_method = CASE WHEN sensor_id IS NOT NULL AND sensor_id != '' THEN 'iot' ELSE 'manual' END;"
        );
      }
    }

    const assignTable = db
      .prepare("SELECT sql FROM sqlite_master WHERE type='table' AND name='collection_assignments'")
      .get() as { sql?: string } | undefined;

    if (assignTable && (!assignTable.sql || !assignTable.sql.includes("'PENDING'"))) {
      db.exec(`
        CREATE TABLE collection_assignments_v3 (
          id TEXT PRIMARY KEY,
          bin_id TEXT NOT NULL REFERENCES bins(bin_id) ON DELETE CASCADE,
          assigned_worker_id TEXT REFERENCES users(id) ON DELETE SET NULL,
          assigned_by_admin_id TEXT REFERENCES users(id) ON DELETE SET NULL,
          priority TEXT NOT NULL CHECK(priority IN ('Critical', 'High', 'Medium', 'Low')),
          status TEXT NOT NULL CHECK(status IN ('PENDING', 'ASSIGNED', 'ACCEPTED', 'IN_PROGRESS', 'COMPLETED', 'CANCELLED')),
          notes TEXT,
          assigned_at INTEGER NOT NULL,
          accepted_at INTEGER,
          started_at INTEGER,
          completed_at INTEGER
        );
      `);
      db.exec(`
        INSERT INTO collection_assignments_v3 (
          id, bin_id, assigned_worker_id, assigned_by_admin_id, priority, status, notes,
          assigned_at, accepted_at, started_at, completed_at
        )
        SELECT id, bin_id, assigned_worker_id, assigned_by_admin_id, priority, status, notes,
               assigned_at, accepted_at, started_at, completed_at
        FROM collection_assignments;
      `);
      db.exec('DROP TABLE collection_assignments;');
      db.exec('ALTER TABLE collection_assignments_v3 RENAME TO collection_assignments;');
    }

    db.prepare('INSERT INTO schema_migrations (key, applied_at) VALUES (?, ?)').run(
      'v3_telemetry_monitoring_workflow',
      now
    );
    db.exec('COMMIT;');
  } catch (err) {
    db.exec('ROLLBACK;');
    throw err;
  } finally {
    db.exec('PRAGMA foreign_keys = ON;');
  }
}

runTelemetryWorkflowMigration();

function runCollectorComplaintMigration() {
  const alreadyMigrated = db
    .prepare("SELECT key FROM schema_migrations WHERE key = 'v4_collector_complaint_workflow'")
    .get() as { key: string } | undefined;

  if (alreadyMigrated) return;

  const now = Date.now();
  db.exec('PRAGMA foreign_keys = OFF;');
  db.exec('BEGIN;');
  try {
    const usersTable = db
      .prepare("SELECT name FROM sqlite_master WHERE type='table' AND name='users'")
      .get();
    if (usersTable) {
      const cols = db.prepare('PRAGMA table_info(users)').all() as Array<{ name: string }>;
      const names = new Set(cols.map((c) => c.name));
      if (!names.has('approval_status')) {
        db.exec(
          "ALTER TABLE users ADD COLUMN approval_status TEXT NOT NULL DEFAULT 'approved' CHECK(approval_status IN ('pending', 'approved', 'rejected'));"
        );
      }
    }

    const complaintsTable = db
      .prepare("SELECT name FROM sqlite_master WHERE type='table' AND name='waste_complaints'")
      .get();
    if (complaintsTable) {
      const cols = db.prepare('PRAGMA table_info(waste_complaints)').all() as Array<{ name: string }>;
      const names = new Set(cols.map((c) => c.name));
      if (!names.has('priority')) {
        db.exec(
          "ALTER TABLE waste_complaints ADD COLUMN priority TEXT NOT NULL DEFAULT 'Medium' CHECK(priority IN ('Critical', 'High', 'Medium', 'Low'));"
        );
      }
      if (!names.has('before_photo_url')) {
        db.exec('ALTER TABLE waste_complaints ADD COLUMN before_photo_url TEXT;');
      }
      if (!names.has('rejected_reason')) {
        db.exec('ALTER TABLE waste_complaints ADD COLUMN rejected_reason TEXT;');
      }
      if (!names.has('accepted_at')) {
        db.exec('ALTER TABLE waste_complaints ADD COLUMN accepted_at INTEGER;');
      }
      if (!names.has('started_at')) {
        db.exec('ALTER TABLE waste_complaints ADD COLUMN started_at INTEGER;');
      }
    }

    db.exec(`
      CREATE TABLE IF NOT EXISTS complaint_status_history (
        id TEXT PRIMARY KEY,
        complaint_id TEXT NOT NULL REFERENCES waste_complaints(id) ON DELETE CASCADE,
        previous_status TEXT,
        new_status TEXT NOT NULL,
        changed_by_user_id TEXT REFERENCES users(id) ON DELETE SET NULL,
        changed_by_name TEXT,
        changed_by_role TEXT NOT NULL,
        notes TEXT,
        photo_url TEXT,
        created_at INTEGER NOT NULL
      );
      CREATE INDEX IF NOT EXISTS idx_complaint_history_complaint_time
        ON complaint_status_history(complaint_id, created_at ASC);
    `);

    if (complaintsTable) {
      const existingComplaints = db
        .prepare('SELECT id, status, citizen_id, citizen_name, created_at FROM waste_complaints')
        .all() as Array<any>;
      const hasHistStmt = db.prepare('SELECT id FROM complaint_status_history WHERE complaint_id = ? LIMIT 1');
      const insHistStmt = db.prepare(`
        INSERT INTO complaint_status_history (
          id, complaint_id, previous_status, new_status, changed_by_user_id, changed_by_name, changed_by_role, notes, created_at
        ) VALUES (?, ?, NULL, ?, ?, ?, 'citizen', 'Initial migrated complaint record', ?)
      `);
      for (const c of existingComplaints) {
        if (!hasHistStmt.get(c.id)) {
          insHistStmt.run(
            `csh-${c.created_at}-${crypto.randomBytes(3).toString('hex')}`,
            c.id,
            c.status,
            c.citizen_id,
            c.citizen_name,
            c.created_at
          );
        }
      }
    }

    const notifTable = db
      .prepare("SELECT sql FROM sqlite_master WHERE type='table' AND name='notifications'")
      .get() as { sql?: string } | undefined;

    if (notifTable && (!notifTable.sql || !notifTable.sql.includes("'NEW_COMPLAINT'"))) {
      db.exec(`
        CREATE TABLE notifications_v4 (
          id TEXT PRIMARY KEY,
          bin_id TEXT REFERENCES bins(bin_id) ON DELETE CASCADE,
          location TEXT,
          waste_category TEXT,
          capacity_reading INTEGER,
          notification_type TEXT NOT NULL CHECK(notification_type IN (
            'ALMOST_FULL',
            'CRITICAL_FULL_BIN',
            'SENSOR_OFFLINE',
            'COLLECTION_ASSIGNED',
            'COLLECTION_COMPLETED',
            'BIN_CLEARED',
            'COMPLAINT_UPDATE',
            'NEW_COMPLAINT',
            'COMPLAINT_ASSIGNED',
            'COMPLAINT_ACCEPTED',
            'COMPLAINT_REJECTED',
            'COMPLAINT_IN_PROGRESS',
            'COMPLAINT_COMPLETED',
            'COLLECTOR_APPLICATION'
          )),
          priority TEXT NOT NULL CHECK(priority IN ('Critical', 'High', 'Warning', 'Info')),
          title TEXT NOT NULL,
          message TEXT NOT NULL,
          target_role TEXT CHECK(target_role IN ('admin', 'collector', 'citizen', 'all')),
          target_user_id TEXT REFERENCES users(id) ON DELETE CASCADE,
          related_assignment_id TEXT REFERENCES collection_assignments(id) ON DELETE SET NULL,
          complaint_id TEXT REFERENCES waste_complaints(id) ON DELETE CASCADE,
          status TEXT NOT NULL DEFAULT 'ACTIVE' CHECK(status IN ('ACTIVE', 'RESOLVED')),
          created_at INTEGER NOT NULL,
          resolved_at INTEGER
        );
      `);
      db.exec(`
        INSERT INTO notifications_v4 (
          id, bin_id, location, waste_category, capacity_reading,
          notification_type, priority, title, message,
          target_role, target_user_id, related_assignment_id, complaint_id,
          status, created_at, resolved_at
        )
        SELECT id, bin_id, location, waste_category, capacity_reading,
               notification_type, priority, title, message,
               target_role, target_user_id, related_assignment_id, complaint_id,
               status, created_at, resolved_at
        FROM notifications;
      `);
      db.exec('DROP TABLE notifications;');
      db.exec('ALTER TABLE notifications_v4 RENAME TO notifications;');
      db.exec('CREATE INDEX IF NOT EXISTS idx_notifications_status_time ON notifications(status, created_at DESC);');
    }

    db.prepare('INSERT INTO schema_migrations (key, applied_at) VALUES (?, ?)').run(
      'v4_collector_complaint_workflow',
      now
    );
    db.exec('COMMIT;');
  } catch (err) {
    db.exec('ROLLBACK;');
    throw err;
  } finally {
    db.exec('PRAGMA foreign_keys = ON;');
  }
}

runCollectorComplaintMigration();

function runComplaintLifecycleV5Migration() {
  const alreadyMigrated = db
    .prepare("SELECT key FROM schema_migrations WHERE key = 'v5_complaint_lifecycle_and_notifications'")
    .get() as { key: string } | undefined;

  if (alreadyMigrated) return;

  const now = Date.now();
  db.exec('PRAGMA foreign_keys = OFF;');
  db.exec('BEGIN;');
  try {
    const wcTable = db
      .prepare("SELECT sql FROM sqlite_master WHERE type='table' AND name='waste_complaints'")
      .get() as { sql?: string } | undefined;

    if (wcTable && (!wcTable.sql || !wcTable.sql.includes("'Reported Issue'"))) {
      db.exec(`
        CREATE TABLE waste_complaints_v5 (
          id TEXT PRIMARY KEY,
          citizen_id TEXT NOT NULL REFERENCES users(id) ON DELETE CASCADE,
          citizen_name TEXT NOT NULL,
          citizen_phone TEXT NOT NULL,
          title TEXT NOT NULL,
          waste_category TEXT NOT NULL,
          description TEXT NOT NULL,
          location_text TEXT NOT NULL,
          latitude REAL,
          longitude REAL,
          zone TEXT NOT NULL,
          priority TEXT NOT NULL DEFAULT 'Medium' CHECK(priority IN ('Critical', 'High', 'Medium', 'Low')),
          photo_data_url TEXT,
          status TEXT NOT NULL CHECK(status IN ('Submitted', 'Assigned', 'Accepted', 'In Progress', 'Completed', 'Rejected', 'Cancelled', 'Reported Issue')),
          assigned_collector_id TEXT REFERENCES users(id) ON DELETE SET NULL,
          assigned_collector_name TEXT,
          assigned_collector_phone TEXT,
          before_photo_url TEXT,
          completion_photo_url TEXT,
          completion_notes TEXT,
          rejected_reason TEXT,
          created_at INTEGER NOT NULL,
          updated_at INTEGER NOT NULL,
          accepted_at INTEGER,
          started_at INTEGER,
          completed_at INTEGER
        );
      `);
      db.exec(`
        INSERT INTO waste_complaints_v5 (
          id, citizen_id, citizen_name, citizen_phone, title, waste_category,
          description, location_text, latitude, longitude, zone, priority, photo_data_url,
          status, assigned_collector_id, assigned_collector_name, assigned_collector_phone,
          before_photo_url, completion_photo_url, completion_notes, rejected_reason,
          created_at, updated_at, accepted_at, started_at, completed_at
        )
        SELECT id, citizen_id, citizen_name, citizen_phone, title, waste_category,
               description, location_text, latitude, longitude, zone, priority, photo_data_url,
               status, assigned_collector_id, assigned_collector_name, assigned_collector_phone,
               before_photo_url, completion_photo_url, completion_notes, rejected_reason,
               created_at, updated_at, accepted_at, started_at, completed_at
        FROM waste_complaints;
      `);
      db.exec('DROP TABLE waste_complaints;');
      db.exec('ALTER TABLE waste_complaints_v5 RENAME TO waste_complaints;');
    }

    const notifTable = db
      .prepare("SELECT sql FROM sqlite_master WHERE type='table' AND name='notifications'")
      .get() as { sql?: string } | undefined;

    if (notifTable && (!notifTable.sql || !notifTable.sql.includes("'COMPLAINT_CANCELLED'"))) {
      db.exec(`
        CREATE TABLE notifications_v5 (
          id TEXT PRIMARY KEY,
          bin_id TEXT REFERENCES bins(bin_id) ON DELETE CASCADE,
          location TEXT,
          waste_category TEXT,
          capacity_reading INTEGER,
          notification_type TEXT NOT NULL CHECK(notification_type IN (
            'ALMOST_FULL',
            'CRITICAL_FULL_BIN',
            'SENSOR_OFFLINE',
            'COLLECTION_ASSIGNED',
            'COLLECTION_COMPLETED',
            'BIN_CLEARED',
            'COMPLAINT_UPDATE',
            'NEW_COMPLAINT',
            'COMPLAINT_ASSIGNED',
            'COMPLAINT_ACCEPTED',
            'COMPLAINT_REJECTED',
            'COMPLAINT_IN_PROGRESS',
            'COMPLAINT_COMPLETED',
            'COMPLAINT_ISSUE_REPORTED',
            'COMPLAINT_CANCELLED',
            'COMPLAINT_REASSIGNED',
            'COLLECTOR_APPLICATION'
          )),
          priority TEXT NOT NULL CHECK(priority IN ('Critical', 'High', 'Warning', 'Info')),
          title TEXT NOT NULL,
          message TEXT NOT NULL,
          target_role TEXT CHECK(target_role IN ('admin', 'collector', 'citizen', 'all')),
          target_user_id TEXT REFERENCES users(id) ON DELETE CASCADE,
          related_assignment_id TEXT REFERENCES collection_assignments(id) ON DELETE SET NULL,
          complaint_id TEXT REFERENCES waste_complaints(id) ON DELETE CASCADE,
          status TEXT NOT NULL DEFAULT 'ACTIVE' CHECK(status IN ('ACTIVE', 'RESOLVED')),
          created_at INTEGER NOT NULL,
          resolved_at INTEGER
        );
      `);
      db.exec(`
        INSERT INTO notifications_v5 (
          id, bin_id, location, waste_category, capacity_reading,
          notification_type, priority, title, message,
          target_role, target_user_id, related_assignment_id, complaint_id,
          status, created_at, resolved_at
        )
        SELECT id, bin_id, location, waste_category, capacity_reading,
               notification_type, priority, title, message,
               target_role, target_user_id, related_assignment_id, complaint_id,
               status, created_at, resolved_at
        FROM notifications;
      `);
      db.exec('DROP TABLE notifications;');
      db.exec('ALTER TABLE notifications_v5 RENAME TO notifications;');
      db.exec('CREATE INDEX IF NOT EXISTS idx_notifications_status_time ON notifications(status, created_at DESC);');
    }

    db.prepare('INSERT INTO schema_migrations (key, applied_at) VALUES (?, ?)').run(
      'v5_complaint_lifecycle_and_notifications',
      now
    );
    db.exec('COMMIT;');
  } catch (err) {
    db.exec('ROLLBACK;');
    throw err;
  } finally {
    db.exec('PRAGMA foreign_keys = ON;');
  }
}

runComplaintLifecycleV5Migration();

function runCollectorApplicationsV6Migration() {
  const alreadyMigrated = db
    .prepare("SELECT key FROM schema_migrations WHERE key = 'v6_collector_applications'")
    .get() as { key: string } | undefined;

  if (alreadyMigrated) return;

  const now = Date.now();
  db.exec('PRAGMA foreign_keys = OFF;');
  db.exec('BEGIN;');
  try {
    db.exec(`
      CREATE TABLE IF NOT EXISTS collector_applications (
        id TEXT PRIMARY KEY,
        applicant_id TEXT NOT NULL REFERENCES users(id) ON DELETE CASCADE,
        applicant_name TEXT NOT NULL,
        phone_number TEXT NOT NULL,
        email TEXT,
        applied_zone TEXT NOT NULL DEFAULT 'General',
        status TEXT NOT NULL CHECK(status IN ('pending', 'approved', 'rejected')),
        reviewed_by_admin_id TEXT REFERENCES users(id) ON DELETE SET NULL,
        reviewed_by_admin_name TEXT,
        rejection_reason TEXT,
        decision_at INTEGER,
        created_at INTEGER NOT NULL,
        updated_at INTEGER NOT NULL
      );
      CREATE INDEX IF NOT EXISTS idx_collector_apps_applicant
        ON collector_applications(applicant_id, created_at DESC);
      CREATE INDEX IF NOT EXISTS idx_collector_apps_status_time
        ON collector_applications(status, created_at DESC);
    `);

    const usersTableExists = db
      .prepare("SELECT name FROM sqlite_master WHERE type='table' AND name='users'")
      .get();

    if (usersTableExists) {
      const existingCollectors = db
        .prepare(`
          SELECT id, full_name, phone_number, email, assigned_zone, approval_status, created_at, updated_at
          FROM users
          WHERE role = 'collector' OR approval_status IN ('pending', 'rejected')
        `)
        .all() as Array<any>;

      const hasAppStmt = db.prepare('SELECT id FROM collector_applications WHERE applicant_id = ? LIMIT 1');
      const insAppStmt = db.prepare(`
        INSERT INTO collector_applications (
          id, applicant_id, applicant_name, phone_number, email, applied_zone,
          status, reviewed_by_admin_id, reviewed_by_admin_name, rejection_reason,
          decision_at, created_at, updated_at
        ) VALUES (?, ?, ?, ?, ?, ?, ?, NULL, NULL, NULL, ?, ?, ?)
      `);

      for (const u of existingCollectors) {
        if (!hasAppStmt.get(u.id)) {
          const cleanStatus =
            u.approval_status === 'approved' || u.approval_status === 'rejected'
              ? u.approval_status
              : 'pending';
          const createdTs = Number(u.created_at) || now;
          const updatedTs = Number(u.updated_at) || createdTs;
          const decisionTs = cleanStatus === 'pending' ? null : updatedTs;
          insAppStmt.run(
            `app-${createdTs}-${crypto.randomBytes(3).toString('hex')}`,
            u.id,
            u.full_name,
            u.phone_number,
            u.email || null,
            u.assigned_zone || 'General',
            cleanStatus,
            decisionTs,
            createdTs,
            updatedTs
          );
        }
      }
    }

    const notifTable = db
      .prepare("SELECT sql FROM sqlite_master WHERE type='table' AND name='notifications'")
      .get() as { sql?: string } | undefined;

    if (notifTable && (!notifTable.sql || !notifTable.sql.includes("'COLLECTOR_APPLICATION_APPROVED'"))) {
      db.exec(`
        CREATE TABLE notifications_v6 (
          id TEXT PRIMARY KEY,
          bin_id TEXT REFERENCES bins(bin_id) ON DELETE CASCADE,
          location TEXT,
          waste_category TEXT,
          capacity_reading INTEGER,
          notification_type TEXT NOT NULL CHECK(notification_type IN (
            'ALMOST_FULL',
            'CRITICAL_FULL_BIN',
            'SENSOR_OFFLINE',
            'COLLECTION_ASSIGNED',
            'COLLECTION_COMPLETED',
            'BIN_CLEARED',
            'COMPLAINT_UPDATE',
            'NEW_COMPLAINT',
            'COMPLAINT_ASSIGNED',
            'COMPLAINT_ACCEPTED',
            'COMPLAINT_REJECTED',
            'COMPLAINT_IN_PROGRESS',
            'COMPLAINT_COMPLETED',
            'COMPLAINT_ISSUE_REPORTED',
            'COMPLAINT_CANCELLED',
            'COMPLAINT_REASSIGNED',
            'COLLECTOR_APPLICATION',
            'COLLECTOR_APPLICATION_APPROVED',
            'COLLECTOR_APPLICATION_REJECTED'
          )),
          priority TEXT NOT NULL CHECK(priority IN ('Critical', 'High', 'Warning', 'Info')),
          title TEXT NOT NULL,
          message TEXT NOT NULL,
          target_role TEXT CHECK(target_role IN ('admin', 'collector', 'citizen', 'all')),
          target_user_id TEXT REFERENCES users(id) ON DELETE CASCADE,
          related_assignment_id TEXT REFERENCES collection_assignments(id) ON DELETE SET NULL,
          complaint_id TEXT REFERENCES waste_complaints(id) ON DELETE CASCADE,
          status TEXT NOT NULL DEFAULT 'ACTIVE' CHECK(status IN ('ACTIVE', 'RESOLVED')),
          created_at INTEGER NOT NULL,
          resolved_at INTEGER
        );
      `);
      db.exec(`
        INSERT INTO notifications_v6 (
          id, bin_id, location, waste_category, capacity_reading,
          notification_type, priority, title, message,
          target_role, target_user_id, related_assignment_id, complaint_id,
          status, created_at, resolved_at
        )
        SELECT id, bin_id, location, waste_category, capacity_reading,
               notification_type, priority, title, message,
               target_role, target_user_id, related_assignment_id, complaint_id,
               status, created_at, resolved_at
        FROM notifications;
      `);
      db.exec('DROP TABLE notifications;');
      db.exec('ALTER TABLE notifications_v6 RENAME TO notifications;');
      db.exec('CREATE INDEX IF NOT EXISTS idx_notifications_status_time ON notifications(status, created_at DESC);');
    }

    db.prepare('INSERT INTO schema_migrations (key, applied_at) VALUES (?, ?)').run(
      'v6_collector_applications',
      now
    );
    db.exec('COMMIT;');
  } catch (err) {
    db.exec('ROLLBACK;');
    throw err;
  } finally {
    db.exec('PRAGMA foreign_keys = ON;');
  }
}

runCollectorApplicationsV6Migration();

db.exec(`
  CREATE TABLE IF NOT EXISTS users (
    id TEXT PRIMARY KEY,
    phone_number TEXT UNIQUE NOT NULL,
    email TEXT,
    full_name TEXT NOT NULL,
    password_hash TEXT NOT NULL DEFAULT '',
    password_salt TEXT NOT NULL DEFAULT '',
    role TEXT NOT NULL CHECK(role IN ('citizen', 'collector', 'admin')),
    assigned_zone TEXT NOT NULL DEFAULT 'General',
    is_available INTEGER NOT NULL DEFAULT 1,
    is_active INTEGER NOT NULL DEFAULT 1,
    approval_status TEXT NOT NULL DEFAULT 'approved' CHECK(approval_status IN ('pending', 'approved', 'rejected')),
    language_pref TEXT NOT NULL DEFAULT 'en',
    created_at INTEGER NOT NULL,
    updated_at INTEGER NOT NULL DEFAULT 0
  );

  CREATE TABLE IF NOT EXISTS collector_applications (
    id TEXT PRIMARY KEY,
    applicant_id TEXT NOT NULL REFERENCES users(id) ON DELETE CASCADE,
    applicant_name TEXT NOT NULL,
    phone_number TEXT NOT NULL,
    email TEXT,
    applied_zone TEXT NOT NULL DEFAULT 'General',
    status TEXT NOT NULL CHECK(status IN ('pending', 'approved', 'rejected')),
    reviewed_by_admin_id TEXT REFERENCES users(id) ON DELETE SET NULL,
    reviewed_by_admin_name TEXT,
    rejection_reason TEXT,
    decision_at INTEGER,
    created_at INTEGER NOT NULL,
    updated_at INTEGER NOT NULL
  );

  CREATE INDEX IF NOT EXISTS idx_collector_apps_applicant
    ON collector_applications(applicant_id, created_at DESC);

  CREATE INDEX IF NOT EXISTS idx_collector_apps_status_time
    ON collector_applications(status, created_at DESC);

  CREATE TABLE IF NOT EXISTS sessions (
    token_hash TEXT PRIMARY KEY,
    user_id TEXT NOT NULL REFERENCES users(id) ON DELETE CASCADE,
    expires_at INTEGER NOT NULL,
    created_at INTEGER NOT NULL
  );

  CREATE TABLE IF NOT EXISTS bins (
    id TEXT PRIMARY KEY,
    bin_id TEXT UNIQUE NOT NULL,
    bin_name TEXT NOT NULL,
    waste_category TEXT NOT NULL CHECK(waste_category IN ('Plastic', 'Paper', 'Metal', 'Glass', 'Organic/Wet Waste', 'Other')),
    location TEXT NOT NULL,
    zone TEXT NOT NULL DEFAULT 'General',
    ward TEXT NOT NULL DEFAULT 'General',
    latitude REAL,
    longitude REAL,
    current_capacity INTEGER NOT NULL DEFAULT 0 CHECK(current_capacity >= 0 AND current_capacity <= 100),
    capacity_source TEXT NOT NULL DEFAULT 'unmeasured' CHECK(capacity_source IN ('sensor', 'manual', 'estimated', 'unmeasured')),
    monitoring_method TEXT NOT NULL DEFAULT 'manual' CHECK(monitoring_method IN ('iot', 'manual')),
    sensor_id TEXT,
    sensor_status TEXT NOT NULL DEFAULT 'unconfigured' CHECK(sensor_status IN ('online', 'offline', 'stale', 'unconfigured')),
    last_sensor_heartbeat INTEGER,
    last_capacity_update INTEGER,
    operational_status TEXT NOT NULL DEFAULT 'active' CHECK(operational_status IN ('active', 'inactive', 'maintenance')),
    last_collection_at INTEGER,
    assigned_worker_id TEXT REFERENCES users(id) ON DELETE SET NULL,
    created_at INTEGER NOT NULL,
    updated_at INTEGER NOT NULL
  );

  CREATE UNIQUE INDEX IF NOT EXISTS idx_bins_sensor_id
    ON bins(sensor_id)
    WHERE sensor_id IS NOT NULL AND sensor_id != '';

  CREATE TABLE IF NOT EXISTS waste_classifications (
    id TEXT PRIMARY KEY,
    user_id TEXT REFERENCES users(id) ON DELETE SET NULL,
    image_preview TEXT,
    detected_item TEXT NOT NULL,
    category TEXT NOT NULL CHECK(category IN ('Plastic', 'Paper', 'Metal', 'Glass', 'Organic/Wet Waste', 'Other')),
    confidence INTEGER NOT NULL CHECK(confidence >= 0 AND confidence <= 100),
    recommended_bin TEXT NOT NULL,
    disposal_instructions TEXT NOT NULL,
    environmental_tip TEXT NOT NULL,
    suggested_bin_id TEXT REFERENCES bins(bin_id) ON DELETE SET NULL,
    created_at INTEGER NOT NULL
  );

  CREATE TABLE IF NOT EXISTS bin_capacity_readings (
    id TEXT PRIMARY KEY,
    bin_id TEXT NOT NULL REFERENCES bins(bin_id) ON DELETE CASCADE,
    source_type TEXT NOT NULL CHECK(source_type IN ('sensor', 'manual', 'estimated')),
    capacity_percentage INTEGER NOT NULL CHECK(capacity_percentage >= 0 AND capacity_percentage <= 100),
    sensor_id TEXT,
    worker_id TEXT REFERENCES users(id) ON DELETE SET NULL,
    photo_url TEXT,
    notes TEXT,
    is_valid INTEGER NOT NULL DEFAULT 1,
    recorded_at INTEGER NOT NULL
  );

  CREATE INDEX IF NOT EXISTS idx_readings_bin_time
    ON bin_capacity_readings(bin_id, recorded_at DESC);

  CREATE TABLE IF NOT EXISTS collection_assignments (
    id TEXT PRIMARY KEY,
    bin_id TEXT NOT NULL REFERENCES bins(bin_id) ON DELETE CASCADE,
    assigned_worker_id TEXT REFERENCES users(id) ON DELETE SET NULL,
    assigned_by_admin_id TEXT REFERENCES users(id) ON DELETE SET NULL,
    priority TEXT NOT NULL CHECK(priority IN ('Critical', 'High', 'Medium', 'Low')),
    status TEXT NOT NULL CHECK(status IN ('PENDING', 'ASSIGNED', 'ACCEPTED', 'IN_PROGRESS', 'COMPLETED', 'CANCELLED')),
    notes TEXT,
    assigned_at INTEGER NOT NULL,
    accepted_at INTEGER,
    started_at INTEGER,
    completed_at INTEGER
  );

  CREATE INDEX IF NOT EXISTS idx_assignments_worker_status
    ON collection_assignments(assigned_worker_id, status);

  CREATE INDEX IF NOT EXISTS idx_assignments_bin_status
    ON collection_assignments(bin_id, status);

  CREATE TABLE IF NOT EXISTS collection_history (
    id TEXT PRIMARY KEY,
    assignment_id TEXT UNIQUE NOT NULL REFERENCES collection_assignments(id) ON DELETE CASCADE,
    bin_id TEXT NOT NULL REFERENCES bins(bin_id) ON DELETE CASCADE,
    worker_id TEXT NOT NULL REFERENCES users(id) ON DELETE RESTRICT,
    before_photo_url TEXT NOT NULL,
    after_photo_url TEXT NOT NULL,
    capacity_before INTEGER NOT NULL,
    actual_remaining_capacity INTEGER NOT NULL CHECK(actual_remaining_capacity >= 0 AND actual_remaining_capacity <= 100),
    remarks TEXT,
    started_at INTEGER,
    completed_at INTEGER NOT NULL,
    created_at INTEGER NOT NULL
  );

  CREATE TABLE IF NOT EXISTS collection_locations (
    id TEXT PRIMARY KEY,
    name TEXT NOT NULL,
    zone TEXT NOT NULL,
    latitude REAL NOT NULL,
    longitude REAL NOT NULL,
    bin_count INTEGER NOT NULL DEFAULT 1,
    active INTEGER NOT NULL DEFAULT 1,
    created_at INTEGER NOT NULL
  );

  CREATE TABLE IF NOT EXISTS waste_complaints (
    id TEXT PRIMARY KEY,
    citizen_id TEXT NOT NULL REFERENCES users(id) ON DELETE CASCADE,
    citizen_name TEXT NOT NULL,
    citizen_phone TEXT NOT NULL,
    title TEXT NOT NULL,
    waste_category TEXT NOT NULL,
    description TEXT NOT NULL,
    location_text TEXT NOT NULL,
    latitude REAL,
    longitude REAL,
    gps_accuracy_meters REAL,
    zone TEXT NOT NULL,
    priority TEXT NOT NULL DEFAULT 'Medium' CHECK(priority IN ('Critical', 'High', 'Medium', 'Low')),
    photo_data_url TEXT,
    photo_metadata_json TEXT,
    status TEXT NOT NULL CHECK(status IN ('Submitted', 'Assigned', 'Accepted', 'In Progress', 'Completed', 'Rejected', 'Cancelled', 'Reported Issue')),
    assigned_collector_id TEXT REFERENCES users(id) ON DELETE SET NULL,
    assigned_collector_name TEXT,
    assigned_collector_phone TEXT,
    before_photo_url TEXT,
    completion_photo_url TEXT,
    completion_notes TEXT,
    rejected_reason TEXT,
    created_at INTEGER NOT NULL,
    updated_at INTEGER NOT NULL,
    accepted_at INTEGER,
    started_at INTEGER,
    completed_at INTEGER
  );

  CREATE TABLE IF NOT EXISTS complaint_status_history (
    id TEXT PRIMARY KEY,
    complaint_id TEXT NOT NULL REFERENCES waste_complaints(id) ON DELETE CASCADE,
    previous_status TEXT,
    new_status TEXT NOT NULL,
    changed_by_user_id TEXT REFERENCES users(id) ON DELETE SET NULL,
    changed_by_name TEXT,
    changed_by_role TEXT NOT NULL,
    notes TEXT,
    photo_url TEXT,
    created_at INTEGER NOT NULL
  );

  CREATE INDEX IF NOT EXISTS idx_complaint_history_complaint_time
    ON complaint_status_history(complaint_id, created_at ASC);

  CREATE TABLE IF NOT EXISTS notifications (
    id TEXT PRIMARY KEY,
    bin_id TEXT REFERENCES bins(bin_id) ON DELETE CASCADE,
    location TEXT,
    waste_category TEXT,
    capacity_reading INTEGER,
    notification_type TEXT NOT NULL CHECK(notification_type IN (
      'ALMOST_FULL',
      'CRITICAL_FULL_BIN',
      'SENSOR_OFFLINE',
      'COLLECTION_ASSIGNED',
      'COLLECTION_COMPLETED',
      'BIN_CLEARED',
      'COMPLAINT_UPDATE',
      'NEW_COMPLAINT',
      'COMPLAINT_ASSIGNED',
      'COMPLAINT_ACCEPTED',
      'COMPLAINT_REJECTED',
      'COMPLAINT_IN_PROGRESS',
      'COMPLAINT_COMPLETED',
      'COMPLAINT_ISSUE_REPORTED',
      'COMPLAINT_CANCELLED',
      'COMPLAINT_REASSIGNED',
      'COLLECTOR_APPLICATION',
      'COLLECTOR_APPLICATION_APPROVED',
      'COLLECTOR_APPLICATION_REJECTED'
    )),
    priority TEXT NOT NULL CHECK(priority IN ('Critical', 'High', 'Warning', 'Info')),
    title TEXT NOT NULL,
    message TEXT NOT NULL,
    target_role TEXT CHECK(target_role IN ('admin', 'collector', 'citizen', 'all')),
    target_user_id TEXT REFERENCES users(id) ON DELETE CASCADE,
    related_assignment_id TEXT REFERENCES collection_assignments(id) ON DELETE SET NULL,
    complaint_id TEXT REFERENCES waste_complaints(id) ON DELETE CASCADE,
    status TEXT NOT NULL DEFAULT 'ACTIVE' CHECK(status IN ('ACTIVE', 'RESOLVED')),
    created_at INTEGER NOT NULL,
    resolved_at INTEGER
  );

  CREATE INDEX IF NOT EXISTS idx_notifications_status_time
    ON notifications(status, created_at DESC);

  CREATE TABLE IF NOT EXISTS notification_read_status (
    notification_id TEXT NOT NULL REFERENCES notifications(id) ON DELETE CASCADE,
    user_id TEXT NOT NULL REFERENCES users(id) ON DELETE CASCADE,
    read_at INTEGER NOT NULL,
    PRIMARY KEY (notification_id, user_id)
  );

  CREATE TABLE IF NOT EXISTS audit_logs (
    id TEXT PRIMARY KEY,
    actor_user_id TEXT REFERENCES users(id) ON DELETE SET NULL,
    actor_role TEXT NOT NULL,
    action TEXT NOT NULL,
    entity_type TEXT NOT NULL,
    entity_id TEXT NOT NULL,
    details TEXT NOT NULL,
    created_at INTEGER NOT NULL
  );

  CREATE INDEX IF NOT EXISTS idx_audit_logs_time
    ON audit_logs(created_at DESC);
`);

function runComplaintGpsMetadataV7Migration() {
  const alreadyMigrated = db
    .prepare("SELECT key FROM schema_migrations WHERE key = 'v7_complaint_gps_and_photo_metadata'")
    .get() as { key: string } | undefined;

  if (alreadyMigrated) return;

  const now = Date.now();
  const cols = db.prepare('PRAGMA table_info(waste_complaints)').all() as Array<{ name: string }>;
  const colNames = new Set(cols.map((c) => c.name));

  db.exec('BEGIN;');
  try {
    if (!colNames.has('gps_accuracy_meters')) {
      db.exec('ALTER TABLE waste_complaints ADD COLUMN gps_accuracy_meters REAL;');
    }
    if (!colNames.has('photo_metadata_json')) {
      db.exec('ALTER TABLE waste_complaints ADD COLUMN photo_metadata_json TEXT;');
    }
    db.prepare('INSERT INTO schema_migrations (key, applied_at) VALUES (?, ?)').run(
      'v7_complaint_gps_and_photo_metadata',
      now
    );
    db.exec('COMMIT;');
  } catch (err) {
    db.exec('ROLLBACK;');
    throw err;
  }
}

runComplaintGpsMetadataV7Migration();

export interface DbUser {
  id: string;
  phone_number: string;
  email: string | null;
  full_name: string;
  password_hash: string;
  password_salt: string;
  role: 'citizen' | 'collector' | 'admin';
  assigned_zone: string;
  is_available: number;
  is_active: number;
  approval_status: 'pending' | 'approved' | 'rejected';
  language_pref: string;
  created_at: number;
  updated_at: number;
}

export default db;
