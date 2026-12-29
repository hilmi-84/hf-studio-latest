# STAGE 20 — AI Design Agent System (Deferred — Future Development)

> *(Catatan penamaan berkas: filename `STAGE-19-AGENT-SYSTEM.md` dipertahankan untuk kompatibilitas tautan historis; sesuai pembaruan resmi roadmap `2026-12-29`, **AI Design Agent System** adalah **`STAGE 20`** dengan status **`Deferred — Future Development`** dan **bukan** dependency **Stage 19 — Web to Frame** maupun rilis **HF Studio v1.0.0**.)*

- **Stage ID:** `STAGE-20`
- **Status:** **`Deferred — Future Development`** *(Ditangguhkan — tidak diimplementasikan pada milestone saat ini dan bukan dependency Stage 19)*
- **Dependencies:** `STAGE-10` (Undo/Redo), `STAGE-11` (Asset & Persistence), `STAGE-12` (File Management), `STAGE-13` (Advanced Graphics), `STAGE-14` (Component System)
- **Existing UI Placeholder:** `apps/web/views/partials/left-sidebar.ejs` (`id="leftnav-panel-agent"`, status saat ini: `Gemini API: Not connected`)
- **Stack Wajib:** Express 4, EJS 7, Pure CSS3, Vanilla JS ES Modules, HTML Canvas 2D, SQLite + Drizzle ORM *(tanpa framework frontend terlarang atau bundler)*
- **Updated:** `2026-12-29` *(resmi ditangguhkan oleh pemilik proyek; Stage 19 Web to Frame berjalan mandiri tanpa AI)*

---

## 1. Tujuan & Posisi Roadmap

Menghadirkan **AI Design Agent** terkontrol pada pengembangan masa depan (pasca v1.0.0 / saat diizinkan pemilik proyek) untuk membantu pengguna membuat desain dari instruksi, memodifikasi objek/properti, dan mengatur ulang struktur layer melalui **antarmuka perintah (command interface) tervalidasi**, bukan manipulasi langsung tanpa pengawasan terhadap database atau state canvas.

**Status Penempatan Roadmap:**
1. Memerlukan **Command History transaksional** (`STAGE-10`) agar setiap eksekusi agent dapat dibatalkan dengan `1× Ctrl/Cmd+Z`.
2. Memerlukan fondasi **File Management & Thumbnail** (`STAGE-12`), **Advanced Graphics** (`STAGE-13`), dan **Component System** (`STAGE-14`).
3. **Stage 19 — Web to Frame** dibangun **100% deterministik tanpa AI** dan tidak memiliki ketergantungan terhadap Stage 20.
4. Sesuai keputusan pemilik proyek (`2026-12-29`), Stage 20 ditangguhkan (`Deferred — Future Development`) agar fokus penuh tertuju pada Stage 19, Stage 21 (Production Hardening & Final QA), dan Stage 22 (HF Studio v1.0.0 Stable Release).

---

## 2. Arsitektur & Prinsip Kontrol

```text
User Prompt (panel Agent di left-sidebar.ejs)
  → POST /api/agent/plan (server-side proxy; API key hanya di env server)
  → Validated Command Plan JSON (strict schema allowlist)
  → Client/Server Action Validator + Permission Check + Preview Diff
  → Human-in-the-Loop Approval (untuk aksi besar / destruktif)
  → Controlled Editor Command Runner (Document Engine + History Transaction)
  → Autosave SQLite (optimistic revision guard) + Audit Log
```

### Pilar Keamanan & Governance
1. **Server-Side Proxy & Secret Isolation:** kunci API LLM (bila diaktifkan) **hanya** disimpan pada environment server (`process.env`), tidak pernah diekspos ke browser maupun disimpan di database/repo. Tidak ada UI input API key.
2. **Permission Model & Scope:**
   - Agent hanya dapat beroperasi pada **1 dokumen aktif** milik `currentUser` (`user_id` isolation).
   - **Dilarang keras** melakukan aksi lintas akun, `/admin*`, `DELETE` permanen, empty Trash, mengubah user/role/password, atau mengeksekusi SQL/shell/JavaScript bebas.
3. **Structured Action Validation (Allowlist):**
   - Output model bukan kode eksekusi bebas, melainkan daftar operasi terstruktur berbasis JSON schema (mis. `create_node`, `update_node_props`, `move_layer`, `rename_node`, `delete_node`, `import_html_ir`, `group_nodes`).
   - Setiap parameter divalidasi oleh `validateNodeFields()` / `validateStoreDocument()` (`packages/document-engine/src/validation.js`) sebelum diterapkan.
   - Operasi melebihi batas (mis. hapus > N layer, buat > N node, ubah seluruh page) wajib meminta **konfirmasi eksplisit pengguna**.
4. **Undo/Redo Integration (`STAGE-10`):**
   - Seluruh perubahan dalam 1 respons/langkah agent dibungkus ke dalam **1 composite history transaction** (`createCompositeCommand` / `createTransactionController` di `packages/editor-core/src/history/`) agar pengguna dapat membatalkan secara atomik.
5. **Auditability & Observability:**
   - Mencatat metadata operasi agent di `audit_logs` (actor `user_id`, `document_id`, ringkasan command types, jumlah node terdampak, status `applied`/`rejected`/`reverted`) tanpa mencatat secret atau konten sensitif penuh.
6. **Rate Limiting, Cost Control & Timeout:**
   - Terapkan rate limit per user, batas panjang prompt/konteks dokumen, dan timeout request provider.
   - Jika provider AI tidak dikonfigurasi, panel tetap aman dalam status `Not connected` tanpa error runtime.

---

## 3. Proposed Scope (Saat Stage 20 Dimulai)

- **Stage 20.1 — Command Interface & Dry-Run Validator:** Lapisan `@hf-fig/agent-commands` murni yang mengeksekusi action schema terhadap Document Engine + History Transaction (dapat diuji deterministik tanpa LLM).
- **Stage 20.2 — Server Proxy, Auth/RBAC, Rate Limit & Audit:** Endpoint backend `/api/agent/*` dengan proteksi CSRF/Origin, `user_id` scoping, redaksi secret, dan audit logging.
- **Stage 20.3 — Agent Panel UI & HTML-to-Design Assistance:** Mengaktifkan `leftnav-panel-agent` dengan chat/instruction UI, pratinjau rencana aksi (*Apply / Cancel*), riwayat perubahan, integrasi undo/redo, serta bantuan terstruktur untuk memperbaiki/menghasilkan layout via pipeline `STAGE-19`.

---

## 4. Acceptance Criteria & Pengujian (Rencana Awal)

- Prompt injection di dalam nama layer/teks dokumen tidak dapat memicu aksi lintas dokumen, hapus permanen, atau membocorkan secret.
- Command tidak valid atau melanggar schema ditolak atomik tanpa merusak state canvas atau SQLite.
- Setiap batch perubahan agent dapat di-undo 100% dengan `Ctrl/Cmd+Z` dan tersimpan konsisten via autosave `revision`.
- Audit log mencatat seluruh aksi agent tanpa menaruh API key atau payload sensitif.
- Pengujian unit deterministik berjalan tanpa panggilan jaringan eksternal (mocked command plans).

---

## 5. Stop Condition

Dokumen ini berstatus **`Deferred — Future Development`**. **Tidak ada integrasi AI, LLM, Vision API, atau modifikasi panel Agent yang dilakukan dalam pekerjaan saat ini maupun sebagai dependency Stage 19 — Web to Frame.**
