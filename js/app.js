/**
 * Main Application Logic for CPD Day PWA
 * Clean, responsive, offline-resilient booking & admin dashboard
 */

// ===== Global State =====
let allBookings = [];
let selectedColor = '';
let selectedFlowerReceipt = '';
let currentPaymentCoop = null;
let pendingPaymentStatus = null;
let isAdmin = false;
let editingBookingId = null;
let pinAction = '';
let currentActiveTab = 'booking';

let appSettings = {
    EVENT_NAME: 'งานวันสหกรณ์แห่งชาติ',
    IS_BOOKING_OPEN: true,
    SHIRT_PRICE: 300,
    FLOWER_PRICE: 600,
    TABLE_PRICE: 3000
};

let currentProofUrls = [];
let currentUrlIndex = 0;

let statusCurrentPage = 1;
let summaryCurrentPage = 1;
let paymentCurrentPage = 1;

let statusSearchQuery = '';
let statusFilterValue = 'all';
let summarySearchQuery = '';
let summaryPaymentFilter = 'all';
let summaryReceiptFilter = 'all';
let paymentSearchQuery = '';

let verifiedPhoneNumber = '';
let lastCreatedBookingId = null;
let lastCreatedBookingPin = null;
let pendingClientBookingId = null;
let settingsDraftActivities = [];
let activeLoadingRequests = 0;
let pendingUserSlipFiles = [];
let pendingAdminSlipFiles = [];
const sessionVerifiedBookings = new Map();

const SHIRT_SIZE_GUIDES = {
    SS: 'อก 34" / ยาว 25"',
    S: 'อก 36" / ยาว 26"',
    M: 'อก 38" / ยาว 27"',
    L: 'อก 40" / ยาว 28"',
    XL: 'อก 42" / ยาว 29"',
    '2XL': 'อก 44" / ยาว 30"',
    '3XL': 'อก 46" / ยาว 31"',
    '4XL': 'อก 48" / ยาว 32"',
    '5XL': 'อก 50" / ยาว 33"',
    '6XL': 'อก 52" / ยาว 34"',
    '7XL': 'อก 54" / ยาว 35"',
    Special: 'สั่งตัดพิเศษ (อก 63" / ยาว 25")'
};

// ===== Security & Formatting Helpers =====
function escapeHtml(value) {
    return String(value ?? '')
        .replace(/&/g, '&amp;')
        .replace(/</g, '&lt;')
        .replace(/>/g, '&gt;')
        .replace(/"/g, '&quot;')
        .replace(/'/g, '&#39;');
}

function escapeAttr(value) {
    return escapeHtml(value);
}

function cleanId(id) {
    return String(id ?? '').replace(/^'/, '').trim();
}

function isBookingCurrentlyOpen() {
    if (window.activeEvent && window.activeEvent.status !== undefined) {
        return String(window.activeEvent.status).trim().toLowerCase() === 'open';
    }
    return Boolean(appSettings._loaded && appSettings.IS_BOOKING_OPEN);
}

function getStatusBadgeClass(status) {
    if (status === 'ชำระแล้ว') return 'status-paid';
    if (status === 'รอตรวจสอบ') return 'status-reviewing';
    if (status === 'โอนไม่ครบ') return 'status-partial';
    return 'status-pending';
}

function parseProofUrls(proofUrl) {
    if (!proofUrl) return [];
    return String(proofUrl).split(',').map(u => u.trim()).filter(Boolean);
}

function extractDriveFileId(url) {
    if (!url) return '';
    const s = String(url);
    const m1 = s.match(/[?&]id=([^&]+)/);
    if (m1 && m1[1]) return m1[1];
    const m2 = s.match(/\/file\/d\/([^/]+)/);
    if (m2 && m2[1]) return m2[1];
    return '';
}

function getDriveViewUrl(url) {
    const fileId = extractDriveFileId(url);
    if (fileId) return `https://drive.google.com/file/d/${encodeURIComponent(fileId)}/view`;
    return String(url || '');
}

function getRemainingAmount(booking) {
    if (!booking) return 0;
    const total = Number(booking.total_amount) || 0;
    const paid = Number(booking.paid_amount) || 0;
    return Math.max(0, total - paid);
}

function isValidImageFile(file) {
    if (!file) return false;
    if (file.type && file.type.startsWith('image/')) return true;
    return /\.(jpe?g|png|gif|webp|bmp|heic|heif)$/i.test(file.name || '');
}

function handleAdminAuthError(result) {
    if (result && result.authError) {
        isAdmin = false;
        try { sessionStorage.removeItem('cpdday_admin_pin'); } catch (e) {}
        localStorage.removeItem('isAdmin');
        updateAdminUI();
        updateAllTables();
        showToast(result.error || 'เซสชัน Admin หมดอายุ กรุณาเข้าสู่ระบบใหม่', 'error');
        document.getElementById('adminLoginModal')?.classList.remove('hidden');
        setTimeout(() => document.getElementById('adminPin')?.focus(), 50);
        return true;
    }
    return false;
}

function getColorObj(colorId) {
    return (window.availableColors || []).find(c => c.id === colorId) || null;
}

function getColorBadgeHtml(colorId) {
    const color = getColorObj(colorId);
    const label = color ? `${color.emoji || ''} ${color.name}` : (colorId || '-');
    return escapeHtml(label.trim());
}

function getColorHex(colorId) {
    if (colorId === 'green') return '#16a34a';
    if (colorId === 'blue') return '#2563eb';
    if (colorId === 'purple') return '#9333ea';
    if (colorId === 'pink') return '#db2777';
    return '#475569';
}

function getColorSwatchClass(color) {
    const map = {
        green: 'bg-emerald-500',
        blue: 'bg-sky-500',
        purple: 'bg-purple-500',
        pink: 'bg-pink-500'
    };
    return (color && color.class) || map[color?.id] || 'bg-slate-400';
}

function matchSearchQuery(booking, query) {
    if (!query) return true;
    const lowerQ = query.toLowerCase();
    const colorObj = getColorObj(booking.coop_color);
    const colorText = colorObj ? `${colorObj.id} ${colorObj.name}` : (booking.coop_color || '');
    return (
        cleanId(booking.id).toLowerCase().includes(lowerQ) ||
        String(booking.coop_name || '').toLowerCase().includes(lowerQ) ||
        String(booking.payment_status || '').toLowerCase().includes(lowerQ) ||
        colorText.toLowerCase().includes(lowerQ)
    );
}

// ===== Offline Cache Helpers =====
function saveLocalCache(settingsResult, bookings) {
    try {
        if (settingsResult && settingsResult.isOk) {
            localStorage.setItem(CONFIG.CACHE_KEYS.SETTINGS, JSON.stringify(settingsResult));
        }
        if (Array.isArray(bookings)) {
            localStorage.setItem(CONFIG.CACHE_KEYS.BOOKINGS, JSON.stringify(bookings));
        }
    } catch (e) {
        console.warn('Cache write skipped:', e);
    }
}

function hydrateFromLocalCache() {
    try {
        const rawSettings = localStorage.getItem(CONFIG.CACHE_KEYS.SETTINGS);
        const rawBookings = localStorage.getItem(CONFIG.CACHE_KEYS.BOOKINGS);
        if (!rawSettings) return false;

        const settingsResult = JSON.parse(rawSettings);
        if (settingsResult && settingsResult.isOk) {
            applySettingsResult(settingsResult);
            if (rawBookings) {
                const cachedBookings = JSON.parse(rawBookings);
                if (Array.isArray(cachedBookings)) {
                    allBookings = cachedBookings;
                }
            }
            applyConfig();
            renderDynamicForm();
            updateAllTables();
            return true;
        }
    } catch (e) {
        console.warn('Cache hydrate skipped:', e);
    }
    return false;
}

function applySettingsResult(settingsResult) {
    appSettings = Object.assign({}, settingsResult.settings || appSettings, { _loaded: true });
    window.activeEvent = settingsResult.activeEvent || null;
    window.availableActivities = settingsResult.activities || [];
    window.availableColors = settingsResult.colors || [];
    window.allEvents = settingsResult.allEvents || [];
}

// ===== Initialization & Refresh =====
async function init() {
    checkAdminState();

    // Hydrate cached data immediately if available so the app opens instantaneously
    const hasCache = hydrateFromLocalCache();
    if (!hasCache) {
        document.getElementById('bookingSkeleton')?.classList.remove('hidden');
    }

    syncTabFromHash();
    await refreshData({ silent: hasCache });
}

async function refreshData({ silent = false } = {}) {
    const refreshBtn = document.getElementById('refreshBtn');
    const refreshIcon = refreshBtn?.querySelector('svg');
    if (refreshBtn) refreshBtn.disabled = true;
    if (refreshIcon) refreshIcon.classList.add('animate-spin');
    if (!silent) showLoading(true);

    try {
        const [settingsResult, data] = await Promise.all([
            ApiClient.getSettings(),
            ApiClient.getBookingData()
        ]);

        if (!settingsResult || !settingsResult.isOk) {
            throw new Error((settingsResult && settingsResult.error) || 'ไม่สามารถโหลดการตั้งค่าระบบได้');
        }
        if (!Array.isArray(data)) {
            throw new Error((data && data.error) || 'รูปแบบข้อมูลการจองไม่ถูกต้อง');
        }

        applySettingsResult(settingsResult);
        saveLocalCache(settingsResult, data);

        applyConfig();
        onDataLoaded(data);

        // Preserve unsaved form edits during silent background refresh
        if (!editingBookingId && !hasActiveFormInput()) {
            renderDynamicForm();
        }
        if (isAdmin && currentActiveTab === 'settings') {
            renderSettings();
        }
    } catch (error) {
        onLoadError(error, { silent });
    } finally {
        if (!silent) showLoading(false);
        document.getElementById('bookingSkeleton')?.classList.add('hidden');
        if (refreshIcon) refreshIcon.classList.remove('animate-spin');
        if (refreshBtn) refreshBtn.disabled = false;
    }
}

function hasActiveFormInput() {
    const coop = document.getElementById('coopName')?.value.trim();
    const pin = document.getElementById('bookingPin')?.value.trim();
    const sponsor = Number(document.getElementById('sponsorAmount')?.value) || 0;
    let hasQty = false;
    document.querySelectorAll('.activity-input').forEach(inp => {
        if ((Number(inp.value) || 0) > 0) hasQty = true;
    });
    return Boolean(coop || pin || selectedColor || sponsor > 0 || hasQty);
}

function updateAllTables() {
    updateSummaryTab();
    updatePublicStatusTable();
    updatePaymentTable();
}

function onDataLoaded(data) {
    allBookings = Array.isArray(data) ? data : [];
    updateAllTables();

    // Silently refresh open payment detail modal without re-triggering security PIN prompt
    const paymentModalOpen = !document.getElementById('paymentDetailModal')?.classList.contains('hidden');
    if (paymentModalOpen && currentPaymentCoop && currentPaymentCoop.id) {
        const targetId = cleanId(currentPaymentCoop.id);
        const updated = allBookings.find(b => cleanId(b.id) === targetId);
        if (updated) {
            currentPaymentCoop = updated;
            renderPaymentInfo();
        }
    }
}

function onLoadError(error, { silent = false } = {}) {
    document.getElementById('bookingSkeleton')?.classList.add('hidden');
    if (allBookings.length > 0 || window.activeEvent) {
        if (!silent) showToast('ไม่สามารถซิงค์ข้อมูลล่าสุดได้ (ใช้ข้อมูลที่แคชไว้)', 'info');
    } else {
        document.getElementById('bookingClosedMessage')?.classList.add('hidden');
        setLiveBookingBarVisible(false);
        document.getElementById('bookingFormWrapper')?.classList.remove('hidden');
        const container = document.getElementById('dynamicBookingForm');
        if (container) {
            container.innerHTML = `
                <div class="surface-card p-6 sm:p-10 text-center space-y-4">
                    <p class="text-base font-bold text-slate-900">ไม่สามารถเชื่อมต่อเซิร์ฟเวอร์ได้</p>
                    <p class="text-xs sm:text-sm text-slate-500">${escapeHtml(error.message || 'กรุณาตรวจสอบการเชื่อมต่ออินเทอร์เน็ตแล้วลองใหม่')}</p>
                    <button type="button" onclick="refreshData()" class="bg-indigo-700 hover:bg-indigo-800 text-white px-5 py-2.5 rounded-xl text-sm font-semibold">
                        ลองใหม่อีกครั้ง
                    </button>
                </div>`;
        }
        showToast('ไม่สามารถโหลดข้อมูลได้: ' + error.message, 'error');
    }
}

function setLiveBookingBarVisible(visible) {
    const show = Boolean(visible);
    document.getElementById('liveBookingBar')?.classList.toggle('hidden', !show);
    document.body.classList.toggle('has-live-booking-bar', show);
}

function applyConfig() {
    const displayEventName =
        (window.activeEvent && window.activeEvent.name) ||
        appSettings.EVENT_NAME ||
        CONFIG.EVENT_NAME;

    const titleEl = document.getElementById('systemTitle');
    const subEl = document.getElementById('eventName');
    if (titleEl) titleEl.textContent = displayEventName;
    if (subEl) subEl.textContent = CONFIG.SYSTEM_TITLE;

    document.getElementById('bookingSkeleton')?.classList.add('hidden');

    const bookingFormWrapper = document.getElementById('bookingFormWrapper');
    const bookingClosedDiv = document.getElementById('bookingClosedMessage');
    const isOpen = isBookingCurrentlyOpen();

    if (isOpen) {
        bookingFormWrapper?.classList.remove('hidden');
        bookingClosedDiv?.classList.add('hidden');
        setLiveBookingBarVisible(currentActiveTab === 'booking');
    } else {
        bookingFormWrapper?.classList.add('hidden');
        bookingClosedDiv?.classList.remove('hidden');
        setLiveBookingBarVisible(false);
    }
}

// ===== UI Feedback (Loading, Toast, Message Modal) =====
function showLoading(show) {
    const overlay = document.getElementById('loadingOverlay');
    if (!overlay) return;
    if (show) {
        activeLoadingRequests++;
        overlay.classList.remove('hidden');
    } else {
        activeLoadingRequests = Math.max(0, activeLoadingRequests - 1);
        if (activeLoadingRequests === 0) {
            overlay.classList.add('hidden');
        }
    }
}

function showToast(message, type = 'info') {
    const toast = document.createElement('div');
    toast.className = `toast toast-${type}`;
    const icon = type === 'success' ? '✓' : type === 'error' ? '!' : 'i';
    toast.innerHTML = `<span class="w-5 h-5 rounded-full bg-white/20 flex items-center justify-center text-xs font-bold shrink-0">${icon}</span><span>${escapeHtml(message)}</span>`;
    document.body.appendChild(toast);
    setTimeout(() => {
        toast.classList.add('toast-exit');
        setTimeout(() => toast.remove(), 220);
    }, 2800);
}

function showMessageModal(title, message, type = 'info') {
    const modal = document.getElementById('messageModal');
    const titleEl = document.getElementById('msgModalTitle');
    const bodyEl = document.getElementById('msgModalBody');
    const iconEl = document.getElementById('msgModalIcon');

    titleEl.textContent = title;
    bodyEl.innerHTML = message;

    if (type === 'error') {
        iconEl.className = 'mx-auto flex items-center justify-center h-12 w-12 rounded-2xl bg-rose-50 border border-rose-200 mb-3 text-rose-600 font-bold text-xl';
        iconEl.textContent = '!';
    } else if (type === 'success') {
        iconEl.className = 'mx-auto flex items-center justify-center h-12 w-12 rounded-2xl bg-emerald-50 border border-emerald-200 mb-3 text-emerald-600 font-bold text-xl';
        iconEl.textContent = '✓';
    } else {
        iconEl.className = 'mx-auto flex items-center justify-center h-12 w-12 rounded-2xl bg-indigo-50 border border-indigo-200 mb-3 text-indigo-600 font-bold text-xl';
        iconEl.textContent = 'i';
    }

    modal?.classList.remove('hidden');
}

// ===== Admin Logic =====
let footerClickCount = 0;
let footerClickTimer = null;

function handleFooterClick() {
    footerClickCount++;
    if (footerClickTimer) clearTimeout(footerClickTimer);
    footerClickTimer = setTimeout(() => { footerClickCount = 0; }, 1200);
    if (footerClickCount >= 5) {
        footerClickCount = 0;
        toggleAdmin();
    }
}

function toggleAdmin() {
    if (isAdmin) {
        isAdmin = false;
        try { sessionStorage.removeItem('cpdday_admin_pin'); } catch (e) {}
        localStorage.removeItem('isAdmin');
        showToast('ออกจากระบบ Admin แล้ว');
        updateAdminUI();
        updateAllTables();
    } else {
        const modal = document.getElementById('adminLoginModal');
        modal?.classList.remove('hidden');
        setTimeout(() => document.getElementById('adminPin')?.focus(), 50);
    }
}

async function checkAdminPin() {
    const pinInput = document.getElementById('adminPin');
    const pin = pinInput?.value || '';
    if (!pin) {
        showToast('กรุณากรอกรหัสผ่าน', 'error');
        return;
    }

    showLoading(true);
    try {
        const result = await ApiClient.verifyAdminPin(pin);
        if (result.isOk) {
            isAdmin = true;
            try { sessionStorage.setItem('cpdday_admin_pin', pin); } catch (e) {}
            localStorage.removeItem('isAdmin');
            document.getElementById('adminLoginModal')?.classList.add('hidden');
            if (pinInput) pinInput.value = '';
            showToast('เข้าสู่ระบบ Admin สำเร็จ', 'success');
            updateAdminUI();
            updateAllTables();
        } else {
            showToast(result.error || 'รหัสผ่านไม่ถูกต้อง', 'error');
        }
    } catch (error) {
        showToast('ไม่สามารถเชื่อมต่อได้: ' + error.message, 'error');
    } finally {
        showLoading(false);
    }
}

function checkAdminState() {
    // Clean up legacy insecure localStorage flag; require sessionStorage PIN
    localStorage.removeItem('isAdmin');
    try {
        isAdmin = Boolean(sessionStorage.getItem('cpdday_admin_pin'));
    } catch (e) {
        isAdmin = false;
    }
    updateAdminUI();
}

function updateAdminUI() {
    ['tab-summary', 'tab-settings', 'mobile-tab-summary', 'mobile-tab-settings', 'adminStatusIndicator'].forEach(id => {
        const el = document.getElementById(id);
        if (!el) return;
        el.classList.toggle('hidden', !isAdmin);
    });

    if (!isAdmin && (currentActiveTab === 'summary' || currentActiveTab === 'settings')) {
        switchTab('booking');
    }

    const paymentModalOpen = !document.getElementById('paymentDetailModal')?.classList.contains('hidden');
    if (paymentModalOpen && currentPaymentCoop) {
        renderPaymentInfo();
    }
}

// ===== Navigation & Hash Routing =====
function syncTabFromHash() {
    const rawHash = (window.location.hash || '').replace('#', '').trim();
    const allowed = ['booking', 'payment', 'status', 'summary', 'settings'];
    if (allowed.includes(rawHash)) {
        if ((rawHash === 'summary' || rawHash === 'settings') && !isAdmin) {
            switchTab('booking', { updateHash: false });
        } else {
            switchTab(rawHash, { updateHash: false });
        }
    }
}

function switchTab(tab, { updateHash = true } = {}) {
    if ((tab === 'summary' || tab === 'settings') && !isAdmin) {
        tab = 'booking';
    }

    currentActiveTab = tab;

    document.querySelectorAll('[id^="content-"]').forEach(el => el.classList.add('hidden'));
    const targetContent = document.getElementById('content-' + tab);
    if (targetContent) targetContent.classList.remove('hidden');

    document.querySelectorAll('.desktop-nav-pill, .mobile-tab-btn').forEach(el => el.classList.remove('active'));
    document.getElementById('tab-' + tab)?.classList.add('active');
    document.getElementById('mobile-tab-' + tab)?.classList.add('active');

    setLiveBookingBarVisible(tab === 'booking' && isBookingCurrentlyOpen());

    if (tab === 'booking') applyConfig();
    else if (tab === 'summary') updateSummaryTab();
    else if (tab === 'payment') updatePaymentTable();
    else if (tab === 'status') updatePublicStatusTable();
    else if (tab === 'settings') renderSettings();

    if (updateHash && window.location.hash !== '#' + tab) {
        history.replaceState(null, '', '#' + tab);
    }

    window.scrollTo({ top: 0, behavior: 'auto' });
}

// ===== Dynamic Booking Form =====
function renderDynamicForm() {
    const container = document.getElementById('dynamicBookingForm');
    if (!container) return;

    if (!window.activeEvent) {
        container.innerHTML = `<div class="surface-card p-10 text-center text-slate-400 text-sm">ไม่พบกิจกรรมที่เปิดอยู่ในขณะนี้</div>`;
        return;
    }

    const activities = window.availableActivities || [];
    const colors = window.availableColors || [];

    let html = `
        <div class="surface-card p-4 sm:p-6 space-y-4">
            <div class="flex items-center gap-2.5">
                <span class="step-num">1</span>
                <h2 class="text-base sm:text-lg font-bold text-slate-900">ข้อมูลสหกรณ์ / สังกัด</h2>
            </div>
            <div class="grid grid-cols-1 sm:grid-cols-2 gap-3.5">
                <div>
                    <label for="coopName" class="block text-xs font-medium text-slate-600 mb-1">ชื่อสหกรณ์ / สังกัด <span class="text-rose-500">*</span></label>
                    <input type="text" id="coopName" placeholder="เช่น สหกรณ์การเกษตรเมืองระยอง จำกัด" class="app-input" oninput="pendingClientBookingId = null; syncFlowerReceiptCoopName()">
                </div>
                <div>
                    <label for="bookingPin" class="block text-xs font-medium text-slate-600 mb-1">เบอร์โทรศัพท์ติดต่อ (ใช้เป็น PIN) <span class="text-rose-500">*</span></label>
                    <input type="tel" id="bookingPin" inputmode="numeric" placeholder="0812345678" maxlength="10"
                        class="app-input font-mono tracking-wider"
                        oninput="this.value = this.value.replace(/[^0-9]/g, ''); validatePhoneInput(this);">
                    <p id="phoneHelperText" class="text-[11px] text-slate-500 mt-1">ใช้ยืนยันตัวตนเมื่อดูรายละเอียด แก้ไข หรือยกเลิก</p>
                </div>
            </div>
        </div>

        <div class="surface-card p-4 sm:p-6 space-y-3">
            <div class="flex items-center justify-between">
                <div class="flex items-center gap-2.5">
                    <span class="step-num">2</span>
                    <h2 class="text-base sm:text-lg font-bold text-slate-900">สีทีมประจำกลุ่ม <span class="text-rose-500">*</span></h2>
                </div>
                <span class="text-xs text-slate-400">เลือก 1 สี</span>
            </div>
            <div class="grid grid-cols-2 sm:grid-cols-4 gap-2 sm:gap-2.5">`;

    colors.forEach(color => {
        const swatchClass = getColorSwatchClass(color);
        html += `
                <button type="button" onclick="selectColor('${escapeAttr(color.id)}')"
                    class="color-card-btn min-w-0" data-color="${escapeAttr(color.id)}">
                    <span class="w-4 h-4 rounded-full ${escapeAttr(swatchClass)} shrink-0"></span>
                    <span class="font-semibold text-xs sm:text-sm text-slate-800 truncate">${escapeHtml(color.name)}</span>
                    <span class="color-check-icon">✓</span>
                </button>`;
    });

    html += `
            </div>
        </div>`;

    activities.forEach((act, index) => {
        const stepNum = index + 3;
        const unit = getActivityUnit(act);
        html += `
        <div class="surface-card p-4 sm:p-6 space-y-3 activity-section" data-activity-id="${escapeAttr(act.id)}" data-type="${escapeAttr(act.type)}">
            <div class="flex flex-wrap items-center justify-between gap-2">
                <div class="flex items-center gap-2.5">
                    <span class="step-num">${stepNum}</span>
                    <div>
                        <h2 class="text-base sm:text-lg font-bold text-slate-900">${escapeHtml(act.name)}</h2>
                        <p class="text-xs text-slate-500 tabular-nums">ราคา ${Number(act.price).toLocaleString()} บาท / ${escapeHtml(unit)}</p>
                    </div>
                </div>
                ${act.type === 'Sizeable' ? `
                <button type="button" onclick="openSizeGuideModal()"
                    class="text-xs font-semibold text-indigo-700 bg-indigo-50 hover:bg-indigo-100 border border-indigo-200 px-3 py-1.5 rounded-lg transition-colors">
                    ตารางไซส์
                </button>` : ''}
            </div>`;

        if (act.type === 'Sizeable') {
            html += `<div class="grid grid-cols-2 sm:grid-cols-3 md:grid-cols-4 lg:grid-cols-6 gap-2 sm:gap-2.5">`;
            (act.options || []).forEach(option => {
                const hasGuide = Boolean(SHIRT_SIZE_GUIDES[option]);
                html += `
                    <div class="bg-slate-50/70 border border-slate-200 rounded-xl p-2.5 space-y-1.5">
                        <div class="flex items-center justify-between px-0.5">
                            <span class="text-xs font-bold text-slate-800 uppercase">${escapeHtml(option)}</span>
                            ${hasGuide ? `<button type="button" onclick="showSizeGuide('${escapeAttr(act.id)}', '${escapeAttr(option)}')" class="text-[11px] text-slate-400 hover:text-indigo-600">รอบอก</button>` : ''}
                        </div>
                        <div class="qty-stepper">
                            <button type="button" class="qty-stepper-btn" onclick="stepActivityQty(this, -1)" aria-label="ลดจำนวน">−</button>
                            <input type="number" data-option="${escapeAttr(option)}" min="0" inputmode="numeric" placeholder="0"
                                class="activity-input tabular-nums" oninput="onQtyInputChange(this)">
                            <button type="button" class="qty-stepper-btn" onclick="stepActivityQty(this, 1)" aria-label="เพิ่มจำนวน">+</button>
                        </div>
                    </div>`;
            });
            html += `</div>`;
        } else {
            html += `
                <div class="max-w-xs space-y-1.5">
                    <div class="qty-stepper">
                        <button type="button" class="qty-stepper-btn" onclick="stepActivityQty(this, -1)" aria-label="ลดจำนวน">−</button>
                        <input type="number" min="0" inputmode="numeric" placeholder="0"
                            class="activity-input tabular-nums" oninput="onQtyInputChange(this)">
                        <button type="button" class="qty-stepper-btn" onclick="stepActivityQty(this, 1)" aria-label="เพิ่มจำนวน">+</button>
                    </div>
                    <p class="text-[11px] text-slate-400">ระบุจำนวน (${escapeHtml(unit)}) หากไม่สั่งเว้นว่างไว้</p>
                </div>`;

            if (isFlowerActivity(act)) {
                html += `
                <div id="flowerReceiptBox" class="hidden mt-4 pt-4 border-t border-slate-100 rounded-xl transition-all">
                    <div class="mb-2.5">
                        <p class="text-sm font-bold text-slate-900">ใบเสร็จค่าพานพุ่ม (ออกโดยร้านดอกไม้) <span class="text-rose-500">*</span></p>
                        <p class="text-xs text-slate-500 mt-0.5">สำหรับแนบเบิกจ่าย/ตรวจกิจการ — กรุณาเลือก 1 ข้อ</p>
                    </div>
                    <div class="grid grid-cols-1 sm:grid-cols-2 gap-2.5">
                        <button type="button" data-flower-receipt="รับใบเสร็จ" onclick="selectFlowerReceipt('รับใบเสร็จ')" class="receipt-choice-btn">
                            <span>รับใบเสร็จ</span>
                        </button>
                        <button type="button" data-flower-receipt="ไม่รับใบเสร็จ" onclick="selectFlowerReceipt('ไม่รับใบเสร็จ')" class="receipt-choice-btn">
                            <span>ไม่รับใบเสร็จ</span>
                        </button>
                    </div>
                    <div id="flowerReceiptCoopPreview" class="hidden mt-2.5 bg-indigo-50/70 border border-indigo-100 rounded-lg px-3 py-2 text-xs text-indigo-900">
                        ออกใบเสร็จในนาม: <strong id="flowerReceiptCoopName">ชื่อสหกรณ์ที่ระบุในข้อ 1</strong>
                    </div>
                    <p id="flowerReceiptError" class="hidden mt-2 text-xs text-rose-600 font-medium">กรุณาเลือกว่าต้องการรับใบเสร็จค่าพานพุ่มหรือไม่</p>
                </div>`;
            }
        }
        html += `</div>`;
    });

    const nextStep = activities.length + 3;
    html += `
        <div class="surface-card p-4 sm:p-6 space-y-3">
            <div class="flex items-center gap-2.5">
                <span class="step-num">${nextStep}</span>
                <div>
                    <h2 class="text-base sm:text-lg font-bold text-slate-900">เงินสนับสนุนกิจกรรม (ตามความสมัครใจ)</h2>
                    <p class="text-xs text-slate-500">ร่วมสนับสนุนกองกลางการจัดงานวันสหกรณ์แห่งชาติ</p>
                </div>
            </div>
            <div class="max-w-xs relative">
                <span class="absolute left-3.5 top-1/2 -translate-y-1/2 text-slate-400 font-semibold">฿</span>
                <input type="number" id="sponsorAmount" min="0" inputmode="numeric" placeholder="0"
                    class="app-input pl-8 font-bold tabular-nums" oninput="onSponsorInputChange(this)">
            </div>
        </div>
    `;

    container.innerHTML = html;
    updateFlowerReceiptSectionVisibility();
    updateLiveBookingSummary();
}

// ===== Flower Tray Receipt Helpers =====
function isFlowerActivity(act) {
    if (!act) return false;
    const id = String(act.id || '').trim().toUpperCase();
    const name = String(act.name || '');
    return id === 'FLOWER' || name.includes('พาน');
}

function getFlowerActivityIds() {
    const ids = new Set(['FLOWER']);
    (window.availableActivities || []).forEach(act => {
        if (isFlowerActivity(act) && act.id) {
            ids.add(String(act.id).trim().toUpperCase());
        }
    });
    return ids;
}

function getBookingFlowerCount(booking) {
    if (!booking || !Array.isArray(booking.items)) return 0;
    const flowerIds = getFlowerActivityIds();
    return booking.items.reduce((sum, it) => {
        if (flowerIds.has(String(it.activity_id || '').trim().toUpperCase())) {
            return sum + (Number(it.quantity) || 0);
        }
        return sum;
    }, 0);
}

function getBookingFlowerAmount(booking) {
    if (!booking || !Array.isArray(booking.items)) return 0;
    const flowerIds = getFlowerActivityIds();
    return booking.items.reduce((sum, it) => {
        if (flowerIds.has(String(it.activity_id || '').trim().toUpperCase())) {
            return sum + ((Number(it.quantity) || 0) * (Number(it.price) || 0));
        }
        return sum;
    }, 0);
}

function getCurrentFlowerQty() {
    let total = 0;
    document.querySelectorAll('.activity-section').forEach(section => {
        const actId = section.dataset.activityId;
        const activity = (window.availableActivities || []).find(a => a.id === actId);
        if (!isFlowerActivity(activity)) return;
        section.querySelectorAll('.activity-input').forEach(input => {
            total += Math.max(0, parseInt(input.value, 10) || 0);
        });
    });
    return total;
}

function syncFlowerReceiptCoopName() {
    const nameEl = document.getElementById('flowerReceiptCoopName');
    if (!nameEl) return;
    const coopName = (document.getElementById('coopName')?.value || '').trim();
    nameEl.textContent = coopName || 'ชื่อสหกรณ์ที่ระบุในข้อ 1';
}

function selectFlowerReceipt(choice) {
    selectedFlowerReceipt = choice;
    document.querySelectorAll('.receipt-choice-btn[data-flower-receipt]').forEach(btn => {
        btn.classList.remove('selected-yes', 'selected-no');
        if (btn.dataset.flowerReceipt === choice) {
            btn.classList.add(choice === 'รับใบเสร็จ' ? 'selected-yes' : 'selected-no');
        }
    });

    const box = document.getElementById('flowerReceiptBox');
    box?.classList.remove('receipt-box-error');
    document.getElementById('flowerReceiptError')?.classList.add('hidden');

    const previewEl = document.getElementById('flowerReceiptCoopPreview');
    if (previewEl) {
        previewEl.classList.toggle('hidden', choice !== 'รับใบเสร็จ');
    }
    syncFlowerReceiptCoopName();
}

function updateFlowerReceiptSectionVisibility() {
    const box = document.getElementById('flowerReceiptBox');
    if (!box) return;

    const flowerQty = getCurrentFlowerQty();
    if (flowerQty > 0) {
        box.classList.remove('hidden');
        syncFlowerReceiptCoopName();
    } else {
        box.classList.add('hidden');
        box.classList.remove('receipt-box-error');
        selectedFlowerReceipt = '';
        document.querySelectorAll('.receipt-choice-btn[data-flower-receipt]').forEach(btn => {
            btn.classList.remove('selected-yes', 'selected-no');
        });
        document.getElementById('flowerReceiptCoopPreview')?.classList.add('hidden');
        document.getElementById('flowerReceiptError')?.classList.add('hidden');
    }
}

function stepActivityQty(btn, delta) {
    const stepper = btn.closest('.qty-stepper');
    const input = stepper?.querySelector('input');
    if (!input) return;
    pendingClientBookingId = null;
    const current = Math.max(0, parseInt(input.value, 10) || 0);
    const next = Math.max(0, current + delta);
    input.value = next > 0 ? String(next) : '';
    updateLiveBookingSummary();
}

function onQtyInputChange(input) {
    pendingClientBookingId = null;
    const val = parseInt(input.value, 10);
    if (!isNaN(val) && val < 0) input.value = '0';
    updateLiveBookingSummary();
}

function onSponsorInputChange(input) {
    pendingClientBookingId = null;
    const val = parseInt(input.value, 10);
    if (!isNaN(val) && val < 0) input.value = '0';
    updateLiveBookingSummary();
}

function updateLiveBookingSummary() {
    let totalCount = 0;
    let totalAmount = 0;

    document.querySelectorAll('.activity-section').forEach(section => {
        const actId = section.dataset.activityId;
        const activity = (window.availableActivities || []).find(a => a.id === actId);
        if (!activity) return;

        section.querySelectorAll('.activity-input').forEach(input => {
            const qty = Math.max(0, parseInt(input.value, 10) || 0);
            if (qty > 0) {
                totalCount += qty;
                totalAmount += qty * (Number(activity.price) || 0);
            }
        });
    });

    const sponsor = Math.max(0, parseInt(document.getElementById('sponsorAmount')?.value, 10) || 0);
    totalAmount += sponsor;

    const countEl = document.getElementById('liveItemCount');
    const totalEl = document.getElementById('liveBookingTotal');
    if (countEl) countEl.textContent = totalCount.toLocaleString();
    if (totalEl) totalEl.textContent = totalAmount.toLocaleString();

    updateFlowerReceiptSectionVisibility();
}

function validatePhoneInput(input) {
    const helper = document.getElementById('phoneHelperText');
    if (!helper) return;
    if (input.value.length === 10) {
        helper.innerHTML = '<span class="text-emerald-600 font-semibold">ครบ 10 หลักถูกต้อง</span>';
    } else if (input.value.length > 0) {
        helper.innerHTML = `<span class="text-amber-600">กรอกแล้ว ${input.value.length}/10 หลัก</span>`;
    } else {
        helper.textContent = 'ใช้ยืนยันตัวตนเมื่อดูรายละเอียด แก้ไข หรือยกเลิก';
    }
}

function showSizeGuide(activityId, option) {
    const guide = SHIRT_SIZE_GUIDES[option] || 'ไม่พบข้อมูลไซส์';
    const titleEl = document.getElementById('sizeDetailTitle');
    if (titleEl) titleEl.textContent = 'ขนาดไซส์เสื้อ';
    document.getElementById('sizeDetailContent').innerHTML = `
        <div class="p-4 bg-indigo-50/70 rounded-xl border border-indigo-100 text-center">
            <p class="text-xs text-slate-500 font-medium mb-1">ขนาดเสื้อไซส์ ${escapeHtml(option)}</p>
            <p class="text-lg font-bold text-indigo-700">${escapeHtml(guide)}</p>
        </div>`;
    document.getElementById('sizeDetailModal')?.classList.remove('hidden');
}

function openSizeGuideModal() {
    document.getElementById('sizeGuideModal')?.classList.remove('hidden');
}

function closeSizeGuideModal() {
    document.getElementById('sizeGuideModal')?.classList.add('hidden');
}

function selectColor(color) {
    pendingClientBookingId = null;
    selectedColor = color;
    document.querySelectorAll('.color-card-btn').forEach(btn => btn.classList.remove('selected'));
    const targetCard = document.querySelector(`.color-card-btn[data-color="${CSS.escape(color)}"]`);
    if (targetCard) targetCard.classList.add('selected');
}

// ===== Booking Preview & Confirm =====
async function previewBooking() {
    if (!isBookingCurrentlyOpen()) {
        showBookingClosedModal();
        return;
    }

    const coopName = (document.getElementById('coopName')?.value || '').trim();
    const bookingPin = (document.getElementById('bookingPin')?.value || '').replace(/[^0-9]/g, '');

    if (!coopName) {
        showToast('กรุณากรอกชื่อสหกรณ์', 'error');
        document.getElementById('coopName')?.focus();
        return;
    }
    if (bookingPin.length !== 10) {
        showToast('กรุณากรอกเบอร์โทรศัพท์ให้ครบ 10 หลัก', 'error');
        document.getElementById('bookingPin')?.focus();
        return;
    }
    if (!selectedColor) {
        showToast('กรุณาเลือกสีทีมกีฬา', 'error');
        return;
    }

    // Check blocked phone whenever phone changes (fixes bypass bug)
    if (!editingBookingId && verifiedPhoneNumber !== bookingPin) {
        showLoading(true);
        try {
            const result = await ApiClient.checkBlockedPhone(bookingPin);
            if (result.isBlocked) {
                showBlockedPhoneModal();
                return;
            }
            verifiedPhoneNumber = bookingPin;
        } catch (error) {
            showToast(error.message || 'ไม่สามารถตรวจสอบเบอร์โทรได้ในขณะนี้', 'error');
            return;
        } finally {
            showLoading(false);
        }
    }

    const items = [];
    let totalCost = 0;
    let itemsHTML = '';

    document.querySelectorAll('.activity-section').forEach(section => {
        const actId = section.dataset.activityId;
        const activity = (window.availableActivities || []).find(a => a.id === actId);
        if (!activity) return;

        let actSubtotal = 0;
        let actItemsHTML = '';
        const unit = getActivityUnit(activity);

        section.querySelectorAll('.activity-input').forEach(input => {
            const qty = Math.max(0, parseInt(input.value, 10) || 0);
            if (qty > 0) {
                const option = input.dataset.option || '';
                const price = Number(activity.price) || 0;
                items.push({
                    activity_id: actId,
                    activity_name: activity.name,
                    option: option,
                    quantity: qty,
                    price: price
                });
                actSubtotal += qty * price;
                actItemsHTML += `<div class="flex justify-between text-xs text-slate-600 pl-3"><span>${option ? escapeHtml(option) : escapeHtml(activity.name)}</span><span class="tabular-nums font-medium">${qty} ${escapeHtml(unit)}</span></div>`;
            }
        });

        if (actSubtotal > 0) {
            itemsHTML += `
                <div class="space-y-1 pb-2.5 border-b border-slate-100 last:border-0 last:pb-0">
                    <div class="flex justify-between text-xs font-semibold text-slate-800">
                        <span>${escapeHtml(activity.name)}</span>
                        <span class="tabular-nums text-indigo-700">${actSubtotal.toLocaleString()} บาท</span>
                    </div>
                    ${actItemsHTML}
                </div>`;
            totalCost += actSubtotal;
        }
    });

    const sponsorAmount = Math.max(0, parseInt(document.getElementById('sponsorAmount')?.value, 10) || 0);
    totalCost += sponsorAmount;

    if (items.length === 0 && sponsorAmount <= 0) {
        showToast('กรุณาระบุจำนวนสินค้าหรือเงินสนับสนุนอย่างน้อย 1 รายการ', 'error');
        return;
    }

    const flowerIds = getFlowerActivityIds();
    const hasFlower = items.some(it => flowerIds.has(String(it.activity_id || '').trim().toUpperCase()) && it.quantity > 0);
    if (hasFlower && !['รับใบเสร็จ', 'ไม่รับใบเสร็จ'].includes(selectedFlowerReceipt)) {
        showToast('กรุณาเลือกว่าต้องการรับใบเสร็จค่าพานพุ่มหรือไม่', 'error');
        const receiptBox = document.getElementById('flowerReceiptBox');
        receiptBox?.classList.remove('hidden');
        receiptBox?.classList.add('receipt-box-error');
        document.getElementById('flowerReceiptError')?.classList.remove('hidden');
        receiptBox?.scrollIntoView({ behavior: 'smooth', block: 'center' });
        return;
    }

    const flowerReceiptChoice = hasFlower ? selectedFlowerReceipt : '-';

    const flowerReceiptPreviewHTML = hasFlower ? `
        <div class="pt-2.5 border-t border-slate-200 flex items-start justify-between gap-3 text-xs">
            <span class="font-semibold text-slate-700">ใบเสร็จค่าพานพุ่ม (ร้านดอกไม้)</span>
            <div class="text-right">
                ${flowerReceiptChoice === 'รับใบเสร็จ'
                    ? `<span class="inline-flex items-center px-2 py-0.5 rounded-full bg-indigo-50 text-indigo-700 border border-indigo-200 font-semibold">รับใบเสร็จ</span>
                       <p class="text-[11px] text-slate-500 mt-0.5">ออกในนาม: ${escapeHtml(coopName)}</p>`
                    : `<span class="inline-flex items-center px-2 py-0.5 rounded-full bg-slate-100 text-slate-600 border border-slate-200 font-semibold">ไม่รับใบเสร็จ</span>`}
            </div>
        </div>` : '';

    const previewHTML = `
        <div class="bg-slate-50 border border-slate-200 rounded-xl p-4 space-y-3">
            <div class="space-y-1">
                <p class="text-xs text-slate-500">สหกรณ์ / สังกัด</p>
                <p class="text-base font-bold text-slate-900">${escapeHtml(coopName)}</p>
                <div class="flex flex-wrap gap-3 pt-1 text-xs text-slate-600">
                    <span>โทร: <strong class="font-mono text-slate-800">${escapeHtml(bookingPin)}</strong></span>
                    <span>ทีม: <strong>${getColorBadgeHtml(selectedColor)}</strong></span>
                </div>
            </div>
            <div class="pt-3 border-t border-slate-200 space-y-2">
                ${itemsHTML || ''}
                ${sponsorAmount > 0 ? `
                <div class="flex justify-between text-xs font-semibold text-emerald-700 pt-1">
                    <span>เงินสนับสนุนกิจกรรม</span>
                    <span class="tabular-nums">+ ${sponsorAmount.toLocaleString()} บาท</span>
                </div>` : ''}
            </div>
            ${flowerReceiptPreviewHTML}
        </div>
    `;

    if (!editingBookingId && !pendingClientBookingId) {
        pendingClientBookingId = generateClientBookingId();
    }

    window.currentPreviewItems = items;
    window.currentPreviewTotal = totalCost;
    window.currentPreviewFlowerReceipt = flowerReceiptChoice;

    document.getElementById('previewContent').innerHTML = previewHTML;
    document.getElementById('previewTotal').textContent = totalCost.toLocaleString();
    document.getElementById('previewModal')?.classList.remove('hidden');
}

function closePreview() {
    document.getElementById('previewModal')?.classList.add('hidden');
}

function generateClientBookingId() {
    const now = new Date();
    const day = String(now.getDate()).padStart(2, '0');
    const month = String(now.getMonth() + 1).padStart(2, '0');
    const yearBE = now.getFullYear() + 543;
    const hours = String(now.getHours()).padStart(2, '0');
    const minutes = String(now.getMinutes()).padStart(2, '0');
    const seconds = String(now.getSeconds()).padStart(2, '0');
    const rand = String(Math.floor(Math.random() * 100)).padStart(2, '0');
    return day + month + yearBE + hours + minutes + seconds + rand;
}

function openOrderSuccessModal(bookingId, totalAmount, pin) {
    lastCreatedBookingId = bookingId;
    lastCreatedBookingPin = pin;
    const idEl = document.getElementById('successBookingId');
    const totalEl = document.getElementById('successTotalAmount');
    if (idEl) idEl.textContent = bookingId;
    if (totalEl) totalEl.textContent = Number(totalAmount).toLocaleString();
    document.getElementById('orderSuccessModal')?.classList.remove('hidden');
}

function closeOrderSuccessModal() {
    document.getElementById('orderSuccessModal')?.classList.add('hidden');
}

function copyBookingId() {
    const id = document.getElementById('successBookingId')?.textContent || lastCreatedBookingId;
    if (!id) return;
    if (navigator.clipboard && navigator.clipboard.writeText) {
        navigator.clipboard.writeText(id)
            .then(() => showToast('คัดลอกรหัสการจองแล้ว: ' + id, 'success'))
            .catch(() => {
                if (copyTextFallback(id)) showToast('คัดลอกรหัสการจองแล้ว: ' + id, 'success');
                else showToast('รหัสการจอง: ' + id, 'info');
            });
    } else if (copyTextFallback(id)) {
        showToast('คัดลอกรหัสการจองแล้ว: ' + id, 'success');
    } else {
        showToast('รหัสการจอง: ' + id, 'info');
    }
}

function copyBankAccount() {
    const acc = CONFIG.BANK.ACCOUNT_RAW;
    if (navigator.clipboard && navigator.clipboard.writeText) {
        navigator.clipboard.writeText(acc)
            .then(() => showToast(`คัดลอกเลขบัญชี ${CONFIG.BANK.ACCOUNT_DISPLAY} แล้ว`, 'success'))
            .catch(() => {
                if (copyTextFallback(acc)) showToast(`คัดลอกเลขบัญชี ${CONFIG.BANK.ACCOUNT_DISPLAY} แล้ว`, 'success');
                else showToast(`เลขบัญชี: ${CONFIG.BANK.ACCOUNT_DISPLAY}`, 'info');
            });
    } else if (copyTextFallback(acc)) {
        showToast(`คัดลอกเลขบัญชี ${CONFIG.BANK.ACCOUNT_DISPLAY} แล้ว`, 'success');
    } else {
        showToast(`เลขบัญชี: ${CONFIG.BANK.ACCOUNT_DISPLAY}`, 'info');
    }
}

function proceedToUploadFromSuccess() {
    closeOrderSuccessModal();
    switchTab('payment');
    if (lastCreatedBookingId) {
        const searchInput = document.getElementById('paymentSearchInput');
        if (searchInput) {
            searchInput.value = lastCreatedBookingId;
            filterPaymentTable(lastCreatedBookingId);
        }
        setTimeout(() => {
            selectPaymentRow(lastCreatedBookingId);
        }, 120);
    }
}

async function confirmBooking() {
    if (!isBookingCurrentlyOpen()) {
        showToast('ไม่สามารถจองได้ เนื่องจากกิจกรรมนี้ปิดรับจองแล้ว', 'error');
        closePreview();
        return;
    }

    const confirmBtn = document.getElementById('confirmBtn');
    if (!confirmBtn || confirmBtn.disabled) return;

    confirmBtn.disabled = true;
    const originalContent = confirmBtn.innerHTML;
    confirmBtn.innerHTML = '<div class="spinner mx-auto"></div>';

    const coopName = document.getElementById('coopName').value.trim();
    const bookingPin = document.getElementById('bookingPin').value.replace(/[^0-9]/g, '');
    const sponsorAmount = Math.max(0, parseInt(document.getElementById('sponsorAmount').value, 10) || 0);
    const totalAmount = window.currentPreviewTotal || 0;
    const items = window.currentPreviewItems || [];

    const color = getColorObj(selectedColor);
    const colorNameText = color ? color.name : selectedColor;
    const isEditing = Boolean(editingBookingId);
    const assignedId = editingBookingId || pendingClientBookingId || generateClientBookingId();

    const bookingData = {
        id: assignedId,
        event_id: window.activeEvent ? window.activeEvent.id : null,
        pin: bookingPin,
        coop_name: coopName,
        coop_color: selectedColor,
        coop_color_name: colorNameText,
        sponsor_amount: sponsorAmount,
        total_amount: totalAmount,
        flower_receipt: window.currentPreviewFlowerReceipt || '-',
        items: items
    };

    try {
        const result = isEditing
            ? await ApiClient.updateBooking(bookingData)
            : await ApiClient.createBooking(bookingData);

        confirmBtn.disabled = false;
        confirmBtn.innerHTML = originalContent;

        if (result && result.isOk) {
            const finalId = cleanId(result.id || assignedId);
            const finalTotal = result.total_amount !== undefined ? Number(result.total_amount) : totalAmount;

            closePreview();
            sessionVerifiedBookings.set(finalId, bookingPin);
            pendingClientBookingId = null;

            const existingIdx = allBookings.findIndex(b => cleanId(b.id) === finalId);
            const prevObj = existingIdx >= 0 ? allBookings[existingIdx] : {};
            const newBookingObj = {
                id: finalId,
                event_id: prevObj.event_id || (window.activeEvent ? window.activeEvent.id : null),
                created_at: prevObj.created_at || new Date().toISOString(),
                coop_name: coopName,
                coop_color: selectedColor,
                coop_color_name: colorNameText,
                sponsor_amount: sponsorAmount,
                total_amount: finalTotal,
                payment_status: prevObj.payment_status || 'รอชำระ',
                proof_url: prevObj.proof_url || '',
                paid_amount: Number(prevObj.paid_amount) || 0,
                payment_note: prevObj.payment_note || '',
                distribution_status: prevObj.distribution_status || 'ยังไม่แจก',
                flower_receipt: result.flower_receipt || bookingData.flower_receipt || '-',
                flower_receipt_status: result.flower_receipt_status || (bookingData.flower_receipt === 'รับใบเสร็จ' ? 'รอส่งมอบ' : '-'),
                items: items
            };

            if (existingIdx >= 0) {
                allBookings[existingIdx] = Object.assign({}, prevObj, newBookingObj);
            } else {
                allBookings.unshift(newBookingObj);
            }

            resetForm();
            updateAllTables();

            if (isEditing) {
                showToast('แก้ไขข้อมูลสำเร็จ', 'success');
                switchTab('payment');
                const searchInput = document.getElementById('paymentSearchInput');
                if (searchInput) {
                    searchInput.value = finalId;
                    filterPaymentTable(finalId);
                }
                setTimeout(() => selectPaymentRow(finalId), 120);
            } else {
                showToast('บันทึกการจองสำเร็จ', 'success');
                openOrderSuccessModal(finalId, finalTotal, bookingPin);
            }

            // Silent background sync without overlaying loading spinner over Success Modal
            refreshData({ silent: true });
        } else {
            showToast('เกิดข้อผิดพลาด: ' + ((result && result.error) || 'ไม่สามารถบันทึกได้'), 'error');
        }
    } catch (error) {
        confirmBtn.disabled = false;
        confirmBtn.innerHTML = originalContent;
        showToast('เกิดข้อผิดพลาดในการเชื่อมต่อ: ' + error.message, 'error');
    }
}

function resetForm() {
    const coopEl = document.getElementById('coopName');
    const pinEl = document.getElementById('bookingPin');
    const sponsorEl = document.getElementById('sponsorAmount');

    if (coopEl) coopEl.value = '';
    if (pinEl) {
        pinEl.value = '';
        pinEl.disabled = false;
    }
    if (sponsorEl) sponsorEl.value = '';

    document.querySelectorAll('.activity-input').forEach(input => {
        input.value = '';
    });

    editingBookingId = null;
    pendingClientBookingId = null;
    selectedColor = '';
    selectedFlowerReceipt = '';
    verifiedPhoneNumber = '';
    window.currentPreviewFlowerReceipt = '-';

    document.getElementById('editModeBanner')?.classList.add('hidden');
    document.querySelectorAll('.color-card-btn').forEach(btn => btn.classList.remove('selected'));

    const phoneHelper = document.getElementById('phoneHelperText');
    if (phoneHelper) phoneHelper.textContent = 'ใช้ยืนยันตัวตนเมื่อดูรายละเอียด แก้ไข หรือยกเลิก';

    updateFlowerReceiptSectionVisibility();
    updateLiveBookingSummary();
}

function cancelEditBooking() {
    resetForm();
    showToast('ยกเลิกการแก้ไขแล้ว', 'info');
}

// ===== Modals: Closed & Blocked =====
function showBookingClosedModal() {
    document.getElementById('bookingClosedModal')?.classList.remove('hidden');
}

function closeBookingClosedModal() {
    document.getElementById('bookingClosedModal')?.classList.add('hidden');
}

function showBlockedPhoneModal() {
    document.getElementById('blockedPhoneModal')?.classList.remove('hidden');
}

function closeBlockedPhoneModal() {
    document.getElementById('blockedPhoneModal')?.classList.add('hidden');
    const pinEl = document.getElementById('bookingPin');
    if (pinEl) pinEl.value = '';
}

// ===== Edit & Cancel Booking =====
function startEditBooking() {
    if (!currentPaymentCoop) return;
    if (!isBookingCurrentlyOpen()) {
        showBookingClosedModal();
        return;
    }
    const targetBooking = currentPaymentCoop;
    closePaymentModal();
    proceedToEdit(targetBooking);
}

function proceedToEdit(bookingObj) {
    const target = bookingObj || currentPaymentCoop;
    if (!target) return;

    editingBookingId = cleanId(target.id);
    document.getElementById('editModeBookingId').textContent = '#' + editingBookingId;
    document.getElementById('editModeBanner')?.classList.remove('hidden');

    const coopEl = document.getElementById('coopName');
    const pinEl = document.getElementById('bookingPin');
    if (coopEl) coopEl.value = target.coop_name || '';
    if (pinEl) {
        const verifiedPin = sessionVerifiedBookings.get(editingBookingId) || '';
        pinEl.value = verifiedPin;
        pinEl.disabled = true;
    }

    selectColor(target.coop_color);

    document.querySelectorAll('.activity-input').forEach(input => { input.value = ''; });
    if (Array.isArray(target.items)) {
        target.items.forEach(item => {
            const section = document.querySelector(`.activity-section[data-activity-id="${CSS.escape(item.activity_id)}"]`);
            if (section) {
                const input = item.option
                    ? section.querySelector(`.activity-input[data-option="${CSS.escape(item.option)}"]`)
                    : section.querySelector('.activity-input');
                if (input) input.value = item.quantity;
            }
        });
    }

    const sponsorEl = document.getElementById('sponsorAmount');
    if (sponsorEl) sponsorEl.value = target.sponsor_amount || '';

    updateFlowerReceiptSectionVisibility();
    if (target.flower_receipt === 'รับใบเสร็จ' || target.flower_receipt === 'ไม่รับใบเสร็จ') {
        selectFlowerReceipt(target.flower_receipt);
    } else {
        selectedFlowerReceipt = '';
        document.querySelectorAll('.receipt-choice-btn[data-flower-receipt]').forEach(btn => {
            btn.classList.remove('selected-yes', 'selected-no');
        });
        document.getElementById('flowerReceiptCoopPreview')?.classList.add('hidden');
    }

    updateLiveBookingSummary();
    switchTab('booking');
    showToast('เริ่มแก้ไขข้อมูลได้', 'success');
}

function startCancelBooking() {
    if (!currentPaymentCoop) return;
    pinAction = 'cancel';
    const pinInput = document.getElementById('verifyBookingPin');
    if (pinInput) pinInput.value = '';
    const titleEl = document.querySelector('#securityModal h3');
    if (titleEl) titleEl.textContent = 'ยืนยันเบอร์โทรศัพท์เพื่อยกเลิกการจอง';
    document.getElementById('securityModal')?.classList.remove('hidden');
    setTimeout(() => pinInput?.focus(), 50);
}

async function confirmCancelBooking() {
    if (!currentPaymentCoop) return;
    const pinVal = document.getElementById('verifyBookingPin')?.value || '';
    const cancelId = cleanId(currentPaymentCoop.id);

    showLoading(true);
    try {
        const result = await ApiClient.deleteBooking(cancelId, pinVal);
        if (result.isOk) {
            showToast(result.message || 'ยกเลิกการจองสำเร็จ', 'success');
            allBookings = allBookings.filter(b => cleanId(b.id) !== cancelId);
            sessionVerifiedBookings.delete(cancelId);
            closePaymentModal();
            closeSecurityModal();
            updateAllTables();
            refreshData({ silent: true });
        } else {
            showToast('เกิดข้อผิดพลาด: ' + result.error, 'error');
        }
    } catch (error) {
        showToast('เกิดข้อผิดพลาด: ' + error.message, 'error');
    } finally {
        showLoading(false);
    }
}

function closePaymentModal() {
    document.getElementById('paymentDetailModal')?.classList.add('hidden');
    currentPaymentCoop = null;
    pendingPaymentStatus = null;
    pendingUserSlipFiles = [];
    pendingAdminSlipFiles = [];

    const previewContainer = document.getElementById('slipPreviewContainer');
    if (previewContainer) {
        previewContainer.innerHTML = '';
        previewContainer.classList.add('hidden');
    }
    const adminPreviewContainer = document.getElementById('adminSlipPreviewContainer');
    if (adminPreviewContainer) {
        adminPreviewContainer.innerHTML = '';
        adminPreviewContainer.classList.add('hidden');
    }
    const slipInput = document.getElementById('slipInput');
    if (slipInput) slipInput.value = '';
    const adminSlipInput = document.getElementById('adminSlipInput');
    if (adminSlipInput) adminSlipInput.value = '';

    document.getElementById('partialPaymentAlert')?.classList.add('hidden');
    document.getElementById('userExistingSlipsSection')?.classList.add('hidden');
    document.getElementById('partialPaymentFields')?.classList.add('hidden');
}

function closeSecurityModal() {
    document.getElementById('securityModal')?.classList.add('hidden');
    const paymentModalOpen = !document.getElementById('paymentDetailModal')?.classList.contains('hidden');
    if (!paymentModalOpen && pinAction === 'view_payment') {
        currentPaymentCoop = null;
        pendingPaymentStatus = null;
    }
}

async function checkBookingPin() {
    const inputPin = (document.getElementById('verifyBookingPin')?.value || '').trim();
    if (!inputPin) {
        showToast('กรุณากรอกเบอร์โทรศัพท์', 'error');
        return;
    }
    if (!currentPaymentCoop) return;

    const cleanInput = inputPin.replace(/[^0-9]/g, '');
    const targetId = cleanId(currentPaymentCoop.id);

    if (isAdmin) {
        closeSecurityModal();
        if (pinAction === 'edit') proceedToEdit();
        else if (pinAction === 'cancel') confirmCancelBooking();
        else if (pinAction === 'view_payment') renderPaymentInfo();
        return;
    }

    if (cleanInput.length !== 10) {
        showToast('กรุณากรอกเบอร์โทรศัพท์ให้ครบ 10 หลัก', 'error');
        return;
    }

    showLoading(true);
    try {
        const result = await ApiClient.verifyBookingPin(targetId, cleanInput);
        if (result && result.isOk) {
            sessionVerifiedBookings.set(targetId, cleanInput);
            closeSecurityModal();
            if (pinAction === 'edit') proceedToEdit();
            else if (pinAction === 'cancel') confirmCancelBooking();
            else if (pinAction === 'view_payment') {
                renderPaymentInfo();
                showToast('ยืนยันตัวตนสำเร็จ', 'success');
            }
        } else {
            showToast((result && result.error) || 'เบอร์โทรศัพท์ไม่ถูกต้อง', 'error');
        }
    } catch (error) {
        showToast('ไม่สามารถตรวจสอบได้: ' + error.message, 'error');
    } finally {
        showLoading(false);
    }
}

// ===== Payment Tab =====
function updatePaymentTable() {
    const listEl = document.getElementById('paymentCoopList');
    const noDataDiv = document.getElementById('paymentNoData');
    const paginationDiv = document.getElementById('paymentPagination');
    const countBadge = document.getElementById('paymentCountBadge');
    if (!listEl) return;

    listEl.innerHTML = '';

    let filtered = allBookings.filter(b => ['โอนไม่ครบ', 'รอชำระ', 'รอตรวจสอบ'].includes(b.payment_status));
    if (paymentSearchQuery) {
        filtered = filtered.filter(b => matchSearchQuery(b, paymentSearchQuery));
    }

    filtered.sort((a, b) => {
        const order = { 'โอนไม่ครบ': 1, 'รอชำระ': 2, 'รอตรวจสอบ': 3 };
        const sA = order[a.payment_status] || 99;
        const sB = order[b.payment_status] || 99;
        if (sA !== sB) return sA - sB;
        return String(a.coop_name || '').localeCompare(String(b.coop_name || ''));
    });

    if (countBadge) countBadge.textContent = `${filtered.length} รายการ`;

    const totalItems = filtered.length;
    const totalPages = Math.ceil(totalItems / CONFIG.ITEMS_PER_PAGE);
    if (paymentCurrentPage > totalPages) paymentCurrentPage = totalPages || 1;
    if (paymentCurrentPage < 1) paymentCurrentPage = 1;

    const paginatedItems = filtered.slice(
        (paymentCurrentPage - 1) * CONFIG.ITEMS_PER_PAGE,
        paymentCurrentPage * CONFIG.ITEMS_PER_PAGE
    );

    paginatedItems.forEach(booking => {
        const bId = cleanId(booking.id);
        const statusClass = getStatusBadgeClass(booking.payment_status);
        const badgeHtml = `<span class="status-badge ${statusClass}">${escapeHtml(booking.payment_status)}</span>`;
        const isPartial = booking.payment_status === 'โอนไม่ครบ';
        const paidAmt = Number(booking.paid_amount) || 0;
        const remainingAmt = getRemainingAmount(booking);
        const slipCount = parseProofUrls(booking.proof_url).length;

        const rowBtn = document.createElement('button');
        rowBtn.type = 'button';
        rowBtn.className = 'w-full text-left px-4 py-3.5 hover:bg-slate-50 active:bg-slate-100 transition-colors flex items-center justify-between gap-3';
        rowBtn.onclick = () => selectPaymentRow(bId);
        rowBtn.innerHTML = `
            <div class="min-w-0 flex-1 space-y-1">
                <div class="flex items-center gap-2 flex-wrap">
                    <span class="font-mono text-xs font-semibold text-indigo-700 bg-indigo-50 px-2 py-0.5 rounded">${escapeHtml(bId)}</span>
                    ${badgeHtml}
                    ${slipCount > 0 ? `<span class="text-[10px] font-semibold text-slate-500 bg-slate-100 px-1.5 py-0.5 rounded-full">สลิป ${slipCount} รูป</span>` : ''}
                </div>
                <p class="font-semibold text-sm text-slate-900 truncate">${escapeHtml(booking.coop_name)}</p>
                ${isPartial && paidAmt > 0 ? `<p class="text-[11px] font-semibold text-rose-600 tabular-nums">โอนแล้ว ${paidAmt.toLocaleString()} บาท · ค้างชำระ ${remainingAmt.toLocaleString()} บาท</p>` : ''}
            </div>
            <div class="text-right shrink-0 flex items-center gap-2">
                <div>
                    <p class="text-sm font-bold ${isPartial && remainingAmt > 0 ? 'text-rose-700' : 'text-slate-900'} tabular-nums">${(isPartial && paidAmt > 0 ? remainingAmt : Number(booking.total_amount || 0)).toLocaleString()}</p>
                    <p class="text-[11px] text-slate-400">${isPartial && paidAmt > 0 ? 'คงค้าง (บาท)' : 'บาท'}</p>
                </div>
                <svg class="w-4 h-4 text-slate-400" viewBox="0 0 24 24" fill="none" stroke="currentColor" stroke-width="2" stroke-linecap="round" stroke-linejoin="round"><polyline points="9 18 15 12 9 6"/></svg>
            </div>
        `;
        listEl.appendChild(rowBtn);
    });

    if (totalItems === 0) {
        listEl.classList.add('hidden');
        noDataDiv?.classList.remove('hidden');
        if (noDataDiv) {
            noDataDiv.textContent = paymentSearchQuery ? 'ไม่พบรายการที่ค้นหา' : 'ไม่มีรายการรอชำระเงินในขณะนี้';
        }
        paginationDiv?.classList.add('hidden');
    } else {
        listEl.classList.remove('hidden');
        noDataDiv?.classList.add('hidden');
        if (totalItems > CONFIG.ITEMS_PER_PAGE) {
            paginationDiv?.classList.remove('hidden');
            document.getElementById('paymentPageInfo').textContent = `หน้า ${paymentCurrentPage} จาก ${totalPages}`;
            document.getElementById('paymentPrevBtn').disabled = paymentCurrentPage === 1;
            document.getElementById('paymentNextBtn').disabled = paymentCurrentPage >= totalPages;
        } else {
            paginationDiv?.classList.add('hidden');
        }
    }
}

function filterPaymentTable(query) {
    paymentSearchQuery = query || '';
    paymentCurrentPage = 1;
    updatePaymentTable();
}

function changePaymentPage(direction) {
    paymentCurrentPage += direction;
    updatePaymentTable();
}

function selectPaymentRow(id) {
    loadPaymentInfo(cleanId(id));
}

function loadPaymentInfo(coopId) {
    const targetId = cleanId(coopId || (currentPaymentCoop && currentPaymentCoop.id));
    if (!targetId) return;

    const booking = allBookings.find(b => cleanId(b.id) === targetId);
    if (!booking) {
        showToast('ไม่พบข้อมูลการจองรหัส ' + targetId, 'error');
        return;
    }

    currentPaymentCoop = booking;
    pendingPaymentStatus = booking.payment_status;

    const isSessionVerified = sessionVerifiedBookings.has(targetId);

    if (isAdmin || isSessionVerified) {
        renderPaymentInfo();
    } else {
        pinAction = 'view_payment';
        const pinInput = document.getElementById('verifyBookingPin');
        if (pinInput) pinInput.value = '';
        const titleEl = document.querySelector('#securityModal h3');
        if (titleEl) titleEl.textContent = 'ยืนยันเบอร์โทรศัพท์เพื่อดูข้อมูล';
        document.getElementById('securityModal')?.classList.remove('hidden');
        setTimeout(() => pinInput?.focus(), 50);
    }
}

function renderPaymentInfo() {
    if (!currentPaymentCoop) return;

    const bId = cleanId(currentPaymentCoop.id);
    pendingPaymentStatus = pendingPaymentStatus || currentPaymentCoop.payment_status;
    const proofs = parseProofUrls(currentPaymentCoop.proof_url);
    const totalAmt = Number(currentPaymentCoop.total_amount) || 0;
    const paidAmt = Number(currentPaymentCoop.paid_amount) || 0;
    const remainingAmt = Math.max(0, totalAmt - paidAmt);
    const isPartial = currentPaymentCoop.payment_status === 'โอนไม่ครบ';
    const paymentNote = String(currentPaymentCoop.payment_note || '').trim();

    let itemsHTML = '';
    if (Array.isArray(currentPaymentCoop.items)) {
        currentPaymentCoop.items.forEach(item => {
            const activity = (window.availableActivities || []).find(a => a.id === item.activity_id);
            const actName = activity ? activity.name : item.activity_id;
            const lineTotal = (Number(item.quantity) || 0) * (Number(item.price) || 0);
            itemsHTML += `
                <div class="flex justify-between items-start py-1.5 border-b border-slate-100 last:border-0 text-xs sm:text-sm">
                    <div>
                        <span class="font-semibold text-slate-800">${escapeHtml(actName)}</span>
                        ${item.option ? `<span class="text-[11px] text-slate-500 bg-slate-100 px-1.5 py-0.5 rounded ml-1 uppercase font-mono">${escapeHtml(item.option)}</span>` : ''}
                        <p class="text-[11px] text-slate-400 tabular-nums">${item.quantity} × ${Number(item.price).toLocaleString()} บาท</p>
                    </div>
                    <div class="font-bold text-slate-800 tabular-nums">${lineTotal.toLocaleString()}</div>
                </div>
            `;
        });
    }

    const sponsorAmount = Number(currentPaymentCoop.sponsor_amount) || 0;
    const flowerCount = getBookingFlowerCount(currentPaymentCoop);
    const flowerReceiptVal = currentPaymentCoop.flower_receipt || '-';
    const showFlowerReceiptRow = flowerCount > 0 || flowerReceiptVal === 'รับใบเสร็จ' || flowerReceiptVal === 'ไม่รับใบเสร็จ';
    const statusClass = getStatusBadgeClass(currentPaymentCoop.payment_status);

    const partialSummaryHTML = (paidAmt > 0 && currentPaymentCoop.payment_status !== 'ชำระแล้ว') ? `
        <div class="bg-rose-50/80 border border-rose-200 rounded-xl p-3 space-y-1 text-xs">
            <div class="flex justify-between"><span class="text-slate-600">โอนมาแล้ว</span><span class="font-bold text-emerald-700 tabular-nums">${paidAmt.toLocaleString()} บาท</span></div>
            <div class="flex justify-between"><span class="font-semibold text-rose-700">ยอดคงค้างชำระ</span><span class="font-bold text-rose-700 tabular-nums">${remainingAmt.toLocaleString()} บาท</span></div>
            ${paymentNote ? `<p class="pt-1 border-t border-rose-200/70 text-rose-800">หมายเหตุ: ${escapeHtml(paymentNote)}</p>` : ''}
        </div>` : (paymentNote ? `
        <div class="bg-amber-50 border border-amber-200 rounded-xl px-3 py-2 text-xs text-amber-900">
            หมายเหตุจากเจ้าหน้าที่: ${escapeHtml(paymentNote)}
        </div>` : '');

    const detailsHTML = `
        <div class="space-y-3">
            <div class="flex items-center justify-between gap-2">
                <span class="text-xs bg-white border border-slate-200 text-slate-600 px-2 py-0.5 rounded font-mono">${escapeHtml(bId)}</span>
                <span class="status-badge ${statusClass}">${escapeHtml(currentPaymentCoop.payment_status)}</span>
            </div>

            <div>
                <p class="text-[11px] text-slate-400">ชื่อสหกรณ์ / สังกัด</p>
                <p class="text-base font-bold text-slate-900">${escapeHtml(currentPaymentCoop.coop_name)}</p>
                <p class="text-xs text-slate-600 mt-0.5">ทีม: <strong>${getColorBadgeHtml(currentPaymentCoop.coop_color)}</strong></p>
            </div>

            <div class="bg-white rounded-xl p-3 border border-slate-200 space-y-1">
                ${itemsHTML || '<p class="text-center py-2 text-slate-400 text-xs">ไม่มีรายการ</p>'}
                ${sponsorAmount > 0 ? `
                <div class="flex justify-between items-center pt-2 border-t border-slate-100 text-xs">
                    <span class="font-semibold text-emerald-700">เงินสนับสนุนกิจกรรม</span>
                    <span class="font-bold text-emerald-700 tabular-nums">+ ${sponsorAmount.toLocaleString()}</span>
                </div>` : ''}
                ${showFlowerReceiptRow ? `
                <div class="flex justify-between items-center gap-2 pt-2 border-t border-slate-100 text-xs">
                    <span class="font-medium text-slate-600">ใบเสร็จค่าพานพุ่ม (ร้านดอกไม้)</span>
                    <div class="flex items-center gap-1.5 flex-wrap justify-end">
                        ${flowerReceiptVal === 'รับใบเสร็จ'
                            ? `<span class="px-2 py-0.5 rounded-full bg-indigo-50 text-indigo-700 border border-indigo-200 font-semibold">รับใบเสร็จ</span>`
                            : flowerReceiptVal === 'ไม่รับใบเสร็จ'
                                ? `<span class="px-2 py-0.5 rounded-full bg-slate-100 text-slate-600 border border-slate-200 font-semibold">ไม่รับใบเสร็จ</span>`
                                : `<span class="text-slate-400 font-medium">ยังไม่ระบุ</span>`}
                        ${flowerReceiptVal === 'รับใบเสร็จ' && currentPaymentCoop.flower_receipt_status === 'มอบแล้ว'
                            ? `<span class="px-2 py-0.5 rounded-full bg-emerald-50 text-emerald-700 border border-emerald-200 font-semibold">มอบแล้ว</span>`
                            : ''}
                    </div>
                </div>` : ''}
            </div>
            ${partialSummaryHTML}
        </div>
    `;

    document.getElementById('modalPaymentDetails').innerHTML = detailsHTML;
    document.getElementById('modalTotalPayment').textContent = totalAmt.toLocaleString();
    document.getElementById('paymentDetailModal')?.classList.remove('hidden');

    if (isAdmin) {
        document.getElementById('uploadSection')?.classList.add('hidden');
        document.getElementById('adminStatusSection')?.classList.remove('hidden');
        document.getElementById('adminSlipSection')?.classList.remove('hidden');

        const countBadge = document.getElementById('adminSlipCountBadge');
        if (countBadge) {
            countBadge.textContent = `${proofs.length} รูป`;
            countBadge.classList.toggle('hidden', proofs.length === 0);
        }

        const slipDisplay = document.getElementById('slipDisplay');
        if (proofs.length > 0) {
            const grid = document.createElement('div');
            grid.className = 'grid grid-cols-3 sm:grid-cols-4 gap-2';
            proofs.forEach((url, idx) => {
                const card = document.createElement('div');
                card.className = 'slip-thumb-card';
                const imgBtn = document.createElement('button');
                imgBtn.type = 'button';
                imgBtn.className = 'w-full h-full block cursor-pointer p-0 border-0 bg-transparent';
                imgBtn.title = `เปิดดูสลิปที่ ${idx + 1}`;
                imgBtn.innerHTML = `<img referrerpolicy="no-referrer" src="${escapeAttr(url)}" alt="สลิปที่ ${idx + 1}" loading="lazy"><span class="slip-thumb-label">สลิป #${idx + 1}</span>`;
                imgBtn.addEventListener('click', () => openGallery(currentPaymentCoop.proof_url, idx));

                const delBtn = document.createElement('button');
                delBtn.type = 'button';
                delBtn.className = 'slip-thumb-remove';
                delBtn.title = 'ลบรูปสลิปนี้';
                delBtn.textContent = '×';
                delBtn.addEventListener('click', (e) => {
                    e.stopPropagation();
                    removeSlipConfirm(url, idx + 1);
                });

                card.appendChild(imgBtn);
                card.appendChild(delBtn);
                grid.appendChild(card);
            });
            slipDisplay.innerHTML = '';
            slipDisplay.appendChild(grid);
        } else {
            slipDisplay.innerHTML = `<div class="p-3 bg-white rounded-lg border border-slate-200 text-center text-slate-400 text-xs">ยังไม่มีการแนบหลักฐาน</div>`;
        }

        const paidInput = document.getElementById('adminPaidAmount');
        const noteInput = document.getElementById('adminPaymentNote');
        if (paidInput) paidInput.value = paidAmt > 0 ? String(paidAmt) : '';
        if (noteInput) noteInput.value = paymentNote;
        updateStatusButtons(pendingPaymentStatus);
        togglePartialFieldsVisibility(pendingPaymentStatus);
    } else {
        document.getElementById('uploadSection')?.classList.remove('hidden');
        document.getElementById('adminStatusSection')?.classList.add('hidden');
        document.getElementById('adminSlipSection')?.classList.add('hidden');

        // Partial Payment Alert Banner for User
        const partialAlert = document.getElementById('partialPaymentAlert');
        if (partialAlert) {
            if (isPartial) {
                partialAlert.classList.remove('hidden');
                partialAlert.innerHTML = `
                    <p class="font-bold text-rose-800">เจ้าหน้าที่ตรวจสอบพบว่ายอดโอนยังไม่ครบ</p>
                    <p class="text-rose-700 tabular-nums">โอนแล้ว <strong>${paidAmt.toLocaleString()} บาท</strong> · กรุณาโอนเพิ่มเติมอีก <strong>${remainingAmt.toLocaleString()} บาท</strong> แล้วแนบสลิปส่วนต่างด้านล่าง</p>
                    ${paymentNote ? `<p class="text-rose-800 bg-white/70 border border-rose-200 rounded-lg px-2.5 py-1.5">หมายเหตุ: ${escapeHtml(paymentNote)}</p>` : ''}
                `;
            } else {
                partialAlert.classList.add('hidden');
                partialAlert.innerHTML = '';
            }
        }

        // Existing Uploaded Slips Section for User (prevents duplicate confusion)
        const existingSection = document.getElementById('userExistingSlipsSection');
        if (existingSection) {
            if (proofs.length > 0) {
                existingSection.classList.remove('hidden');
                const statusText = currentPaymentCoop.payment_status === 'รอตรวจสอบ'
                    ? 'อยู่ระหว่างรอเจ้าหน้าที่ตรวจสอบ'
                    : currentPaymentCoop.payment_status === 'โอนไม่ครบ'
                        ? 'สามารถแนบสลิปส่วนต่างเพิ่มได้ด้านล่าง'
                        : '';
                existingSection.innerHTML = `
                    <div class="flex items-center justify-between gap-2 text-xs">
                        <span class="font-semibold text-slate-800">หลักฐานที่แนบแล้ว (${proofs.length} รูป)</span>
                        <span class="text-[11px] text-sky-700 font-medium">${escapeHtml(statusText)}</span>
                    </div>
                `;
                const grid = document.createElement('div');
                grid.className = 'grid grid-cols-3 sm:grid-cols-4 gap-2';
                proofs.forEach((url, idx) => {
                    const card = document.createElement('button');
                    card.type = 'button';
                    card.className = 'slip-thumb-card p-0 cursor-pointer';
                    card.innerHTML = `<img referrerpolicy="no-referrer" src="${escapeAttr(url)}" alt="สลิปที่ ${idx + 1}" loading="lazy"><span class="slip-thumb-label">สลิป #${idx + 1}</span>`;
                    card.addEventListener('click', () => openGallery(currentPaymentCoop.proof_url, idx));
                    grid.appendChild(card);
                });
                existingSection.appendChild(grid);
            } else {
                existingSection.classList.add('hidden');
                existingSection.innerHTML = '';
            }
        }

        const uploadBtn = document.getElementById('uploadBtn');
        if (uploadBtn && !uploadBtn.disabled) {
            if (isPartial) uploadBtn.textContent = 'อัปโหลดสลิปโอนส่วนต่างเพิ่มเติม';
            else if (proofs.length > 0) uploadBtn.textContent = 'อัปโหลดหลักฐานเพิ่มเติม';
            else uploadBtn.textContent = 'อัปโหลดหลักฐานการโอน';
        }

        const editBtn = document.getElementById('editBookingBtn');
        const cancelBtn = document.getElementById('cancelBookingBtn');
        const canModify = ['รอชำระ', 'รอตรวจสอบ'].includes(currentPaymentCoop.payment_status) && proofs.length === 0;

        if (canModify) {
            editBtn?.classList.toggle('hidden', !isBookingCurrentlyOpen());
            cancelBtn?.classList.remove('hidden');
        } else {
            editBtn?.classList.add('hidden');
            cancelBtn?.classList.add('hidden');
        }
    }
}

// ===== Image Gallery =====
function openGallery(urlStr, startIndex = 0) {
    if (!urlStr) return;
    currentProofUrls = parseProofUrls(urlStr);
    if (currentProofUrls.length === 0) return;
    currentUrlIndex = Math.max(0, Math.min(startIndex, currentProofUrls.length - 1));
    updateGalleryImage();
    document.getElementById('imageGalleryModal')?.classList.remove('hidden');
}

function closeGallery() {
    document.getElementById('imageGalleryModal')?.classList.add('hidden');
}

function updateGalleryImage() {
    const imgEl = document.getElementById('galleryImage');
    const errorBox = document.getElementById('galleryErrorFallback');
    const driveLink = document.getElementById('galleryDriveLink');
    const fallbackDriveLink = document.getElementById('galleryFallbackDriveLink');
    const currentUrl = currentProofUrls[currentUrlIndex] || '';
    const viewUrl = getDriveViewUrl(currentUrl);

    if (errorBox) errorBox.classList.add('hidden');
    if (imgEl) {
        imgEl.classList.remove('hidden');
        imgEl.onload = () => {
            errorBox?.classList.add('hidden');
            imgEl.classList.remove('hidden');
        };
        imgEl.onerror = () => {
            imgEl.classList.add('hidden');
            errorBox?.classList.remove('hidden');
        };
        imgEl.src = currentUrl;
    }

    if (driveLink) {
        if (viewUrl) {
            driveLink.href = viewUrl;
            driveLink.classList.remove('hidden');
        } else {
            driveLink.classList.add('hidden');
        }
    }
    if (fallbackDriveLink && viewUrl) {
        fallbackDriveLink.href = viewUrl;
    }

    document.getElementById('currentImageIndex').textContent = currentUrlIndex + 1;
    document.getElementById('totalImages').textContent = currentProofUrls.length;
    const prevBtn = document.getElementById('prevBtn');
    const nextBtn = document.getElementById('nextBtn');
    const swipeHint = document.getElementById('gallerySwipeHint');
    const multi = currentProofUrls.length > 1;
    prevBtn?.classList.toggle('hidden', !multi);
    nextBtn?.classList.toggle('hidden', !multi);
    if (swipeHint) {
        swipeHint.classList.toggle('hidden', !multi);
    }
}

function nextImage() {
    if (currentProofUrls.length <= 1) return;
    currentUrlIndex = (currentUrlIndex + 1) % currentProofUrls.length;
    updateGalleryImage();
}

function prevImage() {
    if (currentProofUrls.length <= 1) return;
    currentUrlIndex = (currentUrlIndex - 1 + currentProofUrls.length) % currentProofUrls.length;
    updateGalleryImage();
}

// ===== Multi-Slip Preview, Queue, Compression, Upload & Remove =====
function getSlipQueue(mode) {
    return mode === 'admin' ? pendingAdminSlipFiles : pendingUserSlipFiles;
}

function setSlipQueue(mode, list) {
    if (mode === 'admin') pendingAdminSlipFiles = list;
    else pendingUserSlipFiles = list;
}

function previewSelectedSlips(input, containerId, mode = 'user') {
    const files = Array.from(input?.files || []);
    if (files.length === 0) return;

    const existingCount = currentPaymentCoop ? parseProofUrls(currentPaymentCoop.proof_url).length : 0;
    const queue = getSlipQueue(mode);
    const maxAllowed = Math.max(0, Math.min(5 - queue.length, 10 - existingCount - queue.length));

    if (maxAllowed <= 0) {
        showToast(existingCount + queue.length >= 10 ? 'แนบหลักฐานได้สูงสุด 10 รูปต่อรายการจอง' : 'เลือกได้สูงสุดครั้งละ 5 รูป', 'error');
        if (input) input.value = '';
        return;
    }

    let skippedInvalid = 0;
    let added = 0;
    for (const file of files) {
        if (added >= maxAllowed) break;
        if (!isValidImageFile(file)) {
            skippedInvalid++;
            continue;
        }
        queue.push(file);
        added++;
    }

    if (skippedInvalid > 0) {
        showToast(`ข้ามไฟล์ที่ไม่ใช่รูปภาพ ${skippedInvalid} ไฟล์`, 'error');
    }
    if (files.length - skippedInvalid > maxAllowed) {
        showToast(`เลือกได้เพิ่มอีกสูงสุด ${maxAllowed} รูป`, 'info');
    }

    // Reset input so user can pick additional photos sequentially on mobile
    if (input) input.value = '';
    renderSlipQueue(containerId, mode);
}

function removeQueuedSlip(mode, index) {
    const queue = getSlipQueue(mode);
    queue.splice(index, 1);
    const containerId = mode === 'admin' ? 'adminSlipPreviewContainer' : 'slipPreviewContainer';
    renderSlipQueue(containerId, mode);
}

function renderSlipQueue(containerId, mode = 'user') {
    const container = document.getElementById(containerId);
    if (!container) return;
    const queue = getSlipQueue(mode);

    if (queue.length === 0) {
        container.innerHTML = '';
        container.classList.add('hidden');
        return;
    }

    container.classList.remove('hidden');
    container.innerHTML = `
        <div class="flex items-center justify-between text-[11px] text-slate-600 px-0.5">
            <span class="font-semibold">เตรียมอัปโหลด ${queue.length} รูป (สูงสุด 5 รูปต่อครั้ง)</span>
            <button type="button" onclick="setSlipQueue('${mode}', []); renderSlipQueue('${containerId}', '${mode}')" class="text-rose-600 hover:underline font-medium">ล้างทั้งหมด</button>
        </div>
        <div class="grid grid-cols-3 sm:grid-cols-4 gap-2" id="${containerId}_grid"></div>
    `;

    const grid = container.querySelector(`#${containerId}_grid`);
    queue.forEach((file, idx) => {
        const card = document.createElement('div');
        card.className = 'slip-thumb-card';
        const img = document.createElement('img');
        img.alt = file.name || `รูปที่ ${idx + 1}`;
        const label = document.createElement('span');
        label.className = 'slip-thumb-label';
        label.textContent = `${Math.max(1, Math.round(file.size / 1024))} KB`;
        const delBtn = document.createElement('button');
        delBtn.type = 'button';
        delBtn.className = 'slip-thumb-remove';
        delBtn.textContent = '×';
        delBtn.title = 'นำรูปนี้ออก';
        delBtn.addEventListener('click', () => removeQueuedSlip(mode, idx));

        card.appendChild(img);
        card.appendChild(label);
        card.appendChild(delBtn);
        grid.appendChild(card);

        const reader = new FileReader();
        reader.onload = (e) => { img.src = e.target.result; };
        reader.readAsDataURL(file);
    });
}

function compressImageFile(file, maxSize = 1400, quality = 0.82) {
    return new Promise((resolve, reject) => {
        const reader = new FileReader();
        reader.onerror = () => reject(new Error('ไม่สามารถอ่านไฟล์รูปภาพได้'));
        reader.onload = (e) => {
            const img = new Image();
            img.onerror = () => reject(new Error('ไฟล์รูปภาพไม่สมบูรณ์'));
            img.onload = () => {
                let { width, height } = img;
                if (width > maxSize || height > maxSize) {
                    if (width > height) {
                        height = Math.round((height * maxSize) / width);
                        width = maxSize;
                    } else {
                        width = Math.round((width * maxSize) / height);
                        height = maxSize;
                    }
                }
                const canvas = document.createElement('canvas');
                canvas.width = width;
                canvas.height = height;
                const ctx = canvas.getContext('2d');
                if (!ctx) {
                    const base64Fallback = String(e.target.result).split(',')[1];
                    resolve({ base64Data: base64Fallback, mimeType: file.type || 'image/jpeg' });
                    return;
                }
                ctx.fillStyle = '#FFFFFF';
                ctx.fillRect(0, 0, width, height);
                ctx.drawImage(img, 0, 0, width, height);
                const dataUrl = canvas.toDataURL('image/jpeg', quality);
                resolve({ base64Data: dataUrl.split(',')[1], mimeType: 'image/jpeg' });
            };
            img.src = e.target.result;
        };
        reader.readAsDataURL(file);
    });
}

async function uploadSlip(inputId = 'slipInput', btnId = 'uploadBtn') {
    if (!currentPaymentCoop) return;
    const mode = inputId === 'adminSlipInput' ? 'admin' : 'user';
    const previewContainerId = mode === 'admin' ? 'adminSlipPreviewContainer' : 'slipPreviewContainer';
    const fileInput = document.getElementById(inputId);

    let filesToUpload = [...getSlipQueue(mode)];
    if (filesToUpload.length === 0 && fileInput?.files?.length) {
        filesToUpload = Array.from(fileInput.files).filter(isValidImageFile);
    }

    if (filesToUpload.length === 0) {
        showToast('กรุณาเลือกไฟล์รูปภาพอย่างน้อย 1 รูป', 'error');
        return;
    }

    const uploadBtn = document.getElementById(btnId);
    const originalText = uploadBtn.innerHTML;
    uploadBtn.disabled = true;
    uploadBtn.innerHTML = `<div class="inline-flex items-center justify-center gap-2"><div class="spinner"></div><span>กำลังอัปโหลด ${filesToUpload.length} รูป...</span></div>`;

    try {
        const compressedFiles = [];
        for (let i = 0; i < filesToUpload.length; i++) {
            const compressed = await compressImageFile(filesToUpload[i]);
            compressedFiles.push(compressed);
        }

        const targetId = cleanId(currentPaymentCoop.id);
        const verifiedPin = sessionVerifiedBookings.get(targetId) || '';
        const result = await ApiClient.uploadSlip(currentPaymentCoop, compressedFiles, verifiedPin);

        if (handleAdminAuthError(result)) return;

        if (result && result.isOk) {
            showToast(`อัปโหลดหลักฐานสำเร็จ (${compressedFiles.length} รูป)`, 'success');
            if (fileInput) fileInput.value = '';
            setSlipQueue(mode, []);
            renderSlipQueue(previewContainerId, mode);

            const idx = allBookings.findIndex(b => cleanId(b.id) === targetId);
            if (idx >= 0) {
                if (Array.isArray(result.all_proof_urls)) {
                    allBookings[idx].proof_url = result.all_proof_urls.join(',');
                } else {
                    const existing = parseProofUrls(allBookings[idx].proof_url);
                    const addedUrls = Array.isArray(result.urls) ? result.urls : (result.url ? [result.url] : []);
                    allBookings[idx].proof_url = existing.concat(addedUrls).join(',');
                }
                if (result.payment_status) {
                    allBookings[idx].payment_status = result.payment_status;
                } else if (allBookings[idx].payment_status !== 'ชำระแล้ว') {
                    allBookings[idx].payment_status = 'รอตรวจสอบ';
                }
                currentPaymentCoop = allBookings[idx];
                pendingPaymentStatus = currentPaymentCoop.payment_status;
            }

            if (mode === 'admin') {
                renderPaymentInfo();
                updateAllTables();
            } else {
                closePaymentModal();
                updateAllTables();
            }
            refreshData({ silent: true });
        } else {
            showToast('เกิดข้อผิดพลาด: ' + ((result && result.error) || 'อัปโหลดไม่สำเร็จ'), 'error');
        }
    } catch (error) {
        showToast('อัปโหลดไม่สำเร็จ: ' + error.message, 'error');
    } finally {
        uploadBtn.disabled = false;
        uploadBtn.innerHTML = originalText;
    }
}

async function removeSlipConfirm(url, indexLabel) {
    if (!isAdmin || !currentPaymentCoop) return;
    if (!confirm(`ต้องการลบรูปสลิป #${indexLabel} ออกจากรายการนี้หรือไม่?\n(ไฟล์ใน Google Drive จะถูกย้ายไปที่ถังขยะ)`)) return;

    const targetId = cleanId(currentPaymentCoop.id);
    showLoading(true);
    try {
        const result = await ApiClient.removeSlip(targetId, url);
        if (handleAdminAuthError(result)) return;

        if (result && result.isOk) {
            showToast('ลบรูปสลิปเรียบร้อยแล้ว', 'success');
            const idx = allBookings.findIndex(b => cleanId(b.id) === targetId);
            if (idx >= 0) {
                allBookings[idx].proof_url = result.proof_url || '';
                if (result.payment_status) {
                    allBookings[idx].payment_status = result.payment_status;
                }
                currentPaymentCoop = allBookings[idx];
                pendingPaymentStatus = currentPaymentCoop.payment_status;
            }
            renderPaymentInfo();
            updateAllTables();
            refreshData({ silent: true });
        } else {
            showToast('เกิดข้อผิดพลาด: ' + ((result && result.error) || 'ลบไม่สำเร็จ'), 'error');
        }
    } catch (error) {
        showToast('เกิดข้อผิดพลาด: ' + error.message, 'error');
    } finally {
        showLoading(false);
    }
}

// ===== Admin Payment Status & Partial Payment =====
function togglePartialFieldsVisibility(status) {
    const partialBox = document.getElementById('partialPaymentFields');
    if (!partialBox) return;
    const isPartial = status === 'โอนไม่ครบ';
    partialBox.classList.toggle('hidden', !isPartial);
    if (isPartial) updatePartialRemainingPreview();
}

function updatePartialRemainingPreview() {
    const previewEl = document.getElementById('adminRemainingPreview');
    if (!previewEl || !currentPaymentCoop) return;
    const total = Number(currentPaymentCoop.total_amount) || 0;
    const paid = Math.max(0, Math.round(Number(document.getElementById('adminPaidAmount')?.value) || 0));
    const remaining = Math.max(0, total - paid);
    previewEl.textContent = `${remaining.toLocaleString()} บาท`;
}

function updateStatusButtons(status) {
    document.querySelectorAll('.payment-status-btn').forEach(btn => {
        btn.classList.remove(
            'bg-emerald-50', 'border-emerald-500', 'text-emerald-700',
            'bg-amber-50', 'border-amber-500', 'text-amber-700',
            'bg-sky-50', 'border-sky-500', 'text-sky-700',
            'bg-rose-50', 'border-rose-500', 'text-rose-700'
        );
        btn.classList.add('border-slate-200', 'text-slate-700', 'bg-white');
    });

    const selectedBtn = document.querySelector(`.payment-status-btn[data-status="${CSS.escape(status)}"]`);
    if (selectedBtn) {
        selectedBtn.classList.remove('border-slate-200', 'text-slate-700', 'bg-white');
        if (status === 'ชำระแล้ว') selectedBtn.classList.add('bg-emerald-50', 'border-emerald-500', 'text-emerald-700');
        else if (status === 'รอตรวจสอบ') selectedBtn.classList.add('bg-sky-50', 'border-sky-500', 'text-sky-700');
        else if (status === 'โอนไม่ครบ') selectedBtn.classList.add('bg-rose-50', 'border-rose-500', 'text-rose-700');
        else selectedBtn.classList.add('bg-amber-50', 'border-amber-500', 'text-amber-700');
    }
}

function updatePaymentStatus(status) {
    if (!currentPaymentCoop) return;
    pendingPaymentStatus = status;
    updateStatusButtons(status);
    togglePartialFieldsVisibility(status);
}

async function savePaymentStatus() {
    if (!currentPaymentCoop || !isAdmin) return;
    const nextStatus = pendingPaymentStatus || currentPaymentCoop.payment_status;
    const totalAmt = Number(currentPaymentCoop.total_amount) || 0;
    const proofs = parseProofUrls(currentPaymentCoop.proof_url);

    if (nextStatus === 'ชำระแล้ว' && proofs.length === 0) {
        showMessageModal(
            'ไม่สามารถบันทึกสถานะได้',
            'ไม่สามารถเปลี่ยนสถานะเป็น "ชำระแล้ว" ได้<br>เนื่องจากยังไม่ได้แนบหลักฐานการโอนเงิน (สลิป)',
            'error'
        );
        return;
    }

    let paidAmount = 0;
    let paymentNote = (document.getElementById('adminPaymentNote')?.value || '').trim();

    if (nextStatus === 'โอนไม่ครบ') {
        paidAmount = Math.max(0, Math.round(Number(document.getElementById('adminPaidAmount')?.value) || 0));
        if (paidAmount <= 0 || (totalAmt > 0 && paidAmount >= totalAmt)) {
            showToast('กรุณาระบุยอดที่โอนมาแล้วให้ถูกต้อง (มากกว่า 0 และน้อยกว่ายอดรวม)', 'error');
            document.getElementById('adminPaidAmount')?.focus();
            return;
        }
    } else if (nextStatus === 'ชำระแล้ว') {
        paidAmount = totalAmt;
    }

    const btn = document.getElementById('savePaymentBtn');
    const originalText = btn.innerHTML;
    btn.disabled = true;
    btn.innerHTML = '<div class="spinner mx-auto"></div>';

    const payload = {
        id: cleanId(currentPaymentCoop.id),
        payment_status: nextStatus,
        paid_amount: paidAmount,
        payment_note: paymentNote,
        status_only: true
    };

    try {
        const result = await ApiClient.updateBooking(payload);
        if (handleAdminAuthError(result)) return;

        if (result && result.isOk) {
            const targetId = cleanId(currentPaymentCoop.id);
            const idx = allBookings.findIndex(b => cleanId(b.id) === targetId);
            if (idx >= 0) {
                allBookings[idx].payment_status = result.payment_status || nextStatus;
                allBookings[idx].paid_amount = result.paid_amount !== undefined ? Number(result.paid_amount) : paidAmount;
                allBookings[idx].payment_note = result.payment_note !== undefined ? result.payment_note : paymentNote;
            }
            showToast('บันทึกสถานะสำเร็จ', 'success');
            closePaymentModal();
            updateAllTables();
            refreshData({ silent: true });
        } else {
            showToast('เกิดข้อผิดพลาด: ' + ((result && result.error) || 'บันทึกไม่สำเร็จ'), 'error');
        }
    } catch (error) {
        showToast('เกิดข้อผิดพลาด: ' + error.message, 'error');
    } finally {
        btn.disabled = false;
        btn.innerHTML = originalText;
    }
}

// ===== Status Tab =====
function searchStatusTable(query) {
    statusSearchQuery = (query || '').toLowerCase();
    statusCurrentPage = 1;
    updatePublicStatusTable();
}

function setStatusFilter(filter) {
    statusFilterValue = filter;
    statusCurrentPage = 1;
    document.querySelectorAll('[data-status-filter]').forEach(btn => {
        btn.classList.toggle('active', btn.dataset.statusFilter === filter);
    });
    updatePublicStatusTable();
}

function changeStatusPage(direction) {
    statusCurrentPage += direction;
    updatePublicStatusTable();
}

function updatePublicStatusTable() {
    const tbody = document.getElementById('publicStatusTableBody');
    const cardList = document.getElementById('publicStatusCardList');
    if (!tbody && !cardList) return;
    if (tbody) tbody.innerHTML = '';
    if (cardList) cardList.innerHTML = '';

    const statusOrder = { 'โอนไม่ครบ': 1, 'รอชำระ': 2, 'รอตรวจสอบ': 3, 'ชำระแล้ว': 4 };
    let filtered = allBookings;

    if (statusFilterValue !== 'all') {
        filtered = filtered.filter(b => b.payment_status === statusFilterValue);
    }
    if (statusSearchQuery) {
        filtered = filtered.filter(b => matchSearchQuery(b, statusSearchQuery));
    }

    const sorted = [...filtered].sort((a, b) => {
        const sA = statusOrder[a.payment_status] || 999;
        const sB = statusOrder[b.payment_status] || 999;
        if (sA !== sB) return sA - sB;
        return String(a.coop_name || '').localeCompare(String(b.coop_name || ''));
    });

    const totalPages = Math.ceil(sorted.length / CONFIG.ITEMS_PER_PAGE);
    if (statusCurrentPage > totalPages) statusCurrentPage = totalPages || 1;
    if (statusCurrentPage < 1) statusCurrentPage = 1;

    const paginated = sorted.slice(
        (statusCurrentPage - 1) * CONFIG.ITEMS_PER_PAGE,
        statusCurrentPage * CONFIG.ITEMS_PER_PAGE
    );

    document.getElementById('statusPageInfo').textContent = `หน้า ${statusCurrentPage} จาก ${totalPages || 1}`;
    document.getElementById('statusPrevBtn').disabled = statusCurrentPage === 1;
    document.getElementById('statusNextBtn').disabled = statusCurrentPage >= totalPages;

    const paginationDiv = document.getElementById('statusPagination');
    paginationDiv?.classList.toggle('hidden', sorted.length <= CONFIG.ITEMS_PER_PAGE);

    if (paginated.length === 0) {
        if (tbody) {
            tbody.innerHTML = `<tr><td colspan="4" class="text-center py-10 text-slate-400 text-xs">ไม่พบข้อมูลการจอง</td></tr>`;
        }
        if (cardList) {
            cardList.innerHTML = `<div class="text-center py-10 text-slate-400 text-xs border border-slate-200 rounded-xl bg-white">ไม่พบข้อมูลการจอง</div>`;
        }
        return;
    }

    paginated.forEach(booking => {
        const bId = cleanId(booking.id);
        const statusClass = getStatusBadgeClass(booking.payment_status);

        if (tbody) {
            const row = document.createElement('tr');
            row.className = 'hover:bg-slate-50/80 transition-colors';
            row.innerHTML = `
                <td class="p-3 text-slate-500 font-mono text-xs whitespace-nowrap">${escapeHtml(bId)}</td>
                <td class="p-3 text-slate-900 font-semibold text-xs sm:text-sm">${escapeHtml(booking.coop_name)}</td>
                <td class="p-3 text-center text-xs whitespace-nowrap">${getColorBadgeHtml(booking.coop_color)}</td>
                <td class="p-3 text-center"><span class="status-badge ${statusClass}">${escapeHtml(booking.payment_status)}</span></td>
            `;
            tbody.appendChild(row);
        }

        if (cardList) {
            const card = document.createElement('div');
            card.className = 'border border-slate-200 rounded-xl bg-white p-3.5 space-y-2';
            card.innerHTML = `
                <div class="flex items-start justify-between gap-2">
                    <div class="min-w-0">
                        <p class="font-semibold text-sm text-slate-900 leading-snug break-words">${escapeHtml(booking.coop_name)}</p>
                        <p class="font-mono text-[11px] text-slate-500 mt-0.5">${escapeHtml(bId)}</p>
                    </div>
                    <span class="status-badge ${statusClass} shrink-0">${escapeHtml(booking.payment_status)}</span>
                </div>
                <div class="flex items-center justify-between text-xs text-slate-600 pt-1.5 border-t border-slate-100">
                    <span>สีทีม: <strong class="text-slate-800">${getColorBadgeHtml(booking.coop_color)}</strong></span>
                </div>
            `;
            cardList.appendChild(card);
        }
    });
}

// ===== Summary Tab (Admin) =====
function searchSummaryTable(query) {
    summarySearchQuery = (query || '').toLowerCase();
    summaryCurrentPage = 1;
    updateSummaryTab();
}

function setSummaryPaymentFilter(val) {
    summaryPaymentFilter = val || 'all';
    summaryCurrentPage = 1;
    updateSummaryTab();
}

function setSummaryReceiptFilter(val) {
    summaryReceiptFilter = val || 'all';
    summaryCurrentPage = 1;
    updateSummaryTab();
}

function changeSummaryPage(direction) {
    summaryCurrentPage += direction;
    updateSummaryTab();
}

function normalizeCoopName(name) {
    if (!name) return '';
    return name.toLowerCase().replace(/\s+/g, '').replace(/[,.\-_()]/g, '').trim();
}

function parseBookingDate(id) {
    if (!id) return null;
    const idStr = cleanId(id);
    if (idStr.length < 8) return null;

    try {
        const day = parseInt(idStr.substring(0, 2), 10);
        const month = parseInt(idStr.substring(2, 4), 10) - 1;
        const yearBE = parseInt(idStr.substring(4, 8), 10);
        const yearAD = yearBE - 543;
        let hour = 0, minute = 0;
        if (idStr.length >= 12) {
            hour = parseInt(idStr.substring(8, 10), 10);
            minute = parseInt(idStr.substring(10, 12), 10);
        }
        return new Date(yearAD, month, day, hour, minute);
    } catch (e) {
        return null;
    }
}

function getDateFilteredBookings() {
    const startDateInput = document.getElementById('summaryStartDate');
    const endDateInput = document.getElementById('summaryEndDate');
    const clearBtn = document.getElementById('clearDateFilterBtn');

    let startDate = null;
    let endDate = null;

    if (startDateInput?.value) {
        const p = startDateInput.value.split('-');
        startDate = new Date(Number(p[0]), Number(p[1]) - 1, Number(p[2]), 0, 0, 0);
    }
    if (endDateInput?.value) {
        const p = endDateInput.value.split('-');
        endDate = new Date(Number(p[0]), Number(p[1]) - 1, Number(p[2]), 23, 59, 59);
    }

    clearBtn?.classList.toggle('hidden', !startDate && !endDate);

    if (!startDate && !endDate) return allBookings;

    return allBookings.filter(b => {
        let bDate = null;
        if (b.created_at) {
            const parsedTs = new Date(b.created_at);
            if (!isNaN(parsedTs.getTime())) bDate = parsedTs;
        }
        if (!bDate) bDate = parseBookingDate(b.id);
        if (!bDate) return false;
        if (startDate && bDate < startDate) return false;
        if (endDate && bDate > endDate) return false;
        return true;
    });
}

function clearSummaryDateFilter() {
    const s = document.getElementById('summaryStartDate');
    const e = document.getElementById('summaryEndDate');
    if (s) s.value = '';
    if (e) e.value = '';
    summaryCurrentPage = 1;
    updateSummaryTab();
}

function updateSummaryTab() {
    const activities = window.availableActivities || [];
    window.summaryData = {
        all: { coops: new Set(), activities: {}, revenue: 0, sponsor: 0 },
        paid: { coops: new Set(), activities: {}, revenue: 0, sponsor: 0 },
        pending: { coops: new Set(), activities: {}, revenue: 0, sponsor: 0 }
    };

    const initActivityStats = (obj) => {
        activities.forEach(act => {
            obj.activities[act.id] = { total: 0, options: {} };
            (act.options || []).forEach(opt => { obj.activities[act.id].options[opt] = 0; });
        });
    };
    initActivityStats(window.summaryData.all);
    initActivityStats(window.summaryData.paid);
    initActivityStats(window.summaryData.pending);

    const dateFiltered = getDateFilteredBookings();

    dateFiltered.forEach(booking => {
        const normalizedName = normalizeCoopName(booking.coop_name);
        const group = booking.payment_status === 'ชำระแล้ว' ? window.summaryData.paid : window.summaryData.pending;

        [window.summaryData.all, group].forEach(stats => {
            if (normalizedName) stats.coops.add(normalizedName);
            stats.revenue += Number(booking.total_amount) || 0;
            stats.sponsor += Number(booking.sponsor_amount) || 0;

            if (Array.isArray(booking.items)) {
                booking.items.forEach(item => {
                    const actStats = stats.activities[item.activity_id];
                    if (actStats) {
                        actStats.total += Number(item.quantity) || 0;
                        if (item.option && Object.prototype.hasOwnProperty.call(actStats.options, item.option)) {
                            actStats.options[item.option] += Number(item.quantity) || 0;
                        }
                    }
                });
            }
        });
    });

    updateSummaryCards();
    updateShirtSummary();
    updateFlowerReceiptSummary();

    ['bookingIdHeader', 'distributionHeader', 'pdfExportHeader', 'flowerReceiptHeader'].forEach(elId => {
        document.getElementById(elId)?.classList.toggle('hidden', !isAdmin);
    });

    const tbody = document.getElementById('summaryTableBody');
    const mobileList = document.getElementById('summaryMobileList');
    if (!tbody && !mobileList) return;
    if (tbody) tbody.innerHTML = '';
    if (mobileList) mobileList.innerHTML = '';

    let filtered = dateFiltered;
    if (summaryPaymentFilter !== 'all') {
        filtered = filtered.filter(b => b.payment_status === summaryPaymentFilter);
    }
    if (summaryReceiptFilter === 'requested') {
        filtered = filtered.filter(b => b.flower_receipt === 'รับใบเสร็จ');
    } else if (summaryReceiptFilter === 'pending_delivery') {
        filtered = filtered.filter(b => b.flower_receipt === 'รับใบเสร็จ' && b.flower_receipt_status !== 'มอบแล้ว');
    } else if (summaryReceiptFilter === 'delivered') {
        filtered = filtered.filter(b => b.flower_receipt === 'รับใบเสร็จ' && b.flower_receipt_status === 'มอบแล้ว');
    } else if (summaryReceiptFilter === 'declined') {
        filtered = filtered.filter(b => b.flower_receipt === 'ไม่รับใบเสร็จ');
    }

    if (summarySearchQuery) {
        filtered = filtered.filter(b => matchSearchQuery(b, summarySearchQuery));
    }

    const statusOrder = { 'โอนไม่ครบ': 1, 'รอชำระ': 2, 'รอตรวจสอบ': 3, 'ชำระแล้ว': 4 };
    filtered = [...filtered].sort((a, b) => {
        const sA = statusOrder[a.payment_status] || 999;
        const sB = statusOrder[b.payment_status] || 999;
        if (sA !== sB) return sA - sB;
        return String(a.coop_name || '').localeCompare(String(b.coop_name || ''));
    });

    const totalPages = Math.ceil(filtered.length / CONFIG.ITEMS_PER_PAGE);
    if (summaryCurrentPage > totalPages) summaryCurrentPage = totalPages || 1;
    if (summaryCurrentPage < 1) summaryCurrentPage = 1;

    const paginated = filtered.slice(
        (summaryCurrentPage - 1) * CONFIG.ITEMS_PER_PAGE,
        summaryCurrentPage * CONFIG.ITEMS_PER_PAGE
    );

    document.getElementById('summaryPageInfo').textContent = `หน้า ${summaryCurrentPage} จาก ${totalPages || 1}`;
    document.getElementById('summaryPrevBtn').disabled = summaryCurrentPage === 1;
    document.getElementById('summaryNextBtn').disabled = summaryCurrentPage >= totalPages;
    document.getElementById('summaryPagination')?.classList.toggle('hidden', filtered.length <= CONFIG.ITEMS_PER_PAGE);

    if (paginated.length === 0) {
        if (tbody) {
            tbody.innerHTML = `<tr><td colspan="13" class="text-center py-8 text-slate-400">ไม่พบข้อมูลที่ตรงตามเงื่อนไข</td></tr>`;
        }
        if (mobileList) {
            mobileList.innerHTML = `<div class="text-center py-8 text-slate-400 text-xs border border-slate-200 rounded-xl bg-white">ไม่พบข้อมูลที่ตรงตามเงื่อนไข</div>`;
        }
        return;
    }

    paginated.forEach(booking => {
        const bId = cleanId(booking.id);
        let shirtTotal = 0, flowerTotal = 0, tableTotal = 0;
        const flowerIds = getFlowerActivityIds();
        if (Array.isArray(booking.items)) {
            booking.items.forEach(it => {
                const actUpper = String(it.activity_id || '').trim().toUpperCase();
                if (actUpper === 'SHIRT') shirtTotal += Number(it.quantity) || 0;
                else if (flowerIds.has(actUpper)) flowerTotal += Number(it.quantity) || 0;
                else if (actUpper === 'TABLE') tableTotal += Number(it.quantity) || 0;
            });
        }

        const statusClass = getStatusBadgeClass(booking.payment_status);
        const isPartial = booking.payment_status === 'โอนไม่ครบ';
        const remainingAmt = getRemainingAmount(booking);
        const proofs = parseProofUrls(booking.proof_url);
        const slipCount = proofs.length;

        const isDist = booking.distribution_status === 'แจกแล้ว';
        const reqFlowerReceipt = booking.flower_receipt === 'รับใบเสร็จ';
        const declinedFlowerReceipt = booking.flower_receipt === 'ไม่รับใบเสร็จ';
        const isReceiptDelivered = booking.flower_receipt_status === 'มอบแล้ว';

        const statusBadgeBtn = isAdmin
            ? `<button type="button" onclick="selectPaymentRow('${escapeAttr(bId)}')" title="คลิกเพื่อดูสลิป / จัดการสถานะชำระเงิน" class="status-badge ${statusClass} cursor-pointer hover:opacity-80 transition-opacity">${escapeHtml(booking.payment_status)}</button>`
            : `<span class="status-badge ${statusClass}">${escapeHtml(booking.payment_status)}</span>`;

        const partialCaption = (isPartial && (Number(booking.paid_amount) || 0) > 0)
            ? `<div class="text-[10px] font-semibold text-rose-600 mt-0.5 tabular-nums whitespace-nowrap">ค้าง ${remainingAmt.toLocaleString()} ฿</div>`
            : '';

        const flowerCellBadge = flowerTotal > 0
            ? (reqFlowerReceipt
                ? `<div class="mt-0.5"><span class="inline-block text-[10px] font-semibold px-1.5 py-0.5 rounded-full bg-indigo-50 text-indigo-700 border border-indigo-100 whitespace-nowrap">ขอใบเสร็จ</span></div>`
                : declinedFlowerReceipt
                    ? `<div class="mt-0.5"><span class="text-[10px] text-slate-400 whitespace-nowrap">ไม่รับ</span></div>`
                    : '')
            : '';

        const flowerReceiptAdminCell = reqFlowerReceipt
            ? `<label class="inline-flex items-center gap-1.5 cursor-pointer whitespace-nowrap">
                    <input type="checkbox" ${isReceiptDelivered ? 'checked' : ''} onchange="toggleFlowerReceiptStatus('${escapeAttr(bId)}', this.checked)" class="w-4 h-4 text-emerald-600 rounded border-slate-300">
                    <span class="text-[11px] font-semibold ${isReceiptDelivered ? 'text-emerald-700' : 'text-amber-700'}">${isReceiptDelivered ? 'มอบแล้ว' : 'รอส่งมอบ'}</span>
                </label>`
            : declinedFlowerReceipt
                ? `<span class="text-[11px] text-slate-400">ไม่รับ</span>`
                : `<span class="text-[11px] text-slate-300">-</span>`;

        if (tbody) {
            const row = document.createElement('tr');
            row.className = 'hover:bg-slate-50/70 transition-colors';
            row.innerHTML = `
                <td class="p-3 font-medium text-slate-900 table-sticky-col">${escapeHtml(booking.coop_name)}</td>
                <td class="p-3 text-center whitespace-nowrap">${getColorBadgeHtml(booking.coop_color)}</td>
                <td class="p-3 text-center font-semibold text-indigo-700 tabular-nums">${shirtTotal}</td>
                <td class="p-3 text-center tabular-nums"><div>${flowerTotal}</div>${flowerCellBadge}</td>
                <td class="p-3 text-center tabular-nums">${tableTotal}</td>
                <td class="p-3 text-center tabular-nums ${booking.sponsor_amount > 0 ? 'text-emerald-700 font-semibold' : 'text-slate-300'}">${booking.sponsor_amount ? Number(booking.sponsor_amount).toLocaleString() : '-'}</td>
                <td class="p-3 text-center font-bold text-slate-900 tabular-nums">${Number(booking.total_amount || 0).toLocaleString()}</td>
                <td class="p-3 text-center">
                    <button type="button" onclick="showSizeDetail('${escapeAttr(bId)}')" class="bg-indigo-50 text-indigo-700 hover:bg-indigo-100 px-2.5 py-1 rounded-lg font-medium transition-colors">ดูรายการ</button>
                </td>
                <td class="p-3 text-center">${statusBadgeBtn}${partialCaption}</td>
                <td class="p-3 text-center font-mono text-[11px] text-slate-500 ${isAdmin ? '' : 'hidden'}">
                    <div>${escapeHtml(bId)}</div>
                    ${slipCount > 0 ? `<button type="button" class="slip-preview-btn text-[11px] text-indigo-700 hover:underline mt-0.5">ดูสลิป (${slipCount})</button>` : ''}
                </td>
                <td class="p-3 text-center ${isAdmin ? '' : 'hidden'}">
                    <button type="button" onclick="generateCoopPDF('${escapeAttr(bId)}')" class="bg-slate-100 hover:bg-slate-200 text-slate-700 px-2.5 py-1 rounded-lg font-semibold transition-colors">PDF</button>
                </td>
                <td class="p-3 text-center ${isAdmin ? '' : 'hidden'}">
                    ${flowerReceiptAdminCell}
                </td>
                <td class="p-3 text-center ${isAdmin ? '' : 'hidden'}">
                    <label class="inline-flex items-center gap-1.5 cursor-pointer whitespace-nowrap">
                        <input type="checkbox" ${isDist ? 'checked' : ''} onchange="toggleDistributionStatus('${escapeAttr(bId)}', this.checked)" class="w-4 h-4 text-emerald-600 rounded border-slate-300">
                        <span class="text-[11px] font-semibold ${isDist ? 'text-emerald-700' : 'text-slate-500'}">${isDist ? 'แจกแล้ว' : 'รอรับ'}</span>
                    </label>
                </td>`;

            const slipBtn = row.querySelector('.slip-preview-btn');
            if (slipBtn) {
                slipBtn.addEventListener('click', () => openGallery(booking.proof_url));
            }
            tbody.appendChild(row);
        }

        if (mobileList) {
            const card = document.createElement('div');
            card.className = 'border border-slate-200 rounded-xl bg-white p-3.5 space-y-2.5';
            card.innerHTML = `
                <div class="flex items-start justify-between gap-2">
                    <div class="min-w-0">
                        <p class="font-bold text-sm text-slate-900 leading-snug break-words">${escapeHtml(booking.coop_name)}</p>
                        <p class="font-mono text-[11px] text-slate-400 mt-0.5">${escapeHtml(bId)} · ${getColorBadgeHtml(booking.coop_color)}</p>
                    </div>
                    <div class="text-right shrink-0">
                        ${statusBadgeBtn}
                        ${partialCaption}
                    </div>
                </div>

                <div class="grid grid-cols-4 gap-1.5 bg-slate-50 rounded-lg p-2 text-center text-[11px] tabular-nums">
                    <div><p class="text-slate-400">เสื้อ</p><p class="font-bold text-indigo-700">${shirtTotal}</p></div>
                    <div>
                        <p class="text-slate-400">พาน</p>
                        <p class="font-bold text-slate-800">${flowerTotal}</p>
                        ${flowerTotal > 0 && reqFlowerReceipt ? `<p class="text-[9px] font-semibold text-indigo-600 leading-tight">ขอใบเสร็จ</p>` : ''}
                    </div>
                    <div><p class="text-slate-400">โต๊ะ</p><p class="font-bold text-slate-800">${tableTotal}</p></div>
                    <div><p class="text-slate-400">รวม (฿)</p><p class="font-bold text-slate-900">${Number(booking.total_amount || 0).toLocaleString()}</p></div>
                </div>

                <div class="flex flex-wrap items-center justify-between gap-2 pt-1">
                    <div class="flex flex-wrap items-center gap-1.5">
                        <button type="button" onclick="showSizeDetail('${escapeAttr(bId)}')" class="bg-indigo-50 text-indigo-700 px-3 py-1.5 rounded-lg text-xs font-semibold">ดูรายการ</button>
                        ${isAdmin ? `<button type="button" onclick="selectPaymentRow('${escapeAttr(bId)}')" class="bg-amber-50 text-amber-800 px-3 py-1.5 rounded-lg text-xs font-semibold">จัดการชำระ</button>` : ''}
                        ${isAdmin && slipCount > 0 ? `<button type="button" class="mobile-slip-btn bg-sky-50 text-sky-700 px-3 py-1.5 rounded-lg text-xs font-semibold">ดูสลิป (${slipCount})</button>` : ''}
                        ${isAdmin ? `<button type="button" onclick="generateCoopPDF('${escapeAttr(bId)}')" class="bg-slate-100 text-slate-700 px-3 py-1.5 rounded-lg text-xs font-semibold">PDF</button>` : ''}
                    </div>
                    ${isAdmin ? `
                    <div class="flex flex-wrap items-center gap-3">
                        ${reqFlowerReceipt ? `
                        <label class="inline-flex items-center gap-1.5 cursor-pointer py-1">
                            <input type="checkbox" ${isReceiptDelivered ? 'checked' : ''} onchange="toggleFlowerReceiptStatus('${escapeAttr(bId)}', this.checked)" class="w-4 h-4 text-emerald-600 rounded border-slate-300">
                            <span class="text-xs font-semibold ${isReceiptDelivered ? 'text-emerald-700' : 'text-amber-700'}">${isReceiptDelivered ? 'มอบใบเสร็จแล้ว' : 'รอมอบใบเสร็จ'}</span>
                        </label>` : ''}
                        <label class="inline-flex items-center gap-1.5 cursor-pointer py-1">
                            <input type="checkbox" ${isDist ? 'checked' : ''} onchange="toggleDistributionStatus('${escapeAttr(bId)}', this.checked)" class="w-4 h-4 text-emerald-600 rounded border-slate-300">
                            <span class="text-xs font-semibold ${isDist ? 'text-emerald-700' : 'text-slate-500'}">${isDist ? 'แจกแล้ว' : 'รอรับ'}</span>
                        </label>
                    </div>` : ''}
                </div>
            `;

            const mobileSlipBtn = card.querySelector('.mobile-slip-btn');
            if (mobileSlipBtn) {
                mobileSlipBtn.addEventListener('click', () => openGallery(booking.proof_url));
            }
            mobileList.appendChild(card);
        }
    });
}

function updateSummaryCards() {
    const filterValue = document.getElementById('summaryFilter')?.value || 'all';
    const data = window.summaryData?.[filterValue] || { coops: new Set(), activities: {}, revenue: 0, sponsor: 0 };

    const shirtStats = data.activities['SHIRT'] || { total: 0 };
    const flowerStats = data.activities['FLOWER'] || { total: 0 };
    const tableStats = data.activities['TABLE'] || { total: 0 };

    document.getElementById('cardCoops').textContent = data.coops.size.toLocaleString();
    document.getElementById('cardShirts').textContent = shirtStats.total.toLocaleString();
    document.getElementById('cardFlowers').textContent = flowerStats.total.toLocaleString();
    document.getElementById('cardTables').textContent = tableStats.total.toLocaleString();
    document.getElementById('cardSponsor').textContent = data.sponsor.toLocaleString();
    document.getElementById('cardRevenue').textContent = data.revenue.toLocaleString();
}

function updateShirtSummary() {
    const filterValue = document.getElementById('shirtSummaryFilter')?.value || 'all';
    const shirtAct = (window.availableActivities || []).find(a => a.id === 'SHIRT');
    const gridEl = document.getElementById('shirtSizeGrid');
    const headEl = document.getElementById('shirtMatrixHead');
    const bodyEl = document.getElementById('shirtMatrixBody');
    if (!shirtAct || !gridEl || !headEl || !bodyEl) return;

    const options = shirtAct.options || [];
    const colors = window.availableColors || [];

    const colorResults = {};
    colors.forEach(c => {
        colorResults[c.id] = { total: 0, options: {} };
        options.forEach(opt => { colorResults[c.id].options[opt] = 0; });
    });

    let filtered = getDateFilteredBookings();
    if (filterValue === 'paid') filtered = filtered.filter(b => b.payment_status === 'ชำระแล้ว');
    else if (filterValue === 'pending') filtered = filtered.filter(b => b.payment_status !== 'ชำระแล้ว');

    filtered.forEach(booking => {
        if (!Array.isArray(booking.items)) return;
        booking.items.forEach(it => {
            if (it.activity_id === 'SHIRT' && colorResults[booking.coop_color]) {
                if (colorResults[booking.coop_color].options[it.option] === undefined) {
                    colorResults[booking.coop_color].options[it.option] = 0;
                }
                const qty = Number(it.quantity) || 0;
                colorResults[booking.coop_color].options[it.option] += qty;
                colorResults[booking.coop_color].total += qty;
            }
        });
    });

    gridEl.innerHTML = options.map(opt => {
        const total = Object.values(colorResults).reduce((sum, c) => sum + (c.options[opt] || 0), 0);
        return `
            <div class="bg-white rounded-xl p-2 border border-slate-200">
                <p class="text-[11px] text-slate-500 font-semibold uppercase">${escapeHtml(opt)}</p>
                <p class="text-base font-bold text-slate-900 mt-0.5 tabular-nums">${total}</p>
            </div>`;
    }).join('');

    headEl.innerHTML = `
        <tr class="bg-slate-50 text-slate-600 font-semibold border-b border-slate-200">
            <th class="p-2.5 text-left table-sticky-col">สีทีม</th>
            ${options.map(opt => `<th class="p-2 uppercase">${escapeHtml(opt)}</th>`).join('')}
            <th class="p-2 font-bold bg-slate-100">รวม</th>
        </tr>`;

    bodyEl.innerHTML = colors.map(color => {
        const res = colorResults[color.id];
        return `
            <tr class="hover:bg-slate-50/70">
                <td class="p-2.5 text-left font-semibold text-slate-800 table-sticky-col whitespace-nowrap">${escapeHtml((color.emoji ? color.emoji + ' ' : '') + color.name)}</td>
                ${options.map(opt => `<td class="p-2 tabular-nums text-slate-700">${res.options[opt] || 0}</td>`).join('')}
                <td class="p-2 font-bold text-indigo-700 bg-slate-50 tabular-nums">${res.total}</td>
            </tr>`;
    }).join('');
}

function showSizeDetail(id) {
    const targetId = cleanId(id);
    const booking = allBookings.find(b => cleanId(b.id) === targetId);
    if (!booking) return;

    let itemsHTML = '';
    let shirtTotal = 0;

    if (Array.isArray(booking.items)) {
        booking.items.forEach(it => {
            const activity = (window.availableActivities || []).find(a => a.id === it.activity_id);
            const actName = activity ? activity.name : it.activity_id;
            if (it.activity_id === 'SHIRT') shirtTotal += Number(it.quantity) || 0;

            itemsHTML += `
                <div class="flex justify-between items-center bg-slate-50 p-2.5 rounded-xl border border-slate-200/80 text-xs">
                    <div class="flex items-center gap-1.5">
                        <span class="font-semibold text-slate-800">${escapeHtml(actName)}</span>
                        ${it.option ? `<span class="text-[10px] font-mono bg-white border border-slate-200 text-indigo-700 px-1.5 py-0.5 rounded uppercase">${escapeHtml(it.option)}</span>` : ''}
                    </div>
                    <span class="font-bold text-slate-900 tabular-nums">${it.quantity}</span>
                </div>`;
        });
    }

    const flowerCount = getBookingFlowerCount(booking);
    const flowerReceiptVal = booking.flower_receipt || '-';
    const showFlowerReceiptRow = flowerCount > 0 || flowerReceiptVal === 'รับใบเสร็จ' || flowerReceiptVal === 'ไม่รับใบเสร็จ';

    const titleEl = document.getElementById('sizeDetailTitle');
    if (titleEl) titleEl.textContent = 'รายละเอียดรายการจอง';
    document.getElementById('sizeDetailContent').innerHTML = `
        <div class="space-y-3">
            <div>
                <p class="text-[11px] text-slate-400">สหกรณ์</p>
                <p class="text-base font-bold text-slate-900">${escapeHtml(booking.coop_name)}</p>
            </div>
            <div class="grid grid-cols-1 sm:grid-cols-2 gap-2">
                ${itemsHTML || '<p class="text-center py-4 text-slate-400 text-xs">ไม่มีข้อมูลรายการ</p>'}
            </div>
            ${showFlowerReceiptRow ? `
            <div class="flex items-center justify-between gap-2 bg-slate-50 border border-slate-200/80 rounded-xl px-3 py-2 text-xs">
                <span class="font-medium text-slate-600">ใบเสร็จค่าพานพุ่ม (ร้านดอกไม้)</span>
                <div class="flex items-center gap-1.5 flex-wrap justify-end">
                    ${flowerReceiptVal === 'รับใบเสร็จ'
                        ? `<span class="px-2 py-0.5 rounded-full bg-indigo-50 text-indigo-700 border border-indigo-200 font-semibold">รับใบเสร็จ</span>`
                        : flowerReceiptVal === 'ไม่รับใบเสร็จ'
                            ? `<span class="px-2 py-0.5 rounded-full bg-slate-100 text-slate-600 border border-slate-200 font-semibold">ไม่รับใบเสร็จ</span>`
                            : `<span class="text-slate-400 font-medium">ยังไม่ระบุ</span>`}
                    ${flowerReceiptVal === 'รับใบเสร็จ' && booking.flower_receipt_status === 'มอบแล้ว'
                        ? `<span class="px-2 py-0.5 rounded-full bg-emerald-50 text-emerald-700 border border-emerald-200 font-semibold">มอบแล้ว</span>`
                        : ''}
                </div>
            </div>` : ''}
            <div class="pt-3 border-t border-slate-100 flex justify-between items-center">
                <span class="text-xs font-semibold text-slate-500">รวมเสื้อทั้งหมด</span>
                <span class="text-lg font-bold text-indigo-700 tabular-nums">${shirtTotal} ตัว</span>
            </div>
        </div>`;

    document.getElementById('sizeDetailModal')?.classList.remove('hidden');
}

async function toggleFlowerReceiptStatus(id, isChecked) {
    if (!isAdmin) {
        showToast('คุณไม่มีสิทธิ์เปลี่ยนแปลงสถานะใบเสร็จ', 'error');
        return;
    }
    const targetId = cleanId(id);
    const newStatus = isChecked ? 'มอบแล้ว' : 'รอส่งมอบ';
    showLoading(true);
    try {
        const result = await ApiClient.updateFlowerReceiptStatus(targetId, newStatus);
        if (handleAdminAuthError(result)) return;
        if (result && result.isOk) {
            showToast(`อัปเดตสถานะใบเสร็จเป็น "${newStatus}" สำเร็จ`, 'success');
            const booking = allBookings.find(b => cleanId(b.id) === targetId);
            if (booking) booking.flower_receipt_status = newStatus;
            updateSummaryTab();
        } else {
            showToast('เกิดข้อผิดพลาด: ' + ((result && result.error) || 'อัปเดตไม่สำเร็จ'), 'error');
            updateSummaryTab();
        }
    } catch (error) {
        showToast('เกิดข้อผิดพลาด: ' + error.message, 'error');
        updateSummaryTab();
    } finally {
        showLoading(false);
    }
}

function getFlowerReceiptFilteredBookings() {
    const filterValue = document.getElementById('flowerReceiptSummaryFilter')?.value || 'all';
    let filtered = getDateFilteredBookings();
    if (filterValue === 'paid') filtered = filtered.filter(b => b.payment_status === 'ชำระแล้ว');
    else if (filterValue === 'pending') filtered = filtered.filter(b => b.payment_status !== 'ชำระแล้ว');
    return filtered.filter(b => getBookingFlowerCount(b) > 0);
}

function updateFlowerReceiptSummary() {
    const flowerBookings = getFlowerReceiptFilteredBookings();
    const requested = flowerBookings.filter(b => b.flower_receipt === 'รับใบเสร็จ');
    const declined = flowerBookings.filter(b => b.flower_receipt === 'ไม่รับใบเสร็จ');

    const reqCoops = requested.length;
    const reqQty = requested.reduce((sum, b) => sum + getBookingFlowerCount(b), 0);
    const reqAmount = requested.reduce((sum, b) => sum + getBookingFlowerAmount(b), 0);
    const deliveredCount = requested.filter(b => b.flower_receipt_status === 'มอบแล้ว').length;

    const setEl = (id, val) => {
        const el = document.getElementById(id);
        if (el) el.textContent = Number(val).toLocaleString();
    };
    setEl('flowerReceiptReqCoops', reqCoops);
    setEl('flowerReceiptReqQty', reqQty);
    setEl('flowerReceiptReqAmount', reqAmount);
    setEl('flowerReceiptDeliveredCount', deliveredCount);
    setEl('flowerReceiptTotalReqCount', reqCoops);
    setEl('flowerReceiptDeclinedCoops', declined.length);
}

function copyTextFallback(text) {
    const ta = document.createElement('textarea');
    ta.value = text;
    ta.style.cssText = 'position: fixed; top: -9999px; left: -9999px;';
    document.body.appendChild(ta);
    ta.focus();
    ta.select();
    let ok = false;
    try {
        ok = document.execCommand('copy');
    } catch (e) {
        ok = false;
    }
    document.body.removeChild(ta);
    return ok;
}

async function copyFlowerShopReceiptList() {
    const filterValue = document.getElementById('flowerReceiptSummaryFilter')?.value || 'all';
    const filterLabel = filterValue === 'paid' ? 'เฉพาะชำระแล้ว' : filterValue === 'pending' ? 'รอชำระ / รอตรวจสอบ' : 'ทั้งหมด';
    const requested = getFlowerReceiptFilteredBookings()
        .filter(b => b.flower_receipt === 'รับใบเสร็จ')
        .sort((a, b) => String(a.coop_name || '').localeCompare(String(b.coop_name || ''), 'th'));

    if (requested.length === 0) {
        showToast('ไม่มีรายการสหกรณ์ที่ขอใบเสร็จค่าพานพุ่มตามเงื่อนไขนี้', 'info');
        return;
    }

    const eventDisplayName = (window.activeEvent && window.activeEvent.name) || CONFIG.EVENT_NAME;
    let totalQty = 0;
    let totalAmount = 0;

    const lines = requested.map((b, idx) => {
        const qty = getBookingFlowerCount(b);
        const amt = getBookingFlowerAmount(b);
        totalQty += qty;
        totalAmount += amt;
        const statusTag = filterValue === 'all' ? ` [${b.payment_status || 'รอชำระ'}]` : '';
        return `${idx + 1}. ${b.coop_name} — ${qty} พาน (${amt.toLocaleString()} บาท)${statusTag}`;
    });

    const text = [
        `รายชื่อสหกรณ์ที่ขอรับใบเสร็จค่าพานพุ่ม (ร้านดอกไม้)`,
        `${eventDisplayName} (${filterLabel})`,
        `------------------------`,
        ...lines,
        `------------------------`,
        `รวมทั้งหมด ${requested.length} สหกรณ์ · ${totalQty} พาน · ${totalAmount.toLocaleString()} บาท`
    ].join('\n');

    try {
        if (navigator.clipboard && navigator.clipboard.writeText) {
            await navigator.clipboard.writeText(text);
        } else if (!copyTextFallback(text)) {
            throw new Error('Clipboard unavailable');
        }
        showToast('คัดลอกรายชื่อสำหรับส่ง LINE ร้านดอกไม้แล้ว', 'success');
    } catch (e) {
        if (copyTextFallback(text)) {
            showToast('คัดลอกรายชื่อสำหรับส่ง LINE ร้านดอกไม้แล้ว', 'success');
        } else {
            showToast('ไม่สามารถคัดลอกข้อความได้', 'error');
        }
    }
}

async function generateFlowerReceiptListPDF() {
    if (typeof html2pdf === 'undefined') {
        showToast('กำลังโหลดตัวสร้าง PDF กรุณารอสักครู่แล้วลองใหม่', 'info');
        return;
    }

    const filterValue = document.getElementById('flowerReceiptSummaryFilter')?.value || 'all';
    const filterLabel = filterValue === 'paid' ? 'เฉพาะชำระเงินแล้ว' : filterValue === 'pending' ? 'รอชำระ / รอตรวจสอบ' : 'ทั้งหมด';
    const requested = getFlowerReceiptFilteredBookings()
        .filter(b => b.flower_receipt === 'รับใบเสร็จ')
        .sort((a, b) => String(a.coop_name || '').localeCompare(String(b.coop_name || ''), 'th'));

    if (requested.length === 0) {
        showToast('ไม่มีรายการสหกรณ์ที่ขอใบเสร็จค่าพานพุ่มตามเงื่อนไขนี้', 'info');
        return;
    }

    const now = new Date();
    const dateTimeStr = `${now.getDate()}/${now.getMonth() + 1}/${now.getFullYear() + 543} ${String(now.getHours()).padStart(2, '0')}:${String(now.getMinutes()).padStart(2, '0')} น.`;
    const eventDisplayName = (window.activeEvent && window.activeEvent.name) || CONFIG.EVENT_NAME;

    let totalQty = 0;
    let totalAmount = 0;
    const rowsHTML = requested.map((b, idx) => {
        const qty = getBookingFlowerCount(b);
        const amt = getBookingFlowerAmount(b);
        totalQty += qty;
        totalAmount += amt;
        const noteText = b.flower_receipt_status === 'มอบแล้ว' ? 'มอบแล้ว' : '';
        return `
            <tr style="font-size: 11px;">
                <td style="padding: 6px 8px; border: 1px solid #e2e8f0; text-align: center;">${idx + 1}</td>
                <td style="padding: 6px 8px; border: 1px solid #e2e8f0; font-weight: 600; color: #0f172a;">${escapeHtml(b.coop_name)}</td>
                <td style="padding: 6px 8px; border: 1px solid #e2e8f0; text-align: center; font-weight: 600;">${qty}</td>
                <td style="padding: 6px 8px; border: 1px solid #e2e8f0; text-align: right; font-weight: 600;">${amt.toLocaleString()}</td>
                <td style="padding: 6px 8px; border: 1px solid #e2e8f0; text-align: center;">${escapeHtml(b.payment_status || 'รอชำระ')}</td>
                <td style="padding: 6px 8px; border: 1px solid #e2e8f0; text-align: center; color: #059669; font-weight: 600;">${escapeHtml(noteText)}</td>
            </tr>`;
    }).join('');

    const pdfContent = `
        <div id="pdf-flower-receipt-content" style="font-family: 'Kanit', sans-serif; width: 700px; padding: 22px 26px; background: #ffffff; color: #1e293b; box-sizing: border-box; line-height: 1.5;">
            <div style="text-align: center; border-bottom: 3px solid #4338ca; padding-bottom: 12px; margin-bottom: 16px;">
                <h1 style="font-size: 18px; font-weight: 700; color: #0f172a; margin: 0;">รายชื่อสหกรณ์ที่ขอรับใบเสร็จค่าพานพุ่ม (สำหรับร้านดอกไม้)</h1>
                <p style="font-size: 12px; color: #475569; margin: 4px 0 0 0;">${escapeHtml(eventDisplayName)} · สถานะ: ${escapeHtml(filterLabel)}</p>
                <div style="font-size: 10px; color: #94a3b8; font-family: monospace; margin-top: 4px;">วันที่ออกรายงาน: ${dateTimeStr}</div>
            </div>

            <table style="width: 100%; border-collapse: collapse; margin-bottom: 14px;">
                <thead>
                    <tr style="background: #f1f5f9; font-size: 11px; color: #334155;">
                        <th style="padding: 7px 6px; border: 1px solid #cbd5e1; width: 42px;">ลำดับ</th>
                        <th style="padding: 7px 8px; border: 1px solid #cbd5e1; text-align: left;">ชื่อสหกรณ์ (สำหรับออกใบเสร็จ)</th>
                        <th style="padding: 7px 6px; border: 1px solid #cbd5e1; width: 72px;">จำนวน (พาน)</th>
                        <th style="padding: 7px 8px; border: 1px solid #cbd5e1; width: 88px; text-align: right;">เป็นเงิน (บาท)</th>
                        <th style="padding: 7px 6px; border: 1px solid #cbd5e1; width: 84px;">สถานะชำระ</th>
                        <th style="padding: 7px 6px; border: 1px solid #cbd5e1; width: 88px;">หมายเหตุ / รับใบเสร็จ</th>
                    </tr>
                </thead>
                <tbody>
                    ${rowsHTML}
                    <tr style="background: #eef2ff; font-size: 11px; font-weight: 700; color: #1e293b;">
                        <td colspan="2" style="padding: 7px 8px; border: 1px solid #cbd5e1; text-align: right;">รวมทั้งสิ้น (${requested.length} สหกรณ์)</td>
                        <td style="padding: 7px 6px; border: 1px solid #cbd5e1; text-align: center; color: #4338ca;">${totalQty}</td>
                        <td style="padding: 7px 8px; border: 1px solid #cbd5e1; text-align: right; color: #4338ca;">${totalAmount.toLocaleString()}</td>
                        <td colspan="2" style="padding: 7px 6px; border: 1px solid #cbd5e1;"></td>
                    </tr>
                </tbody>
            </table>

            <div style="margin-top: 18px; border-top: 1px solid #e2e8f0; padding-top: 8px; font-size: 10px; color: #94a3b8; display: flex; justify-content: space-between;">
                <span>* ใบเสร็จค่าพานพุ่มออกโดยร้านดอกไม้ ในนามชื่อสหกรณ์ตามรายการข้างต้น</span>
                <span>สำนักงานสหกรณ์จังหวัดระยอง</span>
            </div>
        </div>`;

    await renderAndDownloadPDF(
        pdfContent,
        `รายชื่อขอใบเสร็จพานพุ่ม_ร้านดอกไม้_${now.getFullYear()}${now.getMonth() + 1}${now.getDate()}.pdf`,
        '#pdf-flower-receipt-content'
    );
}

async function toggleDistributionStatus(id, isChecked) {
    if (!isAdmin) {
        showToast('คุณไม่มีสิทธิ์เปลี่ยนแปลงสถานะการแจกจ่าย', 'error');
        return;
    }
    const targetId = cleanId(id);
    const newStatus = isChecked ? 'แจกแล้ว' : 'ยังไม่แจก';
    showLoading(true);
    try {
        const result = await ApiClient.updateDistributionStatus(targetId, newStatus);
        if (handleAdminAuthError(result)) return;
        if (result.isOk) {
            showToast(`อัปเดตสถานะเป็น "${newStatus}" สำเร็จ`, 'success');
            const booking = allBookings.find(b => cleanId(b.id) === targetId);
            if (booking) booking.distribution_status = newStatus;
            updateSummaryTab();
        } else {
            showToast('เกิดข้อผิดพลาด: ' + result.error, 'error');
            updateSummaryTab();
        }
    } catch (error) {
        showToast('เกิดข้อผิดพลาด: ' + error.message, 'error');
        updateSummaryTab();
    } finally {
        showLoading(false);
    }
}

// ===== PDF Export =====
function getActivityUnit(act) {
    if (!act) return 'รายการ';
    const name = act.name || '';
    if (act.id === 'SHIRT' || name.includes('เสื้อ')) return 'ตัว';
    if (act.id === 'FLOWER' || name.includes('พาน')) return 'พาน';
    if (act.id === 'TABLE' || name.includes('โต๊ะ')) return 'โต๊ะ';
    return 'รายการ';
}

function generateItemRowPDF(option, count, unitPrice) {
    if (!count || count === 0) {
        return `
            <tr style="color: #94a3b8; font-size: 11px; line-height: 1.5;">
                <td style="padding: 4px 6px; border-bottom: 1px solid #f1f5f9;">${escapeHtml(option)}</td>
                <td style="padding: 4px 6px; text-align: center; border-bottom: 1px solid #f1f5f9;">-</td>
                <td style="padding: 4px 6px; text-align: right; border-bottom: 1px solid #f1f5f9;">-</td>
            </tr>`;
    }
    return `
        <tr style="color: #1e293b; background-color: #f8fafc; font-size: 11px; line-height: 1.5;">
            <td style="padding: 4px 6px; border-bottom: 1px solid #e2e8f0; font-weight: 600;">${escapeHtml(option)}</td>
            <td style="padding: 4px 6px; text-align: center; border-bottom: 1px solid #e2e8f0; font-weight: 700; color: #4338ca;">${count}</td>
            <td style="padding: 4px 6px; text-align: right; border-bottom: 1px solid #e2e8f0; font-weight: 700;">${(count * unitPrice).toLocaleString()}</td>
        </tr>`;
}

async function generateCoopPDF(coopId) {
    if (typeof html2pdf === 'undefined') {
        showToast('กำลังโหลดตัวสร้าง PDF กรุณารอสักครู่แล้วลองใหม่', 'info');
        return;
    }

    const targetId = cleanId(coopId);
    const booking = allBookings.find(b => cleanId(b.id) === targetId);
    if (!booking) return;

    const colorObj = getColorObj(booking.coop_color);
    const colorDisplay = colorObj ? `${colorObj.emoji || ''} ${colorObj.name}` : booking.coop_color;
    const colorHex = getColorHex(booking.coop_color);

    const now = new Date();
    const dateStr = `${now.getDate()}/${String(now.getMonth() + 1).padStart(2, '0')}/${now.getFullYear() + 543}`;

    let sizeableItemsHTML = '';
    let standardItemsHTML = '';
    let grandTotal = 0;

    const handledActIds = new Set();
    (window.availableActivities || []).forEach(act => {
        handledActIds.add(String(act.id || '').trim().toUpperCase());
        const items = (booking.items || []).filter(it => it.activity_id === act.id);
        if (items.length === 0) return;

        let actSubtotal = 0;
        items.forEach(it => {
            actSubtotal += (it.quantity * it.price);
            grandTotal += (it.quantity * it.price);
        });

        const unitName = getActivityUnit(act);

        if (act.type === 'Sizeable') {
            const half = Math.ceil((act.options || []).length / 2);
            const leftCol = (act.options || []).slice(0, half);
            const rightCol = (act.options || []).slice(half);

            const renderCol = (opts) => opts.map(opt => {
                const matchedItems = items.filter(it => it.option === opt);
                const qty = matchedItems.reduce((sum, it) => sum + (Number(it.quantity) || 0), 0);
                const unitPrice = matchedItems.length > 0 ? (Number(matchedItems[0].price) || 0) : (Number(act.price) || 0);
                return generateItemRowPDF(opt, qty, unitPrice);
            }).join('');

            const displayActPrice = items.length > 0 ? (Number(items[0].price) || 0) : (Number(act.price) || 0);

            sizeableItemsHTML += `
                <div style="margin-bottom: 12px; page-break-inside: avoid;">
                    <div style="font-size: 12px; font-weight: 700; color: #1e293b; margin-bottom: 5px; display: flex; justify-content: space-between; align-items: center; border-left: 3px solid #4338ca; padding-left: 8px; line-height: 1.5;">
                        <span>${escapeHtml(act.name)} (ราคา${escapeHtml(unitName)}ละ ${displayActPrice.toLocaleString()} บาท)</span>
                        <span style="font-size: 11px; color: #4338ca; font-weight: 600;">รวม: ${actSubtotal.toLocaleString()} บาท</span>
                    </div>
                    <div style="display: flex; gap: 10px;">
                        <div style="flex: 1;">
                            <table style="width: 100%; border-collapse: collapse;">
                                <tr style="background-color: #f1f5f9; border-bottom: 2px solid #cbd5e1; font-size: 10px; color: #475569; line-height: 1.4;">
                                    <th style="padding: 4px 6px; text-align: left;">ไซส์</th>
                                    <th style="padding: 4px 6px; text-align: center; width: 45px;">จำนวน</th>
                                    <th style="padding: 4px 6px; text-align: right; width: 60px;">เป็นเงิน</th>
                                </tr>
                                ${renderCol(leftCol)}
                            </table>
                        </div>
                        <div style="flex: 1;">
                            <table style="width: 100%; border-collapse: collapse;">
                                <tr style="background-color: #f1f5f9; border-bottom: 2px solid #cbd5e1; font-size: 10px; color: #475569; line-height: 1.4;">
                                    <th style="padding: 4px 6px; text-align: left;">ไซส์</th>
                                    <th style="padding: 4px 6px; text-align: center; width: 45px;">จำนวน</th>
                                    <th style="padding: 4px 6px; text-align: right; width: 60px;">เป็นเงิน</th>
                                </tr>
                                ${renderCol(rightCol)}
                            </table>
                        </div>
                    </div>
                </div>`;
        } else {
            const totalQty = items.reduce((sum, it) => sum + (Number(it.quantity) || 0), 0);
            const displayActPrice = items.length > 0 ? (Number(items[0].price) || 0) : (Number(act.price) || 0);
            standardItemsHTML += `
                <tr style="border-bottom: 1px solid #e2e8f0; font-size: 11px; line-height: 1.5;">
                    <td style="padding: 5px 6px; font-weight: 500;">${escapeHtml(act.name)} (${displayActPrice.toLocaleString()} บาท/${escapeHtml(unitName)})</td>
                    <td style="padding: 5px 6px; text-align: center; font-weight: 600;">${totalQty} ${escapeHtml(unitName)}</td>
                    <td style="padding: 5px 6px; text-align: right; font-weight: 700; color: #1e293b;">${actSubtotal.toLocaleString()} บาท</td>
                </tr>`;
        }
    });

    // Fallback rows for any legacy/deleted activity items not in current availableActivities
    (booking.items || []).forEach(it => {
        const key = String(it.activity_id || '').trim().toUpperCase();
        if (handledActIds.has(key)) return;
        const qty = Number(it.quantity) || 0;
        const unitPrice = Number(it.price) || 0;
        const lineTotal = qty * unitPrice;
        grandTotal += lineTotal;
        standardItemsHTML += `
            <tr style="border-bottom: 1px solid #e2e8f0; font-size: 11px; line-height: 1.5;">
                <td style="padding: 5px 6px; font-weight: 500;">${escapeHtml(it.activity_id)}${it.option ? ` (${escapeHtml(it.option)})` : ''}</td>
                <td style="padding: 5px 6px; text-align: center; font-weight: 600;">${qty}</td>
                <td style="padding: 5px 6px; text-align: right; font-weight: 700; color: #1e293b;">${lineTotal.toLocaleString()} บาท</td>
            </tr>`;
    });

    grandTotal += (Number(booking.sponsor_amount) || 0);
    const paidAmount = Number(booking.paid_amount) || 0;
    const remainingAmount = Math.max(0, grandTotal - paidAmount);
    const isPartial = booking.payment_status === 'โอนไม่ครบ' && paidAmount > 0;
    const eventDisplayName = (window.activeEvent && window.activeEvent.name) || CONFIG.EVENT_NAME;

    const pdfContent = `
        <div id="pdf-content" style="font-family: 'Kanit', sans-serif; color: #1e293b; padding: 20px 24px; background: #ffffff; width: 700px; box-sizing: border-box; margin: 0; line-height: 1.5;">
            <div style="display: flex; justify-content: space-between; align-items: flex-end; border-bottom: 3px solid #4338ca; padding-bottom: 8px; margin-bottom: 12px;">
                <div>
                    <h1 style="font-size: 18px; font-weight: 700; color: #0f172a; margin: 0;">ใบสรุปรายการสั่งจองและลงทะเบียน</h1>
                    <h2 style="font-size: 12px; font-weight: 500; color: #64748b; margin: 2px 0 0 0;">${escapeHtml(eventDisplayName)}</h2>
                </div>
                <div style="font-size: 10px; font-weight: 700; color: #4338ca; background: #eef2ff; border: 1px solid #c7d2fe; padding: 3px 10px; border-radius: 99px;">
                    สำนักงานสหกรณ์จังหวัดระยอง
                </div>
            </div>

            <div style="background: #f8fafc; border: 1px solid #e2e8f0; border-radius: 8px; padding: 10px 14px; margin-bottom: 12px;">
                <table style="width: 100%; border-collapse: collapse; font-size: 12px;">
                    <tr>
                        <td style="width: 85px; font-weight: 600; color: #64748b;">ชื่อสหกรณ์:</td>
                        <td style="font-size: 14px; font-weight: 700; color: #0f172a;">${escapeHtml(booking.coop_name)}</td>
                        <td style="width: 85px; font-weight: 600; color: #64748b; text-align: right;">รหัสการจอง:</td>
                        <td style="width: 130px; font-family: monospace; font-weight: 700; text-align: right; color: #4338ca;">#${escapeHtml(targetId)}</td>
                    </tr>
                    <tr>
                        <td style="font-weight: 600; color: #64748b; padding-top: 4px;">สีประจำทีม:</td>
                        <td style="padding-top: 4px;">
                            <span style="background-color: ${colorHex}; color: white; padding: 2px 10px; border-radius: 99px; font-weight: 600; font-size: 11px;">${escapeHtml(colorDisplay)}</span>
                        </td>
                        <td style="font-weight: 600; color: #64748b; text-align: right; padding-top: 4px;">วันที่ออกเอกสาร:</td>
                        <td style="font-size: 11px; text-align: right; color: #64748b; padding-top: 4px;">${dateStr}</td>
                    </tr>
                </table>
            </div>

            ${sizeableItemsHTML}

            <div style="display: flex; gap: 12px; align-items: stretch; margin-top: 8px; margin-bottom: 12px;">
                <div style="flex: 1.2; background: #ffffff; border: 1px solid #e2e8f0; border-radius: 8px; padding: 8px 12px;">
                    <div style="font-size: 11px; font-weight: 700; color: #1e293b; margin-bottom: 5px; border-left: 3px solid #10b981; padding-left: 6px;">
                        รายการอื่นๆ และเงินสนับสนุน
                    </div>
                    <table style="width: 100%; border-collapse: collapse;">
                        ${standardItemsHTML || '<tr><td colspan="3" style="padding: 5px 0; color: #94a3b8; font-size: 10px; text-align: center;">ไม่มีรายการเพิ่มเติม</td></tr>'}
                        ${booking.sponsor_amount > 0 ? `
                        <tr style="border-top: 1px solid #e2e8f0; font-size: 11px;">
                            <td style="padding: 5px 6px; color: #047857; font-weight: 600;">เงินสนับสนุนการจัดงาน</td>
                            <td style="padding: 5px 6px; text-align: center; color: #64748b;">-</td>
                            <td style="padding: 5px 6px; text-align: right; font-weight: 700; color: #059669;">+${Number(booking.sponsor_amount).toLocaleString()} บาท</td>
                        </tr>` : ''}
                        ${getBookingFlowerCount(booking) > 0 ? `
                        <tr style="border-top: 1px solid #e2e8f0; font-size: 11px;">
                            <td style="padding: 5px 6px; color: #475569; font-weight: 600;">ใบเสร็จค่าพานพุ่ม (ร้านดอกไม้)</td>
                            <td colspan="2" style="padding: 5px 6px; text-align: right; font-weight: 700; color: ${booking.flower_receipt === 'รับใบเสร็จ' ? '#4338ca' : '#64748b'};">${escapeHtml(booking.flower_receipt || '-')}</td>
                        </tr>` : ''}
                    </table>
                </div>

                <div style="flex: 0.8; background: ${isPartial ? '#fff1f2' : '#f0fdf4'}; border: 2px solid ${isPartial ? '#f43f5e' : '#22c55e'}; border-radius: 8px; padding: 12px 14px; text-align: center; display: flex; flex-direction: column; justify-content: center;">
                    <div style="font-size: 11px; font-weight: 700; color: ${isPartial ? '#be123c' : '#15803d'};">ยอดชำระเงินสุทธิ</div>
                    <div style="font-size: 24px; font-weight: 700; color: ${isPartial ? '#9f1239' : '#166534'}; margin: 4px 0;">${grandTotal.toLocaleString()} <span style="font-size: 12px;">บาท</span></div>
                    <div style="font-size: 11px; font-weight: 600; color: ${isPartial ? '#be123c' : '#15803d'};">สถานะ: ${escapeHtml(booking.payment_status || 'รอชำระ')}</div>
                    ${isPartial ? `<div style="font-size: 10px; color: #9f1239; margin-top: 4px;">โอนแล้ว ${paidAmount.toLocaleString()} บาท · คงค้าง ${remainingAmount.toLocaleString()} บาท</div>` : ''}
                    ${booking.payment_note ? `<div style="font-size: 9px; color: #64748b; margin-top: 2px;">${escapeHtml(booking.payment_note)}</div>` : ''}
                </div>
            </div>

            <div style="display: flex; justify-content: space-between; margin-top: 22px; padding: 0 15px; font-size: 11px; color: #475569;">
                <div style="text-align: center; width: 220px;">
                    <div style="margin-bottom: 28px;">ลงชื่อ ..................................................</div>
                    <div>( .................................................. )</div>
                    <div style="font-size: 10px; color: #64748b; margin-top: 2px;">ผู้สั่งจอง / ตัวแทนสหกรณ์</div>
                </div>
                <div style="text-align: center; width: 220px;">
                    <div style="margin-bottom: 28px;">ลงชื่อ ..................................................</div>
                    <div>( .................................................. )</div>
                    <div style="font-size: 10px; color: #64748b; margin-top: 2px;">เจ้าหน้าที่ผู้รับเงิน / ผู้ส่งมอบ</div>
                </div>
            </div>
        </div>`;

    await renderAndDownloadPDF(pdfContent, `เอกสารจอง_${String(booking.coop_name).replace(/\s+/g, '_')}_${targetId}.pdf`, '#pdf-content');
}

async function generateDetailedSummaryPDF(filterType = 'all') {
    if (typeof html2pdf === 'undefined') {
        showToast('กำลังโหลดตัวสร้าง PDF กรุณารอสักครู่แล้วลองใหม่', 'info');
        return;
    }

    let filtered = getDateFilteredBookings();
    let label = 'รายงานสรุปยอดการสั่งจองและกิจกรรม';

    if (filterType === 'paid') {
        filtered = filtered.filter(b => b.payment_status === 'ชำระแล้ว');
        label = 'รายงานสรุปยอดการสั่งจอง (ชำระเงินแล้ว)';
    } else if (filterType === 'pending') {
        filtered = filtered.filter(b => b.payment_status !== 'ชำระแล้ว');
        label = 'รายงานสรุปยอดการสั่งจอง (รอชำระเงิน)';
    }

    const activitySummaries = {};
    (window.availableActivities || []).forEach(act => {
        activitySummaries[act.id] = {
            name: act.name,
            type: act.type,
            price: act.price,
            totalQty: 0,
            totalRevenue: 0,
            options: {}
        };
        (act.options || []).forEach(opt => {
            activitySummaries[act.id].options[opt] = { total: 0 };
            (window.availableColors || []).forEach(col => {
                activitySummaries[act.id].options[opt][col.id] = 0;
            });
        });
    });

    let totalSponsor = 0;
    let totalOverallRevenue = 0;
    filtered.forEach(b => {
        totalSponsor += Number(b.sponsor_amount) || 0;
        totalOverallRevenue += Number(b.total_amount) || 0;
        if (!Array.isArray(b.items)) return;
        b.items.forEach(it => {
            const summ = activitySummaries[it.activity_id];
            if (!summ) return;
            const qty = Number(it.quantity) || 0;
            summ.totalQty += qty;
            summ.totalRevenue += qty * (Number(it.price) || 0);
            if (it.option && summ.options[it.option]) {
                summ.options[it.option][b.coop_color] = (summ.options[it.option][b.coop_color] || 0) + qty;
                summ.options[it.option].total += qty;
            }
        });
    });

    const now = new Date();
    const dateTimeStr = `${now.getDate()}/${now.getMonth() + 1}/${now.getFullYear() + 543} ${String(now.getHours()).padStart(2, '0')}:${String(now.getMinutes()).padStart(2, '0')} น.`;
    let sectionsHTML = '';

    (window.availableActivities || []).forEach(act => {
        const summ = activitySummaries[act.id];
        if (!summ || summ.totalQty === 0) return;
        const unitName = getActivityUnit(act);

        if (act.type === 'Sizeable') {
            const colorHeaders = (window.availableColors || []).map(c =>
                `<th style="padding: 6px 8px; border: 1px solid #e2e8f0; background: #f8fafc; font-size: 11px;">${escapeHtml(c.name)}</th>`
            ).join('');

            const rowsHTML = (act.options || []).map(opt => {
                const optData = summ.options[opt];
                if (!optData || optData.total === 0) return '';
                const colorCells = (window.availableColors || []).map(c =>
                    `<td style="padding: 6px 8px; border: 1px solid #e2e8f0; text-align: center;">${optData[c.id] || '-'}</td>`
                ).join('');
                return `
                    <tr>
                        <td style="padding: 6px 8px; border: 1px solid #e2e8f0; font-weight: 600; background: #f8fafc;">${escapeHtml(opt)}</td>
                        ${colorCells}
                        <td style="padding: 6px 8px; border: 1px solid #e2e8f0; text-align: center; font-weight: 700; background: #f1f5f9;">${optData.total}</td>
                    </tr>`;
            }).join('');

            const colorGrandTotals = (window.availableColors || []).map(c => {
                const colSum = (act.options || []).reduce((s, opt) => s + ((summ.options[opt] && summ.options[opt][c.id]) || 0), 0);
                return `<td style="padding: 7px 8px; border: 1px solid #cbd5e1; text-align: center; font-weight: 700; background: #eef2ff; color: #312e81;">${colSum}</td>`;
            }).join('');

            sectionsHTML += `
                <div style="margin-bottom: 20px; page-break-inside: avoid;">
                    <div style="font-size: 13px; font-weight: 700; color: #1e293b; margin-bottom: 8px; border-left: 4px solid #4338ca; padding-left: 10px;">
                        สรุปยอด: ${escapeHtml(act.name)} (รวมทั้งหมด ${summ.totalQty} ${escapeHtml(unitName)} · ${summ.totalRevenue.toLocaleString()} บาท)
                    </div>
                    <table style="width: 100%; border-collapse: collapse; font-size: 11px; text-align: center;">
                        <thead>
                            <tr style="background: #f1f5f9;">
                                <th style="padding: 8px; border: 1px solid #e2e8f0; text-align: left; width: 100px;">ขนาด / ไซส์</th>
                                ${colorHeaders}
                                <th style="padding: 8px; border: 1px solid #e2e8f0; background: #1e293b; color: white; width: 70px;">รวม</th>
                            </tr>
                        </thead>
                        <tbody>
                            ${rowsHTML}
                            <tr>
                                <td style="padding: 7px 8px; border: 1px solid #cbd5e1; font-weight: 700; background: #eef2ff; color: #312e81; text-align: left;">รวมทั้งหมด</td>
                                ${colorGrandTotals}
                                <td style="padding: 7px 8px; border: 1px solid #cbd5e1; text-align: center; font-weight: 700; background: #4338ca; color: white;">${summ.totalQty}</td>
                            </tr>
                        </tbody>
                    </table>
                </div>`;
        } else {
            sectionsHTML += `
                <div style="margin-bottom: 12px; page-break-inside: avoid; background: #f8fafc; border: 1px solid #e2e8f0; border-radius: 8px; padding: 12px 16px; display: flex; justify-content: space-between; align-items: center;">
                    <div style="font-size: 14px; font-weight: 700; color: #334155;">${escapeHtml(act.name)}</div>
                    <div style="text-align: right;">
                        <div style="font-size: 18px; font-weight: 700; color: #0f172a;">${summ.totalQty} <span style="font-size: 12px; font-weight: 500; color: #64748b;">${escapeHtml(unitName)}</span></div>
                        <div style="font-size: 11px; font-weight: 600; color: #059669;">รวมเป็นเงิน ${summ.totalRevenue.toLocaleString()} บาท</div>
                    </div>
                </div>`;
        }
    });

    if (totalSponsor > 0) {
        sectionsHTML += `
            <div style="margin-bottom: 12px; page-break-inside: avoid; background: #ecfdf5; border: 1px solid #a7f3d0; border-radius: 8px; padding: 12px 16px; display: flex; justify-content: space-between; align-items: center;">
                <div style="font-size: 14px; font-weight: 700; color: #065f46;">เงินสนับสนุนกิจกรรม</div>
                <div style="font-size: 18px; font-weight: 700; color: #047857;">+${totalSponsor.toLocaleString()} <span style="font-size: 12px; font-weight: 500;">บาท</span></div>
            </div>`;
    }

    if (totalOverallRevenue > 0) {
        sectionsHTML += `
            <div style="margin-top: 14px; page-break-inside: avoid; background: #eef2ff; border: 2px solid #4338ca; border-radius: 8px; padding: 12px 16px; display: flex; justify-content: space-between; align-items: center;">
                <div style="font-size: 14px; font-weight: 700; color: #312e81;">ยอดรวมทั้งสิ้น (${filtered.length} รายการจอง)</div>
                <div style="font-size: 20px; font-weight: 700; color: #4338ca;">${totalOverallRevenue.toLocaleString()} <span style="font-size: 12px; font-weight: 500;">บาท</span></div>
            </div>`;
    }

    const eventDisplayName = (window.activeEvent && window.activeEvent.name) || CONFIG.EVENT_NAME;

    const pdfContent = `
        <div id="pdf-summary-content" style="font-family: 'Kanit', sans-serif; width: 700px; padding: 22px 26px; background: white; color: #1e293b; box-sizing: border-box; line-height: 1.5;">
            <div style="text-align: center; border-bottom: 3px solid #4338ca; padding-bottom: 14px; margin-bottom: 18px;">
                <h1 style="font-size: 19px; font-weight: 700; color: #111827; margin: 0;">${escapeHtml(label)}</h1>
                <p style="font-size: 12px; color: #64748b; margin-top: 4px;">${escapeHtml(eventDisplayName)}</p>
                <div style="font-size: 10px; color: #94a3b8; font-family: monospace; margin-top: 4px;">วันที่ออกรายงาน: ${dateTimeStr}</div>
            </div>
            ${sectionsHTML || '<p style="text-align: center; color: #94a3b8; padding: 24px;">ไม่มีข้อมูลรายการ</p>'}
            <div style="margin-top: 22px; border-top: 1px solid #e2e8f0; padding-top: 10px; font-size: 10px; color: #94a3b8; text-align: right;">
                สำนักงานสหกรณ์จังหวัดระยอง | ระบบบริหารจัดการงานวันสหกรณ์แห่งชาติ
            </div>
        </div>`;

    await renderAndDownloadPDF(
        pdfContent,
        `สรุปยอดรวม_กิจกรรม_${now.getFullYear()}${now.getMonth() + 1}${now.getDate()}.pdf`,
        '#pdf-summary-content'
    );
}

async function renderAndDownloadPDF(htmlString, filename, selector) {
    const container = document.createElement('div');
    container.innerHTML = htmlString;
    container.style.cssText = 'position: fixed; top: 0; left: 0; width: 700px; z-index: -9999; background: #ffffff; pointer-events: none;';
    document.body.appendChild(container);

    showLoading(true);
    try {
        if (document.fonts && document.fonts.ready) {
            await document.fonts.ready;
        }
        await new Promise(r => setTimeout(r, 300));
        const targetEl = container.querySelector(selector) || container.firstElementChild || container;
        await html2pdf().set({
            margin: [6, 6, 6, 6],
            filename,
            image: { type: 'jpeg', quality: 0.98 },
            html2canvas: { scale: 2, useCORS: true, scrollX: 0, scrollY: 0, logging: false },
            jsPDF: { unit: 'mm', format: 'a4', orientation: 'portrait' }
        }).from(targetEl).save();
        showToast('ออกรายงาน PDF สำเร็จ', 'success');
    } catch (err) {
        console.error(err);
        showToast('เกิดข้อผิดพลาดในการสร้าง PDF', 'error');
    } finally {
        showLoading(false);
        if (document.body.contains(container)) document.body.removeChild(container);
    }
}

// ===== Admin Settings =====
function renderSettings() {
    if (!isAdmin) return;
    const activeName = (window.activeEvent && window.activeEvent.name) || appSettings.EVENT_NAME || '';
    document.getElementById('setEventName').value = activeName;
    document.getElementById('setIsBookingOpen').checked = isBookingCurrentlyOpen();
    settingsDraftActivities = (window.availableActivities || []).map(act => ({
        id: act.id,
        name: act.name,
        type: act.type,
        price: act.price,
        options: Array.isArray(act.options) ? [...act.options] : [],
        _isNew: Boolean(act._isNew)
    }));
    renderEventManager();
    renderActivitiesEditor();
}

function renderEventManager() {
    const displayEl = document.getElementById('currentEventDisplay');
    const switcherEl = document.getElementById('eventSwitcher');
    if (!displayEl || !switcherEl) return;

    const event = window.activeEvent;
    const allEvents = window.allEvents || [];

    if (event) {
        displayEl.innerHTML = `
            <div class="flex items-center justify-between gap-2">
                <div class="min-w-0">
                    <p class="text-[11px] font-semibold text-indigo-600">Event ที่ใช้งานอยู่</p>
                    <p class="text-base font-bold text-slate-900 truncate">${escapeHtml(event.name)}</p>
                    <p class="text-xs text-slate-600 font-mono mt-0.5">ID: ${escapeHtml(event.id)} | ปี: ${escapeHtml(event.year)} | สถานะ: ${escapeHtml(event.status)}</p>
                </div>
                <span class="bg-emerald-600 text-white px-2.5 py-1 rounded-full text-[11px] font-semibold shrink-0">Active</span>
            </div>`;
    } else {
        displayEl.innerHTML = `<p class="text-center text-slate-400 py-2 text-xs">ไม่พบ Event ที่ Active</p>`;
    }

    switcherEl.innerHTML = '';
    if (allEvents.length === 0 && event) {
        switcherEl.innerHTML = `<option value="${escapeAttr(event.id)}" selected>${escapeHtml(event.name)} (${escapeHtml(event.id)})</option>`;
    } else {
        allEvents.forEach(ev => {
            const isActive = event && ev.id === event.id;
            const opt = document.createElement('option');
            opt.value = ev.id;
            opt.selected = Boolean(isActive);
            opt.textContent = `${ev.name} (${ev.id})${isActive ? ' ✓' : ''}`;
            switcherEl.appendChild(opt);
        });
    }
}

function showCreateEventForm() {
    document.getElementById('createEventForm')?.classList.remove('hidden');
    const nextYearCE = new Date().getFullYear() + 1;
    const nextYearBE = nextYearCE + 543;
    document.getElementById('newEventId').value = 'CPD' + nextYearCE;
    document.getElementById('newEventName').value = 'งานวันสหกรณ์แห่งชาติ ' + nextYearBE;
    document.getElementById('newEventYear').value = String(nextYearBE);
}

async function createNewEvent() {
    const id = document.getElementById('newEventId').value.trim().toUpperCase();
    const name = document.getElementById('newEventName').value.trim();
    const year = document.getElementById('newEventYear').value.trim();
    const copyActs = document.getElementById('copyActivities').checked;

    if (!id || !name || !year) {
        showToast('กรุณากรอก ID, ชื่อ และปี ให้ครบ', 'error');
        return;
    }

    const allEvents = window.allEvents || [];
    if (allEvents.some(ev => ev.id === id)) {
        showToast(`Event ID "${id}" มีอยู่แล้ว กรุณาใช้ ID อื่น`, 'error');
        return;
    }

    showLoading(true);
    try {
        const result = await ApiClient.createEvent({
            id,
            name,
            year,
            copyFromEventId: copyActs && window.activeEvent ? window.activeEvent.id : null
        });

        if (handleAdminAuthError(result)) return;

        if (result.isOk) {
            showToast(`สร้าง Event "${name}" สำเร็จ`, 'success');
            document.getElementById('createEventForm')?.classList.add('hidden');
            await reloadAfterEventChange();
        } else {
            showToast('เกิดข้อผิดพลาด: ' + result.error, 'error');
        }
    } catch (error) {
        showToast('เกิดข้อผิดพลาด: ' + error.message, 'error');
    } finally {
        showLoading(false);
    }
}

async function switchActiveEvent(eventId) {
    if (!eventId) return;
    const currentId = window.activeEvent ? window.activeEvent.id : '';
    if (eventId === currentId) return;

    if (!confirm(`ต้องการเปลี่ยนไปใช้ Event "${eventId}" หรือไม่?\nข้อมูลจองจะแสดงตาม Event ที่เลือก`)) {
        document.getElementById('eventSwitcher').value = currentId;
        return;
    }

    showLoading(true);
    try {
        const result = await ApiClient.switchActiveEvent(eventId);
        if (handleAdminAuthError(result)) return;

        if (result.isOk) {
            showToast(`เปลี่ยนเป็น Event "${eventId}" สำเร็จ`, 'success');
            await reloadAfterEventChange();
        } else {
            showToast('เกิดข้อผิดพลาด: ' + result.error, 'error');
            document.getElementById('eventSwitcher').value = currentId;
        }
    } catch (error) {
        showToast('เกิดข้อผิดพลาด: ' + error.message, 'error');
        document.getElementById('eventSwitcher').value = currentId;
    } finally {
        showLoading(false);
    }
}

async function reloadAfterEventChange() {
    try {
        const [settingsResult, data] = await Promise.all([
            ApiClient.getSettings(),
            ApiClient.getBookingData()
        ]);
        if (settingsResult && settingsResult.isOk) {
            applySettingsResult(settingsResult);
            applyConfig();
            renderDynamicForm();
            renderSettings();
        }
        const bookingsArray = Array.isArray(data) ? data : [];
        saveLocalCache(settingsResult, bookingsArray);
        onDataLoaded(bookingsArray);
    } catch (e) {
        console.error('reloadAfterEventChange error:', e);
    }
}

function renderActivitiesEditor() {
    const container = document.getElementById('activitiesContainer');
    if (!container) return;
    const activities = settingsDraftActivities;

    if (activities.length === 0) {
        container.innerHTML = `
            <div class="text-center py-6 text-slate-400 bg-slate-50 rounded-xl border border-dashed border-slate-200 text-xs">
                ยังไม่มีกิจกรรม กด "+ เพิ่มกิจกรรม" เพื่อเริ่มต้น
            </div>`;
        return;
    }

    container.innerHTML = activities.map((act, index) => `
        <div class="bg-slate-50 rounded-xl border border-slate-200 p-4 relative space-y-3" data-activity-index="${index}">
            <button type="button" onclick="removeActivity(${index})"
                class="absolute top-2.5 right-2.5 text-slate-400 hover:text-rose-600 w-7 h-7 rounded-lg flex items-center justify-center text-sm font-bold"
                title="ลบกิจกรรมนี้">&times;</button>

            <div class="grid grid-cols-1 sm:grid-cols-12 gap-3 pr-6">
                <div class="sm:col-span-3">
                    <label class="block text-[11px] font-semibold text-slate-500 mb-1">ID</label>
                    <input type="text" value="${escapeAttr(act.id)}"
                        class="act-id app-input py-1.5 px-2.5 font-mono text-xs"
                        placeholder="SHIRT" ${act._isNew ? '' : 'readonly'}>
                </div>
                <div class="sm:col-span-4">
                    <label class="block text-[11px] font-semibold text-slate-500 mb-1">ชื่อกิจกรรม</label>
                    <input type="text" value="${escapeAttr(act.name)}"
                        class="act-name app-input py-1.5 px-2.5 text-xs" placeholder="เช่น เสื้อกีฬา">
                </div>
                <div class="sm:col-span-3">
                    <label class="block text-[11px] font-semibold text-slate-500 mb-1">ประเภท</label>
                    <select class="act-type app-input py-1.5 px-2.5 text-xs">
                        <option value="Sizeable" ${act.type === 'Sizeable' ? 'selected' : ''}>Sizeable</option>
                        <option value="Quantity" ${act.type === 'Quantity' ? 'selected' : ''}>Quantity</option>
                    </select>
                </div>
                <div class="sm:col-span-2">
                    <label class="block text-[11px] font-semibold text-slate-500 mb-1">ราคา</label>
                    <input type="number" value="${Number(act.price) || 0}" min="0"
                        class="act-price app-input py-1.5 px-2.5 text-xs font-bold tabular-nums">
                </div>
            </div>
            <div>
                <label class="block text-[11px] font-semibold text-slate-500 mb-1">ตัวเลือก (คั่นด้วย comma)</label>
                <input type="text" value="${escapeAttr((act.options || []).join(','))}"
                    class="act-options app-input py-1.5 px-2.5 font-mono text-xs"
                    placeholder="SS,S,M,L,XL หรือปล่อยว่างสำหรับ Quantity">
            </div>
        </div>
    `).join('');
}

function syncDraftActivitiesFromDOM() {
    const cards = document.querySelectorAll('#activitiesContainer > div[data-activity-index]');
    if (cards.length === 0) return;
    const synced = [];
    cards.forEach((card, i) => {
        const prev = settingsDraftActivities[i] || {};
        const id = card.querySelector('.act-id')?.value.trim().toUpperCase() || '';
        const name = card.querySelector('.act-name')?.value.trim() || '';
        const type = card.querySelector('.act-type')?.value || 'Quantity';
        const price = Math.max(0, parseInt(card.querySelector('.act-price')?.value, 10) || 0);
        const optionsStr = card.querySelector('.act-options')?.value.trim() || '';
        const options = optionsStr ? optionsStr.split(',').map(o => o.trim()).filter(Boolean) : [];
        synced.push({ id, name, type, price, options, _isNew: Boolean(prev._isNew) });
    });
    settingsDraftActivities = synced;
}

function addNewActivity() {
    syncDraftActivitiesFromDOM();
    const existingIds = settingsDraftActivities.map(a => a.id);
    let newId = 'NEW_ACT';
    let suffix = 1;
    while (existingIds.includes(newId)) {
        newId = 'NEW_ACT' + suffix;
        suffix++;
    }
    settingsDraftActivities.push({
        id: newId,
        name: '',
        type: 'Quantity',
        price: 0,
        options: [],
        _isNew: true
    });
    renderActivitiesEditor();
    showToast('เพิ่มกิจกรรมใหม่แล้ว กรอกข้อมูลแล้วกดบันทึก', 'info');
}

function removeActivity(index) {
    syncDraftActivitiesFromDOM();
    const act = settingsDraftActivities[index];
    if (!act) return;
    const name = act.name || act.id;
    if (!confirm(`ต้องการลบกิจกรรม "${name}" หรือไม่?\nการลบจะมีผลหลังกดบันทึก`)) return;
    settingsDraftActivities.splice(index, 1);
    renderActivitiesEditor();
}

function collectActivitiesFromForm() {
    const cards = document.querySelectorAll('#activitiesContainer > div[data-activity-index]');
    const activities = [];
    cards.forEach(card => {
        const id = card.querySelector('.act-id')?.value.trim().toUpperCase() || '';
        const name = card.querySelector('.act-name')?.value.trim() || '';
        const type = card.querySelector('.act-type')?.value || 'Quantity';
        const price = Math.max(0, parseInt(card.querySelector('.act-price')?.value, 10) || 0);
        const optionsStr = card.querySelector('.act-options')?.value.trim() || '';
        const options = optionsStr ? optionsStr.split(',').map(o => o.trim()).filter(Boolean) : [];
        activities.push({ id, name, type, price, options });
    });
    return activities;
}

async function saveAllSettings(event) {
    event.preventDefault();
    if (!isAdmin) return;

    const activities = collectActivitiesFromForm();
    for (const act of activities) {
        if (!act.id || !act.name) {
            showToast('กรุณากรอก ID และชื่อกิจกรรมให้ครบทุกรายการ', 'error');
            return;
        }
        if (act.type === 'Sizeable' && act.options.length === 0) {
            showToast(`กิจกรรม "${act.name}" เป็นประเภท Sizeable แต่ไม่ได้ระบุตัวเลือก`, 'error');
            return;
        }
    }

    const ids = activities.map(a => a.id);
    const duplicateIds = ids.filter((id, i) => ids.indexOf(id) !== i);
    if (duplicateIds.length > 0) {
        showToast(`พบ ID ซ้ำ: ${duplicateIds.join(', ')}`, 'error');
        return;
    }

    const eventNameVal = document.getElementById('setEventName').value.trim();
    const isOpenChecked = document.getElementById('setIsBookingOpen').checked;
    const newStatus = isOpenChecked ? 'Open' : 'Closed';
    const currentEventId = window.activeEvent ? window.activeEvent.id : 'CPD2026';

    const btn = document.getElementById('saveSettingsBtn');
    btn.disabled = true;
    btn.innerHTML = '<div class="spinner mx-auto"></div>';
    showLoading(true);

    try {
        const settingsRes = await ApiClient.updateSettings({
            EVENT_NAME: eventNameVal,
            IS_BOOKING_OPEN: isOpenChecked ? 'true' : 'false'
        });
        if (handleAdminAuthError(settingsRes)) return;
        if (!settingsRes || !settingsRes.isOk) {
            throw new Error((settingsRes && settingsRes.error) || 'บันทึก Settings ไม่สำเร็จ');
        }

        const eventRes = await ApiClient.updateEventStatus(currentEventId, newStatus, eventNameVal);
        if (handleAdminAuthError(eventRes)) return;
        if (!eventRes || !eventRes.isOk) {
            throw new Error((eventRes && eventRes.error) || 'อัปเดตสถานะ Event ไม่สำเร็จ');
        }

        const actResult = await ApiClient.updateActivities(currentEventId, activities);
        if (handleAdminAuthError(actResult)) return;
        if (!actResult || !actResult.isOk) {
            throw new Error((actResult && actResult.error) || 'บันทึกรายการกิจกรรมไม่สำเร็จ');
        }

        showToast('บันทึกการตั้งค่าสำเร็จ', 'success');
        await reloadAfterEventChange();
    } catch (error) {
        showToast('เกิดข้อผิดพลาด: ' + error.message, 'error');
    } finally {
        showLoading(false);
        btn.disabled = false;
        btn.textContent = 'บันทึกการตั้งค่าทั้งหมด';
    }
}

// ===== Global Keyboard & Modal Backdrop UX =====
document.addEventListener('keydown', (e) => {
    const galleryModal = document.getElementById('imageGalleryModal');
    if (galleryModal && !galleryModal.classList.contains('hidden')) {
        if (e.key === 'ArrowRight') nextImage();
        else if (e.key === 'ArrowLeft') prevImage();
        else if (e.key === 'Escape') closeGallery();
        return;
    }

    if (e.key === 'Escape') {
        const closableIds = [
            'messageModal',
            'sizeDetailModal',
            'sizeGuideModal',
            'securityModal',
            'adminLoginModal',
            'blockedPhoneModal',
            'bookingClosedModal',
            'iosInstallModal',
            'previewModal',
            'paymentDetailModal'
        ];
        for (const id of closableIds) {
            const el = document.getElementById(id);
            if (el && !el.classList.contains('hidden')) {
                if (id === 'paymentDetailModal') closePaymentModal();
                else if (id === 'securityModal') closeSecurityModal();
                else el.classList.add('hidden');
                break;
            }
        }
    }
});

document.addEventListener('click', (e) => {
    const backdrop = e.target;
    if (!backdrop || !backdrop.classList || !backdrop.classList.contains('modal-backdrop')) return;
    if (backdrop.dataset.closeOnBackdrop === 'false') return;
    if (backdrop.id === 'paymentDetailModal') closePaymentModal();
    else if (backdrop.id === 'securityModal') closeSecurityModal();
    else if (backdrop.id === 'imageGalleryModal') closeGallery();
    else backdrop.classList.add('hidden');
});

// ===== Touch Swipe Support for Image Gallery =====
(function initGallerySwipe() {
    let touchStartX = 0;
    let touchStartY = 0;
    document.addEventListener('DOMContentLoaded', () => {
        const viewport = document.getElementById('galleryViewport');
        if (!viewport) return;
        viewport.addEventListener('touchstart', (e) => {
            if (!e.touches || e.touches.length !== 1) return;
            touchStartX = e.touches[0].clientX;
            touchStartY = e.touches[0].clientY;
        }, { passive: true });
        viewport.addEventListener('touchend', (e) => {
            if (!e.changedTouches || e.changedTouches.length !== 1) return;
            const dx = e.changedTouches[0].clientX - touchStartX;
            const dy = e.changedTouches[0].clientY - touchStartY;
            if (Math.abs(dx) > 40 && Math.abs(dx) > Math.abs(dy)) {
                if (dx < 0) nextImage();
                else prevImage();
            }
        }, { passive: true });
    });
})();

window.addEventListener('hashchange', syncTabFromHash);
document.addEventListener('DOMContentLoaded', init);
