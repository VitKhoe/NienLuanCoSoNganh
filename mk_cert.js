import fs from 'node:fs';
import { execSync } from 'node:child_process';
import selfsigned from 'selfsigned';

const attrs = [{ name: 'commonName', value: 'localhost' }];
const opts = {
  days: 365,
  keySize: 2048,
  algorithm: 'sha256',
  extensions: [
    { name: 'basicConstraints', cA: true }, // Bắt buộc để Edge/Chrome/OpenSSL chấp nhận làm Root CA
    { name: 'keyUsage', keyCertSign: true, digitalSignature: true, keyEncipherment: true },
    {
      name: 'subjectAltName',
      altNames: [
        { type: 2, value: 'localhost' },
        { type: 7, ip: '127.0.0.1' },
        { type: 7, ip: '192.168.1.19' },
      ],
    },
  ],
};

const result = selfsigned.generate(attrs, opts);
const pems = typeof result.then === 'function' ? await result : result;

fs.mkdirSync('certs', { recursive: true });
fs.writeFileSync('certs/privkey.pem', pems.private);
fs.writeFileSync('certs/fullchain.pem', pems.cert);
console.log('✅ Đã tạo xong chứng chỉ mới trong thư mục certs/');

// Xóa các chứng chỉ localhost cũ trong Windows để tránh xung đột, sau đó nạp bản mới
try {
  execSync(
    'powershell -Command "Get-ChildItem Cert:\\CurrentUser\\Root | Where-Object { $_.Subject -like \'*localhost*\' } | Remove-Item; Import-Certificate -FilePath \'certs/fullchain.pem\' -CertStoreLocation Cert:\\CurrentUser\\Root"',
    { stdio: 'inherit' }
  );
  console.log('✅ Đã đồng bộ chứng chỉ mới vào Windows Trusted Root Store!');
} catch (err) {
  console.error('❌ Lỗi khi nạp vào Windows:', err.message);
}