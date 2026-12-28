async function loadConfirmation() {
  const container = document.getElementById('receiptContainer');
  const params = new URLSearchParams(window.location.search);
  const token = params.get('token');

  if (!token) {
    container.innerHTML = `<div class="alert show alert-error">No Token ID found in URL.</div>`;
    return;
  }

  try {
    const res = await fetch(`${API_BASE}/api/leaves/${encodeURIComponent(token)}`);
    const data = await res.json();
    if (!res.ok) throw new Error(data.error || 'Could not load receipt.');

    const docHtml = data.document_name
      ? `<a href="${API_BASE}/api/leaves/${encodeURIComponent(data.token_id)}/document" target="_blank" rel="noopener">${escapeHtml(data.document_name)}</a>`
      : 'None';

    container.innerHTML = `
      <h1 style="color:#15803d;">✓ Leave Application Submitted Successfully!</h1>
      <p style="text-align:center; color:#4b5563;">Save your unique Token ID below to track your approval status.</p>

      <div class="token-box">
        <span>Unique Token ID:</span>
        <span class="token-value" id="tokenText">${escapeHtml(data.token_id)}</span>
        <button type="button" id="copyBtn" class="btn btn-primary">Copy Token ID</button>
      </div>

      <table class="receipt-table">
        <tr><th>Employee Name & Title</th><td>${escapeHtml(data.employee_name)} (${escapeHtml(data.employee_title)})</td></tr>
        <tr><th>Employee ID</th><td>${escapeHtml(data.emp_id)}</td></tr>
        <tr><th>Academic Wing</th><td>${escapeHtml(data.department)}</td></tr>
        <tr><th>Leave Category</th><td>${escapeHtml(data.leave_type)}</td></tr>
        <tr><th>Leave Dates</th><td>${formatDate(data.start_date)} to ${formatDate(data.end_date)} (<strong>${data.total_days} Day(s)</strong>)</td></tr>
        <tr><th>Current Status</th><td><span class="status-badge status-${escapeHtml(data.status)}">${escapeHtml(displayStatusLabel(data.status))}</span></td></tr>
        <tr><th>Remarks</th><td>${escapeHtml(data.remarks)}</td></tr>
        <tr><th>Uploaded Document</th><td>${docHtml}</td></tr>
      </table>
    `;

    const copyBtn = document.getElementById('copyBtn');
    copyBtn.addEventListener('click', async () => {
      await navigator.clipboard.writeText(data.token_id);
      copyBtn.textContent = 'Copied!';
      setTimeout(() => { copyBtn.textContent = 'Copy Token ID'; }, 2000);
    });
  } catch (err) {
    container.innerHTML = `<div class="alert show alert-error">${escapeHtml(err.message)}</div>`;
  }
}

loadConfirmation();