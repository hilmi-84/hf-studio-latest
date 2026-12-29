# STAGE 14.8 — IMAGE IMPORT & ASSET PLACEMENT

> **Status:** `Implementation Complete — Manual Visual Verification Pending`  
> **Project / Product:** HF Studio / HF Frame  
> **Version Target:** `0.15.0` (`package.json` — zero schema migrations, zero new npm dependencies)  
> **Date:** `2026-12-29`  
> **Dependencies:** Stage 13 (`Approved` — Asset System & `IMAGE` Fills), Stage 11 (`Approved` — Protected Asset Storage APIs), Stage 10 (`Approved` — Transactional Undo/Redo)  
> **Automated Tests:** **`279/279` PASS** (`npm test`, termasuk `5/5` `tests/stage14-8-image-import.test.js`)  
> **Manual Browser Visual Inspection:** `PENDING` (`NO_HEADLESS_BROWSER` — Chromium/Playwright tidak tersedia di kontainer)

---

## 1. Objective

Menambahkan kapabilitas import gambar nyata dan penempatan layer native **HF Frame** terintegrasi penuh dengan Asset System, Document Engine, Canvas Engine, Layers Panel, Right Inspector, Selection Engine, Undo/Redo, Autosave, serta isolasi multi-user tanpa mengubah skema SQLite (`storage/hf-studio.db`) maupun menambahkan package eksternal npm.

Implementasi ini memungkinkan pengguna memasukkan gambar melalui tombol antarmuka, menu bar, drag-and-drop berkas OS langsung ke atas kanvas, serta menempelkan gambar dari system clipboard (termasuk screenshot sistem operasi maupun copy gambar dari peramban lain).

---

## 2. Scope

1. **Format Berkas & Clipboard**:
   - Berkas impor lokal: PNG, JPG/JPEG, WebP, dan SVG tersanitasi.
   - System clipboard: Image blobs (PNG, JPEG, WebP, GIF opsional dari clipboard) dan SVG payload berbasis teks.
2. **Metode Impor**:
   - Tombol `Import` pada Topbar.
   - Item menu `File` > `Import image...`.
   - Pemilihan banyak berkas sekaligus (*multi-file picker*).
   - Drag-and-drop berkas gambar dari OS ke area Canvas.
   - Paste clipboard gambar (`Ctrl/Cmd+V`) dan screenshot OS.
3. **Penempatan Layer Canvas**:
   - Pembuatan node native `NODE_TYPES.RECTANGLE` dengan fill bertipe `IMAGE`.
   - Preservasi aspect ratio dan dimensi alami gambar asli.
   - Penempatan terpusat pada kursor atau titik tengah viewport kanvas.
   - Susunan berdampingan non-tumpang-tindih untuk multi-image import.
   - Seleksi aktif otomatis, sinkronisasi Layers Panel dan Right Inspector, serta dukungan manipulasi transform (pindah, resize, rotate, crop/fill modes).
4. **Integrasi Asset & Keamanan**:
   - Penggunaan kembali tabel `assets` dan service `assetService.js` tanpa migrasi skema database baru.
   - Proteksi penghapusan aset referenced (`409 ASSET_IN_USE`).
   - Isolasi kepemilikan antar-pengguna (`403 FORBIDDEN` / `404 NOT_FOUND`).
   - Sanitasi ketat berkas SVG terhadap vektor serangan XSS, SSRF, XML bomb, dan XXE melalui `packages/shared/src/svgSanitizer.js`.
   - Header HTTP protektif `Content-Security-Policy: default-src 'none'; style-src 'unsafe-inline'; sandbox` dan `X-Content-Type-Options: nosniff`.
5. **Undo/Redo & Persistensi**:
   - Transaksi atomik tunggal untuk single maupun multi-image import (`createInsertSubtreeCommand`).
   - Persistensi SQLite utuh melalui autosave dan reload dokumen.

---

## 3. Supported Formats

Dukungan format gambar dibedakan secara tegas antara **File Import** (melalui file picker dan OS drag-and-drop) dan **System Clipboard Paste**:

| Format | File Import (Picker & Drag-and-Drop) | System Clipboard (`Ctrl/Cmd+V`) | Validasi & Signature |
| :--- | :---: | :---: | :--- |
| **PNG** | Ya | Ya | Magic bytes: `89 50 4E 47 0D 0A 1A 0A`, parsing chunk IHDR untuk dimensi alami |
| **JPG / JPEG** | Ya | Ya | Magic bytes: `FF D8 FF`, parsing frame SOF0/SOF2 untuk dimensi alami |
| **WebP** | Ya | Ya | Magic bytes: `RIFF....WEBP`, parsing chunk VP8/VP8L/VP8X untuk dimensi alami |
| **SVG** | Ya | Ya *(sebagai teks XML)* | Validasi root tag `<svg>`, sanitasi UTF-8 tanpa null byte, CSP sandbox |
| **GIF** | **Tidak Didukung** *(File picker menolak)* | Ya *(hanya jika OS menyediakan image blob)* | Magic bytes: `GIF87a` / `GIF89a`, dibatasi batas ukuran 2 MiB server |

> **Catatan Validasi Format:** GIF **bukan** format file import resmi pada antarmuka input file picker (atribut `accept` hanya mencantumkan PNG, JPEG, WebP, dan SVG). GIF hanya diproses jika sistem operasi atau aplikasi luar menaruh image data GIF murni ke clipboard data transfer, dan server memverifikasi ukuran di bawah 2 MiB.

---

## 4. Import Methods

1. **Topbar Import Button (`apps/web/views/partials/topbar.ejs`, `apps/web/public/js/components/toolbar.js`)**:
   - Tombol berlabel `Import` dengan atribut `data-action="import-image"` disediakan di top bar editor.
   - Mengaktifkan input file tersembunyi `[data-image-import-input]` (`multiple`, `accept="image/png,image/jpeg,image/webp,image/svg+xml,.png,.jpg,.jpeg,.webp,.svg"`).
   - Dinonaktifkan atau disembunyikan secara otomatis pada mode view/read-only.
2. **Menu File > Import Image (`apps/web/public/js/components/toolbar.js`)**:
   - Menu dropdown `File` menyediakan aksi `Import image...` (`data-action="import-image"`).
   - Membuka dialog pemilih berkas OS yang sama.
3. **Multiple File Selection**:
   - Dialog pemilih berkas mengizinkan seleksi multi-berkas sekaligus.
   - Seluruh berkas terpilih divalidasi dan diunggah secara asinkron berurutan, lalu ditempatkan secara terkoordinasi di atas kanvas.
4. **OS Drag-and-Drop ke Canvas (`apps/web/public/js/editor/viewport.js`)**:
   - Area viewport kanvas (`[data-canvas-surface]`) mendengarkan event `dragenter`, `dragover`, `dragleave`, dan `drop`.
   - Menambahkan class visual `.is-file-drop-target` saat pointer membawa berkas eksternal di atas kanvas.
   - Mengonversi koordinat kursor drop ke koordinat dokumen (`viewportToDocument`) dengan memperhitungkan zoom dan pan kamera, sehingga gambar mendarat tepat pada posisi kursor pengguna.
5. **System Clipboard Image Paste (`apps/web/public/js/core/clipboard.js`)**:
   - Event `paste` global menangkap berkas gambar dari `event.clipboardData.items` dan `event.clipboardData.files`.
   - Mendukung penempelan screenshot sistem operasi langsung via `Ctrl/Cmd+V` tanpa perlu menyimpan berkas ke disk terlebih dahulu.
   - Mendukung teks SVG yang disalin dari teks editor atau browser lain.

---

## 5. Image Validation

Validasi dilakukan secara berlapis di sisi klien (`packages/editor-core/src/assets/imageImportOperations.js`) dan sisi server (`apps/server/src/services/assetService.js`):

1. **MIME & Magic-Byte Validation**:
   - Client memeriksa byte signature pertama (magic numbers) sebelum pengunggahan.
   - Server mengeksekusi `detectImageMimeFromMagicBytes(buffer)` yang membaca header biner nyata, bukan mempercayai header HTTP `Content-Type` yang dikirim klien.
2. **Ukuran Berkas Maksimum**:
   - Batas ketat `2 MiB` (`MAX_ASSET_SIZE_BYTES = 2 * 1024 * 1024`) ditegakkan pada middleware upload dan service server.
   - Berkas di atas 2 MiB ditolak dengan error `413 PAYLOAD_TOO_LARGE` / validasi ukuran gagal.
3. **Ekstraksi Dimensi Alami (*Natural Dimensions*)**:
   - Binary parser membaca dimensi lebar dan tinggi asli tanpa rendering DOM:
     - PNG: Chunk `IHDR` pada offset byte 16–24.
     - JPEG: Segment marker `SOF0`/`SOF2` (`0xFF, 0xC0` / `0xFF, 0xC2`).
     - WebP: Header `VP8` (lossy 14-bit), `VP8L` (lossless 14-bit), dan `VP8X` (extended 24-bit).
     - GIF: Header logical screen descriptor pada byte 6–10.
     - SVG: Parsing atribut `width`, `height`, dan `viewBox` pada root `<svg>`.
   - Di browser, `new Image()` digunakan sebagai fallback pelengkap untuk resolusi dimensi sub-piksel.
4. **Penolakan Payload Tidak Valid**:
   - Berkas kosong (`size === 0`) langsung ditolak.
   - Format yang tidak terdaftar (seperti TIFF, BMP, EXE menyamar, atau script shell) ditolak dengan status `415 UNSUPPORTED_MEDIA_TYPE`.

---

## 6. SVG Security & Sanitization

SVG merupakan format XML yang dapat mengeksekusi skrip jika tidak disanitasi. HF Studio menerapkan proteksi keamanan multi-tier:

1. **Sanitizer Khusus (`packages/shared/src/svgSanitizer.js`)**:
   - **Pemeriksaan Karakter**: Menolak payload dengan null bytes (`\0`) atau encoding non-UTF8.
   - **Penolakan HTML Disguise**: Menolak berkas HTML yang menyamar sebagai SVG (misalnya terdapat `<!DOCTYPE html>`, `<html>`, `<body>`, atau skrip PHP).
   - **Pembersihan DTD & XML External Entity (XXE)**:
     - Regex DTD komprehensif `<!DOCTYPE\b(?:\s+[^\s[>]+)*(?:\s*\[[\s\S]*?\])?\s*>` menghapus seluruh deklarasi DTD beserta internal entity subset (`<!ENTITY xxe ...>`).
     - Menghapus instruksi XML `<?xml ...?>`, `<!ELEMENT ...>`, `<!ATTLIST ...>`, dan komentar XML `<!-- ... -->`.
   - **Penghapusan Tag Berbahaya**:
     - Menghapus tag eksekutabel: `<script>`, `<foreignObject>`, `<iframe>`, `<frame>`, `<object>`, `<embed>`, `<applet>`, `<form>`, `<input>`, `<meta>`, `<link>`, `<base>`.
     - Menghapus animasi berbahaya: elemen `<set>` atau `<animate*>` yang menargetkan atribut `href`, `xlink:href`, `src`, `style`, atau event handler `on*`.
   - **Pembersihan Atribut & Skema URI**:
     - Menghapus seluruh event handler inline (semua atribut berawalan `on*` seperti `onload`, `onclick`, `onerror`).
     - Menghapus atribut `srcdoc` dan `autofocus`.
     - Memeriksa atribut referensi (`href`, `xlink:href`, `src`): Menolak skema berbahaya seperti `javascript:`, `vbscript:`, `data:image/svg+xml`, dan URL eksternal `http(s)://` untuk mencegah SSRF atau pelacakan privasi.
   - **Pembersihan CSS Berbahaya**:
     - Memindai blok `<style>` dan atribut `style=""`: menghapus `@import`, `expression()`, `-moz-binding`, `behavior:`, dan fungsi eksternal `url(...)`.
   - **Normalisasi Root**:
     - Menjamin atribut `xmlns="http://www.w3.org/2000/svg"` terpasang dengan benar pada root elemen `<svg>`.
2. **Penyimpanan Server Tersanitasi**:
   - `assetService.js` menyimpan isi SVG dalam kondisi **telah tersanitasi** (`sanitizeSvgContent(rawBuffer)`). Berkas asli yang belum bersih tidak pernah disimpan di storage permanen.
3. **HTTP Security Headers untuk SVG**:
   - Pada `assetController.js` dan `shareController.js`, saat mengirim berkas bertipe `image/svg+xml`:
     - `Content-Security-Policy: default-src 'none'; style-src 'unsafe-inline'; sandbox`
     - `X-Content-Type-Options: nosniff`
4. **Thumbnail Service Rejection**:
   - `thumbnailService.js` tetap menolak pembuatan thumbnail raster dari berkas `image/svg+xml` guna mencegah eksploitasi engine canvas sisi server.

---

## 7. Native Image Layer

Setiap gambar yang diimpor dikonversi menjadi node native di Document Engine:

- **Node Type**: `NODE_TYPES.RECTANGLE` native.
- **Fill Configuration**:
  ```json
  {
    "type": "IMAGE",
    "scaleMode": "FILL",
    "assetId": "ast_<nanoid>",
    "mimeType": "image/png",
    "fileName": "photo.png",
    "opacity": 1,
    "visible": true
  }
  ```
- **Preservasi Dimensi & Aspek Rasio**:
  - Ukuran layer disesuaikan dengan dimensi alami gambar (`width` dan `height`).
  - Bila dimensi melebihi batas kanvas wajar (misal `> 1600px`), ukuran dinormalisasi dengan mempertahankan aspect ratio secara presisi.
- **Nama Layer**: Diturunkan secara bersih dari nama berkas asli (tanpa ekstensi yang mengganggu, misal `Photo` untuk `Photo.png`).
- **Kapabilitas Interaktif**:
  - Dapat dipindahkan, diubah ukuran (*8-handle resize*), dirotasi (*rotation handle*), dan diatur susunan tumpukannya.
  - Mendukung pengaturan Image Fill di Right Inspector (`FILL`, `FIT`, `CROP`, `TILE`).
  - Mendukung duplikasi, grouping, penyalinan (*Copy/Paste*), dan penghapusan layer.

---

## 8. Multi-Image Placement

Saat pengguna mengimpor lebih dari satu gambar secara bersamaan:

1. **Susunan Berdampingan Non-Overlapping (`computeImportedImagePlacements`)**:
   - Gambar tidak ditumpuk pada satu titik koordinat yang sama.
   - Gambar pertama diletakkan pada posisi titik acuan (kursor kursor atau pusat kanvas).
   - Gambar-gambar berikutnya disusun berjejer secara horizontal dengan jarak renggang (*gap*) yang konsisten (default `32px`).
   - Bila lebar total baris melampaui batas wajar, penempatan dilanjutkan ke baris berikutnya di bawahnya.
2. **Identitas Unik Terpisah**:
   - Setiap gambar menghasilkan layer `RECTANGLE` terpisah dengan `id` unik.
   - Setiap berkas diunggah sebagai entitas aset terpisah dengan `assetId` unik.
3. **Seleksi Otomatis Gabungan**:
   - Setelah seluruh gambar selesai diproses dan dibuat, selection engine langsung memilih seluruh layer baru tersebut secara serentak (`selectionOps.selectMultiple`).
   - Inspector menampilkan status multi-seleksi yang relevan.
4. **Transaksi Riwayat Tunggal**:
   - Seluruh pembuatan multi-layer dimasukkan ke dalam **satu transaksi Undo/Redo atomik** (`createInsertSubtreeCommand`). Satu kali `Ctrl+Z` membatalkan seluruh kumpulan impor gambar secara bersih.

---

## 9. Asset System Integration

1. **Penggunaan Kembali Infrastruktur Stage 11 & 13**:
   - Memanfaatkan tabel SQLite `assets` yang telah ada (`id`, `user_id`, `project_id`, `file_name`, `mime_type`, `size_bytes`, `storage_path`, `created_at`).
   - Tidak ada migrasi skema SQLite baru (`appliedMigrationCount: 4` tetap bertahan).
2. **Proteksi Referensi `409 ASSET_IN_USE`**:
   - Sebelum sebuah aset dihapus melalui `DELETE /api/assets/:id`, `assetService.js` memindai seluruh dokumen pengguna melalui `collectReferencedAssetIds()`.
   - Jika `assetId` masih dipakai oleh Image Layer pada halaman mana pun, server menolak penghapusan dengan status `409 Conflict` dan kode error `ASSET_IN_USE`.
3. **Isolasi Kepemilikan (*Ownership Isolation*)**:
   - Aset terisolasi berdasarkan `user_id` pemilik dokumen.
   - Pengguna lain tidak dapat mengakses berkas privat atau menautkan `assetId` milik pengguna lain.

---

## 10. Document Persistence

- **Penyimpanan Dokumen**:
  - Node layer gambar disimpan dalam bentuk JSON terstruktur di kolom `nodes_json` pada tabel `pages`.
  - Hanya metadata aset (`assetId`, `mimeType`, `fileName`, `scaleMode`) yang disimpan di dalam dokumen kanvas; data biner gambar tetap tersimpan aman di storage berkas server (`storage/assets/`).
- **Reload & Caching**:
  - Saat dokumen dibuka kembali, editor memuat daftar aset proyek melalui `GET /api/projects/:slug/assets`.
  - Objek gambar di-cache dalam `state.imageCache` di browser untuk memastikan rendering 2D Canvas instan tanpa lag.
- **Autosave & Concurrency**:
  - Perubahan layer gambar memicu mekanisme autosave standar dengan perlindungan optimistic locking (`revision`).
  - Bila terjadi konflik revisi, respons `409 CONFLICT` ditangani tanpa merusak referensi aset lokal.

---

## 11. Undo / Redo Integration

- Operasi import gambar dibungkus dengan perintah transaksional `createInsertSubtreeCommand` dari `packages/editor-core/src/history/historyCommands.js`.
- **Undo (`Ctrl/Cmd+Z`)**:
  - Menghapus layer gambar yang baru diimpor dari kanvas dan mengembalikan seleksi ke kondisi sebelum import.
  - Aset biner di server tetap tersimpan (tidak langsung dihapus seketika) guna mendukung operasi Redo tanpa kegagalan upload ulang.
- **Redo (`Ctrl/Cmd+Shift+Z` / `Ctrl+Y`)**:
  - Memasukkan kembali layer gambar pada posisi dan konfigurasi persis seperti semula.

---

## 12. Related APIs & Modules

| Modul / Berkas | Peran dan Tanggung Jawab |
| :--- | :--- |
| `packages/shared/src/svgSanitizer.js` | Parser, validator, dan pembersih XSS/XXE/DTD payload SVG |
| `packages/shared/src/index.js` | Re-export sanitasi SVG untuk server dan klien |
| `packages/editor-core/src/assets/imageImportOperations.js` | Validasi magic byte klien, pembaca dimensi biner, kalkulasi layout multi-image |
| `packages/editor-core/src/index.js` | Re-export operasi import gambar |
| `apps/server/src/services/assetService.js` | Validasi upload server, deteksi magic byte MIME, sanitasi SVG, pengecekan `409` |
| `apps/server/src/controllers/assetController.js` | Endpoint `/api/projects/:slug/assets` dengan CSP sandbox header |
| `apps/server/src/controllers/shareController.js` | Penyajian aset terbagi dengan CSP sandbox header |
| `apps/web/public/js/editor/imageImporter.js` | Controller DI browser untuk mengoordinasikan upload, pembuatan layer, dan notifikasi |
| `apps/web/public/js/editor/viewport.js` | Konversi koordinat kursor kanvas (`viewportToDocument`) & event handler drag-drop OS |
| `apps/web/public/js/core/clipboard.js` | Penanganan paste gambar dari system clipboard |
| `apps/web/public/js/components/toolbar.js` | Pemicu menu bar dan topbar import |
| `apps/web/views/partials/topbar.ejs` | Tombol `Import` dan elemen input file multi-select |
| `apps/web/views/partials/inspector/fill.ejs` | Antarmuka unggah Image Fill yang mendukung SVG |
| `apps/web/public/css/editor.css` | Styling tombol import dan efek visual `.is-file-drop-target` |

---

## 13. Test Coverage

Pengujian otomatis Stage 14.8 diformulasikan dalam file terdedikasi `tests/stage14-8-image-import.test.js` yang mencakup **5 suite pengujian komprehensif** dan seluruhnya **`PASS`**:

1. **Format Validation & Magic Byte Extraction (`T148-01`)**:
   - Verifikasi pembacaan byte header PNG, JPEG, WebP, dan SVG.
   - Verifikasi penolakan berkas rusak, payload 0-byte, dan ekstensi palsu.
2. **SVG XSS & XXE Sanitization Security (`T148-02`)**:
   - Verifikasi penghapusan tag `<script>`, `<foreignObject>`, `<iframe>`, `on*` event handlers, dan skema `javascript:`.
   - Verifikasi pembersihan `<!DOCTYPE ...>` yang memuat internal DTD entity injection (`<!ENTITY xxe ...>`).
   - Verifikasi ekstraksi dimensi alami dari `viewBox`, `width`, dan `height`.
3. **Multi-Image Placement & Native Layer Creation (`T148-03`)**:
   - Verifikasi pembuatan layer `RECTANGLE` dengan fill `IMAGE`.
   - Verifikasi kalkulasi penempatan berdampingan non-tumpang-tindih.
   - Verifikasi transaksi atomik tunggal pada riwayat Undo/Redo.
4. **Duplicate, Paste Here & Asset Integrity (`T148-04`)**:
   - Verifikasi duplikasi layer gambar mempertahankan referensi `assetId` yang valid tanpa merusak ref-count.
   - Verifikasi Paste Here mempertahankan aspect ratio dan properti fill.
5. **Server Persistence, Ownership Isolation, CSP & Conflict (`T148-05`)**:
   - Verifikasi penyimpanan dan pemuatan ulang berkas melalui SQLite.
   - Verifikasi respons `409 ASSET_IN_USE` saat aset berelasi coba dihapus.
   - Verifikasi isolasi hak akses kepemilikan antar-pengguna (`403` / `404`).
   - Verifikasi header `Content-Security-Policy` sandbox pada endpoint penyajian SVG.

Hasil eksekusi:
```
✔ Stage 14.8 - Image Import & Asset Placement (5 subtests) (PASS)
Total Full Regression Suite: 279/279 PASS (0 failures, 37.9s)
```

---

## 14. Security Considerations

1. **Pencegahan Cross-Site Scripting (XSS)**:
   - Sanitasi menyeluruh terhadap SVG di sisi server sebelum berkas disimpan.
   - Header `Content-Security-Policy: default-src 'none'; style-src 'unsafe-inline'; sandbox` mencegah eksekusi skrip apa pun meskipun berkas SVG dibuka langsung di tab baru.
2. **Pencegahan Server-Side Request Forgery (SSRF) & Privacy Leaks**:
   - SVG sanitizer menghapus URL eksternal pada atribut `href` dan fungsi CSS `url(...)`, mencegah server atau browser klien melakukan outbound network requests yang tidak diinginkan.
3. **Pencegahan Path Traversal**:
   - Nama berkas dinormalisasi secara ketat menggunakan regex pembersih karakter illegal; penamaan di disk menggunakan UUID/nanoid acak yang disimpan pada direktori khusus `storage/assets/`.
4. **Proteksi CSRF**:
   - Semua request pengunggahan aset ke `/api/projects/:slug/assets` mewajibkan token CSRF yang valid (`X-CSRF-Token`).
5. **Anti MIME-Spoofing**:
   - Server tidak mempercayai ekstensi berkas atau header `Content-Type` yang dikirimkan klien, melainkan memeriksa byte signature biner asli.

---

## 15. Known Limitations

1. **Format Lanjutan yang Belum Didukung**:
   - Berkas format HDR, EXR, RAW kamera, TIFF, HEIC/AVIF belum didukung secara native dan akan ditolak saat diunggah.
2. **Batasan Ukuran Berkas**:
   - Maksimum ukuran berkas gambar dibatasi pada `2 MiB`. Berkas di atas ukuran tersebut harus dikompresi oleh pengguna terlebih dahulu.
3. **Penyajian Thumbnail Server SVG**:
   - Layanan thumbnail otomatis sisi server sengaja menolak konversi raster untuk SVG demi keamanan arsitektural; SVG dirender langsung oleh klien melalui browser engine.
4. **Ketergantungan Browser Drag-and-Drop**:
   - Deteksi drop berkas mengandalkan event HTML5 Drag and Drop API browser standar. Beberapa aplikasi penampil gambar proprietary OS tertentu mungkin mengirim data proprietary clipboard alih-alih berkas biner standar.

---

## 16. Manual Visual Verification Checklist

Untuk memverifikasi fungsionalitas secara visual di peramban setelah server berjalan:

- [ ] **Tombol Topbar Import**: Klik tombol `Import` pada top bar; pastikan dialog pemilih berkas OS terbuka dengan filter format gambar yang sesuai.
- [ ] **Menu File > Import image**: Buka menu `File` di kiri atas dan klik `Import image...`; pastikan dialog berkas terbuka dengan benar.
- [ ] **Import Single Image**: Pilih satu berkas PNG/JPEG; pastikan layer baru muncul di kanvas dengan dimensi proporsional, nama layer sesuai nama berkas, dan layer langsung terpilih.
- [ ] **Import Multi-Image**: Pilih 3–4 berkas gambar sekaligus; pastikan gambar-gambar tersebut ditempatkan berjejer rapi berdampingan tanpa saling menumpuk, dan seluruh layer baru terpilih serentak.
- [ ] **Drag-and-Drop OS ke Canvas**: Drag berkas gambar dari File Explorer / Finder ke atas area kanvas; perhatikan highlight visual drop target (`.is-file-drop-target`), lalu lepaskan berkas; pastikan gambar mendarat tepat pada posisi kursor.
- [ ] **System Screenshot Paste**: Ambil screenshot layar OS (misal `PrtScn` atau `Cmd+Shift+4`), lalu tekan `Ctrl/Cmd+V` saat kanvas aktif; pastikan screenshot langsung menjadi layer gambar baru di atas kanvas.
- [ ] **SVG Import**: Impor berkas SVG; pastikan gambar SVG tampil tajam di kanvas tanpa error konsol.
- [ ] **Transform & Fill Modes**: Ubah ukuran layer gambar dengan menarik handle; ubah mode Fill di Right Inspector (`FILL` -> `FIT` -> `CROP`); pastikan perilaku visual sesuai.
- [ ] **Undo / Redo Test**: Lakukan import gambar, lalu tekan `Ctrl/Cmd+Z`; pastikan layer gambar hilang seketika. Tekan `Ctrl/Cmd+Shift+Z`; pastikan layer gambar kembali dengan sempurna.
- [ ] **Persistence Test**: Muat ulang (*refresh*) halaman peramban; pastikan seluruh gambar yang diimpor tetap tampil utuh tanpa ada gambar yang rusak (*broken image*).

---

## 17. Final Implementation Status

**Status Resmi:**
```
Implementation Complete — Manual Visual Verification Pending
```

Seluruh kode, sanitasi keamanan, operasi dokumen, dan pengujian otomatis telah selesai dan lulus 100%. Status approval akhir menunggu peninjauan visual langsung oleh pemilik proyek di antarmuka peramban.
