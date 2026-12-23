/**
 * API Client for GitHub Pages Frontend & PWA
 * Communicates with Google Apps Script backend via POST fetch with timeout safety
 */

const ApiClient = {
    /**
     * Generic POST request to Apps Script with AbortController timeout
     */
    async request(action, payload = {}, timeoutMs = 30000) {
        if (typeof navigator !== 'undefined' && navigator.onLine === false) {
            throw new Error('ไม่มีการเชื่อมต่ออินเทอร์เน็ต กรุณาตรวจสอบสัญญาณแล้วลองใหม่');
        }

        const controller = new AbortController();
        const timer = setTimeout(() => controller.abort(), timeoutMs);

        try {
            const response = await fetch(CONFIG.API_URL, {
                method: 'POST',
                mode: 'cors',
                headers: {
                    'Content-Type': 'text/plain'
                },
                body: JSON.stringify({ action, payload }),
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
        return await this.request('getBookingData', eventId ? { eventId } : {});
    },

    async createBooking(data) {
        return await this.request('createBooking', data);
    },

    async updateBooking(data) {
        return await this.request('updateBooking', data);
    },

    async uploadSlip(data, base64Data, mimeType) {
        return await this.request('uploadSlip', { data, base64Data, mimeType }, 60000);
    },

    async updateDistributionStatus(id, status) {
        return await this.request('updateDistributionStatus', { id, status });
    },

    async updateFlowerReceiptStatus(id, status) {
        return await this.request('updateFlowerReceiptStatus', { id, status });
    },

    async deleteBooking(bookingId, pin) {
        return await this.request('deleteBooking', { bookingId, pin });
    },

    async verifyAdminPin(pin) {
        return await this.request('verifyAdminPin', { pin });
    },

    async checkBlockedPhone(phone) {
        return await this.request('checkBlockedPhone', { phone });
    },

    async getSettings() {
        return await this.request('getSettings');
    },

    async updateSettings(settings) {
        return await this.request('updateSettings', settings);
    },

    async updateEventStatus(eventId, status, name) {
        const payload = { eventId, status };
        if (name !== undefined) payload.name = name;
        return await this.request('updateEventStatus', payload);
    },

    async updateActivities(eventId, activities) {
        return await this.request('updateActivities', { eventId, activities });
    },

    async createEvent(payload) {
        return await this.request('createEvent', payload);
    },

    async switchActiveEvent(eventId) {
        return await this.request('switchActiveEvent', { eventId });
    }
};
