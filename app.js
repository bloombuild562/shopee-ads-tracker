const DEFAULT_SETTINGS = {
  learningMinDays: 7,
  learningMaxDays: 14,
  roasStablePct: 20,
  afterEvalDays: 7,
  salesGrowthTargetPct: 10,
  roasDropTolerancePct: 15,
  accelTargetDropPct: 30,
};

const PERIOD_DEFS = [
  { key: "before", label: "1 Sebelum transisi", days: 7 },
  { key: "transition", label: "2 Hari transisi", days: 1 },
  { key: "learning", label: "3 Fase learning", days: 7 },
  { key: "after", label: "4 Setelah fase learning", days: 7 },
];

const HEALTH_ASPECTS = [
  "Kondisi stok",
  "Harga produk",
  "Tampilan produk",
  "Promo berjalan",
  "Kesehatan toko",
  "Performa chat",
  "Livestream",
  "Upload Shopee Video",
  "Aktivitas AMS",
];

const ALLOWED_IMAGE_TYPES = ["image/jpeg", "image/png"];

function createEmptyPeriod() {
  return {
    startDate: "",
    endDate: "",
    cost: "",
    impressions: "",
    clicks: "",
    sold: "",
    revenue: "",
    imageData: "",
    imageName: "",
    ocrNote: "",
    sheetName: "",
    sheetSummary: "",
    sheetRows: [],
  };
}

function createEmptyProduct(index = 1) {
  return {
    id: `prod_${Date.now()}_${Math.random().toString(36).slice(2, 6)}`,
    name: `Produk ${index}`,
    changeDate: "",
    oldRoas: "",
    newRoas: "",
    acceleration: "Off",
    modalBeforeMode: "amount",
    modalBeforeAmount: "",
    modalAfterMode: "amount",
    modalAfterAmount: "",
    periods: {
      before: createEmptyPeriod(),
      transition: createEmptyPeriod(),
      learning: createEmptyPeriod(),
      after: createEmptyPeriod(),
    },
  };
}

function createDefaultHealth() {
  const map = {};
  HEALTH_ASPECTS.forEach((aspect) => {
    map[aspect] = { status: "Belum dicek", note: "" };
  });
  return map;
}

function createStore(id, name = "Toko tanpa nama") {
  return {
    id,
    name,
    periodLabel: "",
    settings: { ...DEFAULT_SETTINGS },
    products: [],
    logs: "",
    health: createDefaultHealth(),
    lastDiagnosis: "",
  };
}

function createInitialAccountState() {
  const firstId = `store_${Date.now()}`;
  return {
    activeStoreId: firstId,
    activeProductId: "",
    stores: {
      [firstId]: createStore(firstId, "Toko tanpa nama"),
    },
  };
}

let session = {
  username: "",
  token: "",
  state: createInitialAccountState(),
  pendingDeleteStore: false,
  saveTimer: null,
};

const el = (id) => document.getElementById(id);

function normalizeStore(raw, idFallback) {
  const base = createStore(idFallback, raw?.name || "Toko tanpa nama");
  const mergedSettings = { ...DEFAULT_SETTINGS, ...(raw?.settings || {}) };
  const products = Array.isArray(raw?.products)
    ? raw.products.map((p, i) => ({
        ...createEmptyProduct(i + 1),
        ...p,
        periods: {
          before: { ...createEmptyPeriod(), ...(p?.periods?.before || {}) },
          transition: { ...createEmptyPeriod(), ...(p?.periods?.transition || {}) },
          learning: { ...createEmptyPeriod(), ...(p?.periods?.learning || {}) },
          after: { ...createEmptyPeriod(), ...(p?.periods?.after || {}) },
        },
      }))
    : [];

  const health = createDefaultHealth();
  HEALTH_ASPECTS.forEach((aspect) => {
    if (raw?.health?.[aspect]) {
      health[aspect] = {
        status: raw.health[aspect].status || "Belum dicek",
        note: raw.health[aspect].note || "",
      };
    }
  });

  return {
    ...base,
    ...raw,
    id: idFallback,
    name: raw?.name ?? "Toko tanpa nama",
    periodLabel: raw?.periodLabel ?? "",
    settings: mergedSettings,
    products,
    logs: raw?.logs ?? "",
    health,
    lastDiagnosis: raw?.lastDiagnosis ?? "",
  };
}

function normalizeAccountState(raw) {
  if (!raw || typeof raw !== "object" || !raw.stores || typeof raw.stores !== "object") {
    return createInitialAccountState();
  }
  const stores = {};
  Object.entries(raw.stores).forEach(([id, store]) => {
    stores[id] = normalizeStore(store, id);
  });
  const ids = Object.keys(stores);
  if (!ids.length) return createInitialAccountState();
  const activeStoreId = stores[raw.activeStoreId] ? raw.activeStoreId : ids[0];
  const activeStore = stores[activeStoreId];
  const activeProductId = activeStore.products.some((p) => p.id === raw.activeProductId)
    ? raw.activeProductId
    : activeStore.products[0]?.id || "";
  return { activeStoreId, activeProductId, stores };
}

function getActiveStore() {
  const s = session.state;
  return s.stores[s.activeStoreId];
}

function getActiveProduct() {
  const store = getActiveStore();
  if (!store || !store.products.length) return null;
  return store.products.find((p) => p.id === session.state.activeProductId) || store.products[0];
}

// --- AUTH & BACKEND STATE ---
async function handleAuth(mode, username, password) {
  const res = await fetch("/.netlify/functions/auth", {
    method: "POST",
    headers: { "Content-Type": "application/json" },
    body: JSON.stringify({ action: mode, username, password }),
  });
  const data = await res.json().catch(() => ({}));
  if (!res.ok) throw new Error(data.message || data.error || `Gagal ${mode} (${res.status})`);
  return data;
}

function enterApp(username, token = "") {
  session.username = username;
  session.token = token;
  const backupRaw = localStorage.getItem(`ads_tracker_backup_${username}`);
  if (backupRaw) {
    try {
      session.state = normalizeAccountState(JSON.parse(backupRaw));
    } catch {
      // abaikan backup rusak
    }
  }
  el("authScreen").classList.add("hidden");
  el("appShell").classList.remove("hidden");
  if (el("activeUserBadge")) el("activeUserBadge").textContent = username;
  renderAll();
  loadRemoteState().then(() => renderAll());
}

async function loadRemoteState() {
  el("storageStatus").textContent = "Memuat data toko...";
  const res = await fetch("/.netlify/functions/state", {
    method: "GET",
    headers: {
      Authorization: session.token ? `Bearer ${session.token}` : "",
      "x-pic-username": session.username,
    },
  });
  if (res.status === 401) {
    el("storageStatus").textContent = "401: Cek proteksi akses Netlify";
    return;
  }
  if (!res.ok) {
    el("storageStatus").textContent = "Gagal memuat (pakai lokal)";
    return;
  }
  const data = await res.json().catch(() => ({}));
  const payload = data.state || data;
  session.state = normalizeAccountState(payload);
  el("storageStatus").textContent = "Tersimpan di Blobs";
}

function scheduleSaveState() {
  if (session.username) {
    localStorage.setItem(`ads_tracker_backup_${session.username}`, JSON.stringify(session.state));
  }
  clearTimeout(session.saveTimer);
  session.saveTimer = setTimeout(async () => {
    try {
      el("storageStatus").textContent = "Menyimpan...";
      const res = await fetch("/.netlify/functions/state", {
        method: "POST",
        headers: {
          "Content-Type": "application/json",
          Authorization: session.token ? `Bearer ${session.token}` : "",
          "x-pic-username": session.username,
        },
        body: JSON.stringify({ username: session.username, state: session.state }),
      });
      if (res.status === 401) {
        el("storageStatus").textContent = "401: Proteksi edge aktif";
        return;
      }
      el("storageStatus").textContent = res.ok ? "Tersimpan di Blobs" : "Gagal simpan server";
    } catch {
      el("storageStatus").textContent = "Offline (backup lokal)";
    }
  }, 500);
}

// --- RENDER ---
function renderAll() {
  const store = getActiveStore();
  if (!store) return;

  renderStoreSelectors();
  el("storeNameInput").value = store.name;
  el("storePeriodInput").value = store.periodLabel;

  el("setLearningMin").value = store.settings.learningMinDays;
  el("setLearningMax").value = store.settings.learningMaxDays;
  el("setRoasStable").value = store.settings.roasStablePct;
  el("setAfterDays").value = store.settings.afterEvalDays;
  el("setSalesGrowthTarget").value = store.settings.salesGrowthTargetPct;
  el("setRoasDropTolerance").value = store.settings.roasDropTolerancePct;
  el("setAccelDrop").value = store.settings.accelTargetDropPct;

  renderProductsTable();
  renderPerformanceSection();
  renderResultsTable();
  el("logsTextarea").value = store.logs || "";
  renderHealthTab();
  el("diagOutput").textContent = store.lastDiagnosis || 'Klik "Buat diagnosa" untuk menghasilkan ringkasan.';
  renderMissingList();
}

function renderStoreSelectors() {
  const stores = Object.values(session.state.stores);
  const optionsHtml = stores
    .map((s) => `<option value="${s.id}" ${s.id === session.state.activeStoreId ? "selected" : ""}>${escapeHtml(s.name || "Toko tanpa nama")}</option>`)
    .join("");
  el("storeSelect").innerHTML = optionsHtml;
  el("headerStoreSelect").innerHTML = optionsHtml;
}

function renderProductsTable() {
  const store = getActiveStore();
  const tbody = el("productsTbody");
  if (!store.products.length) {
    tbody.innerHTML = `<tr><td colspan="8" class="muted">Belum ada produk. Klik "+ Tambah baris" atau "Isi data contoh".</td></tr>`;
    return;
  }

  tbody.innerHTML = store.products
    .map(
      (p) => `
      <tr data-pid="${p.id}">
        <td><input type="text" class="p-name" value="${escapeAttr(p.name)}" placeholder="Huruf/angka" /></td>
        <td><input type="date" class="p-date" value="${escapeAttr(p.changeDate)}" /></td>
        <td><input type="number" step="0.1" class="p-old-roas" value="${escapeAttr(p.oldRoas)}" /></td>
        <td><input type="number" step="0.1" class="p-new-roas" value="${escapeAttr(p.newRoas)}" /></td>
        <td>
          <select class="p-accel">
            <option value="Off" ${p.acceleration === "Off" ? "selected" : ""}>Off</option>
            <option value="On" ${p.acceleration === "On" ? "selected" : ""}>On</option>
          </select>
        </td>
        <td>
          <div class="modal-cell">
            <select class="p-modal-before-mode">
              <option value="amount" ${p.modalBeforeMode === "amount" ? "selected" : ""}>Nominal</option>
              <option value="infinity" ${p.modalBeforeMode === "infinity" ? "selected" : ""}>Infinity</option>
            </select>
            <input type="number" class="p-modal-before-amt ${p.modalBeforeMode === "infinity" ? "hidden" : ""}" value="${escapeAttr(p.modalBeforeAmount)}" placeholder="Rp" />
          </div>
        </td>
        <td>
          <div class="modal-cell">
            <select class="p-modal-after-mode">
              <option value="amount" ${p.modalAfterMode === "amount" ? "selected" : ""}>Nominal</option>
              <option value="infinity" ${p.modalAfterMode === "infinity" ? "selected" : ""}>Infinity</option>
            </select>
            <input type="number" class="p-modal-after-amt ${p.modalAfterMode === "infinity" ? "hidden" : ""}" value="${escapeAttr(p.modalAfterAmount)}" placeholder="Rp" />
          </div>
        </td>
        <td><button type="button" class="btn danger small-btn p-delete">Hapus</button></td>
      </tr>
    `
    )
    .join("");
}

function renderPerformanceSection() {
  const store = getActiveStore();
  const select = el("perfProductSelect");
  const grid = el("periodsGrid");

  if (!store.products.length) {
    select.innerHTML = `<option value="">-- Belum ada produk --</option>`;
    grid.innerHTML = `<p class="muted">Tambahkan produk di bagian C terlebih dahulu.</p>`;
    return;
  }

  const activeProd = getActiveProduct();
  session.state.activeProductId = activeProd.id;
  select.innerHTML = store.products
    .map((p) => `<option value="${p.id}" ${p.id === activeProd.id ? "selected" : ""}>${escapeHtml(p.name)}</option>`)
    .join("");

  grid.innerHTML = PERIOD_DEFS.map((def) => {
    const pd = activeProd.periods[def.key] || createEmptyPeriod();
    return `
      <div class="period-card" data-period="${def.key}">
        <strong>${def.label}</strong>
        <div class="grid-3">
          <label>Mulai <input type="date" class="pd-start" value="${escapeAttr(pd.startDate)}" /></label>
          <label>Akhir <input type="date" class="pd-end" value="${escapeAttr(pd.endDate)}" /></label>
        </div>
        <label>
          Screenshot (JPG/JPEG/PNG)
          <input type="file" class="pd-file" accept=".jpg,.jpeg,.png,image/jpeg,image/png" />
        </label>
        ${pd.imageData ? `<img class="period-preview" src="${pd.imageData}" alt="Preview ${def.label}" />` : ""}
        <div class="actions">
          <button type="button" class="btn primary small-btn pd-generate">Generate</button>
          ${pd.imageData ? `<button type="button" class="btn danger small-btn pd-clear-img">Hapus gambar</button>` : ""}
        </div>
        ${pd.ocrNote ? `<div class="muted small">${escapeHtml(pd.ocrNote)}</div>` : ""}
        <label>
          Upload performa produk (CSV/Excel)
          <input type="file" class="pd-sheet" accept=".csv,.xlsx,.xls,text/csv,application/vnd.openxmlformats-officedocument.spreadsheetml.sheet,application/vnd.ms-excel" />
        </label>
        ${
          pd.sheetName
            ? `<div class="muted small">File: <strong>${escapeHtml(pd.sheetName)}</strong> — ${escapeHtml(pd.sheetSummary)} <button type="button" class="btn danger small-btn pd-clear-sheet">Hapus</button></div>`
            : ""
        }
        <label>Biaya Iklan <input type="number" class="pd-cost" value="${escapeAttr(pd.cost)}" /></label>
        <label>Iklan Dilihat <input type="number" class="pd-imp" value="${escapeAttr(pd.impressions)}" /></label>
        <label>Jumlah Klik <input type="number" class="pd-clicks" value="${escapeAttr(pd.clicks)}" /></label>
        <label>Produk Terjual <input type="number" class="pd-sold" value="${escapeAttr(pd.sold)}" /></label>
        <label>Penjualan (Rp) <input type="number" class="pd-rev" value="${escapeAttr(pd.revenue)}" /></label>
      </div>
    `;
  }).join("");
}

function calcRoas(revenue, cost) {
  const r = Number(revenue) || 0;
  const c = Number(cost) || 0;
  return c > 0 ? r / c : 0;
}

function renderResultsTable() {
  const store = getActiveStore();
  const tbody = el("resultsTbody");
  const st = store.settings;

  if (!store.products.length) {
    tbody.innerHTML = `<tr><td colspan="12" class="muted">Belum ada data produk untuk dievaluasi.</td></tr>`;
    return;
  }
function calcPeriodDays(pd, fallbackDays) {
  if (pd?.startDate && pd?.endDate) {
    const start = new Date(`${pd.startDate}T00:00:00`);
    const end = new Date(`${pd.endDate}T00:00:00`);
    const diff = Math.round((end - start) / 86400000) + 1;
    if (diff > 0) return diff;
  }
  return fallbackDays;
}

function fmtRp(num) {
  if (num === null || Number.isNaN(num) || !Number.isFinite(num)) return "-";
  return `Rp ${Math.round(num).toLocaleString("id-ID")}`;
}

function fmtPct(ratio) {
  if (ratio === null || Number.isNaN(ratio) || !Number.isFinite(ratio)) return "-";
  return `${(ratio * 100).toFixed(1)}%`;
}

function fmtDelta(beforeVal, afterVal) {
  if (beforeVal === null || afterVal === null || !Number.isFinite(beforeVal) || !Number.isFinite(afterVal) || beforeVal === 0) {
    return "-";
  }
  const delta = afterVal / beforeVal - 1;
  const pct = (Math.abs(delta) * 100).toFixed(1);
  if (delta > 0.0005) return `<span class="delta-up">▲ ${pct}%</span>`;
  if (delta < -0.0005) return `<span class="delta-down">▼ ${pct}%</span>`;
  return `0.0%`;
}

function getPhaseMetrics(pd, fallbackDays, modalMode, modalAmount) {
  const days = calcPeriodDays(pd, fallbackDays);
  const cost = Number(pd?.cost) || 0;
  const imp = Number(pd?.impressions) || 0;
  const clicks = Number(pd?.clicks) || 0;
  const sold = Number(pd?.sold) || 0;
  const rev = Number(pd?.revenue) || 0;
  const hasData = cost > 0 || rev > 0 || imp > 0 || clicks > 0 || sold > 0;

  const avgCost = hasData ? cost / days : null;
  const avgRev = hasData ? rev / days : null;
  const avgSold = hasData ? sold / days : null;
  const roas = cost > 0 ? rev / cost : null;
  const acos = rev > 0 ? cost / rev : null;
  const ctr = imp > 0 ? clicks / imp : null;
  const cpc = clicks > 0 ? cost / clicks : null;
  const cvr = clicks > 0 ? sold / clicks : null;
  const aov = sold > 0 ? rev / sold : null;
  const cpo = sold > 0 ? cost / sold : null;

  const modalNum = Number(modalAmount) || 0;
  const absorption =
    hasData && modalMode !== "infinity" && modalNum > 0
      ? avgCost / modalNum
      : null;

  return {
    days: hasData ? days : 0,
    avgCost,
    avgRev,
    avgSold,
    roas,
    acos,
    ctr,
    cpc,
    cvr,
    aov,
    cpo,
    absorption,
  };
}

function renderDetailBreakdown() {
  const box = el("detailProductBreakdown");
  if (!box) return;

  const store = getActiveStore();
  const prod = getActiveProduct();
  if (!store || !prod) {
    box.innerHTML = "";
    return;
  }

  const st = store.settings;
  const b = getPhaseMetrics(prod.periods.before, 7, prod.modalBeforeMode, prod.modalBeforeAmount);
  const t = getPhaseMetrics(prod.periods.transition, 1, prod.modalAfterMode, prod.modalAfterAmount);
  const l = getPhaseMetrics(prod.periods.learning, st.learningMinDays, prod.modalAfterMode, prod.modalAfterAmount);
  const a = getPhaseMetrics(prod.periods.after, st.afterEvalDays, prod.modalAfterMode, prod.modalAfterAmount);

  // Hitung kesimpulan sesuai aturan Excel
  const oldTarget = Number(prod.oldRoas) || 0;
  const newTarget = Number(prod.newRoas) || 0;
  const targetRatio = oldTarget > 0 && newTarget > 0 ? Math.min(1, newTarget / oldTarget) : 1;
  const tolPct = prod.acceleration === "On" ? st.accelTargetDropPct : st.roasDropTolerancePct;
  const roasLowerBound = b.roas !== null ? b.roas * targetRatio * (1 - tolPct / 100) : null;
  const salesTarget = b.avgRev !== null ? b.avgRev * (1 + st.salesGrowthTargetPct / 100) : null;

  let conclusion = "Lengkapi data Before & After untuk kesimpulan otomatis.";
  if (b.days > 0 && a.days > 0 && a.roas !== null && roasLowerBound !== null && salesTarget !== null) {
    const roasOk = a.roas >= roasLowerBound;
    const salesOk = a.avgRev >= salesTarget;
    if (roasOk && salesOk) {
      conclusion = "LANJUTKAN — penjualan naik sesuai target & ROAS aman";
    } else if (salesOk && !roasOk) {
      conclusion = "EVALUASI — penjualan naik, tapi ROAS turun melewati batas";
    } else if (roasOk && !salesOk) {
      conclusion = "EVALUASI — ROAS aman, tapi penjualan belum naik sesuai target";
    } else {
      conclusion = "KEMBALIKAN — penjualan tidak naik & ROAS turun";
    }
  }

  const modalBeforeText = prod.modalBeforeMode === "infinity" ? "Tak Terbatas" : fmtRp(Number(prod.modalBeforeAmount) || 0);
  const modalAfterText = prod.modalAfterMode === "infinity" ? "Tak Terbatas" : fmtRp(Number(prod.modalAfterAmount) || 0);

  const rows = [
    ["Jumlah hari data", b.days, t.days, l.days, a.days, ""],
    ["Rata-rata biaya iklan / hari", fmtRp(b.avgCost), fmtRp(t.avgCost), fmtRp(l.avgCost), fmtRp(a.avgCost), fmtDelta(b.avgCost, a.avgCost)],
    ["Rata-rata penjualan / hari", fmtRp(b.avgRev), fmtRp(t.avgRev), fmtRp(l.avgRev), fmtRp(a.avgRev), fmtDelta(b.avgRev, a.avgRev), true],
    ["Rata-rata produk terjual / hari", b.avgSold !== null ? b.avgSold.toFixed(1) : "-", t.avgSold !== null ? t.avgSold.toFixed(1) : "-", l.avgSold !== null ? l.avgSold.toFixed(1) : "-", a.avgSold !== null ? a.avgSold.toFixed(1) : "-", fmtDelta(b.avgSold, a.avgSold)],
    ["ROAS (total penjualan ÷ total biaya)", b.roas !== null ? b.roas.toFixed(2) : "-", t.roas !== null ? t.roas.toFixed(2) : "-", l.roas !== null ? l.roas.toFixed(2) : "-", a.roas !== null ? a.roas.toFixed(2) : "-", fmtDelta(b.roas, a.roas), true],
    ["ACOS (biaya ÷ penjualan)", fmtPct(b.acos), fmtPct(t.acos), fmtPct(l.acos), fmtPct(a.acos), fmtDelta(b.acos, a.acos)],
    ["CTR (klik ÷ iklan dilihat)", fmtPct(b.ctr), fmtPct(t.ctr), fmtPct(l.ctr), fmtPct(a.ctr), fmtDelta(b.ctr, a.ctr)],
    ["CPC (Rp)", fmtRp(b.cpc), fmtRp(t.cpc), fmtRp(l.cpc), fmtRp(a.cpc), fmtDelta(b.cpc, a.cpc)],
    ["CVR (produk terjual ÷ klik)", fmtPct(b.cvr), fmtPct(t.cvr), fmtPct(l.cvr), fmtPct(a.cvr), fmtDelta(b.cvr, a.cvr)],
    ["Harga rata-rata / pcs", fmtRp(b.aov), fmtRp(t.aov), fmtRp(l.aov), fmtRp(a.aov), fmtDelta(b.aov, a.aov)],
    ["Biaya per pesanan", fmtRp(b.cpo), fmtRp(t.cpo), fmtRp(l.cpo), fmtRp(a.cpo), fmtDelta(b.cpo, a.cpo)],
    ["Serapan budget rata-rata", fmtPct(b.absorption), fmtPct(t.absorption), fmtPct(l.absorption), fmtPct(a.absorption), fmtDelta(b.absorption, a.absorption)],
  ];

  box.innerHTML = `
    <div class="detail-breakdown-card">
      <div class="detail-meta-grid">
        <div><small>Produk aktif</small><strong>${escapeHtml(prod.name)}</strong></div>
        <div><small>Tanggal perubahan</small><strong>${escapeHtml(prod.changeDate || "-")}</strong></div>
        <div><small>Target ROAS (lama → baru)</small><strong>${escapeHtml(prod.oldRoas || "-")} → ${escapeHtml(prod.newRoas || "-")}</strong></div>
        <div><small>Modal harian (Before → After)</small><strong>${modalBeforeText} → ${modalAfterText}</strong></div>
        <div><small>Batas bawah ROAS / Target After</small><strong>${roasLowerBound !== null ? roasLowerBound.toFixed(2) : "-"} / ${salesTarget !== null ? fmtRp(salesTarget) : "-"}</strong></div>
      </div>

      <div style="overflow-x: auto;">
        <table class="detail-table">
          <thead>
            <tr>
              <th>Metrik</th>
              <th>Before</th>
              <th>Transisi</th>
              <th>Learning</th>
              <th>After</th>
              <th>Δ After vs Before</th>
            </tr>
          </thead>
          <tbody>
            ${rows
              .map(
                ([label, vb, vt, vl, va, delta, highlight]) => `
                <tr class="${highlight ? "row-highlight" : ""}">
                  <td>${label}</td>
                  <td>${vb}</td>
                  <td>${vt}</td>
                  <td>${vl}</td>
                  <td>${va}</td>
                  <td>${delta}</td>
                </tr>`
              )
              .join("")}
          </tbody>
        </table>
      </div>

      <div class="detail-conclusion">KESIMPULAN: ${escapeHtml(conclusion)}</div>
    </div>
  `;
}
  tbody.innerHTML = store.products
    .map((p) => {
      const b = p.periods.before;
      const l = p.periods.learning;
      const a = p.periods.after;

      const roasBefore = calcRoas(b.revenue, b.cost);
      const roasLearn = calcRoas(l.revenue, l.cost);
      const roasAfter = calcRoas(a.revenue, a.cost);

      const hasLearn = (Number(l.cost) || 0) > 0 || (Number(l.revenue) || 0) > 0;
      const learningStatus = hasLearn
        ? `Aktif (target ${st.learningMinDays}-${st.learningMaxDays} hr)`
        : `Belum ada data learning (asumsi ${st.learningMinDays} hari)`;

      const stableThreshold = st.roasStablePct / 100;
      const isStable =
        roasBefore > 0 && roasAfter > 0
          ? Math.abs(roasAfter - roasBefore) / roasBefore <= stableThreshold
            ? "Ya"
            : "Tidak"
          : "—";

      const oldTarget = Number(p.oldRoas) || 0;
      const newTarget = Number(p.newRoas) || 0;
      const targetRatio = oldTarget > 0 && newTarget > 0 ? Math.min(1, newTarget / oldTarget) : 1;
      const tolerancePct = p.acceleration === "On" ? st.accelTargetDropPct : st.roasDropTolerancePct;
      const dropFactor = targetRatio * (1 - tolerancePct / 100);
      const lowerBound = roasBefore > 0 ? (roasBefore * dropFactor).toFixed(2) : "—";

      const salesPerDayBefore = ((Number(b.revenue) || 0) / 7).toFixed(0);
      const salesPerDayAfter = ((Number(a.revenue) || 0) / Math.max(1, st.afterEvalDays)).toFixed(0);

      const conclusion =
        roasAfter === 0
          ? "Lengkapi data After"
          : roasAfter >= roasBefore * dropFactor
          ? "Aman / Pertahankan"
          : "Perlu evaluasi ROAS";

      return `
        <tr>
          <td>${escapeHtml(p.name)}</td>
          <td>${escapeHtml(p.changeDate || "—")}</td>
          <td>${escapeHtml(learningStatus)}</td>
          <td>${st.afterEvalDays}</td>
          <td>${roasBefore ? roasBefore.toFixed(2) : "0"}</td>
          <td>${roasLearn ? roasLearn.toFixed(2) : "0"}</td>
          <td>${roasAfter ? roasAfter.toFixed(2) : "0"}</td>
          <td>${isStable}</td>
          <td>${lowerBound}</td>
          <td>Rp ${Number(salesPerDayBefore).toLocaleString("id-ID")}</td>
          <td>Rp ${Number(salesPerDayAfter).toLocaleString("id-ID")}</td>
          <td>${escapeHtml(conclusion)}</td>
        </tr>
      `;
    })
    .join("");
}

function renderHealthSummaryOnly() {
  const store = getActiveStore();
  const counts = { Aman: 0, "Perlu perhatian": 0, Bermasalah: 0, "Belum dicek": 0 };
  HEALTH_ASPECTS.forEach((aspect) => {
    const status = store.health[aspect]?.status || "Belum dicek";
    counts[status] = (counts[status] || 0) + 1;
  });
  el("healthSummary").innerHTML = Object.entries(counts)
    .map(([k, v]) => `<span class="pill">${k}: ${v}</span>`)
    .join("");
}

function renderHealthTab() {
  const store = getActiveStore();
  renderHealthSummaryOnly();
  el("healthList").innerHTML = HEALTH_ASPECTS.map((aspect) => {
    const item = store.health[aspect] || { status: "Belum dicek", note: "" };
    return `
      <div class="health-item" data-aspect="${escapeAttr(aspect)}">
        <strong>${escapeHtml(aspect)}</strong>
        <select class="hc-status">
          ${["Belum dicek", "Aman", "Perlu perhatian", "Bermasalah"]
            .map((s) => `<option value="${s}" ${item.status === s ? "selected" : ""}>${s}</option>`)
            .join("")}
        </select>
        <input type="text" class="hc-note" value="${escapeAttr(item.note)}" placeholder="Catatan singkat..." />
      </div>
    `;
  }).join("");
}

function renderMissingList() {
  const store = getActiveStore();
  const missing = [];
  if (!store.name || store.name === "Toko tanpa nama") missing.push("Nama toko belum diisi/diubah.");
  if (!store.products.length) missing.push("Belum ada produk di bagian C.");
  store.products.forEach((p) => {
    PERIOD_DEFS.forEach((d) => {
      const pd = p.periods[d.key];
      if (!pd || (!pd.cost && !pd.revenue)) {
        missing.push(`Produk "${p.name}": data ${d.label} belum lengkap.`);
      }
    });
  });
  HEALTH_ASPECTS.forEach((a) => {
    if (store.health[a]?.status === "Belum dicek") {
      missing.push(`Health Check "${a}" belum dicek.`);
    }
  });
  el("missingList").innerHTML = missing.length
    ? missing.map((m) => `<li>${escapeHtml(m)}</li>`).join("")
    : `<li>Semua data utama sudah lengkap.</li>`;
}

function parseIndoNumber(val) {
  if (typeof val === "number") return Number.isFinite(val) ? val : 0;
  const s = String(val ?? "").trim();
  if (!s) return 0;
  const cleaned = s.replace(/[^\d.,-]/g, "");
  if (!cleaned) return 0;
  if (cleaned.includes(",") && cleaned.includes(".")) {
    return Number(cleaned.replace(/\./g, "").replace(",", ".")) || 0;
  }
  if (cleaned.includes(".")) {
    const parts = cleaned.split(".");
    if (parts[parts.length - 1].length === 3) {
      return Number(cleaned.replace(/\./g, "")) || 0;
    }
    return Number(cleaned) || 0;
  }
  if (cleaned.includes(",")) {
    return Number(cleaned.replace(",", ".")) || 0;
  }
  return Number(cleaned) || 0;
}

// --- EVENTS ---
function bindEvents() {
  document.querySelectorAll("[data-auth-tab]").forEach((btn) => {
    btn.addEventListener("click", () => {
      document.querySelectorAll("[data-auth-tab]").forEach((b) => b.classList.toggle("active", b === btn));
      const isLogin = btn.dataset.authTab === "login";
      el("loginForm").classList.toggle("hidden", !isLogin);
      el("registerForm").classList.toggle("hidden", isLogin);
      el("authFeedback").textContent = "";
    });
  });

  el("loginForm").addEventListener("submit", async (e) => {
    e.preventDefault();
    const username = el("loginUsername").value.trim();
    const password = el("loginPassword").value;
    try {
      const data = await handleAuth("login", username, password);
      enterApp(username, data.token || "");
    } catch (err) {
      el("authFeedback").textContent = err.message;
    }
  });

  el("registerForm").addEventListener("submit", async (e) => {
    e.preventDefault();
    const username = el("regUsername").value.trim();
    const password = el("regPassword").value;
    try {
      await handleAuth("register", username, password);
      el("authFeedback").textContent = "Pendaftaran berhasil. Silakan login.";
    } catch (err) {
      el("authFeedback").textContent = err.message;
    }
  });

  el("logoutBtn").addEventListener("click", () => {
    session.username = "";
    session.token = "";
    el("appShell").classList.add("hidden");
    el("authScreen").classList.remove("hidden");
  });

  document.querySelectorAll("[data-main-tab]").forEach((btn) => {
    btn.addEventListener("click", () => {
      document.querySelectorAll("[data-main-tab]").forEach((b) => b.classList.toggle("active", b === btn));
      const tab = btn.dataset.mainTab;
      el("tab-rekap").classList.toggle("hidden", tab !== "rekap");
      el("tab-health").classList.toggle("hidden", tab !== "health");
      el("tab-diagnosa").classList.toggle("hidden", tab !== "diagnosa");
    });
  });

  // A. Toko
  const onStoreSwitch = (storeId) => {
    if (!session.state.stores[storeId]) return;
    session.state.activeStoreId = storeId;
    session.state.activeProductId = session.state.stores[storeId].products[0]?.id || "";
    session.pendingDeleteStore = false;
    el("deleteStoreBtn").textContent = "Hapus toko";
    renderAll();
    scheduleSaveState();
  };
  el("storeSelect").addEventListener("change", (e) => onStoreSwitch(e.target.value));
  el("headerStoreSelect").addEventListener("change", (e) => onStoreSwitch(e.target.value));

  el("addStoreBtn").addEventListener("click", () => {
    const id = `store_${Date.now()}`;
    session.state.stores[id] = createStore(id, "Toko tanpa nama");
    session.state.activeStoreId = id;
    session.state.activeProductId = "";
    renderAll();
    scheduleSaveState();
  });

  el("deleteStoreBtn").addEventListener("click", () => {
    const ids = Object.keys(session.state.stores);
    if (ids.length <= 1) return alert("Minimal harus ada 1 toko.");
    if (!session.pendingDeleteStore) {
      session.pendingDeleteStore = true;
      el("deleteStoreBtn").textContent = "Yakin? Klik lagi";
      return;
    }
    delete session.state.stores[session.state.activeStoreId];
    session.state.activeStoreId = Object.keys(session.state.stores)[0];
    session.pendingDeleteStore = false;
    el("deleteStoreBtn").textContent = "Hapus toko";
    renderAll();
    scheduleSaveState();
  });

  el("storeNameInput").addEventListener("input", (e) => {
    getActiveStore().name = e.target.value || "Toko tanpa nama";
    renderStoreSelectors();
    scheduleSaveState();
  });

  el("storePeriodInput").addEventListener("input", (e) => {
    getActiveStore().periodLabel = e.target.value;
    scheduleSaveState();
  });

  // B. Pengaturan umum
  const settingsMap = [
    ["setLearningMin", "learningMinDays"],
    ["setLearningMax", "learningMaxDays"],
    ["setRoasStable", "roasStablePct"],
    ["setAfterDays", "afterEvalDays"],
    ["setSalesGrowthTarget", "salesGrowthTargetPct"],
    ["setRoasDropTolerance", "roasDropTolerancePct"],
    ["setAccelDrop", "accelTargetDropPct"],
  ];
  settingsMap.forEach(([id, key]) => {
    el(id).addEventListener("input", (e) => {
      getActiveStore().settings[key] = Number(e.target.value) || 0;
      renderResultsTable();
      scheduleSaveState();
    });
  });

  el("resetSettingsBtn").addEventListener("click", () => {
    getActiveStore().settings = { ...DEFAULT_SETTINGS };
    renderAll();
    scheduleSaveState();
  });

  // C. Produk
  el("addProductBtn").addEventListener("click", () => {
    const store = getActiveStore();
    const prod = createEmptyProduct(store.products.length + 1);
    store.products.push(prod);
    session.state.activeProductId = prod.id;
    renderProductsTable();
    renderPerformanceSection();
    renderResultsTable();
    scheduleSaveState();
  });

  el("fillSampleBtn").addEventListener("click", () => {
    const store = getActiveStore();
    const p1 = { ...createEmptyProduct(1), name: "ABC", changeDate: "2026-08-12", oldRoas: "7", newRoas: "8", acceleration: "On" };
    const p2 = {
      ...createEmptyProduct(2),
      name: "DEF",
      changeDate: "2026-08-12",
      oldRoas: "10",
      newRoas: "11",
      acceleration: "Off",
      modalBeforeAmount: "90000",
      modalAfterAmount: "100000",
    };
    store.products = [p1, p2];
    session.state.activeProductId = p1.id;
    renderProductsTable();
    renderPerformanceSection();
    renderResultsTable();
    scheduleSaveState();
  });

  el("productsTbody").addEventListener("input", (e) => {
    const tr = e.target.closest("tr");
    if (!tr) return;
    const prod = getActiveStore().products.find((p) => p.id === tr.dataset.pid);
    if (!prod) return;
    prod.name = tr.querySelector(".p-name").value;
    prod.changeDate = tr.querySelector(".p-date").value;
    prod.oldRoas = tr.querySelector(".p-old-roas").value;
    prod.newRoas = tr.querySelector(".p-new-roas").value;
    prod.acceleration = tr.querySelector(".p-accel").value;
    prod.modalBeforeMode = tr.querySelector(".p-modal-before-mode").value;
    prod.modalBeforeAmount = tr.querySelector(".p-modal-before-amt").value;
    prod.modalAfterMode = tr.querySelector(".p-modal-after-mode").value;
    prod.modalAfterAmount = tr.querySelector(".p-modal-after-amt").value;

    tr.querySelector(".p-modal-before-amt").classList.toggle("hidden", prod.modalBeforeMode === "infinity");
    tr.querySelector(".p-modal-after-amt").classList.toggle("hidden", prod.modalAfterMode === "infinity");

    renderResultsTable();
    scheduleSaveState();
  });

  el("productsTbody").addEventListener("change", (e) => {
    el("productsTbody").dispatchEvent(new Event("input", { bubbles: true }));
    renderPerformanceSection();
  });

  el("productsTbody").addEventListener("click", (e) => {
    if (!e.target.classList.contains("p-delete")) return;
    const tr = e.target.closest("tr");
    const store = getActiveStore();
    store.products = store.products.filter((p) => p.id !== tr.dataset.pid);
    session.state.activeProductId = store.products[0]?.id || "";
    renderProductsTable();
    renderPerformanceSection();
    renderResultsTable();
    scheduleSaveState();
  });

  // D. Performa iklan
  el("perfProductSelect").addEventListener("change", (e) => {
    session.state.activeProductId = e.target.value;
    renderPerformanceSection();
  });

  el("autoDatesBtn").addEventListener("click", () => {
    const prod = getActiveProduct();
    if (!prod || !prod.changeDate) return alert("Isi tanggal perubahan produk di bagian C dulu.");
    const base = new Date(`${prod.changeDate}T00:00:00`);
    const shift = (d) => {
      const dt = new Date(base);
      dt.setDate(dt.getDate() + d);
      return dt.toISOString().slice(0, 10);
    };
    prod.periods.before.startDate = shift(-7);
    prod.periods.before.endDate = shift(-1);
    prod.periods.transition.startDate = shift(0);
    prod.periods.transition.endDate = shift(0);
    prod.periods.learning.startDate = shift(1);
    prod.periods.learning.endDate = shift(7);
    prod.periods.after.startDate = shift(8);
    prod.periods.after.endDate = shift(14);
    renderPerformanceSection();
    scheduleSaveState();
  });

  el("periodsGrid").addEventListener("change", async (e) => {
    const card = e.target.closest(".period-card");
    const prod = getActiveProduct();
    if (!card || !prod) return;
    const pd = prod.periods[card.dataset.period];
    if (!pd) return;

    if (e.target.classList.contains("pd-file")) {
      const file = e.target.files?.[0];
      if (!file) return;
      if (!ALLOWED_IMAGE_TYPES.includes(file.type)) {
        alert("Format harus JPG, JPEG, atau PNG.");
        e.target.value = "";
        return;
      }
      const dataUrl = await fileToDataUrl(file);
      pd.imageData = dataUrl;
      pd.imageName = file.name;
      renderPerformanceSection();
      scheduleSaveState();
      return;
    }

    if (e.target.classList.contains("pd-sheet")) {
      const file = e.target.files?.[0];
      if (!file) return;
      try {
        const ext = file.name.split(".").pop().toLowerCase();
        if (!["csv", "xlsx", "xls"].includes(ext)) {
          alert("Format harus CSV, XLSX, atau XLS.");
          e.target.value = "";
          return;
        }
        if (typeof XLSX === "undefined") {
          alert("Library Excel (SheetJS) belum termuat.");
          return;
        }

        const buffer = await file.arrayBuffer();
        const wb = XLSX.read(buffer, { type: "array" });
        const firstSheet = wb.Sheets[wb.SheetNames[0]];
        const rows = XLSX.utils.sheet_to_json(firstSheet, { defval: "" });

        pd.sheetName = file.name;
        pd.sheetSummary = `${rows.length} baris terbaca (${wb.SheetNames[0]})`;
        pd.sheetRows = rows.slice(0, 50);

        const sumCol = (keys) =>
          rows.reduce((acc, r) => {
            const foundKey = Object.keys(r).find((k) =>
              keys.some((kw) => k.toLowerCase().includes(kw))
            );
            return acc + (foundKey ? parseIndoNumber(r[foundKey]) : 0);
          }, 0);

        const cost = sumCol(["biaya", "cost"]);
        const imp = sumCol(["dilihat", "impression"]);
        const clicks = sumCol(["klik", "click"]);
        const sold = sumCol(["terjual", "sold", "konversi"]);
        const rev = sumCol(["penjualan", "omzet", "gmv", "revenue"]);

        if (cost > 0 && !pd.cost) pd.cost = String(Math.round(cost));
        if (imp > 0 && !pd.impressions) pd.impressions = String(Math.round(imp));
        if (clicks > 0 && !pd.clicks) pd.clicks = String(Math.round(clicks));
        if (sold > 0 && !pd.sold) pd.sold = String(Math.round(sold));
        if (rev > 0 && !pd.revenue) pd.revenue = String(Math.round(rev));

        renderPerformanceSection();
        renderResultsTable();
        scheduleSaveState();
      } catch (err) {
        alert("Gagal membaca file CSV/Excel: " + err.message);
      }
      return;
    }

    syncPeriodInputs(card, pd);
    renderResultsTable();
    scheduleSaveState();
  });

  el("periodsGrid").addEventListener("click", async (e) => {
    const card = e.target.closest(".period-card");
    const prod = getActiveProduct();
    if (!card || !prod) return;
    const key = card.dataset.period;
    const pd = prod.periods[key];
    if (!pd) return;

    if (e.target.classList.contains("pd-clear-sheet")) {
      pd.sheetName = "";
      pd.sheetSummary = "";
      pd.sheetRows = [];
      renderPerformanceSection();
      scheduleSaveState();
      return;
    }

    if (e.target.classList.contains("pd-clear-img")) {
      pd.imageData = "";
      pd.imageName = "";
      pd.ocrNote = "";
      renderPerformanceSection();
      scheduleSaveState();
      return;
    }

    if (e.target.classList.contains("pd-generate")) {
      if (!pd.imageData) return alert("Lampiran screenshot JPG/JPEG/PNG belum ada.");
      e.target.disabled = true;
      e.target.textContent = "Membaca...";
      try {
        const res = await fetch("/.netlify/functions/ocr-screenshot", {
          method: "POST",
          headers: { "Content-Type": "application/json" },
          body: JSON.stringify({ imageData: pd.imageData, period: key }),
        });
        const data = await res.json().catch(() => ({}));
        if (!res.ok) throw new Error(data.error || "OCR belum aktif di server.");
        ["cost", "impressions", "clicks", "sold", "revenue"].forEach((field) => {
          if (data[field] !== undefined && data[field] !== null) pd[field] = String(data[field]);
        });
        pd.ocrNote = `Terbaca otomatis dari ${pd.imageName || "screenshot"}.`;
        renderPerformanceSection();
        renderResultsTable();
        scheduleSaveState();
      } catch (err) {
        pd.ocrNote = `Gagal Generate: ${err.message}. Isi angka secara manual.`;
        renderPerformanceSection();
      } finally {
        e.target.disabled = false;
        e.target.textContent = "Generate";
      }
    }
  });

  // F. Log
  el("logsTextarea").addEventListener("input", (e) => {
    getActiveStore().logs = e.target.value;
    scheduleSaveState();
  });

  // Health Check (tanpa re-render penuh saat mengetik catatan)
  el("healthList").addEventListener("input", (e) => {
    if (!e.target.classList.contains("hc-note")) return;
    const row = e.target.closest(".health-item");
    if (!row) return;
    const aspect = row.dataset.aspect;
    const current = getActiveStore().health[aspect] || { status: "Belum dicek", note: "" };
    getActiveStore().health[aspect] = { status: current.status, note: e.target.value };
    scheduleSaveState();
  });

  el("healthList").addEventListener("change", (e) => {
    if (!e.target.classList.contains("hc-status")) return;
    const row = e.target.closest(".health-item");
    if (!row) return;
    const aspect = row.dataset.aspect;
    const current = getActiveStore().health[aspect] || { status: "Belum dicek", note: "" };
    getActiveStore().health[aspect] = {
      status: e.target.value,
      note: row.querySelector(".hc-note")?.value ?? current.note,
    };
    renderHealthSummaryOnly();
    renderMissingList();
    scheduleSaveState();
  });

  // Export / Import
  el("exportJsonBtn").addEventListener("click", () => {
    const store = getActiveStore();
    const blob = new Blob([JSON.stringify(store, null, 2)], { type: "application/json" });
    const url = URL.createObjectURL(blob);
    const a = document.createElement("a");
    a.href = url;
    a.download = `${(store.name || "toko").toLowerCase().replace(/\s+/g, "-")}.json`;
    a.click();
    URL.revokeObjectURL(url);
  });

  el("importJsonInput").addEventListener("change", async (e) => {
    const file = e.target.files?.[0];
    if (!file) return;
    try {
      const parsed = JSON.parse(await file.text());
      importStoreObject(parsed);
    } catch {
      alert("File JSON tidak valid.");
    }
  });

  el("toggleImportTextBtn").addEventListener("click", () => {
    el("importTextBox").classList.toggle("hidden");
  });

  el("applyImportTextBtn").addEventListener("click", () => {
    try {
      const parsed = JSON.parse(el("importTextArea").value);
      importStoreObject(parsed);
      el("importTextBox").classList.add("hidden");
    } catch {
      alert("Teks JSON tidak valid.");
    }
  });

  // Diagnosa
  el("buildDiagBtn").addEventListener("click", () => {
    const store = getActiveStore();
    const lines = [
      `Toko: ${store.name} (${store.periodLabel || "Periode belum diisi"})`,
      `Jumlah produk: ${store.products.length}`,
      `Pengaturan umum: Learning ${store.settings.learningMinDays}-${store.settings.learningMaxDays} hr, Stabil ±${store.settings.roasStablePct}%, After ${store.settings.afterEvalDays} hr`,
      `Catatan log: ${store.logs || "-"}`,
    ];
    store.lastDiagnosis = lines.join("\n");
    el("diagOutput").textContent = store.lastDiagnosis;
    renderMissingList();
    scheduleSaveState();
  });

  el("saveDiagTxtBtn").addEventListener("click", () => {
    const text = el("diagOutput").textContent;
    const blob = new Blob([text], { type: "text/plain;charset=utf-8" });
    const url = URL.createObjectURL(blob);
    const a = document.createElement("a");
    a.href = url;
    a.download = "diagnosa-iklan.txt";
    a.click();
    URL.revokeObjectURL(url);
  });

  el("aiDiagBtn").addEventListener("click", async () => {
    const store = getActiveStore();
    const btn = el("aiDiagBtn");
    btn.disabled = true;
    btn.textContent = "Menganalisa...";
    try {
      const payload = {
        storeName: store.name,
        periodLabel: store.periodLabel,
        settings: store.settings,
        health: store.health,
        logs: store.logs,
        products: store.products.map((p) => ({
          name: p.name,
          changeDate: p.changeDate,
          oldRoas: p.oldRoas,
          newRoas: p.newRoas,
          acceleration: p.acceleration,
          periods: Object.fromEntries(
            Object.entries(p.periods || {}).map(([k, pd]) => [
              k,
              {
                startDate: pd.startDate,
                endDate: pd.endDate,
                cost: pd.cost,
                impressions: pd.impressions,
                clicks: pd.clicks,
                sold: pd.sold,
                revenue: pd.revenue,
                sheetName: pd.sheetName,
                sheetSummary: pd.sheetSummary,
                sheetRowsSample: (pd.sheetRows || []).slice(0, 15),
              },
            ])
          ),
        })),
      };

      const res = await fetch("/.netlify/functions/diagnose-claude", {
        method: "POST",
        headers: { "Content-Type": "application/json" },
        body: JSON.stringify({ payload }),
      });
      const data = await res.json().catch(() => ({}));
      if (!res.ok) throw new Error(data.error || `Gagal analisa Claude (${res.status})`);
      store.lastDiagnosis = data.diagnosis || "Tidak ada teks diagnosa.";
      el("diagOutput").textContent = store.lastDiagnosis;
      scheduleSaveState();
    } catch (err) {
      alert(`Gagal analisa Claude: ${err.message}`);
    } finally {
      btn.disabled = false;
      btn.textContent = "Analisa dengan Claude";
    }
  });
}

function syncPeriodInputs(card, pd) {
  pd.startDate = card.querySelector(".pd-start").value;
  pd.endDate = card.querySelector(".pd-end").value;
  pd.cost = card.querySelector(".pd-cost").value;
  pd.impressions = card.querySelector(".pd-imp").value;
  pd.clicks = card.querySelector(".pd-clicks").value;
  pd.sold = card.querySelector(".pd-sold").value;
  pd.revenue = card.querySelector(".pd-rev").value;
}

function importStoreObject(parsed) {
  const id = session.state.activeStoreId;
  session.state.stores[id] = normalizeStore(parsed, id);
  session.state.activeProductId = session.state.stores[id].products[0]?.id || "";
  renderAll();
  scheduleSaveState();
}

function fileToDataUrl(file) {
  return new Promise((resolve, reject) => {
    const reader = new FileReader();
    reader.onload = () => resolve(reader.result);
    reader.onerror = reject;
    reader.readAsDataURL(file);
  });
}

function escapeHtml(str) {
  return String(str ?? "")
    .replace(/&/g, "&amp;")
    .replace(/</g, "&lt;")
    .replace(/>/g, "&gt;")
    .replace(/"/g, "&quot;");
}

function escapeAttr(str) {
  return escapeHtml(str).replace(/'/g, "&#39;");
}

// ===== DETAIL PRODUK BREAKDOWN (ALA EXCEL) =====
function calcPeriodDays(pd, fallbackDays) {
  if (pd?.startDate && pd?.endDate) {
    const start = new Date(`${pd.startDate}T00:00:00`);
    const end = new Date(`${pd.endDate}T00:00:00`);
    const diff = Math.round((end - start) / 86400000) + 1;
    if (diff > 0) return diff;
  }
  return fallbackDays;
}

function fmtRp(num) {
  if (num === null || Number.isNaN(num) || !Number.isFinite(num)) return "-";
  return `Rp ${Math.round(num).toLocaleString("id-ID")}`;
}

function fmtPct(ratio) {
  if (ratio === null || Number.isNaN(ratio) || !Number.isFinite(ratio)) return "-";
  return `${(ratio * 100).toFixed(1)}%`;
}

function fmtDelta(beforeVal, afterVal) {
  if (
    beforeVal === null ||
    afterVal === null ||
    !Number.isFinite(beforeVal) ||
    !Number.isFinite(afterVal) ||
    beforeVal === 0
  ) {
    return "-";
  }
  const delta = afterVal / beforeVal - 1;
  const pct = (Math.abs(delta) * 100).toFixed(1);
  if (delta > 0.0005) return `<span class="delta-up">▲ ${pct}%</span>`;
  if (delta < -0.0005) return `<span class="delta-down">▼ ${pct}%</span>`;
  return `0.0%`;
}

function getPhaseMetrics(pd, fallbackDays, modalMode, modalAmount) {
  const days = calcPeriodDays(pd, fallbackDays);
  const cost = Number(pd?.cost) || 0;
  const imp = Number(pd?.impressions) || 0;
  const clicks = Number(pd?.clicks) || 0;
  const sold = Number(pd?.sold) || 0;
  const rev = Number(pd?.revenue) || 0;
  const hasData = cost > 0 || rev > 0 || imp > 0 || clicks > 0 || sold > 0;

  const avgCost = hasData ? cost / days : null;
  const avgRev = hasData ? rev / days : null;
  const avgSold = hasData ? sold / days : null;
  const roas = cost > 0 ? rev / cost : null;
  const acos = rev > 0 ? cost / rev : null;
  const ctr = imp > 0 ? clicks / imp : null;
  const cpc = clicks > 0 ? cost / clicks : null;
  const cvr = clicks > 0 ? sold / clicks : null;
  const aov = sold > 0 ? rev / sold : null;
  const cpo = sold > 0 ? cost / sold : null;

  const modalNum = Number(modalAmount) || 0;
  const absorption =
    hasData && modalMode !== "infinity" && modalNum > 0
      ? avgCost / modalNum
      : null;

  return {
    days: hasData ? days : 0,
    avgCost,
    avgRev,
    avgSold,
    roas,
    acos,
    ctr,
    cpc,
    cvr,
    aov,
    cpo,
    absorption,
  };
}

function renderDetailBreakdown() {
  const box = el("detailProductBreakdown");
  if (!box) return;

  const store = getActiveStore();
  const prod = getActiveProduct();
  if (!store || !prod) {
    box.innerHTML = "";
    return;
  }

  const st = store.settings;
  const b = getPhaseMetrics(prod.periods.before, 7, prod.modalBeforeMode, prod.modalBeforeAmount);
  const t = getPhaseMetrics(prod.periods.transition, 1, prod.modalAfterMode, prod.modalAfterAmount);
  const l = getPhaseMetrics(prod.periods.learning, st.learningMinDays, prod.modalAfterMode, prod.modalAfterAmount);
  const a = getPhaseMetrics(prod.periods.after, st.afterEvalDays, prod.modalAfterMode, prod.modalAfterAmount);

  const oldTarget = Number(prod.oldRoas) || 0;
  const newTarget = Number(prod.newRoas) || 0;
  const targetRatio = oldTarget > 0 && newTarget > 0 ? Math.min(1, newTarget / oldTarget) : 1;
  const tolPct = prod.acceleration === "On" ? st.accelTargetDropPct : st.roasDropTolerancePct;
  const roasLowerBound = b.roas !== null ? b.roas * targetRatio * (1 - tolPct / 100) : null;
  const salesTarget = b.avgRev !== null ? b.avgRev * (1 + st.salesGrowthTargetPct / 100) : null;

  let conclusion = "Lengkapi data Before & After untuk kesimpulan otomatis.";
  if (b.days > 0 && a.days > 0 && a.roas !== null && roasLowerBound !== null && salesTarget !== null) {
    const roasOk = a.roas >= roasLowerBound;
    const salesOk = a.avgRev >= salesTarget;
    if (roasOk && salesOk) {
      conclusion = "LANJUTKAN — penjualan naik sesuai target & ROAS aman";
    } else if (salesOk && !roasOk) {
      conclusion = "EVALUASI — penjualan naik, tapi ROAS turun melewati batas";
    } else if (roasOk && !salesOk) {
      conclusion = "EVALUASI — ROAS aman, tapi penjualan belum naik sesuai target";
    } else {
      conclusion = "KEMBALIKAN — penjualan tidak naik & ROAS turun";
    }
  }

  const modalBeforeText = prod.modalBeforeMode === "infinity" ? "Tak Terbatas" : fmtRp(Number(prod.modalBeforeAmount) || 0);
  const modalAfterText = prod.modalAfterMode === "infinity" ? "Tak Terbatas" : fmtRp(Number(prod.modalAfterAmount) || 0);

  const rows = [
    ["Jumlah hari data", b.days, t.days, l.days, a.days, ""],
    ["Rata-rata biaya iklan / hari", fmtRp(b.avgCost), fmtRp(t.avgCost), fmtRp(l.avgCost), fmtRp(a.avgCost), fmtDelta(b.avgCost, a.avgCost)],
    ["Rata-rata penjualan / hari", fmtRp(b.avgRev), fmtRp(t.avgRev), fmtRp(l.avgRev), fmtRp(a.avgRev), fmtDelta(b.avgRev, a.avgRev), true],
    ["Rata-rata produk terjual / hari", b.avgSold !== null ? b.avgSold.toFixed(1) : "-", t.avgSold !== null ? t.avgSold.toFixed(1) : "-", l.avgSold !== null ? l.avgSold.toFixed(1) : "-", a.avgSold !== null ? a.avgSold.toFixed(1) : "-", fmtDelta(b.avgSold, a.avgSold)],
    ["ROAS (total penjualan ÷ total biaya)", b.roas !== null ? b.roas.toFixed(2) : "-", t.roas !== null ? t.roas.toFixed(2) : "-", l.roas !== null ? l.roas.toFixed(2) : "-", a.roas !== null ? a.roas.toFixed(2) : "-", fmtDelta(b.roas, a.roas), true],
    ["ACOS (biaya ÷ penjualan)", fmtPct(b.acos), fmtPct(t.acos), fmtPct(l.acos), fmtPct(a.acos), fmtDelta(b.acos, a.acos)],
    ["CTR (klik ÷ iklan dilihat)", fmtPct(b.ctr), fmtPct(t.ctr), fmtPct(l.ctr), fmtPct(a.ctr), fmtDelta(b.ctr, a.ctr)],
    ["CPC (Rp)", fmtRp(b.cpc), fmtRp(t.cpc), fmtRp(l.cpc), fmtRp(a.cpc), fmtDelta(b.cpc, a.cpc)],
    ["CVR (produk terjual ÷ klik)", fmtPct(b.cvr), fmtPct(t.cvr), fmtPct(l.cvr), fmtPct(a.cvr), fmtDelta(b.cvr, a.cvr)],
    ["Harga rata-rata / pcs", fmtRp(b.aov), fmtRp(t.aov), fmtRp(l.aov), fmtRp(a.aov), fmtDelta(b.aov, a.aov)],
    ["Biaya per pesanan", fmtRp(b.cpo), fmtRp(t.cpo), fmtRp(l.cpo), fmtRp(a.cpo), fmtDelta(b.cpo, a.cpo)],
    ["Serapan budget rata-rata", fmtPct(b.absorption), fmtPct(t.absorption), fmtPct(l.absorption), fmtPct(a.absorption), fmtDelta(b.absorption, a.absorption)],
  ];

  box.innerHTML = `
    <div class="detail-breakdown-card">
      <div class="detail-meta-grid">
        <div><small>Produk aktif</small><strong>${escapeHtml(prod.name)}</strong></div>
        <div><small>Tanggal perubahan</small><strong>${escapeHtml(prod.changeDate || "-")}</strong></div>
        <div><small>Target ROAS (lama → baru)</small><strong>${escapeHtml(prod.oldRoas || "-")} → ${escapeHtml(prod.newRoas || "-")}</strong></div>
        <div><small>Modal harian (Before → After)</small><strong>${modalBeforeText} → ${modalAfterText}</strong></div>
        <div><small>Batas bawah ROAS / Target After</small><strong>${roasLowerBound !== null ? roasLowerBound.toFixed(2) : "-"} / ${salesTarget !== null ? fmtRp(salesTarget) : "-"}</strong></div>
      </div>

      <div style="overflow-x: auto;">
        <table class="detail-table">
          <thead>
            <tr>
              <th>Metrik</th>
              <th>Before</th>
              <th>Transisi</th>
              <th>Learning</th>
              <th>After</th>
              <th>Δ After vs Before</th>
            </tr>
          </thead>
          <tbody>
            ${rows
              .map(
                ([label, vb, vt, vl, va, delta, highlight]) => `
                <tr class="${highlight ? "row-highlight" : ""}">
                  <td>${label}</td>
                  <td>${vb}</td>
                  <td>${vt}</td>
                  <td>${vl}</td>
                  <td>${va}</td>
                  <td>${delta}</td>
                </tr>`
              )
              .join("")}
          </tbody>
        </table>
      </div>

      <div class="detail-conclusion">KESIMPULAN: ${escapeHtml(conclusion)}</div>
    </div>
  `;
}

// Otomatis panggil renderDetailBreakdown() setiap renderResultsTable() jalan atau dropdown ganti
if (typeof renderResultsTable === "function") {
  const _origRenderResultsTable = renderResultsTable;
  renderResultsTable = function () {
    _origRenderResultsTable.apply(this, arguments);
    renderDetailBreakdown();
  };
}

bindEvents();
setTimeout(() => {
  renderDetailBreakdown();
  el("perfProductSelect")?.addEventListener("change", () => setTimeout(renderDetailBreakdown, 0));
}, 0);
