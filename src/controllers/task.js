import fs from 'node:fs';
import path from 'node:path';
import { HttpError, sendJson, readJson } from '../utils/helpers.js';
import { requireUser } from '../utils/session.js';
import { readObject, cleanString, toId } from '../utils/validate.js';
import { notify, logActivity } from '../utils/notify.js';
import db from '../models/db.js';
export async function createTask(req, res, params) {
  // Lấy dữ liệu gửi lên từ jsonRequest
  const data = await readJson(req);
  const idUser = requireUser(req);

  const { idDuAn, tenTask, moTa, deadLine, trangThai, uuTien, idUsers } = data || {};

  // 1. Kiểm tra ràng buộc bắt buộc (idDuAn và tenTask)
  if (!idDuAn || !tenTask || !tenTask.trim()) {
    return sendJson(res, 400, { message: 'Thiếu thông tin idDuAn hoặc tenTask' });
  }

  const projInfo = await assertProjectWorkAccess(Number(idDuAn), idUser);
  assertDeadlineInProject(deadLine, projInfo);
  const cleanUsers = Array.isArray(idUsers)
    ? [...new Set(idUsers.map(Number).filter((n) => Number.isInteger(n) && n > 0))]
    : [];
  await assertAssigneesInProject(Number(idDuAn), cleanUsers);

  try {
    // 2. Chèn dữ liệu vào bảng `task`
    const [result] = await db.query(
      `INSERT INTO task (idDuAn, tenTask, moTa, deadLine, trangThai, uuTien) 
       VALUES (?, ?, ?, ?, ?, ?)`,
      [
        Number(idDuAn),
        tenTask.trim(),
        moTa ? moTa.trim() : null,
        deadLine || null, // Định dạng DATETIME hoặc NULL
        VALID_STATUS.includes(trangThai) ? trangThai : 'Todo',
        VALID_PRIORITY.includes(uuTien) ? uuTien : 'Thap'
      ]
    );

    const idTask = result.insertId;

    // 3. Phân công ngay lúc tạo nếu có gửi danh sách idUsers
    for (const uid of cleanUsers) {
      await db.query('INSERT IGNORE INTO phancong (idTask, idUser) VALUES (?, ?)', [idTask, uid]);
      if (uid !== idUser) {
        await notify(uid, `Bạn được phân công công việc "${tenTask.trim()}"`, '/pj_detail.html');
      }
    }

    await logActivity(idUser, `Tạo công việc "${tenTask.trim()}"`, Number(idDuAn));
    return sendJson(res, 201, { 
      success: true, 
      message: 'Tạo công việc thành công',
      idTask
    });

  } catch (err) {
    if (err instanceof HttpError) throw err;
    console.error('Lỗi createTask:', err);
    return sendJson(res, 500, { message: 'Lỗi máy chủ khi tạo công việc' });
  }
}
export async function getTasksByProject(req, res, params) {
  const urlParams = new URLSearchParams(req.url.split('?')[1]);
  const idDuAn = urlParams.get('idDuAn');

  if (!idDuAn) {
    return sendJson(res, 400, { message: 'Thiếu tham số idDuAn' });
  }

  try {
    // 🔑 Truy vấn JOIN bảng task và phancong để lấy danh sách người thực hiện
    const [rows] = await db.query(
      `SELECT 
         t.*, 
         GROUP_CONCAT(pc.idUser) AS assignedUsers
       FROM task t
       LEFT JOIN phancong pc ON t.idTask = pc.idTask
       WHERE t.idDuAn = ?
       GROUP BY t.idTask
       ORDER BY t.idTask DESC`,
      [Number(idDuAn)]
    );

    // Format lại chuỗi assignedUsers "1,2,3" thành mảng số [1, 2, 3]
    const tasks = rows.map(t => ({
      ...t,
      assignedUsers: t.assignedUsers ? t.assignedUsers.split(',').map(Number) : []
    }));

    return sendJson(res, 200, tasks);
  } catch (err) {
    console.error('Lỗi getTasksByProject:', err);
    return sendJson(res, 500, { message: 'Lỗi máy chủ khi lấy danh sách công việc' });
  }
}
export async function getProjectTasks(req, res, params) {
  // Router của bạn tự bóc tách :id trên URL và truyền vào params.id
  const idDuAn = params.id; 

  if (!idDuAn) {
    return sendJson(res, 400, { message: 'Thiếu ID dự án' });
  }

  try {
    // Truy vấn lấy danh sách Task kèm danh sách người phân công (LEFT JOIN)
    const [rows] = await db.query(
      `SELECT 
         t.idTask, 
         t.idDuAn, 
         t.tenTask, 
         t.moTa, 
         t.deadLine, 
         t.trangThai,
         t.uuTien,
         (SELECT COUNT(*) FROM taskcomment tc WHERE tc.idTask = t.idTask) AS soBinhLuan,
         (SELECT COUNT(*) FROM task_file tf WHERE tf.idTask = t.idTask) AS soTep,
         GROUP_CONCAT(
           IF(u.idUser IS NOT NULL,
             JSON_OBJECT('idUser', u.idUser, 'tenNguoiDung', COALESCE(NULLIF(h.HovaTen, ''), u.userName)),
             NULL
           )
         ) AS phanCongData
       FROM task t
       LEFT JOIN phancong pc ON t.idTask = pc.idTask
       LEFT JOIN user u ON pc.idUser = u.idUser
       LEFT JOIN hoso h ON u.idUser = h.idUser
       WHERE t.idDuAn = ?
       GROUP BY t.idTask
       ORDER BY FIELD(t.uuTien, 'Gap', 'Cao', 'Thap'), t.idTask DESC`,
      [Number(idDuAn)]
    );

    // Chuẩn hóa kết quả trả về: có phân công thì parse Array, không có trả về null
    const tasks = rows.map(t => ({
      idTask: t.idTask,
      idDuAn: t.idDuAn,
      tenTask: t.tenTask,
      moTa: t.moTa,
      deadLine: t.deadLine,
      trangThai: t.trangThai,
      uuTien: t.uuTien,
      soBinhLuan: Number(t.soBinhLuan || 0),
      soTep: Number(t.soTep || 0),
      assignedUsers: t.phanCongData ? JSON.parse(`[${t.phanCongData}]`) : null
    }));

    return sendJson(res, 200, tasks);
  } catch (err) {
    console.error('Lỗi getProjectTasks:', err);
    return sendJson(res, 500, { message: 'Lỗi máy chủ khi lấy danh sách công việc' });
  }
}

// =========================================================================
// CÁC CHỨC NĂNG BỔ SUNG (24-30)
// =========================================================================
const VALID_STATUS = ['Todo', 'Doing', 'Done'];
const VALID_PRIORITY = ['Gap', 'Cao', 'Thap'];

function toYmd(val) {
  if (!val) return null;
  if (val instanceof Date) {
    return `${val.getFullYear()}-${String(val.getMonth() + 1).padStart(2, '0')}-${String(val.getDate()).padStart(2, '0')}`;
  }
  return String(val).trim().slice(0, 10);
}

function assertDeadlineInProject(deadLine, proj) {
  if (!deadLine) return;
  const dl = toYmd(deadLine);
  if (!/^\d{4}-\d{2}-\d{2}$/.test(dl)) throw new HttpError(400, 'Định dạng deadline không hợp lệ');
  const bd = toYmd(proj.ngayBD);
  const kt = toYmd(proj.ngayKT);
  if (bd && dl < bd) throw new HttpError(400, `Deadline không được trước ngày bắt đầu dự án (${bd})`);
  if (kt && dl > kt) throw new HttpError(400, `Deadline không được vượt quá ngày kết thúc dự án (${kt})`);
}

async function assertAssigneesInProject(idDuAn, cleanUsers) {
  if (!cleanUsers || cleanUsers.length === 0) return;
  const [rows] = await db.query(
    'SELECT idUser FROM thanhvienduan WHERE idDuAn = ? AND idUser IN (?)',
    [idDuAn, cleanUsers]
  );
  if (rows.length !== cleanUsers.length) {
    throw new HttpError(400, 'Người được phân công phải là thành viên thuộc dự án');
  }
}

async function notifyProjectManagersTaskDone(idDuAn, actorId, tenTask) {
  const [mgrs] = await db.query(
    `SELECT idUserTao AS idUser FROM duan WHERE idDuAn = ?
     UNION
     SELECT idUser FROM thanhvienduan WHERE idDuAn = ? AND vaiTro = 'quan_ly'`,
    [idDuAn, idDuAn]
  );
  for (const m of mgrs) {
    if (Number(m.idUser) !== Number(actorId)) {
      await notify(m.idUser, `Công việc "${tenTask}" đã được hoàn thành`, '/pj_detail.html');
    }
  }
}

// Kiểm tra quyền làm việc trên dự án (chặn dự án completed, người ngoài và vai trò 'khach')
async function assertProjectWorkAccess(idDuAn, idUser, { allowGuest = false, allowCompleted = false } = {}) {
  const [proj] = await db.query('SELECT idUserTao, trangThai, ngayBD, ngayKT FROM duan WHERE idDuAn = ?', [idDuAn]);
  if (proj.length === 0) throw new HttpError(404, 'Không tìm thấy dự án');
  if (!allowCompleted && proj[0].trangThai === 'completed') {
    throw new HttpError(403, 'Dự án đã hoàn thành, không thể chỉnh sửa');
  }
  if (Number(proj[0].idUserTao) === Number(idUser)) return { ...proj[0], role: 'quan_ly' };

  const [mem] = await db.query(
    'SELECT vaiTro FROM thanhvienduan WHERE idDuAn = ? AND idUser = ?',
    [idDuAn, idUser]
  );
  if (mem.length === 0) throw new HttpError(403, 'Bạn không phải thành viên của dự án này');
  if (!allowGuest && mem[0].vaiTro === 'khach') {
    throw new HttpError(403, 'Vai trò Khách chỉ có quyền xem, không được chỉnh sửa công việc');
  }
  return { ...proj[0], role: mem[0].vaiTro };
}

// Người dùng phải là thành viên có quyền thao tác trong dự án chứa task
async function assertTaskMember(idTask, idUser, opts = {}) {
  const [taskRows] = await db.query(
    'SELECT idTask, idDuAn, tenTask, trangThai FROM task WHERE idTask = ?',
    [idTask]
  );
  if (taskRows.length === 0) throw new HttpError(404, 'Không tìm thấy công việc');
  const taskInfo = taskRows[0];
  const projInfo = await assertProjectWorkAccess(taskInfo.idDuAn, idUser, opts);
  return { ...taskInfo, role: projInfo.role, ngayBD: projInfo.ngayBD, ngayKT: projInfo.ngayKT };
}

function parseTaskInput(data) {
  const tenTask = cleanString(data.tenTask);
  const trangThai = cleanString(data.trangThai) || 'Todo';
  const uuTien = cleanString(data.uuTien) || 'Thap';
  if (!tenTask || tenTask.length > 255) throw new HttpError(400, 'Tên công việc không được để trống (tối đa 255 ký tự)');
  if (!VALID_STATUS.includes(trangThai)) throw new HttpError(400, 'Trạng thái không hợp lệ (Todo/Doing/Done)');
  if (!VALID_PRIORITY.includes(uuTien)) throw new HttpError(400, 'Độ ưu tiên không hợp lệ (Gap/Cao/Thap)');
  return { tenTask, moTa: cleanString(data.moTa) || null, deadLine: cleanString(data.deadLine) || null, trangThai, uuTien };
}

// 24 + 27. Cập nhật task (thông tin, trạng thái, độ ưu tiên)
export async function updateTask(req, res, params) {
  const idUser = requireUser(req);
  const idTask = toId(params.id, 'ID công việc không hợp lệ');
  const taskInfo = await assertTaskMember(idTask, idUser);
  const t = parseTaskInput(await readObject(req));
  assertDeadlineInProject(t.deadLine, taskInfo);
  const [r] = await db.query('UPDATE task SET tenTask=?, moTa=?, deadLine=?, trangThai=?, uuTien=? WHERE idTask=?', [t.tenTask, t.moTa, t.deadLine, t.trangThai, t.uuTien, idTask]);
  if (r.affectedRows === 0) throw new HttpError(404, 'Không tìm thấy công việc');
  if (t.trangThai === 'Done' && taskInfo.trangThai !== 'Done') {
    await notifyProjectManagersTaskDone(taskInfo.idDuAn, idUser, t.tenTask);
  }
  await logActivity(idUser, `Cập nhật công việc "${t.tenTask}" (${t.trangThai})`, taskInfo.idDuAn);
  sendJson(res, 200, { success: true, message: 'Đã cập nhật công việc' });
}

// 27b. Đổi nhanh trạng thái task (Kanban drag & drop / quick select)
export async function updateTaskStatus(req, res, params) {
  const idUser = requireUser(req);
  const idTask = toId(params.id, 'ID công việc không hợp lệ');
  const taskInfo = await assertTaskMember(idTask, idUser);
  const trangThai = cleanString((await readObject(req)).trangThai);
  if (!VALID_STATUS.includes(trangThai)) {
    throw new HttpError(400, 'Trạng thái không hợp lệ (Todo/Doing/Done)');
  }
  await db.query('UPDATE task SET trangThai = ? WHERE idTask = ?', [trangThai, idTask]);
  if (trangThai === 'Done' && taskInfo.trangThai !== 'Done') {
    await notifyProjectManagersTaskDone(taskInfo.idDuAn, idUser, taskInfo.tenTask);
  }
  await logActivity(idUser, `Chuyển công việc "${taskInfo.tenTask}" sang ${trangThai}`, taskInfo.idDuAn);
  sendJson(res, 200, { success: true, trangThai, message: 'Đã cập nhật trạng thái' });
}

// 25. Xóa task (chỉ Quản lý hoặc người tạo dự án)
export async function deleteTask(req, res, params) {
  const idUser = requireUser(req);
  const idTask = toId(params.id, 'ID công việc không hợp lệ');
  const taskInfo = await assertTaskMember(idTask, idUser);
  if (taskInfo.role !== 'quan_ly') {
    throw new HttpError(403, 'Chỉ Quản lý hoặc người tạo dự án mới được xóa công việc');
  }
  const [r] = await db.query('DELETE FROM task WHERE idTask = ?', [idTask]);
  if (r.affectedRows === 0) throw new HttpError(404, 'Không tìm thấy công việc');
  await logActivity(idUser, `Xóa công việc "${taskInfo.tenTask}"`, taskInfo.idDuAn);
  sendJson(res, 200, { success: true, message: 'Đã xóa công việc' });
}

// 26. Phân công task (thay thế danh sách người thực hiện)
export async function assignTask(req, res, params) {
  const idUser = requireUser(req);
  const idTask = toId(params.id, 'ID công việc không hợp lệ');
  const taskInfo = await assertTaskMember(idTask, idUser);
  const data = await readObject(req);
  const idUsers = Array.isArray(data.idUsers)
    ? [...new Set(data.idUsers.map(Number).filter((n) => Number.isInteger(n) && n > 0))]
    : [];
  await assertAssigneesInProject(taskInfo.idDuAn, idUsers);
  await db.query('DELETE FROM phancong WHERE idTask = ?', [idTask]);
  for (const uid of idUsers) {
    await db.query('INSERT IGNORE INTO phancong (idTask, idUser) VALUES (?, ?)', [idTask, uid]);
    if (uid !== idUser) {
      await notify(uid, `Bạn vừa được phân công công việc "${taskInfo.tenTask}"`, '/pj_detail.html');
    }
  }
  await logActivity(idUser, `Cập nhật phân công công việc "${taskInfo.tenTask}"`, taskInfo.idDuAn);
  sendJson(res, 200, { success: true, message: 'Đã cập nhật phân công' });
}

// 28. Bình luận trong task
export async function getTaskComments(req, res, params) {
  const idTask = toId(params.id, 'ID công việc không hợp lệ');
  const [rows] = await db.query(
    `SELECT c.idTaskComment, c.idTask, c.idUser, c.noiDung, c.createdAt,
            COALESCE(NULLIF(h.HovaTen, ''), u.userName) AS tenNguoiDung
     FROM taskcomment c
     JOIN user u ON u.idUser = c.idUser
     LEFT JOIN hoso h ON h.idUser = c.idUser
     WHERE c.idTask = ? ORDER BY c.idTaskComment ASC`,
    [idTask]
  );
  sendJson(res, 200, rows);
}

export async function addTaskComment(req, res, params) {
  const idUser = requireUser(req);
  const idTask = toId(params.id, 'ID công việc không hợp lệ');
  const taskInfo = await assertTaskMember(idTask, idUser);
  const noiDung = cleanString((await readObject(req)).noiDung);
  if (!noiDung) throw new HttpError(400, 'Nội dung bình luận không được để trống');
  const [r] = await db.query('INSERT INTO taskcomment (idTask, idUser, noiDung) VALUES (?, ?, ?)', [idTask, idUser, noiDung]);
  const [assignees] = await db.query('SELECT idUser FROM phancong WHERE idTask = ?', [idTask]);
  for (const a of assignees) {
    if (Number(a.idUser) !== Number(idUser)) {
      await notify(a.idUser, `Có bình luận mới trong công việc "${taskInfo.tenTask}"`, '/pj_detail.html');
    }
  }
  await logActivity(idUser, `Bình luận vào công việc "${taskInfo.tenTask}"`, taskInfo.idDuAn);
  sendJson(res, 201, { success: true, idTaskComment: r.insertId });
}

// 29. Tệp đính kèm task (upload)
export async function getTaskFiles(req, res, params) {
  const idTask = toId(params.id, 'ID công việc không hợp lệ');
  const [rows] = await db.query('SELECT idTaskFile, idUser, tenFile, url, loaiFile, createdAt FROM task_file WHERE idTask = ? ORDER BY idTaskFile DESC', [idTask]);
  sendJson(res, 200, rows);
}

export async function uploadTaskFile(req, res, params) {
  const idUser = requireUser(req);
  const idTask = toId(params.id, 'ID công việc không hợp lệ');
  const taskInfo = await assertTaskMember(idTask, idUser);
  const parsed = await parseMultipart(req);
  if (!parsed.fileBuffer || parsed.fileBuffer.length === 0) {
    return sendJson(res, 400, { message: 'Không tìm thấy file' });
  }
  const ext = path.extname(parsed.fileName).toLowerCase() || '.bin';
  const uploadDir = path.join(process.cwd(), 'uploads', 'tasks');
  if (!fs.existsSync(uploadDir)) fs.mkdirSync(uploadDir, { recursive: true });
  const stored = `task_${idTask}_${Date.now()}${ext}`;
  await fs.promises.writeFile(path.join(uploadDir, stored), parsed.fileBuffer);
  const url = `/uploads/tasks/${stored}`;
  const [r] = await db.query('INSERT INTO task_file (idTask, idUser, tenFile, url) VALUES (?, ?, ?, ?)', [idTask, idUser, parsed.fileName || stored, url]);
  await logActivity(idUser, `Đính kèm tệp "${parsed.fileName || stored}" vào "${taskInfo.tenTask}"`, taskInfo.idDuAn);
  return sendJson(res, 201, { success: true, idTaskFile: r.insertId, url });
}

// 30. Nhắc nhở deadline -> tạo thông báo cho người được phân công
export async function createTaskReminder(req, res, params) {
  const idUser = requireUser(req);
  const idTask = toId(params.id, 'ID công việc không hợp lệ');
  const taskInfo = await assertTaskMember(idTask, idUser);
  const [tasks] = await db.query('SELECT idDuAn, tenTask, deadLine FROM task WHERE idTask = ?', [idTask]);
  if (tasks.length === 0) throw new HttpError(404, 'Không tìm thấy công việc');
  const [assignees] = await db.query('SELECT idUser FROM phancong WHERE idTask = ?', [idTask]);
  if (assignees.length === 0) throw new HttpError(400, 'Công việc chưa được phân công cho ai');
  const dl = tasks[0].deadLine ? String(tasks[0].deadLine).slice(0, 10) : 'sớm';
  const [tb] = await db.query('INSERT INTO thongbao (noiDung, urlDich) VALUES (?, ?)', [`Nhắc nhở: công việc "${tasks[0].tenTask}" đến hạn ${dl}`, '/pj_detail.html']);
  for (const a of assignees) await db.query('INSERT IGNORE INTO nguoinhanthongbao (idThongBao, idUser) VALUES (?, ?)', [tb.insertId, a.idUser]);
  await logActivity(idUser, `Gửi nhắc hạn công việc "${taskInfo.tenTask}"`, taskInfo.idDuAn);
  sendJson(res, 200, { success: true, message: 'Đã gửi nhắc nhở' });
}

// Phục vụ file tải lên trong task
export function serveTaskFile(req, res, params) {
  const fileName = path.basename(params.id || '');
  const filePath = path.join(process.cwd(), 'uploads', 'tasks', fileName);
  fs.readFile(filePath, (err, data) => {
    if (err) { res.writeHead(404); return res.end(); }
    res.writeHead(200, { 'Content-Type': 'application/octet-stream' });
    res.end(data);
  });
}

// Parser multipart/form-data đơn giản
function parseMultipart(req) {
  return new Promise((resolve, reject) => {
    const chunks = [];
    req.on('data', (c) => chunks.push(c));
    req.on('end', () => {
      const buf = Buffer.concat(chunks);
      const m = (req.headers['content-type'] || '').match(/boundary=(?:"([^"]+)"|([^;]+))/i);
      if (!m) return resolve({});
      const bBuf = Buffer.from(`--${m[1] || m[2]}`);
      const fn = buf.toString('binary').match(/filename="([^"]+)"/);
      const headerEnd = buf.indexOf('\r\n\r\n');
      if (headerEnd === -1) return resolve({});
      const start = headerEnd + 4;
      const end = buf.lastIndexOf(bBuf) - 2;
      if (start >= end) return resolve({});
      resolve({ fileBuffer: buf.subarray(start, end), fileName: fn ? fn[1] : 'file' });
    });
    req.on('error', reject);
  });
}
