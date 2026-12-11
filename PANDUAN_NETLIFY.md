# RekeningCheck — setup login berjenjang

Dashboard memakai Supabase untuk akun dan catatan aktivitas, serta Netlify Functions untuk menerapkan izin di server. Password akun dan API key tidak ditanam di HTML.

## 1. Siapkan Supabase

1. Buat project di [supabase.com](https://supabase.com/).
2. Buka **SQL Editor → New query**, lalu jalankan seluruh isi `supabase/schema.sql`. Jika project sudah pernah memakai skema sebelumnya, jalankan ulang supaya tabel riwayat admin ikut dibuat. Untuk database yang sudah dibuat, jalankan `supabase/migration_allow_delete_account.sql` sekali agar riwayat audit dapat mencatat penghapusan akun.
3. Dari **Project Settings → API**, siapkan Project URL, publishable key, dan secret key. Secret key hanya dipakai server.

## 2. Deploy di Netlify

Unggah isi paket dengan struktur folder tetap utuh. Netlify memakai `netlify.toml`, folder `site`, `netlify/functions`, `outputs`, dan `supabase`.

Di **Project configuration → Environment variables**, isi:

| Key | Isi |
| --- | --- |
| `SUPABASE_URL` | Project URL Supabase |
| `SUPABASE_ANON_KEY` | Publishable key Supabase |
| `SUPABASE_SECRET_KEY` | Secret key Supabase, hanya server |
| `SESSION_SECRET` | Nilai acak rahasia minimal 32 karakter |
| `API_CO_ID_KEY` | API key validasi bank API.CO.ID |
| `INITIAL_GM_ID` | ID utama GM pertama |
| `INITIAL_GM_PASSWORD` | Password GM pertama, 6–12 huruf/angka |

ID utama hanya GM dan dibuat otomatis saat GM pertama login dengan ID/password awal yang sama seperti variabel Netlify. GM wajib mengganti password awal. Setelah akun GM berhasil dibuat, hapus `INITIAL_GM_PASSWORD`, simpan perubahan, dan deploy ulang. GM bisa membuat akun Master dan CS. Master tidak disiapkan sebagai ID utama.

## 3. Hak akses dan alur akun

- **GM:** membuat akun Master atau CS, mereset password Master/CS, menghapus akun Master/CS, melihat semua riwayat cek rekening dan semua aktivitas akun.
- **Master:** membuat, mereset, atau menghapus akun CS saja; melihat riwayat cek rekening akun sendiri dan riwayat siapa yang mereset password CS.
- **CS:** mengecek rekening dan melihat riwayat cek rekening akun sendiri.
- Semua role dapat memakai tombol **CEK REKENING** untuk satu data atau antrean untuk beberapa data.
- Password akun diisi manual saat dibuat atau direset, 6–12 karakter dan hanya huruf/angka. Password tidak dicatat ke riwayat.

Untuk membuat akun, buka panel **Kelola akun**, masukkan ID, pilih level yang tersedia, lalu masukkan password. Master hanya melihat pilihan CS. GM melihat pilihan Master dan CS. Reset password dilakukan lewat tombol pada baris akun dan kolom password manual.

Riwayat pengecekan menyimpan nama input, bank, empat digit terakhir nomor rekening, nama API yang dikembalikan, status, skor, dan petugas. Riwayat akun mencatat siapa yang membuat akun atau mereset password, target, level, dan waktu; data password tidak direkam.

Endpoint API.CO.ID yang dipasang hanya memvalidasi rekening bank, belum e-wallet. Permintaan mengirim nama, bank, dan nomor rekening ke provider.

## 4. Keamanan

- Simpan `SUPABASE_SECRET_KEY`, `SESSION_SECRET`, dan `API_CO_ID_KEY` sebagai environment variables rahasia yang dapat diakses Functions; jangan unggah ke GitHub atau HTML.
- Sesi dashboard berlaku 8 jam dan memakai cookie `HttpOnly`, `Secure`, serta `SameSite=Strict`.
- Reset password membatalkan sesi lama akun sasaran.
- API key yang pernah dibagikan di chat sebaiknya dicabut dan diganti.

## File deploy

- `site/index.html`
- `netlify.toml`
- `netlify/functions/auth.js`
- `netlify/functions/check.js`
- `outputs/authlib.js`
- `outputs/apico.js`
- `supabase/schema.sql` (jalankan di Supabase SQL Editor)

