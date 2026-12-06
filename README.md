# Pemantau Uptime MySST

Pemantau percuma yang menyemak sistem MySST setiap ~5 minit, menghantar notifikasi ke telefon bila sistem down/pulih, dan memaparkan dashboard (uptime %, jumlah downtime, sejarah insiden).

Laman yang dipantau (ubah dalam `sites.json`):
- Portal: https://mysst.customs.gov.my/
- Login: https://sst01.customs.gov.my/account/login

**"Down"** = tidak dapat dicapai, ralat HTTP (400 ke atas, cth. 500/502), atau lebih 10 saat untuk dimuatkan. Setiap kegagalan disemak semula sekali selepas 20 saat sebelum amaran dihantar, untuk elak amaran palsu.

## Cara ia berfungsi

| Bahagian | Fungsi |
|---|---|
| `.github/workflows/monitor.yml` | GitHub Actions menjalankan semakan setiap 5 minit (percuma untuk repo awam) |
| `scripts/check.mjs` | Semak laman, rekod keputusan dalam `data/status.json`, hantar notifikasi bila status berubah |
| `index.html` | Dashboard, dipaparkan melalui GitHub Pages |
| `sites.json` | Senarai laman dan had masa (10 saat) |

## Persediaan

1. **Notifikasi telefon (ntfy)**: pasang aplikasi **ntfy** (Play Store / App Store), tekan **+**, masukkan nama topik rahsia anda (cth. `mysst-amaran-xxxxxxxxxx`), tekan Subscribe.
2. Dalam repo GitHub: **Settings → Secrets and variables → Actions → New repository secret**
   - Name: `NTFY_TOPIC`
   - Secret: nama topik yang sama seperti langkah 1
3. **Settings → Pages**: Source = *Deploy from a branch*, Branch = `main`, folder `/ (root)`, Save.
4. Tab **Actions**: jika diminta, tekan butang untuk benarkan workflow. Kemudian buka "Pantau MySST" → **Run workflow** untuk ujian pertama.
5. Dashboard: `https://<nama-pengguna>.github.io/<nama-repo>/`

### Pilihan: Telegram (selain/ganti ntfy)
Cipta bot melalui @BotFather, dapatkan token, hantar mesej ke bot, kemudian dapatkan `chat_id` dari `https://api.telegram.org/bot<TOKEN>/getUpdates`. Tambah secrets `TELEGRAM_BOT_TOKEN` dan `TELEGRAM_CHAT_ID`.

## Nota
- Jadual GitHub Actions kadang-kadang lewat beberapa minit pada waktu sibuk, jadi semakan sebenar mungkin setiap 5 hingga 15 minit.
- Pemantau ini berjalan dari pelayan GitHub (luar Malaysia). Jika laman kerajaan menyekat IP luar negara, semua semakan akan nampak "down" dari awal; semak dashboard selepas larian pertama.
- Data terperinci disimpan 7 hari; ringkasan harian 120 hari; 300 insiden terakhir.
