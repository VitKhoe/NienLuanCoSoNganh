// @ts-check
// Bộ test E2E chấm điểm đồ án (5 kịch bản theo rubric.md).
// Chạy: npx playwright test tests/grading --reporter=list
// Kết quả chi tiết ghi ra: test-results/grading-results.json + ảnh chụp mobile.

import { test, expect } from '@playwright/test';
import fs from 'node:fs';
import path from 'node:path';

const BASE_URL = process.env.BASE_URL || 'https://localhost:8089';
const OUT_DIR = path.join(process.cwd(), 'grading-output'); // không dùng test-results/ vì Playwright xóa thư mục này mỗi lần chạy
fs.mkdirSync(OUT_DIR, { recursive: true });

const stamp = Date.now().toString().slice(-7);
const USER = {
  username: `grader_${stamp}`,
  email: `grader_${stamp}@test.local`,
  password: 'TestPass@2026'
};
const PROJECT = `Du An Cham Diem E2E ${stamp}`;
const PROJECT_UPDATED = `${PROJECT} Updated`;

const results = { user: USER, startedAt: new Date().toISOString(), tests: {} };
function record(group, key, value) {
  results.tests[group] = results.tests[group] || {};
  results.tests[group][key] = value;
  fs.writeFileSync(path.join(OUT_DIR, 'grading-results.json'), JSON.stringify(results, null, 2));
}

test.use({ baseURL: BASE_URL, ignoreHTTPSErrors: true });
test.describe.configure({ mode: 'serial' });

/** @type {import('@playwright/test').Page} */
let page;
/** @type {import('@playwright/test').BrowserContext} */
let context;
const pageErrors = [];
const dialogs = [];
const apiErrors = [];

test.beforeAll(async ({ browser }) => {
  context = await browser.newContext({ baseURL: BASE_URL, ignoreHTTPSErrors: true });
  page = await context.newPage();
  page.on('pageerror', (e) => pageErrors.push(`${page.url()} :: ${e.message}`));
  page.on('dialog', async (d) => { dialogs.push(`${d.type()}: ${d.message()}`); await d.accept(); });
  page.on('response', (r) => {
    if (r.url().includes('/api/') && r.status() >= 400) apiErrors.push(`${r.status()} ${r.request().method()} ${r.url()}`);
  });
});

test.afterAll(async () => {
  results.pageErrors = pageErrors;
  results.dialogs = dialogs;
  results.apiErrors = apiErrors;
  results.finishedAt = new Date().toISOString();
  fs.writeFileSync(path.join(OUT_DIR, 'grading-results.json'), JSON.stringify(results, null, 2));
  await context?.close();
});

async function authMessage() {
  const el = page.locator('#authMessage');
  return (await el.isVisible()) ? (await el.innerText()).trim() : '';
}
async function visibleFeedback(formSel) {
  return page.locator(`${formSel} .invalid-feedback`).evaluateAll((els) =>
    els.filter((e) => getComputedStyle(e).display !== 'none').map((e) => e.textContent.trim()));
}
const looksRaw = (t) => /stack|at \w+ \(|ER_|SQL|TypeError|Lỗi server$|<html/i.test(t || '');

// =====================================================================
// TEST 1 — VALIDATION
// =====================================================================
test('Test 1 — Validation đăng nhập / đăng ký', async () => {
  await context.clearCookies();
  await page.goto('/login_signup.html');

  // 1a. Đăng nhập bỏ trống
  await page.click('#btnLogin');
  const fbEmpty = await visibleFeedback('#formLogin');
  record('test1_validation', 'login_empty', { feedback: fbEmpty, authMessage: await authMessage(), url: page.url() });

  // 1b. Email sai định dạng
  await page.fill('#loginEmail', 'abc-invalid-email');
  await page.fill('#loginPassword', '123');
  await page.click('#btnLogin');
  record('test1_validation', 'login_bad_email', { feedback: await visibleFeedback('#formLogin'), authMessage: await authMessage() });

  // 1c. Sai thông tin đăng nhập
  await page.fill('#loginEmail', 'nonexistent_grader@example.com');
  await page.fill('#loginPassword', 'wrongpass');
  const [loginRes] = await Promise.all([
    page.waitForResponse((r) => r.url().endsWith('/login')),
    page.click('#btnLogin')
  ]);
  await page.waitForTimeout(400);
  const wrongMsg = await authMessage();
  record('test1_validation', 'login_wrong_credentials', { status: loginRes.status(), authMessage: wrongMsg, rawErrorShown: looksRaw(wrongMsg) });

  // 1d. Đăng ký bỏ trống
  await page.click('#tab-signup');
  await page.click('#btnSignup');
  record('test1_validation', 'signup_empty', { feedback: await visibleFeedback('#formSignup') });

  // 1e. Đăng ký dữ liệu sai (username ngắn, email sai, mật khẩu ngắn)
  await page.fill('#signupUsername', 'ab');
  await page.fill('#signupEmail', 'bad-email');
  await page.fill('#signupPassword', '123');
  await page.fill('#signupConfirm', '456');
  await page.click('#btnSignup');
  record('test1_validation', 'signup_invalid_fields', { feedback: await visibleFeedback('#formSignup'), authMessage: await authMessage() });

  // 1f. Đăng ký hợp lệ nhưng nhập lại mật khẩu không khớp
  await page.fill('#signupUsername', 'valid_user_x');
  await page.fill('#signupEmail', 'valid_x@test.local');
  await page.fill('#signupPassword', 'abcdef1');
  await page.fill('#signupConfirm', 'abcdef2');
  await page.click('#btnSignup');
  const mismatch = await authMessage();
  record('test1_validation', 'signup_confirm_mismatch', { authMessage: mismatch });

  // 1g. Validation phía server (gửi thẳng API, bỏ qua kiểm tra HTML5)
  const apiCases = {
    signup_bad_email: await page.request.post('/signup', { data: { username: 'abc', email: 'bad', password: '123456' } }),
    signup_short_pw: await page.request.post('/signup', { data: { username: 'abc', email: 'a@b.co', password: '1' } }),
    login_empty: await page.request.post('/login', { data: {} }),
    login_not_json: await page.request.post('/login', { data: 'not-json', headers: { 'Content-Type': 'application/json' } })
  };
  const server = {};
  for (const [k, r] of Object.entries(apiCases)) {
    const body = await r.text();
    server[k] = { status: r.status(), body: body.slice(0, 160), rawError: looksRaw(body) || r.status() >= 500 };
  }
  record('test1_validation', 'server_side', server);

  expect(wrongMsg.length, 'Phải có thông báo khi sai thông tin đăng nhập').toBeGreaterThan(0);
  expect(mismatch).toContain('không khớp');
});

// =====================================================================
// TEST 2 — ĐĂNG KÝ + ĐĂNG NHẬP
// =====================================================================
test('Test 2 — Đăng ký tài khoản mới và đăng nhập', async () => {
  await page.goto('/login_signup.html');
  await page.click('#tab-signup');
  await page.fill('#signupUsername', USER.username);
  await page.fill('#signupEmail', USER.email);
  await page.fill('#signupPassword', USER.password);
  await page.fill('#signupConfirm', USER.password);
  const [signupRes] = await Promise.all([
    page.waitForResponse((r) => r.url().endsWith('/signup')),
    page.click('#btnSignup')
  ]);
  await page.waitForTimeout(400);
  const signupMsg = await authMessage();
  record('test2_auth', 'signup', { status: signupRes.status(), message: signupMsg });

  await page.fill('#loginEmail', USER.email);
  await page.fill('#loginPassword', USER.password);
  await Promise.all([
    page.waitForURL((u) => u.pathname === '/', { timeout: 15000 }).catch(() => {}),
    page.click('#btnLogin')
  ]);
  const cookies = await context.cookies();
  const sid = cookies.find((c) => c.name === 'sid');
  const me = await page.request.get('/api/me');
  record('test2_auth', 'login', {
    urlAfterLogin: page.url(),
    sidCookie: sid ? { httpOnly: sid.httpOnly, secure: sid.secure, sameSite: sid.sameSite } : null,
    apiMeStatus: me.status()
  });

  expect(signupRes.status()).toBe(201);
  expect(new URL(page.url()).pathname).toBe('/');
  expect(me.status()).toBe(200);
});

// =====================================================================
// TEST 3 — CRUD DỰ ÁN + TÌM KIẾM
// =====================================================================
test('Test 3 — CRUD dự án + tìm kiếm', async () => {
  test.setTimeout(180000);
  page.setDefaultTimeout(8000);
  const steps = {};
  // Đảm bảo localStorage có currentUserId trước khi vào pj_detail
  await page.goto('/');
  await page.waitForTimeout(800);
  await page.goto('/pj_detail.html');
  await page.waitForTimeout(1500);

  // CREATE
  try {
    await page.click('#btnOpenCreateModal');
    await page.fill('#tenDuAn', PROJECT);
    await page.fill('#moTa', 'Mo ta ban dau E2E');
    const resP = page.waitForResponse((r) => r.url().endsWith('/api/projects') && r.request().method() === 'POST', { timeout: 15000 });
    let clickNote = 'normal click ok';
    try {
      await page.locator('#formCreateProject [type=submit]').click({ timeout: 5000 });
    } catch (e) {
      // Ghi lại lý do người dùng thật cũng không bấm được (bị phần tử khác che…), rồi gửi form trực tiếp để tiếp tục kiểm thử
      clickNote = 'CLICK BLOCKED: ' + String(e.message).split('\n').filter((l) => /intercepts|not visible|outside|waiting/i.test(l)).slice(0, 3).join(' | ');
      await page.evaluate(() => document.getElementById('formCreateProject').requestSubmit());
    }
    const res = await resP;
    await page.waitForTimeout(1500);
    const modalStillOpen = await page.locator('#createProjectModal').isVisible();
    const inList = await page.locator('#projectList .project-item', { hasText: PROJECT }).count();
    await page.reload();
    await page.waitForTimeout(2000);
    const inListAfterReload = await page.locator('#projectList .project-item', { hasText: PROJECT }).count();
    steps.create = {
      clickNote, status: res.status(), modalStillOpenAfterSave: modalStillOpen,
      shownInListWithoutReload: inList > 0, shownInListAfterReload: inListAfterReload > 0,
      pass: res.status() === 201 && inListAfterReload > 0
    };
  } catch (e) { steps.create = { pass: false, error: String(e.message).slice(0, 200) }; }

  // READ
  try {
    await page.locator('#projectList .project-item', { hasText: PROJECT }).first().click();
    await page.waitForTimeout(1200);
    const title = await page.locator('#projectDetailPanel h3').first().innerText();
    steps.read = { detailTitle: title, pass: title.includes(PROJECT) };
  } catch (e) { steps.read = { pass: false, error: String(e.message).slice(0, 200) }; }

  // UPDATE
  try {
    await page.locator('#projectDetailPanel button', { hasText: 'Sửa' }).first().click();
    await page.waitForTimeout(400);
    const editVisible = await page.locator('#editProjectModal').isVisible();
    await page.fill('#edit_tenDuAn', PROJECT_UPDATED);
    await page.fill('#edit_moTa', 'Mo ta da cap nhat E2E');
    const resP = page.waitForResponse((r) => /\/api\/projects\/\d+$/.test(r.url()) && r.request().method() === 'PUT', { timeout: 15000 });
    let clickNote = 'normal click ok';
    try { await page.locator('#formEditProject [type=submit]').click({ timeout: 5000 }); }
    catch (e) { clickNote = 'CLICK BLOCKED'; await page.evaluate(() => document.getElementById('formEditProject').requestSubmit()); }
    const res = await resP;
    steps.update_click = clickNote;
    await page.waitForTimeout(1200);
    await page.reload();
    await page.waitForTimeout(2000);
    const persisted = await page.locator('#projectList .project-item', { hasText: PROJECT_UPDATED }).count();
    steps.update = { editModalVisible: editVisible, status: res.status(), persistedAfterReload: persisted > 0, pass: res.ok() && persisted > 0 };
  } catch (e) { steps.update = { pass: false, error: String(e.message).slice(0, 200) }; }

  // SEARCH trên trang "Dự án của tôi" (pj_detail.html)
  try {
    const errsBefore = pageErrors.length;
    const total = await page.locator('#projectList .project-item').count();
    await page.fill('#searchProjectInput', 'E2E Updated');
    await page.waitForTimeout(500);
    const afterMatch = await page.locator('#projectList .project-item').count();
    await page.fill('#searchProjectInput', 'khong_ton_tai_999');
    await page.waitForTimeout(500);
    const afterNoMatch = await page.locator('#projectList .project-item').count();
    const newErrors = pageErrors.slice(errsBefore);
    await page.fill('#searchProjectInput', '');
    steps.search_pj_detail = {
      totalBefore: total, afterMatchKeyword: afterMatch, afterNoMatchKeyword: afterNoMatch,
      jsErrors: newErrors, pass: newErrors.length === 0 && afterNoMatch === 0 && afterMatch >= 1
    };
  } catch (e) { steps.search_pj_detail = { pass: false, error: String(e.message).slice(0, 200) }; }

  // SEARCH trên trang "WorkSpaces" (duan.html) để đối chứng
  try {
    await page.goto('/duan.html');
    await page.waitForTimeout(1800);
    const errsBefore = pageErrors.length;
    await page.fill('#searchProjectInput', 'E2E Updated');
    await page.waitForTimeout(500);
    const afterMatch = await page.locator('#projectList .project-item', { hasText: PROJECT_UPDATED }).count();
    await page.fill('#searchProjectInput', 'khong_ton_tai_999');
    await page.waitForTimeout(500);
    const emptyText = (await page.locator('#projectList').innerText()).trim();
    steps.search_duan = { matchFound: afterMatch > 0, emptyStateText: emptyText.slice(0, 80), jsErrors: pageErrors.slice(errsBefore), pass: afterMatch > 0 && /Không tìm thấy/.test(emptyText) };
  } catch (e) { steps.search_duan = { pass: false, error: String(e.message).slice(0, 200) }; }

  // DELETE
  try {
    await page.goto('/pj_detail.html');
    await page.waitForTimeout(2000);
    await page.locator('#projectList .project-item', { hasText: PROJECT_UPDATED }).first().click();
    await page.waitForTimeout(1200);
    const [res] = await Promise.all([
      page.waitForResponse((r) => /\/api\/projects\/\d+$/.test(r.url()) && r.request().method() === 'DELETE'),
      page.locator('#projectDetailPanel button', { hasText: 'Xóa' }).first().click()
    ]);
    await page.waitForTimeout(800);
    await page.reload();
    await page.waitForTimeout(2000);
    const still = await page.locator('#projectList .project-item', { hasText: PROJECT }).count();
    steps.delete = { status: res.status(), goneAfterReload: still === 0, pass: res.ok() && still === 0 };
  } catch (e) { steps.delete = { pass: false, error: String(e.message).slice(0, 200) }; }

  record('test3_crud', 'steps', steps);
});

// =====================================================================
// TEST 4 — PHÂN QUYỀN
// =====================================================================
test('Test 4 — Phân quyền truy cập', async () => {
  // 4a. User thường vào trang admin
  await page.goto('/admin.html');
  await page.waitForTimeout(1500);
  const asUser = {
    url: page.url(),
    message: (await page.locator('#adminMsg').isVisible()) ? await page.locator('#adminMsg').innerText() : '',
    statsCards: await page.locator('#statsCards > *').count(),
    userRows: await page.locator('#userTable tbody tr').count(),
    adminUsersApi: (await page.request.get('/api/admin/users')).status()
  };
  record('test4_authz', 'regular_user_admin_page', asUser);

  // 4b. Đăng xuất
  await page.request.post('/logout');
  await context.clearCookies();

  const loggedOut = {};
  for (const p of ['/admin.html', '/pj_detail.html', '/account.html', '/']) {
    await page.goto(p);
    await page.waitForTimeout(1500);
    loggedOut[p] = { finalUrl: new URL(page.url()).pathname };
  }
  const adminNoExt = await page.request.get('/admin');
  loggedOut['/admin'] = { status: adminNoExt.status() };
  for (const api of ['/api/statistics', '/api/activity-log', '/api/admin/users', '/api/me', '/api/projects', '/api/posts']) {
    const r = await page.request.get(api);
    const body = await r.text();
    loggedOut[api] = { status: r.status(), dataExposed: r.status() === 200, sample: body.slice(0, 120) };
  }
  record('test4_authz', 'logged_out', loggedOut);
});

// =====================================================================
// TEST 5 — RESPONSIVE 375x812
// =====================================================================
test('Test 5 — Responsive mobile 375x812', async () => {
  await page.setViewportSize({ width: 375, height: 812 });
  const measure = async (name) => {
    await page.waitForTimeout(1500);
    const m = await page.evaluate(() => {
      const vw = window.innerWidth;
      const offenders = [...document.querySelectorAll('body *')]
        .filter((el) => { const r = el.getBoundingClientRect(); return r.width > 0 && r.right > vw + 2; })
        .slice(0, 5)
        .map((el) => `${el.tagName.toLowerCase()}${el.id ? '#' + el.id : ''}${el.className && typeof el.className === 'string' ? '.' + el.className.trim().split(/\s+/).slice(0, 2).join('.') : ''} (right=${Math.round(el.getBoundingClientRect().right)})`);
      const toggler = document.querySelector('.navbar-toggler');
      return {
        innerWidth: vw,
        scrollWidth: document.documentElement.scrollWidth,
        horizontalOverflow: document.documentElement.scrollWidth > vw + 1,
        navbarTogglerVisible: !!toggler && getComputedStyle(toggler).display !== 'none',
        offenders
      };
    });
    await page.screenshot({ path: path.join(OUT_DIR, `mobile_${name}.png`), fullPage: false });
    return m;
  };

  const r = {};
  await page.goto('/login_signup.html');
  r.login_signup = await measure('login_signup');

  await page.request.post('/login', { data: { email: USER.email, password: USER.password } });
  for (const [name, p] of [['home', '/'], ['pj_detail', '/pj_detail.html'], ['account', '/account.html'], ['duan', '/duan.html'], ['admin', '/admin.html']]) {
    await page.goto(p);
    r[name] = await measure(name);
  }

  // Thử bấm nút menu thu gọn trên trang chủ
  await page.goto('/');
  await page.waitForTimeout(1000);
  const toggler = page.locator('.navbar-toggler').first();
  if (await toggler.isVisible()) {
    await toggler.click();
    await page.waitForTimeout(600);
    r.home_toggler_opens_menu = await page.locator('#mainNavbar').isVisible();
  } else {
    r.home_toggler_opens_menu = 'toggler not visible';
  }
  record('test5_responsive', 'pages', r);
});
