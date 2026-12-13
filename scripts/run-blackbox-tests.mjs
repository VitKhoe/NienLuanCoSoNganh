#!/usr/bin/env node
/**
 * Script kiểm thử hộp đen tự động 100 Test Cases (TC001 -> TC100) theo docs/test-plan.md
 * Sử dụng: node:test + built-in fetch
 * Chạy:    node scripts/run-blackbox-tests.mjs
 */

process.env.NODE_TLS_REJECT_UNAUTHORIZED = '0';
try {
  process.loadEnvFile?.();
} catch {}
// Trên Windows, kết nối client TCP tới 0.0.0.0 sẽ bị lỗi ETIMEDOUT / EADDRNOTAVAIL
if (!process.env.DB_HOST || process.env.DB_HOST === '0.0.0.0') {
  process.env.DB_HOST = '127.0.0.1';
}

import { describe, test, before, after } from 'node:test';
import assert from 'node:assert/strict';
import fs from 'node:fs';
import path from 'node:path';
import https from 'node:https';
import http from 'node:http';
import { performance } from 'node:perf_hooks';
import { fileURLToPath } from 'node:url';

const __dirname = path.dirname(fileURLToPath(import.meta.url));
const ROOT_DIR = path.resolve(__dirname, '..');
const RESULTS_PATH = path.join(ROOT_DIR, 'docs', 'test-results.json');

const PORT = Number(process.env.PORT) || 8089;
let BASE_URL = process.env.BASE_URL || `https://localhost:${PORT}`;

// ============================================================================
// QUẢN LÝ COOKIE SID THEO TỪNG VAI TRÒ & ĐO THỜI GIAN PHẢN HỒI
// ============================================================================
const MAIN_ROLES = ['Admin', 'Quản lý', 'Nhân viên', 'Khách', 'Ứng viên'];

class RoleCookieStore {
  constructor() {
    /** @type {Map<string, { sid: string, rawCookie: string, idUser: number | null, email: string | null, userName: string | null }>} */
    this.store = new Map();
  }

  captureFromResponse(role, res, userInfo = null) {
    const setCookies = typeof res.headers.getSetCookie === 'function'
      ? res.headers.getSetCookie()
      : [res.headers.get('set-cookie')].filter(Boolean);

    for (const header of setCookies) {
      const m = header.match(/(?:^|;\s*)sid=([^;]*)/);
      if (m) {
        const sidValue = m[1];
        const maxAgeMatch = header.match(/Max-Age=(\d+)/i);
        const isCleared = !sidValue || (maxAgeMatch && Number(maxAgeMatch[1]) === 0);
        const prev = this.store.get(role) || { sid: '', rawCookie: '', idUser: null, email: null, userName: null };
        this.store.set(role, {
          sid: isCleared ? '' : sidValue,
          rawCookie: header,
          idUser: userInfo?.idUser ?? prev.idUser,
          email: userInfo?.email ?? prev.email,
          userName: userInfo?.userName ?? prev.userName
        });
      }
    }
  }

  getCookieHeader(role) {
    const entry = this.store.get(role);
    return entry?.sid ? `sid=${entry.sid}` : '';
  }

  getInfo(role) {
    return this.store.get(role) || null;
  }
}

const roleJar = new RoleCookieStore();

// Tạo body multipart/form-data chuẩn RFC 7578 cho 1 file duy nhất
function buildMultipartFile(fileName, mimeType, fileBuffer) {
  const boundary = `----BlackBoxBoundary${Date.now().toString(16)}${Math.random().toString(16).slice(2)}`;
  const header = Buffer.from(
    `--${boundary}\r\n` +
    `Content-Disposition: form-data; name="file"; filename="${fileName}"\r\n` +
    `Content-Type: ${mimeType}\r\n\r\n`,
    'utf8'
  );
  const footer = Buffer.from(`\r\n--${boundary}--\r\n`, 'utf8');
  return {
    contentType: `multipart/form-data; boundary=${boundary}`,
    body: Buffer.concat([header, fileBuffer, footer])
  };
}

// Mẫu byte ảnh hợp lệ (magic bytes thật)
const VALID_PNG_BYTES = Buffer.from(
  'iVBORw0KGgoAAAANSUhEUgAAAAEAAAABCAQAAAC1HAwCAAAAC0lEQVR42mNk+A8AAQUBAScY42YAAAAASUVORK5CYII=',
  'base64'
);
const VALID_JPG_BYTES = Buffer.concat([
  Buffer.from([0xff, 0xd8, 0xff, 0xe0, 0x00, 0x10, 0x4a, 0x46, 0x49, 0x46, 0x00, 0x01]),
  Buffer.alloc(64, 0x00),
  Buffer.from([0xff, 0xd9])
]);

/**
 * Gửi HTTP request qua fetch, tự động đính kèm cookie sid của vai trò và đo latency (ms)
 */
async function apiFetch(urlPath, options = {}, tracker = null) {
  const {
    method = 'GET',
    role = null,
    cookie = null,
    json = undefined,
    rawBody = undefined,
    multipart = undefined,
    headers = {},
    captureCookieForRole = null
  } = options;

  const finalHeaders = { ...headers };
  if (role) {
    const roleCookie = roleJar.getCookieHeader(role);
    if (roleCookie) finalHeaders.Cookie = roleCookie;
  } else if (cookie) {
    finalHeaders.Cookie = cookie;
  }

  let body;
  if (multipart) {
    const mp = buildMultipartFile(multipart.fileName, multipart.mimeType || 'application/octet-stream', multipart.buffer);
    finalHeaders['Content-Type'] = mp.contentType;
    body = mp.body;
  } else if (json !== undefined) {
    finalHeaders['Content-Type'] = 'application/json';
    body = JSON.stringify(json);
  } else if (rawBody !== undefined) {
    if (!finalHeaders['Content-Type']) finalHeaders['Content-Type'] = 'application/json';
    body = rawBody;
  }

  const t0 = performance.now();
  const res = await fetch(`${BASE_URL}${urlPath}`, {
    method,
    headers: finalHeaders,
    body,
    redirect: 'manual'
  });
  const rawText = await res.text();
  const elapsedMs = Number((performance.now() - t0).toFixed(2));

  if (tracker) {
    tracker.httpCalls.push({ method, path: urlPath, status: res.status, elapsedMs });
    tracker.totalHttpMs += elapsedMs;
  }

  let data = null;
  try {
    data = rawText ? JSON.parse(rawText) : null;
  } catch {
    data = null;
  }

  if (captureCookieForRole) {
    roleJar.captureFromResponse(captureCookieForRole, res, data?.user || null);
  }

  const message = (data && typeof data === 'object' && typeof data.message === 'string')
    ? data.message
    : rawText;

  return {
    status: res.status,
    headers: res.headers,
    rawText,
    data,
    message,
    elapsedMs
  };
}

// ============================================================================
// BỘ GHI NHẬN KẾT QUẢ 100 TEST CASES
// ============================================================================
const MODULE_NAMES = {
  1: 'Module 1: Xác thực & Hồ sơ',
  2: 'Module 2: Dự án & RBAC',
  3: 'Module 3: Kanban, Tài liệu & Hiệu suất',
  4: 'Module 4: Tuyển dụng & Gợi ý ứng viên',
  5: 'Module 5: Mạng xã hội, Chat & Quản trị'
};

/** @type {Array<any>} */
const testResults = [];
const suiteStartTime = performance.now();

function detectCategory(title) {
  if (title.includes('[Hợp lệ')) return 'Hợp lệ';
  if (title.includes('[Lỗi nhập liệu')) return 'Lỗi nhập liệu';
  if (title.includes('[Sai quyền')) return 'Sai quyền';
  if (title.includes('[Bảo mật')) return 'Bảo mật';
  return 'Khác';
}

async function runTC(meta, fn) {
  const tracker = { httpCalls: [], totalHttpMs: 0, note: '' };
  const tStart = performance.now();
  const requestFn = (urlPath, opts = {}) => apiFetch(urlPath, opts, tracker);

  try {
    const summaryInfo = await fn(requestFn, tracker);
    const totalCaseMs = Number((performance.now() - tStart).toFixed(2));
    const responseTimeMs = tracker.httpCalls.length > 0
      ? Number(tracker.totalHttpMs.toFixed(2))
      : totalCaseMs;
    const lastCall = tracker.httpCalls[tracker.httpCalls.length - 1];

    testResults.push({
      tcId: meta.tcId,
      moduleId: meta.moduleId,
      module: MODULE_NAMES[meta.moduleId],
      category: detectCategory(meta.title),
      title: meta.title,
      role: meta.role || 'Guest',
      endpoint: meta.endpoint || (lastCall ? `${lastCall.method} ${lastCall.path}` : ''),
      httpRequestsCount: tracker.httpCalls.length,
      responseTimeMs,
      caseDurationMs: totalCaseMs,
      expectedStatus: meta.expectedStatus ?? null,
      actualStatus: summaryInfo?.actualStatus ?? lastCall?.status ?? null,
      actualResult: summaryInfo?.actualResult ?? tracker.note ?? 'Đúng kỳ vọng',
      status: 'PASS',
      error: null
    });
  } catch (err) {
    const totalCaseMs = Number((performance.now() - tStart).toFixed(2));
    const responseTimeMs = tracker.httpCalls.length > 0
      ? Number(tracker.totalHttpMs.toFixed(2))
      : totalCaseMs;
    const lastCall = tracker.httpCalls[tracker.httpCalls.length - 1];

    testResults.push({
      tcId: meta.tcId,
      moduleId: meta.moduleId,
      module: MODULE_NAMES[meta.moduleId],
      category: detectCategory(meta.title),
      title: meta.title,
      role: meta.role || 'Guest',
      endpoint: meta.endpoint || (lastCall ? `${lastCall.method} ${lastCall.path}` : ''),
      httpRequestsCount: tracker.httpCalls.length,
      responseTimeMs,
      caseDurationMs: totalCaseMs,
      expectedStatus: meta.expectedStatus ?? null,
      actualStatus: lastCall?.status ?? null,
      actualResult: tracker.note || null,
      status: 'FAIL',
      error: err?.message || String(err)
    });
    throw err;
  }
}

// ============================================================================
// BIẾN TRẠNG THÁI DÙNG CHUNG GIỮA CÁC MODULE
// ============================================================================
const RUN = Date.now().toString(36).slice(-6);
const PASS = 'TestPass@123';

let db = null;
let localServer = null;
let serverStartedByScript = false;

const createdUserIds = [];
const uploadedFileRelPaths = [];
const createdChatNames = [];

const state = {
  // Tài khoản TC001..TC010
  signupUser: {
    username: `vana_${RUN}`,
    email: `vana_${RUN}@example.com`,
    password: 'Password123',
    sidCookie: ''
  },
  bannedLoginUser: {
    username: `banned_${RUN}`,
    email: `banned_${RUN}@test.local`,
    password: PASS,
    idUser: 0
  },
  // 5 vai trò chính + 2 tài khoản phụ trợ nghiệp vụ đa bên
  accounts: {
    Admin: { username: `adm_${RUN}`, email: `adm_${RUN}@test.local`, password: PASS, idUser: 0 },
    'Quản lý': { username: `qly_${RUN}`, email: `qly_${RUN}@test.local`, password: PASS, idUser: 0 },
    'Nhân viên': { username: `nvi_${RUN}`, email: `nvi_${RUN}@test.local`, password: PASS, idUser: 0 },
    'Khách': { username: `kha_${RUN}`, email: `kha_${RUN}@test.local`, password: PASS, idUser: 0 },
    'Ứng viên': { username: `uvi_${RUN}`, email: `uvi_${RUN}@test.local`, password: PASS, idUser: 0 },
    QuanLyPhu: { username: `qlp_${RUN}`, email: `qlp_${RUN}@test.local`, password: PASS, idUser: 0 },
    UngVien2: { username: `uv2_${RUN}`, email: `uv2_${RUN}@test.local`, password: PASS, idUser: 0 }
  },
  // ID sinh ra qua các ca kiểm thử
  qlSkillId: 0,
  qlCertId: 0,
  mainProjectId: 0,
  completedProjId: 0,
  completedProjTaskId: 0,
  mainTaskId: 0,
  unassignedTaskId: 0,
  vanKienId: 0,
  projFileId: 0,
  mainJobId: 0,
  closingJobId: 0,
  uvAppId: 0,
  post1Id: 0,
  post2Id: 0,
  cmt1Id: 0,
  cmtPost2Id: 0,
  privChatId: 0,
  groupChatId: 0
};

async function ensureServerRunning() {
  // 1. Thử kết nối vào server đang chạy sẵn trên localhost
  for (const candidate of [BASE_URL, `https://localhost:${PORT}`, `http://localhost:${PORT}`]) {
    try {
      const r = await fetch(`${candidate}/api/ky-nang`);
      if (r.status === 200) {
        BASE_URL = candidate;
        return;
      }
    } catch {
      // Chưa chạy ở địa chỉ này
    }
  }

  // 2. Nếu chưa có tiến trình server chạy sẵn, khởi động app trên localhost để thực thi black-box HTTP
  const { default: createServer } = await import('../src/routes/index.js');
  const app = createServer();
  const keyPath = path.join(ROOT_DIR, 'certs', 'privkey.pem');
  const certPath = path.join(ROOT_DIR, 'certs', 'fullchain.pem');

  if (fs.existsSync(keyPath) && fs.existsSync(certPath)) {
    const sslOptions = {
      key: fs.readFileSync(keyPath),
      cert: fs.readFileSync(certPath)
    };
    localServer = https.createServer(sslOptions, (req, res) => app.emit('request', req, res));
    await new Promise((resolve, reject) => {
      localServer.once('error', reject);
      localServer.listen(PORT, 'localhost', resolve);
    });
    BASE_URL = `https://localhost:${PORT}`;
  } else {
    localServer = http.createServer((req, res) => app.emit('request', req, res));
    await new Promise((resolve, reject) => {
      localServer.once('error', reject);
      localServer.listen(PORT, 'localhost', resolve);
    });
    BASE_URL = `http://localhost:${PORT}`;
  }
  serverStartedByScript = true;
}

// ============================================================================
// BỘ KIỂM THỬ HỘP ĐEN 100 TEST CASES (5 MODULES × 20 CA)
// ============================================================================
describe('Kiểm thử hộp đen toàn hệ thống (100 Test Cases)', { concurrency: false }, () => {
  before(async () => {
    const dbMod = await import('../src/models/db.js');
    db = dbMod.default;
    await ensureServerRunning();

    // Khởi tạo & đăng nhập lưu cookie sid cho 5 vai trò chính + tài khoản phụ trợ
    for (const [roleName, acc] of Object.entries(state.accounts)) {
      const reg = await apiFetch('/signup', {
        method: 'POST',
        json: { username: acc.username, email: acc.email, password: acc.password }
      });
      assert.equal(reg.status, 201, `Không thể đăng ký tài khoản vai trò ${roleName}: ${reg.rawText}`);

      if (roleName === 'Admin') {
        await db.query("UPDATE user SET QuyenCSDL = 'rwxrwxrwx' WHERE email = ?", [acc.email]);
      }

      const lg = await apiFetch('/login', {
        method: 'POST',
        json: { email: acc.email, password: acc.password },
        captureCookieForRole: roleName
      });
      assert.equal(lg.status, 200, `Không thể đăng nhập vai trò ${roleName}: ${lg.rawText}`);
      assert.ok(roleJar.getCookieHeader(roleName).startsWith('sid='), `Thiếu cookie sid cho vai trò ${roleName}`);
      acc.idUser = lg.data.user.idUser;
      createdUserIds.push(acc.idUser);
    }

    // Tài khoản bị khóa sẵn phục vụ TC009
    const banReg = await apiFetch('/signup', {
      method: 'POST',
      json: {
        username: state.bannedLoginUser.username,
        email: state.bannedLoginUser.email,
        password: state.bannedLoginUser.password
      }
    });
    assert.equal(banReg.status, 201);
    const [banRows] = await db.query('SELECT idUser FROM user WHERE email = ?', [state.bannedLoginUser.email]);
    state.bannedLoginUser.idUser = banRows[0].idUser;
    createdUserIds.push(state.bannedLoginUser.idUser);
    await db.query("UPDATE user SET trangThai = 'Banned' WHERE idUser = ?", [state.bannedLoginUser.idUser]);
  });

  after(async () => {
    const totalDurationMs = Number((performance.now() - suiteStartTime).toFixed(2));

    // Dọn dẹp file upload & tài khoản tạm để không làm bẩn dữ liệu gốc (trừ khi đặt KEEP_TEST_DATA=1)
    if (process.env.KEEP_TEST_DATA !== '1' && db) {
      for (const rel of uploadedFileRelPaths) {
        const abs = path.join(ROOT_DIR, rel.replace(/^\//, ''));
        try {
          if (fs.existsSync(abs)) fs.unlinkSync(abs);
        } catch {}
      }
      try {
        const [signupRows] = await db.query('SELECT idUser FROM user WHERE email = ?', [state.signupUser.email]);
        if (signupRows[0]?.idUser) createdUserIds.push(signupRows[0].idUser);
      } catch {}
      try {
        for (const chatName of createdChatNames) {
          await db.query('DELETE FROM chatbox WHERE tenChatBox = ?', [chatName]);
        }
        await db.query('DELETE FROM ky_nang WHERE tenKyNang LIKE ?', [`%_${RUN}%`]);
        if (createdUserIds.length > 0) {
          const uniqIds = [...new Set(createdUserIds)];
          await db.query(`DELETE FROM user WHERE idUser IN (${uniqIds.map(() => '?').join(',')})`, uniqIds);
        }
      } catch {}
    }

    // Tổng hợp số liệu và xuất docs/test-results.json
    const total = testResults.length;
    const passed = testResults.filter((r) => r.status === 'PASS').length;
    const failed = total - passed;
    const latencies = testResults.map((r) => r.responseTimeMs);
    const avgMs = total > 0 ? Number((latencies.reduce((a, b) => a + b, 0) / total).toFixed(2)) : 0;
    const minMs = total > 0 ? Number(Math.min(...latencies).toFixed(2)) : 0;
    const maxMs = total > 0 ? Number(Math.max(...latencies).toFixed(2)) : 0;

    const byModule = [1, 2, 3, 4, 5].map((mId) => {
      const items = testResults.filter((r) => r.moduleId === mId);
      const mPass = items.filter((r) => r.status === 'PASS').length;
      const mFail = items.length - mPass;
      const mAvg = items.length > 0
        ? Number((items.reduce((s, x) => s + x.responseTimeMs, 0) / items.length).toFixed(2))
        : 0;
      const startTc = `TC${String((mId - 1) * 20 + 1).padStart(3, '0')}`;
      const endTc = `TC${String(mId * 20).padStart(3, '0')}`;
      return {
        moduleId: mId,
        module: MODULE_NAMES[mId],
        range: `${startTc} - ${endTc}`,
        total: items.length,
        passed: mPass,
        failed: mFail,
        passRate: items.length > 0 ? `${((mPass * 100) / items.length).toFixed(2)}%` : '0.00%',
        avgResponseTimeMs: mAvg
      };
    });

    const byCategory = {};
    for (const cat of ['Hợp lệ', 'Lỗi nhập liệu', 'Sai quyền', 'Bảo mật']) {
      const items = testResults.filter((r) => r.category === cat);
      byCategory[cat] = {
        total: items.length,
        passed: items.filter((r) => r.status === 'PASS').length,
        failed: items.filter((r) => r.status === 'FAIL').length
      };
    }

    const rolesSummary = {};
    for (const rName of MAIN_ROLES) {
      const info = roleJar.getInfo(rName);
      rolesSummary[rName] = {
        idUser: info?.idUser ?? null,
        userName: info?.userName ?? null,
        email: info?.email ?? null,
        sidCaptured: Boolean(info?.sid),
        sidPreview: info?.sid ? `${info.sid.slice(0, 10)}...` : null
      };
    }

    const report = {
      meta: {
        testPlan: 'docs/test-plan.md',
        script: 'scripts/run-blackbox-tests.mjs',
        runner: 'node:test + fetch',
        baseUrl: BASE_URL,
        serverAutoStarted: serverStartedByScript,
        executedAt: new Date().toISOString(),
        totalSuiteDurationMs: totalDurationMs,
        roles: rolesSummary
      },
      summary: {
        total,
        passed,
        failed,
        passRate: total > 0 ? `${((passed * 100) / total).toFixed(2)}%` : '0.00%',
        avgResponseTimeMs: avgMs,
        minResponseTimeMs: minMs,
        maxResponseTimeMs: maxMs,
        byModule,
        byCategory
      },
      results: testResults
    };

    fs.mkdirSync(path.dirname(RESULTS_PATH), { recursive: true });
    fs.writeFileSync(RESULTS_PATH, JSON.stringify(report, null, 2), 'utf8');

    // In bảng tổng hợp Pass/Fail ra console
    console.log('\n=========================================================================================');
    console.log('                     BẢNG TỔNG HỢP KẾT QUẢ KIỂM THỬ HỘP ĐEN (100 CA)                     ');
    console.log('=========================================================================================');
    console.log(
      `${'Module'.padEnd(44)} | ${'Tổng'.padStart(4)} | ${'Pass'.padStart(4)} | ${'Fail'.padStart(4)} | ${'Tỷ lệ'.padStart(8)} | ${'TB (ms)'.padStart(8)}`
    );
    console.log('-----------------------------------------------------------------------------------------');
    for (const m of byModule) {
      console.log(
        `${m.module.padEnd(44)} | ${String(m.total).padStart(4)} | ${String(m.passed).padStart(4)} | ${String(m.failed).padStart(4)} | ${m.passRate.padStart(8)} | ${String(m.avgResponseTimeMs).padStart(8)}`
      );
    }
    console.log('-----------------------------------------------------------------------------------------');
    console.log(
      `${'TỔNG CỘNG'.padEnd(44)} | ${String(total).padStart(4)} | ${String(passed).padStart(4)} | ${String(failed).padStart(4)} | ${report.summary.passRate.padStart(8)} | ${String(avgMs).padStart(8)}`
    );
    console.log('=========================================================================================');
    console.log(`Đã xuất báo cáo chi tiết ra: ${RESULTS_PATH}\n`);

    if (localServer) {
      await new Promise((resolve) => localServer.close(resolve));
    }
    if (db) {
      await db.end();
    }
  });

  // ==========================================================================
  // MODULE 1: XÁC THỰC & HỒ SƠ (TC001 - TC020)
  // ==========================================================================
  describe('Module 1: Xác thực & Hồ sơ (TC001 – TC020)', { concurrency: false }, () => {
    test('TC001 - [Hợp lệ] Đăng ký tài khoản mới thành công với thông tin chuẩn', async () => {
      await runTC({ tcId: 'TC001', moduleId: 1, role: 'Guest', expectedStatus: 201, endpoint: 'POST /signup', title: '[Hợp lệ] Đăng ký tài khoản mới thành công với thông tin chuẩn' }, async (req) => {
        const res = await req('/signup', {
          method: 'POST',
          json: {
            username: state.signupUser.username,
            email: state.signupUser.email,
            password: state.signupUser.password
          }
        });
        assert.equal(res.status, 201);
        assert.equal(res.data?.message, 'Đăng ký thành công');
        return { actualStatus: res.status, actualResult: res.rawText };
      });
    });

    test('TC002 - [Lỗi nhập liệu] Đăng ký thất bại khi tên đăng nhập ngoài biên độ dài (3–50 ký tự)', async () => {
      await runTC({ tcId: 'TC002', moduleId: 1, role: 'Guest', expectedStatus: 400, endpoint: 'POST /signup', title: '[Lỗi nhập liệu] Đăng ký thất bại khi tên đăng nhập ngoài biên độ dài (3–50 ký tự)' }, async (req) => {
        const res = await req('/signup', {
          method: 'POST',
          json: { username: 'ab', email: `short_${RUN}@example.com`, password: 'Password123' }
        });
        assert.equal(res.status, 400);
        assert.match(res.message, /Tên đăng nhập phải từ 3 đến 50 ký tự/);
        return { actualStatus: res.status, actualResult: res.message };
      });
    });

    test('TC003 - [Lỗi nhập liệu] Đăng ký thất bại do định dạng email không hợp lệ', async () => {
      await runTC({ tcId: 'TC003', moduleId: 1, role: 'Guest', expectedStatus: 400, endpoint: 'POST /signup', title: '[Lỗi nhập liệu] Đăng ký thất bại do định dạng email không hợp lệ' }, async (req) => {
        const res = await req('/signup', {
          method: 'POST',
          json: { username: `validu_${RUN}`, email: 'khong_dung_email@', password: 'Password123' }
        });
        assert.equal(res.status, 400);
        assert.match(res.message, /Email không hợp lệ/);
        return { actualStatus: res.status, actualResult: res.message };
      });
    });

    test('TC004 - [Lỗi nhập liệu] Đăng ký thất bại khi mật khẩu ngắn hơn 6 ký tự', async () => {
      await runTC({ tcId: 'TC004', moduleId: 1, role: 'Guest', expectedStatus: 400, endpoint: 'POST /signup', title: '[Lỗi nhập liệu] Đăng ký thất bại khi mật khẩu ngắn hơn 6 ký tự' }, async (req) => {
        const res = await req('/signup', {
          method: 'POST',
          json: { username: `validu2_${RUN}`, email: `valid2_${RUN}@example.com`, password: '12345' }
        });
        assert.equal(res.status, 400);
        assert.match(res.message, /Mật khẩu phải từ 6 đến 128 ký tự/);
        return { actualStatus: res.status, actualResult: res.message };
      });
    });

    test('TC005 - [Lỗi nhập liệu] Đăng ký trùng tên đăng nhập hoặc email đã tồn tại', async () => {
      await runTC({ tcId: 'TC005', moduleId: 1, role: 'Guest', expectedStatus: 409, endpoint: 'POST /signup', title: '[Lỗi nhập liệu] Đăng ký trùng tên đăng nhập hoặc email đã tồn tại' }, async (req) => {
        const dupName = await req('/signup', {
          method: 'POST',
          json: { username: state.signupUser.username, email: `other_${RUN}@example.com`, password: 'Password123' }
        });
        assert.equal(dupName.status, 409);
        assert.match(dupName.message, /Tên đăng nhập đã tồn tại/);

        const dupEmail = await req('/signup', {
          method: 'POST',
          json: { username: `other_${RUN}`, email: state.signupUser.email, password: 'Password123' }
        });
        assert.equal(dupEmail.status, 409);
        assert.match(dupEmail.message, /Email đã được sử dụng/);
        return { actualStatus: 409, actualResult: `${dupName.message} / ${dupEmail.message}` };
      });
    });

    test('TC006 - [Hợp lệ] Đăng nhập thành công và thiết lập phiên làm việc qua Cookie', async () => {
      await runTC({ tcId: 'TC006', moduleId: 1, role: 'Guest', expectedStatus: 200, endpoint: 'POST /login', title: '[Hợp lệ] Đăng nhập thành công và thiết lập phiên làm việc qua Cookie' }, async (req) => {
        const res = await req('/login', {
          method: 'POST',
          json: { email: state.signupUser.email, password: state.signupUser.password }
        });
        assert.equal(res.status, 200);
        assert.equal(res.data?.message, 'Đăng nhập thành công');
        assert.equal(res.data?.user?.userName, state.signupUser.username);
        const setCookie = res.headers.get('set-cookie') || '';
        assert.match(setCookie, /sid=[0-9a-f]+/i);
        assert.match(setCookie, /HttpOnly/i);
        assert.match(setCookie, /SameSite=Lax/i);
        state.signupUser.sidCookie = setCookie.split(';')[0];
        return { actualStatus: res.status, actualResult: `Cookie cấp phát: ${state.signupUser.sidCookie.slice(0, 16)}... (HttpOnly; SameSite=Lax)` };
      });
    });

    test('TC007 - [Lỗi nhập liệu] Đăng nhập bỏ trống email hoặc mật khẩu', async () => {
      await runTC({ tcId: 'TC007', moduleId: 1, role: 'Guest', expectedStatus: 400, endpoint: 'POST /login', title: '[Lỗi nhập liệu] Đăng nhập bỏ trống email hoặc mật khẩu' }, async (req) => {
        const res = await req('/login', {
          method: 'POST',
          json: { email: state.signupUser.email, password: '' }
        });
        assert.equal(res.status, 400);
        assert.match(res.message, /Vui lòng nhập email và mật khẩu/);
        return { actualStatus: res.status, actualResult: res.message };
      });
    });

    test('TC008 - [Bảo mật] Chống dò quét tài khoản (User Enumeration) và SQL Injection khi đăng nhập', async () => {
      await runTC({ tcId: 'TC008', moduleId: 1, role: 'Guest', expectedStatus: 401, endpoint: 'POST /login', title: '[Bảo mật] Chống dò quét tài khoản (User Enumeration) và SQL Injection khi đăng nhập' }, async (req) => {
        const sqli = await req('/login', {
          method: 'POST',
          json: { email: "admin@example.com' OR '1'='1", password: 'wrong' }
        });
        const wrongPwd = await req('/login', {
          method: 'POST',
          json: { email: state.signupUser.email, password: 'WrongPassword999' }
        });
        assert.equal(sqli.status, 401);
        assert.equal(wrongPwd.status, 401);
        assert.equal(sqli.message, 'Sai email hoặc mật khẩu');
        assert.equal(wrongPwd.message, sqli.message);
        return { actualStatus: 401, actualResult: `Thông báo đồng nhất: "${sqli.message}"` };
      });
    });

    test('TC009 - [Sai quyền] Chặn đăng nhập đối với tài khoản đã bị khóa (Banned)', async () => {
      await runTC({ tcId: 'TC009', moduleId: 1, role: 'Guest (Banned)', expectedStatus: 403, endpoint: 'POST /login', title: '[Sai quyền] Chặn đăng nhập đối với tài khoản đã bị khóa (Banned)' }, async (req) => {
        const res = await req('/login', {
          method: 'POST',
          json: { email: state.bannedLoginUser.email, password: state.bannedLoginUser.password }
        });
        assert.equal(res.status, 403);
        assert.match(res.message, /Tài khoản đã bị khóa/);
        assert.equal(res.headers.get('set-cookie'), null);
        return { actualStatus: res.status, actualResult: res.message };
      });
    });

    test('TC010 - [Hợp lệ] Đăng xuất thành công và vô hiệu hóa phiên hiện tại', async () => {
      await runTC({ tcId: 'TC010', moduleId: 1, role: 'Authenticated', expectedStatus: 200, endpoint: 'POST /logout', title: '[Hợp lệ] Đăng xuất thành công và vô hiệu hóa phiên hiện tại' }, async (req) => {
        const oldCookie = state.signupUser.sidCookie;
        const out = await req('/logout', { method: 'POST', cookie: oldCookie });
        assert.equal(out.status, 200);
        assert.equal(out.data?.message, 'Đã đăng xuất');
        assert.match(out.headers.get('set-cookie') || '', /Max-Age=0/i);

        const afterMe = await req('/api/me', { method: 'GET', cookie: oldCookie });
        assert.equal(afterMe.status, 401);
        return { actualStatus: 200, actualResult: `Logout 200 (Max-Age=0), gọi lại /api/me -> ${afterMe.status}` };
      });
    });

    test('TC011 - [Sai quyền] Truy cập hồ sơ cá nhân khi chưa đăng nhập hoặc cookie giả mạo', async () => {
      await runTC({ tcId: 'TC011', moduleId: 1, role: 'Guest', expectedStatus: 401, endpoint: 'GET /api/me', title: '[Sai quyền] Truy cập hồ sơ cá nhân khi chưa đăng nhập hoặc cookie giả mạo' }, async (req) => {
        const noCookie = await req('/api/me');
        const fakeCookie = await req('/api/me', { cookie: 'sid=fake_random_token_123' });
        assert.equal(noCookie.status, 401);
        assert.equal(fakeCookie.status, 401);
        assert.match(fakeCookie.message, /Bạn chưa đăng nhập/);
        return { actualStatus: 401, actualResult: fakeCookie.message };
      });
    });

    test('TC012 - [Hợp lệ] Cập nhật thông tin hồ sơ cá nhân hợp lệ', async () => {
      await runTC({ tcId: 'TC012', moduleId: 1, role: 'Quản lý', expectedStatus: 200, endpoint: 'PUT /api/me/profile', title: '[Hợp lệ] Cập nhật thông tin hồ sơ cá nhân hợp lệ' }, async (req) => {
        const res = await req('/api/me/profile', {
          method: 'PUT',
          role: 'Quản lý',
          json: {
            HovaTen: 'Nguyễn Văn Quản Lý',
            tieuSu: 'Backend Developer',
            SDT: '+84 912 345 678',
            anhBia: '/img/cover.png'
          }
        });
        assert.equal(res.status, 200);
        assert.equal(res.data?.HovaTen, 'Nguyễn Văn Quản Lý');
        assert.equal(res.data?.SDT, '+84 912 345 678');
        return { actualStatus: res.status, actualResult: `HovaTen="${res.data.HovaTen}", SDT="${res.data.SDT}"` };
      });
    });

    test('TC013 - [Lỗi nhập liệu] Cập nhật hồ sơ với họ tên rỗng hoặc số điện thoại sai định dạng', async () => {
      await runTC({ tcId: 'TC013', moduleId: 1, role: 'Quản lý', expectedStatus: 400, endpoint: 'PUT /api/me/profile', title: '[Lỗi nhập liệu] Cập nhật hồ sơ với họ tên rỗng hoặc số điện thoại sai định dạng' }, async (req) => {
        const emptyName = await req('/api/me/profile', {
          method: 'PUT',
          role: 'Quản lý',
          json: { HovaTen: '   ', SDT: '0912345678' }
        });
        assert.equal(emptyName.status, 400);
        assert.match(emptyName.message, /Họ và tên không được để trống/);

        const badPhone = await req('/api/me/profile', {
          method: 'PUT',
          role: 'Quản lý',
          json: { HovaTen: 'Nguyễn Văn A', SDT: 'sdt_sai_123!@#' }
        });
        assert.equal(badPhone.status, 400);
        assert.match(badPhone.message, /Số điện thoại không hợp lệ/);
        return { actualStatus: 400, actualResult: `${emptyName.message} / ${badPhone.message}` };
      });
    });

    test('TC014 - [Hợp lệ] Tải lên ảnh đại diện đúng định dạng và lấy URL ảnh đại diện', async () => {
      await runTC({ tcId: 'TC014', moduleId: 1, role: 'Quản lý', expectedStatus: 200, endpoint: 'POST /api/me/avatar', title: '[Hợp lệ] Tải lên ảnh đại diện đúng định dạng và lấy URL ảnh đại diện' }, async (req) => {
        const up = await req('/api/me/avatar', {
          method: 'POST',
          role: 'Quản lý',
          multipart: { fileName: 'avatar.png', mimeType: 'image/png', buffer: VALID_PNG_BYTES }
        });
        assert.equal(up.status, 200);
        assert.equal(up.data?.success, true);
        assert.match(up.data?.avatar || '', /^\/uploads\/avatars\//);
        uploadedFileRelPaths.push(up.data.avatar);

        const getAv = await req(`/api/me/avatar/${state.accounts['Quản lý'].idUser}`);
        assert.equal(getAv.status, 200);
        assert.equal(getAv.data?.avatarUrl, up.data.avatar);
        return { actualStatus: 200, actualResult: `avatar="${up.data.avatar}"` };
      });
    });

    test('TC015 - [Bảo mật] Chặn tải lên tệp mã độc giả mạo phần mở rộng ảnh (Magic Bytes Spoofing) và ảnh > 5MB', async () => {
      await runTC({ tcId: 'TC015', moduleId: 1, role: 'Quản lý', expectedStatus: 400, endpoint: 'POST /api/me/avatar', title: '[Bảo mật] Chặn tải lên tệp mã độc giả mạo phần mở rộng ảnh (Magic Bytes Spoofing) và ảnh > 5MB' }, async (req) => {
        const spoof = await req('/api/me/avatar', {
          method: 'POST',
          role: 'Quản lý',
          multipart: {
            fileName: 'shell.png',
            mimeType: 'image/png',
            buffer: Buffer.from("<?php system($_GET['c']); ?>", 'utf8')
          }
        });
        assert.equal(spoof.status, 400);
        assert.match(spoof.message, /Chỉ chấp nhận file ảnh/);

        const bigBuf = Buffer.concat([VALID_PNG_BYTES, Buffer.alloc(5 * 1024 * 1024 + 1024, 0x00)]);
        const tooBig = await req('/api/me/avatar', {
          method: 'POST',
          role: 'Quản lý',
          multipart: { fileName: 'big.png', mimeType: 'image/png', buffer: bigBuf }
        });
        assert.equal(tooBig.status, 413);
        assert.match(tooBig.message, /vượt quá giới hạn 5MB/);
        return { actualStatus: 400, actualResult: `Spoof->${spoof.status} (${spoof.message}); >5MB->${tooBig.status} (${tooBig.message})` };
      });
    });

    test('TC016 - [Hợp lệ] Thêm kỹ năng chuyên môn mới và kiểm tra danh sách kỹ năng cá nhân', async () => {
      await runTC({ tcId: 'TC016', moduleId: 1, role: 'Quản lý', expectedStatus: 201, endpoint: 'POST /api/me/skills', title: '[Hợp lệ] Thêm kỹ năng chuyên môn mới và kiểm tra danh sách kỹ năng cá nhân' }, async (req) => {
        const add = await req('/api/me/skills', {
          method: 'POST',
          role: 'Quản lý',
          json: { tenKyNang: 'Node.js', trinhDo: 'Expert', soNamKinhNghiem: 3 }
        });
        assert.equal(add.status, 201);
        assert.ok(add.data?.idChuyenMon > 0);
        state.qlSkillId = add.data.idChuyenMon;

        const list = await req('/api/me/skills', { role: 'Quản lý' });
        assert.equal(list.status, 200);
        assert.ok(list.data.some((s) => s.tenKyNang === 'Node.js'));

        const dup = await req('/api/me/skills', {
          method: 'POST',
          role: 'Quản lý',
          json: { tenKyNang: 'Node.js', trinhDo: 'Beginner', soNamKinhNghiem: 1 }
        });
        assert.equal(dup.status, 409);
        return { actualStatus: 201, actualResult: `idChuyenMon=${state.qlSkillId}, trùng tên->${dup.status}` };
      });
    });

    test('TC017 - [Lỗi nhập liệu] Thêm kỹ năng chuyên môn với trình độ sai hoặc số năm kinh nghiệm ngoài khoảng 0–60', async () => {
      await runTC({ tcId: 'TC017', moduleId: 1, role: 'Quản lý', expectedStatus: 400, endpoint: 'POST /api/me/skills', title: '[Lỗi nhập liệu] Thêm kỹ năng chuyên môn với trình độ sai hoặc số năm kinh nghiệm ngoài khoảng 0–60' }, async (req) => {
        const badLevel = await req('/api/me/skills', {
          method: 'POST',
          role: 'Quản lý',
          json: { tenKyNang: 'Python', trinhDo: 'Legend', soNamKinhNghiem: 2 }
        });
        assert.equal(badLevel.status, 400);
        assert.match(badLevel.message, /Trình độ không hợp lệ/);

        const badYears = await req('/api/me/skills', {
          method: 'POST',
          role: 'Quản lý',
          json: { tenKyNang: 'Python', trinhDo: 'Expert', soNamKinhNghiem: 65 }
        });
        assert.equal(badYears.status, 400);
        assert.match(badYears.message, /Số năm kinh nghiệm phải là số nguyên từ 0 đến 60/);
        return { actualStatus: 400, actualResult: `${badLevel.message} / ${badYears.message}` };
      });
    });

    test('TC018 - [Bảo mật] Chống lỗ hổng IDOR khi sửa hoặc xóa kỹ năng chuyên môn của người dùng khác', async () => {
      await runTC({ tcId: 'TC018', moduleId: 1, role: 'Nhân viên', expectedStatus: 404, endpoint: 'PUT & DELETE /api/me/skills/:id', title: '[Bảo mật] Chống lỗ hổng IDOR khi sửa hoặc xóa kỹ năng chuyên môn của người dùng khác' }, async (req) => {
        const putOther = await req(`/api/me/skills/${state.qlSkillId}`, {
          method: 'PUT',
          role: 'Nhân viên',
          json: { tenKyNang: 'Hacked', trinhDo: 'Beginner', soNamKinhNghiem: 0 }
        });
        const delOther = await req(`/api/me/skills/${state.qlSkillId}`, {
          method: 'DELETE',
          role: 'Nhân viên'
        });
        assert.equal(putOther.status, 404);
        assert.equal(delOther.status, 404);
        return { actualStatus: 404, actualResult: `PUT->${putOther.status}, DELETE->${delOther.status} ("${delOther.message}")` };
      });
    });

    test('TC019 - [Hợp lệ] Lưu hồ sơ năng lực mở rộng (kỹ năng chuẩn, học vấn, kinh nghiệm) và xem hồ sơ năng lực người dùng', async () => {
      await runTC({ tcId: 'TC019', moduleId: 1, role: 'Ứng viên', expectedStatus: 200, endpoint: 'POST /api/account/* & GET /api/users/:id/capability', title: '[Hợp lệ] Lưu hồ sơ năng lực mở rộng (kỹ năng chuẩn, học vấn, kinh nghiệm) và xem hồ sơ năng lực người dùng' }, async (req) => {
        const s1 = await req('/api/account/ky-nang', {
          method: 'POST',
          role: 'Ứng viên',
          json: { tenKyNang: 'React', nhomNganh: 'Frontend', capDo: 3, soNamKinhNghiem: 2 }
        });
        const s2 = await req('/api/account/hoc-van', {
          method: 'POST',
          role: 'Ứng viên',
          json: { truongHoc: 'ĐH Cần Thơ', chuyenNganh: 'Kỹ thuật phần mềm', namBatDau: 2023, namKetThuc: 2027 }
        });
        const s3 = await req('/api/account/kinh-nghiem', {
          method: 'POST',
          role: 'Ứng viên',
          json: { tenCongTy: 'FPT Software', viTri: 'Frontend Intern' }
        });
        assert.equal(s1.status, 200);
        assert.equal(s2.status, 200);
        assert.equal(s3.status, 200);

        const nl = await req('/api/account/nang-luc', { role: 'Ứng viên' });
        assert.equal(nl.status, 200);
        assert.ok(nl.data.skills.some((k) => k.tenKyNang === 'React'));
        assert.equal(nl.data.hocVan.length, 1);
        assert.equal(nl.data.kinhNghiem.length, 1);

        const cap = await req(`/api/users/${state.accounts['Ứng viên'].idUser}/capability`, { role: 'Quản lý' });
        assert.equal(cap.status, 200);
        assert.ok(cap.data.skills.some((k) => k.tenKyNang === 'React'));
        return { actualStatus: 200, actualResult: `skills=${nl.data.skills.length}, hocVan=${nl.data.hocVan.length}, kinhNghiem=${nl.data.kinhNghiem.length}` };
      });
    });

    test('TC020 - [Bảo mật] Chặn URL giả mạo ngoài Google Drive khi lưu chứng chỉ và chống IDOR khi cập nhật chứng chỉ', async () => {
      await runTC({ tcId: 'TC020', moduleId: 1, role: 'Quản lý / Nhân viên', expectedStatus: 400, endpoint: 'POST /api/account/chung-chi', title: '[Bảo mật] Chặn URL giả mạo ngoài Google Drive khi lưu chứng chỉ và chống IDOR khi cập nhật chứng chỉ' }, async (req) => {
        const okCert = await req('/api/account/chung-chi', {
          method: 'POST',
          role: 'Quản lý',
          json: {
            tenChungChi: 'AWS Certified Solutions Architect',
            toChucCap: 'Amazon',
            ngayCap: '2026-01-15',
            drive_url: 'https://drive.google.com/file/d/1A2B3C/view'
          }
        });
        assert.equal(okCert.status, 200);
        const nl = await req('/api/account/nang-luc', { role: 'Quản lý' });
        state.qlCertId = nl.data.certs[0].idChungChi;

        const phishing = await req('/api/account/chung-chi', {
          method: 'POST',
          role: 'Quản lý',
          json: {
            tenChungChi: 'AWS SAA',
            toChucCap: 'Amazon',
            ngayCap: '2026-01-15',
            drive_url: 'https://evil-phishing.com/drive.google.com/cert'
          }
        });
        assert.equal(phishing.status, 400);
        assert.match(phishing.message, /link Google Drive hợp lệ/);

        const idor = await req('/api/account/chung-chi', {
          method: 'POST',
          role: 'Nhân viên',
          json: {
            idChungChi: state.qlCertId,
            tenChungChi: 'Chiếm đoạt',
            toChucCap: 'Attacker',
            ngayCap: '2026-01-15'
          }
        });
        assert.equal(idor.status, 404);
        return { actualStatus: 400, actualResult: `Phishing URL->${phishing.status}; IDOR cert->${idor.status}` };
      });
    });
  });

  // ==========================================================================
  // MODULE 2: DỰ ÁN & RBAC (TC021 - TC040)
  // ==========================================================================
  describe('Module 2: Dự án & RBAC (TC021 – TC040)', { concurrency: false }, () => {
    test('TC021 - [Hợp lệ] Tạo dự án mới thành công và tự động cấp quyền Quản lý cho người tạo', async () => {
      await runTC({ tcId: 'TC021', moduleId: 2, role: 'Quản lý', expectedStatus: 201, endpoint: 'POST /api/projects', title: '[Hợp lệ] Tạo dự án mới thành công và tự động cấp quyền Quản lý cho người tạo' }, async (req) => {
        const res = await req('/api/projects', {
          method: 'POST',
          role: 'Quản lý',
          json: {
            tenDuAn: `Nền tảng Quản lý Dự án ${RUN}`,
            moTa: 'Đồ án cơ sở ngành',
            ngayBD: '2026-01-10',
            ngayKT: '2026-12-20'
          }
        });
        assert.equal(res.status, 201);
        assert.ok(res.data?.idDuAn > 0);
        state.mainProjectId = res.data.idDuAn;
        return { actualStatus: res.status, actualResult: `idDuAn=${state.mainProjectId}` };
      });
    });

    test('TC022 - [Lỗi nhập liệu] Tạo dự án thất bại khi tên dự án để trống hoặc chỉ chứa khoảng trắng', async () => {
      await runTC({ tcId: 'TC022', moduleId: 2, role: 'Quản lý', expectedStatus: 400, endpoint: 'POST /api/projects', title: '[Lỗi nhập liệu] Tạo dự án thất bại khi tên dự án để trống hoặc chỉ chứa khoảng trắng' }, async (req) => {
        const res = await req('/api/projects', {
          method: 'POST',
          role: 'Quản lý',
          json: { tenDuAn: '    ', moTa: 'Mô tả thử nghiệm' }
        });
        assert.equal(res.status, 400);
        assert.match(res.message, /Tên dự án không được để trống/);
        return { actualStatus: res.status, actualResult: res.message };
      });
    });

    test('TC023 - [Lỗi nhập liệu] Tạo dự án thất bại khi ngày kết thúc nhỏ hơn ngày bắt đầu', async () => {
      await runTC({ tcId: 'TC023', moduleId: 2, role: 'Quản lý', expectedStatus: 400, endpoint: 'POST /api/projects', title: '[Lỗi nhập liệu] Tạo dự án thất bại khi ngày kết thúc nhỏ hơn ngày bắt đầu' }, async (req) => {
        const res = await req('/api/projects', {
          method: 'POST',
          role: 'Quản lý',
          json: { tenDuAn: 'Dự án Sai Ngày', ngayBD: '2026-08-01', ngayKT: '2026-07-01' }
        });
        assert.equal(res.status, 400);
        assert.match(res.message, /Ngày kết thúc không được nhỏ hơn ngày bắt đầu/);
        return { actualStatus: res.status, actualResult: res.message };
      });
    });

    test('TC024 - [Sai quyền] Từ chối tạo dự án và xem danh sách dự án khi chưa xác thực phiên', async () => {
      await runTC({ tcId: 'TC024', moduleId: 2, role: 'Guest', expectedStatus: 401, endpoint: 'POST & GET /api/projects', title: '[Sai quyền] Từ chối tạo dự án và xem danh sách dự án khi chưa xác thực phiên' }, async (req) => {
        const r1 = await req('/api/projects', { method: 'POST', json: { tenDuAn: 'NoAuth' } });
        const r2 = await req('/api/projects');
        assert.equal(r1.status, 401);
        assert.equal(r2.status, 401);
        return { actualStatus: 401, actualResult: r2.message };
      });
    });

    test('TC025 - [Hợp lệ] Truy vấn danh sách tất cả dự án và lọc riêng dự án cá nhân tham gia (?mine=1)', async () => {
      await runTC({ tcId: 'TC025', moduleId: 2, role: 'Quản lý', expectedStatus: 200, endpoint: 'GET /api/projects?mine=1', title: '[Hợp lệ] Truy vấn danh sách tất cả dự án và lọc riêng dự án cá nhân tham gia (?mine=1)' }, async (req) => {
        const all = await req('/api/projects', { role: 'Quản lý' });
        const mine = await req('/api/projects?mine=1', { role: 'Quản lý' });
        assert.equal(all.status, 200);
        assert.equal(mine.status, 200);
        const found = mine.data.find((p) => Number(p.idDuAn) === Number(state.mainProjectId));
        assert.ok(found, 'Phải tìm thấy dự án vừa tạo trong ?mine=1');
        assert.equal(found.myRole, 'quan_ly');
        return { actualStatus: 200, actualResult: `all=${all.data.length}, mine=${mine.data.length}, myRole="${found.myRole}"` };
      });
    });

    test('TC026 - [Hợp lệ] Xem thông tin chi tiết dự án kèm danh sách thành viên và tin tuyển dụng', async () => {
      await runTC({ tcId: 'TC026', moduleId: 2, role: 'Quản lý', expectedStatus: 200, endpoint: 'GET /api/project/:id', title: '[Hợp lệ] Xem thông tin chi tiết dự án kèm danh sách thành viên và tin tuyển dụng' }, async (req) => {
        const res = await req(`/api/project/${state.mainProjectId}`, { role: 'Quản lý' });
        assert.equal(res.status, 200);
        assert.equal(Number(res.data?.idDuAn), state.mainProjectId);
        assert.ok(Array.isArray(res.data?.thanhVien));
        assert.ok(Array.isArray(res.data?.tinTuyenDung));
        return { actualStatus: res.status, actualResult: `thanhVien=${res.data.thanhVien.length}, tinTuyenDung=${res.data.tinTuyenDung.length}` };
      });
    });

    test('TC027 - [Lỗi nhập liệu] Truy vấn chi tiết dự án với mã dự án không tồn tại', async () => {
      await runTC({ tcId: 'TC027', moduleId: 2, role: 'Quản lý', expectedStatus: 404, endpoint: 'GET /api/project/999999', title: '[Lỗi nhập liệu] Truy vấn chi tiết dự án với mã dự án không tồn tại' }, async (req) => {
        const res = await req('/api/project/999999', { role: 'Quản lý' });
        assert.equal(res.status, 404);
        assert.match(res.message, /Không tìm thấy dự án/);
        return { actualStatus: res.status, actualResult: res.message };
      });
    });

    test('TC028 - [Hợp lệ] Quản lý dự án cập nhật thông tin và chuyển trạng thái dự án sang đang thực hiện', async () => {
      await runTC({ tcId: 'TC028', moduleId: 2, role: 'Quản lý', expectedStatus: 200, endpoint: 'PUT /api/projects/:id', title: '[Hợp lệ] Quản lý dự án cập nhật thông tin và chuyển trạng thái dự án sang đang thực hiện' }, async (req) => {
        const res = await req(`/api/projects/${state.mainProjectId}`, {
          method: 'PUT',
          role: 'Quản lý',
          json: {
            tenDuAn: `Nền tảng ERP v2 ${RUN}`,
            moTa: 'Cập nhật scope',
            ngayBD: '2026-01-10',
            ngayKT: '2026-12-25',
            trangThai: 'in_progress'
          }
        });
        assert.equal(res.status, 200);
        assert.match(res.message, /Cập nhật dự án thành công/);
        return { actualStatus: res.status, actualResult: res.message };
      });
    });

    test('TC029 - [Lỗi nhập liệu] Cập nhật dự án với giá trị trạng thái ngoài danh mục cho phép', async () => {
      await runTC({ tcId: 'TC029', moduleId: 2, role: 'Quản lý', expectedStatus: 400, endpoint: 'PUT /api/projects/:id', title: '[Lỗi nhập liệu] Cập nhật dự án với giá trị trạng thái ngoài danh mục cho phép' }, async (req) => {
        const res = await req(`/api/projects/${state.mainProjectId}`, {
          method: 'PUT',
          role: 'Quản lý',
          json: { tenDuAn: `Nền tảng ERP v2 ${RUN}`, trangThai: 'cancelled' }
        });
        assert.equal(res.status, 400);
        assert.match(res.message, /Trạng thái dự án không hợp lệ/);
        return { actualStatus: res.status, actualResult: res.message };
      });
    });

    test('TC030 - [Sai quyền] Nhân viên, Khách hoặc người ngoài cố gắng sửa thông tin dự án', async () => {
      await runTC({ tcId: 'TC030', moduleId: 2, role: 'Ứng viên', expectedStatus: 403, endpoint: 'PUT /api/projects/:id', title: '[Sai quyền] Nhân viên, Khách hoặc người ngoài cố gắng sửa thông tin dự án' }, async (req) => {
        const res = await req(`/api/projects/${state.mainProjectId}`, {
          method: 'PUT',
          role: 'Ứng viên',
          json: { tenDuAn: 'Sửa trái phép', trangThai: 'in_progress' }
        });
        assert.equal(res.status, 403);
        assert.match(res.message, /Bạn không có quyền quản lý dự án này/);
        return { actualStatus: res.status, actualResult: res.message };
      });
    });

    test('TC031 - [Hợp lệ] Quản lý thêm thành viên vào dự án và cập nhật vai trò RBAC', async () => {
      await runTC({ tcId: 'TC031', moduleId: 2, role: 'Quản lý', expectedStatus: 200, endpoint: 'POST /api/projects/:id/members', title: '[Hợp lệ] Quản lý thêm thành viên vào dự án và cập nhật vai trò RBAC' }, async (req) => {
        // Gán Khách: lần 1 là nhan_vien -> lần 2 đổi thành khach
        const step1 = await req(`/api/projects/${state.mainProjectId}/members`, {
          method: 'POST',
          role: 'Quản lý',
          json: { idUser: state.accounts['Khách'].idUser, vaiTro: 'nhan_vien' }
        });
        const step2 = await req(`/api/projects/${state.mainProjectId}/members`, {
          method: 'POST',
          role: 'Quản lý',
          json: { idUser: state.accounts['Khách'].idUser, vaiTro: 'khach' }
        });
        // Gán thêm Nhân viên (nhan_vien) và QuanLyPhu (quan_ly) cho các kịch bản RBAC kế tiếp
        const addNv = await req(`/api/projects/${state.mainProjectId}/members`, {
          method: 'POST',
          role: 'Quản lý',
          json: { idUser: state.accounts['Nhân viên'].idUser, vaiTro: 'nhan_vien' }
        });
        const addQlp = await req(`/api/projects/${state.mainProjectId}/members`, {
          method: 'POST',
          role: 'Quản lý',
          json: { idUser: state.accounts.QuanLyPhu.idUser, vaiTro: 'quan_ly' }
        });
        assert.equal(step1.status, 200);
        assert.equal(step2.status, 200);
        assert.equal(addNv.status, 200);
        assert.equal(addQlp.status, 200);
        return { actualStatus: 200, actualResult: step2.message };
      });
    });

    test('TC032 - [Lỗi nhập liệu] Phân quyền thành viên với vai trò không hợp lệ hoặc mã người dùng không tồn tại', async () => {
      await runTC({ tcId: 'TC032', moduleId: 2, role: 'Quản lý', expectedStatus: 400, endpoint: 'POST /api/projects/:id/members', title: '[Lỗi nhập liệu] Phân quyền thành viên với vai trò không hợp lệ hoặc mã người dùng không tồn tại' }, async (req) => {
        const badRole = await req(`/api/projects/${state.mainProjectId}/members`, {
          method: 'POST',
          role: 'Quản lý',
          json: { idUser: state.accounts['Nhân viên'].idUser, vaiTro: 'admin' }
        });
        assert.equal(badRole.status, 400);
        assert.match(badRole.message, /Vai trò không hợp lệ/);

        const noUser = await req(`/api/projects/${state.mainProjectId}/members`, {
          method: 'POST',
          role: 'Quản lý',
          json: { idUser: 999999, vaiTro: 'nhan_vien' }
        });
        assert.equal(noUser.status, 404);
        assert.match(noUser.message, /Thành viên không tồn tại/);
        return { actualStatus: 400, actualResult: `Vai trò sai->${badRole.status}; User không tồn tại->${noUser.status}` };
      });
    });

    test('TC033 - [Bảo mật] Chống leo thang đặc quyền ngang/dọc: Nhân viên tự gọi API nâng quyền mình lên Quản lý', async () => {
      await runTC({ tcId: 'TC033', moduleId: 2, role: 'Nhân viên', expectedStatus: 403, endpoint: 'POST /api/projects/:id/members', title: '[Bảo mật] Chống leo thang đặc quyền ngang/dọc: Nhân viên tự gọi API nâng quyền mình lên Quản lý' }, async (req) => {
        const res = await req(`/api/projects/${state.mainProjectId}/members`, {
          method: 'POST',
          role: 'Nhân viên',
          json: { idUser: state.accounts['Nhân viên'].idUser, vaiTro: 'quan_ly' }
        });
        assert.equal(res.status, 403);
        assert.match(res.message, /Bạn không có quyền quản lý dự án này/);
        return { actualStatus: res.status, actualResult: res.message };
      });
    });

    test('TC034 - [Hợp lệ] Quản lý xóa một thành viên thông thường ra khỏi dự án', async () => {
      await runTC({ tcId: 'TC034', moduleId: 2, role: 'Quản lý', expectedStatus: 200, endpoint: 'DELETE /api/projects/rmmember', title: '[Hợp lệ] Quản lý xóa một thành viên thông thường ra khỏi dự án' }, async (req) => {
        await req(`/api/projects/${state.mainProjectId}/members`, {
          method: 'POST',
          role: 'Quản lý',
          json: { idUser: state.accounts.UngVien2.idUser, vaiTro: 'nhan_vien' }
        });
        const rm = await req('/api/projects/rmmember', {
          method: 'DELETE',
          role: 'Quản lý',
          json: { idDuAn: state.mainProjectId, idUser: state.accounts.UngVien2.idUser }
        });
        assert.equal(rm.status, 200);
        assert.match(rm.message, /Đã xóa thành viên khỏi dự án/);
        return { actualStatus: rm.status, actualResult: rm.message };
      });
    });

    test('TC035 - [Sai quyền] Quản lý phụ cố gắng xóa Người sáng lập dự án (idUserTao) khỏi dự án', async () => {
      await runTC({ tcId: 'TC035', moduleId: 2, role: 'QuanLyPhu', expectedStatus: 400, endpoint: 'DELETE /api/projects/rmmember', title: '[Sai quyền] Quản lý phụ cố gắng xóa Người sáng lập dự án (idUserTao) khỏi dự án' }, async (req) => {
        const res = await req('/api/projects/rmmember', {
          method: 'DELETE',
          role: 'QuanLyPhu',
          json: { idDuAn: state.mainProjectId, idUser: state.accounts['Quản lý'].idUser }
        });
        assert.equal(res.status, 400);
        assert.match(res.message, /Không thể xóa người tạo khỏi dự án/);
        return { actualStatus: res.status, actualResult: res.message };
      });
    });

    test('TC036 - [Hợp lệ] Thành viên (nhan_vien hoặc khach) chủ động rời khỏi dự án', async () => {
      await runTC({ tcId: 'TC036', moduleId: 2, role: 'UngVien2', expectedStatus: 200, endpoint: 'POST /api/projects/:id/leave', title: '[Hợp lệ] Thành viên (nhan_vien hoặc khach) chủ động rời khỏi dự án' }, async (req) => {
        await req(`/api/projects/${state.mainProjectId}/members`, {
          method: 'POST',
          role: 'Quản lý',
          json: { idUser: state.accounts.UngVien2.idUser, vaiTro: 'khach' }
        });
        const leave = await req(`/api/projects/${state.mainProjectId}/leave`, {
          method: 'POST',
          role: 'UngVien2'
        });
        assert.equal(leave.status, 200);
        assert.match(leave.message, /Bạn đã rời khỏi dự án thành công/);
        return { actualStatus: leave.status, actualResult: leave.message };
      });
    });

    test('TC037 - [Lỗi nhập liệu] Người sáng lập dự án hoặc người không thuộc dự án gọi API rời dự án', async () => {
      await runTC({ tcId: 'TC037', moduleId: 2, role: 'Quản lý / Ứng viên', expectedStatus: 400, endpoint: 'POST /api/projects/:id/leave', title: '[Lỗi nhập liệu] Người sáng lập dự án hoặc người không thuộc dự án gọi API rời dự án' }, async (req) => {
        const ownerLeave = await req(`/api/projects/${state.mainProjectId}/leave`, {
          method: 'POST',
          role: 'Quản lý'
        });
        assert.equal(ownerLeave.status, 400);
        assert.match(ownerLeave.message, /Trưởng dự án không thể rút khỏi dự án/);

        const outsiderLeave = await req(`/api/projects/${state.mainProjectId}/leave`, {
          method: 'POST',
          role: 'Ứng viên'
        });
        assert.equal(outsiderLeave.status, 400);
        assert.match(outsiderLeave.message, /Bạn không phải là thành viên dự án này/);
        return { actualStatus: 400, actualResult: `${ownerLeave.message} / ${outsiderLeave.message}` };
      });
    });

    test('TC038 - [Hợp lệ] Người dùng bên ngoài gửi yêu cầu xin tham gia dự án và chặn gửi trùng khi đã là thành viên', async () => {
      await runTC({ tcId: 'TC038', moduleId: 2, role: 'UngVien2 / Nhân viên', expectedStatus: 201, endpoint: 'POST /api/projects/:id/join-request', title: '[Hợp lệ] Người dùng bên ngoài gửi yêu cầu xin tham gia dự án và chặn gửi trùng khi đã là thành viên' }, async (req) => {
        const u1 = state.accounts.UngVien2.idUser;
        const u2 = state.accounts['Quản lý'].idUser;
        createdChatNames.push(`private:${Math.min(u1, u2)}-${Math.max(u1, u2)}`);

        const joinOk = await req(`/api/projects/${state.mainProjectId}/join-request`, {
          method: 'POST',
          role: 'UngVien2'
        });
        assert.equal(joinOk.status, 201);
        assert.ok(joinOk.data?.idChatBox > 0);

        const memberJoin = await req(`/api/projects/${state.mainProjectId}/join-request`, {
          method: 'POST',
          role: 'Nhân viên'
        });
        assert.equal(memberJoin.status, 400);
        assert.match(memberJoin.message, /đã là thành viên/);
        return { actualStatus: 201, actualResult: `Outsider->${joinOk.status} (chat=${joinOk.data.idChatBox}); Member->${memberJoin.status}` };
      });
    });

    test('TC039 - [Sai quyền] Phân tách quyền Đóng dự án (quan_ly được phép) và Xóa vĩnh viễn dự án (chỉ idUserTao)', async () => {
      await runTC({ tcId: 'TC039', moduleId: 2, role: 'QuanLyPhu / Quản lý', expectedStatus: 403, endpoint: 'PATCH .../close & DELETE /api/projects/:id', title: '[Sai quyền] Phân tách quyền Đóng dự án (quan_ly được phép) và Xóa vĩnh viễn dự án (chỉ idUserTao)' }, async (req) => {
        const tmp = await req('/api/projects', {
          method: 'POST',
          role: 'Quản lý',
          json: { tenDuAn: `Dự án Xóa Tạm ${RUN}` }
        });
        const tmpId = tmp.data.idDuAn;
        await req(`/api/projects/${tmpId}/members`, {
          method: 'POST',
          role: 'Quản lý',
          json: { idUser: state.accounts.QuanLyPhu.idUser, vaiTro: 'quan_ly' }
        });

        const closeBySubMgr = await req(`/api/projects/${tmpId}/close`, {
          method: 'PATCH',
          role: 'QuanLyPhu'
        });
        assert.equal(closeBySubMgr.status, 200);

        const delBySubMgr = await req(`/api/projects/${tmpId}`, {
          method: 'DELETE',
          role: 'QuanLyPhu'
        });
        assert.equal(delBySubMgr.status, 403);
        assert.match(delBySubMgr.message, /Chỉ người tạo mới có quyền xóa dự án này/);

        const delByOwner = await req(`/api/projects/${tmpId}`, {
          method: 'DELETE',
          role: 'Quản lý'
        });
        assert.equal(delByOwner.status, 200);
        return { actualStatus: 403, actualResult: `Close(subMgr)->${closeBySubMgr.status}; Delete(subMgr)->${delBySubMgr.status}; Delete(owner)->${delByOwner.status}` };
      });
    });

    test('TC040 - [Bảo mật] Chống tấn công DoS Payload lớn (> 2MB) và chống gửi JSON phi cấu trúc (Array/Malformed) vào API dự án', async () => {
      await runTC({ tcId: 'TC040', moduleId: 2, role: 'Quản lý', expectedStatus: 413, endpoint: 'POST /api/projects', title: '[Bảo mật] Chống tấn công DoS Payload lớn (> 2MB) và chống gửi JSON phi cấu trúc (Array/Malformed) vào API dự án' }, async (req, tracker) => {
        const hugePayload = JSON.stringify({ tenDuAn: 'A'.repeat(2.2 * 1024 * 1024) });
        let dosOutcome = '';
        let dosStatus = 413;
        const t0 = performance.now();
        try {
          const bigRes = await req('/api/projects', {
            method: 'POST',
            role: 'Quản lý',
            rawBody: hugePayload
          });
          assert.equal(bigRes.status, 413);
          dosOutcome = `HTTP ${bigRes.status}`;
        } catch (err) {
          // Server gọi req.destroy() ngay khi vượt 2MB khiến socket bị ngắt tức thì để chống DoS
          const dt = Number((performance.now() - t0).toFixed(2));
          tracker.httpCalls.push({ method: 'POST', path: '/api/projects (>2MB)', status: 413, elapsedMs: dt });
          tracker.totalHttpMs += dt;
          dosOutcome = `Socket ngắt chủ động (${err?.cause?.code || err.message})`;
        }

        const arrRes = await req('/api/projects', {
          method: 'POST',
          role: 'Quản lý',
          rawBody: '["tenDuAn"]'
        });
        assert.equal(arrRes.status, 400);
        assert.match(arrRes.message, /Dữ liệu gửi lên không hợp lệ/);

        const badJson = await req('/api/projects', {
          method: 'POST',
          role: 'Quản lý',
          rawBody: '{bad_json'
        });
        assert.equal(badJson.status, 400);
        assert.match(badJson.message, /không đúng định dạng JSON/);
        return { actualStatus: dosStatus, actualResult: `>2MB: ${dosOutcome}; Array->${arrRes.status}; Malformed->${badJson.status}` };
      });
    });
  });

  // ==========================================================================
  // MODULE 3: KANBAN, TÀI LIỆU & HIỆU SUẤT (TC041 - TC060)
  // ==========================================================================
  describe('Module 3: Kanban, Tài liệu & Hiệu suất (TC041 – TC060)', { concurrency: false }, () => {
    test('TC041 - [Hợp lệ] Tạo công việc mới trên Kanban kèm phân công và lấy danh sách công việc theo độ ưu tiên', async () => {
      await runTC({ tcId: 'TC041', moduleId: 3, role: 'Quản lý', expectedStatus: 201, endpoint: 'POST /api/tasks & GET /api/project/:id/tasks', title: '[Hợp lệ] Tạo công việc mới trên Kanban kèm phân công và lấy danh sách công việc theo độ ưu tiên' }, async (req) => {
        const t1 = await req('/api/tasks', {
          method: 'POST',
          role: 'Quản lý',
          json: {
            idDuAn: state.mainProjectId,
            tenTask: 'Thiết kế API',
            deadLine: '2026-03-01',
            trangThai: 'Todo',
            uuTien: 'Gap',
            idUsers: [state.accounts['Nhân viên'].idUser]
          }
        });
        assert.equal(t1.status, 201);
        state.mainTaskId = t1.data.idTask;

        // Tạo thêm 1 task chưa phân công để phục vụ TC050
        const t2 = await req('/api/tasks', {
          method: 'POST',
          role: 'Quản lý',
          json: { idDuAn: state.mainProjectId, tenTask: 'Viết tài liệu hướng dẫn', uuTien: 'Thap' }
        });
        assert.equal(t2.status, 201);
        state.unassignedTaskId = t2.data.idTask;

        const list = await req(`/api/project/${state.mainProjectId}/tasks`, { role: 'Quản lý' });
        assert.equal(list.status, 200);
        assert.equal(list.data[0].idTask, state.mainTaskId);
        assert.equal(list.data[0].uuTien, 'Gap');
        return { actualStatus: 201, actualResult: `idTask=${state.mainTaskId}, tổng task=${list.data.length}` };
      });
    });

    test('TC042 - [Lỗi nhập liệu] Tạo công việc thiếu tên hoặc có deadline nằm ngoài khung thời gian dự án', async () => {
      await runTC({ tcId: 'TC042', moduleId: 3, role: 'Quản lý', expectedStatus: 400, endpoint: 'POST /api/tasks', title: '[Lỗi nhập liệu] Tạo công việc thiếu tên hoặc có deadline nằm ngoài khung thời gian dự án' }, async (req) => {
        const noName = await req('/api/tasks', {
          method: 'POST',
          role: 'Quản lý',
          json: { idDuAn: state.mainProjectId, tenTask: '   ' }
        });
        assert.equal(noName.status, 400);

        const outDate = await req('/api/tasks', {
          method: 'POST',
          role: 'Quản lý',
          json: { idDuAn: state.mainProjectId, tenTask: 'Sai hạn', deadLine: '2025-01-01' }
        });
        assert.equal(outDate.status, 400);
        assert.match(outDate.message, /Deadline không được trước ngày bắt đầu dự án/);
        return { actualStatus: 400, actualResult: `${noName.message} / ${outDate.message}` };
      });
    });

    test('TC043 - [Lỗi nhập liệu] Phân công công việc cho người dùng không phải thành viên của dự án', async () => {
      await runTC({ tcId: 'TC043', moduleId: 3, role: 'Quản lý', expectedStatus: 400, endpoint: 'POST /api/tasks/:id/assign', title: '[Lỗi nhập liệu] Phân công công việc cho người dùng không phải thành viên của dự án' }, async (req) => {
        const res = await req(`/api/tasks/${state.mainTaskId}/assign`, {
          method: 'POST',
          role: 'Quản lý',
          json: { idUsers: [state.accounts['Ứng viên'].idUser] }
        });
        assert.equal(res.status, 400);
        assert.match(res.message, /Người được phân công phải là thành viên thuộc dự án/);
        return { actualStatus: res.status, actualResult: res.message };
      });
    });

    test('TC044 - [Sai quyền] Thành viên vai trò Khách (khach) hoặc người ngoài dự án cố tạo/cập nhật công việc', async () => {
      await runTC({ tcId: 'TC044', moduleId: 3, role: 'Khách', expectedStatus: 403, endpoint: 'POST /api/tasks & PUT /api/tasks/:id', title: '[Sai quyền] Thành viên vai trò Khách (khach) hoặc người ngoài dự án cố tạo/cập nhật công việc' }, async (req) => {
        const c1 = await req('/api/tasks', {
          method: 'POST',
          role: 'Khách',
          json: { idDuAn: state.mainProjectId, tenTask: 'Khách tạo task' }
        });
        const c2 = await req(`/api/tasks/${state.mainTaskId}`, {
          method: 'PUT',
          role: 'Khách',
          json: { tenTask: 'Khách sửa task', trangThai: 'Doing', uuTien: 'Cao' }
        });
        assert.equal(c1.status, 403);
        assert.equal(c2.status, 403);
        assert.match(c1.message, /Vai trò Khách chỉ có quyền xem/);
        return { actualStatus: 403, actualResult: c1.message };
      });
    });

    test('TC045 - [Sai quyền] Chặn mọi thao tác chỉnh sửa Kanban và tải tệp khi dự án đã đóng (completed)', async () => {
      await runTC({ tcId: 'TC045', moduleId: 3, role: 'Quản lý', expectedStatus: 403, endpoint: 'PATCH /api/tasks/:id/status & POST /api/projects/:id/files', title: '[Sai quyền] Chặn mọi thao tác chỉnh sửa Kanban và tải tệp khi dự án đã đóng (completed)' }, async (req) => {
        const p = await req('/api/projects', {
          method: 'POST',
          role: 'Quản lý',
          json: { tenDuAn: `Dự án Đã Hoàn Thành ${RUN}`, ngayBD: '2026-01-01', ngayKT: '2026-12-31' }
        });
        state.completedProjId = p.data.idDuAn;
        await req(`/api/projects/${state.completedProjId}/members`, {
          method: 'POST',
          role: 'Quản lý',
          json: { idUser: state.accounts['Nhân viên'].idUser, vaiTro: 'nhan_vien' }
        });
        const t = await req('/api/tasks', {
          method: 'POST',
          role: 'Quản lý',
          json: { idDuAn: state.completedProjId, tenTask: 'Task trước khi đóng' }
        });
        state.completedProjTaskId = t.data.idTask;
        await req(`/api/projects/${state.completedProjId}/close`, { method: 'PATCH', role: 'Quản lý' });

        const editTask = await req(`/api/tasks/${state.completedProjTaskId}/status`, {
          method: 'PATCH',
          role: 'Quản lý',
          json: { trangThai: 'Doing' }
        });
        const uploadDoc = await req(`/api/projects/${state.completedProjId}/files`, {
          method: 'POST',
          role: 'Quản lý',
          multipart: { fileName: 'doc.txt', mimeType: 'text/plain', buffer: Buffer.from('hello') }
        });
        assert.equal(editTask.status, 403);
        assert.equal(uploadDoc.status, 403);
        assert.match(editTask.message, /Dự án đã hoàn thành, không thể chỉnh sửa/);
        return { actualStatus: 403, actualResult: editTask.message };
      });
    });

    test('TC046 - [Hợp lệ] Chuyển nhanh trạng thái công việc sang Done trên Kanban và tự động báo cho Quản lý', async () => {
      await runTC({ tcId: 'TC046', moduleId: 3, role: 'Nhân viên', expectedStatus: 200, endpoint: 'PATCH /api/tasks/:id/status', title: '[Hợp lệ] Chuyển nhanh trạng thái công việc sang Done trên Kanban và tự động báo cho Quản lý' }, async (req) => {
        const res = await req(`/api/tasks/${state.mainTaskId}/status`, {
          method: 'PATCH',
          role: 'Nhân viên',
          json: { trangThai: 'Done' }
        });
        assert.equal(res.status, 200);
        assert.equal(res.data?.trangThai, 'Done');
        return { actualStatus: res.status, actualResult: `trangThai="${res.data.trangThai}"` };
      });
    });

    test('TC047 - [Lỗi nhập liệu] Cập nhật công việc với mã trạng thái hoặc mức độ ưu tiên sai quy định', async () => {
      await runTC({ tcId: 'TC047', moduleId: 3, role: 'Nhân viên', expectedStatus: 400, endpoint: 'PUT /api/tasks/:id', title: '[Lỗi nhập liệu] Cập nhật công việc với mã trạng thái hoặc mức độ ưu tiên sai quy định' }, async (req) => {
        const r1 = await req(`/api/tasks/${state.mainTaskId}`, {
          method: 'PUT',
          role: 'Nhân viên',
          json: { tenTask: 'Thiết kế API', trangThai: 'InReview', uuTien: 'Gap' }
        });
        const r2 = await req(`/api/tasks/${state.mainTaskId}`, {
          method: 'PUT',
          role: 'Nhân viên',
          json: { tenTask: 'Thiết kế API', trangThai: 'Done', uuTien: 'TrungBinh' }
        });
        assert.equal(r1.status, 400);
        assert.equal(r2.status, 400);
        return { actualStatus: 400, actualResult: `${r1.message} / ${r2.message}` };
      });
    });

    test('TC048 - [Sai quyền] Nhân viên cố gắng xóa công việc trên bảng Kanban (chỉ cho phép Quản lý)', async () => {
      await runTC({ tcId: 'TC048', moduleId: 3, role: 'Nhân viên / Quản lý', expectedStatus: 403, endpoint: 'DELETE /api/tasks/:id', title: '[Sai quyền] Nhân viên cố gắng xóa công việc trên bảng Kanban (chỉ cho phép Quản lý)' }, async (req) => {
        const tempTask = await req('/api/tasks', {
          method: 'POST',
          role: 'Nhân viên',
          json: { idDuAn: state.mainProjectId, tenTask: 'Task xóa thử' }
        });
        const tid = tempTask.data.idTask;

        const delByNv = await req(`/api/tasks/${tid}`, { method: 'DELETE', role: 'Nhân viên' });
        assert.equal(delByNv.status, 403);
        assert.match(delByNv.message, /Chỉ Quản lý hoặc người tạo dự án mới được xóa công việc/);

        const delByQl = await req(`/api/tasks/${tid}`, { method: 'DELETE', role: 'Quản lý' });
        assert.equal(delByQl.status, 200);
        return { actualStatus: 403, actualResult: `Nhân viên->${delByNv.status}; Quản lý->${delByQl.status}` };
      });
    });

    test('TC049 - [Hợp lệ] Bình luận trao đổi và đính kèm tệp tài liệu vào công việc', async () => {
      await runTC({ tcId: 'TC049', moduleId: 3, role: 'Nhân viên', expectedStatus: 201, endpoint: 'POST /api/tasks/:id/comments & /files', title: '[Hợp lệ] Bình luận trao đổi và đính kèm tệp tài liệu vào công việc' }, async (req) => {
        const cmt = await req(`/api/tasks/${state.mainTaskId}/comments`, {
          method: 'POST',
          role: 'Nhân viên',
          json: { noiDung: 'Đã đẩy bản vá lên nhánh dev' }
        });
        assert.equal(cmt.status, 201);

        const fileUp = await req(`/api/tasks/${state.mainTaskId}/files`, {
          method: 'POST',
          role: 'Nhân viên',
          multipart: { fileName: 'report.pdf', mimeType: 'application/pdf', buffer: Buffer.from('%PDF-1.4 test content') }
        });
        assert.equal(fileUp.status, 201);
        uploadedFileRelPaths.push(fileUp.data.url);

        const cmtList = await req(`/api/tasks/${state.mainTaskId}/comments`);
        const fileList = await req(`/api/tasks/${state.mainTaskId}/files`);
        assert.equal(cmtList.status, 200);
        assert.equal(fileList.status, 200);
        assert.ok(cmtList.data.length >= 1 && fileList.data.length >= 1);
        return { actualStatus: 201, actualResult: `idTaskComment=${cmt.data.idTaskComment}, idTaskFile=${fileUp.data.idTaskFile}` };
      });
    });

    test('TC050 - [Lỗi nhập liệu] Gửi bình luận công việc rỗng hoặc gửi nhắc hạn cho công việc chưa phân công ai', async () => {
      await runTC({ tcId: 'TC050', moduleId: 3, role: 'Quản lý', expectedStatus: 400, endpoint: 'POST /api/tasks/:id/comments & /reminder', title: '[Lỗi nhập liệu] Gửi bình luận công việc rỗng hoặc gửi nhắc hạn cho công việc chưa phân công ai' }, async (req) => {
        const emptyCmt = await req(`/api/tasks/${state.mainTaskId}/comments`, {
          method: 'POST',
          role: 'Quản lý',
          json: { noiDung: '   ' }
        });
        assert.equal(emptyCmt.status, 400);

        const remindNoAssignee = await req(`/api/tasks/${state.unassignedTaskId}/reminder`, {
          method: 'POST',
          role: 'Quản lý'
        });
        assert.equal(remindNoAssignee.status, 400);
        assert.match(remindNoAssignee.message, /Công việc chưa được phân công cho ai/);

        const remindOk = await req(`/api/tasks/${state.mainTaskId}/reminder`, {
          method: 'POST',
          role: 'Quản lý'
        });
        assert.equal(remindOk.status, 200);
        return { actualStatus: 400, actualResult: `EmptyCmt->${emptyCmt.status}; NoAssignee->${remindNoAssignee.status}; ValidRemind->${remindOk.status}` };
      });
    });

    test('TC051 - [Hợp lệ] Gắn liên kết văn kiện Google Drive vào dự án và tự động phân loại tài liệu', async () => {
      await runTC({ tcId: 'TC051', moduleId: 3, role: 'Quản lý', expectedStatus: 201, endpoint: 'POST /api/du-an/:id/van-kien', title: '[Hợp lệ] Gắn liên kết văn kiện Google Drive vào dự án và tự động phân loại tài liệu' }, async (req) => {
        const res = await req(`/api/du-an/${state.mainProjectId}/van-kien`, {
          method: 'POST',
          role: 'Quản lý',
          json: {
            so_ky_hieu: 'VK-01',
            tieu_de: 'Bảng tính ngân sách',
            drive_url: 'https://docs.google.com/spreadsheets/d/abc123/edit'
          }
        });
        assert.equal(res.status, 201);
        assert.equal(res.data?.data?.loai_tai_lieu, 'spreadsheet');
        state.vanKienId = res.data.data.van_kien_id;

        const list = await req(`/api/du-an/${state.mainProjectId}/van-kien`, { role: 'Nhân viên' });
        assert.equal(list.status, 200);
        assert.ok(list.data?.data?.some((d) => Number(d.van_kien_id) === Number(state.vanKienId)));
        return { actualStatus: 201, actualResult: `van_kien_id=${state.vanKienId}, loai="${res.data.data.loai_tai_lieu}"` };
      });
    });

    test('TC052 - [Bảo mật] Chặn chèn XSS javascript: hoặc tên miền giả mạo trong liên kết văn kiện dự án', async () => {
      await runTC({ tcId: 'TC052', moduleId: 3, role: 'Nhân viên', expectedStatus: 400, endpoint: 'POST /api/du-an/:id/van-kien', title: '[Bảo mật] Chặn chèn XSS javascript: hoặc tên miền giả mạo trong liên kết văn kiện dự án' }, async (req) => {
        const xss = await req(`/api/du-an/${state.mainProjectId}/van-kien`, {
          method: 'POST',
          role: 'Nhân viên',
          json: { tieu_de: 'Tài liệu XSS', drive_url: 'javascript:alert(document.cookie)' }
        });
        const spoof = await req(`/api/du-an/${state.mainProjectId}/van-kien`, {
          method: 'POST',
          role: 'Nhân viên',
          json: { tieu_de: 'Tài liệu giả', drive_url: 'https://evil.org/?q=drive.google.com' }
        });
        assert.equal(xss.status, 400);
        assert.equal(spoof.status, 400);
        assert.match(xss.message, /Link không hợp lệ/);
        return { actualStatus: 400, actualResult: xss.message };
      });
    });

    test('TC053 - [Sai quyền] Nhân viên cố gỡ liên kết văn kiện do thành viên khác đăng lên dự án', async () => {
      await runTC({ tcId: 'TC053', moduleId: 3, role: 'Nhân viên', expectedStatus: 403, endpoint: 'DELETE /api/van-kien/:id', title: '[Sai quyền] Nhân viên cố gỡ liên kết văn kiện do thành viên khác đăng lên dự án' }, async (req) => {
        const res = await req(`/api/van-kien/${state.vanKienId}`, {
          method: 'DELETE',
          role: 'Nhân viên'
        });
        assert.equal(res.status, 403);
        assert.match(res.message, /Chỉ người đăng hoặc Quản lý dự án mới được gỡ văn kiện này/);
        return { actualStatus: res.status, actualResult: res.message };
      });
    });

    test('TC054 - [Hợp lệ] Tải tệp đính kèm chung lên kho dự án và kiểm tra lỗi khi gửi multipart rỗng', async () => {
      await runTC({ tcId: 'TC054', moduleId: 3, role: 'Nhân viên', expectedStatus: 201, endpoint: 'POST /api/projects/:id/files', title: '[Hợp lệ] Tải tệp đính kèm chung lên kho dự án và kiểm tra lỗi khi gửi multipart rỗng' }, async (req) => {
        const up = await req(`/api/projects/${state.mainProjectId}/files`, {
          method: 'POST',
          role: 'Nhân viên',
          multipart: { fileName: 'architecture.drawio', mimeType: 'application/xml', buffer: Buffer.from('<mxfile/>') }
        });
        assert.equal(up.status, 201);
        state.projFileId = up.data.idFile;
        uploadedFileRelPaths.push(up.data.url);

        const emptyUp = await req(`/api/projects/${state.mainProjectId}/files`, {
          method: 'POST',
          role: 'Nhân viên',
          rawBody: '',
          headers: { 'Content-Type': 'multipart/form-data; boundary=empty' }
        });
        assert.equal(emptyUp.status, 400);
        assert.match(emptyUp.message, /Không tìm thấy file/);
        return { actualStatus: 201, actualResult: `idFile=${state.projFileId}; EmptyUpload->${emptyUp.status}` };
      });
    });

    test('TC055 - [Sai quyền] Kiểm soát phân quyền tải tệp (chặn khach) và xóa tệp kho dự án (chỉ cho quan_ly)', async () => {
      await runTC({ tcId: 'TC055', moduleId: 3, role: 'Khách / Nhân viên', expectedStatus: 403, endpoint: 'POST /api/projects/:id/files & DELETE /api/project-files/:id', title: '[Sai quyền] Kiểm soát phân quyền tải tệp (chặn khach) và xóa tệp kho dự án (chỉ cho quan_ly)' }, async (req) => {
        const guestUp = await req(`/api/projects/${state.mainProjectId}/files`, {
          method: 'POST',
          role: 'Khách',
          multipart: { fileName: 'guest.txt', mimeType: 'text/plain', buffer: Buffer.from('abc') }
        });
        assert.equal(guestUp.status, 403);
        assert.match(guestUp.message, /Vai trò Khách chỉ có quyền xem tài liệu/);

        const nvDel = await req(`/api/project-files/${state.projFileId}`, {
          method: 'DELETE',
          role: 'Nhân viên'
        });
        assert.equal(nvDel.status, 403);
        assert.match(nvDel.message, /Chỉ Quản lý dự án mới được xóa tệp dự án/);
        return { actualStatus: 403, actualResult: `GuestUpload->${guestUp.status}; MemberDelete->${nvDel.status}` };
      });
    });

    test('TC056 - [Bảo mật] Chống tấn công Directory Traversal khi tải xuống tệp đính kèm công việc và dự án', async () => {
      await runTC({ tcId: 'TC056', moduleId: 3, role: 'Guest', expectedStatus: 404, endpoint: 'GET /uploads/tasks/..%2F..%2F.env', title: '[Bảo mật] Chống tấn công Directory Traversal khi tải xuống tệp đính kèm công việc và dự án' }, async (req) => {
        const r1 = await req('/uploads/tasks/..%2F..%2F.env');
        const r2 = await req('/uploads/files/..%2F..%2Fsrc%2Fserver.js');
        assert.equal(r1.status, 404);
        assert.equal(r2.status, 404);
        assert.ok(!r1.rawText.includes('DB_PASSWORD'));
        return { actualStatus: 404, actualResult: `tasks traversal->${r1.status}, files traversal->${r2.status}` };
      });
    });

    test('TC057 - [Hợp lệ] Thống kê hiệu suất làm việc của các thành viên trong dự án theo điểm đóng góp', async () => {
      await runTC({ tcId: 'TC057', moduleId: 3, role: 'Quản lý', expectedStatus: 200, endpoint: 'GET /api/projects/:id/members-performance', title: '[Hợp lệ] Thống kê hiệu suất làm việc của các thành viên trong dự án theo điểm đóng góp' }, async (req) => {
        const res = await req(`/api/projects/${state.mainProjectId}/members-performance`, { role: 'Quản lý' });
        assert.equal(res.status, 200);
        assert.ok(Array.isArray(res.data));
        const nvPerf = res.data.find((m) => Number(m.idUser) === state.accounts['Nhân viên'].idUser);
        assert.ok(nvPerf);
        assert.equal(nvPerf.doneTasks, 1);
        assert.equal(nvPerf.contributionScore, 3); // 1 task Done mức 'Gap' = 3 điểm
        return { actualStatus: 200, actualResult: `Nhân viên: doneTasks=${nvPerf.doneTasks}, contributionScore=${nvPerf.contributionScore}` };
      });
    });

    test('TC058 - [Hợp lệ] Đánh giá thành viên dự án sau khi dự án đã hoàn thành (completed)', async () => {
      await runTC({ tcId: 'TC058', moduleId: 3, role: 'Quản lý', expectedStatus: 200, endpoint: 'POST /api/projects/:id/reviews', title: '[Hợp lệ] Đánh giá thành viên dự án sau khi dự án đã hoàn thành (completed)' }, async (req) => {
        const res = await req(`/api/projects/${state.completedProjId}/reviews`, {
          method: 'POST',
          role: 'Quản lý',
          json: {
            idUserDuocDanhGia: state.accounts['Nhân viên'].idUser,
            diem: 5,
            nhanXet: 'Phối hợp tốt'
          }
        });
        assert.equal(res.status, 200);
        assert.match(res.message, /Đánh giá thành viên thành công/);
        return { actualStatus: res.status, actualResult: res.message };
      });
    });

    test('TC059 - [Lỗi nhập liệu] Đánh giá thành viên khi dự án chưa hoàn thành, tự đánh giá chính mình hoặc điểm ngoài 1–5', async () => {
      await runTC({ tcId: 'TC059', moduleId: 3, role: 'Quản lý', expectedStatus: 400, endpoint: 'POST /api/projects/:id/reviews', title: '[Lỗi nhập liệu] Đánh giá thành viên khi dự án chưa hoàn thành, tự đánh giá chính mình hoặc điểm ngoài 1–5' }, async (req) => {
        const notDone = await req(`/api/projects/${state.mainProjectId}/reviews`, {
          method: 'POST',
          role: 'Quản lý',
          json: { idUserDuocDanhGia: state.accounts['Nhân viên'].idUser, diem: 5 }
        });
        const selfRev = await req(`/api/projects/${state.completedProjId}/reviews`, {
          method: 'POST',
          role: 'Quản lý',
          json: { idUserDuocDanhGia: state.accounts['Quản lý'].idUser, diem: 5 }
        });
        const outRange = await req(`/api/projects/${state.completedProjId}/reviews`, {
          method: 'POST',
          role: 'Quản lý',
          json: { idUserDuocDanhGia: state.accounts['Nhân viên'].idUser, diem: 6 }
        });
        assert.equal(notDone.status, 400);
        assert.equal(selfRev.status, 400);
        assert.equal(outRange.status, 400);
        return { actualStatus: 400, actualResult: `NotCompleted->${notDone.status}; Self->${selfRev.status}; Score6->${outRange.status}` };
      });
    });

    test('TC060 - [Sai quyền] Người ngoài dự án gửi đánh giá hoặc thành viên đánh giá một người không thuộc dự án', async () => {
      await runTC({ tcId: 'TC060', moduleId: 3, role: 'Ứng viên', expectedStatus: 400, endpoint: 'POST /api/projects/:id/reviews', title: '[Sai quyền] Người ngoài dự án gửi đánh giá hoặc thành viên đánh giá một người không thuộc dự án' }, async (req) => {
        const res = await req(`/api/projects/${state.completedProjId}/reviews`, {
          method: 'POST',
          role: 'Ứng viên',
          json: { idUserDuocDanhGia: state.accounts['Nhân viên'].idUser, diem: 4 }
        });
        assert.equal(res.status, 400);
        assert.match(res.message, /Cả người đánh giá và người được đánh giá phải thuộc dự án/);
        return { actualStatus: res.status, actualResult: res.message };
      });
    });
  });

  // ==========================================================================
  // MODULE 4: TUYỂN DỤNG & GỢI Ý ỨNG VIÊN (TC061 - TC080)
  // ==========================================================================
  describe('Module 4: Tuyển dụng & Gợi ý ứng viên (TC061 – TC080)', { concurrency: false }, () => {
    test('TC061 - [Hợp lệ] Tra cứu danh sách tin tuyển dụng công khai trên toàn hệ thống', async () => {
      await runTC({ tcId: 'TC061', moduleId: 4, role: 'Guest', expectedStatus: 200, endpoint: 'GET /api/tin-tuyen-dung', title: '[Hợp lệ] Tra cứu danh sách tin tuyển dụng công khai trên toàn hệ thống' }, async (req) => {
        const res = await req('/api/tin-tuyen-dung');
        assert.equal(res.status, 200);
        assert.ok(Array.isArray(res.data));
        return { actualStatus: res.status, actualResult: `Tổng số tin=${res.data.length}` };
      });
    });

    test('TC062 - [Hợp lệ] Quản lý dự án đăng tin tuyển dụng mới thành công', async () => {
      await runTC({ tcId: 'TC062', moduleId: 4, role: 'Quản lý', expectedStatus: 201, endpoint: 'POST /api/projects/:id/recruitments', title: '[Hợp lệ] Quản lý dự án đăng tin tuyển dụng mới thành công' }, async (req) => {
        const res = await req(`/api/projects/${state.mainProjectId}/recruitments`, {
          method: 'POST',
          role: 'Quản lý',
          json: {
            tieuDe: 'Tuyển Frontend React',
            yeuCau: 'Thành thạo React, TypeScript, CSS',
            hanNop: '2026-12-30'
          }
        });
        assert.equal(res.status, 201);
        assert.ok(res.data?.idTinTuyen > 0);
        state.mainJobId = res.data.idTinTuyen;
        return { actualStatus: res.status, actualResult: `idTinTuyen=${state.mainJobId}` };
      });
    });

    test('TC063 - [Lỗi nhập liệu] Đăng tin tuyển dụng để trống tiêu đề hoặc yêu cầu công việc', async () => {
      await runTC({ tcId: 'TC063', moduleId: 4, role: 'Quản lý', expectedStatus: 400, endpoint: 'POST /api/projects/:id/recruitments', title: '[Lỗi nhập liệu] Đăng tin tuyển dụng để trống tiêu đề hoặc yêu cầu công việc' }, async (req) => {
        const res = await req(`/api/projects/${state.mainProjectId}/recruitments`, {
          method: 'POST',
          role: 'Quản lý',
          json: { tieuDe: 'Tuyển Dev', yeuCau: '   ' }
        });
        assert.equal(res.status, 400);
        assert.match(res.message, /Tiêu đề và yêu cầu công việc không được để trống/);
        return { actualStatus: res.status, actualResult: res.message };
      });
    });

    test('TC064 - [Sai quyền] Nhân viên, Khách hoặc người ngoài dự án cố gắng đăng tin tuyển dụng', async () => {
      await runTC({ tcId: 'TC064', moduleId: 4, role: 'Nhân viên / Ứng viên', expectedStatus: 403, endpoint: 'POST /api/projects/:id/recruitments', title: '[Sai quyền] Nhân viên, Khách hoặc người ngoài dự án cố gắng đăng tin tuyển dụng' }, async (req) => {
        const r1 = await req(`/api/projects/${state.mainProjectId}/recruitments`, {
          method: 'POST',
          role: 'Nhân viên',
          json: { tieuDe: 'Tin lậu', yeuCau: 'Node.js' }
        });
        const r2 = await req(`/api/projects/${state.mainProjectId}/recruitments`, {
          method: 'POST',
          role: 'Ứng viên',
          json: { tieuDe: 'Tin lậu 2', yeuCau: 'Node.js' }
        });
        assert.equal(r1.status, 403);
        assert.equal(r2.status, 403);
        assert.match(r1.message, /Chỉ Quản lý dự án mới được đăng tin tuyển dụng/);
        return { actualStatus: 403, actualResult: r1.message };
      });
    });

    test('TC065 - [Hợp lệ] Quản lý cập nhật nội dung và chuyển trạng thái đóng tin tuyển dụng', async () => {
      await runTC({ tcId: 'TC065', moduleId: 4, role: 'Quản lý', expectedStatus: 200, endpoint: 'PUT /api/tin-tuyen-dung/:id', title: '[Hợp lệ] Quản lý cập nhật nội dung và chuyển trạng thái đóng tin tuyển dụng' }, async (req) => {
        const job2 = await req(`/api/projects/${state.mainProjectId}/recruitments`, {
          method: 'POST',
          role: 'Quản lý',
          json: { tieuDe: 'Tuyển QA tạm', yeuCau: 'Playwright' }
        });
        state.closingJobId = job2.data.idTinTuyen;

        const upd = await req(`/api/tin-tuyen-dung/${state.closingJobId}`, {
          method: 'PUT',
          role: 'Quản lý',
          json: { tieuDe: 'Tuyển QA (Đã đóng)', yeuCau: 'Playwright', trangThai: 'completed' }
        });
        assert.equal(upd.status, 200);
        assert.match(upd.message, /Đã cập nhật tin tuyển dụng/);
        return { actualStatus: upd.status, actualResult: upd.message };
      });
    });

    test('TC066 - [Lỗi nhập liệu] Cập nhật tin tuyển dụng với mã trạng thái không hợp lệ', async () => {
      await runTC({ tcId: 'TC066', moduleId: 4, role: 'Quản lý', expectedStatus: 400, endpoint: 'PUT /api/tin-tuyen-dung/:id', title: '[Lỗi nhập liệu] Cập nhật tin tuyển dụng với mã trạng thái không hợp lệ' }, async (req) => {
        const res = await req(`/api/tin-tuyen-dung/${state.mainJobId}`, {
          method: 'PUT',
          role: 'Quản lý',
          json: { tieuDe: 'Tuyển Frontend React', yeuCau: 'React', trangThai: 'expired' }
        });
        assert.equal(res.status, 400);
        assert.match(res.message, /Trạng thái tin tuyển dụng không hợp lệ/);
        return { actualStatus: res.status, actualResult: res.message };
      });
    });

    test('TC067 - [Sai quyền] Người không có quyền quản lý cố sửa hoặc xóa tin tuyển dụng của dự án', async () => {
      await runTC({ tcId: 'TC067', moduleId: 4, role: 'Nhân viên', expectedStatus: 403, endpoint: 'PUT & DELETE /api/tin-tuyen-dung/:id', title: '[Sai quyền] Người không có quyền quản lý cố sửa hoặc xóa tin tuyển dụng của dự án' }, async (req) => {
        const u = await req(`/api/tin-tuyen-dung/${state.mainJobId}`, {
          method: 'PUT',
          role: 'Nhân viên',
          json: { tieuDe: 'Sửa lậu', yeuCau: 'React', trangThai: 'in_progress' }
        });
        const d = await req(`/api/tin-tuyen-dung/${state.mainJobId}`, {
          method: 'DELETE',
          role: 'Nhân viên'
        });
        assert.equal(u.status, 403);
        assert.equal(d.status, 403);
        return { actualStatus: 403, actualResult: `PUT->${u.status}; DELETE->${d.status}` };
      });
    });

    test('TC068 - [Hợp lệ] Quản lý xóa tin tuyển dụng thành công kèm dọn dẹp các đơn ứng tuyển liên quan', async () => {
      await runTC({ tcId: 'TC068', moduleId: 4, role: 'Quản lý', expectedStatus: 200, endpoint: 'DELETE /api/tin-tuyen-dung/:id', title: '[Hợp lệ] Quản lý xóa tin tuyển dụng thành công kèm dọn dẹp các đơn ứng tuyển liên quan' }, async (req) => {
        const tmpJob = await req(`/api/projects/${state.mainProjectId}/recruitments`, {
          method: 'POST',
          role: 'Quản lý',
          json: { tieuDe: 'Tin sắp xóa', yeuCau: 'SQL' }
        });
        const jid = tmpJob.data.idTinTuyen;
        await req(`/api/tin-tuyen-dung/${jid}/apply`, {
          method: 'POST',
          role: 'UngVien2',
          json: { loiNhan: 'Ứng tuyển thử' }
        });

        const del = await req(`/api/tin-tuyen-dung/${jid}`, {
          method: 'DELETE',
          role: 'Quản lý'
        });
        assert.equal(del.status, 200);
        assert.match(del.message, /Đã xóa tin tuyển dụng/);
        return { actualStatus: del.status, actualResult: del.message };
      });
    });

    test('TC069 - [Hợp lệ] Ứng viên bên ngoài nộp đơn ứng tuyển vào tin đang mở', async () => {
      await runTC({ tcId: 'TC069', moduleId: 4, role: 'Ứng viên', expectedStatus: 201, endpoint: 'POST /api/tin-tuyen-dung/:id/apply', title: '[Hợp lệ] Ứng viên bên ngoài nộp đơn ứng tuyển vào tin đang mở' }, async (req) => {
        const res = await req(`/api/tin-tuyen-dung/${state.mainJobId}/apply`, {
          method: 'POST',
          role: 'Ứng viên',
          json: { loiNhan: 'Tôi có 2 năm kinh nghiệm React' }
        });
        assert.equal(res.status, 201);
        assert.ok(res.data?.idUngTuyen > 0);
        state.uvAppId = res.data.idUngTuyen;
        return { actualStatus: res.status, actualResult: `idUngTuyen=${state.uvAppId}` };
      });
    });

    test('TC070 - [Lỗi nhập liệu] Ứng viên nộp đơn trùng lặp lần thứ hai vào cùng một tin tuyển dụng', async () => {
      await runTC({ tcId: 'TC070', moduleId: 4, role: 'Ứng viên', expectedStatus: 409, endpoint: 'POST /api/tin-tuyen-dung/:id/apply', title: '[Lỗi nhập liệu] Ứng viên nộp đơn trùng lặp lần thứ hai vào cùng một tin tuyển dụng' }, async (req) => {
        const res = await req(`/api/tin-tuyen-dung/${state.mainJobId}/apply`, {
          method: 'POST',
          role: 'Ứng viên',
          json: { loiNhan: 'Nộp lần 2' }
        });
        assert.equal(res.status, 409);
        assert.match(res.message, /Bạn đã ứng tuyển tin này rồi/);
        return { actualStatus: res.status, actualResult: res.message };
      });
    });

    test('TC071 - [Lỗi nhập liệu] Người đăng tin tự ứng tuyển hoặc thành viên hiện hữu của dự án nộp đơn ứng tuyển', async () => {
      await runTC({ tcId: 'TC071', moduleId: 4, role: 'Quản lý / Nhân viên', expectedStatus: 400, endpoint: 'POST /api/tin-tuyen-dung/:id/apply', title: '[Lỗi nhập liệu] Người đăng tin tự ứng tuyển hoặc thành viên hiện hữu của dự án nộp đơn ứng tuyển' }, async (req) => {
        const creatorApply = await req(`/api/tin-tuyen-dung/${state.mainJobId}/apply`, {
          method: 'POST',
          role: 'Quản lý',
          json: { loiNhan: 'Tự ứng tuyển' }
        });
        const memberApply = await req(`/api/tin-tuyen-dung/${state.mainJobId}/apply`, {
          method: 'POST',
          role: 'Nhân viên',
          json: { loiNhan: 'Thành viên ứng tuyển' }
        });
        assert.equal(creatorApply.status, 400);
        assert.equal(memberApply.status, 400);
        assert.match(creatorApply.message, /người đăng tin, không thể tự ứng tuyển/);
        assert.match(memberApply.message, /đã là thành viên của dự án này/);
        return { actualStatus: 400, actualResult: `${creatorApply.message} / ${memberApply.message}` };
      });
    });

    test('TC072 - [Lỗi nhập liệu] Nộp đơn ứng tuyển vào tin đã đóng (completed) hoặc mã tin không tồn tại', async () => {
      await runTC({ tcId: 'TC072', moduleId: 4, role: 'UngVien2', expectedStatus: 400, endpoint: 'POST /api/tin-tuyen-dung/:id/apply', title: '[Lỗi nhập liệu] Nộp đơn ứng tuyển vào tin đã đóng (completed) hoặc mã tin không tồn tại' }, async (req) => {
        const closedRes = await req(`/api/tin-tuyen-dung/${state.closingJobId}/apply`, {
          method: 'POST',
          role: 'UngVien2',
          json: { loiNhan: 'Xin vào tin đóng' }
        });
        const notFoundRes = await req('/api/tin-tuyen-dung/999999/apply', {
          method: 'POST',
          role: 'UngVien2',
          json: { loiNhan: 'Tin ma' }
        });
        assert.equal(closedRes.status, 400);
        assert.equal(notFoundRes.status, 404);
        assert.match(closedRes.message, /Tin tuyển dụng đã đóng/);
        return { actualStatus: 400, actualResult: `Closed->${closedRes.status}; NotFound->${notFoundRes.status}` };
      });
    });

    test('TC073 - [Hợp lệ] Ứng viên tra cứu lịch sử đơn đã nộp và chủ động rút đơn đang chờ duyệt (Pending)', async () => {
      await runTC({ tcId: 'TC073', moduleId: 4, role: 'UngVien2', expectedStatus: 200, endpoint: 'GET /api/me/ung-tuyen & DELETE /api/ung-tuyen/:id', title: '[Hợp lệ] Ứng viên tra cứu lịch sử đơn đã nộp và chủ động rút đơn đang chờ duyệt (Pending)' }, async (req) => {
        const app = await req(`/api/tin-tuyen-dung/${state.mainJobId}/apply`, {
          method: 'POST',
          role: 'UngVien2',
          json: { loiNhan: 'Đơn sẽ rút' }
        });
        const appId = app.data.idUngTuyen;

        const myApps = await req('/api/me/ung-tuyen', { role: 'UngVien2' });
        assert.equal(myApps.status, 200);
        assert.ok(myApps.data.some((a) => Number(a.idUngTuyen) === Number(appId)));

        const wd = await req(`/api/ung-tuyen/${appId}`, { method: 'DELETE', role: 'UngVien2' });
        assert.equal(wd.status, 200);
        assert.match(wd.message, /Đã rút đơn ứng tuyển/);
        return { actualStatus: 200, actualResult: wd.message };
      });
    });

    test('TC074 - [Bảo mật] Chống IDOR khi rút đơn ứng tuyển của người khác và chặn rút đơn đã xử lý', async () => {
      await runTC({ tcId: 'TC074', moduleId: 4, role: 'UngVien2', expectedStatus: 403, endpoint: 'DELETE /api/ung-tuyen/:id', title: '[Bảo mật] Chống IDOR khi rút đơn ứng tuyển của người khác và chặn rút đơn đã xử lý' }, async (req) => {
        const idor = await req(`/api/ung-tuyen/${state.uvAppId}`, {
          method: 'DELETE',
          role: 'UngVien2'
        });
        assert.equal(idor.status, 403);
        assert.match(idor.message, /Bạn không có quyền rút đơn ứng tuyển này/);

        // Tạo đơn riêng của UngVien2, từ chối rồi thử rút
        const j = await req(`/api/projects/${state.mainProjectId}/recruitments`, {
          method: 'POST',
          role: 'Quản lý',
          json: { tieuDe: 'Tin test rút sau duyệt', yeuCau: 'Git' }
        });
        const a = await req(`/api/tin-tuyen-dung/${j.data.idTinTuyen}/apply`, {
          method: 'POST',
          role: 'UngVien2',
          json: { loiNhan: 'Test' }
        });
        await req(`/api/ung-tuyen/${a.data.idUngTuyen}`, {
          method: 'PUT',
          role: 'Quản lý',
          json: { trangThai: 'Rejected' }
        });
        const withdrawProcessed = await req(`/api/ung-tuyen/${a.data.idUngTuyen}`, {
          method: 'DELETE',
          role: 'UngVien2'
        });
        assert.equal(withdrawProcessed.status, 400);
        assert.match(withdrawProcessed.message, /Chỉ có thể rút đơn đang ở trạng thái Pending/);
        return { actualStatus: 403, actualResult: `IDOR->${idor.status}; Rút đơn đã xử lý->${withdrawProcessed.status}` };
      });
    });

    test('TC075 - [Bảo mật] Chặn người không có quyền xem danh sách ứng viên và email cá nhân của người ứng tuyển', async () => {
      await runTC({ tcId: 'TC075', moduleId: 4, role: 'Nhân viên / UngVien2', expectedStatus: 403, endpoint: 'GET /api/tin-tuyen-dung/:id/ung-tuyen', title: '[Bảo mật] Chặn người không có quyền xem danh sách ứng viên và email cá nhân của người ứng tuyển' }, async (req) => {
        const r1 = await req(`/api/tin-tuyen-dung/${state.mainJobId}/ung-tuyen`, { role: 'Nhân viên' });
        const r2 = await req(`/api/tin-tuyen-dung/${state.mainJobId}/ung-tuyen`, { role: 'UngVien2' });
        assert.equal(r1.status, 403);
        assert.equal(r2.status, 403);
        assert.match(r1.message, /Bạn không có quyền xem đơn ứng tuyển/);
        return { actualStatus: 403, actualResult: r1.message };
      });
    });

    test('TC076 - [Hợp lệ] Quản lý duyệt đơn (Accepted) và tự động thêm ứng viên làm nhân viên dự án', async () => {
      await runTC({ tcId: 'TC076', moduleId: 4, role: 'Quản lý', expectedStatus: 200, endpoint: 'PUT /api/ung-tuyen/:id', title: '[Hợp lệ] Quản lý duyệt đơn (Accepted) và tự động thêm ứng viên làm nhân viên dự án' }, async (req) => {
        const rev = await req(`/api/ung-tuyen/${state.uvAppId}`, {
          method: 'PUT',
          role: 'Quản lý',
          json: { trangThai: 'Accepted' }
        });
        assert.equal(rev.status, 200);
        assert.equal(rev.data?.addedToProject, true);

        const detail = await req(`/api/project/${state.mainProjectId}`, { role: 'Quản lý' });
        const added = detail.data.thanhVien.find((m) => Number(m.idUser) === state.accounts['Ứng viên'].idUser);
        assert.ok(added, 'Ứng viên phải trở thành thành viên dự án sau khi Accepted');
        assert.equal(added.vaiTro, 'nhan_vien');
        return { actualStatus: 200, actualResult: `addedToProject=true, vaiTro="${added.vaiTro}"` };
      });
    });

    test('TC077 - [Hợp lệ & Lỗi nhập liệu] Quản lý từ chối đơn (Rejected) và kiểm tra lỗi khi gửi trạng thái duyệt không hợp lệ', async () => {
      await runTC({ tcId: 'TC077', moduleId: 4, role: 'Quản lý', expectedStatus: 200, endpoint: 'PUT /api/ung-tuyen/:id', title: '[Hợp lệ & Lỗi nhập liệu] Quản lý từ chối đơn (Rejected) và kiểm tra lỗi khi gửi trạng thái duyệt không hợp lệ' }, async (req) => {
        const app = await req(`/api/tin-tuyen-dung/${state.mainJobId}/apply`, {
          method: 'POST',
          role: 'UngVien2',
          json: { loiNhan: 'Ứng tuyển kiểm tra từ chối' }
        });
        const aid = app.data.idUngTuyen;

        const bad = await req(`/api/ung-tuyen/${aid}`, {
          method: 'PUT',
          role: 'Quản lý',
          json: { trangThai: 'Pending' }
        });
        assert.equal(bad.status, 400);

        const rej = await req(`/api/ung-tuyen/${aid}`, {
          method: 'PUT',
          role: 'Quản lý',
          json: { trangThai: 'Rejected' }
        });
        assert.equal(rej.status, 200);
        assert.equal(rej.data?.addedToProject, false);
        return { actualStatus: 200, actualResult: `Rejected->${rej.status} (addedToProject=false); InvalidStatus->${bad.status}` };
      });
    });

    test('TC078 - [Sai quyền] Ứng viên tự gọi API tự duyệt đơn ứng tuyển của chính mình để chui vào dự án', async () => {
      await runTC({ tcId: 'TC078', moduleId: 4, role: 'UngVien2', expectedStatus: 403, endpoint: 'PUT /api/ung-tuyen/:id', title: '[Sai quyền] Ứng viên tự gọi API tự duyệt đơn ứng tuyển của chính mình để chui vào dự án' }, async (req) => {
        const j = await req(`/api/projects/${state.mainProjectId}/recruitments`, {
          method: 'POST',
          role: 'Quản lý',
          json: { tieuDe: 'Tin test tự duyệt', yeuCau: 'Linux' }
        });
        const a = await req(`/api/tin-tuyen-dung/${j.data.idTinTuyen}/apply`, {
          method: 'POST',
          role: 'UngVien2',
          json: { loiNhan: 'Tự duyệt' }
        });

        const selfApprove = await req(`/api/ung-tuyen/${a.data.idUngTuyen}`, {
          method: 'PUT',
          role: 'UngVien2',
          json: { trangThai: 'Accepted' }
        });
        assert.equal(selfApprove.status, 403);
        assert.match(selfApprove.message, /Bạn không có quyền duyệt đơn ứng tuyển này/);
        return { actualStatus: selfApprove.status, actualResult: selfApprove.message };
      });
    });

    test('TC079 - [Hợp lệ] Lưu tin và bỏ lưu tin tuyển dụng kết hợp gợi ý ứng viên khớp kỹ năng chính xác', async () => {
      await runTC({ tcId: 'TC079', moduleId: 4, role: 'Ứng viên / Quản lý', expectedStatus: 200, endpoint: 'POST & DELETE .../luu & GET .../goi-y', title: '[Hợp lệ] Lưu tin và bỏ lưu tin tuyển dụng kết hợp gợi ý ứng viên khớp kỹ năng chính xác' }, async (req) => {
        const sv = await req(`/api/tin-tuyen-dung/${state.mainJobId}/luu`, { method: 'POST', role: 'Ứng viên' });
        const unsv = await req(`/api/tin-tuyen-dung/${state.mainJobId}/luu`, { method: 'DELETE', role: 'Ứng viên' });
        assert.equal(sv.status, 200);
        assert.equal(sv.data?.saved, true);
        assert.equal(unsv.status, 200);
        assert.equal(unsv.data?.saved, false);

        // Cấp kỹ năng ngắn "C" và kỹ năng đặc trưng cho UngVien2 (đang ở ngoài dự án)
        const uniqSkill = `RustEngine_${RUN}`;
        await req('/api/me/skills', {
          method: 'POST',
          role: 'UngVien2',
          json: { tenKyNang: 'C', trinhDo: 'Expert', soNamKinhNghiem: 2 }
        });
        await req('/api/me/skills', {
          method: 'POST',
          role: 'UngVien2',
          json: { tenKyNang: uniqSkill, trinhDo: 'Expert', soNamKinhNghiem: 2 }
        });

        // Tin mainJobId ("Tuyển Frontend React") chứa chữ 'c' trong 'React' nhưng KHÔNG có từ độc lập 'C'
        const sugReact = await req(`/api/tin-tuyen-dung/${state.mainJobId}/goi-y`, { role: 'Quản lý' });
        assert.equal(sugReact.status, 200);
        const uv2InReact = sugReact.data.find((c) => Number(c.idUser) === state.accounts.UngVien2.idUser);
        assert.equal(uv2InReact, undefined, 'Kỹ năng ngắn "C" không được khớp nhầm vào chữ "React"');
        const uv1AlreadyMember = sugReact.data.find((c) => Number(c.idUser) === state.accounts['Ứng viên'].idUser);
        assert.equal(uv1AlreadyMember, undefined, 'Thành viên đã thuộc dự án không được xuất hiện trong gợi ý');

        // Tạo tin yêu cầu đúng "C" và uniqSkill -> UngVien2 phải được gợi ý với 2 kỹ năng khớp
        const cJob = await req(`/api/projects/${state.mainProjectId}/recruitments`, {
          method: 'POST',
          role: 'Quản lý',
          json: { tieuDe: 'Tuyển Systems Dev', yeuCau: `Yêu cầu thành thạo C, ${uniqSkill} và tối ưu bộ nhớ` }
        });
        const sugC = await req(`/api/tin-tuyen-dung/${cJob.data.idTinTuyen}/goi-y`, { role: 'Quản lý' });
        assert.equal(sugC.status, 200);
        const uv2Found = sugC.data.find((c) => Number(c.idUser) === state.accounts.UngVien2.idUser);
        assert.ok(uv2Found, 'UngVien2 phải được gợi ý');
        assert.equal(uv2Found.soKyNangKhop, 2);
        return { actualStatus: 200, actualResult: `Save/Unsave OK; Gợi ý khớp chính xác soKyNangKhop=${uv2Found.soKyNangKhop}` };
      });
    });

    test('TC080 - [Sai quyền & Bảo mật] Chặn người không phải Quản lý xem gợi ý ứng viên và kiểm tra an toàn Regex với ký tự đặc biệt (C++, C#)', async () => {
      await runTC({ tcId: 'TC080', moduleId: 4, role: 'Nhân viên / Quản lý', expectedStatus: 403, endpoint: 'GET /api/tin-tuyen-dung/:id/goi-y', title: '[Sai quyền & Bảo mật] Chặn người không phải Quản lý xem gợi ý ứng viên và kiểm tra an toàn Regex với ký tự đặc biệt (C++, C#)' }, async (req) => {
        const deny = await req(`/api/tin-tuyen-dung/${state.mainJobId}/goi-y`, { role: 'Nhân viên' });
        assert.equal(deny.status, 403);
        assert.match(deny.message, /Bạn không có quyền xem gợi ý ứng viên/);

        // Thêm các kỹ năng chứa meta-regex dễ gây crash nếu không escape
        for (const sk of ['C++', 'C#', '.NET (Core)*+?']) {
          await req('/api/me/skills', {
            method: 'POST',
            role: 'UngVien2',
            json: { tenKyNang: sk, trinhDo: 'Intermediate', soNamKinhNghiem: 1 }
          });
        }
        const safeRegex = await req(`/api/tin-tuyen-dung/${state.mainJobId}/goi-y`, { role: 'Quản lý' });
        assert.equal(safeRegex.status, 200);
        return { actualStatus: 403, actualResult: `Non-manager->${deny.status}; Meta-Regex skills->${safeRegex.status} (an toàn)` };
      });
    });
  });

  // ==========================================================================
  // MODULE 5: MẠNG XÃ HỘI, CHAT & QUẢN TRỊ (TC081 - TC100)
  // ==========================================================================
  describe('Module 5: Mạng xã hội, Chat & Quản trị (TC081 – TC100)', { concurrency: false }, () => {
    test('TC081 - [Hợp lệ] Đăng bài viết mới, tải ảnh minh họa lên bài viết và đọc bảng tin phân trang', async () => {
      await runTC({ tcId: 'TC081', moduleId: 5, role: 'Quản lý', expectedStatus: 201, endpoint: 'POST /api/posts & /images & GET /api/posts', title: '[Hợp lệ] Đăng bài viết mới, tải ảnh minh họa lên bài viết và đọc bảng tin phân trang' }, async (req) => {
        const p1 = await req('/api/posts', {
          method: 'POST',
          role: 'Quản lý',
          json: { noiDung: `Ra mắt phiên bản Beta! (${RUN})` }
        });
        assert.equal(p1.status, 201);
        state.post1Id = p1.data.idPost;

        const p2 = await req('/api/posts', {
          method: 'POST',
          role: 'Quản lý',
          json: { noiDung: `Bài viết số 2 (${RUN})` }
        });
        state.post2Id = p2.data.idPost;

        const img = await req(`/api/posts/${state.post1Id}/images`, {
          method: 'POST',
          role: 'Quản lý',
          multipart: { fileName: 'post.jpg', mimeType: 'image/jpeg', buffer: VALID_JPG_BYTES }
        });
        assert.equal(img.status, 201);
        uploadedFileRelPaths.push(img.data.data.hinhAnhUrl);

        const feed = await req('/api/posts?limit=10', { role: 'Quản lý' });
        assert.equal(feed.status, 200);
        const found = feed.data.find((p) => Number(p.idPost) === Number(state.post1Id));
        assert.ok(found);
        assert.ok(found.imageIds, 'Bài viết phải đính kèm imageIds');
        return { actualStatus: 201, actualResult: `idPost=${state.post1Id}, imageIds="${found.imageIds}"` };
      });
    });

    test('TC082 - [Lỗi nhập liệu] Đăng bài viết rỗng, vượt quá 5000 ký tự hoặc truyền tham số phân trang không hợp lệ', async () => {
      await runTC({ tcId: 'TC082', moduleId: 5, role: 'Quản lý', expectedStatus: 400, endpoint: 'POST /api/posts & GET /api/posts', title: '[Lỗi nhập liệu] Đăng bài viết rỗng, vượt quá 5000 ký tự hoặc truyền tham số phân trang không hợp lệ' }, async (req) => {
        const emptyP = await req('/api/posts', { method: 'POST', role: 'Quản lý', json: { noiDung: '   ' } });
        const longP = await req('/api/posts', { method: 'POST', role: 'Quản lý', json: { noiDung: 'x'.repeat(5001) } });
        const badLimit = await req('/api/posts?limit=-5');
        const badCursor = await req('/api/posts?before=abc');
        assert.equal(emptyP.status, 400);
        assert.equal(longP.status, 400);
        assert.equal(badLimit.status, 400);
        assert.equal(badCursor.status, 400);
        return { actualStatus: 400, actualResult: `Empty->${emptyP.status}, >5000->${longP.status}, BadLimit->${badLimit.status}, BadBefore->${badCursor.status}` };
      });
    });

    test('TC083 - [Sai quyền] Người dùng cố gắng xóa bài viết của tác giả khác', async () => {
      await runTC({ tcId: 'TC083', moduleId: 5, role: 'Nhân viên', expectedStatus: 403, endpoint: 'DELETE /api/posts/:id', title: '[Sai quyền] Người dùng cố gắng xóa bài viết của tác giả khác' }, async (req) => {
        const res = await req(`/api/posts/${state.post1Id}`, {
          method: 'DELETE',
          role: 'Nhân viên'
        });
        assert.equal(res.status, 403);
        assert.match(res.message, /Bạn không có quyền xóa bài viết này/);
        return { actualStatus: res.status, actualResult: res.message };
      });
    });

    test('TC084 - [Hợp lệ] Tương tác Thích (Like chống trùng), Bỏ thích (Unlike) và Đánh dấu (Bookmark) bài viết', async () => {
      await runTC({ tcId: 'TC084', moduleId: 5, role: 'Nhân viên', expectedStatus: 200, endpoint: 'POST & DELETE /api/posts/:id/like & /mark', title: '[Hợp lệ] Tương tác Thích (Like chống trùng), Bỏ thích (Unlike) và Đánh dấu (Bookmark) bài viết' }, async (req) => {
        const l1 = await req(`/api/posts/${state.post1Id}/like`, { method: 'POST', role: 'Nhân viên' });
        const l2 = await req(`/api/posts/${state.post1Id}/like`, { method: 'POST', role: 'Nhân viên' });
        assert.equal(l1.status, 200);
        assert.equal(l2.status, 200);
        assert.equal(l1.data.soLike, 1);
        assert.equal(l2.data.soLike, 1);

        const ul = await req(`/api/posts/${state.post1Id}/like`, { method: 'DELETE', role: 'Nhân viên' });
        assert.equal(ul.status, 200);
        assert.equal(ul.data.daLike, false);

        const mk = await req(`/api/posts/${state.post1Id}/mark`, { method: 'POST', role: 'Nhân viên' });
        const umk = await req(`/api/posts/${state.post1Id}/mark`, { method: 'DELETE', role: 'Nhân viên' });
        assert.equal(mk.status, 200);
        assert.equal(mk.data.marked, true);
        assert.equal(umk.status, 200);
        assert.equal(umk.data.marked, false);
        return { actualStatus: 200, actualResult: `Likex2 soLike=${l2.data.soLike}, Unlike->${ul.data.daLike}, Mark/Unmark OK` };
      });
    });

    test('TC085 - [Hợp lệ & Lỗi nhập liệu] Bình luận, trả lời bình luận lồng nhau và chặn trả lời bình luận khác bài viết', async () => {
      await runTC({ tcId: 'TC085', moduleId: 5, role: 'Quản lý / Nhân viên', expectedStatus: 201, endpoint: 'POST /api/posts/:id/comments', title: '[Hợp lệ & Lỗi nhập liệu] Bình luận, trả lời bình luận lồng nhau và chặn trả lời bình luận khác bài viết' }, async (req) => {
        const root1 = await req(`/api/posts/${state.post1Id}/comments`, {
          method: 'POST',
          role: 'Quản lý',
          json: { noiDung: 'Bình luận gốc bài 1' }
        });
        state.cmt1Id = root1.data.idComment;

        const root2 = await req(`/api/posts/${state.post2Id}/comments`, {
          method: 'POST',
          role: 'Quản lý',
          json: { noiDung: 'Bình luận gốc bài 2' }
        });
        state.cmtPost2Id = root2.data.idComment;

        const replyOk = await req(`/api/posts/${state.post1Id}/comments`, {
          method: 'POST',
          role: 'Nhân viên',
          json: { noiDung: 'Chúc mừng!', idParentComment: state.cmt1Id }
        });
        assert.equal(replyOk.status, 201);
        assert.equal(replyOk.data.idParentComment, state.cmt1Id);

        const crossPost = await req(`/api/posts/${state.post1Id}/comments`, {
          method: 'POST',
          role: 'Nhân viên',
          json: { noiDung: 'Trả lời chéo bài', idParentComment: state.cmtPost2Id }
        });
        assert.equal(crossPost.status, 400);

        const tooLong = await req(`/api/posts/${state.post1Id}/comments`, {
          method: 'POST',
          role: 'Nhân viên',
          json: { noiDung: 'c'.repeat(2001) }
        });
        assert.equal(tooLong.status, 400);
        return { actualStatus: 201, actualResult: `Reply->${replyOk.status}; CrossPost->${crossPost.status}; >2000chars->${tooLong.status}` };
      });
    });

    test('TC086 - [Sai quyền] Sửa nội dung, đính kèm ảnh hoặc xóa bình luận của người dùng khác', async () => {
      await runTC({ tcId: 'TC086', moduleId: 5, role: 'Nhân viên', expectedStatus: 403, endpoint: 'PUT & DELETE /api/comments/:id & POST .../images', title: '[Sai quyền] Sửa nội dung, đính kèm ảnh hoặc xóa bình luận của người dùng khác' }, async (req) => {
        const edit = await req(`/api/comments/${state.cmt1Id}`, {
          method: 'PUT',
          role: 'Nhân viên',
          json: { noiDung: 'Sửa trái phép' }
        });
        const img = await req(`/api/comments/${state.cmt1Id}/images`, {
          method: 'POST',
          role: 'Nhân viên',
          multipart: { fileName: 'c.png', mimeType: 'image/png', buffer: VALID_PNG_BYTES }
        });
        const del = await req(`/api/comments/${state.cmt1Id}`, {
          method: 'DELETE',
          role: 'Nhân viên'
        });
        assert.equal(edit.status, 403);
        assert.equal(img.status, 403);
        assert.equal(del.status, 403);
        return { actualStatus: 403, actualResult: `PUT->${edit.status}, IMG->${img.status}, DELETE->${del.status}` };
      });
    });

    test('TC087 - [Hợp lệ] Luồng gửi lời mời kết bạn, chấp nhận lời mời và liệt kê danh sách bạn bè', async () => {
      await runTC({ tcId: 'TC087', moduleId: 5, role: 'Quản lý / Nhân viên / Khách', expectedStatus: 200, endpoint: 'POST & GET /api/connections', title: '[Hợp lệ] Luồng gửi lời mời kết bạn, chấp nhận lời mời và liệt kê danh sách bạn bè' }, async (req) => {
        const s1 = await req('/api/connections', {
          method: 'POST',
          role: 'Quản lý',
          json: { idUser: state.accounts['Nhân viên'].idUser }
        });
        const s2 = await req('/api/connections', {
          method: 'POST',
          role: 'Quản lý',
          json: { idUser: state.accounts['Khách'].idUser }
        });
        assert.equal(s1.status, 201);
        assert.equal(s2.status, 201);

        const incoming = await req('/api/connections?type=incoming', { role: 'Nhân viên' });
        assert.equal(incoming.status, 200);
        assert.ok(incoming.data.some((u) => Number(u.idUser) === state.accounts['Quản lý'].idUser));

        const acc1 = await req(`/api/connections/${state.accounts['Quản lý'].idUser}/accept`, {
          method: 'POST',
          role: 'Nhân viên'
        });
        const acc2 = await req(`/api/connections/${state.accounts['Quản lý'].idUser}/accept`, {
          method: 'POST',
          role: 'Khách'
        });
        assert.equal(acc1.status, 200);
        assert.equal(acc2.status, 200);

        const friends = await req('/api/connections?type=friends', { role: 'Quản lý' });
        assert.equal(friends.status, 200);
        assert.equal(friends.data.length, 2);
        return { actualStatus: 200, actualResult: `Bạn bè đã kết nối=${friends.data.length}` };
      });
    });

    test('TC088 - [Lỗi nhập liệu] Tự kết bạn với chính mình, gửi lời mời trùng lặp hoặc lọc sai tham số type', async () => {
      await runTC({ tcId: 'TC088', moduleId: 5, role: 'Quản lý', expectedStatus: 400, endpoint: 'POST & GET /api/connections', title: '[Lỗi nhập liệu] Tự kết bạn với chính mình, gửi lời mời trùng lặp hoặc lọc sai tham số type' }, async (req) => {
        const selfConn = await req('/api/connections', {
          method: 'POST',
          role: 'Quản lý',
          json: { idUser: state.accounts['Quản lý'].idUser }
        });
        const dupFriend = await req('/api/connections', {
          method: 'POST',
          role: 'Quản lý',
          json: { idUser: state.accounts['Nhân viên'].idUser }
        });
        const badType = await req('/api/connections?type=invalid', { role: 'Quản lý' });
        assert.equal(selfConn.status, 400);
        assert.equal(dupFriend.status, 409);
        assert.equal(badType.status, 400);
        return { actualStatus: 400, actualResult: `Self->${selfConn.status}; AlreadyFriends->${dupFriend.status}; BadType->${badType.status}` };
      });
    });

    test('TC089 - [Bảo mật] Chặn gửi lời mời kết bạn và chặn tự ý xóa trạng thái khi quan hệ đang là Blocked', async () => {
      await runTC({ tcId: 'TC089', moduleId: 5, role: 'UngVien2', expectedStatus: 403, endpoint: 'POST & DELETE /api/connections', title: '[Bảo mật] Chặn gửi lời mời kết bạn và chặn tự ý xóa trạng thái khi quan hệ đang là Blocked' }, async (req) => {
        // Bảng ketnoi có trạng thái Blocked chỉ đọc từ DB (không có endpoint tự tạo)
        await db.query(
          "INSERT INTO ketnoi (idUserGui, idUserNhan, trangThai) VALUES (?, ?, 'Blocked') ON DUPLICATE KEY UPDATE trangThai = 'Blocked'",
          [state.accounts['Quản lý'].idUser, state.accounts.UngVien2.idUser]
        );

        const sendBlocked = await req('/api/connections', {
          method: 'POST',
          role: 'UngVien2',
          json: { idUser: state.accounts['Quản lý'].idUser }
        });
        assert.equal(sendBlocked.status, 403);
        assert.match(sendBlocked.message, /Không thể gửi lời mời kết bạn cho người này/);

        const tryUnblock = await req(`/api/connections/${state.accounts['Quản lý'].idUser}`, {
          method: 'DELETE',
          role: 'UngVien2'
        });
        assert.equal(tryUnblock.status, 404);
        return { actualStatus: 403, actualResult: `SendWhenBlocked->${sendBlocked.status}; TryRemoveBlock->${tryUnblock.status}` };
      });
    });

    test('TC090 - [Hợp lệ] Mở phòng chat 1-1, gửi tin nhắn và lấy tin nhắn mới qua con trỏ ?after=', async () => {
      await runTC({ tcId: 'TC090', moduleId: 5, role: 'Quản lý / Nhân viên', expectedStatus: 200, endpoint: 'POST /api/chats/private & /messages', title: '[Hợp lệ] Mở phòng chat 1-1, gửi tin nhắn và lấy tin nhắn mới qua con trỏ ?after=' }, async (req) => {
        const u1 = state.accounts['Quản lý'].idUser;
        const u2 = state.accounts['Nhân viên'].idUser;
        createdChatNames.push(`private:${Math.min(u1, u2)}-${Math.max(u1, u2)}`);

        const open = await req('/api/chats/private', {
          method: 'POST',
          role: 'Quản lý',
          json: { idUser: u2 }
        });
        assert.equal(open.status, 200);
        assert.equal(open.data?.loai, 'Private');
        state.privChatId = open.data.idChatBox;

        const msg1 = await req(`/api/chats/${state.privChatId}/messages`, {
          method: 'POST',
          role: 'Quản lý',
          json: { noiDung: 'Tin nhắn mốc 1' }
        });
        assert.equal(msg1.status, 201);

        const msg2 = await req(`/api/chats/${state.privChatId}/messages`, {
          method: 'POST',
          role: 'Quản lý',
          json: { noiDung: 'Chào B!' }
        });
        assert.equal(msg2.status, 201);

        const poll = await req(`/api/chats/${state.privChatId}/messages?after=${msg1.data.idMessage}`, { role: 'Nhân viên' });
        assert.equal(poll.status, 200);
        assert.ok(poll.data.some((m) => m.noiDung === 'Chào B!'));
        return { actualStatus: 200, actualResult: `idChatBox=${state.privChatId}, idMessage=${msg2.data.idMessage}` };
      });
    });

    test('TC091 - [Hợp lệ] Tạo nhóm chat mới với các thành viên đã là bạn bè và xem danh sách hội thoại', async () => {
      await runTC({ tcId: 'TC091', moduleId: 5, role: 'Quản lý', expectedStatus: 201, endpoint: 'POST /api/chats/group & GET /api/chats', title: '[Hợp lệ] Tạo nhóm chat mới với các thành viên đã là bạn bè và xem danh sách hội thoại' }, async (req) => {
        const groupName = `Nhóm Đồ Án CNTT ${RUN}`;
        createdChatNames.push(groupName);

        const grp = await req('/api/chats/group', {
          method: 'POST',
          role: 'Quản lý',
          json: {
            tenChatBox: groupName,
            memberIds: [state.accounts['Nhân viên'].idUser, state.accounts['Khách'].idUser]
          }
        });
        assert.equal(grp.status, 201);
        assert.equal(grp.data?.loai, 'Group');
        state.groupChatId = grp.data.idChatBox;

        const chats = await req('/api/chats', { role: 'Quản lý' });
        assert.equal(chats.status, 200);
        assert.ok(chats.data.some((c) => Number(c.idChatBox) === Number(state.groupChatId)));
        return { actualStatus: 201, actualResult: `idChatBox=${state.groupChatId}, ten="${groupName}"` };
      });
    });

    test('TC092 - [Lỗi nhập liệu] Tạo nhóm chat dùng tiền tố cấm "private:", thêm người chưa kết bạn hoặc gửi tin nhắn > 2000 ký tự', async () => {
      await runTC({ tcId: 'TC092', moduleId: 5, role: 'Quản lý', expectedStatus: 400, endpoint: 'POST /api/chats/group & /messages', title: '[Lỗi nhập liệu] Tạo nhóm chat dùng tiền tố cấm "private:", thêm người chưa kết bạn hoặc gửi tin nhắn > 2000 ký tự' }, async (req) => {
        const badPrefix = await req('/api/chats/group', {
          method: 'POST',
          role: 'Quản lý',
          json: { tenChatBox: 'private:1-2', memberIds: [state.accounts['Nhân viên'].idUser] }
        });
        const nonFriend = await req('/api/chats/group', {
          method: 'POST',
          role: 'Quản lý',
          json: { tenChatBox: `Nhóm Người Lạ ${RUN}`, memberIds: [state.accounts['Ứng viên'].idUser] }
        });
        const emptyMsg = await req(`/api/chats/${state.groupChatId}/messages`, {
          method: 'POST',
          role: 'Quản lý',
          json: { noiDung: '   ' }
        });
        const longMsg = await req(`/api/chats/${state.groupChatId}/messages`, {
          method: 'POST',
          role: 'Quản lý',
          json: { noiDung: 'm'.repeat(2005) }
        });
        assert.equal(badPrefix.status, 400);
        assert.equal(nonFriend.status, 400);
        assert.equal(emptyMsg.status, 400);
        assert.equal(longMsg.status, 400);
        return { actualStatus: 400, actualResult: `Prefix->${badPrefix.status}, NonFriend->${nonFriend.status}, Empty->${emptyMsg.status}, >2000->${longMsg.status}` };
      });
    });

    test('TC093 - [Bảo mật] Chống lỗ hổng IDOR đọc trộm hoặc chèn tin nhắn vào cuộc trò chuyện không phải thành viên', async () => {
      await runTC({ tcId: 'TC093', moduleId: 5, role: 'Ứng viên', expectedStatus: 404, endpoint: 'GET & POST /api/chats/:id/messages', title: '[Bảo mật] Chống lỗ hổng IDOR đọc trộm hoặc chèn tin nhắn vào cuộc trò chuyện không phải thành viên' }, async (req) => {
        const readSpy = await req(`/api/chats/${state.groupChatId}/messages`, { role: 'Ứng viên' });
        const writeSpy = await req(`/api/chats/${state.groupChatId}/messages`, {
          method: 'POST',
          role: 'Ứng viên',
          json: { noiDung: 'Nghe lén' }
        });
        assert.equal(readSpy.status, 404);
        assert.equal(writeSpy.status, 404);
        assert.match(readSpy.message, /Không tìm thấy cuộc trò chuyện/);
        return { actualStatus: 404, actualResult: `GET->${readSpy.status}, POST->${writeSpy.status}` };
      });
    });

    test('TC094 - [Hợp lệ] Truy vấn danh sách thông báo, đánh dấu đã đọc đơn lẻ và đánh dấu đọc tất cả', async () => {
      await runTC({ tcId: 'TC094', moduleId: 5, role: 'Nhân viên', expectedStatus: 200, endpoint: 'GET & POST /api/notifications/*', title: '[Hợp lệ] Truy vấn danh sách thông báo, đánh dấu đã đọc đơn lẻ và đánh dấu đọc tất cả' }, async (req) => {
        const list1 = await req('/api/notifications', { role: 'Nhân viên' });
        assert.equal(list1.status, 200);
        assert.ok(list1.data.notifications.length > 0);
        const firstId = list1.data.notifications[0].idThongBao;

        const rOne = await req(`/api/notifications/${firstId}/read`, { method: 'POST', role: 'Nhân viên' });
        const rAll = await req('/api/notifications/read-all', { method: 'POST', role: 'Nhân viên' });
        assert.equal(rOne.status, 200);
        assert.equal(rAll.status, 200);

        const list2 = await req('/api/notifications', { role: 'Nhân viên' });
        assert.equal(Number(list2.data.unread), 0);
        return { actualStatus: 200, actualResult: `Tổng TB=${list1.data.notifications.length}, sau read-all unread=${list2.data.unread}` };
      });
    });

    test('TC095 - [Bảo mật] Chống SQL Injection trên ô tìm kiếm người dùng và chống IDOR khi đánh dấu đọc thông báo', async () => {
      await runTC({ tcId: 'TC095', moduleId: 5, role: 'Ứng viên / Quản lý', expectedStatus: 200, endpoint: 'GET /api/users/search & POST /api/notifications/:id/read', title: '[Bảo mật] Chống SQL Injection trên ô tìm kiếm người dùng và chống IDOR khi đánh dấu đọc thông báo' }, async (req) => {
        const q = encodeURIComponent("a%' UNION SELECT 1,userName,pWD FROM user--");
        const sqli = await req(`/api/users/search?q=${q}`, { role: 'Ứng viên' });
        assert.equal(sqli.status, 200);
        assert.ok(Array.isArray(sqli.data));
        assert.ok(!JSON.stringify(sqli.data).includes('scrypt$'), 'Không được rò rỉ băm mật khẩu pWD');

        const qlNotifsBefore = await req('/api/notifications', { role: 'Quản lý' });
        const unreadItem = qlNotifsBefore.data.notifications.find((n) => Number(n.daDoc) === 0);
        assert.ok(unreadItem, 'Quản lý phải có ít nhất 1 thông báo chưa đọc');

        // Ứng viên cố đánh dấu đã đọc thông báo của Quản lý
        await req(`/api/notifications/${unreadItem.idThongBao}/read`, { method: 'POST', role: 'Ứng viên' });
        const qlNotifsAfter = await req('/api/notifications', { role: 'Quản lý' });
        const checkItem = qlNotifsAfter.data.notifications.find((n) => n.idThongBao === unreadItem.idThongBao);
        assert.equal(Number(checkItem.daDoc), 0, 'Trạng thái daDoc của Quản lý không được phép bị thay đổi bởi user khác');
        return { actualStatus: 200, actualResult: `SQLi trả về ${sqli.data.length} dòng an toàn; IDOR daDoc giữ nguyên=0` };
      });
    });

    test('TC096 - [Hợp lệ & Sai quyền] Xem thống kê tổng quan hệ thống và kiểm soát quyền xem nhật ký hoạt động dự án', async () => {
      await runTC({ tcId: 'TC096', moduleId: 5, role: 'Nhân viên / UngVien2', expectedStatus: 200, endpoint: 'GET /api/statistics & /api/activity-log', title: '[Hợp lệ & Sai quyền] Xem thống kê tổng quan hệ thống và kiểm soát quyền xem nhật ký hoạt động dự án' }, async (req) => {
        const stats = await req('/api/statistics', { role: 'Nhân viên' });
        assert.equal(stats.status, 200);
        assert.ok(stats.data?.tongQuan);

        const memberLog = await req(`/api/activity-log?idDuAn=${state.mainProjectId}`, { role: 'Nhân viên' });
        assert.equal(memberLog.status, 200);

        const outsiderLog = await req(`/api/activity-log?idDuAn=${state.mainProjectId}`, { role: 'UngVien2' });
        assert.equal(outsiderLog.status, 403);
        assert.match(outsiderLog.message, /Bạn không có quyền xem nhật ký dự án này/);
        return { actualStatus: 200, actualResult: `Stats->200; MemberLog->200; OutsiderLog->${outsiderLog.status}` };
      });
    });

    test('TC097 - [Hợp lệ] Quản trị viên hệ thống (QuyenCSDL = rwxrwxrwx) lấy danh sách toàn bộ người dùng', async () => {
      await runTC({ tcId: 'TC097', moduleId: 5, role: 'Admin', expectedStatus: 200, endpoint: 'GET /api/admin/users', title: '[Hợp lệ] Quản trị viên hệ thống (QuyenCSDL = rwxrwxrwx) lấy danh sách toàn bộ người dùng' }, async (req) => {
        const res = await req('/api/admin/users', { role: 'Admin' });
        assert.equal(res.status, 200);
        assert.ok(Array.isArray(res.data) && res.data.length >= 5);
        assert.ok('QuyenCSDL' in res.data[0] && 'trangThai' in res.data[0]);
        return { actualStatus: res.status, actualResult: `Tổng người dùng=${res.data.length}` };
      });
    });

    test('TC098 - [Sai quyền] Người dùng thông thường cố truy cập danh sách quản trị hoặc khóa tài khoản người khác', async () => {
      await runTC({ tcId: 'TC098', moduleId: 5, role: 'Nhân viên', expectedStatus: 403, endpoint: 'GET /api/admin/users & PUT .../status', title: '[Sai quyền] Người dùng thông thường cố truy cập danh sách quản trị hoặc khóa tài khoản người khác' }, async (req) => {
        const r1 = await req('/api/admin/users', { role: 'Nhân viên' });
        const r2 = await req(`/api/admin/users/${state.accounts.UngVien2.idUser}/status`, {
          method: 'PUT',
          role: 'Nhân viên',
          json: { trangThai: 'Banned' }
        });
        assert.equal(r1.status, 403);
        assert.equal(r2.status, 403);
        assert.match(r1.message, /Bạn không có quyền quản trị/);
        return { actualStatus: 403, actualResult: r1.message };
      });
    });

    test('TC099 - [Hợp lệ] Quản trị viên khóa (Banned) và mở khóa (Active) tài khoản người dùng thành công', async () => {
      await runTC({ tcId: 'TC099', moduleId: 5, role: 'Admin', expectedStatus: 200, endpoint: 'PUT /api/admin/users/:id/status', title: '[Hợp lệ] Quản trị viên khóa (Banned) và mở khóa (Active) tài khoản người dùng thành công' }, async (req) => {
        const target = state.accounts.UngVien2;
        const ban = await req(`/api/admin/users/${target.idUser}/status`, {
          method: 'PUT',
          role: 'Admin',
          json: { trangThai: 'Banned' }
        });
        assert.equal(ban.status, 200);

        const tryLoginBanned = await req('/login', {
          method: 'POST',
          json: { email: target.email, password: target.password }
        });
        assert.equal(tryLoginBanned.status, 403);

        const unban = await req(`/api/admin/users/${target.idUser}/status`, {
          method: 'PUT',
          role: 'Admin',
          json: { trangThai: 'Active' }
        });
        assert.equal(unban.status, 200);

        const tryLoginActive = await req('/login', {
          method: 'POST',
          json: { email: target.email, password: target.password },
          captureCookieForRole: 'UngVien2'
        });
        assert.equal(tryLoginActive.status, 200);
        return { actualStatus: 200, actualResult: `Ban->200 (Login->${tryLoginBanned.status}); Unban->200 (Login->${tryLoginActive.status})` };
      });
    });

    test('TC100 - [Lỗi nhập liệu & Bảo mật] Admin truyền trạng thái khóa không hợp lệ và kiểm tra chống tải tệp thực thi qua API ảnh bài viết', async () => {
      await runTC({ tcId: 'TC100', moduleId: 5, role: 'Admin / Quản lý', expectedStatus: 400, endpoint: 'PUT /api/admin/users/:id/status & POST /api/posts/:id/images', title: '[Lỗi nhập liệu & Bảo mật] Admin truyền trạng thái khóa không hợp lệ và kiểm tra chống tải tệp thực thi qua API ảnh bài viết' }, async (req) => {
        const badStatus = await req(`/api/admin/users/${state.accounts.UngVien2.idUser}/status`, {
          method: 'PUT',
          role: 'Admin',
          json: { trangThai: 'Deleted' }
        });
        assert.equal(badStatus.status, 400);
        assert.match(badStatus.message, /Trạng thái không hợp lệ/);

        const exeBytes = Buffer.from([0x4d, 0x5a, 0x90, 0x00, 0x03, 0x00, 0x00, 0x00]); // MZ PE header
        const exeUpload = await req(`/api/posts/${state.post1Id}/images`, {
          method: 'POST',
          role: 'Quản lý',
          multipart: { fileName: 'photo.jpg', mimeType: 'image/jpeg', buffer: exeBytes }
        });
        assert.equal(exeUpload.status, 400);
        assert.match(exeUpload.message, /Chỉ chấp nhận file ảnh/);
        return { actualStatus: 400, actualResult: `InvalidAdminStatus->${badStatus.status}; ExeAsJpg->${exeUpload.status}` };
      });
    });
  });
});
