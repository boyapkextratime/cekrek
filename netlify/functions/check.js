'use strict';

const { checkAccount } = require('../../outputs/apico');
const A = require('../../outputs/authlib');

exports.handler = async event => {
  if (event.httpMethod !== 'POST') {
    return { statusCode: 405, headers: { Allow: 'POST', 'Content-Type': 'application/json' }, body: JSON.stringify({ message: 'Method tidak diizinkan.' }) };
  }
  try {
    const profile = await A.requireProfile(event);
    if (!profile) return A.json(401, { message: 'Login diperlukan untuk memeriksa rekening.' });
    if (!['CS', 'MASTER', 'GM'].includes(profile.role)) return A.json(403, { message: 'Role akun tidak memiliki izin pengecekan.' });
    let input;
    try { input = JSON.parse(event.body || '{}'); }
    catch { return A.json(400, { message: 'Format JSON tidak valid.' }); }
    const result = await checkAccount(input);
    const log = {
      user_id: profile.id,
      username: profile.username,
      holder_name: String(input.accountName || input.holder || '').slice(0, 160),
      bank: String(input.bank || '').slice(0, 100),
      account_last4: String(input.accountNumber || '').replace(/\D/g, '').slice(-4),
      api_name: String(result.body.account_name || '').slice(0, 160),
      result: result.httpStatus === 200 ? (result.body.is_valid ? 'TERVALIDASI' : 'BEDA JAUH') : 'PERLU DITINJAU',
      score: typeof result.body.score === 'number' ? result.body.score : null
    };
    try { await A.supa('/rest/v1/check_logs', { method: 'POST', body: log, prefer: 'return=minimal' }); }
    catch (error) { console.error('Failed to save a masked validation audit record:', error.message); }
    return A.json(result.httpStatus, result.body);
  } catch (error) {
    if (error.message?.startsWith('Auth belum dikonfigurasi')) return A.json(503, { message: error.message });
    console.error('Account validation request failed:', error.message);
    return A.json(500, { message: 'Pengecekan tidak dapat diproses. Periksa konfigurasi server.' });
  }
};
