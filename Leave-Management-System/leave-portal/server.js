require('dotenv').config();
const path = require('path');
const crypto = require('crypto');
const express = require('express');
const bcrypt = require('bcrypt');
const jwt = require('jsonwebtoken');
const cookieParser = require('cookie-parser');
const cors = require('cors');
const helmet = require('helmet');
const rateLimit = require('express-rate-limit');
const multer = require('multer');

const pool = require('./db');
const { sendOtpEmail, sendApprovalEmail } = require('./mailer');

const app = express();
const PORT = process.env.PORT || 3000;
const JWT_SECRET = process.env.JWT_SECRET || 'dev-fallback-secret-change-in-env';
const IS_PROD = process.env.NODE_ENV === 'production';

const VALID_DEPARTMENTS = ['BTech', 'Polytechnic', 'ITI'];
const VALID_LEAVE_TYPES = ['Casual Leave', 'Medical Leave', 'Emergency Leave', 'Event Leave'];
const VALID_STATUSES = ['Pending', 'Approved', 'Rejected'];

// Required on Render/Vercel so rate limiters read real client IPs
app.set('trust proxy', 1);

app.use(helmet());
app.use(cors({ origin: true, credentials: true }));
app.use(express.json({ limit: '100kb' }));
app.use(cookieParser());

// Serve static frontend files from /public
app.use(express.static(path.join(__dirname, 'public')));

// --- Anti-DDoS & Rate Limiters ---
const globalLimiter = rateLimit({
  windowMs: 15 * 60 * 1000,
  max: 300,
  standardHeaders: true,
  legacyHeaders: false,
  message: { error: 'Too many requests. Please slow down and try again shortly.' }
});

const otpLimiter = rateLimit({
  windowMs: 15 * 60 * 1000,
  max: 6,
  message: { error: 'Too many OTP requests. Please wait 15 minutes before trying again.' }
});

const adminLoginLimiter = rateLimit({
  windowMs: 15 * 60 * 1000,
  max: 5,
  message: { error: 'Too many failed login attempts. Locked for 15 minutes.' }
});

app.use('/api/', globalLimiter);

// --- File Upload Configuration (Max 1 MB, Memory Storage + Magic Byte Check) ---
const upload = multer({
  storage: multer.memoryStorage(),
  limits: { fileSize: 1024 * 1024 } // 1 MB exact cap
});

function isAllowedFile(buffer, mimetype) {
  if (!buffer || buffer.length < 4) return false;
  if (mimetype === 'application/pdf') {
    return buffer.subarray(0, 4).toString('ascii') === '%PDF';
  }
  if (mimetype === 'image/jpeg' || mimetype === 'image/jpg') {
    return buffer[0] === 0xff && buffer[1] === 0xd8 && buffer[2] === 0xff;
  }
  if (mimetype === 'image/png') {
    return buffer[0] === 0x89 && buffer[1] === 0x50 && buffer[2] === 0x4e && buffer[3] === 0x47;
  }
  return false;
}

function isValidEmail(email) {
  return /^[^\s@]+@[^\s@]+\.[^\s@]+$/.test(email);
}

function generateTokenId(department) {
  const prefixMap = { BTech: 'BTECH', Polytechnic: 'POLY', ITI: 'ITI' };
  const year = new Date().getFullYear();
  const rand = crypto.randomInt(10000, 99999);
  return `${prefixMap[department]}-${year}-${rand}`;
}

function signCaptcha(answer, expiresAt) {
  return crypto
    .createHmac('sha256', JWT_SECRET)
    .update(`${answer}:${expiresAt}`)
    .digest('hex');
}

// --- Admin Auth Middleware ---
function requireAdmin(req, res, next) {
  const token = req.cookies.admin_token;
  if (!token) return res.status(401).json({ error: 'Unauthorized. Please log in.' });

  try {
    req.admin = jwt.verify(token, JWT_SECRET);
    next();
  } catch {
    return res.status(401).json({ error: 'Session expired. Please log in again.' });
  }
}

// =========================================================================
// 1. OTP ROUTES (POST /api/otp/send & POST /api/otp/verify)
// =========================================================================
app.post('/api/otp/send', otpLimiter, async (req, res) => {
  try {
    const email = (req.body.email || '').trim().toLowerCase();
    if (!isValidEmail(email)) {
      return res.status(400).json({ error: 'Please enter a valid email address.' });
    }

    const otp = String(crypto.randomInt(100000, 1000000));
    const otpHash = await bcrypt.hash(otp, 10);
    const expiresAt = new Date(Date.now() + 5 * 60 * 1000); // 5 minutes

    await pool.query(
      `INSERT INTO otp_verifications (email, otp_hash, expires_at, is_verified, verified_at, attempts)
       VALUES ($1, $2, $3, FALSE, NULL, 0)
       ON CONFLICT (email) DO UPDATE
       SET otp_hash = EXCLUDED.otp_hash,
           expires_at = EXCLUDED.expires_at,
           is_verified = FALSE,
           verified_at = NULL,
           attempts = 0`,
      [email, otpHash, expiresAt]
    );

    await sendOtpEmail(email, otp);
    res.json({ message: '6-digit OTP sent to your email. Valid for 5 minutes.' });
  } catch (err) {
    console.error('OTP send error:', err);
    res.status(500).json({ error: 'Failed to send OTP email. Check SMTP settings.' });
  }
});

app.post('/api/otp/verify', otpLimiter, async (req, res) => {
  try {
    const email = (req.body.email || '').trim().toLowerCase();
    const otp = String(req.body.otp || '').trim();

    if (!isValidEmail(email) || !/^\d{6}$/.test(otp)) {
      return res.status(400).json({ error: 'Enter a valid email and 6-digit OTP.' });
    }

    const { rows } = await pool.query('SELECT * FROM otp_verifications WHERE email = $1', [email]);
    if (rows.length === 0) {
      return res.status(400).json({ error: 'No OTP found for this email. Click Get OTP first.' });
    }

    const record = rows[0];
    if (record.attempts >= 5) {
      return res.status(429).json({ error: 'Too many wrong OTP attempts. Request a new OTP.' });
    }
    if (new Date(record.expires_at) < new Date()) {
      return res.status(400).json({ error: 'OTP has expired. Please request a new one.' });
    }

    const match = await bcrypt.compare(otp, record.otp_hash);
    if (!match) {
      await pool.query('UPDATE otp_verifications SET attempts = attempts + 1 WHERE email = $1', [email]);
      return res.status(400).json({ error: 'Invalid OTP. Please check and try again.' });
    }

    await pool.query(
      'UPDATE otp_verifications SET is_verified = TRUE, verified_at = NOW() WHERE email = $1',
      [email]
    );

    res.json({ verified: true, message: 'Email verified successfully.' });
  } catch (err) {
    console.error('OTP verify error:', err);
    res.status(500).json({ error: 'OTP verification failed.' });
  }
});

// =========================================================================
// 2. PUBLIC LEAVE ROUTES (Apply, Receipt, Status List, View Document)
// =========================================================================
app.post('/api/leaves', (req, res) => {
  upload.single('document')(req, res, async (uploadErr) => {
    if (uploadErr) {
      if (uploadErr.code === 'LIMIT_FILE_SIZE') {
        return res.status(400).json({ error: 'Uploaded file exceeds the 1 MB maximum size.' });
      }
      return res.status(400).json({ error: 'File upload error.' });
    }

    try {
      const department = (req.body.department || '').trim();
      const empId = (req.body.emp_id || '').trim();
      const employeeName = (req.body.employee_name || '').trim();
      const employeeTitle = (req.body.employee_title || '').trim();
      const leaveType = (req.body.leave_type || '').trim();
      const startDate = (req.body.start_date || '').trim();
      const endDate = (req.body.end_date || '').trim();
      const remarks = (req.body.remarks || '').trim();
      const email = (req.body.applicant_email || '').trim().toLowerCase();

      if (!VALID_DEPARTMENTS.includes(department)) {
        return res.status(400).json({ error: 'Please select BTech, Polytechnic, or ITI.' });
      }
      if (!empId || !employeeName || !employeeTitle) {
        return res.status(400).json({ error: 'Employee ID, Name, and Title are mandatory.' });
      }
      if (!VALID_LEAVE_TYPES.includes(leaveType)) {
        return res.status(400).json({ error: 'Please choose a valid leave category.' });
      }
      if (!startDate || !endDate) {
        return res.status(400).json({ error: 'Start Date and End Date are mandatory.' });
      }

      const startMs = Date.parse(startDate);
      const endMs = Date.parse(endDate);
      if (Number.isNaN(startMs) || Number.isNaN(endMs) || endMs < startMs) {
        return res.status(400).json({ error: 'End date must be on or after the Start date.' });
      }
      const totalDays = Math.floor((endMs - startMs) / 86400000) + 1;

      if (remarks.length < 5 || remarks.length > 1000) {
        return res.status(400).json({ error: 'Remarks must be between 5 and 1000 characters.' });
      }
      if (!isValidEmail(email)) {
        return res.status(400).json({ error: 'A valid Email ID is required.' });
      }

      // Check OTP verification (valid for 20 mins after verification)
      const otpCheck = await pool.query(
        `SELECT is_verified, verified_at FROM otp_verifications WHERE email = $1`,
        [email]
      );
      const otpRow = otpCheck.rows[0];
      const verifiedFresh =
        otpRow &&
        otpRow.is_verified &&
        otpRow.verified_at &&
        Date.now() - new Date(otpRow.verified_at).getTime() <= 20 * 60 * 1000;

      if (!verifiedFresh) {
        return res.status(403).json({ error: 'Email OTP verification is required before submitting.' });
      }

      // Validate optional uploaded file
      let docName = null;
      let docMime = null;
      let docData = null;

      if (req.file) {
        if (!isAllowedFile(req.file.buffer, req.file.mimetype)) {
          return res.status(400).json({ error: 'Only valid PDF, JPG, or PNG files (max 1 MB) are allowed.' });
        }
        docName = req.file.originalname.replace(/[^a-zA-Z0-9._-]/g, '_').slice(0, 180);
        docMime = req.file.mimetype;
        docData = req.file.buffer;
      }

      // Generate unique token ID
      let tokenId = generateTokenId(department);
      for (let attempt = 0; attempt < 5; attempt++) {
        const exists = await pool.query('SELECT 1 FROM leave_applications WHERE token_id = $1', [tokenId]);
        if (exists.rowCount === 0) break;
        tokenId = generateTokenId(department);
      }

      await pool.query(
        `INSERT INTO leave_applications (
          token_id, department, emp_id, employee_name, employee_title,
          leave_type, start_date, end_date, total_days, remarks,
          document_name, document_mime, document_data, applicant_email
        ) VALUES ($1,$2,$3,$4,$5,$6,$7,$8,$9,$10,$11,$12,$13,$14)`,
        [
          tokenId, department, empId, employeeName, employeeTitle,
          leaveType, startDate, endDate, totalDays, remarks,
          docName, docMime, docData, email
        ]
      );

      // Consume OTP so it cannot be reused
      await pool.query('DELETE FROM otp_verifications WHERE email = $1', [email]);

      res.status(201).json({ token_id: tokenId, message: 'Leave application submitted successfully.' });
    } catch (err) {
      console.error('Submit leave error:', err);
      res.status(500).json({ error: 'Could not submit leave application.' });
    }
  });
});

// Public Monthly Calendar View (All Approved Leaves overlapping the selected Month & Year)
app.get('/api/leaves/calendar', async (req, res) => {
  try {
    const now = new Date();
    const year = parseInt(req.query.year, 10) || now.getFullYear();
    const month = parseInt(req.query.month, 10) || (now.getMonth() + 1);

    if (year < 2000 || year > 2100 || month < 1 || month > 12) {
      return res.status(400).json({ error: 'Invalid month or year.' });
    }

    const pad = (n) => String(n).padStart(2, '0');
    const lastDay = new Date(year, month, 0).getDate();
    const monthStart = `${year}-${pad(month)}-01`;
    const monthEnd = `${year}-${pad(month)}-${pad(lastDay)}`;

    const { rows } = await pool.query(
      `SELECT token_id, department, emp_id, employee_name, employee_title, leave_type,
              TO_CHAR(start_date, 'YYYY-MM-DD') AS start_date,
              TO_CHAR(end_date, 'YYYY-MM-DD') AS end_date
       FROM leave_applications
       WHERE status = 'Approved'
         AND start_date <= $2::DATE
         AND end_date >= $1::DATE
       ORDER BY employee_name ASC, emp_id ASC`,
      [monthStart, monthEnd]
    );

    res.json({ year, month, items: rows });
  } catch (err) {
    console.error('Calendar fetch error:', err);
    res.status(500).json({ error: 'Failed to load calendar data.' });
  }
});

// Single leave receipt by Token ID (for Confirmation Page)
app.get('/api/leaves/:tokenId', async (req, res) => {
  try {
    const { rows } = await pool.query(
      `SELECT token_id, department, emp_id, employee_name, employee_title, leave_type,
              TO_CHAR(start_date, 'YYYY-MM-DD') AS start_date,
              TO_CHAR(end_date, 'YYYY-MM-DD') AS end_date,
              total_days, remarks, document_name, status, created_at
       FROM leave_applications
       WHERE token_id = $1`,
      [req.params.tokenId]
    );

    if (rows.length === 0) {
      return res.status(404).json({ error: 'Leave application not found.' });
    }
    res.json(rows[0]);
  } catch (err) {
    console.error('Fetch single leave error:', err);
    res.status(500).json({ error: 'Failed to load application details.' });
  }
});

// View/Download uploaded supporting document
app.get('/api/leaves/:tokenId/document', async (req, res) => {
  try {
    const { rows } = await pool.query(
      'SELECT document_name, document_mime, document_data FROM leave_applications WHERE token_id = $1',
      [req.params.tokenId]
    );
    if (rows.length === 0 || !rows[0].document_data) {
      return res.status(404).send('Document not found.');
    }

    res.setHeader('Content-Type', rows[0].document_mime);
    res.setHeader('X-Content-Type-Options', 'nosniff');
    res.setHeader('Content-Disposition', `inline; filename="${rows[0].document_name}"`);
    res.send(rows[0].document_data);
  } catch (err) {
    console.error('Document fetch error:', err);
    res.status(500).send('Unable to retrieve document.');
  }
});

// Public All Leave Status (Search + Filter + 10 Cards per Page, Newest to Oldest)
app.get('/api/leaves', async (req, res) => {
  try {
    const page = Math.max(1, parseInt(req.query.page, 10) || 1);
    const limit = 10;
    const offset = (page - 1) * limit;
    const search = (req.query.search || '').trim();
    const status = (req.query.status || 'All').trim();

    const conditions = [];
    const params = [];

    if (VALID_STATUSES.includes(status)) {
      params.push(status);
      conditions.push(`status = $${params.length}`);
    }

    if (search) {
      params.push(`%${search}%`);
      const idx = params.length;
      conditions.push(`(token_id ILIKE $${idx} OR emp_id ILIKE $${idx} OR employee_name ILIKE $${idx})`);
    }

    const whereClause = conditions.length ? `WHERE ${conditions.join(' AND ')}` : '';

    const countRes = await pool.query(
      `SELECT COUNT(*)::INT AS total FROM leave_applications ${whereClause}`,
      params
    );
    const total = countRes.rows[0].total;

    const dataRes = await pool.query(
      `SELECT token_id, department, emp_id, employee_name, employee_title, leave_type,
              TO_CHAR(start_date, 'YYYY-MM-DD') AS start_date,
              TO_CHAR(end_date, 'YYYY-MM-DD') AS end_date,
              total_days, remarks, document_name, status, created_at
       FROM leave_applications
       ${whereClause}
       ORDER BY created_at DESC
       LIMIT $${params.length + 1} OFFSET $${params.length + 2}`,
      [...params, limit, offset]
    );

    res.json({
      items: dataRes.rows,
      page,
      limit,
      total,
      totalPages: Math.max(1, Math.ceil(total / limit))
    });
  } catch (err) {
    console.error('List leaves error:', err);
    res.status(500).json({ error: 'Failed to fetch leave records.' });
  }
});

// =========================================================================
// 3. ADMIN ROUTES (Anti-DDoS Math CAPTCHA, Login, Scoped List, Approve/Reject)
// =========================================================================
app.get('/api/admin/captcha', (req, res) => {
  const a = crypto.randomInt(2, 15);
  const b = crypto.randomInt(2, 15);
  const expiresAt = Date.now() + 5 * 60 * 1000;
  const sig = signCaptcha(a + b, expiresAt);

  res.json({
    question: `${a} + ${b} = ?`,
    captchaToken: `${expiresAt}.${sig}`
  });
});

app.post('/api/admin/login', adminLoginLimiter, async (req, res) => {
  try {
    const { department, username, password, captchaAnswer, captchaToken, website_url } = req.body;

    // 1. Honeypot Bot Trap
    if (website_url && String(website_url).trim() !== '') {
      return res.status(400).json({ error: 'Invalid request.' });
    }

    // 2. Verify Signed Math CAPTCHA
    if (!captchaToken || captchaAnswer === undefined) {
      return res.status(400).json({ error: 'Please solve the security math question.' });
    }
    const [expiresStr, providedSig] = String(captchaToken).split('.');
    const expiresAt = Number(expiresStr);
    if (!expiresAt || Date.now() > expiresAt) {
      return res.status(400).json({ error: 'Security question expired. Refreshing...' });
    }
    const expectedSig = signCaptcha(Number(captchaAnswer), expiresAt);
    if (providedSig !== expectedSig) {
      return res.status(400).json({ error: 'Incorrect security math answer.' });
    }

    // 3. Validate Wing & Credentials
    if (!VALID_DEPARTMENTS.includes(department) || !username || !password) {
      return res.status(400).json({ error: 'Department, username, and password are required.' });
    }

    const { rows } = await pool.query(
      'SELECT * FROM admins WHERE username = $1 AND department = $2',
      [username.trim(), department]
    );
    if (rows.length === 0) {
      return res.status(401).json({ error: 'Invalid department, username, or password.' });
    }

    const admin = rows[0];
    const validPassword = await bcrypt.compare(password, admin.password_hash);
    if (!validPassword) {
      return res.status(401).json({ error: 'Invalid department, username, or password.' });
    }

    const token = jwt.sign(
      {
        admin_id: admin.admin_id,
        username: admin.username,
        department: admin.department,
        notification_email: admin.notification_email
      },
      JWT_SECRET,
      { expiresIn: '8h' }
    );

    res.cookie('admin_token', token, {
      httpOnly: true,
      secure: IS_PROD,
      sameSite: 'lax',
      maxAge: 8 * 60 * 60 * 1000
    });

    res.json({ message: 'Login successful.', department: admin.department, username: admin.username });
  } catch (err) {
    console.error('Admin login error:', err);
    res.status(500).json({ error: 'Login failed due to a server error.' });
  }
});

app.get('/api/admin/me', requireAdmin, (req, res) => {
  res.json({
    username: req.admin.username,
    department: req.admin.department
  });
});

app.post('/api/admin/logout', (req, res) => {
  res.clearCookie('admin_token');
  res.json({ message: 'Logged out successfully.' });
});

app.get('/api/admin/leaves', requireAdmin, async (req, res) => {
  try {
    const page = Math.max(1, parseInt(req.query.page, 10) || 1);
    const limit = 10;
    const offset = (page - 1) * limit;
    const search = (req.query.search || '').trim();
    const status = (req.query.status || 'All').trim();

    const conditions = ['department = $1'];
    const params = [req.admin.department];

    if (VALID_STATUSES.includes(status)) {
      params.push(status);
      conditions.push(`status = $${params.length}`);
    }

    if (search) {
      params.push(`%${search}%`);
      const idx = params.length;
      conditions.push(`(token_id ILIKE $${idx} OR emp_id ILIKE $${idx} OR employee_name ILIKE $${idx})`);
    }

    const whereClause = `WHERE ${conditions.join(' AND ')}`;

    const countRes = await pool.query(
      `SELECT COUNT(*)::INT AS total FROM leave_applications ${whereClause}`,
      params
    );
    const total = countRes.rows[0].total;

    const dataRes = await pool.query(
      `SELECT token_id, department, emp_id, employee_name, employee_title, leave_type,
              TO_CHAR(start_date, 'YYYY-MM-DD') AS start_date,
              TO_CHAR(end_date, 'YYYY-MM-DD') AS end_date,
              total_days, remarks, document_name, applicant_email, status, reviewed_by, created_at
       FROM leave_applications
       ${whereClause}
       ORDER BY created_at DESC
       LIMIT $${params.length + 1} OFFSET $${params.length + 2}`,
      [...params, limit, offset]
    );

    res.json({
      items: dataRes.rows,
      page,
      limit,
      total,
      totalPages: Math.max(1, Math.ceil(total / limit))
    });
  } catch (err) {
    console.error('Admin list leaves error:', err);
    res.status(500).json({ error: 'Failed to load wing leave records.' });
  }
});

app.patch('/api/admin/leaves/:tokenId', requireAdmin, async (req, res) => {
  try {
    const { action } = req.body;
    if (!['Approved', 'Rejected'].includes(action)) {
      return res.status(400).json({ error: 'Invalid action.' });
    }

    const { rows } = await pool.query(
      `UPDATE leave_applications
       SET status = $1, reviewed_by = $2, reviewed_at = NOW()
       WHERE token_id = $3 AND department = $4 AND status = 'Pending'
       RETURNING token_id, department, emp_id, employee_name, employee_title,
                 leave_type, TO_CHAR(start_date, 'YYYY-MM-DD') AS start_date,
                 TO_CHAR(end_date, 'YYYY-MM-DD') AS end_date, total_days,
                 remarks, document_name, applicant_email, status`,
      [action, req.admin.username, req.params.tokenId, req.admin.department]
    );

    if (rows.length === 0) {
      return res.status(404).json({ error: 'Pending application not found in your department.' });
    }

    const updatedLeave = rows[0];
    let emailStatus = 'not_required';

    if (action === 'Approved') {
      try {
        await sendApprovalEmail(updatedLeave, req.admin.username, req.admin.notification_email);
        emailStatus = 'sent';
      } catch (mailErr) {
        console.error('Approval email failed:', mailErr);
        emailStatus = 'failed';
      }
    }

    res.json({
      message: action === 'Approved'
        ? 'Leave application Accepted and email notification processed.'
        : 'Leave application Rejected.',
      leave: updatedLeave,
      emailStatus
    });
  } catch (err) {
    console.error('Admin action error:', err);
    res.status(500).json({ error: 'Could not update leave status.' });
  }
});

app.listen(PORT, () => {
  console.log(`Leave Management Portal running on http://localhost:${PORT}`);
});