# STAGE 19 — HTML to Design Importer (Historical Proposal — Superseded)

> *(Catatan penamaan berkas & status: filename `STAGE-18-HTML-TO-DESIGN.md` dipertahankan sebagai arsip historis untuk kompatibilitas tautan. Sesuai keputusan resmi pemilik proyek `2026-12-29`, milestone Beta dihapus dan scope resmi **Stage 19** ditetapkan sebagai **[`STAGE 19 — Web to Frame`](./STAGE-19-WEB-TO-FRAME.md)** yang saat ini berstatus `In Progress`.)*

- **Stage ID:** `STAGE-19` *(Superseded Draft — lihat [`STAGE-19-WEB-TO-FRAME.md`](./STAGE-19-WEB-TO-FRAME.md))*
- **Status:** **`Superseded by STAGE-19-WEB-TO-FRAME.md`** *(Draft historis; isi di bawah dipertahankan sebagai referensi desain awal)*
- **Dependencies:** `STAGE-03` (Document Engine), `STAGE-04` (Canvas Engine), `STAGE-09` (Text Engine), `STAGE-10` (Undo/Redo), `STAGE-11` (Asset APIs), `STAGE-12` (File Management & Thumbnails), `STAGE-13` (Advanced Graphics — gradien, image fills, masking, Bézier/SVG), `STAGE-18` (Developer Mode & Design Handoff), `STAGE-18.5` (Developer Mode & Editor UI Refinement)
- **Target Architecture:** Pure `@hf-fig/html-to-design` ES Modules di `packages/` + Express API route terproteksi + integrasi tab **HTML to Design** yang sudah ada sebagai placeholder di `apps/web/views/partials/left-sidebar.ejs`
- **Stack Wajib:** Express 4, EJS 7, Pure CSS3, Vanilla JS ES Modules, HTML Canvas 2D, SQLite + Drizzle ORM *(tanpa React/TS/bundler)*
- **Updated:** `2026-12-29` *(disinkronkan dengan `STAGE-19-WEB-TO-FRAME.md`)*

---

## 1. Tujuan & Prinsip Desain

Membangun importer **HTML/CSS → Node Desain Native HF Fig** agar pengguna dapat menempelkan kode HTML & CSS atau mengimpor file `.html`/`.css` yang didukung menjadi hierarki layer/frame/shape/text/image native yang dapat diedit penuh di **Canvas**, **Layers Panel**, dan **Properties Inspector**, serta tersimpan sebagai dokumen HF Fig persisten.

**Prinsip Mutlak:**
1. **Bukan browser embedding & bukan screenshot-to-image:** hasil utama wajib berupa node desain native (`FRAME`, `GROUP`, `RECTANGLE`, `ELLIPSE`, `LINE`, `TEXT`, serta tipe Stage 13 seperti `VECTOR`/`IMAGE` fill).
2. **Fail-loud / transparent diagnostics:** elemen atau properti CSS yang tidak didukung **tidak boleh diam-diam dihilangkan** — sistem harus mencatat laporan diagnostik (*Converted / Approximated / Skipped*) dan opsi fallback bounding box berlabel bila relevan.
3. **Zero active code execution:** parser tidak pernah mengeksekusi `<script>`, inline handler (`on*`), `javascript:` URL, atau me-render konten di context editor.

> **Catatan Keselarasan UI Existing:** Placeholder saat ini di `apps/web/views/partials/left-sidebar.ejs` masih menyebut *live URL capture*. Pada spesifikasi resmi ini, **Fase Utama (Stage 19.1–19.3)** berfokus penuh pada **input kode HTML+CSS & unggah file `.html`/`.css` lokal (offline, tanpa request jaringan)** demi mencegah risiko SSRF dan scraping. Fitur *URL capture* jika kelak dibutuhkan harus menjadi proposal terpisah dengan proxy isolasi & mitigasi SSRF ketat.

---

## 2. Alasan Penempatan di Stage 19

- Menjaga urutan resmi roadmap mutakhir tetap logis: **Stage 17** (`Approved`), **Stage 18 — Developer Mode & Design Handoff**, **Stage 18.5 — Developer Mode & Editor UI Refinement**, serta kesiapan **Beta (Closed Beta → Open Beta)** terselesaikan lebih dahulu sebelum masuk ke generator/importer eksternal.
- `STAGE-12` menstabilkan lifecycle dokumen, rename, audit, dan thumbnail hasil impor.
- `STAGE-13` menyediakan **gradien, image fills, clipping/masking, dan path Bézier/SVG** yang sangat penting agar hasil impor HTML/CSS tidak kehilangan sebagian besar fidelity visual.
- `STAGE-16` memperkuat performa & viewport culling sehingga DOM kompleks hasil impor tetap mulus di Canvas 2D.
- `STAGE-18` & `STAGE-18.5` memantapkan representasi round-trip HTML/CSS/EJS dan inspector handoff di HF Frame sebelum Stage 19 membangun jalur kebalikannya (HTML/CSS → HF Frame).

---

## 3. Matriks Dukungan HTML & CSS (Berdasarkan Kemampuan Engine Aktual)

Status aktual Document Engine (`packages/document-engine/src/constants.js`) saat ini mendukung: `DOCUMENT`, `PAGE`, `FRAME`, `SECTION`, `GROUP`, `RECTANGLE`, `ELLIPSE`, `LINE`, `TEXT`, serta Text Engine (`packages/text-engine/src/constants.js`) dengan 9 font family (`Inter`, `Arial`, `Helvetica`, `Georgia`, `Times New Roman`, `Courier New`, `monospace`, `sans-serif`, `serif`), `fontWeight` `100–900`, `italic`, `textAlign`, `verticalAlign`, `lineHeight`, `letterSpacing`, `paragraphSpacing`, `textDecoration`, `textTransform`, `autoResize`.

| Kategori | Fitur HTML / CSS | Dukungan Target Stage 19 | Kompleksitas | Catatan & Fallback |
| :--- | :--- | :--- | :--- | :--- |
| **Struktur & Box** | `div`, `section`, `header`, `footer`, `main`, `nav`, `article`, `aside` | **Native (`FRAME` / `GROUP`)** | Rendah–Sedang | Pertahankan hierarki DOM & nama layer semantik (`tag#id.class`). |
| **Teks & Tipografi** | `h1`–`h6`, `p`, `span`, `label`, `a`, `button` (label), `font-family/size/weight/style`, `line-height`, `letter-spacing`, `text-align`, `text-decoration`, `text-transform`, `color` | **Native (`TEXT` / `FRAME`+`TEXT`)** | Sedang | Font eksternal dipetakan ke font stack terdekat di `@hf-fig/text-engine` + catatan diagnostik. |
| **Visual Dasar** | `background-color`, `opacity`, `border` (solid, warna, ketebalan), `border-radius`, `overflow: hidden` → `FRAME.clipContent` | **Native** | Rendah | Warna dinormalisasi ke hex + alpha (`#RRGGBB` + opacity). |
| **Visual Stage 13** | `linear-gradient`, `radial-gradient`, `<img>` / `background-image`, inline `<svg>` sederhana, `box-shadow` | **Partial / Native pasca Stage 13** | Tinggi | `<img>` data-URI valid diimpor lewat Stage 11 Asset API; URL eksternal **diblokir** secara default (placeholder + warning). |
| **Bentuk Geometris** | Elemen kosong bulat (`border-radius: 50%`), `<hr>` / border 1-sisi | **Native (`ELLIPSE` / `LINE`)** | Rendah | Otomatis dikonversi bila bentuk memenuhi rasio. |
| **Layout** | Static block flow, `width`/`height`/`padding`/`margin`, `position: relative/absolute` | **Approximated / Computed** | Sedang–Tinggi | Diresolve menjadi koordinat absolut `x`/`y`/`w`/`h` (`DEC-008`/`DEC-011`). |
| **Layout Kompleks** | Flexbox (`display: flex`), CSS Grid (`display: grid`), `transform` (`rotate`), media queries (`@media`) | **Partial (Simplified Solver)** | Sangat Tinggi | Solver dasar 1-level Flexbox/Grid + viewport preset tunggal (mis. `1440px`, `768px`, `390px`). Properti CSS Grid kompleks/subgrid/skew dilaporkan sebagai *Approximated*. |
| **Tidak Didukung (Diblokir / Skip Eksplisit)** | `<script>`, `<iframe>`, `<object>`, `<embed>`, `<video>`, `<audio>`, `<canvas>`, form runtime JS, CSS animation/keyframes, `filter`/`backdrop-filter` kompleks, pseudo-elements kompleks | **Unsupported (Skipped + Reported)** | — | Dibuang secara aman & dicatat pada laporan diagnostik hasil impor. |

---

## 4. Batasan Keamanan & Resource Limits

- **HTML Parsing Aman:** gunakan parser statis/sanitized DOM tanpa mengeksekusi `<script>`, `<noscript>` aktif, event handler `on*`, `javascript:`/`vbscript:`/`data:text/html` URL, maupun `<iframe>`/`<object>`/`<embed>`.
- **Zero SSRF / Zero Arbitrary Network / Zero Local File Access:** tolak `@import url(...)` eksternal, `src="http://..."`, `file://`, dan referensi path relatif server; hanya terima inline HTML, `<style>` / file `.css` yang diunggah pengguna, dan data-URI raster tervalidasi (`png`/`jpeg`/`webp`/`gif` dengan magic-byte check melalui pola `assetService.js`).
- **Resource Caps (Wajib Ditegakkan):**
  - Ukuran input HTML/CSS maksimum (mis. `512 KiB` HTML + `256 KiB` CSS; file image data-URI mengikuti batas `2 MiB` Stage 11).
  - Kedalaman DOM maksimum (mis. `32` level).
  - Jumlah node hasil konversi maksimum (mis. `500`–`1.000` node per import) dan timeout komputasi parser/layout.
- **Pencegahan XSS:** seluruh nama layer, teks node, dan laporan diagnostik dirender melalui DOM API aman (`textContent` / `createElement`) dan di-escape EJS (`<%= ... %>`).
- **Integrasi Undo/Redo & Persistence:** seluruh hasil impor dimasukkan sebagai **1 transaksi Command History** (Stage 10) sehingga bisa di-`Ctrl+Z` sekaligus, dan dipersist via `saveProjectDocument` dengan isolasi `user_id` & `revision` guard.

---

## 5. Proposed Deliverables & Substage

- **Stage 19.1 — Safe HTML/CSS Parser & IR (Intermediate Representation):** Modul murni bebas DOM/Express di `packages/html-to-design/src/` dengan sanitizer ketat, CSS cascade/specificity resolver dasar, dan resource limiter.
- **Stage 19.2 — Layout Solver & Document Engine Mapper:** Konversi IR → node native HF Frame (`FRAME`, `GROUP`, `RECTANGLE`, `ELLIPSE`, `LINE`, `TEXT`, serta tipe Stage 13), laporan diagnostik *Converted/Approximated/Skipped*, dan viewport preset (`Desktop 1440`, `Tablet 768`, `Mobile 390`).
- **Stage 19.3 — Editor Panel Integration, Preview & Persistence:** Aktifkan panel `leftnav-panel-html-to-design` (`left-sidebar.ejs`), input paste / upload `.html` + `.css`, preview laporan diagnostik sebelum commit, impor sebagai page baru atau frame di page aktif, 1-step Undo/Redo, autosave SQLite, dan thumbnail otomatis (Stage 12).

---

## 6. Acceptance Criteria & Rencana Pengujian

- **Acceptance Criteria:**
  1. HTML/CSS valid menghasilkan hierarki node native yang dapat dipilih, dipindah, diubah warna/teksnya di Canvas, Layers, dan Properties Inspector.
  2. Elemen terlarang (`<script>`, `on*`, `<iframe>`, `javascript:`, URL eksternal) tidak pernah dieksekusi maupun memicu request jaringan.
  3. Setiap elemen/properti yang tidak didukung atau diaproksimasi muncul jelas dalam laporan diagnostik.
  4. Input melebihi batas ukuran/kedalaman/node ditolak secara anggun dengan error code terstruktur (`400`/`413`).
  5. Hasil impor menjadi 1 langkah Undo/Redo, tersimpan ke SQLite, bertahan setelah refresh, dan terisolasi per `user_id`.
- **Rencana Pengujian:**
  - Unit tests parser, CSS cascade/computed style, layout mapping, resource limits, dan negative security vectors (`<script>`, `onerror`, `<iframe>`, `file://`, `@import`, ReDoS/CSS bombing, deep nesting).
  - Integration tests impor → autosave → reload → reopen → Undo/Redo → duplicate/thumbnail.
  - Verifikasi visual manual Live Preview dengan fixture halaman profil, kartu produk, dan hero section.

---

## 7. Stop Condition

Dokumen ini berstatus **`Planned` (Proposal Draft Only)**. Tidak ada implementasi HTML to Design (Stage 19) yang dimulai sebelum Stage 17 (`Approved`), Stage 18 & Stage 18.5 disetujui, serta gate Beta terkait dituntaskan dan pemilik proyek memberi izin eksplisit.
