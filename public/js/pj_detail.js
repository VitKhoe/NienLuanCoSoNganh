/**
 * Không gian Quản lý Dự án chuyên nghiệp (My Projects - /pj_detail.html)
 * Giai đoạn 1 + 2: Vá lỗi luồng, tối ưu N+1, RBAC 3 vai trò, Kanban kéo-thả, Tiến độ & 5 Tab nghiệp vụ
 */

import { initNavbar } from './navbar.js';
import './main.js';
import {
  ensureLoggedIn,
  getProjectDetail,
  fetchMyProjects,
  closeProjectApi,
  removeMember,
  createProjectNon_TT,
  fetchProjectDocuments,
  addProjectDocument,
  deleteProjectDocument,
  getProjectFiles,
  uploadProjectFile,
  deleteProjectFile,
  fetchProjectActivityLog,
  getApplications,
  reviewApplication,
  suggestCandidates,
  updateRecruitment,
  deleteRecruitment,
  updateTask,
  updateTaskStatus,
  deleteTask,
  assignTask,
  getTaskComments,
  addTaskComment,
  getTaskFiles,
  uploadTaskFile,
  createTaskReminder
} from './api.js';
import { createRecruitment } from './recruitments.js';

// ==========================================
// TRẠNG THÁI ỨNG DỤNG
// ==========================================
let currentUserId = localStorage.getItem('currentUserId') ? Number(localStorage.getItem('currentUserId')) : null;
let currentProject = null;
let projectsListCache = [];
let currentTasks = [];
let membersPerformanceMap = new Map();

// Trạng thái giao diện không gian làm việc
let activeTab = 'tasks';       // 'tasks' | 'members' | 'docs' | 'recruitments' | 'activity'
let taskViewMode = 'kanban';   // 'kanban' | 'list'
let taskFilterKeyword = '';
let taskFilterPriority = 'all';
let taskFilterMember = 'all';
let taskFilterOnlyMine = false;
let taskFilterOverdue = false;
let draggedTaskId = null;

// ==========================================
// TIỆN ÍCH CHUNG & TOAST THÔNG BÁO
// ==========================================
function escapeHtml(str) {
  return String(str ?? '')
    .replace(/&/g, '&amp;')
    .replace(/</g, '&lt;')
    .replace(/>/g, '&gt;')
    .replace(/"/g, '&quot;')
    .replace(/'/g, '&#39;');
}

function renderClickableAvatarHtml(avatar, name, uid) {
  const initial = (name || '?').trim().charAt(0).toUpperCase() || '?';
  const validAvatar = avatar && /^(https?:\/\/|\/uploads\/)/i.test(String(avatar));
  if (validAvatar) {
    return `<span class="d-inline-flex align-items-center justify-content-center rounded-circle overflow-hidden bg-light border flex-shrink-0" data-profile-user-id="${escapeHtml(uid)}" style="width:30px;height:30px;cursor:pointer" title="Xem hồ sơ năng lực"><img src="${escapeHtml(avatar)}" alt="${escapeHtml(name || 'Avatar')}" style="width:100%;height:100%;object-fit:cover;"></span>`;
  }
  return `<span class="d-inline-flex align-items-center justify-content-center rounded-circle bg-primary-subtle text-primary fw-semibold flex-shrink-0" data-profile-user-id="${escapeHtml(uid)}" style="width:30px;height:30px;font-size:12.5px;cursor:pointer" title="Xem hồ sơ năng lực">${escapeHtml(initial)}</span>`;
}

function formatDateVN(isoStr) {
  if (!isoStr) return '--/--/----';
  const d = new Date(isoStr);
  return Number.isNaN(d.getTime()) ? String(isoStr).slice(0, 10) : d.toLocaleDateString('vi-VN');
}

function formatDateTimeVN(isoStr) {
  if (!isoStr) return '';
  const d = new Date(isoStr);
  if (Number.isNaN(d.getTime())) return String(isoStr).slice(0, 16);
  return d.toLocaleString('vi-VN', {
    day: '2-digit',
    month: '2-digit',
    year: 'numeric',
    hour: '2-digit',
    minute: '2-digit'
  });
}

function isTaskOverdue(task) {
  if (!task?.deadLine || task.trangThai === 'Done') return false;
  const dl = new Date(task.deadLine);
  return !Number.isNaN(dl.getTime()) && dl.getTime() < Date.now();
}

function showToast(message, type = 'success') {
  const container = document.getElementById('pmToastContainer');
  if (!container) {
    if (type === 'error') alert(message);
    return;
  }
  const toast = document.createElement('div');
  toast.className = `pm-toast ${type === 'error' ? 'is-error' : 'is-success'}`;
  toast.textContent = message;
  container.appendChild(toast);
  setTimeout(() => toast.remove(), 3200);
}

function getStatusLabel(status) {
  switch (status) {
    case 'in_progress': return 'Đang thực hiện';
    case 'completed': return 'Hoàn thành';
    case 'not_started': return 'Chưa bắt đầu';
    default: return status || 'Khác';
  }
}

function getRoleLabel(role) {
  switch (role) {
    case 'quan_ly': return 'Quản lý';
    case 'nhan_vien': return 'Nhân viên';
    case 'khach': return 'Khách (Chỉ xem)';
    default: return role || 'Thành viên';
  }
}

function getPriorityMeta(uuTien) {
  switch (uuTien) {
    case 'Gap': return { label: 'Gấp', cls: 'pm-priority-Gap' };
    case 'Cao': return { label: 'Cao', cls: 'pm-priority-Cao' };
    default: return { label: 'Thấp', cls: 'pm-priority-Thap' };
  }
}

function getMyProjectPermissions(project) {
  const uid = Number(currentUserId || localStorage.getItem('currentUserId'));
  const isOwner = Boolean(project && Number(project.idUserTao) === Number(uid));
  console.log({ uid, idUserTao: project?.idUserTao, trangThai: project?.trangThai, isOwner });
  const memberObj = (project?.thanhVien || []).find((m) => Number(m.idUser) === uid);
  const myRole = isOwner ? 'quan_ly' : (memberObj?.vaiTro || null);
  const isCompleted = project?.trangThai === 'completed';
  const canManage = isOwner || myRole === 'quan_ly';
  const canReview = canManage || myRole === 'nhan_vien';
  const canEditWork = !isCompleted && canReview;
  const isGuest = myRole === 'khach';
  return { uid, isOwner, myRole, canManage, canEditWork, canReview, isGuest };
}

// ==========================================
// 1. KHỞI ĐỘNG TRANG
// ==========================================
document.addEventListener('DOMContentLoaded', async () => {
  initNavbar();
  const me = await ensureLoggedIn().catch((error) => {
    console.error('Lỗi kiểm tra đăng nhập:', error);
    return null;
  });
  if (me?.idUser) {
    currentUserId = Number(me.idUser);
    localStorage.setItem('currentUserId', String(currentUserId));
  }

  initModalEvents();
  initFormEvents();
  initSearchEvent();
  initSidebarToggle();
  initPanelDelegation();
  initUserSearchAutocomplete();

  await loadProjects();
  const initialProjectId = Number(new URLSearchParams(window.location.search).get('id') || 0);
  if (initialProjectId > 0) {
    await window.selectProject(initialProjectId);
  }
});

// ==========================================
// 2. QUẢN LÝ MODAL
// ==========================================
function openModal(id) {
  const modal = document.getElementById(id);
  if (modal) modal.removeAttribute('hidden');
}

function closeModal(id) {
  const modal = document.getElementById(id);
  if (modal) modal.setAttribute('hidden', '');
}
window.closeModal = closeModal;

function initModalEvents() {
  document.querySelectorAll('[data-modal-open]').forEach((btn) => {
    btn.addEventListener('click', () => {
      const modalId = btn.getAttribute('data-modal-open');
      if (modalId === 'createProjectModal') {
        const form = document.getElementById('formCreateProject');
        if (form) form.reset();
        const editIdEl = document.getElementById('editProjectId');
        if (editIdEl) editIdEl.value = '';
        const titleEl = document.getElementById('modalProjectTitle');
        if (titleEl) titleEl.innerText = 'Tạo dự án mới';
      }
      openModal(modalId);
    });
  });

  document.querySelectorAll('[data-modal-close]').forEach((btn) => {
    btn.addEventListener('click', () => {
      closeModal(btn.getAttribute('data-modal-close'));
    });
  });

  window.addEventListener('click', (e) => {
    if (e.target.classList.contains('modal')) {
      e.target.setAttribute('hidden', '');
    }
  });

  const suggestModalEl = document.getElementById('suggestCandidatesModal');
  if (suggestModalEl) {
    suggestModalEl.addEventListener('click', (e) => {
      if (e.target === suggestModalEl && window.bootstrap?.Modal) {
        e.stopPropagation();
      }
    });
    suggestModalEl.addEventListener('hidden.bs.modal', () => {
      suggestModalEl.setAttribute('hidden', '');
    });
  }
}

function initSidebarToggle() {
  document.querySelector('.sidebar-toggle')?.addEventListener('click', () => {
    const sidebar = document.querySelector('.project-sidebar');
    const openBtn = document.getElementById('sidebarToggleOpen');
    if (sidebar) sidebar.hidden = true;
    if (openBtn) openBtn.hidden = false;
  });

  document.getElementById('sidebarToggleOpen')?.addEventListener('click', () => {
    const sidebar = document.querySelector('.project-sidebar');
    const openBtn = document.getElementById('sidebarToggleOpen');
    if (sidebar) sidebar.hidden = false;
    if (openBtn) openBtn.hidden = true;
  });
}

// Event delegation duy nhất trên #projectDetailPanel (không bị cộng dồn listener)
function initPanelDelegation() {
  const panel = document.getElementById('projectDetailPanel');
  if (!panel) return;
  panel.addEventListener('click', (e) => {
    if (e.target.closest('#btnOpenRecruitmentModal')) {
      if (!currentProject) return showToast('Chưa chọn dự án!', 'error');
      openModal('recruitmentModal');
    }
  });
}

// ==========================================
// 3. DANH SÁCH DỰ ÁN CỦA TÔI & TÌM KIẾM (1 QUERY, KHÔNG CÒN N+1)
// ==========================================
async function loadProjects() {
  const projectListEl = document.getElementById('projectList');
  if (!projectListEl) return;

  try {
    projectsListCache = await fetchMyProjects();
    applySidebarProjectSearch();
  } catch (err) {
    console.error(err);
    projectListEl.innerHTML = `<li class="error-text">Lỗi khi tải dự án.</li>`;
  }
}

function applySidebarProjectSearch() {
  const searchInput = document.getElementById('searchProjectInput');
  const keyword = (searchInput?.value || '').toLowerCase().trim();
  const filtered = keyword
    ? projectsListCache.filter(
        (p) =>
          (p.tenDuAn || '').toLowerCase().includes(keyword) ||
          (p.moTa || '').toLowerCase().includes(keyword)
      )
    : projectsListCache;

  renderProjectList(filtered, Boolean(keyword));
}

function renderProjectList(list, isSearching = false) {
  const projectListEl = document.getElementById('projectList');
  if (!projectListEl) return;

  if (!list || list.length === 0) {
    projectListEl.innerHTML = `<li class="empty-text">${
      isSearching ? 'Không tìm thấy dự án phù hợp.' : 'Chưa có dự án nào.'
    }</li>`;
    return;
  }

  const statusLabels = {
    not_started: 'Chưa bắt đầu',
    in_progress: 'Đang làm',
    completed: 'Hoàn thành'
  };

  projectListEl.innerHTML = list
    .map((p) => {
      const tong = Number(p.tongTask || 0);
      const xong = Number(p.taskHoanThanh || 0);
      const pct = tong > 0 ? Math.round((xong / tong) * 100) : (p.trangThai === 'completed' ? 100 : 0);
      const isActive = currentProject && Number(currentProject.idDuAn) === Number(p.idDuAn);
      return `
        <li class="project-item ${isActive ? 'is-active' : ''}" data-id="${p.idDuAn}" onclick="selectProject(${p.idDuAn})">
          <div class="project-item-header">
            <span class="project-title bold-title">${escapeHtml(p.tenDuAn)}</span>
            <span class="aline-r badge badge-${escapeHtml(p.trangThai)}">
              ${statusLabels[p.trangThai] || escapeHtml(p.trangThai)}
            </span>
          </div>
          <p class="project-desc">Tạo bởi: ${escapeHtml(p.tenNguoiTao || p.userName || '')} · ${Number(p.soThanhVien || 1)} thành viên</p>
          <p class="project-desc">${escapeHtml(p.moTa || 'Không có mô tả')}</p>
          <div class="pm-mini-progress" title="Tiến độ công việc: ${xong}/${tong} (${pct}%)">
            <span style="width:${pct}%"></span>
          </div>
        </li>
      `;
    })
    .join('');
}

function initSearchEvent() {
  const searchInput = document.getElementById('searchProjectInput');
  if (!searchInput) return;
  searchInput.addEventListener('input', () => applySidebarProjectSearch());
}

// ==========================================
// 4. CHỌN & HIỂN THỊ KHÔNG GIAN DỰ ÁN (KPI + PROGRESS + 5 TABS)
// ==========================================
window.selectProject = async function (idDuAn, keepTab = false) {
  const panel = document.getElementById('projectDetailPanel');
  if (!panel) return;

  const sameProject = currentProject && Number(currentProject.idDuAn) === Number(idDuAn);
  if (!sameProject) {
    membersPerformanceMap = new Map();
  }
  if (!sameProject && !keepTab) {
    activeTab = 'tasks';
    taskFilterKeyword = '';
    taskFilterPriority = 'all';
    taskFilterMember = 'all';
    taskFilterOnlyMine = false;
    taskFilterOverdue = false;
  }

  panel.innerHTML = `<div class="loading-state"><p>Đang tải không gian dự án...</p></div>`;

  try {
    const [projectDetail, tasksData] = await Promise.all([
      getProjectDetail(idDuAn),
      fetchTasksByProject(idDuAn),
      fetchMembersPerformance(idDuAn)
    ]);
    currentProject = projectDetail;
    currentTasks = tasksData || [];

    document.querySelectorAll('#projectList .project-item').forEach((item) => {
      item.classList.toggle('is-active', Number(item.dataset.id) === Number(idDuAn));
    });

    renderProjectDetail(currentProject, currentTasks);
  } catch (err) {
    console.error(err);
    panel.innerHTML = `<div class="empty-state"><p>Lỗi khi tải dữ liệu dự án.</p></div>`;
  }
};

window.switchPmTab = async function (tabName) {
  activeTab = tabName;
  if (currentProject) {
    renderProjectDetail(currentProject, currentTasks);
    if (tabName === 'members') {
      await fetchMembersPerformance(currentProject.idDuAn);
      if (activeTab === 'members' && currentProject) {
        const container = document.getElementById('pmTabBody');
        if (container) renderMembersTab(container);
      }
    }
  }
};

window.setTaskViewMode = function (mode) {
  taskViewMode = mode;
  renderActiveTabContent();
};

function formatRatingText(val) {
  const n = Number(val);
  if (!Number.isFinite(n)) return '0';
  return Number.isInteger(n) ? String(n) : n.toFixed(1);
}

async function fetchMembersPerformance(idDuAn) {
  try {
    const res = await fetch(`/api/projects/${encodeURIComponent(idDuAn)}/members-performance`);
    if (!res.ok) return [];
    const payload = await res.json();
    const list = Array.isArray(payload) ? payload : (Array.isArray(payload?.data) ? payload.data : []);
    const nextMap = new Map();
    list.forEach((item) => {
      if (item && item.idUser != null) {
        nextMap.set(Number(item.idUser), item);
      }
    });
    membersPerformanceMap = nextMap;
    return list;
  } catch (err) {
    console.error('Lỗi khi tải hiệu suất thành viên:', err);
    return [];
  }
}

function renderProjectDetail(p, tasks = []) {
  const panel = document.getElementById('projectDetailPanel');
  if (!panel) return;

  const perms = getMyProjectPermissions(p);
  const totalTasks = tasks.length;
  const doneTasks = tasks.filter((t) => t.trangThai === 'Done').length;
  const doingTasks = tasks.filter((t) => t.trangThai === 'Doing').length;
  const overdueTasks = tasks.filter((t) => isTaskOverdue(t)).length;
  const progressPct = totalTasks > 0 ? Math.round((doneTasks / totalTasks) * 100) : (p.trangThai === 'completed' ? 100 : 0);
  const recruitmentsCount = (p.tinTuyenDung || []).length;

  panel.innerHTML = `
    <div class="pm-header-bar">
      <div class="pm-title-wrap">
        <h3>${escapeHtml(p.tenDuAn)}</h3>
        <div class="pm-meta-badges">
          <span class="badge status-${escapeHtml(p.trangThai)}">${getStatusLabel(p.trangThai)}</span>
          <span class="pm-role-pill ${perms.isGuest ? 'is-guest' : ''}">
            Vai trò: ${getRoleLabel(perms.myRole)}
          </span>
          <span class="text-muted small">
            ${formatDateVN(p.ngayBD)} → ${formatDateVN(p.ngayKT)} · Trưởng dự án: <strong>${escapeHtml(p.tenNguoiTao || `User #${p.idUserTao}`)}</strong>
          </span>
        </div>
      </div>

      <div class="project-actions" style="display:flex;flex-wrap:wrap;gap:6px;">
        ${perms.canEditWork ? `
          <button class="btn btn-sm btn-primary" onclick="openCreateTaskModal()">+ Tạo công việc</button>
        ` : ''}
        ${perms.canManage ? `
          <button class="btn btn-sm btn-outline" onclick="openEditProjectModal()">Sửa dự án</button>
          ${p.trangThai !== 'completed' ? `
            <button class="btn btn-sm btn-success" onclick="handleCloseProject(${p.idDuAn})">Hoàn thành</button>
          ` : ''}
        ` : ''}
        ${perms.isOwner ? `
          <button class="btn btn-sm btn-danger" onclick="handleDeleteProject(${p.idDuAn})">Xóa</button>
        ` : `
          <button class="btn btn-sm btn-warning" onclick="handleLeaveProject(${p.idDuAn})">Rút khỏi dự án</button>
        `}
      </div>
    </div>

    ${p.moTa ? `<p class="text-muted mt-2 mb-0" style="font-size:14px;">${escapeHtml(p.moTa)}</p>` : ''}

    <!-- Thống kê KPI & Thanh tiến độ -->
    <div class="pm-stats-grid">
      <div class="pm-stat-card">
        <div class="pm-stat-val">${totalTasks}</div>
        <div class="pm-stat-label">Tổng công việc</div>
      </div>
      <div class="pm-stat-card">
        <div class="pm-stat-val">${doingTasks}</div>
        <div class="pm-stat-label">Đang thực hiện</div>
      </div>
      <div class="pm-stat-card">
        <div class="pm-stat-val">${doneTasks}/${totalTasks}</div>
        <div class="pm-stat-label">Đã hoàn thành</div>
      </div>
      <div class="pm-stat-card ${overdueTasks > 0 ? 'is-danger' : ''}">
        <div class="pm-stat-val">${overdueTasks}</div>
        <div class="pm-stat-label">Công việc trễ hạn</div>
      </div>
    </div>

    <div class="pm-progress-wrap">
      <div class="pm-progress-head">
        <span>Tiến độ hoàn thành dự án</span>
        <span>${progressPct}% (${doneTasks}/${totalTasks} công việc)</span>
      </div>
      <div class="pm-progress-track">
        <div class="pm-progress-fill" style="width:${progressPct}%"></div>
      </div>
    </div>

    <!-- Thanh điều hướng 5 Tab nghiệp vụ -->
    <div class="pm-tabs" role="tablist">
      <button type="button" class="pm-tab-btn ${activeTab === 'tasks' ? 'is-active' : ''}" onclick="switchPmTab('tasks')">
        Công việc (${totalTasks})
      </button>
      <button type="button" class="pm-tab-btn ${activeTab === 'members' ? 'is-active' : ''}" onclick="switchPmTab('members')">
        Thành viên (${(p.thanhVien || []).length})
      </button>
      <button type="button" class="pm-tab-btn ${activeTab === 'docs' ? 'is-active' : ''}" onclick="switchPmTab('docs')">
        Tài liệu & Tệp
      </button>
      <button type="button" class="pm-tab-btn ${activeTab === 'recruitments' ? 'is-active' : ''}" onclick="switchPmTab('recruitments')">
        Tuyển dụng (${recruitmentsCount})
      </button>
      <button type="button" class="pm-tab-btn ${activeTab === 'activity' ? 'is-active' : ''}" onclick="switchPmTab('activity')">
        Nhật ký
      </button>
    </div>

    <div id="pmTabBody" style="margin-top: 14px;"></div>
  `;

  renderActiveTabContent();
}

function renderActiveTabContent() {
  const container = document.getElementById('pmTabBody');
  if (!container || !currentProject) return;

  if (activeTab === 'tasks') {
    renderTasksTab(container);
  } else if (activeTab === 'members') {
    renderMembersTab(container);
  } else if (activeTab === 'docs') {
    renderDocsTab(container);
  } else if (activeTab === 'recruitments') {
    renderRecruitmentsTab(container);
  } else if (activeTab === 'activity') {
    renderActivityTab(container);
  }
}

// ==========================================
// TAB 1: CÔNG VIỆC (KANBAN 3 CỘT KÉO-THẢ + LIST + BỘ LỌC)
// ==========================================
function getFilteredTasks() {
  const uid = Number(currentUserId || localStorage.getItem('currentUserId'));
  return currentTasks.filter((t) => {
    if (taskFilterKeyword) {
      const kw = taskFilterKeyword.toLowerCase();
      const matchName = (t.tenTask || '').toLowerCase().includes(kw);
      const matchDesc = (t.moTa || '').toLowerCase().includes(kw);
      if (!matchName && !matchDesc) return false;
    }
    if (taskFilterPriority !== 'all' && (t.uuTien || 'Thap') !== taskFilterPriority) {
      return false;
    }
    if (taskFilterMember !== 'all') {
      const targetUid = Number(taskFilterMember);
      const assigned = (t.assignedUsers || []).some((u) => Number(typeof u === 'object' ? u.idUser : u) === targetUid);
      if (!assigned) return false;
    }
    if (taskFilterOnlyMine) {
      const assigned = (t.assignedUsers || []).some((u) => Number(u.idUser ?? u) === uid);
      if (!assigned) return false;
    }
    if (taskFilterOverdue && !isTaskOverdue(t)) {
      return false;
    }
    return true;
  });
}

function renderTaskCardHtml(t, perms) {
  const prio = getPriorityMeta(t.uuTien);
  const overdue = isTaskOverdue(t);
  const assignedList = t.assignedUsers || [];

  return `
    <div class="pm-task-card ${overdue ? 'is-overdue' : ''}"
         ${perms.canEditWork ? `draggable="true" ondragstart="onTaskDragStart(event, ${t.idTask})"` : ''}
         data-task-id="${t.idTask}">
      <div style="display:flex;justify-content:space-between;align-items:flex-start;gap:6px;">
        <strong style="font-size:14px;line-height:1.35;cursor:pointer;" onclick="openTaskDetailModal(${t.idTask})">
          ${escapeHtml(t.tenTask)}
        </strong>
        <span class="pm-priority-badge ${prio.cls}">${prio.label}</span>
      </div>

      ${t.moTa ? `<div class="text-muted small mt-1" style="display:-webkit-box;-webkit-line-clamp:2;-webkit-box-orient:vertical;overflow:hidden;">${escapeHtml(t.moTa)}</div>` : ''}

      <div style="display:flex;flex-wrap:wrap;gap:4px;margin-top:8px;">
        ${assignedList.length > 0
          ? assignedList.map((u) => `<span style="background:#eef2ff;color:#3730a3;padding:1px 6px;border-radius:4px;font-size:11.5px;">${escapeHtml(u.tenNguoiDung || `User #${u.idUser}`)}</span>`).join('')
          : '<span style="color:#94a3b8;font-size:11.5px;font-style:italic;">Chưa phân công</span>'
        }
      </div>

      <div style="display:flex;flex-wrap:wrap;justify-content:space-between;align-items:center;gap:6px;margin-top:9px;padding-top:7px;border-top:1px solid #f1f5f9;font-size:12px;color:#64748b;">
        <div style="display:flex;align-items:center;gap:8px;flex-wrap:wrap;">
          ${t.deadLine ? `<span>Hạn: ${formatDateVN(t.deadLine)}</span>` : ''}
          ${overdue ? `<span class="pm-overdue-tag">Quá hạn</span>` : ''}
          ${t.soBinhLuan ? `<span>${t.soBinhLuan} bình luận</span>` : ''}
          ${t.soTep ? `<span>${t.soTep} tệp</span>` : ''}
        </div>

        <div style="display:flex;align-items:center;gap:4px;">
          ${perms.canEditWork ? `
            <select aria-label="Đổi trạng thái nhanh"
                    style="font-size:11.5px;padding:2px 4px;border:1px solid #cbd5e1;border-radius:4px;background:#fff;"
                    onchange="quickChangeTaskStatus(${t.idTask}, this.value)">
              <option value="Todo" ${t.trangThai === 'Todo' ? 'selected' : ''}>Todo</option>
              <option value="Doing" ${t.trangThai === 'Doing' ? 'selected' : ''}>Doing</option>
              <option value="Done" ${t.trangThai === 'Done' ? 'selected' : ''}>Done</option>
            </select>
          ` : `<span class="badge bg-light text-dark border">${escapeHtml(t.trangThai || 'Todo')}</span>`}
          <button type="button" class="btn btn-xs btn-outline" onclick="openTaskDetailModal(${t.idTask})">Chi tiết</button>
        </div>
      </div>
    </div>
  `;
}

function renderTasksTab(container) {
  const perms = getMyProjectPermissions(currentProject);
  const filtered = getFilteredTasks();

  const cols = [
    { key: 'Todo', title: 'Cần làm (Todo)' },
    { key: 'Doing', title: 'Đang thực hiện (Doing)' },
    { key: 'Done', title: 'Hoàn thành (Done)' }
  ];

  const boardHtml = taskViewMode === 'kanban'
    ? `
      <div class="pm-kanban">
        ${cols.map((col) => {
          const items = filtered.filter((t) => (t.trangThai || 'Todo') === col.key);
          return `
            <div class="pm-kanban-col"
                 data-status="${col.key}"
                 ${perms.canEditWork ? `
                 ondragover="onKanbanDragOver(event)"
                 ondragleave="onKanbanDragLeave(event)"
                 ondrop="onKanbanDrop(event, '${col.key}')"
                 ` : ''}>
              <div class="pm-kanban-col-head">
                <span>${col.title}</span>
                <span class="pm-kanban-count">${items.length}</span>
              </div>
              <div class="pm-kanban-cards">
                ${items.length > 0
                  ? items.map((t) => renderTaskCardHtml(t, perms)).join('')
                  : `<div class="text-muted small text-center py-4 fst-italic">Kéo thả hoặc tạo công việc vào đây</div>`
                }
              </div>
            </div>
          `;
        }).join('')}
      </div>
    `
    : (
      filtered.length === 0
        ? `<p class="text-muted fst-italic p-3 bg-light rounded">Không có công việc nào khớp bộ lọc.</p>`
        : `<div class="task-list-items" style="display:flex;flex-direction:column;gap:8px;">
             ${filtered.map((t) => renderTaskCardHtml(t, perms)).join('')}
           </div>`
    );

  container.innerHTML = `
    <div class="pm-toolbar">
      <div class="pm-filters">
        <input type="text" id="pmTaskSearch" class="form-control form-control-sm"
               style="width:190px;" placeholder="Lọc tên công việc..."
               value="${escapeHtml(taskFilterKeyword)}">
        <select id="pmTaskPriority" class="form-select form-select-sm" style="width:auto;">
          <option value="all" ${taskFilterPriority === 'all' ? 'selected' : ''}>Mọi độ ưu tiên</option>
          <option value="Gap" ${taskFilterPriority === 'Gap' ? 'selected' : ''}>Gấp</option>
          <option value="Cao" ${taskFilterPriority === 'Cao' ? 'selected' : ''}>Cao</option>
          <option value="Thap" ${taskFilterPriority === 'Thap' ? 'selected' : ''}>Thấp</option>
        </select>
        <select id="pmTaskMember" class="form-select form-select-sm" style="width:auto;">
          <option value="all" ${taskFilterMember === 'all' ? 'selected' : ''}>Mọi thành viên</option>
          ${(currentProject?.thanhVien || []).map((m) => `
            <option value="${m.idUser}" ${String(taskFilterMember) === String(m.idUser) ? 'selected' : ''}>
              ${escapeHtml(m.tenThanhVien || `User #${m.idUser}`)}
            </option>
          `).join('')}
        </select>
        <label class="btn btn-sm ${taskFilterOnlyMine ? 'btn-primary' : 'btn-outline-secondary'}" style="margin:0;cursor:pointer;">
          <input type="checkbox" id="pmFilterMine" hidden ${taskFilterOnlyMine ? 'checked' : ''}> Việc của tôi
        </label>
        <label class="btn btn-sm ${taskFilterOverdue ? 'btn-danger' : 'btn-outline-secondary'}" style="margin:0;cursor:pointer;">
          <input type="checkbox" id="pmFilterOverdue" hidden ${taskFilterOverdue ? 'checked' : ''}> Quá hạn
        </label>
      </div>

      <div class="pm-view-switch">
        <button type="button" class="${taskViewMode === 'kanban' ? 'is-active' : ''}" onclick="setTaskViewMode('kanban')">Kanban</button>
        <button type="button" class="${taskViewMode === 'list' ? 'is-active' : ''}" onclick="setTaskViewMode('list')">Danh sách</button>
      </div>
    </div>

    ${boardHtml}
  `;

  document.getElementById('pmTaskSearch')?.addEventListener('input', (e) => {
    const pos = e.target.selectionStart;
    taskFilterKeyword = e.target.value;
    renderTasksTab(container);
    const input = document.getElementById('pmTaskSearch');
    if (input) {
      input.focus();
      input.setSelectionRange(pos, pos);
    }
  });
  document.getElementById('pmTaskPriority')?.addEventListener('change', (e) => {
    taskFilterPriority = e.target.value;
    renderTasksTab(container);
  });
  document.getElementById('pmTaskMember')?.addEventListener('change', (e) => {
    taskFilterMember = e.target.value;
    renderTasksTab(container);
  });
  document.getElementById('pmFilterMine')?.addEventListener('change', (e) => {
    taskFilterOnlyMine = e.target.checked;
    renderTasksTab(container);
  });
  document.getElementById('pmFilterOverdue')?.addEventListener('change', (e) => {
    taskFilterOverdue = e.target.checked;
    renderTasksTab(container);
  });
}

// Kéo-thả Kanban & đổi nhanh trạng thái
window.onTaskDragStart = function (event, idTask) {
  if (!getMyProjectPermissions(currentProject).canEditWork) {
    event.preventDefault();
    return;
  }
  draggedTaskId = Number(idTask);
  event.dataTransfer.effectAllowed = 'move';
  event.dataTransfer.setData('text/plain', String(idTask));
};

window.onKanbanDragOver = function (event) {
  if (!getMyProjectPermissions(currentProject).canEditWork) return;
  event.preventDefault();
  event.currentTarget.classList.add('is-drag-over');
};

window.onKanbanDragLeave = function (event) {
  event.currentTarget.classList.remove('is-drag-over');
};

window.onKanbanDrop = async function (event, newStatus) {
  event.preventDefault();
  event.currentTarget.classList.remove('is-drag-over');
  if (!getMyProjectPermissions(currentProject).canEditWork) return;
  const idTask = Number(event.dataTransfer.getData('text/plain') || draggedTaskId);
  draggedTaskId = null;
  if (!idTask) return;
  await window.quickChangeTaskStatus(idTask, newStatus);
};

window.quickChangeTaskStatus = async function (idTask, newStatus) {
  if (!getMyProjectPermissions(currentProject).canEditWork) return;
  const task = currentTasks.find((t) => Number(t.idTask) === Number(idTask));
  if (!task || task.trangThai === newStatus) return;

  const oldStatus = task.trangThai;
  task.trangThai = newStatus;
  renderProjectDetail(currentProject, currentTasks);

  try {
    await updateTaskStatus(idTask, newStatus);
    showToast(`Đã chuyển "${task.tenTask}" sang ${newStatus}`);
    loadProjects(); // cập nhật thanh tiến độ nhỏ ở cột trái
  } catch (err) {
    task.trangThai = oldStatus;
    renderProjectDetail(currentProject, currentTasks);
    showToast(err.message || 'Không thể đổi trạng thái công việc', 'error');
  }
};

// ==========================================
// TAB 2: THÀNH VIÊN & PHÂN QUYỀN RBAC + HỒ SƠ NĂNG LỰC
// ==========================================
function renderMembersTab(container) {
  const p = currentProject;
  const perms = getMyProjectPermissions(p);
  const isCompleted = p.trangThai === 'completed';
  const sortedMembers = [...(p.thanhVien || [])].sort((a, b) => {
    const scoreA = Number(membersPerformanceMap.get(Number(a.idUser))?.contributionScore ?? -1);
    const scoreB = Number(membersPerformanceMap.get(Number(b.idUser))?.contributionScore ?? -1);
    return scoreB - scoreA;
  });

  container.innerHTML = `
    <div class="section-header" style="display:flex;justify-content:space-between;align-items:center;margin-bottom:12px;">
      <div>
        <h5 class="mb-0">Đội ngũ dự án (${escapeHtml(sortedMembers.length)} thành viên)</h5>
        ${!isCompleted ? `<small class="text-muted">Chuyển dự án sang trạng thái <b>Hoàn thành</b> để mở đánh giá thành viên cuối dự án.</small>` : ''}
      </div>
      ${perms.canManage ? `<button class="btn btn-sm btn-primary" onclick="openAddMemberModal()">+ Thêm / Phân quyền</button>` : ''}
    </div>

    <ul class="member-list-items">
      ${sortedMembers.map((m) => {
        const uid = Number(m.idUser);
        const perf = membersPerformanceMap.get(uid);
        const isProjectCreator = Boolean(perf?.isOwner) || uid === Number(p.idUserTao);
        const isMe = uid === perms.uid;
        const memberTasks = (currentTasks || []).filter((t) =>
          (t.assignedUsers || []).some((u) => Number(typeof u === 'object' ? u.idUser : u) === uid)
        );
        const totalTasks = Number(perf?.totalTasks ?? memberTasks.length);
        const doneTasks = Number(perf?.doneTasks ?? memberTasks.filter((t) => t.trangThai === 'Done').length);
        const overdueTasks = Number(perf?.overdueTasks ?? memberTasks.filter((t) => isTaskOverdue(t)).length);
        const completionRate = Number(perf?.completionRate ?? (totalTasks > 0 ? Math.round((doneTasks / totalTasks) * 100) : 0));
        const contributionScore = Number(perf?.contributionScore ?? 0);
        const reviewCount = Number(perf?.reviewCount ?? 0);
        const avgRating = perf?.avgRating != null ? Number(perf.avgRating) : null;
        const skills = Array.isArray(perf?.skills)
          ? perf.skills
          : (m.kyNang || m.kyNangRaw || []).filter(Boolean);
        const topSkills = skills.slice(0, 3);
        const displayName = m.tenThanhVien || perf?.tenThanhVien || perf?.userName || `User #${uid}`;
        const memberAvatar = m.avatar || perf?.avatar || '';

        return `
          <li class="member-item-row">
            <div class="member-info">
              <div style="display:flex;align-items:center;gap:8px;flex-wrap:wrap;">
                ${renderClickableAvatarHtml(memberAvatar, displayName, uid)}
                <strong data-profile-user-id="${escapeHtml(uid)}" style="cursor:pointer" title="Xem hồ sơ năng lực">${escapeHtml(displayName)}</strong>
                <span class="role-badge">${escapeHtml(isProjectCreator ? 'Trưởng dự án' : getRoleLabel(m.vaiTro))}</span>
                ${m.diemDanhGia ? `<span class="rating-badge" title="${escapeHtml(m.nhanXetDanhGia || '')}">Điểm dự án: ${escapeHtml(m.diemDanhGia)}/5</span>` : ''}
              </div>

              <div class="mt-1" style="display:flex;align-items:center;gap:6px;flex-wrap:wrap;">
                ${topSkills.length > 0
                  ? topSkills.map((sk) => `
                      <span class="badge bg-light text-dark border fw-normal" style="font-size:11.5px;">
                        ${escapeHtml(sk.tenKyNang)}${sk.daXacThuc ? ' <span class="text-success fw-bold" title="Đã xác thực">✓</span>' : ''}
                      </span>
                    `).join('')
                  : '<small class="text-muted fst-italic">Chưa kê khai kỹ năng</small>'
                }
                <span class="badge bg-light text-dark border fw-normal" style="font-size:11.5px;">
                  ${escapeHtml(doneTasks)}/${escapeHtml(totalTasks)} · ${escapeHtml(completionRate)}%
                </span>
                <span class="badge border fw-semibold" style="font-size:11.5px;background:#eef2ff;color:#3730a3;">
                  ${escapeHtml(contributionScore)} đ
                </span>
                ${overdueTasks > 0 ? `
                  <span class="badge bg-danger text-white" style="font-size:11.5px;">
                    ${escapeHtml(overdueTasks)} task quá hạn
                  </span>
                ` : ''}
                ${reviewCount > 0 && avgRating != null ? `
                  <span class="badge bg-warning text-dark" style="font-size:11.5px;">
                    ${escapeHtml(formatRatingText(avgRating))} ★ (${escapeHtml(reviewCount)})
                  </span>
                ` : ''}
                <button type="button" class="btn btn-xs btn-outline-primary" style="font-size:11.5px;padding:1px 8px;"
                        onclick="openMemberPerformanceModal(${escapeHtml(uid)})">
                  Xem năng lực
                </button>
              </div>
            </div>

            <div class="member-actions-btns" style="display:flex;align-items:center;gap:6px;flex-wrap:wrap;">
              ${perms.canManage && !isProjectCreator ? `
                <select class="form-select form-select-sm" style="width:auto;font-size:12px;"
                        onchange="quickChangeMemberRole(${escapeHtml(uid)}, this.value)">
                  <option value="quan_ly" ${m.vaiTro === 'quan_ly' ? 'selected' : ''}>Quản lý</option>
                  <option value="nhan_vien" ${m.vaiTro === 'nhan_vien' ? 'selected' : ''}>Nhân viên</option>
                  <option value="khach" ${m.vaiTro === 'khach' ? 'selected' : ''}>Khách (Chỉ xem)</option>
                </select>
              ` : ''}

              ${perms.canReview && isCompleted && !isMe ? `
                <button class="btn btn-xs btn-outline" data-name="${escapeHtml(m.tenThanhVien || '')}"
                        onclick="openReviewModal(${escapeHtml(uid)}, this.dataset.name)">Đánh giá</button>
              ` : ''}

              ${perms.canManage && !isProjectCreator && !isMe ? `
                <button class="btn btn-xs btn-danger" onclick="handleRemoveMember(${escapeHtml(uid)}, ${escapeHtml(p.idDuAn)})">Xóa</button>
              ` : ''}
            </div>
          </li>
        `;
      }).join('')}
    </ul>
  `;
}

function ensureMemberPerformanceModal() {
  let modalEl = document.getElementById('memberPerformanceModal');
  if (modalEl) return modalEl;

  modalEl = document.createElement('div');
  modalEl.className = 'modal fade';
  modalEl.id = 'memberPerformanceModal';
  modalEl.tabIndex = -1;
  modalEl.setAttribute('aria-labelledby', 'memberPerformanceModalLabel');
  modalEl.setAttribute('aria-hidden', 'true');
  modalEl.setAttribute('hidden', '');
  modalEl.innerHTML = `
    <div class="modal-dialog modal-lg modal-dialog-scrollable">
      <div class="modal-content">
        <div class="modal-header">
          <h5 class="modal-title" id="memberPerformanceModalLabel">Hồ sơ năng lực thành viên</h5>
          <button type="button" class="btn-close" data-bs-dismiss="modal" aria-label="Đóng" onclick="closeMemberPerformanceModal()"></button>
        </div>
        <div class="modal-body" id="memberPerformanceModalBody"></div>
        <div class="modal-footer">
          <button type="button" class="btn btn-sm btn-secondary" data-bs-dismiss="modal" onclick="closeMemberPerformanceModal()">Đóng</button>
        </div>
      </div>
    </div>
  `;

  modalEl.addEventListener('click', (e) => {
    if (e.target === modalEl && window.bootstrap?.Modal) {
      e.stopPropagation();
    }
  });
  modalEl.addEventListener('hidden.bs.modal', () => {
    modalEl.setAttribute('hidden', '');
  });

  document.body.appendChild(modalEl);
  return modalEl;
}

window.closeMemberPerformanceModal = function () {
  const modalEl = document.getElementById('memberPerformanceModal');
  if (!modalEl) return;
  if (window.bootstrap?.Modal) {
    window.bootstrap.Modal.getOrCreateInstance(modalEl).hide();
  } else {
    closeModal('memberPerformanceModal');
  }
};

window.openMemberPerformanceModal = async function (idUser) {
  const uid = Number(idUser);
  if (!currentProject) return;

  if (!membersPerformanceMap.has(uid)) {
    await fetchMembersPerformance(currentProject.idDuAn);
  }

  const perf = membersPerformanceMap.get(uid) || {};
  const member = (currentProject.thanhVien || []).find((m) => Number(m.idUser) === uid) || {};
  const isOwner = Boolean(perf.isOwner) || uid === Number(currentProject.idUserTao);
  const displayName = perf.tenThanhVien || member.tenThanhVien || perf.userName || `User #${uid}`;
  const email = perf.email || member.email || '';
  const roleText = isOwner ? 'Trưởng dự án' : getRoleLabel(perf.vaiTro || member.vaiTro);

  const memberTasks = (currentTasks || []).filter((t) =>
    (t.assignedUsers || []).some((u) => Number(typeof u === 'object' ? u.idUser : u) === uid)
  );

  const totalTasks = Number(perf.totalTasks ?? memberTasks.length);
  const doneTasks = Number(perf.doneTasks ?? memberTasks.filter((t) => t.trangThai === 'Done').length);
  const overdueTasks = Number(perf.overdueTasks ?? memberTasks.filter((t) => isTaskOverdue(t)).length);
  const completionRate = Number(perf.completionRate ?? (totalTasks > 0 ? Math.round((doneTasks / totalTasks) * 100) : 0));
  const urgentHighDone = Number(
    perf.urgentHighDone ??
    memberTasks.filter((t) => t.trangThai === 'Done' && (t.uuTien === 'Gap' || t.uuTien === 'Cao')).length
  );
  const contributionScore = Number(perf.contributionScore ?? 0);
  const totalProjects = Number(perf.totalProjects ?? 1);
  const reviewCount = Number(perf.reviewCount ?? 0);
  const avgRating = perf.avgRating != null && reviewCount > 0 ? `${formatRatingText(perf.avgRating)} ★` : 'Chưa có ★';
  const commentCount = Number(perf.commentCount ?? 0);
  const lastActiveText = perf.lastActiveAt ? formatDateTimeVN(perf.lastActiveAt) : 'Chưa ghi nhận';
  const skills = Array.isArray(perf.skills)
    ? perf.skills
    : (member.kyNang || member.kyNangRaw || []).filter(Boolean);
  const recentReviews = Array.isArray(perf.recentReviews) ? perf.recentReviews : [];

  const modalEl = ensureMemberPerformanceModal();
  const bodyEl = document.getElementById('memberPerformanceModalBody');
  if (!bodyEl) return;

  bodyEl.innerHTML = `
    <div class="d-flex justify-content-between align-items-start flex-wrap gap-2 mb-3 pb-2 border-bottom">
      <div>
        <h6 class="mb-1 fw-bold">${escapeHtml(displayName)}</h6>
        <div class="small text-muted">
          ${perf.userName ? `@${escapeHtml(perf.userName)} · ` : ''}
          ${email ? `${escapeHtml(email)} · ` : ''}
          <span class="badge bg-light text-dark border">${escapeHtml(roleText)}</span>
        </div>
      </div>
      <span class="badge border px-2 py-1" style="background:#eef2ff;color:#3730a3;font-size:13px;">
        Điểm đóng góp: ${escapeHtml(contributionScore)} đ
      </span>
    </div>

    <div class="row g-2 mb-3">
      <div class="col-6 col-md-3">
        <div class="p-2 border rounded bg-light text-center h-100">
          <div class="fw-bold fs-5 text-primary">${escapeHtml(completionRate)}%</div>
          <div class="small text-muted">Tỷ lệ hoàn thành (${escapeHtml(doneTasks)}/${escapeHtml(totalTasks)})</div>
        </div>
      </div>
      <div class="col-6 col-md-3">
        <div class="p-2 border rounded bg-light text-center h-100">
          <div class="fw-bold fs-5 text-success">${escapeHtml(urgentHighDone)}</div>
          <div class="small text-muted">Task Gấp/Cao đã xong</div>
        </div>
      </div>
      <div class="col-6 col-md-3">
        <div class="p-2 border rounded bg-light text-center h-100">
          <div class="fw-bold fs-5 ${overdueTasks > 0 ? 'text-danger' : 'text-dark'}">${escapeHtml(overdueTasks)}</div>
          <div class="small text-muted">Task quá hạn</div>
        </div>
      </div>
      <div class="col-6 col-md-3">
        <div class="p-2 border rounded bg-light text-center h-100">
          <div class="fw-bold fs-6 text-warning">${escapeHtml(avgRating)} <span class="text-secondary fw-normal">/ ${escapeHtml(totalProjects)} dự án</span></div>
          <div class="small text-muted">Điểm sao lịch sử (${escapeHtml(reviewCount)} đánh giá)</div>
        </div>
      </div>
    </div>

    <div class="mb-3">
      <div class="d-flex justify-content-between align-items-center flex-wrap gap-2 mb-2">
        <h6 class="mb-0 fw-semibold">Kỹ năng & Độ chủ động</h6>
        <div class="small text-muted">
          <span class="badge bg-light text-dark border fw-normal">${escapeHtml(commentCount)} bình luận</span>
          <span class="badge bg-light text-dark border fw-normal ms-1">Hoạt động gần nhất: ${escapeHtml(lastActiveText)}</span>
        </div>
      </div>
      ${skills.length > 0 ? `
        <div class="d-flex flex-wrap gap-2">
          ${skills.map((sk) => `
            <div class="border rounded px-2 py-1 bg-white small">
              <strong>${escapeHtml(sk.tenKyNang)}</strong>
              ${sk.nhomNganh ? `<span class="text-muted">(${escapeHtml(sk.nhomNganh)})</span>` : ''}
              · Cấp ${escapeHtml(sk.capDo ?? '—')}
              · ${escapeHtml(sk.soNamKinhNghiem ?? 0)} năm
              · ${sk.daXacThuc
                ? '<span class="text-success fw-semibold">✓ Đã xác thực</span>'
                : '<span class="text-muted">Chưa xác thực</span>'}
            </div>
          `).join('')}
        </div>
      ` : '<p class="text-muted small fst-italic mb-0">Thành viên chưa kê khai kỹ năng.</p>'}
    </div>

    <div class="mb-3">
      <h6 class="mb-2 fw-semibold">Công việc trong dự án hiện tại (${escapeHtml(memberTasks.length)})</h6>
      ${memberTasks.length > 0 ? `
        <div class="list-group list-group-flush border rounded" style="max-height:200px;overflow-y:auto;">
          ${memberTasks.map((t) => {
            const prio = getPriorityMeta(t.uuTien);
            const overdue = isTaskOverdue(t);
            return `
              <div class="list-group-item d-flex justify-content-between align-items-center flex-wrap gap-2 py-2 small">
                <div>
                  <strong>${escapeHtml(t.tenTask)}</strong>
                  <span class="pm-priority-badge ${escapeHtml(prio.cls)} ms-1">${escapeHtml(prio.label)}</span>
                  ${overdue ? '<span class="badge bg-danger ms-1">Quá hạn</span>' : ''}
                </div>
                <div class="text-muted">
                  Hạn: ${escapeHtml(t.deadLine ? formatDateVN(t.deadLine) : 'Không hạn')}
                  · <span class="badge bg-light text-dark border">${escapeHtml(t.trangThai || 'Todo')}</span>
                </div>
              </div>
            `;
          }).join('')}
        </div>
      ` : '<p class="text-muted small fst-italic mb-0">Chưa được giao công việc nào trong dự án hiện tại.</p>'}
    </div>

    <div>
      <h6 class="mb-2 fw-semibold">Lịch sử đánh giá từ các dự án khác (${escapeHtml(recentReviews.length)})</h6>
      ${recentReviews.length > 0 ? `
        <div class="list-group list-group-flush border rounded" style="max-height:200px;overflow-y:auto;">
          ${recentReviews.map((rv) => `
            <div class="list-group-item py-2 small">
              <div class="d-flex justify-content-between align-items-center flex-wrap gap-1">
                <strong>${escapeHtml(rv.tenDuAn || `Dự án #${rv.idDuAn || ''}`)}</strong>
                <span class="badge bg-warning text-dark">${escapeHtml(rv.diem)} ★</span>
              </div>
              <div class="text-muted" style="font-size:12px;">Người đánh giá: ${escapeHtml(rv.tenNguoiDanhGia || `User #${rv.idNguoiDanhGia || ''}`)}</div>
              ${rv.nhanXet ? `<div class="mt-1">${escapeHtml(rv.nhanXet)}</div>` : ''}
            </div>
          `).join('')}
        </div>
      ` : '<p class="text-muted small fst-italic mb-0">Chưa có đánh giá từ các dự án khác.</p>'}
    </div>
  `;

  modalEl.removeAttribute('hidden');
  if (window.bootstrap?.Modal) {
    modalEl.classList.add('fade');
    window.bootstrap.Modal.getOrCreateInstance(modalEl).show();
  } else {
    modalEl.classList.remove('fade');
    openModal('memberPerformanceModal');
  }
};

window.quickChangeMemberRole = async function (targetUserId, vaiTro) {
  if (!currentProject) return;
  try {
    const res = await fetch(`/api/projects/${currentProject.idDuAn}/members`, {
      method: 'POST',
      headers: { 'Content-Type': 'application/json' },
      body: JSON.stringify({ idUser: Number(targetUserId), vaiTro })
    });
    const text = await res.text();
    if (!res.ok) throw new Error(text);
    showToast(`Đã cập nhật vai trò thành ${getRoleLabel(vaiTro)}`);
    await window.selectProject(currentProject.idDuAn, true);
  } catch (err) {
    showToast(err.message || 'Không thể đổi vai trò', 'error');
    await window.selectProject(currentProject.idDuAn, true);
  }
};

// ==========================================
// TAB 3: VĂN KIỆN GOOGLE DRIVE & KHO TỆP DỰ ÁN
// ==========================================
function renderVanKienTable(documents, { idDuAn, canManage = false, canEditWork = true } = {}) {
  if (!Array.isArray(documents) || documents.length === 0) {
    return `<p class="text-muted fst-italic p-3 bg-light rounded mb-0">Chưa có văn kiện Google Drive nào được gắn vào dự án.</p>`;
  }

  const uid = Number(currentUserId || localStorage.getItem('currentUserId'));
  const typeLabels = {
    folder: 'Thư mục Drive',
    document: 'Google Docs',
    spreadsheet: 'Google Sheets',
    presentation: 'Google Slides',
    pdf_or_other: 'Tệp Drive'
  };

  const rowsHtml = documents.map((doc) => `
    <tr style="border-bottom: 1px solid #eee;">
      <td style="padding: 10px; white-space: nowrap;">${escapeHtml(doc.so_ky_hieu || '—')}</td>
      <td style="padding: 10px;">
        <strong>${escapeHtml(doc.tieu_de)}</strong>
        ${doc.ghi_chu ? `<div style="font-size: 12px; color: #777;">${escapeHtml(doc.ghi_chu)}</div>` : ''}
      </td>
      <td style="padding: 10px; white-space: nowrap;">${typeLabels[doc.loai_tai_lieu] || escapeHtml(doc.loai_tai_lieu)}</td>
      <td style="padding: 10px; white-space: nowrap;">${escapeHtml(doc.nguoiDang || '')}</td>
      <td style="padding: 10px; text-align: right; white-space: nowrap;">
        <a href="${escapeHtml(doc.drive_url)}" target="_blank" rel="noopener noreferrer" class="btn btn-xs btn-outline" style="text-decoration: none;">
          Mở Drive
        </a>
        ${canEditWork && (canManage || Number(doc.user_id) === uid) ? `
          <button type="button" class="btn btn-xs btn-danger" onclick="handleDeleteDocument(${doc.van_kien_id}, ${idDuAn})" title="Gỡ liên kết">Xóa</button>
        ` : ''}
      </td>
    </tr>
  `).join('');

  return `
    <div style="overflow-x: auto; border: 1px solid #e0e0e0; border-radius: 6px; background: #fff;">
      <table style="width: 100%; border-collapse: collapse; font-size: 13px; text-align: left;">
        <thead style="background: #f1f3f5; border-bottom: 1px solid #dee2e6;">
          <tr>
            <th style="padding: 10px;">Số hiệu</th>
            <th style="padding: 10px;">Tên văn kiện</th>
            <th style="padding: 10px;">Loại</th>
            <th style="padding: 10px;">Người gắn</th>
            <th style="padding: 10px; text-align: right;">Thao tác</th>
          </tr>
        </thead>
        <tbody>${rowsHtml}</tbody>
      </table>
    </div>
  `;
}

async function renderDocsTab(container) {
  const p = currentProject;
  const perms = getMyProjectPermissions(p);

  container.innerHTML = `
    <div class="project-documents-section">
      <div class="section-header" style="display:flex;justify-content:space-between;align-items:center;margin-bottom:10px;">
        <h5 id="docCountBadge" class="mb-0">Văn kiện Google Drive</h5>
        ${perms.canEditWork ? `
          <button type="button" class="btn btn-sm btn-primary" onclick="toggleAddDocumentForm()">+ Gắn link Google Drive</button>
        ` : ''}
      </div>
      <div id="projectDocumentsContainer"><p class="text-muted small">Đang tải văn kiện...</p></div>
    </div>

    <hr class="my-4">

    <div class="project-files-section">
      <div class="section-header" style="display:flex;justify-content:space-between;align-items:center;margin-bottom:10px;">
        <h5 class="mb-0">Tệp tài liệu tải lên trực tiếp</h5>
        ${perms.canEditWork ? `
          <label class="btn btn-sm btn-outline-primary mb-0" style="cursor:pointer;">
            + Tải tệp lên dự án
            <input type="file" id="pmProjectFileInput" hidden onchange="handleUploadProjectFile(${p.idDuAn})">
          </label>
        ` : ''}
      </div>
      <div id="projectFilesContainer"><p class="text-muted small">Đang tải danh sách tệp...</p></div>
    </div>
  `;

  await Promise.all([
    loadProjectDocuments(p.idDuAn, perms.canManage, perms.canEditWork),
    loadUploadedProjectFiles(p.idDuAn, perms.canManage && perms.canEditWork)
  ]);
}

async function loadProjectDocuments(idDuAn, canManage = false, canEditWork = true) {
  const container = document.getElementById('projectDocumentsContainer');
  const countBadge = document.getElementById('docCountBadge');
  if (!container) return;

  try {
    const res = await fetchProjectDocuments(idDuAn);
    const documents = Array.isArray(res) ? res : (res?.data || []);
    if (countBadge) countBadge.textContent = `Văn kiện Google Drive (${documents.length})`;
    container.innerHTML = renderVanKienTable(documents, { idDuAn, canManage, canEditWork });
  } catch (err) {
    console.error('Lỗi tải văn kiện dự án:', err);
    container.innerHTML = `<p class="text-danger small">Không thể tải danh sách văn kiện.</p>`;
  }
}

async function loadUploadedProjectFiles(idDuAn, canManage = false) {
  const box = document.getElementById('projectFilesContainer');
  if (!box) return;
  try {
    const files = await getProjectFiles(idDuAn);
    if (!files || files.length === 0) {
      box.innerHTML = `<p class="text-muted fst-italic p-3 bg-light rounded mb-0">Chưa có tệp nào được tải trực tiếp lên dự án.</p>`;
      return;
    }
    box.innerHTML = `
      <ul class="list-group">
        ${files.map((f) => `
          <li class="list-group-item d-flex justify-content-between align-items-center">
            <div>
              <a href="${escapeHtml(f.urlTruyCap)}" target="_blank" rel="noopener noreferrer" class="fw-semibold text-decoration-none">
                ${escapeHtml(f.tenFile)}
              </a>
              ${f.loaiFile ? `<span class="badge bg-light text-secondary border ms-2">.${escapeHtml(f.loaiFile)}</span>` : ''}
            </div>
            ${canManage ? `
              <button type="button" class="btn btn-xs btn-danger" onclick="handleDeleteProjectFile(${f.idFile}, ${idDuAn})">Xóa</button>
            ` : ''}
          </li>
        `).join('')}
      </ul>
    `;
  } catch {
    box.innerHTML = `<p class="text-danger small">Không tải được danh sách tệp.</p>`;
  }
}

window.handleUploadProjectFile = async function (idDuAn) {
  const inp = document.getElementById('pmProjectFileInput');
  const file = inp?.files?.[0];
  if (!file) return;
  try {
    await uploadProjectFile(idDuAn, file);
    inp.value = '';
    showToast('Đã tải tệp lên dự án');
    const perms = getMyProjectPermissions(currentProject);
    await loadUploadedProjectFiles(idDuAn, perms.canManage && perms.canEditWork);
  } catch (err) {
    showToast(err.message || 'Lỗi khi tải tệp lên dự án', 'error');
  }
};

window.handleDeleteProjectFile = async function (idFile, idDuAn) {
  if (!confirm('Xóa tệp đính kèm này khỏi dự án?')) return;
  try {
    await deleteProjectFile(idFile);
    showToast('Đã xóa tệp dự án');
    const perms = getMyProjectPermissions(currentProject);
    await loadUploadedProjectFiles(idDuAn, perms.canManage && perms.canEditWork);
  } catch (err) {
    showToast(err.message || 'Không thể xóa tệp', 'error');
  }
};

window.handleDeleteDocument = async function (vanKienId, idDuAn) {
  if (!confirm('Bạn muốn gỡ liên kết văn kiện Google Drive này khỏi dự án?')) return;
  try {
    await deleteProjectDocument(vanKienId);
    showToast('Đã gỡ liên kết văn kiện');
    const perms = getMyProjectPermissions(currentProject);
    await loadProjectDocuments(idDuAn, perms.canManage, perms.canEditWork);
  } catch (err) {
    showToast(err.message || 'Không thể gỡ liên kết văn kiện', 'error');
  }
};

// ==========================================
// TAB 4: TUYỂN DỤNG, DUYỆT ỨNG VIÊN & GỢI Ý KỸ NĂNG
// ==========================================
function getRecruitmentStatusBadge(status) {
  if (status === 'completed') {
    return { label: 'Đã đóng', cls: 'bg-secondary' };
  }
  if (status === 'not_started') {
    return { label: 'Chưa bắt đầu', cls: 'bg-warning text-dark' };
  }
  return { label: 'Đang tuyển', cls: 'bg-success' };
}

function toDateOnly(val) {
  if (!val) return null;
  const str = String(val).trim();
  if (/^\d{4}-\d{2}-\d{2}$/.test(str)) return str;
  const d = new Date(str);
  if (Number.isNaN(d.getTime())) return str.slice(0, 10) || null;
  const yyyy = d.getFullYear();
  const mm = String(d.getMonth() + 1).padStart(2, '0');
  const dd = String(d.getDate()).padStart(2, '0');
  return `${yyyy}-${mm}-${dd}`;
}

function parseRecruitmentApiError(err, fallback) {
  if (!err?.message) return fallback;
  try {
    const parsed = JSON.parse(err.message);
    return parsed?.message || err.message;
  } catch {
    return err.message;
  }
}

function renderRecruitmentsTab(container) {
  const p = currentProject;
  const perms = getMyProjectPermissions(p);
  const list = p.tinTuyenDung || [];

  container.innerHTML = `
    <div class="d-flex justify-content-between align-items-center flex-wrap gap-2 mb-3">
      <h5 class="mb-0">Tin tuyển dụng của dự án (${escapeHtml(list.length)})</h5>
      ${perms.canManage ? `
        <button id="btnOpenRecruitmentModal" type="button" class="btn btn-sm btn-primary">+ Đăng tin tuyển dụng</button>
      ` : ''}
    </div>

    ${list.length === 0 ? `
      <p class="text-muted fst-italic p-3 bg-light rounded mb-0">Dự án chưa đăng tin tuyển dụng nào.</p>
    ` : `
      <div class="d-flex flex-column gap-3">
        ${list.map((tin) => {
          const statusBadge = getRecruitmentStatusBadge(tin.trangThai);
          const isClosed = tin.trangThai === 'completed';
          const toggleBtnClass = isClosed ? 'btn-outline-success' : 'btn-outline-secondary';
          const toggleBtnText = isClosed ? 'Mở lại' : 'Đóng tin';
          return `
          <div class="card">
            <div class="card-body">
              <div class="d-flex justify-content-between align-items-start gap-2 flex-wrap">
                <div>
                  <div class="d-flex align-items-center flex-wrap gap-2 mb-1">
                    <h6 class="mb-0 fw-bold">${escapeHtml(tin.tieuDe)}</h6>
                    <span class="badge ${escapeHtml(statusBadge.cls)}">${escapeHtml(statusBadge.label)}</span>
                  </div>
                  <div class="small text-muted">
                    Hạn nộp: ${escapeHtml(formatDateVN(tin.hanNop))} · Ứng viên: <strong>${escapeHtml(Number(tin.soUngVien || 0))}</strong>
                    ${Number(tin.soChoDuyet || 0) > 0 ? `<span class="badge bg-warning text-dark ms-1">${escapeHtml(tin.soChoDuyet)} chờ duyệt</span>` : ''}
                  </div>
                </div>
                ${perms.canManage ? `
                  <div class="d-flex flex-wrap gap-1">
                    <button type="button" class="btn btn-sm btn-outline-primary" onclick="loadJobApplicants(${escapeHtml(tin.idTinTuyen)})">
                      Đơn ứng tuyển (${escapeHtml(Number(tin.soUngVien || 0))})
                    </button>
                    <button type="button" class="btn btn-sm btn-outline-secondary" onclick="loadSuggestedCandidates(${escapeHtml(tin.idTinTuyen)})">
                      Gợi ý ứng viên
                    </button>
                    <button type="button" class="btn btn-sm ${escapeHtml(toggleBtnClass)}" onclick="handleToggleRecruitmentStatus(${escapeHtml(tin.idTinTuyen)})">
                      ${escapeHtml(toggleBtnText)}
                    </button>
                    <button type="button" class="btn btn-sm btn-outline-danger" onclick="handleDeleteRecruitment(${escapeHtml(tin.idTinTuyen)})">
                      Xóa tin
                    </button>
                  </div>
                ` : ''}
              </div>
              <p class="small mt-2 mb-0 text-break">${escapeHtml(tin.yeuCau)}</p>
              <div id="jobPanel_${escapeHtml(tin.idTinTuyen)}" class="mt-2" hidden></div>
            </div>
          </div>
        `;
        }).join('')}
      </div>
    `}
  `;
}

window.handleToggleRecruitmentStatus = async function (idTinTuyen) {
  if (!currentProject) return;
  const tin = (currentProject.tinTuyenDung || []).find(
    (item) => Number(item.idTinTuyen) === Number(idTinTuyen)
  );
  if (!tin) return;

  const nextStatus = tin.trangThai === 'completed' ? 'in_progress' : 'completed';
  try {
    const res = await updateRecruitment(tin.idTinTuyen, {
      tieuDe: tin.tieuDe,
      yeuCau: tin.yeuCau,
      hanNop: toDateOnly(tin.hanNop),
      trangThai: nextStatus
    });
    showToast(res?.message || (nextStatus === 'completed' ? 'Đã đóng tin tuyển dụng' : 'Đã mở lại tin tuyển dụng'));
    await window.selectProject(currentProject.idDuAn, true);
  } catch (err) {
    showToast(parseRecruitmentApiError(err, 'Không thể cập nhật trạng thái tin tuyển dụng'), 'error');
  }
};

window.handleDeleteRecruitment = async function (idTinTuyen) {
  if (!currentProject) return;
  const tin = (currentProject.tinTuyenDung || []).find(
    (item) => Number(item.idTinTuyen) === Number(idTinTuyen)
  );
  const titleText = tin?.tieuDe ? `"${tin.tieuDe}"` : `#${idTinTuyen}`;
  if (!confirm(`Bạn có chắc chắn muốn xóa tin tuyển dụng ${titleText}?`)) return;

  try {
    const res = await deleteRecruitment(idTinTuyen);
    showToast(res?.message || 'Đã xóa tin tuyển dụng');
    await window.selectProject(currentProject.idDuAn, true);
  } catch (err) {
    showToast(parseRecruitmentApiError(err, 'Không thể xóa tin tuyển dụng'), 'error');
  }
};

window.loadJobApplicants = async function (idTinTuyen) {
  const box = document.getElementById(`jobPanel_${idTinTuyen}`);
  if (!box) return;
  box.hidden = false;
  box.innerHTML = `<p class="small text-muted mb-0">Đang tải danh sách ứng viên...</p>`;

  try {
    const apps = await getApplications(idTinTuyen);
    if (!apps || apps.length === 0) {
      box.innerHTML = `<div class="p-2 bg-light rounded small text-muted">Chưa có ứng viên nào nộp đơn.</div>`;
      return;
    }
    box.innerHTML = `
      <div class="p-2 bg-light rounded">
        <strong class="small d-block mb-2">Danh sách đơn ứng tuyển:</strong>
        ${apps.map((a) => {
          const applicantUid = a.idUser ?? a.idNguoiDung ?? a.user_id ?? '';
          const profileAttrs = applicantUid
            ? `data-profile-user-id="${escapeHtml(applicantUid)}" style="cursor:pointer" title="Xem hồ sơ năng lực"`
            : '';
          return `
          <div style="display:flex;justify-content:space-between;align-items:center;gap:8px;padding:6px 0;border-top:1px solid #e2e8f0;">
            <div class="small">
              <div style="display:flex;align-items:center;gap:6px;flex-wrap:wrap;">
                ${applicantUid ? renderClickableAvatarHtml(a.avatar, a.tenNguoiDung, applicantUid) : ''}
                <strong ${profileAttrs}>${escapeHtml(a.tenNguoiDung)}</strong> <span class="text-muted">(${escapeHtml(a.email)})</span>
              </div>
              ${a.loiNhan ? `<div class="text-muted mt-1">"${escapeHtml(a.loiNhan)}"</div>` : ''}
            </div>
            <div style="display:flex;align-items:center;gap:4px;">
              ${a.trangThai === 'Pending' ? `
                <button type="button" class="btn btn-xs btn-success" onclick="handleReviewApplicant(${escapeHtml(a.idUngTuyen)}, 'Accepted', ${escapeHtml(idTinTuyen)})">Duyệt vào dự án</button>
                <button type="button" class="btn btn-xs btn-danger" onclick="handleReviewApplicant(${escapeHtml(a.idUngTuyen)}, 'Rejected', ${escapeHtml(idTinTuyen)})">Từ chối</button>
              ` : `<span class="badge ${a.trangThai === 'Accepted' ? 'bg-success' : 'bg-secondary'}">${a.trangThai === 'Accepted' ? 'Đã duyệt' : 'Đã từ chối'}</span>`}
            </div>
          </div>
        `;
        }).join('')}
      </div>
    `;
  } catch (err) {
    box.innerHTML = `<div class="text-danger small">${escapeHtml(err.message || 'Không tải được đơn ứng tuyển')}</div>`;
  }
};

window.handleReviewApplicant = async function (idUngTuyen, trangThai) {
  try {
    const res = await reviewApplication(idUngTuyen, trangThai);
    showToast(res.message || 'Đã xử lý đơn ứng tuyển');
    await window.selectProject(currentProject.idDuAn, true);
    loadProjects();
  } catch (err) {
    showToast(err.message || 'Lỗi khi duyệt đơn', 'error');
  }
};

let suggestRequestSeq = 0;

window.closeSuggestCandidatesModal = function () {
  const modalEl = document.getElementById('suggestCandidatesModal');
  if (!modalEl) return;
  if (window.bootstrap?.Modal) {
    window.bootstrap.Modal.getOrCreateInstance(modalEl).hide();
  } else {
    closeModal('suggestCandidatesModal');
  }
};

function openSuggestCandidatesModal() {
  const modalEl = document.getElementById('suggestCandidatesModal');
  if (!modalEl) return;
  modalEl.removeAttribute('hidden');
  if (window.bootstrap?.Modal) {
    modalEl.classList.add('fade');
    window.bootstrap.Modal.getOrCreateInstance(modalEl).show();
  } else {
    modalEl.classList.remove('fade');
    openModal('suggestCandidatesModal');
  }
}

window.loadSuggestedCandidates = async function (idTinTuyen) {
  if (!currentProject) return;
  const perms = getMyProjectPermissions(currentProject);
  if (!perms.canManage) {
    showToast('Chỉ Quản lý dự án mới được xem gợi ý ứng viên', 'error');
    return;
  }

  const bodyEl = document.getElementById('suggestCandidatesModalBody');
  const subtitleEl = document.getElementById('suggestCandidatesModalSubtitle');
  if (!bodyEl) return;

  const tin = (currentProject.tinTuyenDung || []).find(
    (item) => Number(item.idTinTuyen) === Number(idTinTuyen)
  );
  if (subtitleEl) {
    subtitleEl.textContent = tin?.tieuDe ? `Tin tuyển dụng: ${tin.tieuDe}` : `Tin tuyển dụng #${idTinTuyen}`;
  }

  bodyEl.innerHTML = `
    <div class="text-center py-4 text-muted">
      <div class="spinner-border spinner-border-sm text-primary me-2" role="status" aria-hidden="true"></div>
      <span>Đang tải và đối sánh kỹ năng ứng viên...</span>
    </div>
  `;
  openSuggestCandidatesModal();

  const reqId = ++suggestRequestSeq;
  try {
    const rawList = await suggestCandidates(idTinTuyen);
    if (reqId !== suggestRequestSeq) return;

    const sortedList = [...(Array.isArray(rawList) ? rawList : [])].sort(
      (a, b) => Number(b.soKyNangKhop || 0) - Number(a.soKyNangKhop || 0)
    );

    if (sortedList.length === 0) {
      bodyEl.innerHTML = `
        <div class="text-center py-4 text-muted">
          <p class="mb-1 fw-semibold">Chưa tìm thấy ứng viên phù hợp với yêu cầu kỹ năng của tin tuyển dụng này.</p>
          <small>Hệ thống đối sánh kỹ năng trong hồ sơ năng lực của người dùng (chưa thuộc dự án) với tiêu đề và yêu cầu công việc.</small>
        </div>
      `;
      return;
    }

    const isProjectCompleted = currentProject?.trangThai === 'completed';
    const existingMemberIds = new Set(
      (currentProject?.thanhVien || []).map((m) => Number(m.idUser))
    );

    bodyEl.innerHTML = `
      <div class="d-flex justify-content-between align-items-center flex-wrap gap-2 mb-2">
        <small class="text-muted">
          Tìm thấy <strong>${escapeHtml(sortedList.length)}</strong> ứng viên phù hợp (sắp xếp theo độ khớp giảm dần)
        </small>
        ${isProjectCompleted ? `<span class="badge bg-secondary">Dự án đã hoàn thành — không thể thêm thành viên</span>` : ''}
      </div>
      <div class="list-group">
        ${sortedList.map((c) => {
          const uid = Number(c.idUser);
          const alreadyInProject = existingMemberIds.has(uid);
          const matchedSkills = Array.isArray(c.kyNangKhop) ? c.kyNangKhop : [];
          return `
            <div class="list-group-item d-flex justify-content-between align-items-center flex-wrap gap-2 py-3">
              <div>
                <div class="d-flex align-items-center flex-wrap gap-2">
                  ${renderClickableAvatarHtml(c.avatar, c.tenNguoiDung, uid)}
                  <strong data-profile-user-id="${escapeHtml(uid)}" style="cursor:pointer" title="Xem hồ sơ năng lực">${escapeHtml(c.tenNguoiDung || `User #${uid}`)}</strong>
                  <span class="badge bg-success">Khớp ${escapeHtml(Number(c.soKyNangKhop || matchedSkills.length))} kỹ năng</span>
                </div>
                <div class="mt-2 d-flex flex-wrap gap-1">
                  ${matchedSkills.map((k) => `<span class="badge bg-light text-dark border fw-normal">${escapeHtml(k)}</span>`).join('')}
                </div>
              </div>
              <div class="d-flex align-items-center flex-wrap gap-2">
                <button type="button" class="btn btn-sm btn-outline-secondary" data-profile-user-id="${escapeHtml(uid)}">
                  Xem hồ sơ
                </button>
                ${alreadyInProject ? `
                  <button type="button" class="btn btn-sm btn-success" disabled>Đã thuộc dự án</button>
                ` : `
                  <button type="button"
                          class="btn btn-sm btn-primary"
                          ${isProjectCompleted ? 'disabled title="Dự án đã hoàn thành, không thể thêm thành viên"' : `onclick="quickInviteCandidate(${escapeHtml(uid)}, this)"`}>
                    Thêm vào dự án
                  </button>
                `}
              </div>
            </div>
          `;
        }).join('')}
      </div>
    `;
  } catch (err) {
    if (reqId !== suggestRequestSeq) return;
    const errMsg = parseRecruitmentApiError(err, 'Không thể tải danh sách gợi ý ứng viên');
    bodyEl.innerHTML = `
      <div class="alert alert-danger mb-0 small" role="alert">
        <strong>Lỗi khi tải gợi ý ứng viên:</strong> ${escapeHtml(errMsg)}
      </div>
    `;
  }
};

window.quickInviteCandidate = async function (idUser, btnEl) {
  if (!currentProject) return;
  if (currentProject.trangThai === 'completed') {
    showToast('Dự án đã hoàn thành, không thể thêm thành viên mới', 'error');
    return;
  }
  const uid = Number(idUser);
  if (!uid) return;

  if (btnEl) {
    btnEl.disabled = true;
    btnEl.textContent = 'Đang thêm...';
  }

  try {
    const res = await fetch(`/api/projects/${encodeURIComponent(currentProject.idDuAn)}/members`, {
      method: 'POST',
      headers: { 'Content-Type': 'application/json' },
      body: JSON.stringify({ idUser: uid, vaiTro: 'nhan_vien' })
    });
    const text = await res.text();
    let msg = text;
    try { msg = JSON.parse(text).message || text; } catch {}
    if (!res.ok) throw new Error(msg || 'Không thể thêm ứng viên vào dự án');

    if (btnEl) {
      btnEl.classList.remove('btn-primary');
      btnEl.classList.add('btn-success');
      btnEl.textContent = 'Đã thêm';
      btnEl.disabled = true;
    }
    showToast(msg || 'Đã thêm ứng viên vào dự án với vai trò Nhân viên');
    await window.selectProject(currentProject.idDuAn, true);
    loadProjects();
  } catch (err) {
    if (btnEl) {
      btnEl.disabled = false;
      btnEl.textContent = 'Thêm vào dự án';
    }
    showToast(parseRecruitmentApiError(err, 'Không thể thêm ứng viên vào dự án'), 'error');
  }
};

// ==========================================
// TAB 5: NHẬT KÝ HOẠT ĐỘNG DỰ ÁN (AUDIT LOG)
// ==========================================
async function renderActivityTab(container) {
  container.innerHTML = `<p class="text-muted small">Đang tải nhật ký hoạt động dự án...</p>`;
  try {
    const logs = await fetchProjectActivityLog(currentProject.idDuAn);
    if (!logs || logs.length === 0) {
      container.innerHTML = `<p class="text-muted fst-italic p-3 bg-light rounded">Chưa có hoạt động nào được ghi nhận cho dự án này.</p>`;
      return;
    }
    container.innerHTML = `
      <ul class="pm-timeline">
        ${logs.map((l) => `
          <li>
            <strong>${escapeHtml(l.tenNguoiDung)}</strong> ${escapeHtml(l.hanhDong)}
            <div class="text-muted small">${formatDateTimeVN(l.thoiGian)}</div>
          </li>
        `).join('')}
      </ul>
    `;
  } catch {
    container.innerHTML = `<p class="text-danger small">Không thể tải nhật ký hoạt động.</p>`;
  }
}

// ==========================================
// 5. CHI TIẾT CÔNG VIỆC (MODAL TASK) & TẠO TASK
// ==========================================
window.openCreateTaskModal = function () {
  if (!currentProject) {
    return showToast('Vui lòng chọn dự án trước!', 'error');
  }
  const perms = getMyProjectPermissions(currentProject);
  if (!perms.canEditWork) {
    return showToast('Vai trò Khách không có quyền tạo công việc', 'error');
  }

  const picker = document.getElementById('createTaskAssignees');
  if (picker) {
    const members = currentProject.thanhVien || [];
    picker.innerHTML = members.length
      ? members.map((m) => `
          <label style="display:block;margin:3px 0;font-size:13.5px;cursor:pointer;">
            <input type="checkbox" value="${m.idUser}"> ${escapeHtml(m.tenThanhVien || `User #${m.idUser}`)}
            <small class="text-muted">(${getRoleLabel(m.vaiTro)})</small>
          </label>
        `).join('')
      : '<small class="text-muted">Chưa có thành viên</small>';
  }

  openModal('createTaskModal');
};

window.openTaskDetailModal = async function (idTask) {
  const task = currentTasks.find((t) => Number(t.idTask) === Number(idTask));
  if (!task) return showToast('Không tìm thấy công việc', 'error');

  const perms = getMyProjectPermissions(currentProject);
  const dis = perms.canEditWork ? '' : 'disabled';
  const members = currentProject?.thanhVien || [];
  const assignedIds = (task.assignedUsers || []).map((u) => Number(typeof u === 'object' ? u.idUser : u));
  const dl = task.deadLine ? String(task.deadLine).replace(' ', 'T').slice(0, 16) : '';

  document.getElementById('taskDetailModal')?.remove();
  const modal = document.createElement('div');
  modal.className = 'modal';
  modal.id = 'taskDetailModal';
  modal.innerHTML = `
    <div class="modal-dialog modal-lg modal-content">
      <div class="modal-header">
        <h5 class="modal-title">Chi tiết công việc</h5>
        <button type="button" class="modal-close" onclick="this.closest('.modal').remove()">&times;</button>
      </div>
      <div class="modal-body">
        <div class="form-group">
          <label>Tên công việc</label>
          <input type="text" id="tdTenTask" class="form-control" value="${escapeHtml(task.tenTask)}" ${dis}>
        </div>
        <div class="form-group">
          <label>Mô tả</label>
          <textarea id="tdMoTa" class="form-control" rows="2" ${dis}>${escapeHtml(task.moTa || '')}</textarea>
        </div>
        <div class="form-row">
          <div class="form-group">
            <label>Hạn chót</label>
            <input type="datetime-local" id="tdDeadLine" class="form-control" value="${escapeHtml(dl)}" ${dis}>
          </div>
          <div class="form-group">
            <label>Độ ưu tiên</label>
            <select id="tdUuTien" class="form-control" ${dis}>
              <option value="Gap" ${task.uuTien === 'Gap' ? 'selected' : ''}>Gấp</option>
              <option value="Cao" ${task.uuTien === 'Cao' ? 'selected' : ''}>Cao</option>
              <option value="Thap" ${(!task.uuTien || task.uuTien === 'Thap') ? 'selected' : ''}>Thấp</option>
            </select>
          </div>
          <div class="form-group">
            <label>Trạng thái</label>
            <select id="tdTrangThai" class="form-control" ${dis}>
              <option value="Todo" ${task.trangThai === 'Todo' ? 'selected' : ''}>Cần làm (Todo)</option>
              <option value="Doing" ${task.trangThai === 'Doing' ? 'selected' : ''}>Đang làm (Doing)</option>
              <option value="Done" ${task.trangThai === 'Done' ? 'selected' : ''}>Hoàn thành (Done)</option>
            </select>
          </div>
        </div>

        <hr>
        <h6>Phân công thành viên</h6>
        <div class="pm-assignee-picker">
          ${members.map((m) => `
            <label style="display:block;margin:3px 0;cursor:pointer;">
              <input type="checkbox" value="${m.idUser}" ${assignedIds.includes(Number(m.idUser)) ? 'checked' : ''} ${dis}>
              ${escapeHtml(m.tenThanhVien || `User #${m.idUser}`)}
              <small class="text-muted">(${getRoleLabel(m.vaiTro)})</small>
            </label>`).join('')}
        </div>

        <hr>
        <h6>Thảo luận chuyên môn</h6>
        <div id="tdComments" style="max-height:150px;overflow:auto;background:#f8fafc;padding:8px;border-radius:6px;border:1px solid #e2e8f0;"></div>
        ${perms.canEditWork ? `
          <div style="display:flex;gap:6px;margin-top:6px;">
            <input type="text" id="tdCommentInput" class="form-control" placeholder="Viết bình luận trao đổi...">
            <button type="button" class="btn btn-sm btn-primary" onclick="tdAddComment(${idTask})">Gửi</button>
          </div>
        ` : ''}

        <hr>
        <h6>Tệp đính kèm công việc</h6>
        <div id="tdFiles" style="max-height:120px;overflow:auto;"></div>
        ${perms.canEditWork ? `
          <input type="file" id="tdFileInput" style="margin-top:6px;" onchange="tdUploadFile(${idTask})">
        ` : ''}

        <hr>
        <div class="modal-footer">
          ${perms.canEditWork ? `
            <button type="button" class="btn btn-primary" onclick="tdSave(${idTask})">Lưu thay đổi</button>
            <button type="button" class="btn btn-warning" onclick="tdRemind(${idTask})">Nhắc hạn</button>
            <button type="button" class="btn btn-danger" onclick="tdDelete(${idTask})">Xóa</button>
          ` : `
            <button type="button" class="btn btn-secondary" onclick="this.closest('.modal').remove()">Đóng</button>
          `}
        </div>
      </div>
    </div>
  `;
  document.body.appendChild(modal);
  tdLoadComments(idTask);
  tdLoadFiles(idTask);
};

window.tdSave = async function (idTask) {
  const data = {
    tenTask: document.getElementById('tdTenTask').value.trim(),
    moTa: document.getElementById('tdMoTa').value.trim(),
    deadLine: document.getElementById('tdDeadLine').value ? document.getElementById('tdDeadLine').value.replace('T', ' ') + ':00' : null,
    trangThai: document.getElementById('tdTrangThai').value,
    uuTien: document.getElementById('tdUuTien').value
  };
  if (!data.tenTask) return showToast('Tên công việc không được để trống', 'error');
  const checked = [...document.querySelectorAll('#taskDetailModal input[type=checkbox]:checked')].map((c) => Number(c.value));
  try {
    await updateTask(idTask, data);
    await assignTask(idTask, checked);
    showToast('Đã lưu cập nhật công việc');
    document.getElementById('taskDetailModal')?.remove();
    await window.selectProject(currentProject.idDuAn, true);
    loadProjects();
  } catch (e) {
    showToast(e.message || 'Lỗi khi lưu công việc', 'error');
  }
};

window.tdDelete = async function (idTask) {
  if (!confirm('Xóa công việc này?')) return;
  try {
    await deleteTask(idTask);
    showToast('Đã xóa công việc');
    document.getElementById('taskDetailModal')?.remove();
    await window.selectProject(currentProject.idDuAn, true);
    loadProjects();
  } catch (e) {
    showToast(e.message || 'Lỗi khi xóa công việc', 'error');
  }
};

window.tdRemind = async function (idTask) {
  try {
    const r = await createTaskReminder(idTask);
    showToast(r.message || 'Đã gửi nhắc nhở đến thành viên thực hiện');
  } catch (e) {
    showToast(e.message || 'Lỗi khi gửi nhắc nhở', 'error');
  }
};

window.tdLoadComments = async function (idTask) {
  const box = document.getElementById('tdComments');
  if (!box) return;
  try {
    const list = await getTaskComments(idTask);
    box.innerHTML = list.length
      ? list.map((c) => `
          <div style="margin:5px 0;font-size:13px;">
            <strong>${escapeHtml(c.tenNguoiDung)}</strong>: ${escapeHtml(c.noiDung)}
            <small class="text-muted ms-1">${formatDateTimeVN(c.createdAt)}</small>
          </div>`).join('')
      : '<i class="small text-muted">Chưa có thảo luận nào.</i>';
  } catch {
    box.innerHTML = '<i class="small text-danger">Không tải được bình luận</i>';
  }
};

window.tdAddComment = async function (idTask) {
  const inp = document.getElementById('tdCommentInput');
  const nd = inp?.value.trim();
  if (!nd) return;
  try {
    await addTaskComment(idTask, nd);
    inp.value = '';
    tdLoadComments(idTask);
  } catch (e) {
    showToast(e.message || 'Lỗi khi gửi bình luận', 'error');
  }
};

window.tdLoadFiles = async function (idTask) {
  const box = document.getElementById('tdFiles');
  if (!box) return;
  try {
    const list = await getTaskFiles(idTask);
    box.innerHTML = list.length
      ? list.map((f) => `<div style="margin:4px 0;"><a href="${escapeHtml(f.url)}" target="_blank" rel="noopener noreferrer">${escapeHtml(f.tenFile)}</a></div>`).join('')
      : '<i class="small text-muted">Chưa có tệp đính kèm.</i>';
  } catch {
    box.innerHTML = '<i class="small text-danger">Không tải được tệp</i>';
  }
};

window.tdUploadFile = async function (idTask) {
  const inp = document.getElementById('tdFileInput');
  const file = inp?.files?.[0];
  if (!file) return;
  try {
    await uploadTaskFile(idTask, file);
    inp.value = '';
    showToast('Đã đính kèm tệp vào công việc');
    tdLoadFiles(idTask);
  } catch (e) {
    showToast(e.message || 'Lỗi tải file', 'error');
  }
};

// ==========================================
// 6. CÁC FORM & HÀNH ĐỘNG DỰ ÁN (TẠO, SỬA, ĐÓNG, XÓA, THÀNH VIÊN, ĐÁNH GIÁ)
// ==========================================
window.toggleAddDocumentForm = function () {
  openModal('addDocumentModal');
};

window.handleSaveDriveDocument = async function () {
  const idDuAn = currentProject?.idDuAn;
  const so_ky_hieu = document.getElementById('docSoKyHieu')?.value.trim();
  const tieu_de = document.getElementById('docTieuDe')?.value.trim();
  const drive_url = document.getElementById('docDriveUrl')?.value.trim();
  const ghi_chu = document.getElementById('docGhiChu')?.value.trim();

  if (!tieu_de || !drive_url) {
    return showToast('Vui lòng nhập đầy đủ Tên văn kiện và Đường dẫn Google Drive!', 'error');
  }

  try {
    await addProjectDocument(idDuAn, { so_ky_hieu, tieu_de, drive_url, ghi_chu });
    document.getElementById('addDocumentForm')?.reset();
    closeModal('addDocumentModal');
    showToast('Đã gắn văn kiện Google Drive vào dự án');
    const perms = getMyProjectPermissions(currentProject);
    await loadProjectDocuments(idDuAn, perms.canManage, perms.canEditWork);
  } catch (err) {
    showToast(err.message || 'Không thể lưu liên kết văn kiện', 'error');
  }
};

window.openEditProjectModal = function (project) {
  const p = project || currentProject;
  if (!p) return showToast('Vui lòng chọn dự án cần chỉnh sửa', 'error');

  document.getElementById('edit_idDuAn').value = p.idDuAn;
  document.getElementById('edit_tenDuAn').value = p.tenDuAn || '';
  document.getElementById('edit_moTa').value = p.moTa || '';
  document.getElementById('edit_ngayBD').value = p.ngayBD ? String(p.ngayBD).substring(0, 10) : '';
  document.getElementById('edit_ngayKT').value = p.ngayKT ? String(p.ngayKT).substring(0, 10) : '';
  document.getElementById('edit_trangThai').value = p.trangThai || 'not_started';

  openModal('editProjectModal');
};

window.openAddMemberModal = function () {
  const form = document.getElementById('memberForm');
  if (form) form.reset();
  const hidden = document.getElementById('memberUserId');
  if (hidden) hidden.value = '';
  openModal('memberModal');
};

window.openReviewModal = function (idUser, userName) {
  const form = document.getElementById('reviewForm');
  if (form) form.reset();
  document.getElementById('reviewTargetUserId').value = idUser;
  document.getElementById('reviewTargetUserName').innerText = userName || `User #${idUser}`;
  openModal('reviewModal');
};

export async function updateProject(idDuAn, projectData) {
  const res = await fetch(`/api/projects/${idDuAn}`, {
    method: 'PUT',
    headers: { 'Content-Type': 'application/json' },
    body: JSON.stringify(projectData)
  });

  const text = await res.text();
  let data = {};
  try { data = JSON.parse(text); } catch { data = { message: text }; }

  if (!res.ok) {
    throw new Error(data.message || 'Cập nhật dự án thất bại');
  }
  return data;
}

window.handleCloseProject = async function (idDuAn) {
  if (!confirm('Xác nhận đánh dấu Hoàn thành dự án này? Sau khi hoàn thành, các thành viên có thể đánh giá lẫn nhau.')) return;
  try {
    await closeProjectApi(idDuAn);
    showToast('Dự án đã chuyển sang trạng thái Hoàn thành!');
    await loadProjects();
    await window.selectProject(idDuAn, true);
  } catch (err) {
    showToast(err.message || 'Không thể đóng dự án', 'error');
  }
};

window.handleDeleteProject = async function (idDuAn) {
  if (!confirm('Bạn có chắc chắn muốn xóa dự án này? Thao tác không thể hoàn tác!')) return;
  try {
    const res = await fetch(`/api/projects/${idDuAn}`, { method: 'DELETE' });
    if (res.ok) {
      currentProject = null;
      document.getElementById('projectDetailPanel').innerHTML = `
        <div class="empty-state"><p>Vui lòng chọn một dự án từ danh sách bên trái để xem chi tiết.</p></div>
      `;
      showToast('Đã xóa dự án thành công');
      await loadProjects();
    } else {
      const msg = await res.text();
      showToast(msg || 'Không thể xóa dự án.', 'error');
    }
  } catch (err) {
    console.error(err);
  }
};

window.handleRemoveMember = async function (idUser, projectId) {
  if (!confirm('Bạn có chắc muốn xóa thành viên này khỏi dự án?')) return;
  try {
    const res = await removeMember(projectId, idUser);
    if (res.ok) {
      showToast('Đã xóa thành viên khỏi dự án');
      await window.selectProject(projectId, true);
      loadProjects();
    } else {
      showToast('Không thể xóa thành viên.', 'error');
    }
  } catch (err) {
    console.error(err);
  }
};

window.handleLeaveProject = async function (idDuAn) {
  if (!confirm('Bạn có chắc chắn muốn rút khỏi dự án này?')) return;
  try {
    const res = await fetch(`/api/projects/${idDuAn}/leave`, { method: 'POST' });
    if (res.ok) {
      currentProject = null;
      document.getElementById('projectDetailPanel').innerHTML = `
        <div class="empty-state"><p>Bạn đã rút khỏi dự án thành công.</p></div>
      `;
      showToast('Bạn đã rời khỏi dự án');
      await loadProjects();
    } else {
      const msg = await res.text();
      showToast(msg || 'Không thể rút khỏi dự án.', 'error');
    }
  } catch (err) {
    console.error(err);
  }
};

function initFormEvents() {
  // 1. Tạo dự án mới (createProjectNon_TT trả JSON { idDuAn, message })
  const formProject = document.getElementById('formCreateProject');
  if (formProject) {
    formProject.addEventListener('submit', async (e) => {
      e.preventDefault();
      const editId = document.getElementById('editProjectId')?.value;
      const data = {
        tenDuAn: document.getElementById('tenDuAn').value.trim(),
        moTa: document.getElementById('moTa').value.trim(),
        ngayBD: document.getElementById('ngayBD').value || null,
        ngayKT: document.getElementById('ngayKT').value || null,
        trangThai: document.getElementById('trangThai').value
      };

      if (data.ngayBD && data.ngayKT && data.ngayBD > data.ngayKT) {
        return showToast('Ngày kết thúc không được nhỏ hơn ngày bắt đầu!', 'error');
      }

      try {
        if (editId) {
          await updateProject(editId, data);
          closeModal('createProjectModal');
          showToast('Đã cập nhật thông tin dự án!');
          await loadProjects();
          await window.selectProject(Number(editId), true);
        } else {
          const result = await createProjectNon_TT(data);
          closeModal('createProjectModal');
          formProject.reset();
          showToast(result.message || 'Tạo dự án mới thành công!');
          await loadProjects();
          if (result?.idDuAn) {
            await window.selectProject(Number(result.idDuAn));
          }
        }
      } catch (err) {
        showToast(err.message || 'Lỗi khi lưu thông tin dự án', 'error');
      }
    });
  }

  // 2. Sửa dự án (#formEditProject)
  const formEdit = document.getElementById('formEditProject');
  if (formEdit) {
    formEdit.addEventListener('submit', async (e) => {
      e.preventDefault();
      const idDuAn = document.getElementById('edit_idDuAn').value;
      const data = {
        tenDuAn: document.getElementById('edit_tenDuAn').value.trim(),
        moTa: document.getElementById('edit_moTa').value.trim(),
        ngayBD: document.getElementById('edit_ngayBD').value || null,
        ngayKT: document.getElementById('edit_ngayKT').value || null,
        trangThai: document.getElementById('edit_trangThai').value
      };

      if (data.ngayBD && data.ngayKT && data.ngayBD > data.ngayKT) {
        return showToast('Ngày kết thúc không được nhỏ hơn ngày bắt đầu!', 'error');
      }

      try {
        await updateProject(idDuAn, data);
        closeModal('editProjectModal');
        showToast('Cập nhật dự án thành công!');
        await loadProjects();
        await window.selectProject(Number(idDuAn), true);
      } catch (err) {
        showToast(err.message || 'Lỗi khi cập nhật dự án', 'error');
      }
    });
  }

  // 3. Thêm / Phân quyền thành viên
  const memberForm = document.getElementById('memberForm');
  if (memberForm) {
    memberForm.addEventListener('submit', async (e) => {
      e.preventDefault();
      if (!currentProject) return;

      const idUser = Number(document.getElementById('memberUserId').value);
      const vaiTro = document.getElementById('memberRole').value;
      if (!idUser) {
        return showToast('Vui lòng chọn một người dùng từ danh sách gợi ý!', 'error');
      }

      try {
        const res = await fetch(`/api/projects/${currentProject.idDuAn}/members`, {
          method: 'POST',
          headers: { 'Content-Type': 'application/json' },
          body: JSON.stringify({ idUser, vaiTro })
        });
        const text = await res.text();
        let msg = text;
        try { msg = JSON.parse(text).message || text; } catch {}

        if (res.ok) {
          closeModal('memberModal');
          showToast(msg || 'Đã thêm thành viên vào dự án');
          await window.selectProject(currentProject.idDuAn, true);
          loadProjects();
        } else {
          showToast(msg || 'Không thể cập nhật thành viên', 'error');
        }
      } catch (err) {
        console.error(err);
      }
    });
  }

  // 4. Đánh giá thành viên
  const reviewForm = document.getElementById('reviewForm');
  if (reviewForm) {
    reviewForm.addEventListener('submit', async (e) => {
      e.preventDefault();
      if (!currentProject) return;

      const targetUserId = Number(document.getElementById('reviewTargetUserId').value);
      const diem = Number(document.getElementById('reviewScore').value);
      const nhanXet = document.getElementById('reviewComment').value.trim();

      try {
        const res = await fetch(`/api/projects/${currentProject.idDuAn}/reviews`, {
          method: 'POST',
          headers: { 'Content-Type': 'application/json' },
          body: JSON.stringify({ idUserDuocDanhGia: targetUserId, diem, nhanXet })
        });

        const text = await res.text();
        let message = text;
        try { message = JSON.parse(text).message || text; } catch {}

        if (res.ok) {
          showToast(message || 'Đánh giá thành viên thành công');
          closeModal('reviewModal');
          await window.selectProject(currentProject.idDuAn, true);
        } else {
          showToast(message || 'Lỗi khi gửi đánh giá', 'error');
        }
      } catch (err) {
        console.error(err);
        showToast('Không thể kết nối tới server', 'error');
      }
    });
  }

  // 5. Tạo Task mới (kèm Độ ưu tiên & Phân công ngay lúc tạo)
  const createTaskForm = document.getElementById('createTaskForm');
  if (createTaskForm) {
    createTaskForm.addEventListener('submit', async (e) => {
      e.preventDefault();
      if (!currentProject) return showToast('Chưa chọn dự án!', 'error');

      const tenTask = document.getElementById('taskName').value.trim();
      const deadLineInput = document.getElementById('taskDeadline').value;
      const trangThai = document.getElementById('taskStatus').value;
      const uuTien = document.getElementById('taskPriority')?.value || 'Thap';
      const moTa = document.getElementById('taskDesc').value.trim();
      const idUsers = [...document.querySelectorAll('#createTaskAssignees input[type=checkbox]:checked')].map((c) => Number(c.value));
      const deadLine = deadLineInput ? deadLineInput.replace('T', ' ') + ':00' : null;

      try {
        const res = await fetch('/api/tasks', {
          method: 'POST',
          headers: { 'Content-Type': 'application/json; charset=utf-8' },
          body: JSON.stringify({
            idDuAn: currentProject.idDuAn,
            tenTask,
            moTa,
            deadLine,
            trangThai,
            uuTien,
            idUsers
          })
        });

        const text = await res.text();
        let payload = {};
        try { payload = JSON.parse(text); } catch { payload = { message: text }; }

        if (res.ok) {
          closeModal('createTaskModal');
          createTaskForm.reset();
          showToast('Đã tạo công việc mới!');
          await window.selectProject(currentProject.idDuAn, true);
          loadProjects();
        } else {
          showToast(payload.message || 'Lỗi khi tạo công việc', 'error');
        }
      } catch (err) {
        console.error('Lỗi khi tạo task:', err);
      }
    });
  }

  // 6. Đăng tin tuyển dụng từ dự án
  const formCreateRecruitment = document.getElementById('createRecruitmentForm');
  if (formCreateRecruitment) {
    formCreateRecruitment.addEventListener('submit', async (e) => {
      e.preventDefault();
      if (!currentProject) return showToast('Vui lòng chọn dự án trước!', 'error');

      const data = {
        idDuAn: currentProject.idDuAn,
        tieuDe: document.getElementById('recruitmentTitle').value.trim(),
        yeuCau: document.getElementById('recruitmentRequirements').value.trim(),
        hanNop: document.getElementById('recruitmentDeadline').value || null,
        trangThai: document.getElementById('recruitmentStatus').value
      };

      try {
        await createRecruitment(data);
        showToast('Đăng tin tuyển dụng thành công!');
        closeModal('recruitmentModal');
        formCreateRecruitment.reset();
        activeTab = 'recruitments';
        await window.selectProject(currentProject.idDuAn, true);
      } catch (err) {
        showToast(err.message || 'Lỗi khi đăng tin tuyển dụng', 'error');
      }
    });
  }
}

// ==========================================
// 7. AUTOCOMPLETE TÌM NGƯỜI DÙNG ĐỂ THÊM VÀO DỰ ÁN
// ==========================================
function initUserSearchAutocomplete() {
  let searchTimeout = null;
  const searchInput = document.getElementById('searchUserName');
  const resultsContainer = document.getElementById('userSearchResults');
  const hiddenInput = document.getElementById('memberUserId');
  if (!searchInput || !resultsContainer || !hiddenInput) return;

  searchInput.addEventListener('input', (e) => {
    const keyword = e.target.value.trim();
    hiddenInput.value = '';

    if (keyword.length < 2) {
      resultsContainer.style.display = 'none';
      return;
    }

    clearTimeout(searchTimeout);
    searchTimeout = setTimeout(async () => {
      try {
        const res = await fetch(`/api/users/search?q=${encodeURIComponent(keyword)}`);
        if (!res.ok) return;
        const users = await res.json();

        const existingIds = (currentProject?.thanhVien || []).map((m) => Number(m.idUser));
        const filteredUsers = users.filter((u) => !existingIds.includes(Number(u.idUser)));

        resultsContainer.innerHTML = filteredUsers.length === 0
          ? `<li style="padding: 8px 12px; color: #888;">Không tìm thấy người dùng phù hợp</li>`
          : filteredUsers.map((u) => `
              <li class="search-item" data-id="${u.idUser}" data-name="${escapeHtml(u.userName)}"
                  style="padding: 8px 12px; cursor: pointer; border-bottom: 1px solid #eee;">
                <strong>${escapeHtml(u.userName)}</strong> <small style="color:#666;">(${escapeHtml(u.email || '')})</small>
              </li>
            `).join('');

        resultsContainer.style.display = 'block';
      } catch (err) {
        console.error('Lỗi tìm kiếm người dùng:', err);
      }
    }, 300);
  });

  resultsContainer.addEventListener('click', (e) => {
    const item = e.target.closest('.search-item');
    if (!item) return;
    hiddenInput.value = item.getAttribute('data-id');
    searchInput.value = item.getAttribute('data-name');
    resultsContainer.style.display = 'none';
  });

  document.addEventListener('click', (e) => {
    const container = document.querySelector('.user-search-container');
    if (container && !container.contains(e.target)) {
      resultsContainer.style.display = 'none';
    }
  });
}

async function fetchTasksByProject(idDuAn) {
  try {
    const res = await fetch(`/api/project/${idDuAn}/tasks`);
    if (!res.ok) return [];
    return await res.json();
  } catch (err) {
    console.error('Lỗi khi tải danh sách task:', err);
    return [];
  }
}
