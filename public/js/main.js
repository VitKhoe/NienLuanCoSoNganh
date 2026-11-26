// Điểm khởi động của trang chủ: nối các chức năng lại với nhau

import { initModals, openModal, closeModal } from './ui.js';
import { initNavbar } from './navbar.js';
import { ensureLoggedIn } from './api.js';
import { loadPosts, initPostForm } from './posts.js';
import { initProjectForm } from './projects.js';


// type="module" tự chạy sau khi trang đã được đọc xong nên gọi thẳng được
initModals();
initNavbar();
initPostForm();
initProjectForm();
loadPosts();
function renderAvatar(avatar, name) {
  const textContent = (name || '?').trim().charAt(0).toUpperCase();
  // Chỉ tải ảnh khi là URL hợp lệ (http/https) hoặc đường dẫn uploads;
  // bỏ qua tên file placeholder như "link_avatar_admin.jpg" để tránh lỗi 404.
  if (!avatar || !/^(https?:\/\/|\/uploads\/)/i.test(avatar)) return;
  try{
    const img = '<img alt="Avatar" src="' + avatar + '">';
    return img;
  }catch (error){
    return textContent;
  }
}
export function openImageModal(imageSrc) {
  const lightboxImg = document.getElementById('lightboxImage');
  if (lightboxImg) {
    lightboxImg.src = imageSrc;
  }

  const modalEl = document.getElementById('imageLightboxModal');
  if (modalEl && typeof bootstrap !== 'undefined' && !bootstrap.Modal.getInstance(modalEl)) {
    new bootstrap.Modal(modalEl); // Tạo sẵn instance để hàm openModal của bạn tìm thấy
  }

  openModal('imageLightboxModal');
}

window.openImageModal = openImageModal;
export async function confirmDeletePost(idPost) {
  if (!confirm('Bạn có chắc chắn muốn xóa bài viết này không?')) {
    return;
  }

  try {
    const response = await fetch(`/api/posts/${idPost}`, {
      method: 'DELETE',
      headers: {
        'Content-Type': 'application/json'
      },
      credentials: 'include' // Bắt buộc phải có để gửi kèm cookie đăng nhập
    });

    const result = await response.json();

    if (response.ok) {
      document.getElementById(`post-${idPost}`)?.remove();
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

// Chưa đăng nhập thì chuyển về trang đăng nhập
ensureLoggedIn().then((u) => {
  if (u) {
    const a = document.getElementById('composerAvatar');
    
    let initial = renderAvatar(u.avatar) || u.userName?.charAt(0) || '?';
    a.innerHTML = `${initial}`;
  }
}).catch((error) => console.error('Lỗi kiểm tra đăng nhập:', error));
window.closeModal = closeModal;
