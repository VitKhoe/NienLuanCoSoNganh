// Điểm khởi động của trang chủ: nối các chức năng lại với nhau

import { initModals } from './ui.js';
import { initNavbar } from './navbar.js';
import { ensureLoggedIn , getProjectDetail} from './api.js';
import { fetchProjects, createProjectNon_TT} from './api.js';

// import { getProjectDetail } from './project-detail.js'; // Hàm hiển thị chi tiết (nếu có)

let allProjects = []; // Lưu trữ danh sách gốc để hỗ trợ tìm kiếm client-side
let activeProjectId = null;

const STATUS_META = {
  not_started: {
    label: 'Chưa bắt đầu',
    badgeClass: 'bg-warning bg-opacity-25 text-dark border border-warning border-opacity-50'
  },
  in_progress: {
    label: 'Đang thực hiện',
    badgeClass: 'bg-primary bg-opacity-10 text-primary border border-primary border-opacity-25'
  },
  completed: {
    label: 'Hoàn thành',
    badgeClass: 'bg-success bg-opacity-10 text-success border border-success border-opacity-25'
  }
};

function getStatusMeta(status) {
  return STATUS_META[status] || {
    label: status || 'Khác',
    badgeClass: 'bg-secondary bg-opacity-10 text-secondary border border-secondary border-opacity-25'
  };
}

// 1. Hàm gọi API lấy danh sách dự án
// export async function fetchProjects() {
//   const projectListEl = document.getElementById('projectList');
//   if (!projectListEl) return;

//   try {
//     const response = await request('/api/projects', { method: 'GET' });
//     allProjects = await response.json();

//     renderProjectList(allProjects);
//   } catch (error) {
//     console.error('Lỗi tải danh sách dự án:', error);
//     projectListEl.innerHTML = `<li class="error-text">Không thể tải danh sách dự án.</li>`;
//   }
// }
export function listenButton(elementId, handler) {
  const button = document.getElementById(elementId);
  
  if (!button) {
    console.warn(`Không tìm thấy nút với ID: "${elementId}"`);
    return;
  }

  button.addEventListener('click', async (event) => {
    try {
      await handler(event);
    } catch (error) {
      console.error('Lỗi khi bấm nút:', error);
    }
  });
}
function getValue(id) {
  return document.getElementById(id).value.trim();
}
export function initProjectForm(idEl) {
  const form = document.getElementById(idEl);
  if (!form) return;

  form.addEventListener('submit', async (e) => {
    e.preventDefault();

    const tenDuAn = getValue('tenDuAn');
    if (!tenDuAn) {
      alert('Vui lòng nhập tên dự án!');
      return;
    }

    // Gom dữ liệu dự án + tin tuyển dụng đi kèm
    const payload = {
      tenDuAn,
      moTa: getValue('moTa'),
      ngayBD: getValue('ngayBD') || null,
      ngayKT: getValue('ngayKT') || null,
      trangThai: getValue('trangThai')
    };
    try {
      await createProjectNon_TT(payload);
      alert('Tạo dự án và đăng tin tuyển dụng thành công!');
      form.reset();
// tải lại để hiện tin tuyển dụng mới
      window.location.reload();
    } catch (error) {
      console.error('Lỗi khi gửi dữ liệu:', error);
      alert(errorMessage(error));
    }
  });
}
// 2. Hàm render danh sách dự án ra HTML
export async function renderProjectList(projects) {
  const projectListEl = document.getElementById('projectList');
  if (!projectListEl) return;

  const countBadge = document.getElementById('projectCountBadge');
  if (countBadge) {
    countBadge.textContent = String(projects.length);
  }

  if (projects.length === 0) {
    projectListEl.innerHTML = `
      <li class="text-center text-secondary small py-5 px-3 bg-light rounded-3 border">
        Không tìm thấy dự án nào.
      </li>
    `;
    return;
  }

  projectListEl.innerHTML = projects.map(p => {
    const statusMeta = getStatusMeta(p.trangThai);
    const isActive = activeProjectId !== null && String(p.idDuAn) === String(activeProjectId);
    const activeClasses = isActive ? 'is-active border-primary bg-primary bg-opacity-10' : '';

    return `
      <li class="project-item border rounded-3 p-3 ${activeClasses}" role="button" data-id="${escapeHtml(p.idDuAn)}">
        <div class="d-flex justify-content-between align-items-start gap-2 mb-2">
          <h6 class="fw-bold text-dark mb-0 text-break">${escapeHtml(p.tenDuAn || '')}</h6>
          <span class="badge rounded-pill ${statusMeta.badgeClass} flex-shrink-0">
            ${escapeHtml(statusMeta.label)}
          </span>
        </div>
        <div class="small text-secondary mb-1">
          Tạo bởi: <span class="fw-semibold text-dark">${escapeHtml(p.userName || 'Chưa rõ')}</span>
        </div>
        <p class="small text-secondary mb-0 text-truncate">${escapeHtml(p.moTa || 'Không có mô tả')}</p>
      </li>
    `;
  }).join('');
}

// 3. Khởi tạo sự kiện Tìm kiếm (Search Box)
export function initProjectSearch() {
  const searchInput = document.getElementById('searchProjectInput');
  if (!searchInput) return;

  searchInput.addEventListener('input', (e) => {
    const keyword = e.target.value.toLowerCase().trim();

    // Lọc dự án theo Tên hoặc Mô tả
    const filteredProjects = allProjects.filter(p => 
      p.tenDuAn.toLowerCase().includes(keyword) || 
      (p.moTa && p.moTa.toLowerCase().includes(keyword))
    );

    renderProjectList(filteredProjects);
  });
}

// Hàm hỗ trợ escape HTML tránh lỗi XSS
function escapeHtml(str) {
  return String(str ?? '')
    .replace(/&/g, '&amp;')
    .replace(/</g, '&lt;')
    .replace(/>/g, '&gt;')
    .replace(/"/g, '&quot;')
    .replace(/'/g, '&#39;');
}

export function renderProjectDetail(projectData) {
  const currentUserId = localStorage.currentUserId;
  const detailPanel = document.getElementById('projectDetailPanel');
  if (!detailPanel || !projectData) return;

  const members = projectData.thanhVien || [];
  const statusInfo = getStatusMeta(projectData.trangThai);

  // Định dạng ngày tháng
  const formatDate = (dateStr) => {
    if (!dateStr) return 'Chưa thiết lập';
    const date = new Date(dateStr);
    return date.toLocaleDateString('vi-VN');
  };

  const isMember = members.some(m => Number(m.idUser) === Number(currentUserId)) || 
                   Number(projectData.idUserTao) === Number(currentUserId);

  const membersHtml = members.length > 0 
    ? members.map(m => {
        const roleMeta = m.vaiTro === 'quan_ly'
          ? { label: 'Quản lý', badgeClass: 'bg-primary text-white' }
          : (m.vaiTro === 'nhan_vien'
              ? { label: 'Nhân viên', badgeClass: 'bg-primary bg-opacity-10 text-primary border border-primary border-opacity-25' }
              : { label: 'Khách', badgeClass: 'bg-secondary bg-opacity-10 text-secondary border border-secondary border-opacity-25' });

        const avatarUrl = m.avatar;
        const initial = (m.tenThanhVien || '?').trim().charAt(0).toUpperCase();
        const avatarHtml = (avatarUrl != null && String(avatarUrl).trim() !== '')
          ? `<img src="${escapeHtml(avatarUrl)}" alt="${escapeHtml(m.tenThanhVien || '')}" class="rounded-circle object-fit-cover border flex-shrink-0" style="width: 40px; height: 40px;" />`
          : `<div class="rounded-circle bg-primary bg-opacity-10 text-primary fw-bold d-flex align-items-center justify-content-center border border-primary border-opacity-25 flex-shrink-0" style="width: 40px; height: 40px;">${escapeHtml(initial)}</div>`;

        return `
          <li class="list-group-item d-flex justify-content-between align-items-center gap-3 py-3 px-3 member-item">
            <div class="d-flex align-items-center gap-3 overflow-hidden">
              ${avatarHtml}
              <span class="fw-semibold text-dark text-truncate member-name">${escapeHtml(m.tenThanhVien || '')}</span>
            </div>
            <span class="member-role badge rounded-pill ${roleMeta.badgeClass} px-3 py-2 fw-semibold flex-shrink-0">${escapeHtml(roleMeta.label)}</span>
          </li>
        `;
      }).join('')
    : '<li class="list-group-item text-center text-secondary py-4 small">Chưa có thành viên nào trong dự án này.</li>';

  // Render HTML chi tiết dự án (Thuần Bootstrap 5)
  detailPanel.innerHTML = `
    <div class="card border shadow-sm rounded-4 mb-0 bg-white overflow-hidden">
      <div class="card-header bg-white border-bottom p-4">
        <div class="d-flex flex-column flex-md-row justify-content-between align-items-md-start gap-3">
          <div>
            <div class="d-flex flex-wrap align-items-center gap-2 mb-2">
              <h3 class="h4 fw-bold text-dark mb-0 text-break">${escapeHtml(projectData.tenDuAn || '')}</h3>
              <span class="badge rounded-pill ${statusInfo.badgeClass} px-3 py-2">${escapeHtml(statusInfo.label)}</span>
            </div>
            <div class="text-secondary small">
              Tạo bởi: <strong class="text-dark">${escapeHtml(projectData.tenNguoiTao || '')}</strong>
            </div>
          </div>

          <div class="join-action-group flex-shrink-0">
            ${isMember 
              ? `<span class="badge rounded-pill bg-success bg-opacity-10 text-success border border-success border-opacity-25 px-3 py-2 fw-semibold">✓ Bạn là thành viên</span>`
              : `<button type="button" class="btn btn-primary px-4 py-2 fw-semibold shadow-sm me-0" id="btnRequestJoinProject" data-id="${escapeHtml(projectData.idDuAn)}">
                   Xin tham gia dự án
                 </button>`
            }
          </div>
        </div>
      </div>

      <div class="card-body p-4">
        <div class="row row-cols-1 row-cols-sm-3 g-3 mb-4">
          <div class="col">
            <div class="p-3 rounded-3 bg-light border h-100">
              <div class="text-secondary small fw-medium mb-1">Ngày bắt đầu</div>
              <div class="fw-bold text-dark">${escapeHtml(formatDate(projectData.ngayBD))}</div>
            </div>
          </div>
          <div class="col">
            <div class="p-3 rounded-3 bg-light border h-100">
              <div class="text-secondary small fw-medium mb-1">Ngày kết thúc</div>
              <div class="fw-bold text-dark">${escapeHtml(formatDate(projectData.ngayKT))}</div>
            </div>
          </div>
          <div class="col">
            <div class="p-3 rounded-3 bg-light border h-100">
              <div class="text-secondary small fw-medium mb-1">Quy mô nhân sự</div>
              <div class="fw-bold text-dark">${escapeHtml(members.length)} thành viên</div>
            </div>
          </div>
        </div>

        <div class="mb-4">
          <h6 class="fw-bold text-uppercase text-secondary small mb-2">Mô tả dự án</h6>
          <div class="p-3 rounded-3 bg-light border text-dark">
            <p class="mb-0 text-break">${escapeHtml(projectData.moTa || 'Không có mô tả cho dự án này.')}</p>
          </div>
        </div>

        <div class="members-section">
          <div class="d-flex justify-content-between align-items-center mb-3">
            <h5 class="h6 fw-bold text-uppercase text-secondary mb-0">Danh sách Thành viên (${escapeHtml(members.length)})</h5>
          </div>
          <div class="border rounded-3 overflow-hidden">
            <ul class="list-group list-group-flush mb-0 member-list overflow-auto" style="max-height: 360px;">
              ${membersHtml}
            </ul>
          </div>
        </div>
      </div>
    </div>
  `;

  if (!isMember) {
    const btnJoin = document.getElementById('btnRequestJoinProject');
    if (btnJoin) {
      btnJoin.addEventListener('click', async() => {
        if (!confirm(`Bạn muốn gửi yêu cầu tham gia dự án "${projectData.tenDuAn}"?`)) return;

        try {
          btnJoin.disabled = true;
          btnJoin.textContent = 'Đang gửi...';

          const res = await fetch(`/api/projects/${projectData.idDuAn}/join-request`, {
            method: 'POST',
            headers: { 'Content-Type': 'application/json' }
          });

          const result = await res.json();

          if (res.ok) {
            alert('Đã gửi tin nhắn xin tham gia cho chủ dự án!');
            btnJoin.textContent = 'Đã gửi yêu cầu';
          } else {
            alert(result.message || 'Gửi yêu cầu thất bại');
            btnJoin.disabled = false;
            btnJoin.textContent = 'Xin tham gia dự án';
          }
        } catch (err) {
          console.error('Lỗi kết nối:', err);
          alert('Không thể kết nối đến máy chủ');
          btnJoin.disabled = false;
          btnJoin.textContent = 'Xin tham gia dự án';
        }
      });
    }
  }
}

// 4. Hàm khởi chạy trang WorkSpaces
export async function initProjectModule() {
  const projectListEl = document.getElementById('projectList');
  if (!projectListEl) return;
  try {
    const response = await fetchProjects();
    allProjects = response;
    renderProjectList(allProjects);
    const projectDetail = document.getElementById('projectList');
    projectDetail.addEventListener('click', async (e) => {
      const projectItem = e.target.closest('.project-item');
      if (!projectItem) return;
      projectDetail.querySelectorAll('.project-item').forEach((item) => {
        item.classList.remove('is-active', 'border-primary', 'bg-primary', 'bg-opacity-10');
      });
      projectItem.classList.add('is-active', 'border-primary', 'bg-primary', 'bg-opacity-10');
      const projectId = projectItem.dataset.id;
      activeProjectId = projectId;
      const projectData = await getProjectDetail(projectId);
      if (!projectData) return;
      renderProjectDetail(projectData);
    });

  } catch (error) {
    console.error('Lỗi tải danh sách dự án:', error);
    projectListEl.innerHTML = `<li class="alert alert-danger mb-0 small text-center">Không thể tải danh sách dự án.</li>`;
  }
  initProjectSearch();
}

// Khởi chạy khi load xong DOM
document.addEventListener('DOMContentLoaded', initProjectModule);

// type="module" tự chạy sau khi trang đã được đọc xong nên gọi thẳng được

initNavbar();
initModals();
// initProjectModule();
initProjectForm('formCreateProject')
// Chưa đăng nhập thì chuyển về trang đăng nhập
ensureLoggedIn().catch((error) => console.error('Lỗi kiểm tra đăng nhập:', error));