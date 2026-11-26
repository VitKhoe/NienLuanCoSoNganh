import http from 'node:http';
import https from 'node:https';
import fs from 'node:fs';
import createServer from './routes/index.js';
import { logger } from './utils/logger.js';

try {
  process.loadEnvFile?.();
} catch {}

const host = 'localhost';
const httpsPort = Number(process.env.PORT) || 443;
const httpPort = 80;

http.createServer((req, res) => {
  const reqHost = req.headers.host?.replace(/:\d+$/, ''); 
  res.writeHead(301, { Location: `https://${reqHost}${req.url}` });
  res.end();
}).listen(httpPort, host, () => {
  console.log(`HTTP Redirect Server đang chạy trên ${host}:${httpPort}`);
});

const sslOptions = {
  key: fs.readFileSync('./certs/privkey.pem'),  
  cert: fs.readFileSync('./certs/fullchain.pem') 
};

const app = createServer();

https.createServer(sslOptions, (req, res) => {
  res.setHeader('Strict-Transport-Security', 'max-age=31536000; includeSubDomains; preload');
  logger.logRequest(req, res);
  app.emit('request', req, res);
}).listen(httpsPort, host, () => {
  console.log(`HTTPS Server đang chạy trên ${host}:${httpsPort}`);
});s