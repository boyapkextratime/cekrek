'use strict';

const http = require('node:http');
const fs = require('node:fs');
const path = require('node:path');
const checkHandler = require('../netlify/functions/check').handler;
const authHandler = require('../netlify/functions/auth').handler;

const HOST = '127.0.0.1';
const PORT = 3210;
const INDEX = path.join(__dirname, 'index.html');

function json(res, status, data) {
  res.writeHead(status, { 'Content-Type': 'application/json; charset=utf-8', 'Cache-Control': 'no-store', 'X-Content-Type-Options': 'nosniff' });
  res.end(JSON.stringify(data));
}

function readJson(req) {
  return new Promise((resolve, reject) => {
    let body = '';
    req.on('data', chunk => {
      body += chunk;
      if (body.length > 20000) { reject(new Error('Request terlalu besar.')); req.destroy(); }
    });
    req.on('end', () => { try { resolve(JSON.parse(body || '{}')); } catch { reject(new Error('Format JSON tidak valid.')); } });
    req.on('error', reject);
  });
}

async function invokeFunction(handler, req, res, url) {
  let body = '';
  if (req.method !== 'GET' && req.method !== 'HEAD') {
    try { body = await readJson(req); body = JSON.stringify(body); }
    catch (error) { return json(res, 400, { message: error.message }); }
  }
  const result = await handler({
    httpMethod: req.method,
    headers: req.headers,
    queryStringParameters: Object.fromEntries(url.searchParams.entries()),
    body
  });
  res.writeHead(result.statusCode || 200, result.headers || {});
  res.end(result.body || '');
}

const server = http.createServer(async (req, res) => {
  const url = new URL(req.url, 'http://' + HOST + ':' + PORT);
  if (req.method === 'GET' && (url.pathname === '/' || url.pathname === '/index.html')) {
    fs.readFile(INDEX, (error, data) => {
      if (error) return json(res, 500, { message: 'index.html tidak ditemukan.' });
      res.writeHead(200, { 'Content-Type': 'text/html; charset=utf-8', 'Cache-Control': 'no-store' });
      res.end(data);
    });
    return;
  }
  if (req.method === 'GET' && url.pathname === '/health') return json(res, 200, { ok: true, provider: 'API.CO.ID' });
  if (url.pathname === '/api/auth') return invokeFunction(authHandler, req, res, url);
  if (url.pathname === '/api/check') return invokeFunction(checkHandler, req, res, url);
  return json(res, 404, { message: 'Rute tidak ditemukan.' });
});

server.listen(PORT, HOST, () => {
  console.log('Dashboard siap: http://' + HOST + ':' + PORT);
  console.log('Provider: API.CO.ID Bank Validation');
  console.log('Required environment: API_CO_ID_KEY, SUPABASE_URL, SUPABASE_ANON_KEY, SUPABASE_SECRET_KEY, SESSION_SECRET');
  console.log('Tekan Ctrl+C untuk menutup server.');
});
