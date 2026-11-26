import fs from 'fs';
import path from 'path';

const LOG_DIR = path.resolve('logs');
if (!fs.existsSync(LOG_DIR)) {
  fs.mkdirSync(LOG_DIR, { recursive: true });
}

function getTimestamp() {
  return new Date().toLocaleString('sv-SE', { timeZone: 'Asia/Ho_Chi_Minh' });
}

function getLogFilePath() {
  const dateStr = new Date().toLocaleDateString('sv-SE', { timeZone: 'Asia/Ho_Chi_Minh' });
  return path.join(LOG_DIR, `${dateStr}.log`);
}

function writeLog(level, message, meta = null) {
  const time = getTimestamp();
  const metaStr = meta ? ` | ${meta instanceof Error ? meta.stack : JSON.stringify(meta)}` : '';
  const line = `[${time}] [${level}] ${message}${metaStr}\n`;

  // Vẫn hiện trên terminal để theo dõi trực tiếp
  if (level === 'ERROR') {
    console.error(line.trim());
  } else {
    console.log(line.trim());
  }

  // Ghi nối vào file logs/YYYY-MM-DD.log
  fs.appendFile(getLogFilePath(), line, (err) => {
    if (err) console.error('Lỗi ghi file log:', err);
  });
}

export const logger = {
  info: (message, meta) => writeLog('INFO', message, meta),
  warn: (message, meta) => writeLog('WARN', message, meta),
  error: (message, meta) => writeLog('ERROR', message, meta),

  // Hàm chuyên dụng để gắn vào đầu server ghi lại mọi request
  logRequest: (req, res) => {
    // Bỏ qua các file tĩnh (ảnh, css, js) nếu bạn chỉ muốn log các gọi API
    if (!req.url.startsWith('/api/')) return;

    const start = Date.now();

    // Sự kiện 'finish' kích hoạt ngay khi server trả response xong cho client
    res.on('finish', () => {
      const duration = Date.now() - start;
      const ip = req.headers['x-forwarded-for'] || req.socket?.remoteAddress || 'unknown';
      const userTag = req.user?.idUser ? `User #${req.user.idUser}` : 'Guest';
      const status = res.statusCode;

      const level = status >= 500 ? 'ERROR' : status >= 400 ? 'WARN' : 'INFO';
      writeLog(level, `${req.method} ${req.url} -> ${status} (${duration}ms) | ${userTag} | IP: ${ip}`);
    });
  }
};