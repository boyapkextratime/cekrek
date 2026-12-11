'use strict';

const RAPIDAPI_URL = 'https://indorek-cek-rekening-bank-indonesia.p.rapidapi.com/account-inquiry';
const RAPIDAPI_HOST = 'indorek-cek-rekening-bank-indonesia.p.rapidapi.com';

const CHANNEL_CODES = new Map([
  ['BCA','014'],['BANK CENTRAL ASIA','014'],['MANDIRI','008'],['BANK MANDIRI','008'],
  ['BRI','002'],['BANK RAKYAT INDONESIA','002'],['BNI','009'],['BANK NEGARA INDONESIA','009'],
  ['BSI','451'],['BANK SYARIAH INDONESIA','451'],['BTN','200'],['BANK TABUNGAN NEGARA','200'],
  ['CIMB','022'],['CIMB NIAGA','022'],['DANAMON','011'],['BANK DANAMON','011'],
  ['PERMATA','013'],['BANK PERMATA','013'],['MAYBANK','016'],['BANK MAYBANK','016'],
  ['PANIN','019'],['PANIN BANK','019'],['OCBC','028'],['OCBC NISP','028'],
  ['DBS','046'],['DBS INDONESIA','046'],['UOB','023'],['UOB INDONESIA','023'],
  ['MUAMALAT','147'],['BANK MUAMALAT','147'],['BJB','110'],['BANK BJB','110'],
  ['BANK DKI','111'],['DKI','111'],['BANK JATENG','113'],['JATENG','113'],
  ['BANK JATIM','114'],['JATIM','114'],['BPD BALI','129'],['BANK BALI','129'],
  ['JAGO','542'],['BANK JAGO','542'],['SEABANK','535'],['SEA BANK','535'],
  ['BLU','501'],['BLU BCA DIGITAL','501'],['NEO','490'],['BANK NEO COMMERCE','490'],
  ['SUPERBANK','688'],['OVO','OVO'],['DANA','DANA'],['GOPAY','GOPAY'],['GO PAY','GOPAY'],
  ['GOPAY DRIVER','GOPAYDRIVER'],['SHOPEEPAY','SHOPEEPAY'],['SHOPEE PAY','SHOPEEPAY'],
  ['LINKAJA','LINKAJA'],['MAXIM','MAXIM']
]);

function getChannelCode(raw) {
  const name = String(raw || '').trim().toUpperCase().replace(/\s+/g, ' ');
  if (/^\d{3,4}$/.test(name)) return name;
  return CHANNEL_CODES.get(name) || CHANNEL_CODES.get(name.replace(/^BANK\s+/, '')) || null;
}

async function checkAccount({ bank, accountNumber, apiKey = process.env.RAPIDAPI_KEY }) {
  const key = String(apiKey || '').trim();
  const account = String(accountNumber || '').replace(/\D/g, '');
  const channelCode = getChannelCode(bank);
  if (!key) return { httpStatus: 503, body: { message: 'Environment variable RAPIDAPI_KEY belum diatur.' } };
  if (!channelCode) return { httpStatus: 400, body: { message: 'Bank/channel belum dikenali. Periksa nama atau kode channel IndoRek.' } };
  if (!account) return { httpStatus: 400, body: { message: 'Nomor rekening/HP tidak valid.' } };

  try {
    const response = await fetch(RAPIDAPI_URL, {
      method: 'POST',
      headers: {
        Accept: 'application/json',
        'Content-Type': 'application/json',
        'x-rapidapi-host': RAPIDAPI_HOST,
        'x-rapidapi-key': key
      },
      body: JSON.stringify({ channel_code: channelCode, account_number: account }),
      signal: AbortSignal.timeout(25000)
    });
    const raw = await response.text();
    let result;
    try { result = JSON.parse(raw); }
    catch { result = { message: raw || 'Respons provider bukan JSON.' }; }
    if (!response.ok) return { httpStatus: response.status, body: result };

    const data = result && typeof result.data === 'object' && result.data !== null ? result.data : result;
    const accountName = data.account_name || data.accountName || data.name || '';
    return {
      httpStatus: 200,
      body: {
        found: Boolean(accountName),
        account_name: accountName,
        message: result.message || (accountName ? 'The account is valid' : 'Nama pemilik tidak ditemukan.'),
        provider: 'IndoRek / RapidAPI'
      }
    };
  } catch (error) {
    const timeout = error.name === 'TimeoutError' || error.name === 'AbortError';
    return {
      httpStatus: timeout ? 504 : 502,
      body: { message: timeout ? 'IndoRek tidak merespons dalam 25 detik.' : 'Tidak dapat menghubungi RapidAPI.' }
    };
  }
}

module.exports = { checkAccount };
