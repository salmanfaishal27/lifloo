# MCP LIFLOO (langkah 1: baca-saja)

Claude bisa membaca LIFLOO lewat server MCP jarak jauh di `https://lifloo.salman-3d9.workers.dev/api/mcp`, dengan login OAuth 2.1 dari Supabase. Tool yang ada: `list_accounts`, `list_categories`, `list_transactions` (maks. 100; bisa hanya "Uncategorized"), `list_open_tasks` (maks. 200). Belum ada tool tulis.

**Belum diketahui:** Anthropic belum memastikan Duet mendukung connector kustom. Itulah yang diuji di langkah 1.

## Baca dulu: apa yang terbuka

- **Token OAuth = sesi login Anda untuk membaca.** Pemegangnya bisa membaca *semua* data LIFLOO Anda lewat Data API Supabase (termasuk jurnal dan kesehatan), bukan hanya empat tool di atas. Scope OAuth tidak membatasi ini. Token dipegang layanan Claude, bukan ditampilkan ke model.
- **Menulis diblokir di database** oleh migrasi `20261225000000_mcp_oauth_readonly.sql`: token OAuth tidak bisa INSERT/UPDATE/DELETE, baik langsung maupun lewat RPC. **Tanpa migrasi ini token bisa menulis dan menghapus.** Server MCP sengaja menolak bekerja (503) sebelum migrasi diterapkan, tetapi server OAuth Supabase tidak. Jadi terapkan migrasi **sebelum** langkah 3.
- **Akun (bukan data):** menurut kode sumber Supabase Auth saat ini, token OAuth hanya boleh membaca profil (`GET /user`), tidak bisa ganti email/password/MFA. Ini belum diuji di proyek Anda.
- **Audience:** token Supabase ber-`aud: authenticated`, tidak terikat ke URL MCP seperti yang diminta spesifikasi MCP. Server ini hanya menerima token yang punya `client_id`.
- Data yang dibaca Claude masuk ke percakapan Claude dan mengikuti pengaturan privasi akun Claude Anda.
- Catatan transaksi dan judul tugas adalah teks bebas (bisa berasal dari Notion atau tangkapan SMS); perlakukan sebagai data, bukan perintah. Berhati-hatilah bila connector lain yang bisa mengirim pesan aktif di percakapan yang sama.

## Langkah yang harus Anda lakukan sendiri

1. **Terapkan migrasi** `supabase/migrations/20261225000000_mcp_oauth_readonly.sql` (cara yang sama dengan migrasi sebelumnya, mis. SQL Editor Supabase). Dampak: menambah fungsi `is_owner()` dan kebijakan baca-saja untuk token OAuth. Aplikasi web tidak terpengaruh.
2. **Merge PR ke `main`** lalu tunggu deploy produksi.
3. **Kunci tanda tangan JWT asimetris.** Supabase Dashboard > Project Settings > JWT Keys. Bila masih "Legacy JWT secret" (HS256), migrasi lalu rotate ke ES256. **Jangan revoke secret lama** tanpa memeriksa dulu: itu juga mematikan kunci lama `anon`/`service_role` (job backup memakai secret key). Dampak: kunci publik verifikasi bisa dilihat siapa saja (memang begitu rancangannya).
4. **Site URL.** Authentication > URL Configuration: Site URL = `https://lifloo.salman-3d9.workers.dev`. Jangan hapus Redirect URL yang sudah ada.
5. **Aktifkan OAuth Server.** Authentication > OAuth Server: aktifkan, Authorization Path = `/oauth/consent`. **Dynamic client registration: biarkan MATI.** Bila dinyalakan, siapa pun di internet bisa mendaftarkan klien ke proyek Anda dan mengirimi Anda tautan persetujuan. Dampak mengaktifkan: endpoint `/auth/v1/oauth/*` menjadi publik; tetap tidak ada akses tanpa persetujuan Anda.
6. **Daftarkan klien Claude.** Authentication > OAuth Apps > Add client: nama `Claude`, redirect URI persis `https://claude.ai/api/mcp/auth_callback`, tipe confidential. Simpan Client ID dan Client Secret (secret hanya tampil sekali). Jangan tempel secret ke chat atau repo.
7. **Tambahkan connector di Claude** (claude.ai > Customize > Connectors > + Add > Add custom connector): URL `https://lifloo.salman-3d9.workers.dev/api/mcp`, pilih memakai OAuth client sendiri, isi Client ID dan Secret. Label menu bisa sedikit berbeda.
8. Klik **Connect**, login Google, lalu di halaman "Connect Claude?" periksa alamat kembali adalah `claude.ai`, baru **Approve**.

## Uji di Duet

Di chat (nyalakan connector LIFLOO di percakapan itu):

> Pakai connector LIFLOO. Sebutkan akun saya, 5 transaksi terakhir, transaksi yang masih Uncategorized, dan tugas yang belum selesai.

Terjadwal: buat scheduled task (mis. tiap pagi pukul 07.00) dengan isi:

> Pakai connector LIFLOO. Ringkas tugas yang jatuh tempo hari ini atau terlambat, dan jumlah transaksi Uncategorized. Jangan mengubah apa pun.

Jalankan sekali secara manual, lalu biarkan sekali berjalan sendiri. **Belum diverifikasi** bahwa scheduled task bisa memakai connector kustom. Cocokkan jawaban dengan aplikasi; bila Duet tidak memanggil tool sama sekali, anggap connector tidak didukung di sana.

## Mematikan / mencabut

- **Seketika (MCP saja):** SQL `revoke execute on function public.is_owner() from authenticated;` (MCP menjawab 503). Menjalankan ulang migrasi 20261225 menghidupkannya lagi.
- **Permanen:** hapus connector di Claude, hapus klien di Authentication > OAuth Apps, matikan OAuth Server. Untuk memutus sesi OAuth yang tersisa: `delete from auth.sessions where oauth_client_id is not null;`. Access token yang sudah terbit masih bisa dipakai membaca sampai kedaluwarsa (maks. 1 jam).

## Bila gagal terhubung

- 503 "MCP is not set up yet": migrasi belum diterapkan.
- 403: email akun tidak ada di `owner_allowlist`.
- Galat saat menukar token / `openid`: periksa langkah 3.
- Login selesai tapi Claude tidak menandai "connected": aplikasi mengirim header `Cross-Origin-Opener-Policy: same-origin`, yang bisa memutus jendela popup. Belum teruji; laporkan bila terjadi.

## Untuk pengembang

Kode: `lib/api/mcp.ts`, `app/api/mcp/`, `app/.well-known/oauth-protected-resource/`, `app/oauth/consent/`. Langkah 2 (tool tulis) wajib membuka kebijakan `oauth_ro_*` hanya untuk tabel dan operasi yang diperlukan, sebaiknya dibatasi ke `client_id` Claude. Tabel baru harus diberi kebijakan yang sama (diuji `npm run test:db`).
