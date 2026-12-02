import fs from 'node:fs';
import path from 'node:path';
import db from '../models/db.js';
import { HttpError, sendJson } from '../utils/helpers.js';
import { requireUser } from '../utils/session.js';
import { readObject, toId } from '../utils/validate.js';
import { logActivity } from '../utils/notify.js';

async function getMemberRole(idDuAn, idUser) {
  const [proj] = await db.query('SELECT idUserTao, trangThai FROM duan WHERE idDuAn = ?', [idDuAn]);
  if (proj.length === 0) throw new HttpError(404, 'Không tìm thấy dự án');
  if (proj[0].trangThai === 'completed') {
    throw new HttpError(403, 'Dự án đã hoàn thành, không thể chỉnh sửa');
  }
  if (Number(proj[0].idUserTao) === Number(idUser)) return 'quan_ly';

  const [mem] = await db.query(
    'SELECT vaiTro FROM thanhvienduan WHERE idDuAn = ? AND idUser = ?',
    [idDuAn, idUser]
  );
  return mem.length > 0 ? mem[0].vaiTro : null;
}

async function assertCanEditProjectDocs(idDuAn, idUser) {
  const role = await getMemberRole(idDuAn, idUser);
  if (!role) throw new HttpError(403, 'Bạn không phải thành viên của dự án này');
  if (role === 'khach') throw new HttpError(403, 'Vai trò Khách chỉ có quyền xem tài liệu');
  return role;
}

// Hàm phụ tự nhận diện loại tài liệu từ URL Google Drive
function detectGoogleDriveType(url) {
  if (url.includes('/folders/')) return 'folder';
  if (url.includes('/document/')) return 'document';
  if (url.includes('/spreadsheets/')) return 'spreadsheet';
  if (url.includes('/presentation/')) return 'presentation';
  return 'pdf_or_other';
}

// 1. Thêm liên kết văn kiện Google Drive vào dự án
export async function addProjectDocument(req, res, params) {
  try {
    const idDuAn = Number(params.id);
    const userId = requireUser(req);
    if (!userId) {
      return sendJson(res, 401, { message: 'Người dùng chưa đăng nhập' });
    }
    await assertCanEditProjectDocs(idDuAn, userId);

    const { so_ky_hieu, tieu_de, drive_url, ghi_chu } = await readObject(req);
    if (!tieu_de || !drive_url) {
      return sendJson(res, 400, { message: 'Vui lòng nhập tiêu đề và đường dẫn Google Drive' });
    }

    const cleanUrl = drive_url.trim();
    const isGoogleDriveUrl = /^https:\/\/(drive|docs)\.google\.com\/.+/i.test(cleanUrl);
    if (!isGoogleDriveUrl) {
      return sendJson(res, 400, { message: 'Link không hợp lệ. Vui lòng dùng link từ drive.google.com hoặc docs.google.com' });
    }

    const loaiTaiLieu = detectGoogleDriveType(cleanUrl);

    const [result] = await db.query(
      `INSERT INTO van_kien (user_id, idDuAn, so_ky_hieu, tieu_de, drive_url, loai_tai_lieu, ghi_chu)
       VALUES (?, ?, ?, ?, ?, ?, ?)`,
      [Number(userId), Number(idDuAn), so_ky_hieu || null, tieu_de.trim(), cleanUrl, loaiTaiLieu, ghi_chu || null]
    );

    await logActivity(userId, `Gắn văn kiện Drive "${tieu_de.trim()}"`, Number(idDuAn));

    return sendJson(res, 201, {
      success: true,
      message: 'Đã gắn văn kiện Google Drive vào dự án',
      data: {
        van_kien_id: result.insertId,
        loai_tai_lieu: loaiTaiLieu
      }
    });

  } catch (error) {
    if (error instanceof HttpError) {
      return sendJson(res, error.status, { message: error.message });
    }
    console.error('Lỗi thêm văn kiện Drive:', error);
    if (!res.headersSent) {
      return sendJson(res, 500, { message: 'Lỗi máy chủ nội bộ' });
    }
  }
}

// 1b. Gỡ / Xóa liên kết văn kiện Google Drive
export async function deleteProjectDocument(req, res, params) {
  const userId = requireUser(req);
  const vanKienId = toId(params.id, 'ID văn kiện không hợp lệ');

  const [rows] = await db.query(
    'SELECT van_kien_id, user_id, idDuAn, tieu_de FROM van_kien WHERE van_kien_id = ?',
    [vanKienId]
  );
  if (rows.length === 0) throw new HttpError(404, 'Không tìm thấy văn kiện');

  const doc = rows[0];
  const role = await getMemberRole(doc.idDuAn, userId);
  const canDelete = Number(doc.user_id) === Number(userId) || role === 'quan_ly';
  if (!canDelete) {
    throw new HttpError(403, 'Chỉ người đăng hoặc Quản lý dự án mới được gỡ văn kiện này');
  }

  await db.query('DELETE FROM van_kien WHERE van_kien_id = ?', [vanKienId]);
  await logActivity(userId, `Gỡ văn kiện "${doc.tieu_de}"`, doc.idDuAn);
  return sendJson(res, 200, { success: true, message: 'Đã gỡ văn kiện' });
}

// 2. Lấy danh sách văn kiện của một dự án
export async function getProjectDocuments(req, res, params) {
  try {
    const idDuAn = params.id;

    const [rows] = await db.query(
      `SELECT 
        vk.van_kien_id,
        vk.user_id,
        vk.so_ky_hieu,
        vk.tieu_de,
        vk.drive_url,
        vk.loai_tai_lieu,
        vk.ghi_chu,
        vk.created_at,
        COALESCE(NULLIF(h.HovaTen, ''), u.userName) AS nguoiDang
      FROM van_kien vk
      JOIN user u ON vk.user_id = u.idUser
      LEFT JOIN hoso h ON u.idUser = h.idUser
      WHERE vk.idDuAn = ?
      ORDER BY vk.created_at DESC`,
      [Number(idDuAn)]
    );

    return sendJson(res, 200, { success: true, data: rows });

  } catch (error) {
    console.error('Lỗi lấy danh sách văn kiện:', error);
    if (!res.headersSent) {
      return sendJson(res, 500, { message: 'Lỗi máy chủ nội bộ' });
    }
  }
}

// 3. Tệp đính kèm dự án (upload file văn bản, ảnh vào bảng file)
export async function getProjectFiles(req, res, params) {
  const idDuAn = toId(params.id, 'ID dự án không hợp lệ');
  const [rows] = await db.query('SELECT idFile, idDuAn, tenFile, urlTruyCap, loaiFile FROM file WHERE idDuAn = ? ORDER BY idFile DESC', [idDuAn]);
  sendJson(res, 200, rows);
}

export async function uploadProjectFile(req, res, params) {
  const idUser = requireUser(req);
  const idDuAn = toId(params.id, 'ID dự án không hợp lệ');
  await assertCanEditProjectDocs(idDuAn, idUser);
  const parsed = await parseMultipart(req);
  if (!parsed.fileBuffer || parsed.fileBuffer.length === 0) {
    return sendJson(res, 400, { message: 'Không tìm thấy file' });
  }
  const ext = path.extname(parsed.fileName).toLowerCase();
  const uploadDir = path.join(process.cwd(), 'uploads', 'files');
  if (!fs.existsSync(uploadDir)) fs.mkdirSync(uploadDir, { recursive: true });
  const stored = `file_${idDuAn}_${Date.now()}${ext}`;
  await fs.promises.writeFile(path.join(uploadDir, stored), parsed.fileBuffer);
  const url = `/uploads/files/${stored}`;
  const [r] = await db.query('INSERT INTO file (idDuAn, tenFile, urlTruyCap, loaiFile) VALUES (?, ?, ?, ?)', [idDuAn, parsed.fileName || stored, url, ext.replace('.', '') || null]);
  await logActivity(idUser, `Tải tệp dự án "${parsed.fileName || stored}"`, idDuAn);
  return sendJson(res, 201, { success: true, idFile: r.insertId, url });
}

export async function deleteProjectFile(req, res, params) {
  const idUser = requireUser(req);
  const idFile = toId(params.id, 'ID tệp không hợp lệ');
  const [rows] = await db.query('SELECT idFile, idDuAn, tenFile, urlTruyCap FROM file WHERE idFile = ?', [idFile]);
  if (rows.length === 0) throw new HttpError(404, 'Không tìm thấy tệp');

  const role = await getMemberRole(rows[0].idDuAn, idUser);
  if (role !== 'quan_ly') {
    throw new HttpError(403, 'Chỉ Quản lý dự án mới được xóa tệp dự án');
  }

  await db.query('DELETE FROM file WHERE idFile = ?', [idFile]);
  const storedName = path.basename(rows[0].urlTruyCap || '');
  if (storedName) {
    fs.promises.unlink(path.join(process.cwd(), 'uploads', 'files', storedName)).catch(() => {});
  }
  await logActivity(idUser, `Xóa tệp dự án "${rows[0].tenFile}"`, rows[0].idDuAn);
  return sendJson(res, 200, { success: true, message: 'Đã xóa tệp dự án' });
}

export function serveProjectFile(req, res, params) {
  const fileName = path.basename(params.id || '');
  const filePath = path.join(process.cwd(), 'uploads', 'files', fileName);
  fs.readFile(filePath, (err, data) => {
    if (err) { res.writeHead(404); return res.end(); }
    res.writeHead(200, { 'Content-Type': 'application/octet-stream' });
    res.end(data);
  });
}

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