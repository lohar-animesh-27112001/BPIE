const searchInput = document.getElementById('searchInput');
const statusFilter = document.getElementById('statusFilter');
const adminBadge = document.getElementById('adminBadge');
const logoutBtn = document.getElementById('logoutBtn');
const alertBox = document.getElementById('alertBox');
const cardsContainer = document.getElementById('cardsContainer');
const pagination = document.getElementById('pagination');

let currentPage = 1;
let debounceTimer = null;

async function checkSession() {
  const res = await fetch(`${API_BASE}/api/admin/me`, { credentials: 'include' });
  if (!res.ok) {
    window.location.href = 'admin-login.html';
    return false;
  }
  const admin = await res.json();
  adminBadge.textContent = `${admin.department} Admin (${admin.username})`;
  return true;
}

async function fetchAdminLeaves(page = 1) {
  currentPage = page;
  cardsContainer.innerHTML = `<div class="empty-state">Loading applications...</div>`;

  const params = new URLSearchParams({
    page: String(page),
    search: searchInput.value.trim(),
    status: statusFilter.value
  });

  try {
    const res = await fetch(`${API_BASE}/api/admin/leaves?${params}`, { credentials: 'include' });
    if (res.status === 401) {
      window.location.href = 'admin-login.html';
      return;
    }
    const data = await res.json();
    if (!res.ok) throw new Error(data.error || 'Failed to load leave records.');

    renderAdminCards(data.items);
    renderPagination(data.page, data.totalPages, data.total);
  } catch (err) {
    showAlert(alertBox, err.message);
  }
}

function renderAdminCards(items) {
  if (!items.length) {
    cardsContainer.innerHTML = `<div class="empty-state">No leave applications found for your department.</div>`;
    return;
  }

  cardsContainer.innerHTML = items.map((item) => {
    const docLink = item.document_name
      ? `<a href="${API_BASE}/api/leaves/${encodeURIComponent(item.token_id)}/document" target="_blank" rel="noopener">${escapeHtml(item.document_name)} (View)</a>`
      : 'None';

    const rightControls = item.status === 'Pending'
      ? `
        <button type="button" class="btn btn-accept action-btn" data-token="${escapeHtml(item.token_id)}" data-action="Approved">Accepted</button>
        <button type="button" class="btn btn-reject action-btn" data-token="${escapeHtml(item.token_id)}" data-action="Rejected">Rejected</button>
      `
      : `<span class="status-badge status-${escapeHtml(item.status)}">${escapeHtml(displayStatusLabel(item.status))}</span>`;

    return `
      <article class="leave-card">
        <div class="card-main">
          <div class="card-info">
            <div class="card-line">
              <strong>Token ID:</strong> ${escapeHtml(item.token_id)} &nbsp;|&nbsp;
              <strong>Emp ID:</strong> ${escapeHtml(item.emp_id)} &nbsp;|&nbsp;
              <strong>Name:</strong> ${escapeHtml(item.employee_name)} (${escapeHtml(item.employee_title)})
            </div>
            <div class="card-line">
              <strong>Leave Chosen:</strong> ${escapeHtml(item.leave_type)} &nbsp;|&nbsp;
              <strong>Dates:</strong> ${formatDate(item.start_date)} – ${formatDate(item.end_date)} &nbsp;|&nbsp;
              <strong>Total:</strong> ${item.total_days} Day(s)
            </div>
          </div>
          <div class="card-actions">${rightControls}</div>
        </div>
        <div class="card-footer">
          <div><strong>Remarks:</strong> ${escapeHtml(item.remarks)}</div>
          <div><strong>Document:</strong> ${docLink}</div>
        </div>
      </article>
    `;
  }).join('');

  document.querySelectorAll('.action-btn').forEach((btn) => {
    btn.addEventListener('click', () => handleDecision(btn.dataset.token, btn.dataset.action, btn));
  });
}

async function handleDecision(tokenId, action, btnEl) {
  hideAlert(alertBox);
  const label = action === 'Approved' ? 'Accept' : 'Reject';

  // 1-Time Confirmation Dialog
  const confirmed = window.confirm(`Are you sure to ${label} leave application ${tokenId}?`);
  if (!confirmed) return;

  btnEl.disabled = true;
  btnEl.textContent = 'Saving...';

  try {
    const res = await fetch(`${API_BASE}/api/admin/leaves/${encodeURIComponent(tokenId)}`, {
      method: 'PATCH',
      headers: { 'Content-Type': 'application/json' },
      credentials: 'include',
      body: JSON.stringify({ action })
    });
    const data = await res.json();
    if (!res.ok) throw new Error(data.error || 'Action failed.');

    let msg = data.message;
    if (action === 'Approved' && data.emailStatus === 'failed') {
      msg = 'Leave Accepted in database, but approval email failed to send. Check SMTP settings.';
    }
    showAlert(alertBox, msg, data.emailStatus === 'failed' ? 'error' : 'success');
    fetchAdminLeaves(currentPage);
  } catch (err) {
    showAlert(alertBox, err.message);
    btnEl.disabled = false;
    btnEl.textContent = action === 'Approved' ? 'Accepted' : 'Rejected';
  }
}

function renderPagination(page, totalPages, total) {
  pagination.innerHTML = `
    <button type="button" class="btn btn-outline" id="prevBtn" ${page <= 1 ? 'disabled' : ''}>← Prev</button>
    <span>Page <strong>${page}</strong> of <strong>${totalPages}</strong> (${total} total)</span>
    <button type="button" class="btn btn-outline" id="nextBtn" ${page >= totalPages ? 'disabled' : ''}>Next →</button>
  `;

  document.getElementById('prevBtn').addEventListener('click', () => fetchAdminLeaves(page - 1));
  document.getElementById('nextBtn').addEventListener('click', () => fetchAdminLeaves(page + 1));
}

logoutBtn.addEventListener('click', async () => {
  await fetch(`${API_BASE}/api/admin/logout`, { method: 'POST', credentials: 'include' });
  window.location.href = 'admin-login.html';
});

searchInput.addEventListener('input', () => {
  clearTimeout(debounceTimer);
  debounceTimer = setTimeout(() => fetchAdminLeaves(1), 300);
});

statusFilter.addEventListener('change', () => fetchAdminLeaves(1));

(async () => {
  if (await checkSession()) {
    fetchAdminLeaves(1);
  }
})();