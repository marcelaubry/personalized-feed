import { createServer } from 'node:http';
import { createReadStream, existsSync, statSync } from 'node:fs';
import path from 'node:path';
import { fileURLToPath } from 'node:url';

const rootDir = path.resolve(path.dirname(fileURLToPath(import.meta.url)), '..');
const distDir = path.join(rootDir, 'dist');
const port = Number(process.env.PORT ?? 4173);

const mimeTypes = {
  '.css': 'text/css; charset=utf-8',
  '.html': 'text/html; charset=utf-8',
  '.js': 'text/javascript; charset=utf-8',
  '.json': 'application/json; charset=utf-8',
  '.png': 'image/png',
  '.svg': 'image/svg+xml',
  '.webmanifest': 'application/manifest+json'
};

createServer((request, response) => {
  const url = new URL(request.url, `http://localhost:${port}`);
  let filePath = path.normalize(path.join(distDir, decodeURIComponent(url.pathname)));
  if (!filePath.startsWith(distDir)) {
    response.writeHead(403).end('Forbidden');
    return;
  }
  if (!existsSync(filePath) || statSync(filePath).isDirectory()) filePath = path.join(distDir, 'index.html');
  const extension = path.extname(filePath);
  response.writeHead(200, {
    'content-type': mimeTypes[extension] ?? 'application/octet-stream',
    'cache-control': extension === '.html' || url.pathname.includes('/data/') ? 'no-store' : 'public, max-age=3600'
  });
  createReadStream(filePath).pipe(response);
}).listen(port, () => {
  console.log(`Previewing dist at http://localhost:${port}`);
});
