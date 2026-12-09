/**
 * ODIN PLATFORM - POSTO NOTA REAL (PERNAMBUCO)
 * Servidor Web REST API & Servidor de Arquivos Estáticos.
 */

const http = require('http');
const fs = require('fs');
const path = require('path');
const db = require('./db');

const PORT = process.env.PORT || 8090;
const PUBLIC_DIR = path.join(__dirname, '../public');
const PFX = "** [PostoNotaRealServer] * ";

const MIME_TYPES = {
  '.html': 'text/html; charset=UTF-8',
  '.css': 'text/css',
  '.js': 'application/javascript',
  '.json': 'application/json',
  '.png': 'image/png',
  '.jpg': 'image/jpeg',
  '.svg': 'image/svg+xml',
  '.ico': 'image/x-icon'
};

const server = http.createServer((req, res) => {
  res.setHeader('Access-Control-Allow-Origin', '*');
  res.setHeader('Access-Control-Allow-Methods', 'GET, POST, OPTIONS');
  res.setHeader('Access-Control-Allow-Headers', 'Content-Type');

  if (req.method === 'OPTIONS') {
    res.writeHead(204);
    res.end();
    return;
  }

  const reqUrl = new URL(req.url, `http://${req.headers.host}`);
  const pathname = reqUrl.pathname;

  if (pathname === '/api/health') {
    console.log(`${PFX}[TRACE] GET /api/health`);
    res.writeHead(200, { 'Content-Type': 'application/json' });
    res.end(JSON.stringify({
      status: 'UP',
      app: 'Posto Nota Real PE',
      uf: 'Pernambuco',
      timestamp: new Date().toISOString()
    }));
    return;
  }

  if (pathname === '/api/stats') {
    console.log(`${PFX}[TRACE] GET /api/stats`);
    const stats = db.getStatistics();
    res.writeHead(200, { 'Content-Type': 'application/json' });
    res.end(JSON.stringify({ success: true, stats }));
    return;
  }

  if (pathname === '/api/postos') {
    console.log(`${PFX}[TRACE] GET /api/postos com params: ${reqUrl.search}`);
    const municipio = reqUrl.searchParams.get('municipio');
    const bandeira = reqUrl.searchParams.get('bandeira');
    const minScore = reqUrl.searchParams.get('minScore');
    const statusANP = reqUrl.searchParams.get('statusANP');

    const result = db.filterPostos({ municipio, bandeira, minScore, statusANP });
    res.writeHead(200, { 'Content-Type': 'application/json' });
    res.end(JSON.stringify({ success: true, count: result.length, data: result }));
    return;
  }

  if (pathname.startsWith('/api/postos/')) {
    const id = pathname.replace('/api/postos/', '');
    console.log(`${PFX}[TRACE] GET /api/postos/${id}`);
    const posto = db.getPostoById(id);
    if (!posto) {
      res.writeHead(404, { 'Content-Type': 'application/json' });
      res.end(JSON.stringify({ success: false, error: 'Posto não encontrado' }));
      return;
    }
    res.writeHead(200, { 'Content-Type': 'application/json' });
    res.end(JSON.stringify({ success: true, data: posto }));
    return;
  }

  let filePath = path.join(PUBLIC_DIR, pathname === '/' ? 'index.html' : pathname);
  const ext = path.extname(filePath).toLowerCase();
  const contentType = MIME_TYPES[ext] || 'application/octet-stream';

  fs.readFile(filePath, (err, content) => {
    if (err) {
      if (err.code === 'ENOENT') {
        res.writeHead(404, { 'Content-Type': 'text/plain' });
        res.end('404 Not Found - Posto Nota Real PE');
      } else {
        res.writeHead(500, { 'Content-Type': 'text/plain' });
        res.end(`Server Error: ${err.code}`);
      }
    } else {
      res.writeHead(200, { 'Content-Type': contentType });
      res.end(content, 'utf8');
    }
  });
});

server.listen(PORT, () => {
  console.log(`\n⛽ [POSTO NOTA REAL PERNAMBUCO] Servidor rodando na porta ${PORT}`);
  console.log(`🌐 Local: http://localhost:${PORT}`);
  console.log(`📊 API Stats: http://localhost:${PORT}/api/stats`);
  console.log(`☁️ Ready for Render.com Deployment\n`);
});
