import { HttpError, sendJson, readJson } from '../utils/helpers.js';
import db from '../models/db.js';
import { requireUser } from '../utils/session.js';
import { readObject, cleanString, toId } from '../utils/validate.js';
import { notify, logActivity } from '../utils/notify.js';

async function canManageProjectRecruitment(idDuAn, creatorId, idUser) {
  if (Number(creatorId) === Number(idUser)) return true;
  const [proj] = await db.query('SELECT idUserTao FROM duan WHERE idDuAn = ?', [idDuAn]);
  if (proj.length > 0 && Number(proj[0].idUserTao) === Number(idUser)) return true;
  const [mem] = await db.query(
    "SELECT 1 FROM thanhvienduan WHERE idDuAn = ? AND idUser = ? AND vaiTro = 'quan_ly'",
    [idDuAn, idUser]
  );
  return mem.length > 0;
}

export async function createProjectRecruitments(req, res, params) {
  // 1. Lấy idDuAn từ URL param (:id)
  const idDuAn = params.id;
  
  // 2. Lấy idUser của người đăng từ session
  const idUser = requireUser(req);

  // 3. Lấy body đã được parse JSON
  const data = await readJson(req); 
  const { tieuDe, yeuCau, hanNop, trangThai } = data || {};

  // 4. Kiểm tra các trường dữ liệu bắt buộc theo DB schema
  if (!idDuAn) {
    return sendJson(res, 400, { message: 'Thiếu thông tin idDuAn' });
  }

  const allowed = await canManageProjectRecruitment(Number(idDuAn), 0, idUser);
  if (!allowed) {
    return sendJson(res, 403, { message: 'Chỉ Quản lý dự án mới được đăng tin tuyển dụng' });
  }

  if (!tieuDe || !tieuDe.trim() || !yeuCau || !yeuCau.trim()) {
    return sendJson(res, 400, { message: 'Tiêu đề và yêu cầu công việc không được để trống' });
  }

  try {
    // 5. INSERT vào bảng `tintuyendung`
    const [result] = await db.query(
      `INSERT INTO tintuyendung (idUser, idDuAn, tieuDe, yeuCau, hanNop, trangThai) 
       VALUES (?, ?, ?, ?, ?, ?)`,
      [
        idUser, 
        Number(idDuAn),
        tieuDe.trim(),
        yeuCau.trim(),
        hanNop || null,
        trangThai || 'in_progress'
      ]
    );

    await logActivity(idUser, `Đăng tin tuyển dụng "${tieuDe.trim()}"`, Number(idDuAn));

    return sendJson(res, 201, {
      success: true,
      message: 'Tạo tin tuyển dụng thành công',
      idTinTuyen: result.insertId
    });

  } catch (err) {
    console.error('Lỗi createProjectRecruitments:', err);
    return sendJson(res, 500, { message: 'Lỗi máy chủ khi tạo tin tuyển dụng' });
  }
}

// 13. Ứng tuyển vào tin tuyển dụng
export async function applyRecruitment(req, res, params) {
  const idUser = requireUser(req);
  const idTinTuyen = toId(params.id, 'ID tin tuyển dụng không hợp lệ');
  const loiNhan = cleanString((await readObject(req)).loiNhan) || null;

  const [tin] = await db.query('SELECT idUser FROM tintuyendung WHERE idTinTuyen = ?', [idTinTuyen]);
  if (tin.length === 0) throw new HttpError(404, 'Không tìm thấy tin tuyển dụng');
  if (tin[0].idUser === idUser) throw new HttpError(400, 'Bạn là người đăng tin, không thể tự ứng tuyển');

  const [dup] = await db.query('SELECT idUngTuyen FROM ungtuyen WHERE idTinTuyen = ? AND idUser = ?', [idTinTuyen, idUser]);
  if (dup.length > 0) throw new HttpError(409, 'Bạn đã ứng tuyển tin này rồi');

  const [r] = await db.query('INSERT INTO ungtuyen (idTinTuyen, idUser, loiNhan, trangThai) VALUES (?, ?, ?, "Pending")', [idTinTuyen, idUser, loiNhan]);
  sendJson(res, 201, { success: true, idUngTuyen: r.insertId, message: 'Đã nộp đơn ứng tuyển' });
}

// 14. Danh sách đơn ứng tuyển (người đăng tin hoặc quản lý dự án được xem)
export async function listApplications(req, res, params) {
  const idUser = requireUser(req);
  const idTinTuyen = toId(params.id, 'ID tin tuyển dụng không hợp lệ');
  const [tin] = await db.query('SELECT idUser, idDuAn FROM tintuyendung WHERE idTinTuyen = ?', [idTinTuyen]);
  if (tin.length === 0) throw new HttpError(404, 'Không tìm thấy tin tuyển dụng');
  if (!(await canManageProjectRecruitment(tin[0].idDuAn, tin[0].idUser, idUser))) {
    throw new HttpError(403, 'Bạn không có quyền xem đơn ứng tuyển');
  }

  const [rows] = await db.query(
    `SELECT ug.idUngTuyen, ug.idUser, ug.loiNhan, ug.trangThai, ug.NgayNop,
            COALESCE(NULLIF(h.HovaTen, ''), u.userName) AS tenNguoiDung, u.email
     FROM ungtuyen ug
     JOIN user u ON u.idUser = ug.idUser
     LEFT JOIN hoso h ON h.idUser = ug.idUser
     WHERE ug.idTinTuyen = ? ORDER BY ug.idUngTuyen DESC`,
    [idTinTuyen]
  );
  sendJson(res, 200, rows);
}

// 14. Duyệt / Từ chối đơn (body { trangThai: 'Accepted' | 'Rejected' })
export async function reviewApplication(req, res, params) {
  const idUser = requireUser(req);
  const idUngTuyen = toId(params.id, 'ID đơn không hợp lệ');
  const trangThai = cleanString((await readObject(req)).trangThai);
  if (!['Accepted', 'Rejected'].includes(trangThai)) throw new HttpError(400, 'Trạng thái không hợp lệ (Accepted/Rejected)');

  const [apps] = await db.query(
    `SELECT ug.idUngTuyen, ug.idUser AS applicantId, t.idDuAn, t.idUser AS creatorId, t.tieuDe
     FROM ungtuyen ug
     JOIN tintuyendung t ON t.idTinTuyen = ug.idTinTuyen
     WHERE ug.idUngTuyen = ?`,
    [idUngTuyen]
  );
  if (apps.length === 0) throw new HttpError(404, 'Không tìm thấy đơn ứng tuyển');

  const app = apps[0];
  if (!(await canManageProjectRecruitment(app.idDuAn, app.creatorId, idUser))) {
    throw new HttpError(403, 'Bạn không có quyền duyệt đơn ứng tuyển này');
  }

  await db.query('UPDATE ungtuyen SET trangThai = ? WHERE idUngTuyen = ?', [trangThai, idUngTuyen]);

  if (trangThai === 'Accepted') {
    await db.query(
      "INSERT IGNORE INTO thanhvienduan (idDuAn, idUser, vaiTro) VALUES (?, ?, 'nhan_vien')",
      [app.idDuAn, app.applicantId]
    );
    await notify(app.applicantId, `Đơn ứng tuyển "${app.tieuDe}" đã được duyệt! Bạn đã trở thành thành viên dự án.`, '/pj_detail.html');
    await logActivity(idUser, `Duyệt ứng viên #${app.applicantId} vào dự án từ tin "${app.tieuDe}"`, app.idDuAn);
  } else {
    await notify(app.applicantId, `Đơn ứng tuyển "${app.tieuDe}" chưa phù hợp ở đợt này.`);
  }

  sendJson(res, 200, {
    success: true,
    addedToProject: trangThai === 'Accepted',
    message: trangThai === 'Accepted' ? 'Đã duyệt đơn và thêm ứng viên vào dự án' : 'Đã từ chối đơn'
  });
}

// 15. Lưu tin tuyển dụng
export async function saveRecruitment(req, res, params) {
  const idUser = requireUser(req);
  const idTinTuyen = toId(params.id, 'ID tin tuyển dụng không hợp lệ');
  await db.query('INSERT IGNORE INTO luu_tin (idUser, idTinTuyen) VALUES (?, ?)', [idUser, idTinTuyen]);
  sendJson(res, 200, { saved: true, message: 'Đã lưu tin' });
}

export async function unsaveRecruitment(req, res, params) {
  const idUser = requireUser(req);
  const idTinTuyen = toId(params.id, 'ID tin tuyển dụng không hợp lệ');
  await db.query('DELETE FROM luu_tin WHERE idUser = ? AND idTinTuyen = ?', [idUser, idTinTuyen]);
  sendJson(res, 200, { saved: false, message: 'Đã bỏ lưu tin' });
}

// Gợi ý ứng viên phù hợp theo kỹ năng (kết hợp cả nhan_su_ky_nang và chuyenmon, loại trừ thành viên đã thuộc dự án)
export async function suggestCandidates(req, res, params) {
  const idTinTuyen = toId(params.id, 'ID tin tuyển dụng không hợp lệ');
  const [tin] = await db.query('SELECT idDuAn, yeuCau FROM tintuyendung WHERE idTinTuyen = ?', [idTinTuyen]);
  if (tin.length === 0) throw new HttpError(404, 'Không tìm thấy tin tuyển dụng');
  const yeuCau = (tin[0].yeuCau || '').toLowerCase();
  const idDuAn = tin[0].idDuAn;

  const [rows] = await db.query(
    `SELECT u.idUser,
            COALESCE(NULLIF(h.HovaTen, ''), u.userName) AS tenNguoiDung,
            GROUP_CONCAT(DISTINCT sk.tenKyNang SEPARATOR '|') AS kyNang
     FROM (
       SELECT h2.idUser, c.tenKyNang
       FROM chuyenmon c
       JOIN hoso h2 ON h2.idHoSo = c.idHoSo
       UNION
       SELECT nskn.idUser, kn.tenKyNang
       FROM nhan_su_ky_nang nskn
       JOIN ky_nang kn ON kn.idKyNang = nskn.idKyNang
     ) sk
     JOIN user u ON u.idUser = sk.idUser
     LEFT JOIN hoso h ON h.idUser = u.idUser
     WHERE u.idUser NOT IN (SELECT tv.idUser FROM thanhvienduan tv WHERE tv.idDuAn = ?)
     GROUP BY u.idUser, h.HovaTen, u.userName`,
    [idDuAn]
  );

  const candidates = rows
    .map((r) => {
      const kyNang = (r.kyNang || '').split('|').filter(Boolean);
      const kyNangKhop = kyNang.filter((s) => yeuCau.includes(s.toLowerCase()));
      return { idUser: r.idUser, tenNguoiDung: r.tenNguoiDung, kyNang, soKyNangKhop: kyNangKhop.length, kyNangKhop };
    })
    .filter((c) => c.soKyNangKhop > 0)
    .sort((a, b) => b.soKyNangKhop - a.soKyNangKhop);

  sendJson(res, 200, candidates);
}