'use strict';

const crypto = require('node:crypto');

const COOKIE_NAME = '__Host-rekeningcheck';
const SESSION_SECONDS = 8 * 60 * 60;
function config() {
  const url = String(process.env.SUPABASE_URL || '').replace(/\/+$/, '');
  const anonKey = String(process.env.SUPABASE_ANON_KEY || process.env.SUPABASE_PUBLISHABLE_KEY || '');
  const adminKey = String(process.env.SUPABASE_SECRET_KEY || process.env.SUPABASE_SERVICE_ROLE_KEY || '');
  const sessionSecret = String(process.env.SESSION_SECRET || '');
  if (!url || !anonKey || !adminKey || sessionSecret.length < 32) throw new Error('Auth belum dikonfigurasi. Atur SUPABASE_URL, SUPABASE_ANON_KEY, SUPABASE_SECRET_KEY, dan SESSION_SECRET (minimal 32 karakter).');
  return { url, anonKey, adminKey, sessionSecret };
}
function json(statusCode, body, extraHeaders = {}) {
  return { statusCode, headers: { 'Content-Type': 'application/json; charset=utf-8', 'Cache-Control': 'no-store', 'X-Content-Type-Options': 'nosniff', ...extraHeaders }, body: JSON.stringify(body) };
}
function cookieHeader(value, maxAge = SESSION_SECONDS) {
  return `${COOKIE_NAME}=${value}; Path=/; HttpOnly; Secure; SameSite=Strict; Max-Age=${maxAge}`;
}
function readCookie(event) {
  const raw = event.headers?.cookie || event.headers?.Cookie || '';
  const pair = raw.split(';').map(x => x.trim()).find(x => x.startsWith(COOKIE_NAME + '='));
  return pair ? decodeURIComponent(pair.slice(COOKIE_NAME.length + 1)) : '';
}
function base64url(value) { return Buffer.from(value).toString('base64url'); }
function makeSession(userId, secret, version = 1) {
  const payload = base64url(JSON.stringify({ sub: userId, sv: version, exp: Math.floor(Date.now() / 1000) + SESSION_SECONDS }));
  const sig = crypto.createHmac('sha256', secret).update(payload).digest('base64url');
  return `${payload}.${sig}`;
}
function verifySession(token, secret) {
  const [payload, supplied, extra] = String(token || '').split('.');
  if (!payload || !supplied || extra) return null;
  const expected = crypto.createHmac('sha256', secret).update(payload).digest();
  let actual;
  try { actual = Buffer.from(supplied, 'base64url'); } catch { return null; }
  if (actual.length !== expected.length || !crypto.timingSafeEqual(actual, expected)) return null;
  try {
    const data = JSON.parse(Buffer.from(payload, 'base64url').toString('utf8'));
    if (!data.sub || !Number.isFinite(data.exp) || data.exp <= Date.now() / 1000) return null;
    return data;
  } catch { return null; }
}
async function supa(path, { method = 'GET', body, key = 'admin', prefer } = {}) {
  const cfg = config();
  const apiKey = key === 'anon' ? cfg.anonKey : cfg.adminKey;
  const headers = { apikey: apiKey, Accept: 'application/json' };
  // Opaque sb_* keys belong in apikey only. Legacy JWT API keys also need a bearer header.
  if (!apiKey.startsWith('sb_')) headers.Authorization = `Bearer ${apiKey}`;
  if (body !== undefined) headers['Content-Type'] = 'application/json';
  if (prefer) headers.Prefer = prefer;
  const response = await fetch(cfg.url + path, { method, headers, body: body === undefined ? undefined : JSON.stringify(body), signal: AbortSignal.timeout(20000) });
  const raw = await response.text();
  let data = {}; try { data = raw ? JSON.parse(raw) : {}; } catch { data = { message: raw.slice(0, 500) }; }
  if (!response.ok) {
    const error = new Error(data.msg || data.message || data.error_description || data.error || `Supabase membalas HTTP ${response.status}.`);
    error.status = response.status;
    throw error;
  }
  return data;
}
async function getProfileById(id) {
  const rows = await supa(`/rest/v1/app_users?select=id,username,role,active,must_change_password,session_version&id=eq.${encodeURIComponent(id)}&limit=1`);
  return rows[0] || null;
}
async function getProfileByUsername(username) {
  const rows = await supa(`/rest/v1/app_users?select=id,username,role,active,must_change_password,session_version&username=eq.${encodeURIComponent(username)}&limit=1`);
  return rows[0] || null;
}
async function requireProfile(event) {
  const cfg = config();
  const session = verifySession(readCookie(event), cfg.sessionSecret);
  if (!session) return null;
  const profile = await getProfileById(session.sub);
  return profile?.active && Number(profile.session_version || 1) === Number(session.sv || 1) ? profile : null;
}
async function adminCreateAuthUser(username, password) {
  const email = `${username.toLowerCase()}@users.rekeningcheck.test`;
  const response = await supa('/auth/v1/admin/users', { method: 'POST', body: { email, password, email_confirm: true, user_metadata: { username } } });
  const user = response.user || response;
  if (!user.id) throw new Error('Supabase membuat akun tanpa mengembalikan ID pengguna.');
  return user;
}
function usernameToEmail(username) { return `${String(username).trim().toLowerCase()}@users.rekeningcheck.test`; }
function randomPassword() { return crypto.randomBytes(12).toString('base64url'); }

module.exports = { COOKIE_NAME, SESSION_SECONDS, config, json, cookieHeader, readCookie, makeSession, verifySession, supa, getProfileById, getProfileByUsername, requireProfile, adminCreateAuthUser, usernameToEmail, randomPassword };
