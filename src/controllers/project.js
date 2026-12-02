import db from '../models/db.js';
import { HttpError, sendJson, readJson } from '../utils/helpers.js';
import { requireUser, getSession } from '../utils/session.js';
import { readObject, cleanString, toId, parseLimit } from '../utils/validate.js';
import { addMember } from './chat.js';
import { notify, logActivity } from '../utils/notify.js';

const MAX_NAME_LENGTH = 255;
const MAX_TEXT_LENGTH = 5000;
const VALID_STATUSES = ['not_started', 'in_progress', 'completed'];
const VALID_ROLES = ['quan_ly', 'nhan_vien', 'khach'];
const PRIVATE_PREFIX = 'private:';

function currentUserId(req) {
  return getSession(req)?.idUser ?? 0;
}

async function assertProjectExists(idDuAn) {
  const [rows] = await db.query('SELECT idDuAn, idUserTao, trangThai FROM duan WHERE idDuAn = ?', [idDuAn]);
  if (rows.length === 0) {
    throw new HttpError(404, 'Không tìm thấy dự án');
  }
  return rows[0];
}
async function getUserRole(idDuAn, idUser) {
  const [rows] = await db.query(
    'SELECT vaiTro FROM thanhvienduan WHERE idDuAn = ? AND idUser = ?',
    [idDuAn, idUser]
  );
  return rows.length > 0 ? rows[0].vaiTro : null;
}
async function requireProjectManager(idDuAn, idUser) {
  const project = await assertProjectExists(idDuAn);
  if (project.idUserTao === idUser) return project;

  const role = await getUserRole(idDuAn, idUser);
  if (role !== 'quan_ly') {
    throw new HttpError(403, 'Bạn không có quyền quản lý dự án này');
  }
  return project;
}
export async function createProject(req, res) {
  const idUser = requireUser(req);
  const data = await readObject(req);

  const tenDuAn = cleanString(data.tenDuAn);
  const trangThai = cleanString(data.trangThai) || 'not_started';
  const moTa = cleanString(data.moTa) || null;
  const ngayBD = cleanString(data.ngayBD) || null;
  const ngayKT = cleanString(data.ngayKT) || null;

  if (!tenDuAn) {
    throw new HttpError(400, 'Tên dự án không được để trống');
  }
  if (ngayBD && ngayKT && ngayBD > ngayKT) {
    throw new HttpError(400, 'Ngày kết thúc không được nhỏ hơn ngày bắt đầu');
  }

  try {
    // 1. Thêm dự án mới
    // LƯU Ý: mysql2 trả về [ResultSetHeader, FieldPacket], gán biến insertResult cho phần tử đầu tiên
    const [insertResult] = await db.query(
      `INSERT INTO duan (idUserTao, tenDuAn, moTa, ngayBD, ngayKT, trangThai)
       VALUES (?, ?, ?, ?, ?, ?)`,
      [idUser, tenDuAn, moTa, ngayBD, ngayKT, trangThai]
    );

    // Lấy ID vừa tạo
    const idDuAnVuaTao = insertResult.insertId;

    // Kiểm tra an toàn trước khi chạy câu lệnh tiếp theo
    if (!idDuAnVuaTao) {
      throw new HttpError(500, 'Không lấy được ID dự án từ database. Hãy kiểm tra lại AUTO_INCREMENT');
    }

    // 2. Thêm người tạo vào bảng thành viên dự án
    await db.query(
      `INSERT INTO thanhvienduan (idDuAn, idUser, vaiTro)
       VALUES (?, ?, ?)`,
      [idDuAnVuaTao, idUser, 'quan_ly']
    );

    await logActivity(idUser, `Tạo dự án "${tenDuAn}"`, idDuAnVuaTao);

    // 3. Trả về phản hồi cho Client
    return sendJson(res, 201, {
      message: 'Tạo dự án thành công',
      idDuAn: idDuAnVuaTao
    });

  } catch (err) {
    console.error('LỖI THỰC TẾ TẠI SERVER:', err);
    throw err;
  }
}
export async function updateProject(req, res, params) {
  const idUser = requireUser(req);
  const idDuAn = Number(params.id);
  await requireProjectManager(idDuAn, idUser);

  const data = await readObject(req);
  const tenDuAn = cleanString(data.tenDuAn);
  const moTa = cleanString(data.moTa) || null;
  const ngayBD = cleanString(data.ngayBD) || null;
  const ngayKT = cleanString(data.ngayKT) || null;
  const trangThai = cleanString(data.trangThai);

  if (!tenDuAn) {
    throw new HttpError(400, 'Tên dự án không được để trống');
  }
  if (ngayBD && ngayKT && ngayBD > ngayKT) {
    throw new HttpError(400, 'Ngày kết thúc không được nhỏ hơn ngày bắt đầu');
  }
  if (trangThai && !VALID_STATUSES.includes(trangThai)) {
    throw new HttpError(400, 'Trạng thái dự án không hợp lệ');
  }

  await db.query(
    `UPDATE duan 
     SET tenDuAn = ?, moTa = ?, ngayBD = ?, ngayKT = ?, trangThai = COALESCE(NULLIF(?, ''), trangThai)
     WHERE idDuAn = ?`,
    [tenDuAn, moTa, ngayBD, ngayKT, trangThai, idDuAn]
  );

  await logActivity(idUser, `Cập nhật thông tin dự án "${tenDuAn}"`, idDuAn);
  sendJson(res, 200, { message: 'Cập nhật dự án thành công' });
}
export async function deleteProject(req, res, params) {
  const idUser = requireUser(req);
  const idDuAn = Number(params.id);

  const project = await assertProjectExists(idDuAn);
  if (project.idUserTao !== idUser) {
    throw new HttpError(403, 'Chỉ người tạo mới có quyền xóa dự án này');
  }

  await db.query('DELETE FROM duan WHERE idDuAn = ?', [idDuAn]);
  sendJson(res, 200, { message: 'Đã xóa dự án thành công' });
}

export async function closeProject(req, res, params) {
  const idUser = requireUser(req);
  const idDuAn = Number(params.id);
  await requireProjectManager(idDuAn, idUser);

  await db.query('UPDATE duan SET trangThai = "completed" WHERE idDuAn = ?', [idDuAn]);
  await logActivity(idUser, 'Đóng / Hoàn thành dự án', idDuAn);
  sendJson(res, 200, { message: 'Đã hoàn thành/đóng dự án' });
}
export async function getProjects(req, res, params, query = new URLSearchParams()) {
  const idUser = requireUser(req);
  const onlyMine = query.get('mine') === '1' || query.get('mine') === 'true';

  const whereClause = onlyMine
    ? 'WHERE d.idUserTao = ? OR tv_me.idUser IS NOT NULL'
    : '';
  const args = onlyMine ? [idUser, idUser] : [idUser];

  const [rows] = await db.query(
    `SELECT d.idDuAn, d.tenDuAn, d.moTa, d.trangThai, d.ngayBD, d.ngayKT, d.idUserTao,
            COALESCE(NULLIF(hs.HovaTen, ''), h.userName) AS tenNguoiTao,
            h.userName,
            CASE
              WHEN d.idUserTao = ? THEN 'quan_ly'
              ELSE tv_me.vaiTro
            END AS myRole,
            (SELECT COUNT(*) FROM thanhvienduan tv WHERE tv.idDuAn = d.idDuAn) AS soThanhVien,
            (SELECT COUNT(*) FROM task t WHERE t.idDuAn = d.idDuAn) AS tongTask,
            (SELECT COUNT(*) FROM task t2 WHERE t2.idDuAn = d.idDuAn AND t2.trangThai = 'Done') AS taskHoanThanh
     FROM duan d
     LEFT JOIN user h ON d.idUserTao = h.idUser
     LEFT JOIN hoso hs ON d.idUserTao = hs.idUser
     LEFT JOIN thanhvienduan tv_me ON tv_me.idDuAn = d.idDuAn AND tv_me.idUser = ?
     ${whereClause}
     ORDER BY d.created_at DESC, d.idDuAn DESC`,
    onlyMine ? [idUser, idUser, idUser] : [idUser, idUser]
  );
  sendJson(res, 200, rows);
}
export async function getProjectDetail(req, res, params) {
  const idDuAn = Number(params.id);
  await assertProjectExists(idDuAn);
 // const idUser = requireUser(req);
  const [projects] = await db.query(
    `SELECT d.*, 
            COALESCE(NULLIF(h.HovaTen, ''), u.userName) AS tenNguoiTao,
            h.avatar AS avatarNguoiTao
     FROM duan d
     JOIN user u ON u.idUser = d.idUserTao
     LEFT JOIN hoso h ON h.idUser = d.idUserTao

     WHERE d.idDuAn = ?`,
    [idDuAn]
  );

  const [members] = await db.query(
    `SELECT 
      tv.idUser, 
      tv.vaiTro,
      COALESCE(NULLIF(h.HovaTen, ''), u.userName) AS tenThanhVien,
      h.avatar,
      (SELECT ROUND(AVG(dg.diem), 1)
       FROM danhgia_thanhvien dg
       WHERE dg.idDuAn = tv.idDuAn AND dg.idUserDuocDanhGia = tv.idUser) AS diemDanhGia,
      (SELECT dg2.nhanXet
       FROM danhgia_thanhvien dg2
       WHERE dg2.idDuAn = tv.idDuAn AND dg2.idUserDuocDanhGia = tv.idUser
       ORDER BY dg2.idNguoiDanhGia DESC LIMIT 1) AS nhanXetDanhGia,
      COALESCE(
        JSON_ARRAYAGG(
          IF(kn.idKyNang IS NOT NULL,
            JSON_OBJECT(
              'idKyNang', kn.idKyNang,
              'tenKyNang', kn.tenKyNang,
              'nhomNganh', kn.nhomNganh,
              'capDo', nskn.capDo,
              'soNamKinhNghiem', nskn.soNamKinhNghiem
            ),
            NULL
          )
        ),
        JSON_ARRAY()
      ) AS kyNangRaw
   FROM thanhvienduan tv
   JOIN user u ON u.idUser = tv.idUser
   LEFT JOIN hoso h ON h.idUser = tv.idUser
   LEFT JOIN nhan_su_ky_nang nskn ON nskn.idUser = tv.idUser
   LEFT JOIN ky_nang kn ON kn.idKyNang = nskn.idKyNang
   WHERE tv.idDuAn = ?
   GROUP BY tv.idUser, tv.vaiTro, h.HovaTen, u.userName, h.avatar
   ORDER BY FIELD(tv.vaiTro, 'quan_ly', 'nhan_vien', 'khach')`,
  [idDuAn]
  );

  const [recruitments] = await db.query(
    `SELECT t.idTinTuyen, t.idUser, t.idDuAn, t.tieuDe, t.yeuCau, t.hanNop, t.trangThai, t.created_at,
            (SELECT COUNT(*) FROM ungtuyen ug WHERE ug.idTinTuyen = t.idTinTuyen) AS soUngVien,
            (SELECT COUNT(*) FROM ungtuyen ug2 WHERE ug2.idTinTuyen = t.idTinTuyen AND ug2.trangThai = 'Pending') AS soChoDuyet
     FROM tintuyendung t
     WHERE t.idDuAn = ?
     ORDER BY t.idTinTuyen DESC`,
    [idDuAn]
  );

  sendJson(res, 200, {
    ...projects[0],
    thanhVien: members,
    tinTuyenDung: recruitments
  });
}

export async function assignMemberRole(req, res, params) {
  const currentUserId = requireUser(req);
  const idDuAn = Number(params.id);
  const project = await requireProjectManager(idDuAn, currentUserId);

  const data = await readObject(req);
  const targetUserId = toId(data.idUser, 'Mã thành viên không hợp lệ');
  const vaiTro = cleanString(data.vaiTro);

  if (!VALID_ROLES.includes(vaiTro)) {
    throw new HttpError(400, 'Vai trò không hợp lệ (cho phép: quan_ly, nhan_vien, khach)');
  }

  const [users] = await db.query('SELECT idUser, userName FROM user WHERE idUser = ?', [targetUserId]);
  if (users.length === 0) {
    throw new HttpError(404, 'Thành viên không tồn tại trong hệ thống');
  }

  await db.query(
    `INSERT INTO thanhvienduan (idDuAn, idUser, vaiTro)
     VALUES (?, ?, ?)
     ON DUPLICATE KEY UPDATE vaiTro = VALUES(vaiTro)`,
    [idDuAn, targetUserId, vaiTro]
  );

  await logActivity(currentUserId, `Phân quyền "${vaiTro}" cho ${users[0].userName}`, idDuAn);
  if (targetUserId !== currentUserId) {
    await notify(targetUserId, `Bạn được gán vai trò "${vaiTro}" trong dự án #${project.idDuAn}`, '/pj_detail.html');
  }

  sendJson(res, 200, { message: 'Cập nhật thành viên và vai trò thành công' });
}
export async function removeMember(req, res, params) {
  const data = await readJson(req);
  const currentUserId = requireUser(req);
  const idDuAn = Number(data.idDuAn);
  const targetUserId = Number(data.idUser);

  const project = await requireProjectManager(idDuAn, currentUserId);

  if (targetUserId === project.idUserTao) {
    throw new HttpError(400, 'Không thể xóa người tạo khỏi dự án');
  }

  const [result] = await db.query(
    'DELETE FROM thanhvienduan WHERE idDuAn = ? AND idUser = ?',
    [idDuAn, targetUserId]
  );

  if (result.affectedRows === 0) {
    throw new HttpError(404, 'Thành viên không có trong dự án');
  }

  await logActivity(currentUserId, `Xóa thành viên #${targetUserId} khỏi dự án`, idDuAn);
  sendJson(res, 200, { message: 'Đã xóa thành viên khỏi dự án' });
}
export async function leaveProject(req, res, params) {
  const idUser = requireUser(req);
  const idDuAn = Number(params.id);

  const project = await assertProjectExists(idDuAn);

  if (project.idUserTao === idUser) {
    throw new HttpError(400, 'Trưởng dự án không thể rút khỏi dự án. Hãy chuyển quyền hoặc xóa dự án.');
  }

  const [result] = await db.query(
    'DELETE FROM thanhvienduan WHERE idDuAn = ? AND idUser = ?',
    [idDuAn, idUser]
  );

  if (result.affectedRows === 0) {
    throw new HttpError(400, 'Bạn không phải là thành viên dự án này');
  }

  await logActivity(idUser, 'Rời khỏi dự án', idDuAn);
  sendJson(res, 200, { message: 'Bạn đã rời khỏi dự án thành công' });
}
export async function reviewMember(req, res, params) {
  const idNguoiDanhGia = requireUser(req);
  const idDuAn = Number(params.id);

  const project = await assertProjectExists(idDuAn);

  if (project.trangThai !== 'completed') {
    throw new HttpError(400, 'Chỉ có thể đánh giá thành viên khi dự án đã hoàn thành');
  }

  const data = await readObject(req);
  const idUserDuocDanhGia = toId(
    data.idUserDuocDanhGia ?? params.subId,
    'Thành viên được đánh giá không hợp lệ'
  );
  const diem = Number(data.diem ?? data.diemDanhGia);
  const nhanXet = cleanString(data.nhanXet) || null;

  if (!Number.isInteger(diem) || diem < 1 || diem > 5) {
    throw new HttpError(400, 'Điểm đánh giá phải là số nguyên từ 1 đến 5');
  }

  if (idNguoiDanhGia === idUserDuocDanhGia) {
    throw new HttpError(400, 'Bạn không thể tự đánh giá chính mình');
  }

  const roleEvaluator = await getUserRole(idDuAn, idNguoiDanhGia);
  const roleTarget = await getUserRole(idDuAn, idUserDuocDanhGia);
  const isEvaluatorMember = idNguoiDanhGia === project.idUserTao || Boolean(roleEvaluator);
  const isTargetMember = idUserDuocDanhGia === project.idUserTao || Boolean(roleTarget);

  if (!isEvaluatorMember || !isTargetMember) {
    throw new HttpError(400, 'Cả người đánh giá và người được đánh giá phải thuộc dự án');
  }

  await db.query(
    `INSERT INTO danhgia_thanhvien (idDuAn, idNguoiDanhGia, idUserDuocDanhGia, diem, nhanXet)
     VALUES (?, ?, ?, ?, ?)
     ON DUPLICATE KEY UPDATE diem = VALUES(diem), nhanXet = VALUES(nhanXet)`,
    [idDuAn, idNguoiDanhGia, idUserDuocDanhGia, diem, nhanXet]
  );

  sendJson(res, 200, { message: 'Đánh giá thành viên thành công' });
}
export async function requestJoinProject(req, res, params) {
  const me = requireUser(req);
  const idDuAn = Number(params.id);

  if (!idDuAn) {
    throw new HttpError(400, 'ID dự án không hợp lệ');
  }

  // 1. Lấy thông tin dự án & người tạo
  const [projects] = await db.query(
    `SELECT idDuAn, tenDuAn, idUserTao FROM duan WHERE idDuAn = ?`,
    [idDuAn]
  );

  if (projects.length === 0) {
    throw new HttpError(404, 'Không tìm thấy dự án');
  }

  const project = projects[0];
  const ownerId = project.idUserTao;

  if (ownerId === me) {
    throw new HttpError(400, 'Bạn là chủ dự án, không thể tự gửi yêu cầu tham gia');
  }

  const [existingMember] = await db.query(
    `SELECT 1 FROM thanhvienduan WHERE idDuAn = ? AND idUser = ?`,
    [idDuAn, me]
  );
  if (existingMember.length > 0) {
    throw new HttpError(400, 'Bạn đã là thành viên của dự án này');
  }

  const name = `${PRIVATE_PREFIX}${Math.min(me, ownerId)}-${Math.max(me, ownerId)}`;
  const findChat = () => db.query('SELECT idChatBox FROM chatbox WHERE tenChatBox = ?', [name]);

  let [rows] = await findChat();
  if (rows.length === 0) {
    try {
      await db.query("INSERT INTO chatbox (tenChatBox, loai) VALUES (?, 'Private')", [name]);
    } catch (err) {
      if (err.code !== 'ER_DUP_ENTRY') throw err;
    }
    [rows] = await findChat();
  }
  const idChatBox = rows[0].idChatBox;

  await addMember(idChatBox, me);
  await addMember(idChatBox, ownerId);

  const payload = {
    type: 'JOIN_REQUEST',
    idDuAn: project.idDuAn,
    tenDuAn: project.tenDuAn,
    status: 'pending'
  };
  const noiDungChuanHoa = `[JOIN_REQUEST] ${JSON.stringify(payload)}`;

  const [msgResult] = await db.query(
    `INSERT INTO message (idChatBox, idUser, noiDung) VALUES (?, ?, ?)`,
    [idChatBox, me, noiDungChuanHoa]
  );

  return sendJson(res, 201, {
    message: 'Đã gửi yêu cầu tham gia dự án thành công!',
    idChatBox,
    idMessage: msgResult.insertId
  });
}

export async function getMembersPerformance(req, res, params) {
  requireUser(req);
  const idDuAn = toId(params.id, 'ID dự án không hợp lệ');
  const project = await assertProjectExists(idDuAn);

  const [
    [members],
    [taskStats],
    [commentStats],
    [activityStats],
    [nsSkills],
    [cmSkills],
    [projectCounts],
    [reviews]
  ] = await Promise.all([
    db.query(
      `SELECT tv.idUser, tv.vaiTro, u.userName, u.email,
              COALESCE(NULLIF(h.HovaTen, ''), u.userName) AS tenThanhVien,
              h.avatar
       FROM thanhvienduan tv
       JOIN user u ON u.idUser = tv.idUser
       LEFT JOIN hoso h ON h.idUser = tv.idUser
       WHERE tv.idDuAn = ?`,
      [idDuAn]
    ),
    db.query(
      `SELECT pc.idUser,
              COUNT(*) AS totalTasks,
              SUM(t.trangThai = 'Done') AS doneTasks,
              SUM(t.trangThai = 'Doing') AS doingTasks,
              SUM(t.trangThai <> 'Done' AND t.deadLine IS NOT NULL AND t.deadLine < NOW()) AS overdueTasks,
              SUM(t.trangThai = 'Done' AND t.uuTien IN ('Gap', 'Cao')) AS urgentHighDone,
              SUM(CASE
                    WHEN t.trangThai = 'Done' AND t.uuTien = 'Gap' THEN 3
                    WHEN t.trangThai = 'Done' AND t.uuTien = 'Cao' THEN 2
                    WHEN t.trangThai = 'Done' THEN 1
                    ELSE 0
                  END) AS contributionScore
       FROM task t
       JOIN phancong pc ON pc.idTask = t.idTask
       JOIN thanhvienduan tv ON tv.idDuAn = t.idDuAn AND tv.idUser = pc.idUser
       WHERE t.idDuAn = ?
       GROUP BY pc.idUser`,
      [idDuAn]
    ),
    db.query(
      `SELECT tc.idUser, COUNT(*) AS commentCount
       FROM task t
       JOIN taskcomment tc ON tc.idTask = t.idTask
       JOIN thanhvienduan tv ON tv.idDuAn = t.idDuAn AND tv.idUser = tc.idUser
       WHERE t.idDuAn = ?
       GROUP BY tc.idUser`,
      [idDuAn]
    ),
    db.query(
      `SELECT l.idUser, MAX(l.thoiGian) AS lastActiveAt
       FROM log l
       JOIN thanhvienduan tv ON tv.idDuAn = l.idDuAn AND tv.idUser = l.idUser
       WHERE l.idDuAn = ?
       GROUP BY l.idUser`,
      [idDuAn]
    ),
    db.query(
      `SELECT nskn.idUser, kn.idKyNang, kn.tenKyNang, kn.nhomNganh,
              nskn.capDo, nskn.soNamKinhNghiem, nskn.daXacThuc
       FROM thanhvienduan tv
       JOIN nhan_su_ky_nang nskn ON nskn.idUser = tv.idUser
       JOIN ky_nang kn ON kn.idKyNang = nskn.idKyNang
       WHERE tv.idDuAn = ?
       ORDER BY nskn.capDo DESC, kn.tenKyNang ASC`,
      [idDuAn]
    ),
    db.query(
      `SELECT h.idUser, cm.idChuyenMon, cm.tenKyNang, cm.trinhDo, cm.soNamKinhNghiem
       FROM thanhvienduan tv
       JOIN hoso h ON h.idUser = tv.idUser
       JOIN chuyenmon cm ON cm.idHoSo = h.idHoSo
       WHERE tv.idDuAn = ?`,
      [idDuAn]
    ),
    db.query(
      `SELECT p_all.idUser, COUNT(DISTINCT p_all.idDuAn) AS totalProjects
       FROM (
         SELECT tv2.idUser, tv2.idDuAn
         FROM thanhvienduan tv
         JOIN thanhvienduan tv2 ON tv2.idUser = tv.idUser
         WHERE tv.idDuAn = ?
         UNION
         SELECT d2.idUserTao AS idUser, d2.idDuAn
         FROM thanhvienduan tv
         JOIN duan d2 ON d2.idUserTao = tv.idUser
         WHERE tv.idDuAn = ?
       ) p_all
       GROUP BY p_all.idUser`,
      [idDuAn, idDuAn]
    ),
    db.query(
      `SELECT dg.idUserDuocDanhGia AS idUser, dg.idDuAn, d.tenDuAn,
              dg.idNguoiDanhGia,
              COALESCE(NULLIF(h.HovaTen, ''), u.userName) AS tenNguoiDanhGia,
              dg.diem, dg.nhanXet
       FROM thanhvienduan tv
       JOIN danhgia_thanhvien dg ON dg.idUserDuocDanhGia = tv.idUser
       JOIN duan d ON d.idDuAn = dg.idDuAn
       JOIN user u ON u.idUser = dg.idNguoiDanhGia
       LEFT JOIN hoso h ON h.idUser = dg.idNguoiDanhGia
       WHERE tv.idDuAn = ?
       ORDER BY d.created_at DESC, dg.idDuAn DESC, dg.idNguoiDanhGia DESC`,
      [idDuAn]
    )
  ]);

  const taskMap = new Map(taskStats.map((r) => [Number(r.idUser), r]));
  const commentMap = new Map(commentStats.map((r) => [Number(r.idUser), Number(r.commentCount || 0)]));
  const activityMap = new Map(activityStats.map((r) => [Number(r.idUser), r.lastActiveAt || null]));
  const projCountMap = new Map(projectCounts.map((r) => [Number(r.idUser), Number(r.totalProjects || 0)]));

  const skillsMap = new Map();
  for (const s of nsSkills) {
    const uid = Number(s.idUser);
    if (!skillsMap.has(uid)) skillsMap.set(uid, []);
    skillsMap.get(uid).push({
      idKyNang: s.idKyNang,
      tenKyNang: s.tenKyNang,
      nhomNganh: s.nhomNganh,
      capDo: Number(s.capDo),
      soNamKinhNghiem: Number(s.soNamKinhNghiem || 0),
      daXacThuc: Boolean(s.daXacThuc)
    });
  }
  for (const cm of cmSkills) {
    const uid = Number(cm.idUser);
    if (!skillsMap.has(uid)) skillsMap.set(uid, []);
    if (!skillsMap.get(uid).some((x) => x.tenKyNang.toLowerCase() === cm.tenKyNang.toLowerCase())) {
      skillsMap.get(uid).push({
        idKyNang: cm.idChuyenMon,
        tenKyNang: cm.tenKyNang,
        trinhDo: cm.trinhDo,
        soNamKinhNghiem: Number(cm.soNamKinhNghiem || 0)
      });
    }
  }

  const reviewsMap = new Map();
  for (const rv of reviews) {
    const uid = Number(rv.idUser);
    if (!reviewsMap.has(uid)) reviewsMap.set(uid, []);
    reviewsMap.get(uid).push({
      idDuAn: rv.idDuAn,
      tenDuAn: rv.tenDuAn,
      idNguoiDanhGia: rv.idNguoiDanhGia,
      tenNguoiDanhGia: rv.tenNguoiDanhGia,
      diem: Number(rv.diem),
      nhanXet: rv.nhanXet
    });
  }

  const result = members.map((m) => {
    const uid = Number(m.idUser);
    const ts = taskMap.get(uid);
    const totalTasks = Number(ts?.totalTasks || 0);
    const doneTasks = Number(ts?.doneTasks || 0);
    const doingTasks = Number(ts?.doingTasks || 0);
    const overdueTasks = Number(ts?.overdueTasks || 0);
    const urgentHighDone = Number(ts?.urgentHighDone || 0);
    const contributionScore = Number(ts?.contributionScore || 0);
    const completionRate = totalTasks > 0 ? Number(((doneTasks * 100) / totalTasks).toFixed(1)) : 0;

    const userReviews = reviewsMap.get(uid) || [];
    const reviewCount = userReviews.length;
    const avgRating = reviewCount > 0
      ? Number((userReviews.reduce((sum, r) => sum + r.diem, 0) / reviewCount).toFixed(1))
      : null;

    return {
      idUser: uid,
      userName: m.userName,
      tenThanhVien: m.tenThanhVien,
      email: m.email,
      avatar: m.avatar,
      vaiTro: m.vaiTro,
      isOwner: uid === Number(project.idUserTao),
      totalTasks,
      doneTasks,
      doingTasks,
      overdueTasks,
      completionRate,
      urgentHighDone,
      contributionScore,
      commentCount: commentMap.get(uid) || 0,
      lastActiveAt: activityMap.get(uid) || null,
      skills: skillsMap.get(uid) || [],
      totalProjects: projCountMap.get(uid) || 1,
      avgRating,
      reviewCount,
      recentReviews: userReviews.slice(0, 5)
    };
  });

  result.sort((a, b) => (b.contributionScore - a.contributionScore) || (b.doneTasks - a.doneTasks));
  return sendJson(res, 200, result);
}