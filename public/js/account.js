// Trang tài khoản (views/account.html): hồ sơ cá nhân + kỹ năng chuyên môn

import {
  ensureLoggedIn,
  updateProfile,
  uploadAvatar,
  fetchSkills,
  addSkill,
  updateSkill,
  deleteSkill,
  errorMessage
} from './api.js';
import { escapeHtml, showMessage } from './ui.js';
import { initNavbar } from './navbar.js';
import './main.js';

const getEl = (id) => document.getElementById(id);

const LEVEL_LABELS = {
  Beginner: 'Cơ bản',
  Intermediate: 'Trung cấp',
  Expert: 'Thành thạo',
  Master: 'Chuyên gia'
};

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
// 2. KỸ NĂNG CHUYÊN MÔN
// =========================================================================
let skills = [];       // danh sách đang hiển thị
let editingId = null;  // id kỹ năng đang sửa (null = đang thêm mới)

function renderSkill(skill) {
  return `
    <li class="skill-item" data-id="${skill.idChuyenMon}">
      <div class="skill-info">
        <strong>${escapeHtml(skill.tenKyNang)}</strong>
        <span class="badge">${escapeHtml(LEVEL_LABELS[skill.trinhDo] || skill.trinhDo)}</span>
        <small class="text-muted">${skill.soNamKinhNghiem} năm kinh nghiệm</small>
      </div>
      <div class="skill-actions">
        <button type="button" class="btn btn-outline-success btn-sm" data-action="edit">Sửa</button>
        <button type="button" class="btn btn-outline-danger btn-sm" data-action="delete">Xóa</button>
      </div>
    </li>`;
}

function renderSkills() {
  getEl('skillList').innerHTML = skills.length
    ? skills.map(renderSkill).join('')
    : '<li class="empty-text">Chưa có kỹ năng nào.</li>';
}

async function loadSkills() {
  try {
    skills = await fetchSkills();
    renderSkills();
  } catch (error) {
    console.error('Lỗi khi tải kỹ năng:', error);
    showMessage(getEl('skillMessage'), 'Không thể tải danh sách kỹ năng.', 'error');
  }
}

// Đưa form về trạng thái "thêm mới"
function resetSkillForm() {
  editingId = null;
  getEl('formSkill').reset();
  getEl('btnSaveSkill').textContent = 'Thêm kỹ năng';
  getEl('btnCancelSkill').hidden = true;
}

// Đưa form sang trạng thái "sửa" một kỹ năng
function startEditSkill(skill) {
  editingId = skill.idChuyenMon;
  getEl('tenKyNang').value = skill.tenKyNang;
  getEl('trinhDo').value = skill.trinhDo;
  getEl('soNamKinhNghiem').value = skill.soNamKinhNghiem;
  getEl('btnSaveSkill').textContent = 'Cập nhật kỹ năng';
  getEl('btnCancelSkill').hidden = false;
  getEl('tenKyNang').focus();
}

async function handleDeleteSkill(skill) {
  if (!confirm(`Xóa kỹ năng "${skill.tenKyNang}"?`)) return;

  try {
    await deleteSkill(skill.idChuyenMon);
    if (editingId === skill.idChuyenMon) resetSkillForm();
    showMessage(getEl('skillMessage'), 'Đã xóa kỹ năng.', 'success');
    await loadSkills();
  } catch (error) {
    showMessage(getEl('skillMessage'), errorMessage(error), 'error');
  }
}

function initSkillForm() {
  const form = getEl('formSkill');
  const message = getEl('skillMessage');

  form.addEventListener('submit', async (e) => {
    e.preventDefault();

    const data = {
      tenKyNang: getEl('tenKyNang').value,
      trinhDo: getEl('trinhDo').value,
      soNamKinhNghiem: getEl('soNamKinhNghiem').value
    };

    try {
      if (editingId === null) {
        await addSkill(data);
      } else {
        await updateSkill(editingId, data);
      }
      showMessage(message, editingId === null ? 'Đã thêm kỹ năng.' : 'Đã cập nhật kỹ năng.', 'success');
      resetSkillForm();
      await loadSkills();
    } catch (error) {
      showMessage(message, errorMessage(error), 'error');
    }
  });

  getEl('btnCancelSkill').addEventListener('click', () => {
    resetSkillForm();
    showMessage(message, '');
  });

  // Nút "Sửa" / "Xóa" trên từng dòng kỹ năng
  getEl('skillList').addEventListener('click', async (e) => {
    const button = e.target.closest('[data-action]');
    if (!button) return;

    const id = Number(button.closest('.skill-item').dataset.id);
    const skill = skills.find((item) => item.idChuyenMon === id);
    if (!skill) return;

    if (button.dataset.action === 'edit') startEditSkill(skill);
    if (button.dataset.action === 'delete') await handleDeleteSkill(skill);
  });
}

// =========================================================================
// 3. CHẾ ĐỘ XEM HỒ SƠ CÔNG KHAI KHI URL CÓ ?id=... KHÁC USER ĐĂNG NHẬP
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
  initSkillForm();
  initAvatarUpload();
  fillProfile(profile);
  await loadSkills();
}

initNavbar();
init().catch((error) => {
  console.error('Lỗi khi tải trang tài khoản:', error);
  showMessage(getEl('profileMessage'), 'Không thể tải thông tin tài khoản.', 'error');
});