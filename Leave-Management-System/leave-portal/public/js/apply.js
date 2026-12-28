const form = document.getElementById('leaveForm');
const alertBox = document.getElementById('alertBox');
const startDateInput = document.getElementById('startDate');
const endDateInput = document.getElementById('endDate');
const daysCounter = document.getElementById('daysCounter');
const docInput = document.getElementById('document');
const emailInput = document.getElementById('email');
const getOtpBtn = document.getElementById('getOtpBtn');
const otpSection = document.getElementById('otpSection');
const otpInput = document.getElementById('otpInput');
const verifyOtpBtn = document.getElementById('verifyOtpBtn');
const verifiedNotice = document.getElementById('verifiedNotice');
const submitBtn = document.getElementById('submitBtn');

let isOtpVerified = false;
let cooldownTimer = null;

function updateDayCounter() {
  const s = startDateInput.value;
  const e = endDateInput.value;
  if (!s || !e) {
    daysCounter.style.display = 'none';
    return;
  }
  const diff = Math.floor((Date.parse(e) - Date.parse(s)) / 86400000) + 1;
  if (diff < 1) {
    daysCounter.style.display = 'inline-block';
    daysCounter.textContent = 'Invalid date range (End date must be on or after Start date)';
    daysCounter.style.background = '#fee2e2';
    daysCounter.style.color = '#b91c1c';
  } else {
    daysCounter.style.display = 'inline-block';
    daysCounter.textContent = `Total Leave Duration: ${diff} Day(s)`;
    daysCounter.style.background = '#e0f2fe';
    daysCounter.style.color = '#075985';
  }
}

startDateInput.addEventListener('change', () => {
  endDateInput.min = startDateInput.value;
  updateDayCounter();
});
endDateInput.addEventListener('change', updateDayCounter);

docInput.addEventListener('change', () => {
  hideAlert(alertBox);
  const file = docInput.files[0];
  if (!file) return;
  if (file.size > 1024 * 1024) {
    showAlert(alertBox, 'Selected document exceeds 1 MB. Please choose a smaller file.');
    docInput.value = '';
  }
});

function startCooldown(seconds) {
  let remaining = seconds;
  getOtpBtn.disabled = true;
  getOtpBtn.textContent = `Resend (${remaining}s)`;
  clearInterval(cooldownTimer);
  cooldownTimer = setInterval(() => {
    remaining -= 1;
    if (remaining <= 0) {
      clearInterval(cooldownTimer);
      if (!isOtpVerified) {
        getOtpBtn.disabled = false;
        getOtpBtn.textContent = 'Resend OTP';
      }
    } else {
      getOtpBtn.textContent = `Resend (${remaining}s)`;
    }
  }, 1000);
}

getOtpBtn.addEventListener('click', async () => {
  hideAlert(alertBox);
  const email = emailInput.value.trim();
  if (!/^[^\s@]+@[^\s@]+\.[^\s@]+$/.test(email)) {
    return showAlert(alertBox, 'Please enter a valid Email ID before requesting an OTP.');
  }

  getOtpBtn.disabled = true;
  getOtpBtn.textContent = 'Sending...';

  try {
    const res = await fetch(`${API_BASE}/api/otp/send`, {
      method: 'POST',
      headers: { 'Content-Type': 'application/json' },
      body: JSON.stringify({ email })
    });
    const data = await res.json();
    if (!res.ok) throw new Error(data.error || 'Failed to send OTP.');

    otpSection.style.display = 'block';
    showAlert(alertBox, data.message, 'success');
    startCooldown(60);
  } catch (err) {
    getOtpBtn.disabled = false;
    getOtpBtn.textContent = 'Get OTP';
    showAlert(alertBox, err.message);
  }
});

verifyOtpBtn.addEventListener('click', async () => {
  hideAlert(alertBox);
  const email = emailInput.value.trim();
  const otp = otpInput.value.trim();
  if (!/^\d{6}$/.test(otp)) {
    return showAlert(alertBox, 'Please enter the exact 6-digit OTP.');
  }

  verifyOtpBtn.disabled = true;
  verifyOtpBtn.textContent = 'Verifying...';

  try {
    const res = await fetch(`${API_BASE}/api/otp/verify`, {
      method: 'POST',
      headers: { 'Content-Type': 'application/json' },
      body: JSON.stringify({ email, otp })
    });
    const data = await res.json();
    if (!res.ok) throw new Error(data.error || 'OTP verification failed.');

    isOtpVerified = true;
    clearInterval(cooldownTimer);
    emailInput.readOnly = true;
    getOtpBtn.disabled = true;
    getOtpBtn.textContent = 'Verified ✓';
    otpSection.style.display = 'none';
    verifiedNotice.style.display = 'block';
    submitBtn.disabled = false;
    showAlert(alertBox, 'OTP verified successfully! You may now submit your application.', 'success');
  } catch (err) {
    verifyOtpBtn.disabled = false;
    verifyOtpBtn.textContent = 'Verify OTP';
    showAlert(alertBox, err.message);
  }
});

form.addEventListener('submit', async (e) => {
  e.preventDefault();
  hideAlert(alertBox);

  if (!isOtpVerified) {
    return showAlert(alertBox, 'Please verify your Email OTP first.');
  }

  const selectedWing = document.querySelector('input[name="department"]:checked');
  if (!selectedWing) return showAlert(alertBox, 'Please select BTech, Polytechnic, or ITI.');

  const empId = document.getElementById('empId').value.trim();
  const empName = document.getElementById('empName').value.trim();
  const empTitle = document.getElementById('empTitle').value.trim();
  const startDate = startDateInput.value;
  const endDate = endDateInput.value;
  const leaveType = document.getElementById('leaveType').value;
  const remarks = document.getElementById('remarks').value.trim();
  const email = emailInput.value.trim();

  if (!empId || !empName || !empTitle || !startDate || !endDate || !leaveType || !remarks) {
    return showAlert(alertBox, 'Please fill in all mandatory fields.');
  }
  if (Date.parse(endDate) < Date.parse(startDate)) {
    return showAlert(alertBox, 'End Date cannot be earlier than Start Date.');
  }

  const formData = new FormData();
  formData.append('department', selectedWing.value);
  formData.append('emp_id', empId);
  formData.append('employee_name', empName);
  formData.append('employee_title', empTitle);
  formData.append('start_date', startDate);
  formData.append('end_date', endDate);
  formData.append('leave_type', leaveType);
  formData.append('remarks', remarks);
  formData.append('applicant_email', email);
  if (docInput.files[0]) {
    formData.append('document', docInput.files[0]);
  }

  submitBtn.disabled = true;
  submitBtn.textContent = 'Submitting...';

  try {
    const res = await fetch(`${API_BASE}/api/leaves`, {
      method: 'POST',
      body: formData
    });
    const data = await res.json();
    if (!res.ok) throw new Error(data.error || 'Submission failed.');

    window.location.href = `confirmation.html?token=${encodeURIComponent(data.token_id)}`;
  } catch (err) {
    submitBtn.disabled = false;
    submitBtn.textContent = 'Submit Application';
    showAlert(alertBox, err.message);
  }
});