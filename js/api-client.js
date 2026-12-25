/**
 * API Client for GitHub Pages Frontend & PWA
 * Communicates with Google Apps Script backend via POST fetch with timeout safety
 */

const ApiClient = {
    /**
     * Read Admin PIN from sessionStorage (never persisted in localStorage)
     */
    getAdminPin() {
        try {
            return sessionStorage.getItem('cpdday_admin_pin') || '';
        } catch (e) {
            return '';
        }
    },

    /**
     * Generic POST request to Apps Script with AbortController timeout
     */
    async request(action, payload = {}, timeoutMs = 45000, includeAdminPin = false) {
        if (typeof navigator !== 'undefined' && navigator.onLine === false) {
            throw new Error('ไม่มีการเชื่อมต่ออินเทอร์เน็ต กรุณาตรวจสอบสัญญาณแล้วลองใหม่');
        }

        const controller = new AbortController();
        const timer = setTimeout(() => controller.abort(), timeoutMs);

        const body = { action, payload };
        if (includeAdminPin) {
            const adminPin = this.getAdminPin();
            if (adminPin) {
                body.adminPin = adminPin;
            }
        }

        try {
            const response = await fetch(CONFIG.API_URL, {
                method: 'POST',
                mode: 'cors',
                headers: {
                    'Content-Type': 'text/plain'
                },
                body: JSON.stringify(body),
                signal: controller.signal
            });

            if (!response.ok) {
                throw new Error(`HTTP error (${response.status})`);
            }

            return await response.json();
        } catch (error) {
            if (error.name === 'AbortError') {
                throw new Error('การเชื่อมต่อใช้เวลานานเกินไป กรุณาลองใหม่อีกครั้ง');
            }
            console.error(`API Error (${action}):`, error);
            throw error;
        } finally {
            clearTimeout(timer);
        }
    },

    async getBookingData(eventId) {
        return await this.request('getBookingData', eventId ? { eventId } : {}, 30000);
    },

    async createBooking(data) {
        return await this.request('createBooking', data, 45000);
    },

    async updateBooking(data) {
        return await this.request('updateBooking', data, 45000, true);
    },

    async uploadSlip(data, files, pin) {
        return await this.request('uploadSlip', { data, files, pin: pin || '' }, 90000, true);
    },

    async removeSlip(id, url) {
        return await this.request('removeSlip', { id, url }, 45000, true);
    },

    async updateDistributionStatus(id, status) {
        return await this.request('updateDistributionStatus', { id, status }, 45000, true);
    },

    async updateFlowerReceiptStatus(id, status) {
        return await this.request('updateFlowerReceiptStatus', { id, status }, 45000, true);
    },

    async deleteBooking(bookingId, pin) {
        return await this.request('deleteBooking', { bookingId, pin }, 45000);
    },

    async verifyBookingPin(bookingId, pin) {
        return await this.request('verifyBookingPin', { bookingId, pin }, 30000, true);
    },

    async verifyAdminPin(pin) {
        return await this.request('verifyAdminPin', { pin }, 30000);
    },

    async checkBlockedPhone(phone) {
        return await this.request('checkBlockedPhone', { phone }, 30000);
    },

    async getSettings() {
        return await this.request('getSettings', {}, 30000);
    },

    async updateSettings(settings) {
        return await this.request('updateSettings', settings, 45000, true);
    },

    async updateEventStatus(eventId, status, name) {
        const payload = { eventId, status };
        if (name !== undefined) payload.name = name;
        return await this.request('updateEventStatus', payload, 45000, true);
    },

    async updateActivities(eventId, activities) {
        return await this.request('updateActivities', { eventId, activities }, 45000, true);
    },

    async createEvent(payload) {
        return await this.request('createEvent', payload, 45000, true);
    },

    async switchActiveEvent(eventId) {
        return await this.request('switchActiveEvent', { eventId }, 45000, true);
    }
};
