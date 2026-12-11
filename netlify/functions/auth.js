'use strict';

const A = require('../../outputs/authlib');

function cleanUsername(value) { return String(value || '').trim().toLowerCase(); }
function validUsername(value) { return /^[a-z0-9][a-z0-9._-]{2,29}$/.test(value); }
function validPassword(value) { return /^[A-Za-z0-9]{6,12}$/.test(String(value || '')); }
function safeError(error) {
  if (/fetch failed|timeout|network/i.test(error.message)) return 'Layanan autentikasi belum merespons. Coba lagi sebentar.';
  if (error.status === 401 || error.status === 403) return 'ID atau kata sandi salah atau akun tidak berhak melakukan tindakan ini.';
  if (error.status === 429) return 'Terlalu banyak percobaan. Tunggu beberapa saat lalu coba lagi.';
  if (error.status >= 500) return 'Layanan autentikasi sedang bermasalah.';
  return error.message || 'Permintaan tidak dapat diproses.';
}
async function seedInitialAccount(username, password) {
  const id = cleanUsername(process.env.INITIAL_GM_ID), pass = process.env.INITIAL_GM_PASSWORD;
  if (!id || !pass || id !== username || pass !== password) return;
  if (await A.getProfileByUsername(username)) return;
  const email = A.usernameToEmail(username);
  let authUser;
  try { authUser = await A.adminCreateAuthUser(username, password); }
  catch (error) {
    if (error.status !== 422 && error.status !== 400) throw error;
    const result = await A.supa('/auth/v1/admin/users?page=1&per_page=1000');
    authUser = (result.users || []).find(user => String(user.email || '').toLowerCase() === email);
    if (!authUser) throw error;
  }
  try {
    await A.supa('/rest/v1/app_users', { method: 'POST', body: { id: authUser.id, username, role: 'GM', active: true, must_change_password: true }, prefer: 'return=minimal' });
  } catch (error) {
    if (error.status !== 409) {
      try { await A.supa(`/auth/v1/admin/users/${encodeURIComponent(authUser.id)}`, { method: 'DELETE' }); } catch {}
      throw error;
    }
  }
}
async function login(username, password) {
  if (!username || !password) return A.json(400, { message: 'Masukkan ID login dan kata sandi.' });
  if (!validPassword(password)) return A.json(400, { message: 'Password harus 6–12 karakter dan hanya memakai huruf atau angka.' });
  await seedInitialAccount(username, password);
  const tokenData = await A.supa('/auth/v1/token?grant_type=password', { method: 'POST', key: 'anon', body: { email: A.usernameToEmail(username), password } });
  const profile = await A.getProfileById(tokenData.user?.id);
  if (!profile || !profile.active) return A.json(403, { message: 'Akun belum diaktifkan atau tidak memiliki akses dashboard.' });
  const cfg = A.config();
  return A.json(200, { ok: true, profile }, { 'Set-Cookie': A.cookieHeader(A.makeSession(profile.id, cfg.sessionSecret, profile.session_version)) });
}
async function writeAdminLog(actor, action, target, targetId = target.id) {
  await A.supa('/rest/v1/admin_logs', { method: 'POST', body: { actor_user_id: actor.id, actor_username: actor.username, actor_role: actor.role, action, target_user_id: targetId, target_username: target.username, target_role: target.role }, prefer: 'return=minimal' });
}
async function createAccount(actor, body) {
  const username = cleanUsername(body.username), role = String(body.role || '');
  const password = String(body.password || '');
  if (!validUsername(username)) return A.json(400, { message: 'ID harus 3–30 karakter, dimulai huruf/angka, dan hanya memakai huruf, angka, titik, garis bawah, atau tanda hubung.' });
  if (!['CS', 'MASTER'].includes(role) || (actor.role === 'MASTER' && role !== 'CS') || !['MASTER', 'GM'].includes(actor.role)) return A.json(403, { message: 'Master hanya dapat membuat CS. GM dapat membuat Master atau CS.' });
  if (!validPassword(password)) return A.json(400, { message: 'Password harus 6–12 karakter dan hanya memakai huruf atau angka.' });
  if (await A.getProfileByUsername(username)) return A.json(409, { message: 'ID tersebut sudah dipakai.' });
  const authUser = await A.adminCreateAuthUser(username, password);
  const target = { id: authUser.id, username, role };
  try {
    await A.supa('/rest/v1/app_users', { method: 'POST', body: { id: authUser.id, username, role, active: true, must_change_password: false, created_by: actor.id }, prefer: 'return=minimal' });
    await writeAdminLog(actor, 'CREATE_ACCOUNT', target);
  } catch (error) {
    try { await A.supa(`/auth/v1/admin/users/${encodeURIComponent(authUser.id)}`, { method: 'DELETE' }); } catch {}
    throw error;
  }
  return A.json(201, { ok: true, username, role, message: `Akun ${role} berhasil dibuat. Password yang kamu masukkan sudah aktif.` });
}
async function resetAccount(actor, body) {
  const username = cleanUsername(body.username), password = String(body.password || '');
  if (!['MASTER', 'GM'].includes(actor.role)) return A.json(403, { message: 'Hanya Master atau GM yang dapat mereset akun.' });
  if (!validPassword(password)) return A.json(400, { message: 'Password harus 6–12 karakter dan hanya memakai huruf atau angka.' });
  const target = await A.getProfileByUsername(username);
  const permitted = target && (actor.role === 'GM' ? ['MASTER', 'CS'].includes(target.role) : target.role === 'CS');
  if (!permitted) return A.json(404, { message: actor.role === 'GM' ? 'Akun Master atau CS tidak ditemukan.' : 'Master hanya dapat mereset akun CS.' });
  await A.supa(`/auth/v1/admin/users/${encodeURIComponent(target.id)}`, { method: 'PUT', body: { password } });
  const nextVersion = Number(target.session_version || 1) + 1;
  await A.supa(`/rest/v1/app_users?id=eq.${encodeURIComponent(target.id)}`, { method: 'PATCH', body: { must_change_password: false, session_version: nextVersion } });
  await writeAdminLog(actor, 'RESET_PASSWORD', target);
  return A.json(200, { ok: true, username, message: `Password akun ${target.role} berhasil direset; password yang dimasukkan sekarang aktif.` });
}
async function deleteAccount(actor, body) {
  const username = cleanUsername(body.username);
  if (!['MASTER', 'GM'].includes(actor.role)) return A.json(403, { message: 'Hanya Master atau GM yang dapat menghapus akun.' });
  const target = await A.getProfileByUsername(username);
  const permitted = target && (actor.role === 'GM' ? ['MASTER', 'CS'].includes(target.role) : target.role === 'CS');
  if (!permitted) return A.json(404, { message: actor.role === 'GM' ? 'Akun Master atau CS tersebut tidak ditemukan.' : 'Master hanya dapat menghapus akun CS.' });
  await A.supa(`/auth/v1/admin/users/${encodeURIComponent(target.id)}`, { method: 'DELETE' });
  // Keep an audit entry while removing the FK to the deleted auth user.
  try { await writeAdminLog(actor, 'DELETE_ACCOUNT', target, null); }
  catch (error) { console.error('Failed to save account deletion audit record:', error.message); }
  return A.json(200, { ok: true, username, message: `Akun ${username} berhasil dihapus.` });
}
async function changePassword(profile, body) {
  const password = String(body.newPassword || '');
  if (!validPassword(password)) return A.json(400, { message: 'Password harus 6–12 karakter dan hanya memakai huruf atau angka.' });
  await A.supa(`/auth/v1/admin/users/${encodeURIComponent(profile.id)}`, { method: 'PUT', body: { password } });
  const sessionVersion = Number(profile.session_version || 1) + 1;
  await A.supa(`/rest/v1/app_users?id=eq.${encodeURIComponent(profile.id)}`, { method: 'PATCH', body: { must_change_password: false, session_version: sessionVersion } });
  return A.json(200, { ok: true, profile: { ...profile, must_change_password: false, session_version: sessionVersion } }, { 'Set-Cookie': A.cookieHeader(A.makeSession(profile.id, A.config().sessionSecret, sessionVersion)) });
}
async function listManagedUsers(profile) {
  if (!['MASTER', 'GM'].includes(profile.role)) return A.json(403, { message: 'Akses hanya untuk Master atau GM.' });
  const roleFilter = profile.role === 'GM' ? 'in.(MASTER,CS)' : 'eq.CS';
  const rows = await A.supa(`/rest/v1/app_users?select=username,role,active,created_at&role=${roleFilter}&order=created_at.desc`);
  return A.json(200, { users: rows });
}
async function listCheckHistory(profile) {
  const scope = profile.role === 'GM' ? '' : `&user_id=eq.${encodeURIComponent(profile.id)}`;
  const rows = await A.supa(`/rest/v1/check_logs?select=id,username,holder_name,bank,account_last4,api_name,result,score,created_at&order=created_at.desc&limit=500${scope}`);
  return A.json(200, { logs: rows });
}
async function clearCheckHistory(profile) {
  if (!['MASTER', 'GM'].includes(profile.role)) return A.json(403, { message: 'Hanya Master atau GM yang dapat menghapus riwayat pengecekan.' });
  // Master clears their own rows; GM can clear every check log.
  const scope = profile.role === 'GM' ? 'id=gt.0' : `user_id=eq.${encodeURIComponent(profile.id)}`;
  await A.supa(`/rest/v1/check_logs?${scope}`, { method: 'DELETE', prefer: 'return=minimal' });
  return A.json(200, { ok: true, message: profile.role === 'GM' ? 'Riwayat pengecekan semua akun sudah dihapus.' : 'Riwayat pengecekan akun Master ini sudah dihapus.' });
}
async function listAdminHistory(profile) {
  if (profile.role === 'CS') return A.json(403, { message: 'Akses hanya untuk Master atau GM.' });
  const scope = profile.role === 'MASTER' ? '&action=eq.RESET_PASSWORD&target_role=eq.CS' : '';
  const rows = await A.supa(`/rest/v1/admin_logs?select=actor_username,actor_role,action,target_username,target_role,created_at&order=created_at.desc&limit=500${scope}`);
  return A.json(200, { logs: rows });
}
exports.handler = async event => {
  if (event.httpMethod === 'OPTIONS') return { statusCode: 204, headers: { 'Cache-Control': 'no-store' }, body: '' };
  if (!['GET', 'POST'].includes(event.httpMethod)) return A.json(405, { message: 'Method tidak diizinkan.' }, { Allow: 'GET, POST' });
  try {
    const action = event.httpMethod === 'GET' ? String(event.queryStringParameters?.action || 'me') : String(JSON.parse(event.body || '{}').action || '');
    const body = event.httpMethod === 'POST' ? JSON.parse(event.body || '{}') : {};
    if (event.httpMethod === 'POST' && action === 'login') return await login(cleanUsername(body.username), String(body.password || ''));
    if (event.httpMethod === 'POST' && action === 'logout') return A.json(200, { ok: true }, { 'Set-Cookie': A.cookieHeader('', 0) });
    const profile = await A.requireProfile(event);
    if (!profile) return A.json(401, { message: 'Sesi habis. Silakan login kembali.' });
    if (event.httpMethod === 'GET' && action === 'me') return A.json(200, { profile });
    if (event.httpMethod === 'GET' && action === 'users') return await listManagedUsers(profile);
    if (event.httpMethod === 'GET' && action === 'history') return await listCheckHistory(profile);
    if (event.httpMethod === 'GET' && action === 'admin-history') return await listAdminHistory(profile);
    if (event.httpMethod === 'POST' && action === 'clear-history') return await clearCheckHistory(profile);
    if (event.httpMethod === 'POST' && action === 'create-account') return await createAccount(profile, body);
    if (event.httpMethod === 'POST' && action === 'reset-account') return await resetAccount(profile, body);
    if (event.httpMethod === 'POST' && action === 'delete-account') return await deleteAccount(profile, body);
    if (event.httpMethod === 'POST' && action === 'change-password') return await changePassword(profile, body);
    return A.json(400, { message: 'Aksi tidak dikenal.' });
  } catch (error) {
    const message = safeError(error);
    const status = error.status === 429 ? 429 : error.status === 409 ? 409 : error.status === 400 ? 400 : error.status === 422 ? 400 : error.status === 401 ? 401 : error.status === 403 ? 403 : 500;
    return A.json(status, { message });
  }
};
