// Configuration for GitHub Pages Frontend & PWA
const CONFIG = {
    // Google Apps Script Web App URL (do not modify)
    API_URL: 'https://script.google.com/macros/s/AKfycbwR1HhueoocKa149fE8smYYlXuh_RE9fcvUltSxMagrORHP39CLA9bTlCRn3BzUvNYe/exec',

    // App Metadata
    APP_VERSION: '2.5.0',
    SYSTEM_TITLE: 'ระบบจัดการงานวันสหกรณ์แห่งชาติ',
    EVENT_NAME: 'งานวันสหกรณ์แห่งชาติ',

    // Official Contact & Payment Details
    CONTACT: {
        ORG_NAME: 'สำนักงานสหกรณ์จังหวัดระยอง',
        PHONE: '038-694106'
    },
    BANK: {
        NAME: 'ธนาคารกรุงไทย',
        ACCOUNT_DISPLAY: '218-0-73086-1',
        ACCOUNT_RAW: '2180730861',
        ACCOUNT_NAME: 'วันสหกรณ์แห่งชาติจังหวัดระยอง'
    },

    // Booking fallback configuration
    IS_BOOKING_OPEN: false,
    PRICES: {
        SHIRT: 300,
        FLOWER: 600,
        TABLE: 3000
    },

    // Pagination & Local Cache Keys
    ITEMS_PER_PAGE: 12,
    CACHE_KEYS: {
        SETTINGS: 'cpdday_cache_settings_v2',
        BOOKINGS: 'cpdday_cache_bookings_v2'
    }
};
