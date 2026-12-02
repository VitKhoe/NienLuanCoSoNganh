// Điểm khởi động của trang chủ & tiện ích Modal hồ sơ năng lực toàn cục

import * as bootstrap from './bootstrap.bundle.min.js';
import { initModals, openModal, closeModal, escapeHtml } from './ui.js';
import { initNavbar } from './navbar.js';
import { ensureLoggedIn } from './api.js';
import { loadPosts, initPostForm } from './posts.js';
import { initProjectForm } from './projects.js';

function getAccountPagePath() {
  const navAcc =
    document.getElementById('btnAccount') ||
    document.querySelector('.navbar a[href*="account"], .navbar a[href*="taikhoan"], .navbar a[href*="profile"]');
  const rawHref = navAcc?.getAttribute('href') || '';
  if (rawHref && rawHref !== '#' && !rawHref.startsWith('javascript:')) {
    return rawHref.split('?')[0];
  }
  return '/account.html';
}

function renderSafeAvatarElement(container, avatar, name) {
  if (!container) return;
  const initial = (name || '?').trim().charAt(0).toUpperCase() || '?';
  container.textContent = initial;

  if (!avatar || !/^(https?:\/\/|\/uploads\/)/i.test(String(avatar))) return;

  const img = document.createElement('img');
  img.alt = name ? `Avatar ${name}` : 'Avatar';
  img.style.cssText = 'width:100%;height:100%;object-fit:cover;border-radius:50%;display:block;';
  img.addEventListener('load', () => {
    container.replaceChildren(img);
  });
  img.addEventListener('error', () => {
    container.textContent = initial;
  });
  img.src = String(avatar);
}

function hideGlobalUserProfileModal() {
  const modalEl = document.getElementById('globalUserProfileModal');
  if (!modalEl) return;
  const ModalClass = bootstrap?.Modal || window.bootstrap?.Modal;
  if (ModalClass) {
    ModalClass.getOrCreateInstance(modalEl).hide();
  } else {
    closeModal('globalUserProfileModal');
  }
}

function ensureGlobalUserProfileModal() {
  let modalEl = document.getElementById('globalUserProfileModal');
  if (modalEl) return modalEl;

  modalEl = document.createElement('div');
  modalEl.className = 'modal fade';
  modalEl.id = 'globalUserProfileModal';
  modalEl.tabIndex = -1;
  modalEl.setAttribute('aria-labelledby', 'globalUserProfileModalLabel');
  modalEl.setAttribute('aria-hidden', 'true');
  modalEl.setAttribute('style', 'z-index: 1060');
  modalEl.innerHTML = `
    <div class="modal-dialog modal-dialog-centered modal-dialog-scrollable">
      <div class="modal-content shadow">
        <div class="modal-header py-2 px-3">
          <h5 class="modal-title fs-6 fw-bold" id="globalUserProfileModalLabel">Hồ sơ năng lực</h5>
          <button type="button" class="btn-close" data-bs-dismiss="modal" aria-label="Đóng"></button>
        </div>
        <div class="modal-body" id="globalUserProfileModalBody"></div>
        <div class="modal-footer py-2 px-3">
          <button type="button" class="btn btn-sm btn-secondary" data-bs-dismiss="modal">Đóng</button>
          <a id="globalUserProfileLink" href="/account.html" class="btn btn-sm btn-primary">Xem trang cá nhân</a>
        </div>
      </div>
    </div>
  `;

  modalEl.addEventListener('click', (e) => {
    if (e.target === modalEl) {
      e.stopPropagation();
    }
    if (e.target.closest('[data-bs-dismiss="modal"]')) {
      e.stopPropagation();
      hideGlobalUserProfileModal();
    }
  });

  document.body.appendChild(modalEl);
  return modalEl;
}

function formatAvgRating(val) {
  const n = Number(val || 0);
  if (!Number.isFinite(n)) return '0';
  return Number.isInteger(n) ? String(n) : n.toFixed(1);
}

export async function openUserProfileModal(userId) {
  const uid = Number(userId);
  if (!Number.isInteger(uid) || uid <= 0) return;

  const modalEl = ensureGlobalUserProfileModal();
  const bodyEl = document.getElementById('globalUserProfileModalBody');
  const profileLink = document.getElementById('globalUserProfileLink');

  if (profileLink) {
    profileLink.setAttribute('href', `${getAccountPagePath()}?id=${encodeURIComponent(uid)}`);
  }
  if (bodyEl) {
    bodyEl.innerHTML = '<div class="text-center text-muted py-4 small">Đang tải hồ sơ năng lực...</div>';
  }

  modalEl.removeAttribute('hidden');
  const ModalClass = bootstrap?.Modal || window.bootstrap?.Modal;
  if (ModalClass) {
    ModalClass.getOrCreateInstance(modalEl).show();
  } else {
    openModal('globalUserProfileModal');
  }

  try {
    const res = await fetch(`/api/users/${encodeURIComponent(uid)}/capability`, {
      credentials: 'include'
    });
    const raw = await res.json().catch(() => ({}));
    if (!res.ok) {
      throw new Error(raw?.message || 'Không thể tải hồ sơ năng lực.');
    }

    const data = raw?.data || raw || {};
    const displayName = data.hoTen || data.HovaTen || data.userName || `User #${uid}`;
    const userName = data.userName || '';
    const avgRatingText = formatAvgRating(data.avgRating);
    const reviewCount = Number(data.reviewCount || 0);
    const completedProjects = Number(data.completedProjects || 0);
    const totalProjects = Number(data.totalProjects || 0);
    const skills = Array.isArray(data.skills) ? data.skills : [];
    const recentReviews = Array.isArray(data.recentReviews) ? data.recentReviews : [];

    if (!bodyEl) return;

    bodyEl.innerHTML = `
      <div class="d-flex align-items-center gap-3 pb-3 mb-3 border-bottom">
        <div id="globalUserProfileAvatar"
             class="d-flex align-items-center justify-content-center rounded-circle bg-primary-subtle text-primary fw-bold flex-shrink-0 overflow-hidden"
             style="width:56px;height:56px;font-size:20px;"></div>
        <div class="min-w-0">
          <h6 class="mb-0 fw-bold text-truncate">${escapeHtml(displayName)}</h6>
          ${userName ? `<div class="text-muted small">@${escapeHtml(userName)}</div>` : ''}
          <div class="d-flex flex-wrap gap-2 mt-1 small">
            <span class="badge bg-warning text-dark">${escapeHtml(avgRatingText)} ★ (${escapeHtml(reviewCount)} đánh giá)</span>
            <span class="badge bg-light text-dark border">${escapeHtml(completedProjects)}/${escapeHtml(totalProjects)} dự án</span>
          </div>
        </div>
      </div>

      <div class="mb-3">
        <h6 class="fw-semibold small text-uppercase text-muted mb-2">Kỹ năng chuyên môn (${escapeHtml(skills.length)})</h6>
        ${skills.length > 0 ? `
          <div class="d-flex flex-wrap gap-1">
            ${skills.map((sk) => `
              <span class="badge bg-light text-dark border fw-normal py-1 px-2">
                <strong>${escapeHtml(sk.tenKyNang)}</strong>
                · Cấp ${escapeHtml(sk.capDo ?? 1)}
                · ${escapeHtml(sk.soNamKinhNghiem ?? 0)} năm${sk.daXacThuc ? ' <span class="text-success fw-bold" title="Đã xác thực">✓</span>' : ''}
              </span>
            `).join('')}
          </div>
        ` : '<p class="text-muted small fst-italic mb-0">Chưa cập nhật kỹ năng.</p>'}
      </div>

      <div>
        <h6 class="fw-semibold small text-uppercase text-muted mb-2">Đánh giá gần đây (${escapeHtml(recentReviews.length)})</h6>
        ${recentReviews.length > 0 ? `
          <div class="list-group list-group-flush border rounded" style="max-height:200px;overflow-y:auto;">
            ${recentReviews.map((rv) => `
              <div class="list-group-item py-2 px-2 small">
                <div class="d-flex justify-content-between align-items-center gap-2">
                  <strong class="text-truncate">${escapeHtml(rv.tenDuAn || `Dự án #${rv.idDuAn || ''}`)}</strong>
                  <span class="badge bg-warning text-dark flex-shrink-0">${escapeHtml(rv.diem ?? 0)} ★</span>
                </div>
                <div class="text-muted" style="font-size:12px;">Đánh giá bởi: ${escapeHtml(rv.tenNguoiDanhGia || 'Ẩn danh')}</div>
                ${rv.nhanXet ? `<div class="mt-1">${escapeHtml(rv.nhanXet)}</div>` : ''}
              </div>
            `).join('')}
          </div>
        ` : '<p class="text-muted small fst-italic mb-0">Chưa có đánh giá dự án nào.</p>'}
      </div>
    `;

    renderSafeAvatarElement(
      document.getElementById('globalUserProfileAvatar'),
      data.avatar,
      displayName
    );
  } catch (err) {
    if (bodyEl) {
      bodyEl.innerHTML = `<div class="alert alert-danger py-2 mb-0 small">${escapeHtml(err.message || 'Lỗi tải dữ liệu hồ sơ.')}</div>`;
    }
  }
}

window.openUserProfileModal = openUserProfileModal;

if (!window.__globalUserProfileDelegation) {
  window.__globalUserProfileDelegation = true;
  document.addEventListener('click', (e) => {
    const trigger = e.target.closest('[data-profile-user-id]');
    if (!trigger) return;
    if (trigger.tagName === 'A' || trigger.closest('a')) {
      e.preventDefault();
    }
    const uid = trigger.getAttribute('data-profile-user-id');
    if (uid) {
      openUserProfileModal(uid);
    }
  });
}

export function openImageModal(imageSrc) {
  const lightboxImg = document.getElementById('lightboxImage');
  if (lightboxImg) {
    lightboxImg.src = imageSrc;
  }

  const modalEl = document.getElementById('imageLightboxModal');
  const ModalClass = bootstrap?.Modal || window.bootstrap?.Modal;
  if (modalEl && ModalClass && !ModalClass.getInstance(modalEl)) {
    new ModalClass(modalEl);
  }

  openModal('imageLightboxModal');
}

window.openImageModal = openImageModal;

export async function confirmDeletePost(idPost) {
  if (!confirm('Bạn có chắc chắn muốn xóa bài viết này không?')) {
    return;
  }

  try {
    const response = await fetch(`/api/posts/${encodeURIComponent(idPost)}`, {
      method: 'DELETE',
      headers: {
        'Content-Type': 'application/json'
      },
      credentials: 'include'
    });

    const result = await response.json();

    if (response.ok) {
      document.getElementById(`post-${idPost}`)?.remove();
      document.querySelector(`.post[data-id="${CSS.escape(String(idPost))}"]`)?.remove();
      alert(result.message || 'Đã xóa bài viết thành công!');
    } else {
      alert(result.message || 'Không thể xóa bài viết');
    }
  } catch (error) {
    console.error('Lỗi xóa bài viết:', error);
    alert('Có lỗi xảy ra khi kết nối máy chủ');
  }
}

window.confirmDeletePost = confirmDeletePost;

// Chỉ khởi chạy logic riêng của trang chủ khi các vùng DOM trang chủ tồn tại
if (document.getElementById('postContainer') || document.getElementById('composerAvatar')) {
  initModals();
  initNavbar();
  initPostForm();
  initProjectForm();
  loadPosts();

  ensureLoggedIn().then((u) => {
    const a = document.getElementById('composerAvatar');
    if (u && a) {
      renderSafeAvatarElement(a, u.avatar, u.hoTen || u.HovaTen || u.userName);
    }
  }).catch((error) => console.error('Lỗi kiểm tra đăng nhập:', error));

  window.closeModal = closeModal;
}
