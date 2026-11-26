// Trang đăng nhập / đăng ký (views/login_signup.html)

import { login, signup, fetchMe, ApiError } from './api.js';
import { showMessage } from './ui.js';

const getEl = (id) => document.getElementById(id);

// Hiện lỗi từ server (không thêm tiền tố "Lỗi Server") hoặc lỗi mạng
function showError(error) {
  const text = error instanceof ApiError ? error.message : 'Không thể kết nối tới Server!';
  showMessage(getEl('authMessage'), text, 'error');
}

// Hiển thị / ẩn trạng thái loading (spinner) trên nút submit
function setLoading(button, isLoading) {
  if (!button) return;
  const spinner = button.querySelector('.spinner-border');
  const label = button.querySelector('.btn-login-label, .btn-signup-label, span[class$="-label"]');
  if (isLoading) {
    button.disabled = true;
    button.setAttribute('aria-busy', 'true');
    if (spinner) spinner.classList.remove('d-none');
    if (label) label.textContent = '';
  } else {
    button.disabled = false;
    button.removeAttribute('aria-busy');
    if (spinner) spinner.classList.add('d-none');
    if (label) {
      if (label.classList.contains('btn-login-label')) label.textContent = 'Đăng nhập';
      if (label.classList.contains('btn-signup-label')) label.textContent = 'Tạo tài khoản';
    }
  }
}

// Chuyển giữa tab "Đăng nhập" và "Đăng ký"
function showTab(name) {
  document.querySelectorAll('[data-tab]').forEach((tab) => {
    tab.classList.toggle('is-active', tab.dataset.tab === name);
  });
  getEl('formLogin').hidden = name !== 'login';
  getEl('formSignup').hidden = name !== 'signup';
  showMessage(getEl('authMessage'), '');
}

function initTabs() {
  document.querySelectorAll('[data-tab]').forEach((tab) => {
    tab.addEventListener('click', () => showTab(tab.dataset.tab));
  });

  // Link "Đã có tài khoản? Đăng nhập" ở form đăng ký
  const linkToLogin = document.querySelector('a[data-tab="login"]');
  if (linkToLogin) {
    linkToLogin.addEventListener('click', (e) => {
      e.preventDefault();
      showTab('login');
    });
  }
}

function initLoginForm() {
  const form = getEl('formLogin');
  const btn = getEl('btnLogin');

  form.addEventListener('submit', async (e) => {
    e.preventDefault();

    // HTML5 validation
    if (!form.checkValidity()) {
      e.stopPropagation();
      form.classList.add('was-validated');
      return;
    }

    setLoading(btn, true);
    showMessage(getEl('authMessage'), '');

    try {
      await login({
        email: getEl('loginEmail').value.trim(),
        password: getEl('loginPassword').value
      });
      window.location.href = '/'; // vào trang chủ
    } catch (error) {
      showError(error);
    } finally {
      setLoading(btn, false);
    }
  });
}

function initSignupForm() {
  const form = getEl('formSignup');
  const btn = getEl('btnSignup');

  form.addEventListener('submit', async (e) => {
    e.preventDefault();

    // HTML5 validation
    if (!form.checkValidity()) {
      e.stopPropagation();
      form.classList.add('was-validated');
      return;
    }

    const password = getEl('signupPassword').value;
    if (password !== getEl('signupConfirm').value) {
      showMessage(getEl('authMessage'), 'Mật khẩu nhập lại không khớp', 'error');
      getEl('signupConfirm').focus();
      return;
    }

    setLoading(btn, true);
    showMessage(getEl('authMessage'), '');

    try {
      await signup({
        username: getEl('signupUsername').value.trim(),
        email: getEl('signupEmail').value.trim(),
        password
      });

      form.reset();
      form.classList.remove('was-validated');
      showTab('login');
      getEl('loginEmail').value = getEl('signupEmail').value.trim();
      showMessage(getEl('authMessage'), 'Đăng ký thành công, hãy đăng nhập.', 'success');
    } catch (error) {
      showError(error);
    } finally {
      setLoading(btn, false);
    }
  });
}

// Đã đăng nhập rồi thì không cần ở trang này nữa
async function redirectIfLoggedIn() {
  try {
    await fetchMe();
    window.location.replace('/');
  } catch {
    // chưa đăng nhập (hoặc server lỗi): ở lại trang đăng nhập
  }
}

initTabs();
initLoginForm();
initSignupForm();
redirectIfLoggedIn();
