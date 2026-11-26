// Thanh điều hướng dùng chung cho các trang: menu thu gọn, "Đăng xuất", "Tài khoản", chuông thông báo

import { logout, getNotifications, markNotificationRead, markAllNotificationsRead, getCurrentUser } from './api.js';
import { initMenu, escapeHtml } from './ui.js';

async function handleLogout() {
  try {
    await logout();
  } catch (error) {
    console.error('Lỗi khi đăng xuất:', error);
  }
  window.location.href = '/login_signup.html';
}

function viewAccount() {
  window.location.href = '/account.html';
}

// Chuông thông báo (chèn vào navbar, dùng chung mọi trang)
function injectNotificationBell() {
  if (document.getElementById('notiBell')) return;
  const inner = document.querySelector('.navbar-inner');
  const bsNav = document.querySelector('.navbar-nav');
  if (!inner && !bsNav) return;

  const bell = document.createElement('button');
  bell.type = 'button';
  bell.id = 'notiBell';
  bell.className = 'btn btn-outline';
  bell.title = 'Thông báo';
  bell.innerHTML = `<svg width="20" height="20" viewBox="0 0 24 24" fill="none" stroke="currentColor" stroke-width="2" stroke-linecap="round" stroke-linejoin="round"><path d="M18 8A6 6 0 0 0 6 8c0 7-3 9-3 9h18s-3-2-3-9"></path><path d="M13.73 21a2 2 0 0 1-3.46 0"></path></svg><span id="notiCount" style="display:none;"></span>`;
  bell.onclick = openNotifications;

  if (inner) {
    inner.appendChild(bell);
  } else {
    const li = document.createElement('li');
    li.className = 'nav-item d-flex align-items-center ms-2';
    li.appendChild(bell);
    bsNav.appendChild(li);
  }

  refreshUnread();
  setInterval(refreshUnread, 30000);
}

async function refreshUnread() {
  try {
    const data = await getNotifications();
    const badge = document.getElementById('notiCount');
    if (badge) {
      badge.textContent = data.unread || 0;
      badge.style.display = data.unread > 0 ? 'inline-block' : 'none';
    }
  } catch { /* chưa đăng nhập hoặc lỗi mạng */ }
}

async function openNotifications() {
  document.getElementById('notiModal')?.remove();
  const modal = document.createElement('div');
  modal.className = 'modal';
  modal.id = 'notiModal';
  modal.innerHTML = `
    <div class="modal-dialog modal-content">
      <div class="modal-header">
        <h5 class="modal-title">Thông báo</h5>
        <button type="button" class="modal-close" onclick="this.closest('.modal').remove()">&times;</button>
      </div>
      <div class="modal-body" id="notiList" style="max-height:360px;overflow:auto;">Đang tải...</div>
      <div class="modal-footer">
        <button type="button" class="btn btn-sm btn-secondary" onclick="markAllNoti()">Đánh dấu tất cả đã đọc</button>
      </div>
    </div>
  `;
  document.body.appendChild(modal);
  loadNotifications();
}

async function loadNotifications() {
  const box = document.getElementById('notiList');
  try {
    const data = await getNotifications();
    box.innerHTML = data.notifications && data.notifications.length
      ? data.notifications.map((n) => `
        <div style="padding:8px;border-bottom:1px solid #eee;${n.daDoc ? '' : 'background:#f0f7ff;'}">
          <div>${escapeHtml(n.noiDung)}</div>
          <small class="text-muted">${n.createdAt ? String(n.createdAt).slice(0, 16) : ''}</small>
          ${!n.daDoc ? `<button class="btn btn-xs btn-outline" onclick="markNotiRead(${n.idThongBao})">Đã đọc</button>` : ''}
        </div>`).join('')
      : '<i>Chưa có thông báo nào.</i>';
  } catch (e) {
    box.innerHTML = '<i>Không tải được thông báo.</i>';
  }
}

window.markNotiRead = async function (id) {
  try {
    await markNotificationRead(id);
    openNotifications();
    refreshUnread();
  } catch { /* bỏ qua */ }
};
window.markAllNoti = async function () {
  try {
    await markAllNotificationsRead();
    openNotifications();
    refreshUnread();
  } catch { /* bỏ qua */ }
};

// Hiện link "Quản trị" cho admin
async function injectAdminLink() {
  try {
    const user = await getCurrentUser();
    if (!user?.isAdmin) return;
    if (document.getElementById('adminLink')) return;
    const inner = document.querySelector('.navbar-inner');
    const bsNav = document.querySelector('.navbar-nav');
    if (!inner && !bsNav) return;
    const link = document.createElement('a');
    link.id = 'adminLink';
    link.className = 'btn btn-outline';
    link.href = '/admin.html';
    link.textContent = '⚙️ Quản trị';
    if (inner) {
      inner.appendChild(link);
    } else {
      const li = document.createElement('li');
      li.className = 'nav-item d-flex align-items-center ms-2';
      li.appendChild(link);
      bsNav.appendChild(li);
    }
  } catch { /* chưa đăng nhập */ }
}

export function initNavbar() {
  initMenu();

  const actions = { btnLogout: handleLogout, btnAccount: viewAccount };

  Object.entries(actions).forEach(([id, action]) => {
    document.getElementById(id)?.addEventListener('click', async (e) => {
      e.preventDefault();
      await action();
    });
  });

  injectNotificationBell();
  injectAdminLink();
}