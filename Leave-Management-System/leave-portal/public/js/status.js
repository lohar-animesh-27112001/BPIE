const searchInput = document.getElementById('searchInput');
const statusFilter = document.getElementById('statusFilter');
const cardsContainer = document.getElementById('cardsContainer');
const pagination = document.getElementById('pagination');

let currentPage = 1;
let debounceTimer = null;

async function fetchStatusLeaves(page = 1) {
  currentPage = page;
  cardsContainer.innerHTML = `<div class="empty-state">Loading leave records...</div>`;

  const params = new URLSearchParams({
    page: String(page),
    search: searchInput.value.trim(),
    status: statusFilter.value
  });

  try {
    const res = await fetch(`${API_BASE}/api/leaves?${params}`);
    const data = await res.json();
    if (!res.ok) throw new Error(data.error || 'Failed to fetch records.');

    renderCards(data.items);
    renderPagination(data.page, data.totalPages, data.total);
  } catch (err) {
    cardsContainer.innerHTML = `<div class="alert show alert-error">${escapeHtml(err.message)}</div>`;
  }
}

function renderCards(items) {
  if (!items.length) {
    cardsContainer.innerHTML = `<div class="empty-state">No leave applications match your search or filter.</div>`;
    return;
  }

  cardsContainer.innerHTML = items.map((item) => {
    const docLink = item.document_name
      ? `<a href="${API_BASE}/api/leaves/${encodeURIComponent(item.token_id)}/document" target="_blank" rel="noopener">${escapeHtml(item.document_name)} (View)</a>`
      : 'None';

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
              <strong>Leave Chosen:</strong> ${escapeHtml(item.leave_type)} (${escapeHtml(item.department)}) &nbsp;|&nbsp;
              <strong>Dates:</strong> ${formatDate(item.start_date)} – ${formatDate(item.end_date)} &nbsp;|&nbsp;
              <strong>Total:</strong> ${item.total_days} Day(s)
            </div>
          </div>
          <div class="card-actions">
            <span class="status-badge status-${escapeHtml(item.status)}">${escapeHtml(displayStatusLabel(item.status))}</span>
          </div>
        </div>
        <div class="card-footer">
          <div><strong>Remarks:</strong> ${escapeHtml(item.remarks)}</div>
          <div><strong>Uploaded Document:</strong> ${docLink}</div>
        </div>
      </article>
    `;
  }).join('');
}

function renderPagination(page, totalPages, total) {
  pagination.innerHTML = `
    <button type="button" class="btn btn-outline" id="prevBtn" ${page <= 1 ? 'disabled' : ''}>← Prev</button>
    <span>Page <strong>${page}</strong> of <strong>${totalPages}</strong> (${total} total)</span>
    <button type="button" class="btn btn-outline" id="nextBtn" ${page >= totalPages ? 'disabled' : ''}>Next →</button>
  `;

  document.getElementById('prevBtn').addEventListener('click', () => fetchStatusLeaves(page - 1));
  document.getElementById('nextBtn').addEventListener('click', () => fetchStatusLeaves(page + 1));
}

searchInput.addEventListener('input', () => {
  clearTimeout(debounceTimer);
  debounceTimer = setTimeout(() => fetchStatusLeaves(1), 300);
});

statusFilter.addEventListener('change', () => fetchStatusLeaves(1));

fetchStatusLeaves(1);