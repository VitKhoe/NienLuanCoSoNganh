// @ts-check
// Bộ test E2E (Playwright) cho đồ án "Switch" — Web Quản lý Dự án & Mạng xã hội Việc làm.
// Chạy:  npx playwright test tests/e2e/full-flows.spec.js
// Server phải đang chạy (mặc định https://localhost:8089, dùng chứng chỉ tự ký).

import { test, expect } from '@playwright/test';

// ---------- Cấu hình (đọc từ env, có giá trị mặc định) ----------
const BASE_URL = process.env.BASE_URL || 'https://localhost:8089';
const TEST_EMAIL = process.env.TEST_EMAIL || 'admin@demo.com';
const TEST_PASSWORD = process.env.TEST_PASSWORD || 'demo-password-scrypt';
const ADMIN_EMAIL = process.env.ADMIN_EMAIL || 'admin@gmail.com';
const ADMIN_PASSWORD = process.env.ADMIN_PASSWORD || 'hashed_pwd_123';

test.use({
  baseURL: BASE_URL,
  ignoreHTTPSErrors: true, // chứng chỉ tự ký
});

// ---------- Bộ thu thập lỗi runtime / console / API ----------
let pageErrors = [];
let consoleErrors = [];
let apiErrors = [];

test.beforeEach(async ({ page }) => {
  pageErrors = [];
  consoleErrors = [];
  apiErrors = [];

  page.on('pageerror', (err) => pageErrors.push(String(err.message || err)));

  page.on('console', (msg) => {
    if (msg.type() === 'error') consoleErrors.push(msg.text());
  });

  page.on('response', (res) => {
    const url = res.url();
    if (url.includes('/api/') && res.status() >= 400) {
      apiErrors.push(`${res.status()} ${res.request().method()} ${url}`);
    }
  });
});

// Lọc lỗi console không phải lỗi ứng dụng (tài nguyên 404 như favicon/ảnh)
function meaningfulConsoleErrors() {
  return consoleErrors.filter(
    (t) => !/Failed to load resource|favicon|net::ERR_/.test(t),
  );
}

function assertNoRuntimeErrors() {
  expect(pageErrors, `pageerror: ${pageErrors.join(' | ')}`).toEqual([]);
  expect(meaningfulConsoleErrors(), `console.error: ${meaningfulConsoleErrors().join(' | ')}`).toEqual([]);
}

// ---------- Helper ----------
async function login(page, email, password) {
  const res = await page.request.post('/login', { data: { email, password } });
  expect(res.status(), `đăng nhập ${email} phải 200, nhận ${res.status()}`).toBe(200);
  return res.json();
}

// Tạo bài viết qua API, trả về idPost.
async function createPost(page, noiDung) {
  const res = await page.request.post('/api/posts', { data: { noiDung } });
  expect(res.status(), 'tạo bài viết phải 201').toBe(201);
  const body = await res.json();
  expect(body).toMatchObject({ success: true });
  expect(body.idPost).toBeGreaterThan(0);
  return body.idPost;
}

// Tạo dự án qua API, trả về idDuAn (đây cũng là endpoint mà createProjectNon_TT gọi tới).
async function createProject(page, tenDuAn) {
  const res = await page.request.post('/api/projects', {
    data: {
      tenDuAn,
      moTa: 'Dự án test E2E (tự dọn)',
      ngayBD: '2026-01-01',
      ngayKT: '2026-12-31',
      trangThai: 'not_started',
    },
  });
  expect(res.status(), 'tạo dự án phải 201').toBe(201);
  const body = await res.json();
  expect(body.idDuAn).toBeGreaterThan(0);
  return body.idDuAn;
}

// =====================================================================
// 1. ĐĂNG NHẬP & TRANG CHỦ
// =====================================================================
test.describe('Đăng nhập & trang chủ', () => {
  test('đăng nhập thiết lập cookie sid và avatar composer không vỡ', async ({ page }) => {
    await page.goto('/login_signup.html');
    await page.fill('#loginEmail', TEST_EMAIL);
    await page.fill('#loginPassword', TEST_PASSWORD);
    await Promise.all([
      page.waitForURL((url) => url.pathname === '/', { timeout: 15000 }),
      page.click('#btnLogin'),
    ]);

    // Cookie phiên sid phải tồn tại và bảo mật
    const cookies = await page.context().cookies();
    const sid = cookies.find((c) => c.name === 'sid');
    expect(sid, 'phải có cookie sid sau đăng nhập').toBeTruthy();
    expect(sid.httpOnly).toBe(true);
    expect(sid.sameSite).toBe('Lax');

    // Avatar ở ô composer phải hiển thị (kí tự đầu tên hoặc <img> hợp lệ)
    const avatar = page.locator('#composerAvatar');
    await expect(avatar).toBeVisible();
    const html = (await avatar.innerHTML()).trim();
    expect(html.length, 'avatar composer không được rỗng').toBeGreaterThan(0);

    assertNoRuntimeErrors();
  });

  test('mở/đóng modal tạo bài viết sạch backdrop và body', async ({ page }) => {
    await login(page, TEST_EMAIL, TEST_PASSWORD);
    await page.goto('/');

    await page.click('.composer-input[data-modal-open="createPostModal"]');
    const modal = page.locator('#createPostModal');
    await expect(modal).toHaveClass(/show/);
    await expect(modal).toHaveAttribute('aria-hidden', 'false');
    // Modal là CSS tự viết: backdrop tích hợp ngay trên .modal (theme.css), không có .modal-backdrop
    await expect(modal).toBeVisible();

    // Đóng bằng nút X (data-bs-dismiss)
    await page.click('#createPostModal .btn-close');
    await expect(modal).not.toHaveClass(/show/);
    await expect(modal).toBeHidden();
    await expect(page.locator('body')).not.toHaveClass(/modal-open/);

    assertNoRuntimeErrors();
  });

  test('menu mobile (navbar collapse) hoạt động', async ({ page }) => {
    await login(page, TEST_EMAIL, TEST_PASSWORD);
    await page.setViewportSize({ width: 390, height: 844 });
    await page.goto('/');

    const toggler = page.locator('.navbar-toggler');
    await toggler.click();
    await expect(page.locator('#mainNavbar')).toHaveClass(/show/);

    await toggler.click();
    await expect(page.locator('#mainNavbar')).not.toHaveClass(/show/);

    assertNoRuntimeErrors();
  });

  test('tải các trang chính không phát sinh pageerror', async ({ page }) => {
    await login(page, TEST_EMAIL, TEST_PASSWORD);
    for (const path of ['/', '/friends.html', '/chat.html', '/duan.html', '/pj_detail.html', '/account.html']) {
      await page.goto(path);
      await page.waitForLoadState('networkidle');
      expect(pageErrors, `lỗi runtime khi tải ${path}: ${pageErrors.join(' | ')}`).toEqual([]);
    }
  });
});


// =====================================================================
// 2. BÀI VIẾT: TẠO / BÌNH LUẬN / LIKE / XÓA
// =====================================================================
test.describe('Bài viết', () => {
  test('tạo bài viết qua UI form, hiện trên bảng tin, rồi dọn', async ({ page }) => {
    await login(page, TEST_EMAIL, TEST_PASSWORD);
    await page.goto('/');

    page.on('dialog', (d) => d.accept()); // form dùng alert() báo thành công

    const unique = `Bài viết E2E ${Date.now()}`;
    await page.click('.composer-input[data-modal-open="createPostModal"]');
    await page.fill('#noiDung', unique);
    await page.click('#formCreatePost button[type="submit"]');

    await expect(page.locator('#postContainer').getByText(unique)).toBeVisible({ timeout: 15000 });

    // Tìm idPost để dọn
    const list = await (await page.request.get('/api/posts')).json();
    const mine = list.find((p) => p.noiDung === unique);
    expect(mine, 'phải tìm thấy bài vừa tạo qua API').toBeTruthy();

    const del = await page.request.delete(`/api/posts/${mine.idPost}`);
    expect(del.status(), 'xóa bài viết phải 200').toBe(200);

    assertNoRuntimeErrors();
  });

  test('bình luận + like + xóa bài viết qua API và kiểm tra payload', async ({ page }) => {
    await login(page, TEST_EMAIL, TEST_PASSWORD);

    const idPost = await createPost(page, `Bài test comment/like ${Date.now()}`);

    // Bình luận
    const cmtRes = await page.request.post(`/api/posts/${idPost}/comments`, {
      data: { noiDung: 'Bình luận E2E tự động' },
    });
    expect(cmtRes.status(), 'bình luận phải 201').toBe(201);
    const cmt = await cmtRes.json();
    expect(cmt).toMatchObject({ idPost });
    expect(cmt.noiDung).toBe('Bình luận E2E tự động');

    // Like
    const likeRes = await page.request.post(`/api/posts/${idPost}/like`);
    expect(likeRes.status(), 'like phải 200').toBe(200);
    const like = await likeRes.json();
    expect(like).toMatchObject({ daLike: true });
    expect(like.soLike).toBeGreaterThanOrEqual(1);

    // Kiểm tra số like/bình luận phản ánh đúng
    const list = await (await page.request.get('/api/posts')).json();
    const p = list.find((x) => x.idPost === idPost);
    expect(p).toBeTruthy();
    expect(p.soBinhLuan).toBeGreaterThanOrEqual(1);
    expect(p.soLike).toBeGreaterThanOrEqual(1);

    // Dọn
    const del = await page.request.delete(`/api/posts/${idPost}`);
    expect(del.status()).toBe(200);
  });

  test('endpoint không tồn tại trả lỗi đúng (404) thay vì 500', async ({ page }) => {
    await login(page, TEST_EMAIL, TEST_PASSWORD);
    const res = await page.request.get('/api/posts/999999999');
    expect(res.status()).toBe(404);
  });
});


// =====================================================================
// 3. DỰ ÁN / TASK / TÀI LIỆU DRIVE / TIN TUYỂN DỤNG
// =====================================================================
test.describe('Dự án, task, tài liệu, tin tuyển dụng', () => {
  test('tạo dự án -> task -> văn kiện Drive -> tin tuyển dụng, rồi dọn', async ({ page }) => {
    await login(page, TEST_EMAIL, TEST_PASSWORD);

    // Tạo dự án (POST /api/projects; createProjectNon_TT cũng trỏ về đây)
    const idDuAn = await createProject(page, `Dự án E2E ${Date.now()}`);

    // Chi tiết dự án: phải có thành viên (người tạo là quan_ly)
    const detailRes = await page.request.get(`/api/project/${idDuAn}`);
    expect(detailRes.status(), 'chi tiết dự án phải 200').toBe(200);
    const detail = await detailRes.json();
    expect(detail.thanhVien).toBeInstanceOf(Array);
    expect(detail.thanhVien.some((m) => m.vaiTro === 'quan_ly')).toBe(true);

    // Tạo task
    const taskRes = await page.request.post('/api/tasks', {
      data: { idDuAn, tenTask: 'Task E2E', moTa: 'mô tả', deadLine: '2026-12-01 00:00:00', trangThai: 'Todo', uuTien: 'Cao' },
    });
    expect(taskRes.status(), 'tạo task phải 201').toBe(201);
    const task = await taskRes.json();
    expect(task.idTask).toBeGreaterThan(0);

    // Tài liệu Google Drive
    const driveRes = await page.request.post(`/api/du-an/${idDuAn}/van-kien`, {
      data: { tieu_de: 'Tài liệu E2E', drive_url: 'https://drive.google.com/file/d/abc123/view' },
    });
    expect(driveRes.status(), 'thêm văn kiện phải 201').toBe(201);
    const drive = await driveRes.json();
    expect(drive).toMatchObject({ success: true });
    expect(drive.data.van_kien_id).toBeGreaterThan(0);

    // Tin tuyển dụng
    const tinRes = await page.request.post(`/api/projects/${idDuAn}/recruitments`, {
      data: { tieuDe: 'Tuyển E2E', yeuCau: 'Biết test', hanNop: '2026-12-31', trangThai: 'not_started' },
    });
    expect(tinRes.status(), 'tạo tin tuyển dụng phải 201').toBe(201);
    const tin = await tinRes.json();
    expect(tin.idTinTuyen).toBeGreaterThan(0);

    // Dọn: xóa dự án sẽ cascade xóa task/van_kien/tintuyendung
    const del = await page.request.delete(`/api/projects/${idDuAn}`);
    expect(del.status(), 'xóa dự án phải 200').toBe(200);

    // Xác nhận đã xóa
    expect((await page.request.get(`/api/project/${idDuAn}`)).status()).toBe(404);

    assertNoRuntimeErrors();
  });
});

// =====================================================================
// 4. TÌM KIẾM NGƯỜI DÙNG & TRANG ADMIN
// =====================================================================
test.describe('Tìm kiếm & admin', () => {
  test('tìm kiếm người dùng trả đúng schema', async ({ page }) => {
    await login(page, TEST_EMAIL, TEST_PASSWORD);
    const res = await page.request.get('/api/users/search?q=a');
    expect(res.status()).toBe(200);
    const users = await res.json();
    expect(users).toBeInstanceOf(Array);
    if (users.length > 0) {
      expect(users[0]).toHaveProperty('idUser');
      expect(users[0]).toHaveProperty('userName');
      expect(users[0]).toHaveProperty('email');
    }
  });

  test('trang admin: thống kê + danh sách người dùng', async ({ page }) => {
    const loginRes = await page.request.post('/login', {
      data: { email: ADMIN_EMAIL, password: ADMIN_PASSWORD },
    });
    if (loginRes.status() !== 200) {
      test.skip(true, `Tài khoản admin ${ADMIN_EMAIL} không đăng nhập được (mã ${loginRes.status()})`);
      return;
    }

    // API danh sách người dùng (chỉ admin)
    const usersRes = await page.request.get('/api/admin/users');
    expect(usersRes.status(), '/api/admin/users phải 200').toBe(200);
    const users = await usersRes.json();
    expect(users).toBeInstanceOf(Array);
    if (users.length > 0) {
      expect(users[0]).toHaveProperty('idUser');
      expect(users[0]).toHaveProperty('QuyenCSDL');
    }

    // API thống kê
    const statsRes = await page.request.get('/api/statistics');
    expect(statsRes.status()).toBe(200);
    const stats = await statsRes.json();
    expect(stats).toHaveProperty('tongQuan');
    expect(stats.tongQuan).toHaveProperty('soNguoiDung');

    // Giao diện trang admin render được dữ liệu
    await page.goto('/admin.html');
    await expect(page.locator('#statsCards .card').first()).toBeVisible({ timeout: 15000 });
  });
});
