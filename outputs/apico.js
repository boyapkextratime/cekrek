'use strict';

const API_URL = 'https://use.api.co.id/validation/bank';
const EWALLET_NAMES = new Set(['DANA', 'OVO', 'GOPAY', 'GO PAY', 'GOPAY DRIVER', 'SHOPEEPAY', 'SHOPEE PAY', 'LINKAJA', 'LINK AJA', 'MAXIM']);

const BANK_CODES = new Map([
  ['BCA', 'bank_bca'], ['BANK CENTRAL ASIA', 'bank_bca'],
  ['BRI', 'bank_bri'], ['BANK RAKYAT INDONESIA', 'bank_bri'],
  ['BNI', 'bank_bni'], ['BANK NEGARA INDONESIA', 'bank_bni'],
  ['MANDIRI', 'bank_mandiri'], ['BANK MANDIRI', 'bank_mandiri'],
  ['BSI', 'bank_bsm'], ['BANK SYARIAH INDONESIA', 'bank_bsm'],
  ['SEABANK', 'bank_kesejahteraan_ekonomi'], ['SEA BANK', 'bank_kesejahteraan_ekonomi']
]);

function getBankCode(raw) {
  const name = String(raw || '').trim().toUpperCase().replace(/\s+/g, ' ');
  if (/^bank_[a-z0-9_]+$/.test(name.toLowerCase())) return name.toLowerCase();
  const known = BANK_CODES.get(name) || BANK_CODES.get(name.replace(/^BANK\s+/, ''));
  if (known) return known;
  // Accept the short codes documented by API.CO.ID; uncommon bank names can be entered as their API bank slug.
  return name.toLowerCase().normalize('NFKD').replace(/[\u0300-\u036f]/g, '').replace(/^bank\s+/, '').replace(/[^a-z0-9]+/g, '_').replace(/^_+|_+$/g, '');
}

async function checkAccount({ bank, accountNumber, accountName, holder }) {
  const key = String(process.env.API_CO_ID_KEY || '').trim();
  const bankName = String(bank || '').trim();
  const account = String(accountNumber || '').replace(/\D/g, '');
  const name = String(accountName || holder || '').trim();
  if (!key) return { httpStatus: 503, body: { message: 'API_CO_ID_KEY belum diatur sebagai environment variable server.' } };
  if (!bankName) return { httpStatus: 400, body: { message: 'Nama bank wajib diisi.' } };
  if (EWALLET_NAMES.has(bankName.toUpperCase().replace(/\s+/g, ' '))) return { httpStatus: 400, body: { message: 'API.CO.ID Bank Validation memeriksa rekening bank; e-wallet belum didukung oleh endpoint ini.' } };
  if (!account) return { httpStatus: 400, body: { message: 'Nomor rekening tidak valid.' } };
  if (!name) return { httpStatus: 400, body: { message: 'Nama pemilik rekening wajib diisi untuk dicocokkan.' } };

  try {
    const url = new URL(API_URL);
    url.searchParams.set('bank_code', getBankCode(bankName));
    url.searchParams.set('account_number', account);
    url.searchParams.set('account_name', name);
    const response = await fetch(url, {
      method: 'GET',
      headers: { Accept: 'application/json', 'x-api-co-id': key },
      // Keep under Netlify's 60-second synchronous function limit so auth/logging can finish.
      signal: AbortSignal.timeout(50000)
    });
    const raw = await response.text();
    let result;
    try { result = JSON.parse(raw); } catch { result = { message: raw || 'Respons provider bukan JSON.' }; }
    if (!response.ok) {
      // Log status only; never log account numbers, names, or API keys.
      console.error('API.CO.ID validation returned HTTP status:', response.status);
      return { httpStatus: response.status, body: result };
    }
    if (result?.is_success === false) return { httpStatus: 502, body: { message: result.message || result.data?.message || 'Provider menolak permintaan.' } };
    const data = result?.data && typeof result.data === 'object' ? result.data : result;
    if (typeof data.is_valid !== 'boolean') return { httpStatus: 502, body: { message: data.message || result.message || 'Respons validasi tidak lengkap dari provider.' } };
    return {
      httpStatus: 200,
      body: {
        found: true,
        account_name: data.name || '',
        is_valid: data.is_valid,
        score: typeof data.score === 'number' ? data.score : null,
        message: data.message || result.message || '',
        note: data.note || '',
        provider: 'API.CO.ID'
      }
    };
  } catch (error) {
    const timeout = error.name === 'TimeoutError' || error.name === 'AbortError';
    if (!timeout) console.error('API.CO.ID connection failed:', error.name, error.cause?.code || 'no network code');
    return { httpStatus: timeout ? 504 : 502, body: { message: timeout ? 'API.CO.ID tidak merespons dalam 50 detik.' : 'Netlify Function tidak dapat tersambung ke API.CO.ID.' } };
  }
}

module.exports = { checkAccount, getBankCode };
