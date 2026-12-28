const loginForm = document.getElementById('loginForm');
const alertBox = document.getElementById('alertBox');
const captchaQuestionEl = document.getElementById('captchaQuestion');
const captchaAnswerEl = document.getElementById('captchaAnswer');
const loginBtn = document.getElementById('loginBtn');

let currentCaptchaToken = '';

async function loadCaptcha() {
  try {
    const res = await fetch(`${API_BASE}/api/admin/captcha`);
    const data = await res.json();
    captchaQuestionEl.textContent = data.question;
    currentCaptchaToken = data.captchaToken;
    captchaAnswerEl.value = '';
  } catch {
    captchaQuestionEl.textContent = 'Error loading check';
  }
}

loginForm.addEventListener('submit', async (e) => {
  e.preventDefault();
  hideAlert(alertBox);

  const department = document.getElementById('department').value;
  const username = document.getElementById('username').value.trim();
  const password = document.getElementById('password').value;
  const captchaAnswer = captchaAnswerEl.value.trim();
  const website_url = document.getElementById('website_url').value;

  if (!department || !username || !password || !captchaAnswer) {
    return showAlert(alertBox, 'Please complete all fields including the security check.');
  }

  loginBtn.disabled = true;
  loginBtn.textContent = 'Signing in...';

  try {
    const res = await fetch(`${API_BASE}/api/admin/login`, {
      method: 'POST',
      headers: { 'Content-Type': 'application/json' },
      credentials: 'include',
      body: JSON.stringify({
        department,
        username,
        password,
        captchaAnswer,
        captchaToken: currentCaptchaToken,
        website_url
      })
    });
    const data = await res.json();
    if (!res.ok) throw new Error(data.error || 'Login failed.');

    window.location.href = 'admin-dashboard.html';
  } catch (err) {
    showAlert(alertBox, err.message);
    loginBtn.disabled = false;
    loginBtn.textContent = 'Log In';
    loadCaptcha();
  }
});

loadCaptcha();