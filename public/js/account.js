// Trang tài khoản (views/account.html): hồ sơ cá nhân + kỹ năng chuyên môn

import {
  ensureLoggedIn,
  updateProfile,
  uploadAvatar,
  getMyApplications,
  withdrawApplication,
  errorMessage
} from './api.js';
import { escapeHtml, showMessage } from './ui.js';
import { initNavbar } from './navbar.js';
import './main.js';

const getEl = (id) => document.getElementById(id);

// =========================================================================
// 1. HỒ SƠ CÁ NHÂN
// =========================================================================

// Ảnh đại diện: hiện ảnh nếu tải được, không thì hiện chữ cái đầu của tên
function renderAvatar(avatar, name) {
  const box = getEl('avatarPreview');
  box.textContent = (name || '?').trim().charAt(0).toUpperCase();

  // Chỉ tải ảnh khi là URL hợp lệ (http/https) hoặc đường dẫn uploads;
  // bỏ qua tên file placeholder như "link_avatar_admin.jpg" để tránh lỗi 404.
  if (!avatar || !/^(https?:\/\/|\/uploads\/)/i.test(avatar)) return;

  const img = new Image();
  img.alt = 'Avatar';
  img.addEventListener('load', () => {
    box.textContent = '';
    box.appendChild(img);
  });
  img.addEventListener('error', () => {
    box.textContent = (name || '?').trim().charAt(0).toUpperCase();
  });
  img.src = avatar;
}

function fillProfile(profile) {
  getEl('profileUserName').textContent = profile.userName;
  getEl('profileEmail').textContent = profile.email;
  getEl('HovaTen').value = profile.HovaTen || '';
  getEl('avatar').value = profile.avatar || '';
  getEl('anhBia').value = profile.anhBia || '';
  getEl('SDT').value = profile.SDT || '';
  getEl('tieuSu').value = profile.tieuSu || '';
  renderAvatar(profile.avatar, profile.HovaTen);
}

function initProfileForm() {
  const form = getEl('formProfile');
  const message = getEl('profileMessage');

  form.addEventListener('submit', async (e) => {
    e.preventDefault();

    try {
      const profile = await updateProfile({
        HovaTen: getEl('HovaTen').value,
        avatar: getEl('avatar').value,
        anhBia: getEl('anhBia').value,
        SDT: getEl('SDT').value,
        tieuSu: getEl('tieuSu').value
      });
      fillProfile(profile);
      showMessage(message, 'Đã lưu hồ sơ.', 'success');
    } catch (error) {
      showMessage(message, errorMessage(error), 'error');
    }
  });
}

// Upload ảnh đại diện: chọn file -> tải lên -> điền vào ô avatar + xem trước
function initAvatarUpload() {
  const fileInput = getEl('avatarFile');
  if (!fileInput) return;

  fileInput.addEventListener('change', async () => {
    const file = fileInput.files && fileInput.files[0];
    if (!file) return;
    if (!file.type.startsWith('image/')) {
      showMessage(getEl('profileMessage'), 'Vui lòng chọn file ảnh.', 'error');
      return;
    }
    try {
      const url = await uploadAvatar(file);
      getEl('avatar').value = url;
      renderAvatar(url, getEl('HovaTen').value);
      showMessage(getEl('profileMessage'), 'Đã tải ảnh lên. Nhấn "Lưu hồ sơ" để hoàn tất.', 'success');
    } catch (error) {
      showMessage(getEl('profileMessage'), error.message || 'Không thể tải ảnh lên.', 'error');
    }
  });
}

// =========================================================================
// 2. ĐƠN ỨNG TUYỂN CỦA TÔI (Phần Kỹ năng chuyên môn do account2.js đảm nhiệm)
// =========================================================================
function parseAccountApiError(error) {
  if (error?.message) {
    try {
      const parsed = JSON.parse(error.message);
      if (parsed?.message) return parsed.message;
    } catch {
      // message không phải JSON, giữ nguyên xử lý bên dưới
    }
  }
  return errorMessage(error);
}

function showMyApplicationsAlert(text, isError = false) {
  const alertEl = getEl('myApplicationsAlert');
  if (!alertEl) return;
  if (!text) {
    alertEl.classList.add('d-none');
    alertEl.textContent = '';
    return;
  }
  alertEl.textContent = text;
  alertEl.classList.remove('d-none', 'alert-success', 'alert-danger');
  alertEl.classList.add(isError ? 'alert-danger' : 'alert-success');
  clearTimeout(alertEl._hideTimer);
  alertEl._hideTimer = setTimeout(() => {
    alertEl.classList.add('d-none');
  }, 3500);
}

function getApplicationBadgeMeta(trangThai) {
  if (trangThai === 'Accepted') {
    return { cls: 'bg-success', label: 'Đã duyệt' };
  }
  if (trangThai === 'Rejected') {
    return { cls: 'bg-danger', label: 'Từ chối' };
  }
  return { cls: 'bg-warning text-dark', label: 'Chờ duyệt' };
}

function renderMyApplications(apps) {
  const container = getEl('myApplicationsContainer');
  const countBadge = getEl('myApplicationsCount');
  if (countBadge) {
    countBadge.textContent = String(Array.isArray(apps) ? apps.length : 0);
  }
  if (!container) return;

  if (!Array.isArray(apps) || apps.length === 0) {
    container.innerHTML = `<p class="text-muted fst-italic mb-0">${escapeHtml('Bạn chưa nộp đơn ứng tuyển nào.')}</p>`;
    return;
  }

  const rowsHtml = apps.map((app) => {
    const badge = getApplicationBadgeMeta(app.trangThai);
    const projectHtml = app.idDuAn
      ? `<a href="/pj_detail.html?id=${escapeHtml(app.idDuAn)}" class="link-primary text-decoration-none fw-semibold">${escapeHtml(app.tenDuAn || `Dự án #${app.idDuAn}`)}</a>`
      : `<span class="text-muted">${escapeHtml(app.tenDuAn || '—')}</span>`;
    const actionHtml = app.trangThai === 'Pending'
      ? `<button type="button" class="btn btn-sm btn-outline-danger" data-withdraw-id="${escapeHtml(app.idUngTuyen)}">Rút đơn</button>`
      : `<span class="text-muted small">${escapeHtml('—')}</span>`;

    return `
      <tr>
        <td class="fw-semibold">${escapeHtml(app.tieuDe || '—')}</td>
        <td>${projectHtml}</td>
        <td class="text-muted small text-break">${escapeHtml(app.loiNhan || '—')}</td>
        <td><span class="badge ${escapeHtml(badge.cls)}">${escapeHtml(badge.label)}</span></td>
        <td class="text-end text-nowrap">${actionHtml}</td>
      </tr>
    `;
  }).join('');

  container.innerHTML = `
    <div class="table-responsive">
      <table class="table table-hover align-middle mb-0">
        <thead class="table-light">
          <tr>
            <th scope="col">Tên tin tuyển dụng</th>
            <th scope="col">Tên dự án</th>
            <th scope="col">Lời nhắn</th>
            <th scope="col">Trạng thái</th>
            <th scope="col" class="text-end">Thao tác</th>
          </tr>
        </thead>
        <tbody>${rowsHtml}</tbody>
      </table>
    </div>
  `;
}

async function loadMyApplications() {
  const container = getEl('myApplicationsContainer');
  if (!container) return;
  try {
    const apps = await getMyApplications();
    renderMyApplications(Array.isArray(apps) ? apps : (apps?.data || []));
  } catch (error) {
    console.error('Lỗi khi tải đơn ứng tuyển của tôi:', error);
    container.innerHTML = `<p class="text-danger small mb-0">${escapeHtml(parseAccountApiError(error))}</p>`;
  }
}

function initMyApplicationsEvents() {
  const container = getEl('myApplicationsContainer');
  if (!container) return;

  container.addEventListener('click', async (e) => {
    const btn = e.target.closest('[data-withdraw-id]');
    if (!btn) return;

    const idUngTuyen = Number(btn.dataset.withdrawId);
    if (!idUngTuyen) return;
    if (!confirm('Bạn có chắc chắn muốn rút đơn ứng tuyển này?')) return;

    btn.disabled = true;
    try {
      const res = await withdrawApplication(idUngTuyen);
      showMyApplicationsAlert(res?.message || 'Đã rút đơn ứng tuyển.');
      await loadMyApplications();
    } catch (error) {
      btn.disabled = false;
      showMyApplicationsAlert(parseAccountApiError(error), true);
    }
  });
}

// =========================================================================
// 4. CHẾ ĐỘ XEM HỒ SƠ CÔNG KHAI KHI URL CÓ ?id=... KHÁC USER ĐĂNG NHẬP
// =========================================================================
function hideAllEditControls() {
  document.querySelectorAll('#formProfile, #formSkill, #formCert, #formHocVan, #formKinhNghiem, .form-actions, .skill-actions').forEach((el) => {
    el.hidden = true;
    el.style.display = 'none';
  });
  ['certList', 'hocVanList', 'kinhNghiemList'].forEach((listId) => {
    const card = getEl(listId)?.closest('.card');
    if (card) card.hidden = true;
  });
  const myAppsCard = getEl('myApplicationsSection');
  if (myAppsCard) {
    myAppsCard.hidden = true;
    myAppsCard.classList.add('d-none');
  }
}

async function loadPublicCapabilityProfile(targetUserId) {
  hideAllEditControls();

  const firstTitle = document.querySelector('.account-layout .card .card-title');
  if (firstTitle) firstTitle.textContent = 'Hồ sơ năng lực công khai';

  const res = await fetch(`/api/users/${encodeURIComponent(targetUserId)}/capability`, {
    credentials: 'include'
  });
  const raw = await res.json().catch(() => ({}));
  if (!res.ok) {
    showMessage(getEl('profileMessage'), raw?.message || 'Không tìm thấy hồ sơ người dùng.', 'error');
    return;
  }

  const data = raw?.data || raw || {};
  const displayName = data.hoTen || data.HovaTen || data.userName || `User #${targetUserId}`;
  const avgNum = Number(data.avgRating || 0);
  const avgText = Number.isFinite(avgNum) ? (Number.isInteger(avgNum) ? String(avgNum) : avgNum.toFixed(1)) : '0';
  const reviewCount = Number(data.reviewCount || 0);
  const completedProjects = Number(data.completedProjects || 0);
  const totalProjects = Number(data.totalProjects || 0);
  const publicSkills = Array.isArray(data.skills) ? data.skills : [];
  const recentReviews = Array.isArray(data.recentReviews) ? data.recentReviews : [];

  getEl('profileUserName').textContent = displayName;
  getEl('profileEmail').innerHTML = `
    ${data.userName ? `<span>@${escapeHtml(data.userName)}</span> · ` : ''}
    ${data.email ? `<span>${escapeHtml(data.email)}</span>` : ''}
    <div class="mt-2 d-flex flex-wrap gap-2">
      <span class="badge bg-warning text-dark">${escapeHtml(avgText)} ★ (${escapeHtml(reviewCount)} đánh giá)</span>
      <span class="badge bg-light text-dark border">${escapeHtml(completedProjects)}/${escapeHtml(totalProjects)} dự án hoàn thành</span>
    </div>
  `;
  renderAvatar(data.avatar, displayName);

  const skillUl = getEl('skillList');
  if (skillUl) {
    skillUl.innerHTML = publicSkills.length > 0
      ? publicSkills.map((s) => `
          <li class="skill-item" style="display:flex;justify-content:space-between;align-items:center;padding:10px 12px;border:1px solid #e0e0e0;border-radius:6px;margin-bottom:8px;background:#fff;">
            <div>
              <strong>${escapeHtml(s.tenKyNang)}</strong>
              ${s.nhomNganh ? `<small class="text-muted"> [${escapeHtml(s.nhomNganh)}]</small>` : ''}
              <div style="font-size:13px;color:#555;margin-top:3px;">
                Cấp độ: <b>Cấp ${escapeHtml(s.capDo ?? 1)}</b>
                • Kinh nghiệm: <b>${escapeHtml(s.soNamKinhNghiem ?? 0)} năm</b>
                ${s.daXacThuc ? '<span style="color:#2b8a3e;font-weight:600;margin-left:6px;">✓ Đã xác thực</span>' : ''}
              </div>
            </div>
          </li>
        `).join('')
      : '<li class="text-muted">Chưa kê khai kỹ năng chuyên môn nào.</li>';
  }

  const layout = document.querySelector('.account-layout');
  if (layout && !document.getElementById('publicReviewsCard')) {
    const reviewSection = document.createElement('section');
    reviewSection.className = 'card';
    reviewSection.id = 'publicReviewsCard';
    reviewSection.innerHTML = `
      <div class="card-body">
        <h2 class="card-title">Đánh giá gần đây (${escapeHtml(recentReviews.length)})</h2>
        ${recentReviews.length > 0 ? `
          <ul class="skill-list" style="list-style:none;padding:0;margin:0;">
            ${recentReviews.map((rv) => `
              <li style="padding:10px 12px;border:1px solid #e0e0e0;border-radius:6px;margin-bottom:8px;background:#fff;">
                <div style="display:flex;justify-content:space-between;align-items:center;gap:8px;">
                  <strong>${escapeHtml(rv.tenDuAn || `Dự án #${rv.idDuAn || ''}`)}</strong>
                  <span class="badge bg-warning text-dark">${escapeHtml(rv.diem ?? 0)} ★</span>
                </div>
                <div class="text-muted small">Đánh giá bởi: ${escapeHtml(rv.tenNguoiDanhGia || 'Ẩn danh')}</div>
                ${rv.nhanXet ? `<div class="mt-1 small">${escapeHtml(rv.nhanXet)}</div>` : ''}
              </li>
            `).join('')}
          </ul>
        ` : '<p class="text-muted mb-0">Chưa có đánh giá dự án nào.</p>'}
      </div>
    `;
    layout.appendChild(reviewSection);
  }
}

// =========================================================================
// KHỞI ĐỘNG
// =========================================================================
async function init() {
  const profile = await ensureLoggedIn(); // chưa đăng nhập thì tự chuyển trang
  if (!profile) return;

  const viewedId = Number(new URLSearchParams(window.location.search).get('id') || 0);
  if (viewedId > 0 && viewedId !== Number(profile.idUser)) {
    await loadPublicCapabilityProfile(viewedId);
    return;
  }

  initProfileForm();
  initAvatarUpload();
  initMyApplicationsEvents();
  fillProfile(profile);
  await loadMyApplications();
}

initNavbar();
init().catch((error) => {
  console.error('Lỗi khi tải trang tài khoản:', error);
  showMessage(getEl('profileMessage'), 'Không thể tải thông tin tài khoản.', 'error');
});