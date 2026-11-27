// Đối chiếu mật khẩu tài khoản test trong MySQL (dùng cấu hình .env của dự án).
// Chạy: node tests/grading/check-password.mjs
import fs from 'node:fs';
import path from 'node:path';
import db from '../../src/models/db.js';

const file = path.join(process.cwd(), 'grading-output', 'grading-results.json');
const { user } = JSON.parse(fs.readFileSync(file, 'utf8'));

const [rows] = await db.query('SELECT idUser, userName, email, pWD FROM user WHERE email = ?', [user.email]);
const [plain] = await db.query("SELECT COUNT(*) c FROM user WHERE pWD NOT LIKE 'scrypt$%'");
const [total] = await db.query('SELECT COUNT(*) c FROM user');

const row = rows[0];
const out = {
  email: user.email,
  found: !!row,
  storedPrefix: row ? row.pWD.slice(0, 20) + '...' : null,
  storedLength: row ? row.pWD.length : null,
  isScryptHash: row ? /^scrypt\$[0-9a-f]{32}\$[0-9a-f]{128}$/.test(row.pWD) : false,
  equalsPlaintext: row ? row.pWD === user.password : null,
  usersWithUnhashedPassword: Number(plain[0].c),
  totalUsers: Number(total[0].c)
};
console.log(JSON.stringify(out, null, 2));
const res = JSON.parse(fs.readFileSync(file, 'utf8'));
res.dbPasswordCheck = out;
fs.writeFileSync(file, JSON.stringify(res, null, 2));
process.exit(0);
