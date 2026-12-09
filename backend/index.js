const express = require('express');
const http = require('http');
const path = require('path');
const cors = require('cors');
const bodyparser = require('body-parser');
require('dotenv').config();

const db = require('./db');
const { initializeSocket } = require('./socket/socketServer');
const {expireSupervisorAssignments} = require('./utils/supervisorPageAccess')
const {
  startAttendanceRecordInfoSocketApi,
} = require('./socket/attendanceRecordInfoSocketApi');

// Import existing route modules
const childrenRouter = require('./dashboardRoutes/Children');
const EligibilityRoute = require('./dashboardRoutes/Eligibility');
const VoluntaryWork = require('./dashboardRoutes/Voluntary');
const CollegeRoute = require('./dashboardRoutes/College');
const VocationalRoute = require('./dashboardRoutes/Vocational');
const PersonalRoute = require('./dashboardRoutes/PersonalInfo');
const WorkExperienceRoute = require('./dashboardRoutes/WorkExperience');
const OtherInfo = require('./dashboardRoutes/OtherSkills');
const GraduateRoute = require('./dashboardRoutes/Graduate');
const AllData = require('./dashboardRoutes/DataRoute');
const Attendance = require('./dashboardRoutes/Attendance');
const SalaryGradeTable = require('./payrollRoutes/SalaryGradeTable');
const Remittance = require('./payrollRoutes/Remittance');
const SendPayslip = require('./payrollRoutes/SendPayslip');
const Payroll = require('./payrollRoutes/Payroll');
const PayrollReleased = require('./payrollRoutes/PayrollReleased');
const PayrollJO = require('./payrollRoutes/PayrollJO');
const PayrollFormulas = require('./payrollRoutes/PayrollFormulas');
const PayrollExport = require('./payrollRoutes/PayrollExport');
const UploadPayroll = require('./payrollRoutes/UploadPayroll');
const EmployeeCategory = require('./dashboardRoutes/EmployeeCategory');
const dashboardAuditRoute = require('./dashboardRoutes/DashboardAuditRoute');
const AutoAttendance = require('./routes/auto-attendance');

// Import new organized routes
const authRoutes = require('./routes/auth');
const passwordRoutes = require('./routes/password');
const settingsRoutes = require('./routes/settings');
const learningRoutes = require('./routes/learning');
const userRoutes = require('./routes/users');
const credentialRoutes = require('./routes/credentials');
const pageRoutes = require('./routes/pages');
const officialtimeRoutes = require('./routes/officialtime');
const remittanceRoutes = require('./routes/remittance');
const itemRoutes = require('./routes/item');
const salaryRoutes = require('./routes/salary');
const departmentRoutes = require('./routes/department');
const leaveRoutes = require('./routes/leave');
const holidayRoutes = require('./routes/holiday');
const philhealthRoutes = require('./routes/philhealth');
const profileRoutes = require('./routes/profile');
const announcementsRoutes = require('./routes/announcements');
const suspensionsRoutes = require('./routes/suspensions');
const auditRoutes = require('./routes/audit');
const adminActionTrailRoutes = require('./routes/adminActionTrail');
const onlineUsersRoutes = require('./routes/onlineUsers');
const tasksRoutes = require('./routes/tasks');
const dashboardRoutes = require('./routes/dashboard');
const notesRoutes = require('./routes/notes');
const eventsRoutes = require('./routes/events');
const notificationsRoutes = require('./routes/notifications');
const reportsRoutes = require('./routes/reports');
const settingsExtendedRoutes = require('./routes/settings-extended');
const directMessagesRoutes = require('./routes/direct-messages');
const confidentialPasswordRoutes = require('./routes/confidential-password');
const commutationRoute = require('./routes/commutation');
const pdsTemplatesRoutes = require('./routes/pds-templates');
const file201Routes = require('./routes/file201');
const workingHoursRoutes = require('./routes/workingHoursRoutes');
const serviceCreditRoutes = require('./routes/serviceCredit');
const ctoRoutes = require('./routes/ctoRoutes');
const earningsRoutes = require('./routes/earningsRoutes');
const deductionsRoutes = require('./routes/deductions');
const leaveSalaryShortfallRoutes = require('./routes/leaveSalaryShortfallRoutes');
const leaveBorrowRoutes = require('./routes/leaveBorrowRoutes');
const attendanceResultRoutes = require('./routes/attendanceResultRoutes');
const abstractManualEntriesRoutes = require('./routes/abstractManualEntriesRoutes');
const supervisorRoutes = require('./routes/supervisor');
const attendanceComputationViewStateRoutes = require('./routes/attendanceComputationViewState');



const app = express();

// CORS configuration - MUST be before body parsing middleware
// Allow localhost, any 192.168.* (LAN), and specific public origins so other devices can load data
const allowedOrigins = [
  'http://localhost:5137',
  'http://192.168.50.36:5137',
  'http://192.168.50.45:5137',
  'http://136.239.248.42:5137',
  'http://192.168.50.97:5137',
  'http://192.168.50.86:5173',
  'http://192.168.50.62:5173',
  'http://192.168.50.63:5137',
];

function isOriginAllowed(origin) {
  if (!origin) return true;
  if (allowedOrigins.indexOf(origin) !== -1) return true;
  // Allow any device on LAN (192.168.x.x) and localhost with any port
  try {
    const u = new URL(origin);
    if (u.hostname === 'localhost' || u.hostname === '127.0.0.1') return true;
    if (u.hostname.startsWith('192.168.')) return true;
  } catch (_) {}
  return false;
}

app.use(
  cors({
    origin: function (origin, callback) {
      if (isOriginAllowed(origin)) {
        callback(null, true);
      } else {
        callback(new Error('Not allowed by CORS'));
      }
    },
    credentials: true,
    methods: ['GET', 'POST', 'PUT', 'DELETE', 'PATCH', 'OPTIONS'],
    // X-Audit-Source: the page a panel was opened from (written into audit entries)
    allowedHeaders: ['Content-Type', 'Authorization', 'X-Requested-With', 'X-Audit-Source'],
    exposedHeaders: [
      'Content-Type',
      'Authorization',
      'Content-Disposition',
      'X-Appendix33-Template',
      'X-Appendix33-Template-Id',
      'X-Appendix33-Employees',
      'X-Appendix33-Skipped-No-Budget',
    ],
  }),
);

// Body parsing middleware - AFTER CORS
// Increase payload size limit to handle bulk operations (default is 100kb)
app.use(express.json({ limit: '50mb' }));
app.use(bodyparser.json({ limit: '50mb' }));
app.use(express.urlencoded({ extended: true, limit: '50mb' }));

// Audit trail: every data-changing or refused request is logged (unless its route already
// wrote a detailed entry), and every entry records the caller's IP address and device.
app.use(
  require('./utils/auditRequestContext').createAuditTrailMiddleware(
    require('./middleware/auth').logAudit,
  ),
);

// Mobile app access switches: checked before any route handles a mobile request.
const mobileAccess = require('./services/mobileAccess').createMobileAccess();
mobileAccess.ensure().catch(error => console.error('Mobile access setup:', error.code || error.message));
app.use(require('./middleware/mobileAccessGate').createMobileAccessGate({ access: mobileAccess }));
app.use('/', require('./routes/mobileAccess').createMobileAccessRouter({
  ...require('./middleware/auth'),
  access: mobileAccess,
}));

// Static file serving
app.use('/uploads', express.static('uploads'));

// Ensure audit log table exists
const ensureAuditLogTableSQL = `
  CREATE TABLE IF NOT EXISTS audit_log (
    id INT AUTO_INCREMENT PRIMARY KEY,
    employeeNumber VARCHAR(64) NULL,
    action VARCHAR(512) NOT NULL,
    table_name VARCHAR(128) NULL,
    record_id INT NULL,
    targetEmployeeNumber VARCHAR(64) NULL,
    details_json LONGTEXT NULL,
    timestamp DATETIME NOT NULL DEFAULT CURRENT_TIMESTAMP
  ) ENGINE=InnoDB DEFAULT CHARSET=utf8mb4;
`;

db.query(ensureAuditLogTableSQL, (err) => {
  if (err) {
    console.error('Failed to ensure audit_log table exists:', err);
  } else {
    console.log('Audit log table ready');
  }
});

// Admin Action Trail — superadmin / administrator / admin actors only
const ensureAdminActionTrailTableSQL = `
  CREATE TABLE IF NOT EXISTS admin_action_trail (
    id INT AUTO_INCREMENT PRIMARY KEY,
    employeeNumber VARCHAR(64) NULL,
    actor_role VARCHAR(64) NULL,
    action VARCHAR(512) NOT NULL,
    table_name VARCHAR(128) NULL,
    record_id INT NULL,
    targetEmployeeNumber VARCHAR(64) NULL,
    details_json LONGTEXT NULL,
    timestamp DATETIME NOT NULL DEFAULT CURRENT_TIMESTAMP,
    KEY idx_admin_action_trail_timestamp (timestamp),
    KEY idx_admin_action_trail_employee (employeeNumber),
    KEY idx_admin_action_trail_actor_role (actor_role)
  ) ENGINE=InnoDB DEFAULT CHARSET=utf8mb4;
`;

db.query(ensureAdminActionTrailTableSQL, (err) => {
  if (err) {
    console.error('Failed to ensure admin_action_trail table exists:', err);
  } else {
    console.log('Admin action trail table ready');
  }
});

db.query(
  `INSERT INTO pages (page_name, page_description, page_url, page_group, component_identifier)
   SELECT
     'Admin Action Trail',
     'Trail of superadmin and administrator actions across the system',
     '/admin-action-trail',
     'superadmin,technical',
     'admin-action-trail'
   WHERE NOT EXISTS (
     SELECT 1 FROM pages WHERE component_identifier = 'admin-action-trail'
   )`,
  (seedErr) => {
    if (seedErr && seedErr.code !== 'ER_NO_SUCH_TABLE') {
      console.error('admin-action-trail page seed:', seedErr.message);
    }
  },
);

// Online Users page (live list of signed-in users, their devices and IPs)
db.query(
  `INSERT INTO pages (page_name, page_description, page_url, page_group, component_identifier)
   SELECT
     'Online Users',
     'Users currently signed in, how many, and where the system is open',
     '/online-users',
     'superadmin,technical',
     'online-users'
   WHERE NOT EXISTS (
     SELECT 1 FROM pages WHERE component_identifier = 'online-users'
   )`,
  (seedErr) => {
    if (seedErr && seedErr.code !== 'ER_NO_SUCH_TABLE') {
      console.error('online-users page seed:', seedErr.message);
    }
  },
);

// Dedicated earnings / payroll-audit trail (used by earningsRoutes, leave half-day, salary shortfall mirror)
const ensureEarningsAuditLogTableSQL = `
  CREATE TABLE IF NOT EXISTS earnings_audit_log (
    id INT AUTO_INCREMENT PRIMARY KEY,
    earning_type VARCHAR(64) NOT NULL,
    earning_id VARCHAR(64) NULL COMMENT 'Usually leave/sc/cto row id; may be employeeNumber for UI-only rows',
    action VARCHAR(512) NOT NULL,
    old_status VARCHAR(64) NULL,
    new_status VARCHAR(64) NULL,
    actor VARCHAR(64) NULL,
    notes TEXT NULL,
    payload LONGTEXT NULL,
    created_at DATETIME NOT NULL DEFAULT CURRENT_TIMESTAMP,
    KEY idx_earnings_audit_type_id (earning_type, earning_id),
    KEY idx_earnings_audit_created (created_at)
  ) ENGINE=InnoDB DEFAULT CHARSET=utf8mb4;
`;
db.query(ensureEarningsAuditLogTableSQL, (err) => {
  if (err) {
    console.error('Failed to ensure earnings_audit_log table exists:', err.message);
  } else {
    console.log('earnings_audit_log table ready');
  }
});

db.query(
  `ALTER TABLE earnings_audit_log
   MODIFY COLUMN earning_id VARCHAR(64) NULL
   COMMENT 'Usually leave/sc/cto row id; may be employeeNumber for UI-only rows'`,
  (alterErr) => {
    if (alterErr && alterErr.code !== 'ER_NO_SUCH_TABLE') {
      console.error('earnings_audit_log earning_id VARCHAR migration:', alterErr.message);
    }
  },
);

// Legacy phpMyAdmin / old installs used VARCHAR(10) earning_type → truncated "attendance", "half_day_p", etc.
db.query(
  `ALTER TABLE earnings_audit_log
   MODIFY COLUMN earning_type VARCHAR(64) NOT NULL`,
  (alterErr) => {
    if (alterErr && alterErr.code !== 'ER_NO_SUCH_TABLE') {
      console.error('earnings_audit_log earning_type width migration:', alterErr.message);
    }
  },
);
db.query(
  `ALTER TABLE earnings_audit_log
   MODIFY COLUMN action VARCHAR(512) NOT NULL`,
  (alterErr) => {
    if (alterErr && alterErr.code !== 'ER_NO_SUCH_TABLE') {
      console.error('earnings_audit_log action width migration:', alterErr.message);
    }
  },
);

db.query('ALTER TABLE audit_log ADD COLUMN details_json LONGTEXT NULL', (err) => {
  if (err && err.code !== 'ER_DUP_FIELDNAME') {
    console.error('Audit log migration details_json:', err.message);
  }
});

// About page fact cards ("Maintained by", "Data protection") are editable per organization
[
  'ALTER TABLE about_us ADD COLUMN maintained_by VARCHAR(255) NULL',
  'ALTER TABLE about_us ADD COLUMN data_protection VARCHAR(255) NULL',
  'ALTER TABLE about_us ADD COLUMN sections LONGTEXT NULL',
].forEach((sql) => {
  db.query(sql, (err) => {
    if (err && err.code !== 'ER_DUP_FIELDNAME' && err.code !== 'ER_NO_SUCH_TABLE') {
      console.error('about_us facts migration:', err.message);
    }
  });
});

// Attendance Summary edits require a remark (see migrations/add_overall_edit_remarks.sql)
[
  'ALTER TABLE overall_attendance_record ADD COLUMN edit_remarks TEXT NULL',
  'ALTER TABLE overall_attendance_record ADD COLUMN edited_by VARCHAR(64) NULL',
  'ALTER TABLE overall_attendance_record ADD COLUMN edited_at DATETIME NULL',
].forEach((sql) => {
  db.query(sql, (err) => {
    if (err && err.code !== 'ER_DUP_FIELDNAME') {
      console.error('Overall attendance edit remarks migration:', err.message);
    }
  });
});

// Ensure auth_sessions table exists (same columns as utils/sessions.js writes;
// session_token holds the SHA-256 hex of the JWT, never the JWT itself)
const ensureAuthSessionsTableSQL = `
  CREATE TABLE IF NOT EXISTS auth_sessions (
    id INT(11) NOT NULL AUTO_INCREMENT,
    session_token VARCHAR(255) NOT NULL COMMENT 'SHA-256 hex of the session JWT',
    employee_number VARCHAR(64) NOT NULL COMMENT 'Employee number of the user',
    ip_address VARCHAR(45) NULL DEFAULT NULL COMMENT 'IP address from which the user logged in',
    user_agent TEXT NULL DEFAULT NULL COMMENT 'User agent/browser information',
    created_at DATETIME NOT NULL DEFAULT CURRENT_TIMESTAMP COMMENT 'When the user logged in',
    expires_at DATETIME NULL DEFAULT NULL COMMENT 'When the JWT expires',
    last_activity DATETIME NULL DEFAULT NULL COMMENT 'Last login/logout activity',
    is_active TINYINT(1) NOT NULL DEFAULT 1 COMMENT '1 = usable, 0 = logged out / revoked',
    PRIMARY KEY (id),
    INDEX idx_employee_number (employee_number),
    INDEX idx_is_active (is_active)
  ) ENGINE=InnoDB DEFAULT CHARSET=utf8mb4 COMMENT='Stores user authentication sessions';
`;

db.query(ensureAuthSessionsTableSQL, (err) => {
  if (err) {
    console.error('Failed to ensure auth_sessions table exists:', err);
    return;
  }
  // Every API call looks a session up by its token hash
  db.query('CREATE INDEX idx_session_token ON auth_sessions (session_token(64))', (idxErr) => {
    if (idxErr && idxErr.code !== 'ER_DUP_KEYNAME') {
      console.error('auth_sessions token index:', idxErr.message);
    }
  });
});

// Transaction history messages were varchar(255): MySQL silently cut longer ones
// (balance lines, voided-entry lists). TEXT keeps the whole message.
db.query("SHOW COLUMNS FROM transaction_table LIKE 'message'", (err, cols) => {
  if (err || !cols?.length || !/^varchar/i.test(String(cols[0].Type))) return;
  db.query('ALTER TABLE transaction_table MODIFY COLUMN message TEXT NOT NULL', (alterErr) => {
    if (alterErr) console.error('transaction_table.message widen:', alterErr.message);
    else console.log('transaction_table.message widened to TEXT');
  });
});

// Salary deductions are voided, never deleted: who, when and why stay on the row
[
  'ALTER TABLE leave_salary_shortfall ADD COLUMN voided_at DATETIME NULL DEFAULT NULL',
  'ALTER TABLE leave_salary_shortfall ADD COLUMN voided_by VARCHAR(64) NULL DEFAULT NULL',
  'ALTER TABLE leave_salary_shortfall ADD COLUMN void_reason TEXT NULL',
].forEach((sql) => {
  db.query(sql, (err) => {
    if (err && err.code !== 'ER_DUP_FIELDNAME') console.error('Salary deduction void migration:', err.message);
  });
});

// Net Amount Due is saved with each processed and released payroll record
['payroll_processed', 'payroll_released'].forEach((table) => {
  db.query(`ALTER TABLE ${table} ADD COLUMN netAmountDue DECIMAL(15,2) NULL AFTER netSalary`, (err) => {
    if (err && err.code !== 'ER_DUP_FIELDNAME') console.error(`${table} netAmountDue migration:`, err.message);
  });
});

// Appendix 33 deduction columns that had no place to be entered: GSIS Others,
// Pag-IBIG Calamity Loan, Pag-IBIG Others and MTSLA Salary Loan. Same type as gfal.
const APPENDIX33_EXTRA_DEDUCTIONS = ['gsisOthers', 'pagibigCalLoan', 'pagibigOthers', 'mtslaSalaryLoan'];
let extraDeductionColumnsPending = APPENDIX33_EXTRA_DEDUCTIONS.length * 3;
['remittance_table', 'payroll_processed', 'payroll_released'].forEach((table) => {
  APPENDIX33_EXTRA_DEDUCTIONS.forEach((column) => {
    db.query(`ALTER TABLE ${table} ADD COLUMN ${column} DECIMAL(10,2) NOT NULL DEFAULT 0.00`, (err) => {
      if (err && err.code !== 'ER_DUP_FIELDNAME') console.error(`${table}.${column} migration:`, err.message);
      // Totals pick the new columns up only after every column exists.
      if (--extraDeductionColumnsPending > 0) return;
      const addToTotal = (formulaKey, term, marker) => {
        db.query(
          `UPDATE payroll_formulas
              SET formula_expression = CONCAT(formula_expression, ?)
            WHERE formula_key = ? AND formula_expression NOT LIKE ?`,
          [term, formulaKey, `%${marker}%`],
          (fErr) => {
            if (fErr) console.error(`payroll_formulas.${formulaKey} migration:`, fErr.message);
          },
        );
      };
      addToTotal('totalGsisDeds', ' + (parseFloat(item.gsisOthers) || 0)', 'gsisOthers');
      addToTotal('totalPagibigDeds', ' + (parseFloat(item.pagibigCalLoan) || 0) + (parseFloat(item.pagibigOthers) || 0)', 'pagibigCalLoan');
      addToTotal('totalOtherDeds', ' + (parseFloat(item.mtslaSalaryLoan) || 0)', 'mtslaSalaryLoan');
    });
  });
});

// Failed-password lockout (kept in the database so a restart does not reset it)
[
  'ALTER TABLE users ADD COLUMN failed_login_count INT NOT NULL DEFAULT 0',
  'ALTER TABLE users ADD COLUMN locked_until DATETIME NULL DEFAULT NULL',
  // When the latest wrong password happened, so old failures expire instead of lingering
  'ALTER TABLE users ADD COLUMN last_failed_login_at DATETIME NULL DEFAULT NULL',
].forEach((sql) => {
  db.query(sql, (err) => {
    if (err && err.code !== 'ER_DUP_FIELDNAME') {
      console.error('Login lockout migration:', err.message);
    }
  });
});

// Ensure holiday table exists (create if missing, then add optional columns)
const ensureHolidayTableSQL = `
  CREATE TABLE IF NOT EXISTS holiday (
    id INT AUTO_INCREMENT PRIMARY KEY,
    description VARCHAR(512) NULL,
    date DATE NULL,
    status VARCHAR(64) NULL DEFAULT 'Active',
    title VARCHAR(255) NULL,
    about TEXT NULL,
    date_start DATE NULL,
    date_end DATE NULL,
    image VARCHAR(500) NULL
  ) ENGINE=InnoDB DEFAULT CHARSET=utf8mb4;
`;
db.query(ensureHolidayTableSQL, (err) => {
  if (err) {
    console.error('Failed to ensure holiday table exists:', err.message);
  } else {
    db.query('ALTER TABLE holiday ADD COLUMN title VARCHAR(255) NULL', (e) => {
      if (e && e.code !== 'ER_DUP_FIELDNAME')
        console.error('Holiday migration title:', e.message);
    });
    db.query('ALTER TABLE holiday ADD COLUMN about TEXT NULL', (e) => {
      if (e && e.code !== 'ER_DUP_FIELDNAME')
        console.error('Holiday migration about:', e.message);
    });
    db.query('ALTER TABLE holiday ADD COLUMN date_start DATE NULL', (e) => {
      if (e && e.code !== 'ER_DUP_FIELDNAME')
        console.error('Holiday migration date_start:', e.message);
    });
    db.query('ALTER TABLE holiday ADD COLUMN date_end DATE NULL', (e) => {
      if (e && e.code !== 'ER_DUP_FIELDNAME')
        console.error('Holiday migration date_end:', e.message);
    });
    db.query('ALTER TABLE holiday ADD COLUMN image VARCHAR(500) NULL', (e) => {
      if (e && e.code !== 'ER_DUP_FIELDNAME')
        console.error('Holiday migration image:', e.message);
    });
    db.query('ALTER TABLE holiday ADD COLUMN branch TINYINT NULL DEFAULT NULL', (e) => {
      if (e && e.code !== 'ER_DUP_FIELDNAME')
        console.error('Holiday migration branch:', e.message);
    });
    // Compressed-week adjustment: comma list of attendance modules
    // (NON_TEACHING, DESIGNATED_40HRS, FACULTY_30HRS). Empty = off.
    db.query('ALTER TABLE holiday ADD COLUMN cws_scope VARCHAR(100) NULL DEFAULT NULL', (e) => {
      if (e && e.code !== 'ER_DUP_FIELDNAME')
        console.error('Holiday migration cws_scope:', e.message);
    });
    // Partial-day holiday (e.g. "holiday from 1:00 PM"), same shape as suspensions.
    db.query("ALTER TABLE holiday ADD COLUMN holiday_type VARCHAR(32) NOT NULL DEFAULT 'whole_day'", (e) => {
      if (e && e.code !== 'ER_DUP_FIELDNAME')
        console.error('Holiday migration holiday_type:', e.message);
    });
    db.query('ALTER TABLE holiday ADD COLUMN effective_time TIME NULL', (e) => {
      if (e && e.code !== 'ER_DUP_FIELDNAME')
        console.error('Holiday migration effective_time:', e.message);
    });
  }
});

// Announcements: Date Range for carousel visibility
[
  'ALTER TABLE announcements ADD COLUMN date_start DATE NULL',
  'ALTER TABLE announcements ADD COLUMN date_end DATE NULL',
  'ALTER TABLE announcements ADD COLUMN hr_only TINYINT(1) NOT NULL DEFAULT 0',
  'ALTER TABLE announcements ADD COLUMN is_flexi TINYINT(1) NOT NULL DEFAULT 0',
  'ALTER TABLE announcements ADD COLUMN flexi_hours DECIMAL(5,2) NULL',
  'ALTER TABLE announcements ADD COLUMN flexi_custom_time TIME NULL',
].forEach((sql) => {
  db.query(sql, (err) => {
    if (err && err.code !== 'ER_DUP_FIELDNAME')
      console.error('Announcements migration:', err.message);
  });
});

// Ensure suspensions table exists (for suspension creation visible on HomeAdmin carousel)
const ensureSuspensionsTableSQL = `
  CREATE TABLE IF NOT EXISTS suspensions (
    id INT AUTO_INCREMENT PRIMARY KEY,
    title VARCHAR(512) NULL,
    about TEXT NULL,
    date DATE NULL,
    date_start DATE NULL,
    date_end DATE NULL,
    reason VARCHAR(512) NULL,
    image VARCHAR(500) NULL
  ) ENGINE=InnoDB DEFAULT CHARSET=utf8mb4;
`;
db.query(ensureSuspensionsTableSQL, (err) => {
  if (err)
    console.error('Failed to ensure suspensions table exists:', err.message);
  else console.log('Suspensions table ready');
});

// Suspension scope / type columns (Announcement → DTR / attendance modules)
[
  "ALTER TABLE suspensions ADD COLUMN personnel_scope VARCHAR(32) NOT NULL DEFAULT 'all'",
  "ALTER TABLE suspensions ADD COLUMN suspension_type VARCHAR(32) NOT NULL DEFAULT 'whole_day'",
  'ALTER TABLE suspensions ADD COLUMN effective_time TIME NULL',
  'ALTER TABLE suspensions ADD COLUMN branch TINYINT NULL DEFAULT NULL',
  // Compressed-week adjustment (same meaning as holiday.cws_scope)
  'ALTER TABLE suspensions ADD COLUMN cws_scope VARCHAR(100) NULL DEFAULT NULL',
].forEach((sql) => {
  db.query(sql, (err) => {
    if (err && err.code !== 'ER_DUP_FIELDNAME')
      console.error('Suspensions migration:', err.message);
  });
});

// One-day Official Time overrides (Attendance Modification → "Sched. override")
db.query(
  `CREATE TABLE IF NOT EXISTS official_time_date_override (
    id INT AUTO_INCREMENT PRIMARY KEY,
    employeeID VARCHAR(50) NOT NULL,
    override_date DATE NOT NULL,
    officialTimeIN VARCHAR(20) NOT NULL,
    officialTimeOUT VARCHAR(20) NOT NULL,
    officialBreaktimeIN VARCHAR(20) NULL,
    officialBreaktimeOUT VARCHAR(20) NULL,
    reason VARCHAR(255) NULL,
    created_by VARCHAR(100) NULL,
    created_at TIMESTAMP NOT NULL DEFAULT CURRENT_TIMESTAMP,
    UNIQUE KEY uq_ot_override_emp_date (employeeID, override_date)
  ) ENGINE=InnoDB DEFAULT CHARSET=utf8mb4`,
  (err) => {
    if (err)
      console.error('Failed to ensure official_time_date_override table:', err.message);
  },
);

// Ensure contact messages table exists (threaded replies)
const ensureContactMessagesTableSQL = `
  CREATE TABLE IF NOT EXISTS contact_us_messages (
    id INT AUTO_INCREMENT PRIMARY KEY,
    contact_id INT NOT NULL,
    sender_role VARCHAR(32) NULL,
    sender_employee_number VARCHAR(64) NULL,
    sender_name VARCHAR(255) NULL,
    sender_email VARCHAR(255) NULL,
    message TEXT NOT NULL,
    attachment VARCHAR(512) NULL,
    created_at DATETIME NOT NULL DEFAULT CURRENT_TIMESTAMP,
    INDEX idx_contact_id (contact_id),
    INDEX idx_created_at (created_at)
  ) ENGINE=InnoDB DEFAULT CHARSET=utf8mb4 COMMENT='Stores threaded replies for contact_us';
`;

db.query(ensureContactMessagesTableSQL, (err) => {
  if (err)
    console.error('Failed to ensure contact_us_messages table exists:', err.message);
  else console.log('Contact messages table ready');
});

// Ensure contact_us_messages has attachment column
db.query('ALTER TABLE contact_us_messages ADD COLUMN attachment VARCHAR(512) NULL', (err) => {
  if (err && err.code !== 'ER_DUP_FIELDNAME') {
    console.error('Contact messages attachment migration:', err.message);
  }
});

// Ensure feedbacks table exists
const ensureFeedbacksTableSQL = `
  CREATE TABLE IF NOT EXISTS feedbacks (
    id INT AUTO_INCREMENT PRIMARY KEY,
    contact_id INT NOT NULL,
    sender_role VARCHAR(32) NULL,
    sender_employee_number VARCHAR(64) NULL,
    sender_name VARCHAR(255) NULL,
    sender_email VARCHAR(255) NULL,
    message TEXT NOT NULL,
    attachment VARCHAR(512) NULL,
    rating TINYINT NULL,
    created_at DATETIME NOT NULL DEFAULT CURRENT_TIMESTAMP,
    INDEX idx_contact_id (contact_id),
    INDEX idx_created_at (created_at)
  ) ENGINE=InnoDB DEFAULT CHARSET=utf8mb4 COMMENT='Stores feedback threads for resolved contact tickets';
`;

db.query(ensureFeedbacksTableSQL, (err) => {
  if (err)
    console.error('Failed to ensure feedbacks table exists:', err.message);
  else console.log('Feedbacks table ready');
});

// Ensure feedbacks has rating column
db.query('ALTER TABLE feedbacks ADD COLUMN rating TINYINT NULL', (err) => {
  if (err && err.code !== 'ER_DUP_FIELDNAME') {
    console.error('Feedbacks rating migration:', err.message);
  }
});

// Ensure contact_us status enum includes on_process
const ensureContactStatusEnumSQL = `
  ALTER TABLE contact_us
  MODIFY COLUMN status ENUM('new','on_process','read','replied','resolved')
  NOT NULL DEFAULT 'new'
  COMMENT 'Status of the contact message';
`;
db.query(ensureContactStatusEnumSQL, (err) => {
  if (err && err.code !== 'ER_BAD_FIELD_ERROR') {
    console.error('Contact status enum migration:', err.message);
  }
});

// Track which admin is handling each support ticket
[
  'ALTER TABLE contact_us ADD COLUMN handled_by_name VARCHAR(255) NULL',
  'ALTER TABLE contact_us ADD COLUMN handled_by_employee_number VARCHAR(64) NULL',
  // Set when a ticket is forwarded; cleared when the receiving admin first opens it
  'ALTER TABLE contact_us ADD COLUMN forward_ack_pending TINYINT(1) NOT NULL DEFAULT 0',
  // Who last forwarded the ticket (kept after the receiving admin opens it)
  'ALTER TABLE contact_us ADD COLUMN forwarded_by_name VARCHAR(255) NULL',
  'ALTER TABLE contact_us ADD COLUMN forwarded_by_employee_number VARCHAR(64) NULL',
].forEach((sql) => {
  db.query(sql, (err) => {
    if (err && err.code !== 'ER_DUP_FIELDNAME') {
      console.error('Contact handled_by migration:', err.message);
    }
  });
});

// Ensure working hours rate settings exist (only editable source rates are stored)
const ensureWorkingHoursRatesTableSQL = `
  CREATE TABLE IF NOT EXISTS working_hours_rates (
    id INT AUTO_INCREMENT PRIMARY KEY,
    rate_key VARCHAR(20) NOT NULL,
    rate_value VARCHAR(20) NOT NULL,
    created_at TIMESTAMP DEFAULT CURRENT_TIMESTAMP,
    updated_at TIMESTAMP DEFAULT CURRENT_TIMESTAMP ON UPDATE CURRENT_TIMESTAMP,
    UNIQUE KEY unique_rate_key (rate_key)
  ) ENGINE=InnoDB DEFAULT CHARSET=utf8mb4;
`;

db.query(ensureWorkingHoursRatesTableSQL, (err) => {
  if (err) {
    console.error('Failed to ensure working_hours_rates table exists:', err.message);
  } else {
    console.log('working_hours_rates table ready');

    db.query(
      `INSERT INTO working_hours_rates (rate_key, rate_value)
       VALUES ('hour', '0.125'), ('minute', '0.002')
       ON DUPLICATE KEY UPDATE rate_value = VALUES(rate_value)`,
      (seedErr) => {
        if (seedErr) {
          console.error('working_hours_rates seed migration:', seedErr.message);
        }
      },
    );
  }
});

// Borrowed leave credits (services/leaveBorrowService.js). Created in order: later tables reference leave_borrow.
// Same definitions as migrations/create_leave_borrow.sql.
[
  `CREATE TABLE IF NOT EXISTS leave_borrow_config (
    leave_code VARCHAR(16) NOT NULL PRIMARY KEY,
    max_hours DECIMAL(10,3) NOT NULL DEFAULT 0,
    is_active TINYINT(1) NOT NULL DEFAULT 0,
    updated_by VARCHAR(100) NULL,
    updated_at TIMESTAMP NOT NULL DEFAULT CURRENT_TIMESTAMP ON UPDATE CURRENT_TIMESTAMP
  ) ENGINE=InnoDB DEFAULT CHARSET=utf8mb4`,
  `INSERT IGNORE INTO leave_borrow_config (leave_code, max_hours, is_active) VALUES ('VL', 0, 0), ('SL', 0, 0), ('SC', 0, 0), ('CTO', 0, 0)`,
  `CREATE TABLE IF NOT EXISTS leave_borrow (
    id INT AUTO_INCREMENT PRIMARY KEY,
    employee_number VARCHAR(64) NOT NULL,
    leave_code VARCHAR(16) NOT NULL,
    borrowed_hours DECIMAL(14,6) NOT NULL,
    repaid_hours DECIMAL(14,6) NOT NULL DEFAULT 0,
    converted_hours DECIMAL(14,6) NOT NULL DEFAULT 0,
    status VARCHAR(12) NOT NULL DEFAULT 'OPEN',
    open_flag TINYINT NULL DEFAULT 1,
    entry_kind VARCHAR(16) NOT NULL DEFAULT 'ABSENCE',
    period_year INT NOT NULL,
    period_month INT NOT NULL,
    reference_date DATE NULL,
    source_key VARCHAR(160) NULL,
    cap_hours DECIMAL(10,3) NULL,
    remarks VARCHAR(500) NULL,
    created_by VARCHAR(100) NOT NULL,
    created_at TIMESTAMP NOT NULL DEFAULT CURRENT_TIMESTAMP,
    settled_at TIMESTAMP NULL DEFAULT NULL,
    voided_at TIMESTAMP NULL DEFAULT NULL,
    voided_by VARCHAR(100) NULL,
    void_reason VARCHAR(500) NULL,
    UNIQUE KEY uq_lb_one_open (employee_number, leave_code, open_flag),
    KEY idx_lb_employee (employee_number, leave_code),
    KEY idx_lb_status (status)
  ) ENGINE=InnoDB DEFAULT CHARSET=utf8mb4`,
  `CREATE TABLE IF NOT EXISTS leave_borrow_repayment (
    id INT AUTO_INCREMENT PRIMARY KEY,
    borrow_id INT NOT NULL,
    earning_source VARCHAR(8) NOT NULL,
    earning_id INT NOT NULL,
    hours DECIMAL(14,6) NOT NULL,
    created_by VARCHAR(100) NOT NULL,
    created_at TIMESTAMP NOT NULL DEFAULT CURRENT_TIMESTAMP,
    voided_at TIMESTAMP NULL DEFAULT NULL,
    void_reason VARCHAR(500) NULL,
    KEY idx_lbr_borrow (borrow_id),
    KEY idx_lbr_earning (earning_source, earning_id),
    CONSTRAINT fk_lbr_borrow FOREIGN KEY (borrow_id) REFERENCES leave_borrow (id) ON DELETE RESTRICT
  ) ENGINE=InnoDB DEFAULT CHARSET=utf8mb4`,
  `CREATE TABLE IF NOT EXISTS leave_borrow_conversion (
    id INT AUTO_INCREMENT PRIMARY KEY,
    borrow_id INT NOT NULL,
    hours DECIMAL(14,6) NOT NULL,
    reason VARCHAR(500) NOT NULL,
    period_year INT NOT NULL,
    period_month INT NOT NULL,
    shortfall_id INT NULL,
    source_key VARCHAR(160) NULL,
    created_by VARCHAR(100) NOT NULL,
    created_at TIMESTAMP NOT NULL DEFAULT CURRENT_TIMESTAMP,
    voided_at TIMESTAMP NULL DEFAULT NULL,
    void_reason VARCHAR(500) NULL,
    KEY idx_lbc_borrow (borrow_id),
    CONSTRAINT fk_lbc_borrow FOREIGN KEY (borrow_id) REFERENCES leave_borrow (id) ON DELETE RESTRICT
  ) ENGINE=InnoDB DEFAULT CHARSET=utf8mb4`,
].reduce(
  (chain, sql) =>
    chain.then(
      () =>
        new Promise((resolve) => {
          db.query(sql, (err) => {
            if (err) console.error('leave_borrow tables ensure:', err.message);
            resolve();
          });
        }),
    ),
  Promise.resolve(),
);

// existing routes
app.use('/ChildrenRoute', childrenRouter);
app.use('/VoluntaryRoute', VoluntaryWork);
app.use('/eligibilityRoute', EligibilityRoute);
app.use('/college', CollegeRoute);
app.use('/GraduateRoute', GraduateRoute);
app.use('/vocational', VocationalRoute);
app.use('/personalinfo', PersonalRoute);
app.use('/WorkExperienceRoute', WorkExperienceRoute);
app.use('/OtherInfo', OtherInfo);
app.use('/allData', AllData);
app.use('/attendance', Attendance);
app.use('/SalaryGradeTable', SalaryGradeTable);
app.use('/Remittance', Remittance);
app.use('/leaveRoute', leaveRoutes);
app.use('/SendPayslipRoute', SendPayslip);
app.use('/PayrollRoute', Payroll);
app.use('/PayrollReleasedRoute', PayrollReleased);
app.use('/PayrollExportRoute', PayrollExport);
app.use('/PayrollJORoutes', PayrollJO);
app.use('/EmploymentCategoryRoutes', EmployeeCategory);
app.use('/dashboard-audit', dashboardAuditRoute);
app.use('/', authRoutes);
app.use('/', supervisorRoutes);
app.use('/', passwordRoutes);
app.use('/', settingsRoutes);
// Public routes (login carousel, MFA prefs, FAQs, etc.) — before routers that use router.use(authenticateToken)
app.use('/', holidayRoutes);
app.use('/', announcementsRoutes);
app.use('/', suspensionsRoutes);
app.use('/', settingsExtendedRoutes);
app.use('/', directMessagesRoutes);
app.use('/', learningRoutes);
app.use('/', credentialRoutes);
app.use('/', userRoutes);
app.use('/', pageRoutes);
app.use('/', officialtimeRoutes);
app.use('/', remittanceRoutes);
app.use('/', itemRoutes);
app.use('/', salaryRoutes);
app.use('/', departmentRoutes);
app.use('/', leaveRoutes);
app.use('/', philhealthRoutes);
app.use('/', profileRoutes);
app.use('/', auditRoutes);
app.use('/', adminActionTrailRoutes);
app.use('/', onlineUsersRoutes);
app.use('/', tasksRoutes);
app.use('/', dashboardRoutes);
app.use('/', notesRoutes);
app.use('/', eventsRoutes);
app.use('/', notificationsRoutes);
app.use('/', reportsRoutes);
app.use('/', confidentialPasswordRoutes);
app.use('/', PayrollFormulas);
app.use('/commutationRoute', commutationRoute);
app.use('/pds-templates', pdsTemplatesRoutes);
app.use('/file201', file201Routes);
app.use('/auto-attendance', AutoAttendance);
app.use('/api/working-hours', workingHoursRoutes);
app.use('/api/service-credits', serviceCreditRoutes);
// Legacy alias (older clients called /api/ot-types)
app.get('/api/ot-types', (req, res, next) => {
  req.url = '/ot-types';
  serviceCreditRoutes(req, res, next);
});
app.use('/api/cto', ctoRoutes);
app.use('/api/', UploadPayroll);
app.use('/api/earnings', earningsRoutes);
app.use('/api/deductions', deductionsRoutes);
app.use('/api/leave-salary-shortfall', leaveSalaryShortfallRoutes);
app.use('/api/leave-borrow', leaveBorrowRoutes);
app.use('/api/attendance-result', attendanceResultRoutes);
app.use('/api/abstract-manual-entries', abstractManualEntriesRoutes);
app.use('/api/attendance-computation-view-state', attendanceComputationViewStateRoutes);
app.use('/', require('./routes/mobileDtr').createMobileDtrRouter({
  ...require('./middleware/auth'),
  loadData: require('./services/mobileDtrData').loadMobileDtrData,
  renderPdf: require('./services/mobileDtrPdf').renderMobileDtrPdf,
}));
const organizationUnits = require('./services/organizationUnits').createOrganizationUnits();
organizationUnits.ensure().catch(e=>console.error('Organization setup:',e.code||'unavailable'));
app.use('/',require('./routes/organizationUnits').createOrganizationRouter({auth:require('./middleware/auth'),service:organizationUnits}));
const staffDevelopment = require('./services/staffDevelopment').createStaffDevelopment();
staffDevelopment.ensure().catch(error=>console.error('SO setup:',error.code||error.message));
let soDeliveryBusy=false;
const soDeliveryWorker=require('./services/soEdocs').createDelivery();
const soDeliveryTimer=setInterval(async()=>{if(soDeliveryBusy)return;soDeliveryBusy=true;try{await staffDevelopment.ensure();await soDeliveryWorker.tick();}catch(e){console.error('SO delivery worker unavailable');}finally{soDeliveryBusy=false;}},30000);soDeliveryTimer.unref();

app.use('/', require('./routes/staffDevelopment').createStaffDevelopmentRouter({auth:require('./middleware/auth'),service:staffDevelopment,notify:require('./socket/socketService').notifyAttendanceChanged}));
app.use('/', require('./routes/mobileRecords').createMobileRecordsRouter({
  authenticateToken: require('./middleware/auth').authenticateToken,
  loadRecords: require('./services/mobileRecords').createMobileRecords(),
}));
const facialAttendanceSetup = require('./services/facialAttendanceSetup');
app.use('/', require('./routes/localLiveness').createLocalLivenessRouter({
  authenticateToken: require('./middleware/auth').authenticateToken,
  service: require('./services/localLiveness').createLocalLiveness({
    service: facialAttendanceSetup,
    loadStatus: require('./services/mobileClockStatus').createMobileClockStatus(),
  }),
}));
app.use('/', require('./routes/localFaceDiagnostic').createLocalFaceDiagnosticRouter({
  authenticateToken: require('./middleware/auth').authenticateToken,
  match: require('./services/localFaceMatching').createFaceMatchDiagnostic({
    service: facialAttendanceSetup,
    loadStatus: require('./services/mobileClockStatus').createMobileClockStatus(),
  }),
}));
const mobileAttendanceRuntime = require('./services/mobileAttendance').createMobileAttendance({
  faceService: facialAttendanceSetup,
  checkLocation: require('./services/outsideAttendancePolicy').checkEmployeeLocation,
});
mobileAttendanceRuntime.prepare().then(() => console.log('Mobile attendance trial ready.')).catch(error => {
  console.error('Mobile attendance preparation:', error.code || error.message);
});
app.use('/', require('./routes/mobileAttendance').createMobileAttendanceRouter({
  authenticateToken: require('./middleware/auth').authenticateToken,
  service: mobileAttendanceRuntime,
}));
app.use('/', require('./routes/mobileClock').createMobileClockRouter({
  authenticateToken: require('./middleware/auth').authenticateToken,
  loadStatus: mobileAttendanceRuntime.status,
  savePunch: mobileAttendanceRuntime.writer,
  loadSetup: require('./services/mobileClockSetup').createMobileClockSetup({loadStatus:mobileAttendanceRuntime.status}),
  checkLocation: require('./services/outsideAttendancePolicy').checkEmployeeLocation,
}));
facialAttendanceSetup.ensureFacialAttendanceSchema().catch(error => {
  console.error('Facial attendance setup initialization:', error.message);
});
app.use('/api/facial-attendance/admin', require('./routes/facialAttendanceAdmin').createFacialAttendanceAdminRouter({
  auth: require('./middleware/auth'),
  service: facialAttendanceSetup,
  reviewService: mobileAttendanceRuntime.store,
  recordingStatus: mobileAttendanceRuntime.isReady,
}));

// ── Serve the production frontend build (retire the server) ──
// Registered AFTER all API routes so existing endpoints keep priority; static
// files only respond when a matching file exists, otherwise fall through.
const FRONTEND_DIST = path.join(__dirname, '..', 'frontend', 'dist');
app.use(express.static(FRONTEND_DIST));

// SPA fallback: unmatched GETs that accept HTML return index.html so client-side
// routes (e.g. /attendance) work when the frontend is served by the backend.
app.get('*', (req, res, next) => {
  const p = req.path;
  if (p === '/api' || p.startsWith('/api/') || p.startsWith('/uploads') || p.startsWith('/socket.io')) {
    return next();
  }
  if (!req.accepts('html')) return next();
  res.sendFile(path.join(FRONTEND_DIST, 'index.html'), (err) => {
    if (err) next();
  });
});

const ensureAttendanceResultSQL = `
  CREATE TABLE IF NOT EXISTS attendance_result (
    id INT AUTO_INCREMENT PRIMARY KEY,
    employee_number VARCHAR(64) NOT NULL,
    result_date DATE NOT NULL,
    source_type VARCHAR(16) NOT NULL COMMENT 'ABSENT | TARDINESS',
    source_key VARCHAR(160) NOT NULL,
    original_hours DECIMAL(14, 6) NOT NULL DEFAULT 0,
    leave_used VARCHAR(32) NOT NULL DEFAULT 'NONE',
    leave_hours_used DECIMAL(14, 6) NOT NULL DEFAULT 0,
    unpaid_hours DECIMAL(14, 6) NOT NULL DEFAULT 0,
    paid_hours DECIMAL(14, 6) NOT NULL DEFAULT 0,
    status VARCHAR(32) NOT NULL,
    leave_earning_id INT NULL,
    sc_earning_id INT NULL,
    cto_earning_id INT NULL,
    deduction_decision_log_id INT NULL,
    remarks TEXT NULL,
    processed_at DATETIME NOT NULL DEFAULT CURRENT_TIMESTAMP ON UPDATE CURRENT_TIMESTAMP,
    UNIQUE KEY uq_ar_source_key (source_key),
    KEY idx_ar_emp_date (employee_number, result_date)
  ) ENGINE=InnoDB DEFAULT CHARSET=utf8mb4;
`;
db.query(ensureAttendanceResultSQL, (err) => {
  if (err) {
    console.error('Failed to ensure attendance_result table:', err.message);
  } else {
    console.log('attendance_result table ready');
  }
});

const ensureAttendanceComputationViewStateSQL = `
  CREATE TABLE IF NOT EXISTS attendance_computation_view_state (
    id INT AUTO_INCREMENT PRIMARY KEY,
    employee_number VARCHAR(64) NOT NULL,
    period_start DATE NOT NULL,
    period_end DATE NOT NULL,
    selected_computation_type VARCHAR(128) NOT NULL,
    selected_by VARCHAR(128) NULL,
    selected_at DATETIME NULL,
    updated_at DATETIME NOT NULL DEFAULT CURRENT_TIMESTAMP ON UPDATE CURRENT_TIMESTAMP,
    UNIQUE KEY uq_acvs_emp_period (employee_number, period_start, period_end)
  ) ENGINE=InnoDB DEFAULT CHARSET=utf8mb4;
`;
db.query(ensureAttendanceComputationViewStateSQL, (err) => {
  if (err) {
    console.error('Failed to ensure attendance_computation_view_state table exists:', err.message);
  } else {
    console.log('attendance_computation_view_state table ready');
  }
});

const ensureAttendanceRecordRemarksColumns = [
  `ALTER TABLE attendancerecord ADD COLUMN remarks TEXT NULL COMMENT 'Manual adjustment remarks for this day'`,
  `ALTER TABLE attendancerecord ADD COLUMN autofill_remarks TEXT NULL COMMENT 'Auto-filled adjustment remarks'`,
  // Fill Leave (Attendance Modification): JSON with the leave type, the HR-approved
  // leave_request it created, the deduction, and the row as it was before the fill
  // (restored on Void). See routes/leave.js "Attendance Fill Leave".
  `ALTER TABLE attendancerecord ADD COLUMN leave_fill LONGTEXT NULL COMMENT 'Fill Leave: leave type, deduction and pre-fill snapshot (JSON)'`,
  `ALTER TABLE attendancerecord ADD COLUMN leave_fill_void_reason TEXT NULL COMMENT 'Fill Leave: reason the last leave fill on this day was voided'`,
];
// Late leave earning carried into later periods (services/lateEarningCarry.js).
db.query(
  `ALTER TABLE leave_earnings ADD COLUMN late_carry TEXT NULL COMMENT 'Late earning: later leave_assignment ids it was carried into (JSON)'`,
  (err) => {
    if (err && err.code !== 'ER_DUP_FIELDNAME') console.error('leave_earnings.late_carry ensure:', err.message);
  },
);
// Earnings void: who voided it and why (routes/earningsRoutes.js guardEarningVoid).
['leave_earnings', 'sc_earnings', 'cto_earnings'].forEach((table) => {
  [
    `ALTER TABLE ${table} ADD COLUMN void_reason TEXT NULL COMMENT 'Reason given when the approved earning was voided'`,
    `ALTER TABLE ${table} ADD COLUMN voided_by VARCHAR(100) NULL COMMENT 'Who voided the earning'`,
  ].forEach((sql) => {
    db.query(sql, (err) => {
      if (err && err.code !== 'ER_DUP_FIELDNAME') console.error(`${table} void columns ensure:`, err.message);
    });
  });
});
ensureAttendanceRecordRemarksColumns.forEach((sql) => {
  db.query(sql, (err) => {
    if (err && err.code !== 'ER_DUP_FIELDNAME') {
      console.error('attendancerecord column ensure:', err.message);
    }
  });
});

const ensureOverallDailyLateColumns = [
  `ALTER TABLE overall_attendance_record ADD COLUMN daily_late_undertime JSON NULL COMMENT 'Per-day late/undertime for DTR'`,
  `ALTER TABLE overall_attendance_record ADD COLUMN computation_module_type VARCHAR(64) NULL`,
];
ensureOverallDailyLateColumns.forEach((sql) => {
  db.query(sql, (err) => {
    if (err && err.code !== 'ER_DUP_FIELDNAME') {
      console.error('overall_attendance_record column ensure:', err.message);
    }
  });
});

// Payroll budget target: optional per-employee override used only by the
// Appendix 33 export so an employee's pay can be charged to another tab —
// either a department code or an employment category — while their real
// department (department_assignment.code) stays unchanged.
const ensureDepartmentAssignmentBudgetTarget = [
  `ALTER TABLE department_assignment ADD COLUMN budgetCode VARCHAR(50) NULL COMMENT 'Optional payroll charge target (department code or employment category)' AFTER code`,
  `ALTER TABLE department_assignment ADD COLUMN budgetType VARCHAR(30) NULL COMMENT 'department | employment_category' AFTER budgetCode`,
  // Employment category names are employment_type_config.typeName (up to 100 chars),
  // and the module's label adds "<parentGroup> | " in front of it, so the original
  // VARCHAR(50) is too short for them.
  `ALTER TABLE department_assignment MODIFY COLUMN budgetCode VARCHAR(255) NULL COMMENT 'Optional payroll charge target (department code or employment category label)'`,
];
ensureDepartmentAssignmentBudgetTarget
  .reduce(
    (chain, sql) => chain.then(() => new Promise((resolve) => {
      db.query(sql, (err) => {
        if (err && err.code !== 'ER_DUP_FIELDNAME' && err.code !== 'ER_BAD_FIELD_ERROR') {
          console.error('department_assignment column ensure:', err.message);
        }
        resolve();
      });
    })),
    Promise.resolve(),
  );

// Designated office: where an employee actually works when that differs from
// their home department (department_assignment.code). Supervisors of EITHER
// the home department or the designated office can see the employee in the
// Supervisor Panel. leave_request.supervisor_acted_* records which supervisor
// approved/denied, so two supervisors with visibility never conflict.
[
  `ALTER TABLE department_assignment ADD COLUMN designatedOfficeCode VARCHAR(50) NULL COMMENT 'Optional office the employee works in; its supervisors also see the employee' AFTER code`,
  `ALTER TABLE leave_request ADD COLUMN supervisor_acted_by VARCHAR(50) NULL COMMENT 'Employee number of the supervisor who approved/denied'`,
  `ALTER TABLE leave_request ADD COLUMN supervisor_acted_name VARCHAR(255) NULL`,
  `ALTER TABLE leave_request ADD COLUMN supervisor_acted_role VARCHAR(100) NULL`,
  `ALTER TABLE leave_request ADD COLUMN supervisor_acted_dept VARCHAR(50) NULL COMMENT 'Department/office code the supervisor acted under'`,
  `ALTER TABLE leave_request ADD COLUMN supervisor_acted_at DATETIME NULL`,
].reduce(
  (chain, sql) => chain.then(() => new Promise((resolve) => {
    db.query(sql, (err) => {
      if (err && err.code !== 'ER_DUP_FIELDNAME' && err.code !== 'ER_BAD_FIELD_ERROR') {
        console.error('designated office / supervisor action column ensure:', err.message);
      }
      resolve();
    });
  })),
  Promise.resolve(),
);

// Employee numbers can contain letters (part-timers use 'PT2026099C').
// These columns were INT, which silently stored such IDs as 0. Convert them to
// VARCHAR, all on utf8mb4_general_ci: once IDs are text, joining two ID columns
// with different collations fails ("Illegal mix of collations"), which blanked
// the DTR (attendancerecord.personID vs AttendanceRecordInfo.PersonID).
// Only alters while a column is still wrong, so a restart does not rebuild the
// tables. See migrations/alter_employee_id_columns_varchar.sql.
const ensureEmployeeIdColumnsVarchar = [
  ['attendancerecord', 'personID', 64, 'NOT NULL'],
  ['official_time_table', 'person_id', 64, 'NULL DEFAULT NULL'],
  ['employee_table', 'employee_number', 64, 'NOT NULL'],
  ['employee_table', 'person_id', 64, 'NULL DEFAULT NULL'],
  ['employee_salary_grade', 'employeeNumber', 64, 'NOT NULL'],
  ['plantilla_table', 'employeeNumber', 64, 'NULL DEFAULT NULL'],
  ['payroll_processing', 'employeeNumber', 64, 'NULL DEFAULT NULL'],
  ['payroll_processed', 'employeeNumber', 64, 'NULL DEFAULT NULL'],
  ['citizenship_table', 'person_id', 64, 'NULL DEFAULT NULL'],
  ['remittance_table', 'employeeNumber', 64, 'NOT NULL'],
  ['attendancerecordinfo', 'PersonID', 30, 'NOT NULL'],
  ['dtr_print_history', 'employee_number', 50, 'NOT NULL'],
  ['payroll_released', 'employeeNumber', 50, 'NOT NULL'],
];
ensureEmployeeIdColumnsVarchar.forEach(([table, column, length, nullability]) => {
  db.query(
    `SELECT DATA_TYPE, CHARACTER_MAXIMUM_LENGTH, COLLATION_NAME FROM INFORMATION_SCHEMA.COLUMNS
     WHERE TABLE_SCHEMA = DATABASE() AND TABLE_NAME = ? AND COLUMN_NAME = ?`,
    [table, column],
    (err, rows) => {
      if (err || !rows.length) return;
      const { DATA_TYPE, CHARACTER_MAXIMUM_LENGTH, COLLATION_NAME } = rows[0];
      if (
        DATA_TYPE === 'varchar' &&
        CHARACTER_MAXIMUM_LENGTH >= length &&
        COLLATION_NAME === 'utf8mb4_general_ci'
      ) return;
      db.query(
        `ALTER TABLE \`${table}\` MODIFY COLUMN \`${column}\` VARCHAR(${Math.max(length, CHARACTER_MAXIMUM_LENGTH || 0)}) CHARACTER SET utf8mb4 COLLATE utf8mb4_general_ci ${nullability}`,
        (alterErr) => {
          if (alterErr) {
            console.error(`${table}.${column} varchar ensure:`, alterErr.message);
          } else {
            console.log(`${table}.${column} converted to VARCHAR (utf8mb4_general_ci)`);
          }
        },
      );
    },
  );
});

db.query('DROP TABLE IF EXISTS dtr_computed_daily_late', (err) => {
  if (err) {
    console.warn('dtr_computed_daily_late drop (optional):', err.message);
  }
});

const ensureLeaveSalaryShortfallSQL = `
  CREATE TABLE IF NOT EXISTS leave_salary_shortfall (
    id INT AUTO_INCREMENT PRIMARY KEY,
    employee_number VARCHAR(64) NOT NULL,
    period_year INT NOT NULL,
    period_month INT NOT NULL,
    negative_balance_days DECIMAL(14, 6) NOT NULL COMMENT 'Balance after deduction in days (often negative)',
    shortfall_days DECIMAL(14, 6) NOT NULL,
    shortfall_hours DECIMAL(14, 6) NOT NULL,
    leave_code VARCHAR(32) NOT NULL,
    entry_type VARCHAR(64) NULL,
    leave_earning_id INT NULL,
    remarks TEXT NULL,
    created_at DATETIME NOT NULL DEFAULT CURRENT_TIMESTAMP,
    INDEX idx_lss_emp_period (employee_number, period_year, period_month),
    INDEX idx_lss_created (created_at),
    UNIQUE KEY uq_lss_leave_earning (leave_earning_id)
  ) ENGINE=InnoDB DEFAULT CHARSET=utf8mb4;
`;
db.query(ensureLeaveSalaryShortfallSQL, (err) => {
  if (err) {
    console.error('Failed to ensure leave_salary_shortfall table:', err.message);
  } else {
    console.log('leave_salary_shortfall table ready');
  }
});

// Server startup with Socket.IO
const PORT = process.env.WEB_PORT || 5000;

// Create HTTP server
const server = http.createServer(app);

// Initialize Socket.IO
const io = initializeSocket(server);
startAttendanceRecordInfoSocketApi(io);

// Wire up Socket.IO to route files that use it for real-time events
leaveRoutes.setSocketIO(io);
commutationRoute.setSocketIO(io);

setInterval(expireSupervisorAssignments, 60 * 1000);

// Make io accessible to routes via app.locals
app.locals.io = io;

// Start server - listen on 0.0.0.0 so other devices on the network can connect
const HOST = process.env.HOST || '0.0.0.0';
server.listen(PORT, HOST, () => {
  console.log(`========================================`);
  console.log(`✓ HTTP Server running on http://${HOST}:${PORT}`);
  console.log(`✓ Socket.IO server ready`);
  console.log(`========================================`);
});

module.exports = { app, server, io };
