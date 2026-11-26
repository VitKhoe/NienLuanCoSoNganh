// Hàm giao diện dùng chung: escape HTML, định dạng ngày, modal, menu

// ---------- Tiện ích ----------
import * as bootstrap from './bootstrap.bundle.min.js'
// Ngăn lỗ hổng XSS khi chèn chuỗi người dùng nhập vào HTML
export function escapeHtml(text) {
  if (!text) return '';
  return String(text)
    .replace(/&/g, '&amp;')
    .replace(/</g, '&lt;')
    .replace(/>/g, '&gt;')
    .replace(/"/g, '&quot;')
    .replace(/'/g, '&#039;');
}

// VD: 14:30 12/10/2026
export function formatDateTime(value) {
  return new Date(value).toLocaleString('vi-VN', {
    dateStyle: 'short',
    timeStyle: 'short'
  });
}

export function formatDate(value) {
  return new Date(value).toLocaleDateString('vi-VN');
}

// ---------- Thông báo trong trang ----------

// Hiện thông báo vào một thẻ (type: 'error' hoặc 'success'); text rỗng thì ẩn đi
export function showMessage(element, text, type = 'error') {
  if (!element) return;
  element.textContent = text;
  element.className = `message message-${type}`;
  element.hidden = !text;
}

// ---------- Modal ----------

export function openModal(id) {
  const modal = document.getElementById(id);
  if (!modal) return;
  if (typeof bootstrap !== 'undefined' && bootstrap.Modal) {
    const bsModal = bootstrap.Modal.getInstance(modal);
    if (bsModal) {
      bsModal.show();
      return;
    }
    new bootstrap.Modal(modal).show();
    return;
  }

  modal.hidden = false;
  modal.classList.add('is-open', 'show');
  modal.setAttribute('aria-hidden', 'false');
}

export function closeModal(id) {
  const modal = document.getElementById(id);
  if (!modal) return;

  // Nếu là Bootstrap 5 Modal, dùng API của Bootstrap để đóng
  if (typeof bootstrap !== 'undefined' && bootstrap.Modal) {
    const bsModal = bootstrap.Modal.getInstance(modal);
    if (bsModal) {
      bsModal.hide();
    }
  }

  // Fallback: custom modal
  modal.hidden = true;
  modal.classList.remove('is-open', 'show');
  document.querySelectorAll('.modal-backdrop').forEach((b) => b.remove());
  modal.setAttribute('aria-hidden', 'true');

  // Hết modal nào đang mở thì cho phép cuộn trang lại
  if (!document.querySelector('.modal.is-open')) {
    document.body.classList.remove('modal-open');
  }
}

// Gắn sự kiện cho mọi modal trong trang:
//   data-modal-open="idModal"  -> nút mở modal
//   data-modal-close           -> nút đóng modal chứa nó
export function initModals() {
  document.addEventListener('click', (e) => {
    const opener = e.target.closest('[data-modal-open]');
    if (opener) {
      openModal(opener.dataset.modalOpen);
      return;
    }

    const closer = e.target.closest('[data-modal-close]');
    if (closer) {
      closeModal(closer.closest('.modal').id);
      return;
    }
    // Bấm ra vùng nền tối bên ngoài hộp thoại thì đóng
    const bsDismiss = e.target.closest('[data-bs-dismiss]');
    if (bsDismiss) {
      const m = bsDismiss.closest('.modal');
      if (m) { closeModal(m.id); return; }
    }
    if (e.target.classList.contains('modal')) {
      closeModal(e.target.id);
    }
  });

  document.addEventListener('keydown', (e) => {
    if (e.key !== 'Escape') return;
    document.querySelectorAll('.modal.is-open').forEach((modal) => closeModal(modal.id));
  });
}

// ---------- Menu trên màn hình nhỏ ----------

export function initMenu() {
  const toggle = document.getElementById('menuToggle');
  const menu = document.getElementById('menu');
  if (!toggle || !menu) return;

  toggle.addEventListener('click', () => {
    const isOpen = menu.classList.toggle('show');
    toggle.setAttribute('aria-expanded', String(isOpen));
  });
}
