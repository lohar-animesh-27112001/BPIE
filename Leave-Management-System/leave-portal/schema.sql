-- 1. Division Administrators Table (BTech, Polytechnic, ITI)
CREATE TABLE IF NOT EXISTS admins (
  admin_id SERIAL PRIMARY KEY,
  department VARCHAR(20) NOT NULL CHECK (department IN ('BTech', 'Polytechnic', 'ITI')),
  username VARCHAR(60) UNIQUE NOT NULL,
  password_hash TEXT NOT NULL,
  notification_email VARCHAR(150) NOT NULL DEFAULT 'principalbpiebtech@gmail.com',
  created_at TIMESTAMPTZ DEFAULT NOW()
);

-- 2. Email OTP Verification Store
CREATE TABLE IF NOT EXISTS otp_verifications (
  email VARCHAR(150) PRIMARY KEY,
  otp_hash TEXT NOT NULL,
  expires_at TIMESTAMPTZ NOT NULL,
  is_verified BOOLEAN DEFAULT FALSE,
  verified_at TIMESTAMPTZ NULL,
  attempts INT DEFAULT 0
);

-- 3. Leave Applications Table (Includes Name, Title & Optional <=1MB Document)
CREATE TABLE IF NOT EXISTS leave_applications (
  id SERIAL PRIMARY KEY,
  token_id VARCHAR(30) UNIQUE NOT NULL,
  department VARCHAR(20) NOT NULL CHECK (department IN ('BTech', 'Polytechnic', 'ITI')),
  emp_id VARCHAR(40) NOT NULL,
  employee_name VARCHAR(120) NOT NULL,
  employee_title VARCHAR(120) NOT NULL,
  leave_type VARCHAR(30) NOT NULL CHECK (
    leave_type IN ('Casual Leave', 'Medical Leave', 'Emergency Leave', 'Event Leave')
  ),
  start_date DATE NOT NULL,
  end_date DATE NOT NULL,
  total_days INT NOT NULL CHECK (total_days >= 1),
  remarks TEXT NOT NULL,
  document_name VARCHAR(255) NULL,
  document_mime VARCHAR(100) NULL,
  document_data BYTEA NULL,
  applicant_email VARCHAR(150) NOT NULL,
  status VARCHAR(20) NOT NULL DEFAULT 'Pending' CHECK (
    status IN ('Pending', 'Approved', 'Rejected')
  ),
  reviewed_by VARCHAR(60) NULL,
  reviewed_at TIMESTAMPTZ NULL,
  created_at TIMESTAMPTZ DEFAULT NOW()
);

-- Indexes for fast searching, filtering, and newest-first pagination
CREATE INDEX IF NOT EXISTS idx_leaves_created_at ON leave_applications (created_at DESC);
CREATE INDEX IF NOT EXISTS idx_leaves_department_status ON leave_applications (department, status);
CREATE INDEX IF NOT EXISTS idx_leaves_token_id ON leave_applications (token_id);
CREATE INDEX IF NOT EXISTS idx_leaves_emp_id ON leave_applications (emp_id);
CREATE INDEX IF NOT EXISTS idx_leaves_approved_dates ON leave_applications (status, start_date, end_date);