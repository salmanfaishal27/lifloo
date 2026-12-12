# LIFLOO — Personal Life OS

> Dokumen produk: [docs/LIFLOO_Product_Foundation_v1.0.docx](docs/LIFLOO_Product_Foundation_v1.0.docx)

Starter frontend untuk LIFLOO, aplikasi manajemen kehidupan pribadi (private single-user).

## Fitur prototype
- Overview dashboard
- Ringkasan keuangan, task, habit, goals
- Sidebar navigation
- Quick capture transaksi
- Toggle dark/light mode
- Navigasi antar-menu berbasis state
- Data contoh (mock data), belum terhubung database

## Teknologi
- Next.js App Router
- React + TypeScript
- Tailwind CSS v4
- Lucide React

## Menjalankan secara lokal
Persyaratan: Node.js versi LTS yang kompatibel dengan Next.js.

```bash
npm install
npm run dev
```

Buka http://localhost:3000

## Build production
```bash
npm run build
npm start
```

## Struktur
```text
lifloo/
├── docs/
│   └── LIFLOO_Product_Foundation_v1.0.docx
├── app/
│   ├── globals.css
│   ├── layout.tsx
│   └── page.tsx
├── components/
│   └── lifloo-dashboard.tsx
├── package.json
└── README.md
```

## Catatan penting
Ini adalah starter UI frontend dengan data statis/mock. Belum tersedia:
- Database dan persistensi data
- Login/autentikasi
- Sinkronisasi antarperangkat
- Backup/restore
- Integrasi kalender/bank
- AI assistant yang benar-benar terhubung

Tahap berikutnya adalah merancang skema database dan API, lalu menghubungkan modul satu per satu.
