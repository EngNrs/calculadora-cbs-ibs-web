#!/usr/bin/env node
/**
 * Servidor da interface web.
 *
 * - Entrega os arquivos estáticos de ./public
 * - Repassa tudo o que chega em /api/* para a Calculadora de Tributos oficial
 *   (definida em API_URL). Assim o navegador fala só com este servidor e não
 *   esbarra em CORS, que a API oficial não habilita.
 * - Com --piloto, usa a API pública do ambiente piloto da Receita (não precisa de Java).
 * - Com --demo (ou API_URL=demo), responde com um simulador local (mock/mock-api.js),
 *   útil para ver a tela sem subir a API. Os valores do simulador são fictícios.
 *
 * Sem dependências: requer apenas Node.js 18+.
 */
import http from 'node:http';
import fs from 'node:fs';
import path from 'node:path';
import { fileURLToPath } from 'node:url';

const __dirname = path.dirname(fileURLToPath(import.meta.url));

const PORT = Number(process.env.PORT || 3000);
const API_PILOTO = 'https://piloto-cbs.tributos.gov.br/servico/calculadora-consumo/api';
const API_URL = process.argv.includes('--demo') ? 'demo'
  : process.argv.includes('--piloto') ? API_PILOTO
  : (process.env.API_URL || 'http://localhost:8080/api').replace(/\/+$/, '');
const DEMO = API_URL.toLowerCase() === 'demo';
const PUBLIC_DIR = path.join(__dirname, 'public');

const MIME = {
  '.html': 'text/html; charset=utf-8',
  '.css': 'text/css; charset=utf-8',
  '.js': 'text/javascript; charset=utf-8',
  '.json': 'application/json; charset=utf-8',
  '.svg': 'image/svg+xml',
  '.png': 'image/png',
  '.ico': 'image/x-icon',
};

const mock = DEMO ? await import('./mock/mock-api.js') : null;

// Cabeçalhos da API oficial que a interface lê
const HEADERS_REPASSADOS = ['content-type', 'x-warning-dados-simulados', 'cache-control'];

async function proxy(req, res, apiPath) {
  const chunks = [];
  for await (const c of req) chunks.push(c);
  const body = chunks.length ? Buffer.concat(chunks) : undefined;

  if (DEMO) {
    let r;
    try { r = mock.handle(req.method, apiPath, body ? body.toString('utf8') : ''); }
    catch (err) { r = { status: 500, body: { title: 'Erro no simulador', status: 500, detail: err.message } }; }
    res.writeHead(r.status, { 'content-type': 'application/json; charset=utf-8', ...(r.headers || {}) });
    return res.end(JSON.stringify(r.body));
  }

  try {
    const upstream = await fetch(API_URL + apiPath, {
      method: req.method,
      headers: { 'content-type': req.headers['content-type'] || 'application/json', accept: 'application/json' },
      body: ['GET', 'HEAD'].includes(req.method) ? undefined : body,
      signal: AbortSignal.timeout(30000),
    });
    const headers = {};
    for (const h of HEADERS_REPASSADOS) {
      const v = upstream.headers.get(h);
      if (v) headers[h] = v;
    }
    res.writeHead(upstream.status, headers);
    res.end(Buffer.from(await upstream.arrayBuffer()));
  } catch (err) {
    res.writeHead(502, { 'content-type': 'application/json; charset=utf-8' });
    res.end(JSON.stringify({
      title: 'API indisponível',
      status: 502,
      detail: `Não consegui falar com a Calculadora em ${API_URL}. Ela está rodando? (${err.cause?.code || err.name})`,
    }));
  }
}

function serveStatic(req, res, urlPath) {
  const rel = urlPath === '/' ? 'index.html' : decodeURIComponent(urlPath).replace(/^\/+/, '');
  const file = path.normalize(path.join(PUBLIC_DIR, rel));
  if (!file.startsWith(PUBLIC_DIR)) {
    res.writeHead(403); return res.end();
  }
  fs.readFile(file, (err, data) => {
    if (err) { res.writeHead(404); return res.end('Não encontrado'); }
    res.writeHead(200, { 'content-type': MIME[path.extname(file)] || 'application/octet-stream' });
    res.end(data);
  });
}

const server = http.createServer((req, res) => {
  const url = new URL(req.url, 'http://localhost');
  if (url.pathname === '/config.json') {
    res.writeHead(200, { 'content-type': 'application/json; charset=utf-8' });
    return res.end(JSON.stringify({ demo: DEMO, api: DEMO ? 'simulador local' : API_URL }));
  }
  if (url.pathname.startsWith('/api/')) {
    return proxy(req, res, url.pathname.slice(4) + url.search);
  }
  serveStatic(req, res, url.pathname);
});

server.listen(PORT, () => {
  console.log(`Interface: http://localhost:${PORT}`);
  console.log(DEMO ? 'Modo demonstração: valores FICTÍCIOS (sem a API oficial).' : `API: ${API_URL}`);
});
